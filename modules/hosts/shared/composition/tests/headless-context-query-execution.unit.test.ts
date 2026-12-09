import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";
import {runPreparedHeadlessContextQuery} from "../headlessContextQueryExecution";

/** Controlled collaborators isolate exact ACK/accept/request-lifetime handoffs.
 * Actual Core + SQLite + both host journeys live in headless-context-result-execution.unit.test.ts. */
function fixture() {
  const question = "Synthetic transient query", taskId = randomUUID();
  const state = {caller: true, host: true, owned: true, accepted: false, acceptAcknowledged: true,
    issue: "issued" as "issued" | "denied" | "unconfirmed", closeBeforeAccept: false,
    observation: "absent" as "absent" | "accepted" | "unconfirmed" | "not-started"};
  const calls = {owner: 0, reserve: 0, issue: 0, accept: 0, nonstart: 0, owned: 0};
  const input = {hostIncarnationId: randomUUID(), workspaceId: createWorkspaceId("workspace.synthetic"), fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
  const context = {organizationId: createOrganizationId("org.synthetic"), principalId: "principal.synthetic", workspaceId: input.workspaceId};
  const compiled = {artifactId: "private/context", artifactDigest: "sha256:" + "b".repeat(64), artifactSizeBytes: 32,
    embeddingModel: {modelRecordId: "model.one", modelUpdatedAt: "2026-11-18T00:00:00.000Z", modelId: "synthetic/embedding", recordDigest: "sha256:" + "c".repeat(64)},
    sources: [{artifactId: "private/source", digest: "sha256:" + "d".repeat(64)}], publicSources: []};
  const prepared = {kind: "context-query", request: {version: HEADLESS_CONTRACT_VERSION, operation: "context.query", input: {
    queryDigest: "sha256:" + createHash("sha256").update(question).digest("hex"), workspaceId: input.workspaceId,
    maximumResults: 3, embeddingDevice: "cpu"}}, expiresAt: Date.now() + 60_000,
    isCurrent: () => state.caller, stillAllowed: async () => state.caller, validateInputs: async () => state.caller,
    inspect: async () => state.observation === "accepted" ? {kind: "accepted", reference: {workspaceId: input.workspaceId, taskId}}
      : {kind: state.observation},
    reserve: async () => {calls.reserve++; return {kind: "new", taskId, sourceDigest: "e".repeat(64), compiled};},
    issue: async () => {calls.issue++; return state.issue;},
    accept: async (selected: string) => {calls.accept++; assert.equal(selected, taskId); state.accepted = true; return state.acceptAcknowledged;},
    recordNotStarted: async () => {calls.nonstart++; return true;},
    readReceipt: async () => ({workspaceId: input.workspaceId, taskId}), publishIfCurrent: async () => state.caller};
  const options: Parameters<typeof runPreparedHeadlessContextQuery>[0] = {prepared: prepared as never,
    request: {version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input} as never, question, context,
    canUse: async () => state.caller, isHostCurrent: () => state.host,
    ownedPolicy: () => async () => {calls.owned++; return state.owned;},
    resolveOwner: async () => {calls.owner++; return {async startAdmittedContextQuery(command, actor, admission) {
      assert.equal(command.query, question); assert.deepEqual(actor, context);
      const issue = await admission.issue();
      if (issue !== "issued") return {kind: issue === "denied" ? "not-started" : "unconfirmed"};
      if (state.closeBeforeAccept) state.caller = false;
      const accepted = await admission.accept(taskId);
      if (!accepted) return {kind: "unconfirmed"};
      assert.equal(admission.isCurrent(), state.host);
      assert.equal(await admission.stillAllowed(), state.host && state.owned);
      return {kind: "accepted", taskId};
    }, async readAdmittedContextQueryTask() {assert.fail("Start cannot observe/adopt status.");}};}};
  return {options, state, calls};
}

test("query ACK is recorded after caller closure, then owned policy replaces request lifetime without releasing the start reply", async () => {
  const f = fixture(); f.state.closeBeforeAccept = true;
  const result = await runPreparedHeadlessContextQuery(f.options);
  assert.deepEqual(result.result, {ok: false, code: "headless.forbidden"});
  assert.equal(f.state.accepted, true); assert.equal(f.calls.accept, 1); assert.equal(f.calls.owned, 1);
});

test("lost acceptance acknowledgement cannot switch policy or become a successful start", async () => {
  const f = fixture(); f.state.acceptAcknowledged = false;
  const result = await runPreparedHeadlessContextQuery(f.options);
  assert.deepEqual(result.result, {ok: false, code: "headless.operation-unconfirmed"});
  assert.equal(f.calls.accept, 1); assert.equal(f.calls.owned, 0);
});

test("unknown issue never records acceptance or authorizes replacement work", async () => {
  const f = fixture(); f.state.issue = "unconfirmed";
  assert.deepEqual((await runPreparedHeadlessContextQuery(f.options)).result, {ok: false, code: "headless.operation-unconfirmed"});
  f.state.observation = "unconfirmed";
  assert.deepEqual((await runPreparedHeadlessContextQuery({...f.options, question: undefined})).result, {ok: false, code: "headless.operation-unconfirmed"});
  assert.equal(f.calls.issue, 1); assert.equal(f.calls.reserve, 1); assert.equal(f.calls.accept, 0);
});

test("query text bounds/hash are checked before resolving any owner or reserving work; replay needs no question", async () => {
  const f = fixture();
  for (const question of [undefined, "Other", "x".repeat(2001), "\ud800"])
    assert.equal((await runPreparedHeadlessContextQuery({...f.options, question})).result.ok, false);
  assert.equal(f.calls.owner + f.calls.reserve, 0);
  f.state.observation = "accepted";
  const replay = await runPreparedHeadlessContextQuery({...f.options, question: undefined});
  assert.equal(replay.result.ok, true); assert.equal(f.calls.owner + f.calls.reserve, 0);
});


async function originalFixture() {
  const f = fixture(), owner = await f.options.resolveOwner(); assert.ok(owner); f.calls.owner = 0;
  const state = {prepared: 0, retained: 0, invoked: 0, closed: false, physical: false, acceptRetention: true};
  let invocation: import("../../../../application/ports/headless-automation").HeadlessAutomationInvocation<unknown> | undefined;
  const pair = {
    async resolveStart(): Promise<import("../headlessContextQueryExecution").PrepareOriginalHeadlessContextQuery | undefined> {return (...args) => {
      state.prepared++;
      const cap = Object.freeze({async invoke() {state.invoked++; assert.equal(state.retained, 1);
        try {return await owner.startAdmittedContextQuery(...args);} finally {state.closed = true;}},
        isSettled: async () => state.closed && state.physical});
      return cap;
    };},
    retain(value: import("../../../../application/ports/headless-automation").HeadlessAutomationInvocation<unknown>): unknown {state.retained++; invocation = value; return state.acceptRetention;},
  };
  f.options.originalInvocation = pair as NonNullable<typeof f.options.originalInvocation>;
  return {...f, pair, original: state, getInvocation: () => invocation};
}

test("selected query registers before effects and keeps physical closure independent of accepted Start", async () => {
  const f = await originalFixture();
  const result = await runPreparedHeadlessContextQuery(f.options); assert.equal(result.result.ok, true);
  assert.equal(f.calls.owner, 0); assert.equal(f.calls.issue, 1); assert.equal(f.original.invoked, 1);
  const cap = f.getInvocation()!; assert.equal(await cap.isSettled(), false);
  const before = {...f.calls}; f.state.host = false; f.original.physical = true;
  assert.equal(await cap.isSettled(), true); assert.deepEqual(f.calls, before);
});

test("selected query declining retention never invokes or issues and never falls back", async () => {
  const f = await originalFixture(); f.original.acceptRetention = false;
  assert.deepEqual((await runPreparedHeadlessContextQuery(f.options)).result, {ok: false, code: "headless.operation-unconfirmed"});
  assert.equal(f.original.prepared, 1); assert.equal(f.original.retained, 1); assert.equal(f.original.invoked, 0);
  assert.equal(f.calls.owner + f.calls.issue + f.calls.accept, 0);
});

for (const mode of ["missing", "async-factory", "async-retain", "drift"] as const)
test(`selected query ${mode} cannot enter an untracked query`, async () => {
  const f = await originalFixture(), pair = f.pair;
  if (mode === "missing") pair.resolveStart = async () => undefined;
  if (mode === "async-factory") pair.resolveStart = async () => (async () => undefined) as never;
  if (mode === "async-retain") pair.retain = (async () => true) as never;
  if (mode === "drift") pair.retain = () => {pair.resolveStart = async () => undefined; return true;};
  assert.deepEqual((await runPreparedHeadlessContextQuery(f.options)).result, {ok: false, code: "headless.operation-unconfirmed"});
  assert.equal(f.original.invoked, 0); assert.equal(f.calls.owner + f.calls.issue, 0);
});

test("selected query replay does not resolve, prepare or retain another invocation", async () => {
  const f = await originalFixture(); f.state.observation = "accepted";
  assert.equal((await runPreparedHeadlessContextQuery({...f.options, question: undefined})).result.ok, true);
  assert.equal(f.calls.owner + f.original.prepared + f.original.retained + f.original.invoked, 0);
});

test("selected query refuses malformed options without evaluating hooks", async () => {
  let hooks = 0;
  const active = {get originalInvocation() {hooks++; throw new Error("No getter.");}};
  const inherited = Object.create({originalInvocation: {}});
  const pair = {get resolveStart() {hooks++; throw new Error("No getter.");}, retain: () => true};
  const proxy = new Proxy({}, {get() {hooks++; throw new Error("No proxy.");}});
  const values = [active, inherited, proxy, ...[null, false, 1, "selected", [], pair, proxy,
    {resolveStart: async () => undefined, retain: () => true, extra: true}].map(originalInvocation => ({originalInvocation}))];
  for (const value of values) assert.deepEqual(await runPreparedHeadlessContextQuery(value as never),
    {result: {ok: false, code: "headless.operation-unconfirmed"}});
  assert.equal(hooks, 0);
});
