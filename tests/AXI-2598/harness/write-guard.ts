/**
 * AXI-2605/AXI-2606 (epic AXI-2598 — FR37, requirement "a fail-closed tripwire in all modes") —
 * a structural, belt-and-suspenders guard: wraps a {@link HandoverClient} so `provision` and
 * `verify` CANNOT bind data or start a run, even if every other guard (id tripwire, named-target
 * check) were somehow satisfied by a wrong configuration. GET is never blocked — `verify` is
 * read-only by construction; `provision` only ever needs GET/POST/PUT to the project, protocol
 * and draft/finalise routes, none of which this pattern list matches.
 */
import type { HandoverClient } from './http';

const FORBIDDEN_WRITE_PATTERNS: readonly RegExp[] = [
  // Upload init / finalize / presigned PUT target (datasets) — provision/verify never bring data in.
  /\/datasets(\/|$|\?)/,
  // Mapping confirmation — provision/verify never map a dataset to a plan.
  /\/data-bindings(\/|$|\?)/,
  // "Start run" and anything nested under a run id.
  /\/saps\/[^/?]+\/runs(\/|$|\?)/,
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
      throw new StructuralTripwireError(`${label}: refusing ${method} ${path} — provision/verify never bind data or start a run (FR37)`);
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
