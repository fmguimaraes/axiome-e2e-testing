import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StopRun } from './errors';
import { createProject, createProjectAndQuestions, declareVariables, finaliseBeforeData, resolveTemplatePins, saveProtocol, saveSpecification } from './plans';
import { MAIN_PLAN_QUESTIONS } from './questions';
import { fakeFieldId, FakeCaller, scriptedResponder, servedCatalog } from './testSupport';
import { STUDY_VARIABLES } from './variables';
import type { PlanProject } from './plans';

// UT-STAGE-377: createProject posts to /projects as lead and returns the new id.
test('UT-STAGE-377: createProject returns the id from a 201', async () => {
  const caller = new FakeCaller(() => ({ status: 201, body: { id: 'proj-1' } }));
  const id = await createProject(caller, 'ws-1', 'PRECISE-MED olanzapine metabolic trajectories (synthetic)', ['immune_mediated_microbiota']);
  assert.equal(id, 'proj-1');
  assert.equal(caller.calls[0].actor, 'lead');
});

test('createProject stops on a non-201 response', async () => {
  const caller = new FakeCaller(() => ({ status: 403, body: undefined }));
  await assert.rejects(() => createProject(caller, 'ws-1', 'x', []), StopRun);
});

test('saveProtocol verifies the saved title, as investigator', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { title: 'T' } }));
  await saveProtocol(caller, 'proj-1', { title: 'T', objective: 'O', studyPopulation: 'P' });
  assert.equal(caller.calls[0].actor, 'investigator');
});

// UT-STAGE-378: createProjectAndQuestions adds every question stub in order and tracks each id.
test('UT-STAGE-378: createProjectAndQuestions records one question id per stub, in order', async () => {
  const caller = new FakeCaller(
    scriptedResponder([
      { match: '/projects', status: 201, body: { id: 'proj-1' } },
      { match: '/study/protocol', status: 200, body: { title: 'T' } },
      { match: '/saps/draft', status: 201, body: { sapId: 'sap-1', revision: 1 } },
      { match: '/question-stubs', status: 201, body: { addedQuestionId: 'q1', revision: 2 } },
      { match: '/question-stubs', status: 201, body: { addedQuestionId: 'q2', revision: 3 } },
      { match: '/question-stubs', status: 201, body: { addedQuestionId: 'q3', revision: 4 } },
      { match: '/question-stubs', status: 201, body: { addedQuestionId: 'q4', revision: 5 } },
      { match: '/question-stubs', status: 201, body: { addedQuestionId: 'q5', revision: 6 } },
    ]),
  );
  const project = await createProjectAndQuestions(caller, 'ws-1', 'name', ['p'], { title: 'T', objective: 'O', studyPopulation: 'P' }, MAIN_PLAN_QUESTIONS);
  assert.deepEqual([...project.questionIdByKey.entries()], [
    ['Q1', 'q1'],
    ['Q2', 'q2'],
    ['Q3', 'q3'],
    ['Q4', 'q4'],
    ['Q5', 'q5'],
  ]);
  assert.equal(project.revision, 6);
});

const LIVE = 'org_additions_x@1.0.0+cid1:00ff';
const ALL_NAMES = STUDY_VARIABLES.map((v) => v.name);

test('declareVariables refuses an empty variable list', async () => {
  const caller = new FakeCaller(() => {
    throw new Error('should not be called');
  });
  await assert.rejects(() => declareVariables(caller, 'proj-1', []), StopRun);
  assert.equal(caller.calls.length, 0);
});

// UT-STAGE-379 (round 3): declareVariables posts parseAdd-valid adds to the additions-profile route (AXI-2816), never /extensions, then reads the LIVE pin.
test('UT-STAGE-379: declareVariables posts every variable to the additions-profile route and returns the live configVersion', async () => {
  const caller = new FakeCaller(
    scriptedResponder([
      { match: '/semantic-contract', status: 200, body: { profile: { id: 'generic' }, canonicalFields: [], fallbackMode: true } },
      { match: '/variables/additions-profile', status: 201, body: { added: ALL_NAMES, addedToSelection: true } },
      { match: '/semantic-contract', status: 200, body: { profile: { configVersion: LIVE }, canonicalFields: ALL_NAMES, fallbackMode: false } },
    ]),
  );
  assert.equal(await declareVariables(caller, 'proj-1'), LIVE);
  const post = caller.calls[1];
  assert.equal(post.actor, 'lead');
  assert.match(post.path, /\/semantic-profiles\/projects\/proj-1\/variables\/additions-profile$/);
  const changes = (post.body as { changes: Array<Record<string, unknown>> }).changes;
  assert.equal(changes.length, STUDY_VARIABLES.length);
  assert.deepEqual(changes[0], { action: 'add', field: 'dn_olz_conc', label: STUDY_VARIABLES[0].label, role: null, aliases: ['dn_olz_conc'] });
});

// UT-STAGE-485: a re-run whose contract already carries every variable posts nothing (assertNewToProject would refuse it).
test('UT-STAGE-485: declareVariables skips the write when the contract already carries every variable', async () => {
  const contract = { profile: { configVersion: LIVE }, canonicalFields: ALL_NAMES, fallbackMode: false };
  const caller = new FakeCaller(() => ({ status: 200, body: contract }));
  assert.equal(await declareVariables(caller, 'proj-1'), LIVE);
  assert.deepEqual(caller.calls.map((c) => c.method), ['GET', 'GET']);
});

// UT-STAGE-486: declareVariables stops when the live pin lacks the content identity CC18 compares (no "+cid1:").
test('UT-STAGE-486: declareVariables stops on a contract without a +cid1 configVersion', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { profile: { configVersion: 'org_additions_x@1.0.0' }, canonicalFields: ALL_NAMES } }));
  await assert.rejects(() => declareVariables(caller, 'proj-1'), StopRun);
});

test('declareVariables stops blocked on a 410 from the additions-profile route (EC13, no successor)', async () => {
  const caller = new FakeCaller(
    scriptedResponder([
      { match: '/semantic-contract', status: 200, body: { fallbackMode: true } },
      { match: '/variables/additions-profile', status: 410 },
    ]),
  );
  const error = await declareVariables(caller, 'proj-1').catch((e) => e);
  assert.ok(error instanceof StopRun);
  assert.equal(error.exitCode, 3);
});

// UT-STAGE-487: saveSpecification PUTs the whole specification and fills fieldIdByName from the server-minted fieldIds.
test('UT-STAGE-487: saveSpecification captures every server fieldId into fieldIdByName', async () => {
  const vars = STUDY_VARIABLES.slice(0, 3);
  const served = vars.map((v, i) => ({ name: v.name, fieldId: fakeFieldId(i + 1) }));
  const caller = new FakeCaller(() => ({ status: 200, body: { revision: 9, plan: { dataSpecification: { fields: served } } } }));
  const project: PlanProject = { projectId: 'p', sapId: 's', sapVersionId: '', revision: 8, questionIdByKey: new Map(), fieldIdByName: new Map(), planTiming: '' };
  await saveSpecification(caller, project, { title: 'T', studyPopulation: 'P' }, vars, LIVE);
  const call = caller.calls[0];
  assert.equal(call.method, 'PUT');
  assert.equal(call.path, '/api/v1/projects/p/saps/s/draft');
  const body = call.body as { basedOnRevision: number; title: string; studyPopulation: string; dataSpecification: { fields: unknown[] } };
  assert.equal(body.basedOnRevision, 8);
  assert.equal(body.title, 'T');
  assert.equal(body.dataSpecification.fields.length, 3);
  assert.deepEqual([...project.fieldIdByName], served.map((f) => [f.name, f.fieldId]));
  assert.equal(project.revision, 9);
});

// UT-STAGE-488: saveSpecification stops when the saved draft lacks a declared field (no fieldId to bind).
test('UT-STAGE-488: saveSpecification stops when a declared variable comes back with no fieldId', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { revision: 9, plan: { dataSpecification: { fields: [{ name: 'dn_olz_conc', fieldId: fakeFieldId(1) }] } } } }));
  const project: PlanProject = { projectId: 'p', sapId: 's', sapVersionId: '', revision: 8, questionIdByKey: new Map(), fieldIdByName: new Map(), planTiming: '' };
  await assert.rejects(() => saveSpecification(caller, project, { title: 'T', studyPopulation: 'P' }, STUDY_VARIABLES.slice(0, 2), LIVE), StopRun);
});

// UT-STAGE-489: resolveTemplatePins pins 0.2 off the served catalog, and stops blocked when 0.2 is not offered.
test('UT-STAGE-489: resolveTemplatePins pins every template at 0.2 and stops blocked when it is not served', () => {
  const pins = resolveTemplatePins(servedCatalog(['0.2', '0.4']), MAIN_PLAN_QUESTIONS);
  assert.deepEqual([...pins.values()].map((p) => `${p.templateId}@${p.templateVersion}`).sort(), ['T1@0.2', 'T2@0.2', 'T3@0.2', 'T4@0.2', 'T5@0.2']);
  const error = (() => {
    try {
      resolveTemplatePins(servedCatalog(['0.4']), MAIN_PLAN_QUESTIONS);
    } catch (e) {
      return e;
    }
  })();
  assert.ok(error instanceof StopRun);
  assert.equal(error.exitCode, 3);
});

// UT-STAGE-490: resolveTemplatePins stops on a slot the served template does not declare, or a role it does not admit (the CC4 rule).
test('UT-STAGE-490: resolveTemplatePins stops on an undeclared slot or an inadmissible role', () => {
  const t5 = MAIN_PLAN_QUESTIONS.find((q) => q.key === 'Q5')!;
  const wrongSlot = { ...t5, bindings: [...t5.bindings.slice(1), { slot: 'partners', variable: 'dn_olz_conc' }] };
  assert.throws(() => resolveTemplatePins(servedCatalog(), [wrongSlot]), /no slot "partners"/);
  const q2 = MAIN_PLAN_QUESTIONS.find((q) => q.key === 'Q2')!;
  const wrongRole = { ...q2, bindings: [{ slot: 'groupingColumn', variable: 'conc_tertile' }, q2.bindings[1]] };
  assert.throws(() => resolveTemplatePins(servedCatalog(), [wrongRole]), /admits grouping_two_levels/);
});

test('finaliseBeforeData stops when completeness reports a failing check', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { results: [{ status: 'fail', check: 'x' }] } }));
  const project: PlanProject = { projectId: 'p', sapId: 's', sapVersionId: '', revision: 1, questionIdByKey: new Map(), fieldIdByName: new Map(), planTiming: '' };
  await assert.rejects(() => finaliseBeforeData(caller, project), StopRun);
});

// UT-STAGE-380: finaliseBeforeData stops (EC1, exit 1) when the finalise response reads after_data, never proceeding.
test('UT-STAGE-380: finaliseBeforeData stops on planTiming = after_data (EC1)', async () => {
  const caller = new FakeCaller(
    scriptedResponder([
      { match: 'completeness', status: 200, body: { results: [] } },
      { match: 'finalise', status: 201, body: { status: 'final', sapVersionId: 'v1', planTiming: 'after_data' } },
    ]),
  );
  const project: PlanProject = { projectId: 'p', sapId: 's', sapVersionId: '', revision: 1, questionIdByKey: new Map(), fieldIdByName: new Map(), planTiming: '' };
  const error = await finaliseBeforeData(caller, project).catch((e) => e);
  assert.ok(error instanceof StopRun);
  assert.equal(error.exitCode, 1);
});

// UT-STAGE-381: finaliseBeforeData records sapVersionId and planTiming = before_data on success.
test('UT-STAGE-381: finaliseBeforeData records before_data on success', async () => {
  const caller = new FakeCaller(
    scriptedResponder([
      { match: 'completeness', status: 200, body: { results: [] } },
      { match: 'finalise', status: 201, body: { status: 'final', sapVersionId: 'v1', planTiming: 'before_data' } },
    ]),
  );
  const project: PlanProject = { projectId: 'p', sapId: 's', sapVersionId: '', revision: 1, questionIdByKey: new Map(), fieldIdByName: new Map(), planTiming: '' };
  await finaliseBeforeData(caller, project);
  assert.equal(project.sapVersionId, 'v1');
  assert.equal(project.planTiming, 'before_data');
});
