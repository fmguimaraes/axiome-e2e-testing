/**
 * AXI-2605/AXI-2606 (epic AXI-2598 — FR37, requirement "a fail-closed tripwire in all modes") —
 * a structural, belt-and-suspenders guard: wraps a {@link HandoverClient} so `provision` and
 * `verify` CANNOT bind data, map it, or start a run, even if every other guard (id tripwire,
 * named-target check) were somehow satisfied by a wrong configuration. GET is never blocked —
 * `verify` is read-only by construction; `provision` only ever needs GET/POST/PUT to the project,
 * protocol and draft/finalise routes, none of which this pattern list matches.
 *
 * The patterns match the REAL, CURRENT routes (read through ADR-002, which removed `SapRun` and
 * `SapDataBinding`), never route names that no longer exist:
 *  - binding/upload/mapping-columns live under `/datasets` (`POST /workspaces/:ws/datasets`,
 *    `PATCH …/datasets/:id/finalize`, `POST /projects/:id/datasets` = ADR-002's real "link a
 *    dataset", `PUT /projects/:id/datasets/:id/column-meanings`, `DELETE …/datasets/:id`);
 *  - the mapping/normalisation recompute trigger is `/normalize`
 *    (`POST /api/v1/semantic-profiles/projects/:id/normalize`);
 *  - a run is STARTED per question version — `POST /projects/:id/saps/:sapId/versions/:v/
 *    questions/:qid/launch` (`tests/AXI-2630/reproduction/procedure.ts#launchQuestion`), NOT the
 *    pre-ADR-002 `/saps/:id/runs`; any write nested under a project-level run id is forbidden too.
 */
import type { HandoverClient } from './http';

const FORBIDDEN_WRITE_PATTERNS: readonly RegExp[] = [
  // Dataset upload init / finalize / link / column-meanings / unlink — provision/verify never
  // bring data in or link it. ADR-002's real "bind" is `POST /projects/:id/datasets` (no
  // `SapDataBinding` object any more); it ends in `/datasets`, so this one pattern covers it.
  /\/datasets(\/|$|\?)/,
  // Mapping apply / normalisation recompute — provision/verify never map a dataset to a plan.
  /\/normalize(\/|$|\?)/,
  // "Start a run": a question is launched per SAP version (ADR-002 has no `/saps/:id/runs`).
  /\/questions\/[^/?]+\/launch(\/|$|\?)/,
  // Any write nested under a project-level run id (sign-off, recompute, …).
  /\/runs\/[^/?]+(\/|$|\?)/,
];

export class StructuralTripwireError extends Error {}

/** True when a write to `path` is one provision/verify must never make. */
export function isForbiddenWrite(path: string): boolean {
  return FORBIDDEN_WRITE_PATTERNS.some((re) => re.test(path));
}

/** Wrap `client`: every non-GET call is checked against {@link isForbiddenWrite} first. */
export function noBindNoRun(client: HandoverClient, label: string): HandoverClient {
  const guard = (method: string, path: string) => {
    if (isForbiddenWrite(path)) {
      throw new StructuralTripwireError(`${label}: refusing ${method} ${path} — provision/verify never bind data, map it or start a run (FR37)`);
    }
  };
  return {
    ...client,
    post: async (p, d) => {
      guard('POST', p);
      return client.post(p, d);
    },
    put: async (p, d) => {
      guard('PUT', p);
      return client.put(p, d);
    },
    patch: async (p, d) => {
      guard('PATCH', p);
      return client.patch(p, d);
    },
    delete: async (p) => {
      guard('DELETE', p);
      return client.delete(p);
    },
  };
}
