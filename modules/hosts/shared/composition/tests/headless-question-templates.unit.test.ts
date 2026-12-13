import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {composeDesktopHeadlessUserInput} from "../../../desktop/composition/composeDesktopHeadlessUserInput";
import {composeManagedHeadlessUserInput} from "../../../server/composition/composeManagedHeadlessUserInput";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {hostAutomationFixture} from "./headless-host-automation.fixture";
import {composeHeadlessQuestionTemplates} from "../composeHeadlessQuestionTemplates";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {INGESTION_TASK_SCHEMA_VERSION, normalizeIngestionTaskId, normalizeIngestionTaskFileId, type IngestionTaskRecord} from "../../../../contracts/ingestion";
import {HEADLESS_USER_INPUT_LIMITS, readHeadlessUserInputFormProposal, readHeadlessModelTrainingSettings,
  HEADLESS_CONTRACT_VERSION, HEADLESS_EXTERNAL_USER_INPUT_OPERATION, HEADLESS_USER_INPUT_VERSION,
  type HeadlessExternalUserInputRequest, type HeadlessHostIncarnationId} from "../../../../contracts/headless";

const host = "2a9af193-6564-4cc0-9fb9-901ab0c7bcc3" as HeadlessHostIncarnationId;
const organizationId = createOrganizationId("question-templates-org"), workspaceId = createWorkspaceId("question-templates-workspace");
const at = "2026-12-13T00:00:00.000Z";
function source(taskId = "import.one"): IngestionTaskRecord {
  return {schemaVersion: INGESTION_TASK_SCHEMA_VERSION, organizationId, workspaceId, taskId: normalizeIngestionTaskId(taskId),
    kind: "file-batch", status: "succeeded", revision: 1, cleanupPending: false, createdAt: at, updatedAt: at, completedAt: at,
    progress: {acceptedBytes: 10, totalBytes: 10, completedItems: 1, totalItems: 1, percent: 100},
    files: [{fileId: normalizeIngestionTaskFileId("file.one"), checkpointId: "checkpoint.one", fileName: "invoices.csv", mediaType: "text/csv",
      totalBytes: 10, acceptedBytes: 10, nextChunkIndex: 1, status: "finalized",
      output: {key: "synthetic-private-output-key", mediaType: "text/csv", sizeBytes: 10}}]};
}
function fixture() {
  const state = {live: true, artifactRead: true, reject: false, workspaces: 0, authorizations: 0, reads: 0,
    values: [source()] as readonly IngestionTaskRecord[], afterSources: () => {}};
  const owner = {hostIncarnationId: host, organizationId, principalId: "synthetic-user", workspaceId, isCurrent: () => state.live};
  const control = {signal: new AbortController().signal, isCurrent: () => state.live};
  const options = {hostIncarnationId: host, workspaces: {async readWorkspace(id: typeof workspaceId) {
    state.workspaces++; return {workspaceId: id, organizationId, displayName: "Example workspace", status: "active" as const, createdAt: at, updatedAt: at};}},
    authorization: {async authorizeWorkspaceOperation(input: {requiredScopes: readonly string[]}) {
      state.authorizations++; if (state.reject || input.requiredScopes.includes("artifact:read") && !state.artifactRead) throw Error("Synthetic policy refusal.");}},
    isCurrent(scope: {organizationId: typeof organizationId; workspaceId: typeof workspaceId; principalId: string}) {
      return state.live && scope.organizationId === organizationId && scope.workspaceId === workspaceId && scope.principalId === owner.principalId;},
    async readSources(scope: {organizationId: typeof organizationId; workspaceId: typeof workspaceId}, limit: number) {
      assert.equal(scope.organizationId, organizationId); assert.equal(scope.workspaceId, workspaceId);
      assert.equal(limit, HEADLESS_USER_INPUT_LIMITS.choices + 1); state.reads++; state.afterSources(); return state.values;
    }};
  return {state, owner, control, options, templates: composeHeadlessQuestionTemplates(options)};
}

test("current authorized host metadata supplies five bounded ordinary templates without reading source bytes", async () => {
  const f = fixture(), all = await f.templates.getTemplates(f.owner, f.control); assert(all);
  assert.deepEqual(all.map(value => value.id).sort(), ["workspace", "sources", "data-licenses", "training-settings", "system-details"].sort());
  assert(all.every(value => readHeadlessUserInputFormProposal(value.proposal)));
  const sources = all.find(value => value.id === "sources")!;
  const field = sources.proposal.fields[0]; assert.equal(field.kind, "multiple-choice");
  if (field.kind !== "multiple-choice") assert.fail();
  assert.deepEqual(field.choices.map(value => value.id), ["import.one"]); assert(field.choices[0].label.includes("invoices.csv"));
  assert(!JSON.stringify(all).includes("synthetic-private-output-key")); assert.equal(f.state.reads, 1);
});

test("training preferences map to supported settings and grant no run or resource override", async () => {
  const f = fixture(), value = await f.templates.getTemplate(f.owner, "training-settings", f.control); assert(value);
  assert.equal(f.state.reads, 0); const defaults = Object.fromEntries(value.proposal.fields.map(field => [field.id, field.default]));
  assert(readHeadlessModelTrainingSettings({trainingTask: "llm-instruction", method: "lora", commonParameters: {
    maxSteps: defaults.max_steps, batchSize: defaults.batch_size, learningRate: defaults.learning_rate, seed: defaults.seed}}));
  assert(value.proposal.explanation.includes("does not start training"));
  assert(!JSON.stringify(value).includes("resourcePolicy"));
});

test("a denied workspace prevents every template and source read", async () => {
  const f = fixture(); f.state.reject = true;
  assert.equal(await f.templates.getTemplates(f.owner, f.control), undefined); assert.equal(f.state.reads, 0);
});

test("a denied source permission keeps other ordinary questions but discloses no source choices", async () => {
  const f = fixture(); f.state.artifactRead = false;
  const all = await f.templates.getTemplates(f.owner, f.control); assert(all);
  assert.equal(all.some(value => value.id === "sources"), false); assert.equal(all.length, 4); assert.equal(f.state.reads, 0);
  assert.equal(await f.templates.getTemplate(f.owner, "sources", f.control), undefined);
  assert(await f.templates.getTemplate(f.owner, "system-details", f.control));
});

test("changed scope after the original metadata read cannot publish a question", async () => {
  const f = fixture(); f.state.afterSources = () => {f.state.live = false;};
  assert.equal(await f.templates.getTemplates(f.owner, f.control), undefined);
});

test("permission revocation during a source read is checked again before publication", async () => {
  const f = fixture(); f.state.afterSources = () => {f.state.artifactRead = false;};
  assert.equal(await f.templates.getTemplate(f.owner, "sources", f.control), undefined);
});

test("a substituted source callback cannot be adopted during the original read", async () => {
  const f = fixture(); let replacementCalls = 0;
  f.state.afterSources = () => {f.options.readSources = async () => {replacementCalls++; return [source()];};};
  assert.equal(await f.templates.getTemplates(f.owner, f.control), undefined); assert.equal(replacementCalls, 0);
});

test("an async currentness claim is not positive authority", async () => {
  const f = fixture(); f.owner.isCurrent = (() => Promise.reject(Error("Synthetic asynchronous claim."))) as never;
  assert.equal(await f.templates.getTemplates(f.owner, f.control), undefined); assert.equal(f.state.workspaces, 0);
  await new Promise<void>(resolve => setImmediate(resolve));
});

test("an unknown source return runs no then hook and keeps completion unconfirmed", async () => {
  const f = fixture(); let thenReads = 0, calls = 0, settled = false;
  const active = Object.defineProperty({}, "then", {get() {thenReads++; throw Error("Unexpected then access.");}});
  const template = composeHeadlessQuestionTemplates({...f.options, readSources: (() => {calls++; return active;}) as never});
  void template.getTemplate(f.owner, "sources", f.control).then(() => {settled = true;}, () => {settled = true;});
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls, 1); assert.equal(thenReads, 0); assert.equal(settled, false);
  // This pure fixture starts no native work. A pending Promise is not a cleanup witness.
});

test("foreign and active source records never enter a form or invoke their traps", async () => {
  const f = fixture(); let traps = 0;
  const active = new Proxy(source(), {getPrototypeOf() {traps++; return Object.prototype;},
    getOwnPropertyDescriptor() {traps++; throw Error("Unexpected active source access.");}});
  f.state.values = [active]; assert.equal(await f.templates.getTemplate(f.owner, "sources", f.control), undefined); assert.equal(traps, 0);
  f.state.values = [{...source(), organizationId: createOrganizationId("foreign-template-org")}];
  assert.equal(await f.templates.getTemplate(f.owner, "sources", f.control), undefined);
  f.state.values = [{...source(), workspaceId: createWorkspaceId("foreign-template-workspace")}];
  assert.equal(await f.templates.getTemplate(f.owner, "sources", f.control), undefined);
});

test("private paths, duplicate or nonrepresentable IDs and oversized inventories stay unavailable", async () => {
  const f = fixture();
  for (const values of [[source("Import:one")], [source(), source()],
    [{...source(), files: [{...source().files[0], fileName: "private/invoices.csv"}]}],
    Array.from({length: HEADLESS_USER_INPUT_LIMITS.choices + 2}, (_, n) => source("import." + n))]) {
    f.state.values = values; assert.equal(await f.templates.getTemplate(f.owner, "sources", f.control), undefined);
  }
});

test("only a bounded recent subset can be selected and unfinished imports stay out", async () => {
  const f = fixture(); f.state.values = Array.from({length: HEADLESS_USER_INPUT_LIMITS.choices + 1}, (_, n) => source("import." + n));
  const result = await f.templates.getTemplate(f.owner, "sources", f.control); assert(result);
  const field = result.proposal.fields[0]; if (field.kind !== "multiple-choice") assert.fail();
  assert.equal(field.choices.length, HEADLESS_USER_INPUT_LIMITS.choices); assert(field.help?.includes("Use Data"));
  f.state.values = [{...source(), status: "transferring"}];
  assert.equal(await f.templates.getTemplate(f.owner, "sources", f.control), undefined);
});

test("active owner/configuration fields are rejected before authorization", async () => {
  const f = fixture(); let traps = 0;
  const owner = Object.defineProperty({...f.owner}, "workspaceId", {enumerable: true, get() {traps++; return workspaceId;}});
  assert.equal(await f.templates.getTemplates(owner, f.control), undefined); assert.equal(traps, 0); assert.equal(f.state.authorizations, 0);
  const options = Object.defineProperty({...f.options}, "hostIncarnationId", {enumerable: true, get() {traps++; return host;}});
  assert.throws(() => composeHeadlessQuestionTemplates(options)); assert.equal(traps, 0);
});

for (const mode of ["desktop", "managed"] as const)
test(`${mode} original Root questions use common saved-source/training forms without a provider key`, async t => {
  const f = hostAutomationFixture(), assembly = composeHeadlessHostAutomation(f.options);
  const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: f.owner.registeredClientId}}, f.documents)!;
  root.bindOriginalOwners(Object.freeze({isCurrent: () => true, async observeOriginalSettlement() {return true;}}));
  let reads = 0;
  const workspaces = {async readWorkspace(id: typeof f.owner.workspaceId) {return {workspaceId: id, organizationId: f.owner.organizationId,
    displayName: "Current Root workspace", status: "active" as const, createdAt: at, updatedAt: at};}};
  const authorization = {async authorizeWorkspaceOperation() {}};
  const preparedTemplates = composeHeadlessQuestionTemplates({hostIncarnationId: f.owner.hostIncarnationId, workspaces, authorization,
    isCurrent: scope => scope.workspaceId === f.owner.workspaceId && scope.organizationId === f.owner.organizationId && scope.principalId === f.owner.principalId,
    async readSources(scope, limit) {reads++; assert.equal(limit, 13); assert.equal(scope.workspaceId, f.owner.workspaceId);
      return [{...source(), organizationId: f.owner.organizationId, workspaceId: f.owner.workspaceId}];}});
  const common = {hostIncarnationId: f.owner.hostIncarnationId, workspaces, authorization,
    createNative: root.createRootExternalQuestions, getTemplate: preparedTemplates.getTemplate, isOpen: () => true};
  const principal = {organizationId: f.owner.organizationId, principalId: f.owner.principalId};
  const questions = mode === "desktop" ? composeDesktopHeadlessUserInput({...common,
    identity: {...principal, principalDisplayName: "Synthetic user", createdAt: at, updatedAt: at}})! :
    composeManagedHeadlessUserInput({...common, contexts: {getCurrentOrganizationContext: () => principal}})!;
  assert(questions); t.after(async () => {questions.close(); assembly.stopAdmission(); await new Promise<void>(resolve => setImmediate(resolve));
    assert(await questions.observeOriginalSettlement());});
  const registration = {...principal, purpose: "agent" as const, registeredClientId: f.owner.registeredClientId,
    workspaceIds: [f.owner.workspaceId] as const, operations: ["host.describe"] as const, isCurrent: () => true};
  const call = (input: HeadlessExternalUserInputRequest["input"]) => questions.execute({version: HEADLESS_CONTRACT_VERSION,
    operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION, input}, registration, () => true);
  assert.equal(reads, 0);
  for (const templateId of ["training-settings", "sources"] as const) {
    const prepared = await call({action: "prepare", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId,
      idempotencyKey: randomUUID(), templateId});
    assert(prepared.result.ok && prepared.result.value.kind === "prepared"); const requestKey = prepared.result.value.requestKey;
    assert.equal(reads, 0, "Locators and training preferences do not scan Data.");
    await call({action: "begin", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey, templateId});
    await new Promise<void>(resolve => setImmediate(resolve));
    const pending = await call({action: "status", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey});
    assert(pending.result.ok && pending.result.value.kind === "pending"); const question = pending.result.value.question;
    assert.equal(question.target.workspaceId, f.owner.workspaceId); assert.equal(question.target.clientId, f.owner.registeredClientId);
    assert.equal(question.kind, "form"); assert.equal(reads, templateId === "sources" ? 1 : 0);
    const values = templateId === "sources" ? [{fieldId: "sources", value: ["import.one"]}] :
      [{fieldId: "max_steps", value: 8}, {fieldId: "batch_size", value: 1}, {fieldId: "learning_rate", value: 0.0002}, {fieldId: "seed", value: 0}];
    const acknowledged = await questions.executeApp({version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
      input: {action: "answer", answer: {version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "answer", values}}},
      {...principal, key: {}, isCurrent: () => true});
    assert(acknowledged.result.ok && acknowledged.result.value.kind === "acknowledged");
    await new Promise<void>(resolve => setImmediate(resolve)); await new Promise<void>(resolve => setImmediate(resolve));
    const result = await call({action: "result", target: question.target});
    assert(result.result.ok && result.result.value.kind === "resolved");
    assert.equal(result.result.value.answer.kind, "answer");
    if (result.result.value.answer.kind === "answer") assert.deepEqual(result.result.value.answer.values, values);
    assert.equal((await assembly.inspect()).phase, "idle");
  }
  assert.equal(f.state.reads + f.state.forwards + f.state.policies + f.state.reviews, 0);
});

for (const hostMode of ["desktop", "managed"] as const)
for (const sourceMode of ["foreign", "own-then", "active-value", "revoked", "rejected"] as const)
test(`${hostMode} original question provider preserves ${sourceMode} metadata custody`, {timeout: 5000}, async t => {
  const f = hostAutomationFixture(), assembly = composeHeadlessHostAutomation(f.options);
  const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: f.owner.registeredClientId}}, f.documents)!;
  root.bindOriginalOwners(Object.freeze({isCurrent: () => true, async observeOriginalSettlement() {return true;}}));
  const principal = {organizationId: f.owner.organizationId, principalId: f.owner.principalId};
  let hooks = 0, started = 0, allowed = true, finish!: () => void, reject!: () => void;
  const held = new Promise<undefined>((resolve, deny) => {finish = () => resolve(undefined); reject = () => deny(Error("Synthetic metadata refusal."));});
  const activeValue = {}, fulfilled = Promise.resolve(activeValue);
  Object.defineProperty(activeValue, "then", {get() {hooks++; return () => {hooks++;};}});
  const raw = sourceMode === "foreign" ? {then() {hooks++;}} : sourceMode === "own-then" ?
    Object.defineProperty(Promise.resolve(undefined), "then", {value() {hooks++;}}) : sourceMode === "active-value" ? fulfilled : held;
  const common = {hostIncarnationId: f.owner.hostIncarnationId,
    workspaces: {async readWorkspace(id: typeof f.owner.workspaceId) {return {workspaceId: id, organizationId: principal.organizationId,
      displayName: "Current workspace", status: "active" as const, createdAt: at, updatedAt: at};}},
    authorization: {async authorizeWorkspaceOperation() {if (!allowed) throw Error("Synthetic permission revoked.");}},
    createNative: root.createRootExternalQuestions, getTemplate: (() => {started++; return raw;}) as never, isOpen: () => true};
  const questions = hostMode === "desktop" ? composeDesktopHeadlessUserInput({...common,
    identity: {...principal, principalDisplayName: "Synthetic user", createdAt: at, updatedAt: at}})! :
    composeManagedHeadlessUserInput({...common, contexts: {getCurrentOrganizationContext: () => principal}})!;
  assert(questions); t.after(() => {questions.close(); assembly.stopAdmission(); finish();});
  const registration = {...principal, purpose: "agent" as const, registeredClientId: f.owner.registeredClientId,
    workspaceIds: [f.owner.workspaceId] as const, operations: ["host.describe"] as const, isCurrent: () => true};
  const call = (input: HeadlessExternalUserInputRequest["input"]) => questions.execute({version: HEADLESS_CONTRACT_VERSION,
    operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION, input}, registration, () => true);
  const prepared = await call({action: "prepare", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId,
    idempotencyKey: randomUUID(), templateId: "system-details"}); assert(prepared.result.ok && prepared.result.value.kind === "prepared");
  const requestKey = prepared.result.value.requestKey;
  await call({action: "begin", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey, templateId: "system-details"});
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(started, 1); assert.equal(hooks, 0); assert.equal(await questions.observeOriginalSettlement(), sourceMode === "active-value");
  if (sourceMode === "revoked") {allowed = false; finish();}
  if (sourceMode === "rejected") reject();
  await new Promise<void>(resolve => setImmediate(resolve)); await new Promise<void>(resolve => setImmediate(resolve));
  const view = await call({action: "status", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey});
  assert(!view.result.ok || view.result.value.kind !== "pending", "Unknown or refused metadata cannot publish a question.");
  questions.close();
  const unknown = sourceMode === "foreign" || sourceMode === "own-then";
  assert.equal(await questions.observeOriginalSettlement(), !unknown);
  if (unknown) assert.notEqual((await assembly.inspect()).phase, "idle", "Presentation closure cannot retire the original unknown read.");
  assert.equal(hooks + f.state.forwards + f.state.reads + f.state.policies + f.state.reviews, 0);
  // Unknown-return fixtures start no OS process, file read or native worker.
  // Their unresolved Promise is deliberately not converted into cleanup proof.
});
