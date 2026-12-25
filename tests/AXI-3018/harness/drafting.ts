import type { Person } from '../../AXI-3009/harness/agents-local';
import { API, type Named, type ReportSpace } from '../../AXI-3013/harness/reports';

export interface DraftClaim { text: string; source: { cellId: string; number: string } }
export interface Sentence { id: string; text: string; type: string; claims: DraftClaim[] }
export interface Omitted { patternKey: string; reason: string; field: string | null; tableNumber: string | null; arm: string | null }
export interface Draft extends Named {
  version: number; status: string; usage: string; contentHash: string; heading: string; omitted: Omitted[];
  paragraphs: Array<{ subsectionKey: string; sentences: Sentence[] }> | null; lastCheck: Check | null;
}
export interface Check { passed: boolean; failures: Array<{ type: string; claimText: string | null }> }
interface Text { en: string; fr?: string }
export interface Pattern { key: string; type: string; conditions: object[]; text: Text }
export interface Template extends Named { version: number; name: string; origin: string; contentHash: string; languages: string[]; content: { heading: Text; subsections: Array<{ heading: Text; patterns: Pattern[] }> }; sentenceTypes: string[] }
export interface Links { sentences: Array<{ sentenceId: string; status: string; claims: DraftClaim[] }> }

export const SYSTEM = 'system:study_patients';
/** Changes a number in the text a reader sees. The random ids in the tags of the file can hold the same digits. */
export function withNumber(xml: string, from: string, to: string): string {
  const changed = xml.replace(new RegExp(`(<w:t(?: [^>]*)?>[^<]*?)${from}`), `$1${to}`);
  if (changed === xml) throw new Error(`no text of the file holds ${from}`);
  return changed;
}

export const sentencesOf = (draft: Draft) => (draft.paragraphs ?? []).flatMap(({ sentences }) => sentences);
export const textsOf = (draft: Draft) => draft.paragraphs!.map(({ subsectionKey, sentences }) => ({ subsectionKey, sentences: sentences.map(({ text }) => text) }));

export async function draftIn(space: ReportSpace, deliveryId: string, templateId = SYSTEM, language = 'en'): Promise<Draft> {
  const { id } = await space.post<Named>('/section-drafts', { deliveryId, templateId, language });
  return space.get<Draft>(`/section-drafts/${id}`);
}

/** The section templates of this person's project. */
export const templatesPath = (person: Person) => `${API}/projects/${person.place.projectId}/section-templates`;
export const templatePath = (person: Person, id: string, rest = '') => `${templatesPath(person)}/${encodeURIComponent(id)}${rest}`;
