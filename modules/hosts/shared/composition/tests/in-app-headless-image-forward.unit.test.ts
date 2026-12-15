import assert from "node:assert/strict";
import test from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, parseHeadlessBuildPlanProposal,
  type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import {composeInAppHeadlessForward} from "../composeInAppHeadlessForward";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {OrdinaryImageToolAutomation} from "../ordinaryTrainingAutomation";
import {hostAutomationFixture} from "./headless-host-automation.fixture";
import {imageToolFixture, type ImageToolFixtureAssembly} from "./headless-image-tool-actions.fixture";
import type {composeHeadlessImageToolActions} from "../headlessImageToolActions";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {HeadlessToolCallOutcome} from "../../../../application/ports/headless-tools";

function fixture(changeSource?: (source: object) => unknown) {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("image-app"), organizationId = createOrganizationId("image-app");
  const state = {current: true, allowed: true, calls: 0, ordinary: 0, hooks: 0, grants: 0, decline: false,
    onRun: async () => {}, onGrant: async () => {}, returned: undefined as unknown};
  const caller: InAppAssistantCaller = {key: {}, hostIncarnationId, organizationId, workspaceId, principalId: "synthetic-person",
    registeredClientId: randomUUID(), isCurrent: () => state.current, authorize: async () => state.allowed};
  const target = {hostIncarnationId, workspaceId, fingerprint: "a".repeat(64), approvalRevision: 2, step: 1}, taskId = randomUUID();
  const read = {version, operation: "models.image-task", input: {hostIncarnationId, workspaceId, taskId}} as const;
  const step = {version, operation: "plan.run-step", input: target} as const;
  const status = {ok: true, operation: "models.image-task", value: {workspaceId, taskId, status: "running"}} as const;
  const started = {ok: true, value: {fingerprint: target.fingerprint, approvalRevision: target.approvalRevision, step: target.step,
    kind: "started", operation: "models.generate-image", reference: {workspaceId, taskId}, expiresAt: Date.now() + 60000}};
  const source = {hostIncarnationId, async run(request: unknown, scope: unknown, current: () => boolean) {
    assert.equal(this, source); assert.deepEqual(scope, {organizationId, workspaceId, principalId: caller.principalId, registeredClientId: caller.registeredClientId});
    assert.equal(current(), true); state.calls++; await state.onRun();
    if (state.decline) return undefined;
    return state.returned ?? ((request as {operation: string}).operation === "plan.run-step" ? started : status);
  }};
  const options: Parameters<typeof composeInAppHeadlessForward>[0] = {
    async resolveGrant() {state.grants++; await state.onGrant(); return state.allowed ? {registeredClientId: caller.registeredClientId,
      organizationId: caller.organizationId, principalId: caller.principalId, workspaceIds: [caller.workspaceId],
      operations: HEADLESS_READ_OPERATIONS, planReview: true, isCurrent: () => state.current} : undefined;},
    async read() {state.ordinary++; return {ok: false, code: "headless.not-found"};},
    planReview: {hostIncarnationId, allowModelImageGeneration: true, allowModelImageImport: true,
      async execute() {return {ok: false, code: "headless.stale"};}, async runStep() {state.ordinary++;
        return {result: {ok: false, code: "headless.not-started"}};}},
  };
  Object.defineProperty(options, "imageActions", {value: changeSource ? changeSource(source) : source, configurable: true, enumerable: true});
  const forward = composeInAppHeadlessForward(options);
  return {state, caller, target, taskId, read, step, status, started, source, options, forward};
}

test("an optional original app image source is inert at construction and routes exact current image replies", async () => {
  const f = fixture(); assert.equal(f.state.calls + f.state.grants, 0);
  assert.deepEqual(await f.forward(f.caller, f.read), f.status); assert.equal(f.state.calls, 1); assert.equal(f.state.ordinary, 0);
  assert.deepEqual(await f.forward(f.caller, {...f.step, transient: {prompt: "Synthetic private scene"}}), f.started);
  assert.equal(f.state.calls, 2); assert.equal(f.state.ordinary, 0);
});

test("only a known explicit image-source decline preserves ordinary non-image plan routing", async () => {
  const f = fixture(); f.state.decline = true;
  assert.deepEqual(await f.forward(f.caller, f.step), {ok: false, code: "headless.not-started"});
  assert.equal(f.state.calls, 1); assert.equal(f.state.ordinary, 1);
  assert.equal((await f.forward(f.caller, {...f.step, transient: {prompt: "Never send this to ordinary execution"}})).ok, false);
  assert.equal(f.state.ordinary, 1);
  assert.equal((await f.forward(f.caller, f.read)).ok, false); assert.equal(f.state.ordinary, 1);
});

for (const changed of ["source", "caller"] as const)
test(`queued ${changed} withdrawal after a known decline cannot enter the ordinary handler`, async () => {
  const f = fixture(); f.state.decline = true;
  let armed = false, checks = 0, withdrawals = 0;
  f.state.onRun = async () => {armed = true;};
  Object.defineProperty(f.caller, "isCurrent", {value: () => {
    // After the original source return: first current check, fresh grant's
    // before/after checks, then the final image current check. Queue withdrawal
    // only at that final check, before the outer await can resume fallback.
    if (armed && ++checks === 4) queueMicrotask(() => {
      withdrawals++;
      if (changed === "source") Object.defineProperty(f.options, "imageActions", {value: {...f.source}});
      else f.state.current = false;
    });
    return f.state.current;
  }});
  assert.equal((await f.forward(f.caller, f.step)).ok, false);
  assert.equal(withdrawals, 1); assert.equal(f.state.calls, 1);
  assert.equal(f.state.ordinary, 0, "a stale decline cannot select ordinary business entry");
});

for (const kind of ["inherited", "active", "proxy", "missing", "wrong-host"] as const)
test(`an invalid ${kind} image source cannot run a hook or select ordinary execution`, async () => {
  let hooks = 0;
  const f = fixture(source => kind === "inherited" ? Object.create(source) : kind === "active" ?
    Object.defineProperty({hostIncarnationId: (source as {hostIncarnationId: string}).hostIncarnationId}, "run",
      {enumerable: true, get() {hooks++; throw Error("PRIVATE");}}) : kind === "proxy" ? new Proxy(source, {getPrototypeOf() {hooks++; throw Error("PRIVATE");}}) :
    kind === "missing" ? {} : {...source, hostIncarnationId: randomUUID()});
  assert.equal((await f.forward(f.caller, f.read)).ok, false);
  assert.equal((await f.forward(f.caller, f.step)).ok, false);
  assert.equal(hooks, 0); assert.equal(f.state.calls + f.state.ordinary, 0);
});

test("source replacement or authority and caller-scope withdrawal cannot expose a delayed image reply", async () => {
  for (const kind of ["source", "permission", "workspace", "client", "actor", "host", "delivery"] as const) {
    const f = fixture(), signal = new AbortController();
    f.state.onRun = async () => {
      if (kind === "source") Object.defineProperty(f.options, "imageActions", {value: {...f.source}});
      if (kind === "permission") f.state.allowed = false;
      if (kind === "workspace") Object.defineProperty(f.caller, "workspaceId", {value: createWorkspaceId("other")});
      if (kind === "client") Object.defineProperty(f.caller, "registeredClientId", {value: randomUUID()});
      if (kind === "actor") Object.defineProperty(f.caller, "principalId", {value: "another-person"});
      if (kind === "host") Object.defineProperty(f.caller, "hostIncarnationId", {value: randomUUID()});
      if (kind === "delivery") signal.abort();
    };
    assert.equal((await f.forward(f.caller, f.read, signal.signal)).ok, false, kind);
    assert.equal(f.state.calls, 1); assert.equal(f.state.ordinary, 0);
  }
});

for (const kind of ["accessor", "proxy", "debug", "wrong-task"] as const)
test(`a ${kind} image result is refused without executing data hooks or ordinary fallback`, async () => {
  const f = fixture(); let hooks = 0;
  f.state.returned = kind === "accessor" ? Object.defineProperty({ok: true, operation: f.read.operation}, "value",
    {enumerable: true, get() {hooks++; throw Error("PRIVATE");}}) : kind === "proxy" ? new Proxy(f.status, {getPrototypeOf() {hooks++; throw Error("PRIVATE");}}) :
    kind === "debug" ? {...f.status, debug: "PRIVATE"} : {...f.status, value: {...f.status.value, taskId: randomUUID()}};
  assert.equal((await f.forward(f.caller, f.read)).ok, false); assert.equal(hooks, 0); assert.equal(f.state.ordinary, 0);
});

test("a missing image source preserves ordinary requests and denies image requests", async () => {
  const f = fixture(() => undefined);
  assert.deepEqual(await f.forward(f.caller, f.step), {ok: false, code: "headless.not-started"});
  assert.deepEqual(await f.forward(f.caller, {version, operation: "host.describe", input: {}}), {ok: false, code: "headless.not-found"});
  assert.equal((await f.forward(f.caller, f.read)).ok, false); assert.equal(f.state.calls, 0); assert.equal(f.state.ordinary, 2);
});

for (const kind of ["undefined", "thenable", "throw", "hooked-promise"] as const)
test(`a ${kind} source outcome cannot masquerade as an original asynchronous decline`, async () => {
  let hooks = 0, calls = 0;
  const f = fixture(source => ({...source, run() {
    calls++;
    if (kind === "throw") throw Error("PRIVATE");
    if (kind === "undefined") return undefined;
    if (kind === "thenable") return {then() {hooks++; throw Error("PRIVATE");}};
    const original = Promise.resolve(undefined);
    Object.defineProperty(original, "then", {get() {hooks++; throw Error("PRIVATE");}}); return original;
  }}));
  assert.equal((await f.forward(f.caller, f.step)).ok, false); assert.equal(f.state.ordinary, 0);
  assert.equal(calls, 1); assert.equal(hooks, 0);
});

test("a currentness callback cannot substitute an active source before original entry", async () => {
  const f = fixture(); let hooks = 0;
  Object.defineProperty(f.caller, "isCurrent", {value: () => {
    Object.defineProperty(f.source, "run", {configurable: true, get() {hooks++; throw Error("PRIVATE");}}); return true;
  }});
  assert.equal((await f.forward(f.caller, f.read)).ok, false);
  assert.equal(hooks, 0); assert.equal(f.state.calls + f.state.ordinary, 0);
});

function originalAppAssembly() {
  let originalRun!: ReturnType<typeof composeHeadlessImageToolActions>["run"], current = () => true, allowed = () => true;
  let caller!: InAppAssistantCaller;
  const assemble: ImageToolFixtureAssembly = ({documents, host, scope}) => {
    const base = hostAutomationFixture(documents); Object.defineProperty(base.options.host, "hostIncarnationId", {value: host});
    const assembly = composeHeadlessHostAutomation({...base.options, catalog: {enablePlanReview: true, enableModelTaskControl: true, enableImageActions: true,
      async forward() {assert.fail("The app must reuse its original private forward.");}}});
    const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: scope.registeredClientId}}, documents); assert.ok(root);
    root.bindOriginalOwners({async observeOriginalSettlement() {return true;}, isCurrent: () => true});
    caller = {...scope, key: {}, hostIncarnationId: host, isCurrent: () => current(), authorize: async () => allowed()};
    const imageActions = {hostIncarnationId: host, run: (...args: Parameters<typeof originalRun>) => originalRun(...args)};
    const forward = composeInAppHeadlessForward({imageActions,
      async resolveGrant(actual) {assert.equal(actual, caller); return allowed() ? {...scope, workspaceIds: [scope.workspaceId], operations: HEADLESS_READ_OPERATIONS,
        planReview: true, isCurrent: () => current()} : undefined;},
      async read() {assert.fail("Image actions do not select the ordinary read route.");},
      planReview: {hostIncarnationId: host, allowModelImageGeneration: true, allowModelImageImport: true,
        async execute() {assert.fail("These exact plans are already separately approved.");},
        async runStep() {assert.fail("The original image family must own these steps.");}},
    });
    const rootEntry = root.createRootToolEntry({isCurrent: () => current(), forward: (...args) => forward(caller, ...args)}); assert.ok(rootEntry);
    return {broker: assembly.broker, invocationScope: assembly.originals, rootEntry, admission: assembly.admission};
  };
  return {assemble, bind(f: Awaited<ReturnType<typeof imageToolFixture>>) {
    originalRun = f.family.run; current = () => f.f.state.current; allowed = () => f.f.state.allowed; return caller;
  }};
}

async function startAppImage(f: Awaited<ReturnType<typeof imageToolFixture>>) {
  assert.ok(f.assembled);
  const automation = new OrdinaryImageToolAutomation(f.assembled.admission), context = () =>
    ({signal: new AbortController().signal, isCurrent: () => f.f.state.current});
  const owner: HeadlessAutomationOwner = {...f.f.effect.target.scope, hostIncarnationId: f.target.hostIncarnationId,
    automationId: randomUUID(), isCurrent: () => f.f.state.current};
  const original = f.invocationScope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(f.startInput)}, context()); assert.ok(original);
  const outcome = await automation.start(owner, {
    invoke() {const entered = f.assembled!.rootEntry.run(() => original.invoke()); assert.ok(entered.entered); return entered.value;},
    isSettled: () => original.isSettled(),
  }, async result => {if (result.kind !== "started") throw result.error; return result.acknowledgement;});
  assert.equal(outcome.kind, "reply"); if (outcome.kind !== "reply") throw Error("Original app image reply missing.");
  const result = JSON.parse(outcome.resultJson); assert.equal(result.ok, true); assert.equal(result.value.operation, "models.generate-image");
  return {automation, owner, context, original, taskId: result.value.reference.taskId as string};
}

for (const storage of ["Core", "SQLite"] as const)
test(`${storage} the original app forward keeps image generation, progress, review and separately approved import in one lane`, async t => {
  const source = originalAppAssembly(), f = await imageToolFixture(t, storage, undefined, source.assemble); source.bind(f); assert.ok(f.assembled);
  const {automation, owner, context, original, taskId} = await startAppImage(f);
  assert.equal(await automation.observeOriginalSettlement(), false);
  assert.equal((await f.assembled.admission.acquire({...owner, automationId: randomUUID()})).kind, "busy");
  const read = {name: "aisb_model_workflow", argumentsJson: JSON.stringify({...f.target, selection: {kind: "image-task", taskId}})};
  const progress = f.assembled.rootEntry.run(() => original.controlTask!(read, context())); assert.ok(progress.entered);
  const status = await progress.value as HeadlessToolCallOutcome; assert.equal(status.kind, "reply");
  if (status.kind === "reply") assert.equal(JSON.parse(status.resultJson).value.taskId, taskId);
  assert.equal(f.app.native.submissions, 1); assert.equal(await automation.observeOriginalSettlement(), false);
  f.app.native.terminal = true;
  const inspect = f.assembled.rootEntry.run(() => original.controlTask!({...read,
    argumentsJson: JSON.stringify({...f.target, selection: {kind: "image-outputs", taskId}})}, context())); assert.ok(inspect.entered);
  const reviewed = await inspect.value as HeadlessToolCallOutcome; assert.equal(reviewed.kind, "reply"); if (reviewed.kind !== "reply") return;
  const review = JSON.parse(reviewed.resultJson); assert.equal(review.ok, true); assert.equal(review.value.importApprovalRequired, true);
  assert.equal(Object.keys(await f.imageRecords()).length, 0); assert.equal(await automation.observeOriginalSettlement(), true);
  const proposal = {...f.target, steps: [{operation: "models.import-images", idempotencyKey: randomUUID(), name: "Synthetic app image",
    taskId, reviewDigest: review.value.reviewDigest, images: review.value.images}]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, f.target.hostIncarnationId, {allowLocalFileSave: false, allowModelImageImport: true}); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const target = {hostIncarnationId: f.target.hostIncarnationId, fingerprint, scope: f.f.effect.target.scope};
  assert.ok((await f.plans.propose({target, proposal, isCurrent: () => f.f.state.current})).ok); assert.ok((await f.decide(fingerprint)).ok);
  const save = f.invocationScope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...f.target, fingerprint, approvalRevision: 2, step: 1})}, context()); assert.ok(save);
  const saved = await automation.start({...owner, automationId: randomUUID()}, {
    invoke() {const entered = f.assembled!.rootEntry.run(() => save.invoke()); assert.ok(entered.entered); return entered.value;}, isSettled: () => save.isSettled(),
  }, async result => {if (result.kind !== "started") throw result.error; return result.acknowledgement;});
  assert.equal(saved.kind, "reply"); if (saved.kind === "reply") assert.equal(JSON.parse(saved.resultJson).value.operation, "models.import-images");
  assert.equal(Object.keys(await f.imageRecords()).length, 1); assert.equal(f.app.native.submissions, 1);
  assert.equal(await automation.observeOriginalSettlement(), true);
  assert.equal(JSON.stringify([status, reviewed, saved]).includes(f.directory), false);
  assert.equal(JSON.stringify([status, reviewed, saved]).includes(f.f.prompt), false);
});

for (const storage of ["Core", "SQLite"] as const)
test(`${storage} the app image Stop uses the exact retained task and does not claim physical completion`, async t => {
  const source = originalAppAssembly(), f = await imageToolFixture(t, storage, undefined, source.assemble); source.bind(f); assert.ok(f.assembled);
  const {automation, owner, context, original, taskId} = await startAppImage(f);
  const cancel = {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...f.startInput, imagePrompt: undefined, cancelImageTaskId: taskId})};
  const entered = f.assembled.rootEntry.run(() => original.controlTask!(cancel, context())); assert.ok(entered.entered);
  const stopped = await entered.value as HeadlessToolCallOutcome; assert.equal(stopped.kind, "reply");
  if (stopped.kind === "reply") assert.equal(JSON.parse(stopped.resultJson).value.physicalCompletion, "not-proven");
  assert.equal(f.app.native.cancellations, 1);
  assert.equal((await f.assembled.admission.acquire({...owner, automationId: randomUUID()})).kind, "busy");
  // Only the original observer sees this controlled native cancellation exit.
  assert.equal(await automation.observeOriginalSettlement(), true);
});
