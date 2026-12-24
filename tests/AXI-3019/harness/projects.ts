import { API, listOf, read } from '../../AXI-3006/harness/runs';
import type { Person } from '../../AXI-3009/harness/agents-local';

/** AXI-3075: the projects a run made beside the study of the test. */
export const projectsNamed = async (person: Person, name: string) =>
  listOf(await read<{ data: Array<{ id: string; name: string }> }>(person.api.get(`${API}/projects?workspaceId=${person.place.workspaceId}&search=${encodeURIComponent(name)}&limit=100`)))
    .filter((each) => each.name === name);

export const removeProjectOf = async (person: Person, id: string): Promise<void> => {
  if (!(await person.api.delete(`${API}/projects/${id}`)).ok()) await read(person.api.patch(`${API}/projects/${id}/archive`));
};

/** The mark of one thing, read as the page of that thing reads it. */
export const inWorkspace = (person: Person, kind: string, id: string) =>
  read<unknown>(person.api.get(`${API}/workspaces/${person.place.workspaceId}/agent-origin-marks?kind=${kind}&ids=${id}&projectId=${id}`));
