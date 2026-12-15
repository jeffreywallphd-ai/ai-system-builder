import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {imageExecutionFixture, imageApplicationFixture} from "./headless-image-generation-execution.fixture";
import {composeApprovedImageGenerationExecution, type ApprovedImageExecutionResult} from "../headlessImageGenerationExecution";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {composeOriginalModelInvocationScope} from "../originalModelInvocationScope";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {ExclusiveAutomationAdmissionService} from "../../../../application/services/headless-automation/exclusive-automation-admission.service";
import type {HeadlessCatalogForward} from "../../../../adapters/transport/headless-mcp/registerHeadlessToolCatalog";
import {createStructuredHeadlessImageTaskStore, inspectStructuredHeadlessImageTask} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import {HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessOperationStore";
import {composeApprovedImageTaskControls} from "../headlessImageGenerationTaskControls";

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} image issue and acceptance preserve one exact causal reference without granting native custody`, async t => {
    const f = await imageExecutionFixture(t, storage);
    const inspect = () => f.documents.runInOwnedTransaction!(owner => inspectStructuredHeadlessImageTask(owner.forOrganization(f.effect.target.scope.organizationId), f.effect), () => {});
    assert.deepEqual(await inspect(), {kind: "none"});
    const issued = await f.begin(); assert.equal(issued.kind, "new"); if (issued.kind !== "new") return;
    assert.deepEqual(await inspect(), {kind: "unconfirmed", taskId: issued.taskId});
    assert.equal(await issued.accept("image.native.original"), true);
    assert.equal(await issued.accept("image.native.substitute"), false);
    const expected = {kind: "accepted", taskId: issued.taskId, nativeRequestId: "image.native.original"};
    assert.deepEqual(await inspect(), expected);
    const prepares = f.state.prepares; f.state.source = false;
    assert.deepEqual(await f.begin(), expected); assert.equal(f.state.prepares, prepares);
    assert.deepEqual(await createStructuredHeadlessImageTaskStore(f.options).begin({...f.effect, approvalRevision: 2}, () => true), expected);
    assert.equal((await f.scoped.listDocuments("headless/images/plan-tasks")).length, 1);
    assert.equal("invoke" in expected, false); assert.equal("isSettled" in expected, false);
  });

  test(`${storage} simultaneous image issues admit one live continuation and cannot adopt an unknown issue`, async t => {
    const f = await imageExecutionFixture(t, storage), results = await Promise.all([f.begin(), f.begin()]);
    assert.equal(results.filter(row => row.kind === "new").length, 1);
    assert.equal(results.filter(row => row.kind === "unconfirmed").length, 1);
    const issued = results.find(row => row.kind === "new"); assert.ok(issued && issued.kind === "new");
    const next = createStructuredHeadlessImageTaskStore(f.options);
    assert.deepEqual(await next.begin(f.effect, () => true), {kind: "unconfirmed", taskId: issued.taskId});
    assert.equal("accept" in (await next.begin(f.effect, () => true)), false);
    assert.equal((await f.scoped.listDocuments("headless/images/plan-tasks")).length, 1);
  });

  test(`${storage} source and permission refusal roll back the original image issue`, async t => {
    for (const change of ["source", "permission", "withdraw", "metadata"] as const) {
      const f = await imageExecutionFixture(t, storage);
      if (change === "source") f.state.source = false;
      if (change === "permission") f.state.allowed = false;
      if (change === "withdraw") f.state.onPolicy = () => {f.state.current = false;};
      if (change === "metadata") f.state.transform = original => ({...original, input: {...original.input, settings: {...original.input.settings, seed: 2}}});
      assert.equal((await f.begin()).kind, "denied", change);
      assert.equal((await f.scoped.listDocuments("headless/images/plan-tasks")).length, 0, change);
    }
  });

  test(`${storage} private image outcome history survives caller withdrawal without permitting a new effect`, async t => {
    const f = await imageExecutionFixture(t, storage), issued = await f.begin(); assert.equal(issued.kind, "new"); if (issued.kind !== "new") return;
    f.state.allowed = false; f.state.current = false;
    assert.equal(await issued.accept("image.native.original"), true);
    assert.equal((await f.begin()).kind, "denied");
    const row = await f.documents.runInOwnedTransaction!(owner => inspectStructuredHeadlessImageTask(owner.forOrganization(f.effect.target.scope.organizationId), f.effect), () => {});
    assert.deepEqual(row, {kind: "accepted", taskId: issued.taskId, nativeRequestId: "image.native.original"});
  });

  test(`${storage} image no-start is a one-use terminal declaration with no reset or accepted native reference`, async t => {
    const f = await imageExecutionFixture(t, storage), issued = await f.begin(); assert.equal(issued.kind, "new"); if (issued.kind !== "new") return;
    assert.equal(await issued.finishNoStart(() => true), true); assert.equal(await issued.accept("image.native.foreign"), false);
    assert.deepEqual(await f.begin(), {kind: "not-started", taskId: issued.taskId});
    assert.equal((await f.begin({...f.effect, request: {...f.effect.request, input: {...f.effect.request.input, idempotencyKey: randomUUID()}}})).kind, "denied");
  });

  test(`${storage} forged image budget counters refuse admission without removing history`, async t => {
    const f = await imageExecutionFixture(t, storage);
    const prior = await f.begin(); assert.equal(prior.kind, "new");
    const counts = await f.scoped.listDocuments<{used: number}>("headless/images/plan-task-counts"); assert.equal(counts.length, 1);
    // Controlled boundary seed; production exposes no quota editing operation.
    await f.scoped.writeDocument(counts[0].namespace, counts[0].key, {used: HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE}, {expectedRevision: counts[0].revision});
    // The original counter's revision/used mismatch refuses rather than trusting a forged allowance.
    const fresh = {...f.effect, step: 2, request: {...f.effect.request, input: {...f.effect.request.input, idempotencyKey: randomUUID()}}};
    assert.equal((await f.begin(fresh)).kind, "denied");
    assert.equal((await f.scoped.listDocuments("headless/images/plan-tasks")).length, 1);
  });
}

function executionOptions(f: Awaited<ReturnType<typeof imageExecutionFixture>>, app: ReturnType<typeof imageApplicationFixture>,
  originals: {retainOriginalInvocation(invocation: HeadlessAutomationInvocation<unknown>): boolean}) {
  return {documents: f.documents, rootDirectory: "/controlled/image-execution", now: () => f.state.time, originals,
    async authorize(owner: Parameters<typeof f.options.authorize>[0], target: typeof f.effect.target) {
      assert.equal(owner.organizationId, undefined); await f.state.onPolicy(owner);
      return f.state.allowed && JSON.stringify(target.scope) === JSON.stringify(f.effect.target.scope) && target.hostIncarnationId === f.effect.target.hostIncarnationId;
    }, async prepare(_owner: Parameters<typeof f.options.prepare>[0], request: typeof f.effect.request) {return f.state.source ? request : undefined;},
    async getRuntime() {return {generation: app.generation, admission: app.admission};}};
}
const queryFor = (effect: Awaited<ReturnType<typeof imageExecutionFixture>>["effect"]) => ({target: effect.target, approvalRevision: effect.approvalRevision, step: effect.step});

test("shared source capture rejects a proxy before reflection and cannot register or dispatch it", async t => {
  const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f); let hooks = 0, retains = 0;
  app.admission.originalCheckpointSource = new Proxy({resolveCheckpoint: app.admission.resolveCheckpoint, isResolutionSettled: () => true}, {
    getPrototypeOf() {hooks++; return Object.prototype;}, ownKeys() {hooks++; return [];},
    getOwnPropertyDescriptor() {hooks++; return undefined;}});
  const execution = composeApprovedImageGenerationExecution(executionOptions(f, app, {retainOriginalInvocation() {retains++; return true;}}));
  assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "unconfirmed");
  assert.equal(hooks, 0); assert.equal(retains, 0); assert.equal(app.native.submissions + app.native.installedStarts, 0);
});

for (const storage of ["Core", "SQLite"] as const) test(`${storage} source-only closure releases its own original participant while independent work retains the shared lane`, async t => {
  const f = await imageExecutionFixture(t, storage), app = imageApplicationFixture(f);
  let sourceClosed = false, otherClosed = false, forward!: HeadlessCatalogForward;
  const originalResolver = app.admission.resolveCheckpoint;
  const resolveCheckpoint: typeof originalResolver = async (...args) => {
    try {return await originalResolver(...args);} finally {sourceClosed = true;}
  };
  app.admission.resolveCheckpoint = resolveCheckpoint;
  app.admission.originalCheckpointSource = Object.freeze({resolveCheckpoint, isResolutionSettled: () => sourceClosed});
  app.native.beforeResolve = async () => {f.state.allowed = false;};
  const broker = createHeadlessToolBroker({enablePlanReview: true, forward: (...args) => forward(...args)});
  const originals = composeOriginalModelInvocationScope(broker);
  const retained: HeadlessAutomationInvocation<unknown>[] = [];
  const execution = composeApprovedImageGenerationExecution(executionOptions(f, app, {retainOriginalInvocation(original) {
    retained.push(original); return originals.retainOriginalInvocation(original);
  }}));
  let independent: HeadlessAutomationInvocation<unknown>;
  forward = originals.bindOriginalForward(async () => {
    independent = Object.freeze({async invoke() {}, async isSettled() {return otherClosed;}});
    assert.equal(originals.retainOriginalInvocation(independent), true);
    assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => f.state.current)).kind, "unconfirmed");
    return {ok: false, code: "headless.forbidden"};
  });
  const signal = new AbortController().signal;
  const original = originals.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({
    hostIncarnationId: f.effect.target.hostIncarnationId, workspaceId: f.effect.target.scope.workspaceId,
    fingerprint: f.effect.target.fingerprint, approvalRevision: f.effect.approvalRevision, step: 1})}, {signal, isCurrent: () => f.state.current});
  assert.ok(original);
  const admission = new ExclusiveAutomationAdmissionService({hostIncarnationId: f.effect.target.hostIncarnationId, isAdmissionReady: () => true});
  const owner = {...f.effect.target.scope, hostIncarnationId: f.effect.target.hostIncarnationId, automationId: randomUUID(), isCurrent: () => f.state.current};
  const acquired = admission.tryAcquire(owner); assert.equal(acquired.kind, "admitted"); if (acquired.kind !== "admitted") return;
  await acquired.lease.call(original, signal);
  assert.equal(sourceClosed, true); assert.equal(retained.length, 1); assert.equal(await retained[0].isSettled(), true);
  assert.equal(app.native.submissions + app.native.installedStarts, 0);
  assert.equal(await original.isSettled(), false); assert.equal(acquired.lease.retire(), false);
  assert.equal(admission.tryAcquire({...owner, automationId: randomUUID()}).kind, "busy");
  otherClosed = true;
  assert.equal(await original.isSettled(), true); assert.equal(await acquired.lease.observeOriginalSettlement(), true);
  assert.equal(acquired.lease.retire(), true);
  const rows = await f.scoped.listDocuments<{phase: string}>("headless/images/plan-tasks");
  assert.equal(rows.length, 1); assert.equal(rows[0].value.phase, "issued");
});

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} exact approved image executes the original installed task once and replays without private text`, async t => {
    const f = await imageExecutionFixture(t, storage), app = imageApplicationFixture(f), retained: HeadlessAutomationInvocation<unknown>[] = [];
    const options = executionOptions(f, app, {retainOriginalInvocation(original) {retained.push(original); return true;}});
    const execution = composeApprovedImageGenerationExecution(options), query = queryFor(f.effect);
    const result = await execution.runApproved(query, {prompt: f.prompt}, () => f.state.current);
    assert.equal(result.kind, "started", JSON.stringify({kind: result.kind, submissions: app.native.submissions, installedStarts: app.native.installedStarts,
      retained: retained.length, issues: (await f.scoped.listDocuments("headless/images/plan-tasks")).length})); if (result.kind !== "started") return;
    assert.equal(app.native.submissions, 1); assert.equal(app.native.installedStarts, 1); assert.equal(app.native.ordinaryStarts, 0);
    assert.equal(retained.length, 1); assert.equal(await retained[0].isSettled(), false);
    assert.equal(await app.authority.allowsAutomaticFinalization(result.nativeRequestId, f.effect.target.scope.workspaceId), false);
    const replay = await execution.runApproved(query, undefined, () => true);
    assert.deepEqual(replay, {...result, kind: "replayed"}); assert.equal(app.native.submissions, 1); assert.equal(retained.length, 1);
    const stored = JSON.stringify(await f.scoped.listDocuments("headless/images/plan-tasks"));
    assert.equal(stored.includes(f.prompt), false); assert.equal(stored.includes("synthetic.safetensors"), false);
    app.native.terminal = true; assert.equal(await retained[0].isSettled(), true);
    await execution.waitForStarts();
  });
}

test("the actual original model scope and shared admission retain the queued image beyond its start and control ACKs", async t => {
  const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f);
  let forward!: HeadlessCatalogForward, result: ApprovedImageExecutionResult | undefined;
  const broker = createHeadlessToolBroker({enablePlanReview: true, forward: (...args) => forward(...args)});
  const originals = composeOriginalModelInvocationScope(broker);
  const execution = composeApprovedImageGenerationExecution(executionOptions(f, app, originals));
  const controls = composeApprovedImageTaskControls({documents: f.documents, hostIncarnationId: f.effect.target.hostIncarnationId,
    readRetainedTask: execution.readRetainedTask, originals,
    async authorize(owner, scope) {return owner.organizationId === undefined && f.state.allowed && JSON.stringify(scope) === JSON.stringify(f.effect.target.scope);}});
  let readKind: string | undefined, cancelKind: string | undefined;
  app.native.cancelConfirmed = false;
  forward = originals.bindOriginalForward(async () => {
    result = await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => f.state.current);
    if (result.kind === "started") {
      const query = {hostIncarnationId: f.effect.target.hostIncarnationId, workspaceId: f.effect.target.scope.workspaceId, taskId: result.taskId};
      readKind = (await controls.run(query, f.effect.target.scope, "read", () => f.state.current)).kind;
      cancelKind = (await controls.run(query, f.effect.target.scope, "cancel", () => f.state.current)).kind;
    }
    // The private component has no public image ACK contract/route yet.
    return {ok: false, code: "headless.forbidden"};
  });
  const active = new AbortController();
  const original = originals.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({
    hostIncarnationId: f.effect.target.hostIncarnationId, workspaceId: f.effect.target.scope.workspaceId,
    fingerprint: f.effect.target.fingerprint, approvalRevision: f.effect.approvalRevision, step: 1})}, {signal: active.signal, isCurrent: () => f.state.current});
  assert.ok(original);
  const admission = new ExclusiveAutomationAdmissionService({hostIncarnationId: f.effect.target.hostIncarnationId, isAdmissionReady: () => true});
  const owner = {...f.effect.target.scope, hostIncarnationId: f.effect.target.hostIncarnationId, automationId: randomUUID(), isCurrent: () => f.state.current};
  const acquired = admission.tryAcquire(owner); assert.equal(acquired.kind, "admitted"); if (acquired.kind !== "admitted") return;
  await acquired.lease.call(original, active.signal);
  assert.equal(result?.kind, "started"); assert.equal(app.native.submissions, 1);
  assert.equal(readKind, "status"); assert.equal(cancelKind, "cancellation"); assert.equal(app.native.cancellations, 1);
  assert.equal(await original.isSettled(), false); assert.equal(acquired.lease.retire(), false);
  assert.equal(admission.tryAcquire({...owner, automationId: randomUUID()}).kind, "busy");
  f.state.current = f.state.allowed = false; app.native.terminal = true;
  assert.equal(await original.isSettled(), true);
  assert.equal(await acquired.lease.observeOriginalSettlement(), true); assert.equal(acquired.lease.retire(), true);
  assert.equal(app.native.submissions, 1);
});

test("invalid private image text and permission never create an issue or resolve a runtime", async t => {
  for (const change of ["prompt", "negative", "override", "permission", "closed"] as const) {
    const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f); let resolutions = 0, retains = 0;
    const options = executionOptions(f, app, {retainOriginalInvocation() {retains++; return true;}});
    const get = options.getRuntime; options.getRuntime = async () => {resolutions++; return get();};
    const execution = composeApprovedImageGenerationExecution(options);
    let input: unknown = {prompt: f.prompt};
    if (change === "prompt") input = {prompt: "Wrong private text"};
    if (change === "negative") input = {prompt: f.prompt, negativePrompt: ""};
    if (change === "override") input = {prompt: f.prompt, engineHints: {runtimeDeviceMode: "cuda"}};
    if (change === "permission") f.state.allowed = false;
    if (change === "closed") execution.closeAdmission();
    assert.equal((await execution.runApproved(queryFor(f.effect), input, () => f.state.current)).kind, "denied", change);
    assert.equal(resolutions + retains + app.native.submissions, 0, change);
    assert.equal((await f.scoped.listDocuments("headless/images/plan-tasks")).length, 0, change);
  }
});

test("a missing original registry admission and a legacy Start-shaped owner cannot enter image generation", async t => {
  for (const change of ["registration", "legacy"] as const) {
    const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f); let legacy = 0;
    const options = executionOptions(f, app, {retainOriginalInvocation() {return false;}});
    if (change === "legacy") options.getRuntime = async () => ({generation: {prepareApprovedImageGenerationInvocation: async () => {legacy++;}} as never, admission: app.admission});
    const execution = composeApprovedImageGenerationExecution(options);
    assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "unconfirmed");
    assert.equal(legacy + app.native.submissions + app.native.ordinaryStarts, 0);
    assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "unconfirmed");
    assert.equal((await f.scoped.listDocuments("headless/images/plan-tasks")).length, 1);
  }
});

test("unknown original runtime-resolution returns invoke no hooks and never gain retry or dispatch authority", async t => {
  for (const kind of ["thenable", "then", "constructor", "proxy"] as const) {
    const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f); let hooks = 0, resolutions = 0;
    const options = executionOptions(f, app, {retainOriginalInvocation() {assert.fail("Unknown source cannot register a task");}});
    const promise = Promise.resolve({generation: app.generation, admission: app.admission}); let value: unknown = promise;
    if (kind === "thenable") value = {then() {hooks++;}};
    if (kind === "then" || kind === "constructor") Object.defineProperty(promise, kind, {get() {hooks++; return () => {};}});
    if (kind === "proxy") value = new Proxy(promise, {get() {hooks++; return undefined;}});
    options.getRuntime = (() => {resolutions++; return value;}) as typeof options.getRuntime;
    const execution = composeApprovedImageGenerationExecution(options);
    assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "unconfirmed");
    assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "unconfirmed");
    assert.equal(hooks, 0); assert.equal(resolutions, 1); assert.equal(app.native.submissions, 0);
  }
});

test("original stored approval revocation during checkpoint preparation prevents native submission", async t => {
  const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f), retained: HeadlessAutomationInvocation<unknown>[] = [];
  app.native.beforeResolve = async () => {
    const result = await f.review.decide({fingerprint: f.effect.target.fingerprint, expectedRevision: 2, decision: {kind: "revoke"}},
      f.effect.target.hostIncarnationId, f.effect.target.scope, {organizationId: f.effect.target.scope.organizationId,
        principalId: f.effect.target.scope.principalId, channel: "authenticated-chat", isCurrent: () => true, canDecide: async () => true});
    assert.ok(result.ok);
  };
  const execution = composeApprovedImageGenerationExecution(executionOptions(f, app, {retainOriginalInvocation(original) {retained.push(original); return true;}}));
  assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "unconfirmed");
  assert.equal(app.native.submissions + app.native.installedStarts, 0); assert.equal(retained.length, 1);
  const rows = await f.scoped.listDocuments<{phase: string}>("headless/images/plan-tasks"); assert.equal(rows[0].value.phase, "issued");
  assert.equal(await retained[0].isSettled(), false, "No original checkpoint/native cleanup proof may be invented");
});

test("permission loss after queued acceptance preserves its private lineage and denies outward publication", async t => {
  const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f), retained: HeadlessAutomationInvocation<unknown>[] = [];
  const submit = app.client.submitPrompt;
  app.client.submitPrompt = async input => {const result = await submit(input); f.state.allowed = false; return result;};
  const execution = composeApprovedImageGenerationExecution(executionOptions(f, app, {retainOriginalInvocation(original) {retained.push(original); return true;}}));
  assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "denied");
  assert.equal(app.native.submissions, 1);
  const rows = await f.scoped.listDocuments<{phase: string; nativeRequestId: string}>("headless/images/plan-tasks");
  assert.equal(rows[0].value.phase, "accepted"); assert.ok(rows[0].value.nativeRequestId);
  assert.equal(await retained[0].isSettled(), false); app.native.terminal = true; assert.equal(await retained[0].isSettled(), true);
});

test("unknown checkpoint returns stay unconfirmed without hooks, native dispatch or replay", async t => {
  for (const kind of ["thenable", "then", "constructor", "proxy"] as const) {
    const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f); let hooks = 0, resolves = 0;
    const originals: HeadlessAutomationInvocation<unknown>[] = [];
    const promise = Promise.resolve({checkpoint: "synthetic.safetensors"}); let value: unknown = promise;
    if (kind === "thenable") value = {then() {hooks++;}};
    if (kind === "then" || kind === "constructor") Object.defineProperty(promise, kind, {get() {hooks++; return () => {};}});
    if (kind === "proxy") value = new Proxy(promise, {get() {hooks++; return undefined;}});
    app.admission.resolveCheckpoint = (() => {resolves++; return value;}) as typeof app.admission.resolveCheckpoint;
    const execution = composeApprovedImageGenerationExecution(executionOptions(f, app, {retainOriginalInvocation(original) {originals.push(original); return true;}}));
    assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "unconfirmed");
    assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "unconfirmed");
    assert.equal(hooks, 0); assert.equal(resolves, 1); assert.equal(app.native.submissions + app.native.installedStarts, 0);
    assert.equal(originals.length, 1); assert.equal(await originals[0].isSettled(), false);
  }
});

test("closing admission in the supplied current callback prevents image issue and drains its published start frame", async t => {
  const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f);
  const execution = composeApprovedImageGenerationExecution(executionOptions(f, app, {retainOriginalInvocation() {assert.fail("Closed source cannot register");}}));
  let draining: Promise<void> | undefined, checked = false;
  const run = execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => {
    if (!checked) {checked = true; execution.closeAdmission(); draining = execution.waitForStarts();}
    return true;
  });
  assert.equal((await run).kind, "denied"); assert.ok(draining); await draining;
  assert.equal(app.native.submissions, 0); assert.equal((await f.scoped.listDocuments("headless/images/plan-tasks")).length, 0);
});

test("the original image task history ceiling denies a fresh issue without deleting old records", async t => {
  const f = await imageExecutionFixture(t, "Core"); assert.equal((await f.begin()).kind, "new");
  const [counter] = await f.scoped.listDocuments<{used: number}>("headless/images/plan-task-counts");
  for (let used = 2; used <= HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE; used++) {
    await f.scoped.writeDocument(counter.namespace, counter.key, {used}, {expectedRevision: used - 1});
  }
  const fresh = {...f.effect, step: 2, request: {...f.effect.request, input: {...f.effect.request.input, idempotencyKey: randomUUID()}}};
  assert.deepEqual(await f.begin(fresh), {kind: "capacity"});
  assert.equal((await f.scoped.listDocuments("headless/images/plan-tasks")).length, 1);
  assert.equal((await f.scoped.readDocument<{used: number}>(counter.namespace, counter.key))?.value.used, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE);
});

test("final supplied-clock withdrawal withholds started and replayed image publication without releasing native custody", async t => {
  for (const stage of ["started", "replayed"] as const) {
    async function run(revokeAt = Infinity) {
      const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f), retained: HeadlessAutomationInvocation<unknown>[] = [];
      let clocks = 0, armed = stage === "started";
      const options = executionOptions(f, app, {retainOriginalInvocation(original) {retained.push(original); return true;}});
      options.now = () => {if (armed && ++clocks === revokeAt) f.state.current = false; return f.state.time;};
      const execution = composeApprovedImageGenerationExecution(options), query = queryFor(f.effect);
      if (stage === "replayed") {assert.equal((await execution.runApproved(query, {prompt: f.prompt}, () => f.state.current)).kind, "started"); armed = true; clocks = 0;}
      const result = await execution.runApproved(query, stage === "started" ? {prompt: f.prompt} : undefined, () => f.state.current);
      const observed = {kind: result.kind, clocks, revoked: !f.state.current};
      assert.equal(app.native.submissions, 1); assert.equal(retained.length, 1); assert.equal(await retained[0].isSettled(), false);
      app.native.terminal = true; assert.equal(await retained[0].isSettled(), true); await execution.waitForStarts(); return observed;
    }
    const baseline = await run(); assert.equal(baseline.kind, stage); assert.ok(baseline.clocks > 0);
    const withdrawn = await run(baseline.clocks); assert.equal(withdrawn.revoked, true); assert.equal(withdrawn.kind, "denied", stage);
  }
});

test("both original image metadata ingresses reject Proxy and accessor fulfillments before issue or native dispatch", async t => {
  for (const boundary of ["store", "execution"] as const) for (const kind of ["top-proxy", "nested-proxy", "accessor"] as const) {
    const f = await imageExecutionFixture(t, "Core"), app = imageApplicationFixture(f); let hooks = 0;
    const traps = {getPrototypeOf() {hooks++; throw Error("No proxy reflection");}, ownKeys() {hooks++; throw Error("No proxy reflection");},
      getOwnPropertyDescriptor() {hooks++; throw Error("No proxy reflection");}};
    const transform = (request: typeof f.effect.request) => {
      const row = structuredClone(request);
      if (kind === "top-proxy") return new Proxy(row, traps);
      if (kind === "nested-proxy") return {...row, input: {...row.input, model: new Proxy(row.input.model, traps)}};
      Object.defineProperty(row.input, "model", {enumerable: true, get() {hooks++; throw Error("No accessor");}}); return row;
    };
    if (boundary === "store") {f.state.transform = transform; assert.equal((await f.begin()).kind, "denied");}
    else {
      const options = executionOptions(f, app, {retainOriginalInvocation() {assert.fail("Active metadata cannot register");}});
      options.prepare = async (_owner, request) => transform(request);
      const execution = composeApprovedImageGenerationExecution(options);
      assert.equal((await execution.runApproved(queryFor(f.effect), {prompt: f.prompt}, () => true)).kind, "denied");
    }
    assert.equal(hooks, 0, boundary + ":" + kind); assert.equal(app.native.submissions + app.native.installedStarts, 0);
    assert.equal((await f.scoped.listDocuments("headless/images/plan-tasks")).length, 0);
  }
});
