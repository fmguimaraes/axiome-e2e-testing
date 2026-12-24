import type { Asked } from './study';

/** AXI-3019: questions of a plan, and the methods they need approved. The order of a plan is the order of its questions. */
export const METHODS = ['STAT-KRUSKAL-WALLIS', 'STAT-DUNN-POSTHOC'];
const compare = (text: string, outcome: string): Asked => ({ templateId: 'T2', text, bindings: { groupingColumn: 'arm', outcome }, levels: ['A', 'B', 'C'] });

export const SCORE = compare('Does the score differ between the arms?', 'score');
export const AGE = compare('Does age differ between the arms?', 'age');
export const DOSE = compare('Does the dose differ between the arms?', 'dose');
/** Its method is approved by nobody on this stack, so the platform ends its runs as failed. */
export const NOT_APPROVED: Asked = { templateId: 'T4', text: 'Does the score change with age at the same dose?', bindings: { x: 'age', y: 'score', adjustFor: 'dose' } };
