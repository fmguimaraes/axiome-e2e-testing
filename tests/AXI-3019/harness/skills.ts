import { API, eventsOf, read } from '../../AXI-3006/harness/runs';
import type { Person } from '../../AXI-3009/harness/agents-local';
import type { Texts } from './play';

/** AXI-3019: the skills of the operator as the platform offers them, and what a run of one did. */
export const OPERATOR = ['assemble-report', 'map-data', 'match-question', 'prepare-review', 'run-planned-analyses', 'set-up-study'];

export interface Listed { id: string; title: Texts; description: Texts; rolePacks: string[]; evaluated: boolean }
export interface Skill extends Listed {
  steps: Array<{ id: string; title: Texts; requiresConfirmation: boolean; tools: string[]; showMe: null | { target: string; hint: Texts } }>;
  tools: Array<{ id: string; title: string; tier: string }>;
}

export const skillsOf = async (person: Person) =>
  (await read<Listed[]>(person.api.get(`${API}/agents/skills`))).filter(({ rolePacks }) => rolePacks.includes('operator'));
export const idsOf = async (person: Person) => (await skillsOf(person)).map(({ id }) => id).sort();
export const skillOf = (person: Person, id: string) => read<Skill>(person.api.get(`${API}/agents/skills/${id}`));

/** The names of the tools the run called, in order. */
export const callsOf = async (person: Person, runId: string) =>
  (await eventsOf(person, runId)).filter(({ type }) => type === 'tool_call').map(({ detail }) => String(detail.tool));

/** Words of the makers of the platform. The service refuses a skill or a tool whose text has one (`src/tools/policy.py`); this is a second list, kept by the tests. */
const INTERNAL = /\b(kernel|gateway|endpoint|rpc|tenant|bucket|postgres|json|uuid|payload|webhook|run ?kind|rule runs?|view analys[ie]s|semantic profiles?|snapshots?|saps?|governed runs?|prompt|LLM|[a-z]{2,}_[a-z_]+|[a-z]{2,}\.[a-z]{2,}_\w+)\b/i;
export const internalWord = (text: string): string | null => INTERNAL.exec(text)?.[0] ?? null;
