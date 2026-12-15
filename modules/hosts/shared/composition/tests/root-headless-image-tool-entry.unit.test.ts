import assert from "node:assert/strict";
import test from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {AsyncLocalStorage} from "node:async_hooks";
import {createRootHeadlessToolEntry, type RootHeadlessToolContext} from "../rootHeadlessToolEntry";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {OrdinaryImageToolAutomation} from "../ordinaryTrainingAutomation";
import {hostAutomationFixture} from "./headless-host-automation.fixture";
import {imageToolFixture, type ImageToolFixtureAssembly} from "./headless-image-tool-actions.fixture";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {HeadlessToolCallOutcome} from "../../../../application/ports/headless-tools";
import {HEADLESS_TOOL_RESULT_BYTES} from "../../../../adapters/transport/headless-mcp/headlessToolCatalogLimits";
import {parseHeadlessBuildPlanProposal} from "../../../../contracts/headless";
import type {HeadlessCatalogForward} from "../../../../adapters/transport/headless-mcp/headlessCatalogForwarding";

function rootImageAssembly(onExternalForward = () => {}, rootCurrent = () => true): ImageToolFixtureAssembly {
  return ({documents, host, scope, forward}) => {
    const base = hostAutomationFixture(documents); Object.defineProperty(base.options.host, "hostIncarnationId", {value: host});
    const assembly = composeHeadlessHostAutomation({...base.options, catalog: {enablePlanReview: true, enableModelTaskControl: true, enableImageActions: true,
      async forward() {onExternalForward(); return {ok: false as const, code: "headless.forbidden" as const};}}});
    assert.equal("createRootToolEntry" in assembly, false);
    const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: scope.registeredClientId}}, documents); assert.ok(root);
    root.bindOriginalOwners({async observeOriginalSettlement() {return true;}, isCurrent: () => true});
    const rootEntry = root.createRootToolEntry({forward, isCurrent: rootCurrent}); assert.ok(rootEntry);
    return {broker: assembly.broker, invocationScope: assembly.originals, rootEntry, admission: assembly.admission};
  };
}

for (const storage of ["Core", "SQLite"] as const)
test(`${storage} a proven pre-Root image refusal closes only its empty original frame`, async t => {
  let live = true;
  const f = await imageToolFixture(t, storage, undefined, rootImageAssembly(() => {}, () => live)); assert.ok(f.assembled);
  const automation = new OrdinaryImageToolAutomation(f.assembled.admission);
  const owner: HeadlessAutomationOwner = {...f.f.effect.target.scope, hostIncarnationId: f.target.hostIncarnationId,
    automationId: randomUUID(), isCurrent: () => true};
  const original = f.invocationScope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(f.startInput)},
    {signal: new AbortController().signal, isCurrent() {live = false; return true;}}); assert.ok(original);
  const result = await automation.start(owner, {
    invoke() {const entered = f.assembled!.rootEntry.run(() => original.invoke()); assert.ok(entered.entered); return entered.value;},
    isSettled: () => original.isSettled(),
  }, async outcome => {if (outcome.kind !== "started") throw outcome.error; return outcome.acknowledgement;});
  assert.equal(result.kind, "reply"); if (result.kind === "reply") assert.equal(JSON.parse(result.resultJson).ok, false);
  assert.equal(f.app.native.submissions + f.app.native.installedStarts + f.app.native.ordinaryStarts, 0);
  assert.equal(f.originals.length, 0);
  assert.equal(await automation.observeOriginalSettlement(), true);
});

async function startRootImage(f: Awaited<ReturnType<typeof imageToolFixture>>) {
  assert.ok(f.assembled);
  const {admission, rootEntry} = f.assembled, automation = new OrdinaryImageToolAutomation(admission);
  const owner: HeadlessAutomationOwner = {...f.f.effect.target.scope, hostIncarnationId: f.target.hostIncarnationId,
    automationId: randomUUID(), isCurrent: () => f.f.state.current};
  const context = () => ({signal: new AbortController().signal, isCurrent: () => f.f.state.current});
  const original = f.invocationScope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(f.startInput)}, context()); assert.ok(original);
  const invocation = Object.freeze({invoke() {const outcome = rootEntry.run(() => original.invoke()); assert.ok(outcome.entered); return outcome.value;},
    isSettled: () => original.isSettled()});
  const result = await automation.start(owner, invocation, async outcome => {
    assert.equal(f.f.state.current, true);
    if (outcome.kind !== "started") throw outcome.error; return outcome.acknowledgement;
  });
  assert.equal(result.kind, "reply"); if (result.kind !== "reply") throw Error("No original image acknowledgment.");
  return {admission, rootEntry, automation, owner, context, original, result};
}

test("private Root entry is passive and preserves the same original async return and receiver", async () => {
  const contexts = new AsyncLocalStorage<RootHeadlessToolContext>(); let calls = 0;
  const original = Promise.resolve({ok: false, code: "headless.forbidden"} as const);
  const options = {isCurrent() {assert.equal(this, options); calls++; return true;},
    forward() {assert.equal(this, options); return original;}};
  const dependencies = {isHostCurrent() {assert.equal(this, dependencies); calls++; return true;},
    enter<T>(context: RootHeadlessToolContext, action: () => T) {assert.equal(this, dependencies); return contexts.run(context, action);}};
  const entry = createRootHeadlessToolEntry(dependencies, options); assert.ok(entry); assert.equal(calls, 0);
  let reviewDenial!: Promise<void>;
  const returned = entry.run(() => {
    const context = contexts.getStore(); assert.ok(context);
    reviewDenial = assert.rejects(context.requestReview());
    return context.forward({} as never);
  });
  assert.ok(returned.entered); assert.equal(returned.value, original); assert.equal(await returned.value, await original);
  await reviewDenial;
  assert.equal(contexts.getStore(), undefined); assert.equal(entry.isCurrent(), true);
});

test("overlapping Root runs preserve separate original entry facts and async contexts", async () => {
  const contexts = new AsyncLocalStorage<RootHeadlessToolContext>();
  let resume!: () => void, first!: RootHeadlessToolContext, second!: RootHeadlessToolContext;
  const wait = new Promise<void>(resolve => {resume = resolve;});
  const original = Promise.resolve({ok: false, code: "headless.forbidden"} as const);
  const entry = createRootHeadlessToolEntry({isHostCurrent: () => true,
    enter: <T>(context: RootHeadlessToolContext, action: () => T) => contexts.run(context, action)},
    {isCurrent: () => true, forward: () => original}); assert.ok(entry);
  const pending = entry.run(async () => {
    first = contexts.getStore()!; assert.ok(Object.isFrozen(first)); assert.equal(first.didEnterForward(), false);
    await wait; assert.equal(contexts.getStore(), first); assert.equal(first.didEnterForward(), false);
    const returned = first.forward({} as never); assert.equal(returned, original); return returned;
  }); assert.ok(pending.entered);
  const next = entry.run(() => {
    second = contexts.getStore()!; assert.notEqual(second, first); assert.equal(second.didEnterForward(), false);
    return second.forward({} as never);
  }); assert.ok(next.entered); assert.equal(next.value, original);
  assert.equal(second.didEnterForward(), true); assert.equal(first.didEnterForward(), false);
  resume(); await pending.value;
  assert.equal(first.didEnterForward(), true); assert.equal(second.didEnterForward(), true);
  assert.equal(contexts.getStore(), undefined);
});

function rootToolHarness(forward: HeadlessCatalogForward, isCurrent = () => true) {
  const f = hostAutomationFixture(), assembly = composeHeadlessHostAutomation(f.options);
  const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: f.owner.registeredClientId}}, f.documents); assert.ok(root);
  root.bindOriginalOwners({async observeOriginalSettlement() {return true;}, isCurrent: () => true});
  const entry = root.createRootToolEntry({forward, isCurrent}); assert.ok(entry);
  const automation = new OrdinaryImageToolAutomation(assembly.admission);
  return {...f, assembly, entry, automation};
}

for (const outcome of ["throw", "opaque", "denied"] as const)
test(`an actually entered Root callback with ${outcome} outcome cannot fence an empty frame`, async () => {
  let entered = 0;
  const f = rootToolHarness(() => {
    entered++;
    if (outcome === "throw") throw Error("PRIVATE");
    return outcome === "opaque" ? {} as never : Promise.resolve({ok: false, code: "headless.forbidden"} as const);
  });
  const original = f.assembly.originals.tools.prepare({name: "aisb_host_describe", argumentsJson: "{}"},
    {signal: new AbortController().signal, isCurrent: () => true}); assert.ok(original);
  await f.automation.start(f.owner, {
    invoke() {const selected = f.entry.run(() => original.invoke()); assert.ok(selected.entered); return selected.value;},
    isSettled: () => original.isSettled(),
  }, async result => {if (result.kind !== "started") throw result.error; return result.acknowledgement;});
  assert.equal(entered, 1); assert.equal(await f.automation.observeOriginalSettlement(), false);
  assert.equal((await f.assembly.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
});

for (const kind of ["participant", "fault"] as const)
test(`a pre-Root refusal never clears an original ${kind}`, async () => {
  let live = true, entered = 0, retained = false, closed = false;
  const f = rootToolHarness(async () => {entered++; return {ok: false, code: "headless.forbidden"};}, () => live);
  const participant = {invoke() {throw Error("Not invoked by observation.");}, async isSettled() {return closed;}};
  const original = f.assembly.originals.tools.prepare({name: "aisb_host_describe", argumentsJson: "{}"},
    {signal: new AbortController().signal, isCurrent() {
      if (!retained) retained = f.assembly.originals.retainOriginalInvocation(kind === "participant" ? participant : {} as never);
      live = false; return true;
    }}); assert.ok(original);
  await f.automation.start(f.owner, {
    invoke() {const selected = f.entry.run(() => original.invoke()); assert.ok(selected.entered); return selected.value;},
    isSettled: () => original.isSettled(),
  }, async result => {if (result.kind !== "started") throw result.error; return result.acknowledgement;});
  assert.equal(entered, 0); assert.equal(retained, kind === "participant");
  assert.equal(await f.automation.observeOriginalSettlement(), false);
  assert.equal((await f.assembly.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  closed = true;
  assert.equal(await f.automation.observeOriginalSettlement(), kind === "participant");
});

test("Root entry denies incomplete, inherited, active and proxy callbacks without their hooks", () => {
  let hooks = 0;
  const good = {forward: async () => ({ok: false, code: "headless.forbidden"} as const), isCurrent: () => true};
  const dependencies = {isHostCurrent: () => true, enter: <T>(_context: RootHeadlessToolContext, action: () => T) => action()};
  for (const options of [{}, Object.create(good), {...good, extra: true}, {isCurrent: true, forward: good.forward},
    Object.defineProperty({isCurrent: good.isCurrent}, "forward", {enumerable: true, get() {hooks++; throw Error("PRIVATE");}}),
    new Proxy(good, {getPrototypeOf() {hooks++; throw Error("PRIVATE");}}),
    {...good, forward: new Proxy(good.forward, {apply() {hooks++; throw Error("PRIVATE");}})}])
    assert.equal(createRootHeadlessToolEntry(dependencies, options as typeof good), undefined);
  assert.equal(hooks, 0);
});

test("Root entry fences callback replacement, withdrawal and synchronous reentry", () => {
  let alive = true, calls = 0, entry!: NonNullable<ReturnType<typeof createRootHeadlessToolEntry>>;
  const options = {forward: async () => ({ok: false, code: "headless.forbidden"} as const), isCurrent: () => alive};
  const dependencies = {isHostCurrent: () => {
    assert.deepEqual(entry.run(() => {calls++;}), {entered: false}); return true;
  }, enter: <T>(_context: RootHeadlessToolContext, action: () => T) => action()};
  entry = createRootHeadlessToolEntry(dependencies, options)!; assert.ok(entry);
  assert.deepEqual(entry.run(() => {calls++; return 7;}), {entered: true, value: 7}); assert.equal(calls, 1);
  alive = false; assert.deepEqual(entry.run(() => {calls++;}), {entered: false});
  alive = true; assert.equal(entry.isCurrent(), true); assert.equal(calls, 1);
  options.forward = async () => ({ok: false, code: "headless.forbidden"});
  assert.equal(entry.isCurrent(), false); assert.deepEqual(entry.run(() => {calls++;}), {entered: false}); assert.equal(calls, 1);
});

test("a Root currentness callback cannot substitute the captured forward or return asynchronous authority", () => {
  let changed = false, effects = 0;
  const options = {forward: async () => ({ok: false, code: "headless.forbidden"} as const), isCurrent() {
    if (changed) options.forward = async () => ({ok: false, code: "headless.forbidden"}); return true;
  }};
  const dependencies = {isHostCurrent: () => true, enter: <T>(_context: RootHeadlessToolContext, action: () => T) => action()};
  const entry = createRootHeadlessToolEntry(dependencies, options); assert.ok(entry); changed = true;
  assert.deepEqual(entry.run(() => {effects++;}), {entered: false}); assert.equal(effects, 0);
  for (const value of [false, undefined, 1, Promise.resolve(true)]) {
    const invalid = createRootHeadlessToolEntry(dependencies, {...options, isCurrent: () => value as boolean}); assert.ok(invalid);
    assert.deepEqual(invalid.run(() => {effects++;}), {entered: false});
  }
  assert.equal(effects, 0);
});

for (const frozen of [false, true]) test(`image opt-in remains optional with ${frozen ? "frozen" : "mutable"} original catalog identity`, async () => {
  const f = hostAutomationFixture();
  const catalog = {enablePlanReview: true, ...f.options.catalog};
  const assembly = composeHeadlessHostAutomation({...f.options, catalog: frozen ? Object.freeze(catalog) : catalog});
  const published = assembly.broker.listTools(); assert.ok(published); assert.equal(JSON.stringify(published).includes('"image-inputs"'), false);
  if (!frozen) {
    Object.defineProperty(catalog, "enableImageActions", {value: true, enumerable: true});
    assert.deepEqual(assembly.broker.listTools(), published);
    assert.equal((await assembly.broker.call({name: "aisb_host_describe", argumentsJson: "{}"},
      {signal: new AbortController().signal, isCurrent: () => true})).kind, "not-dispatched");
  }
  assert.deepEqual({reads: f.state.reads, forwards: f.state.forwards, policies: f.state.policies, reviews: f.state.reviews},
    {reads: 0, forwards: 0, policies: 0, reviews: 0});
});

for (const malformed of ["accessor", "proxy", "inherited", "oversized", "wrong-shape"])
test(`fixed image acknowledgment refuses ${malformed} data while original native work remains held`, async () => {
  const f = hostAutomationFixture(), assembly = composeHeadlessHostAutomation(f.options);
  let hooks = 0;
  const good = {kind: "reply", resultJson: "{}", isError: false};
  const value = malformed === "accessor" ? Object.defineProperty({kind: "reply", isError: false}, "resultJson",
      {enumerable: true, get() {hooks++; throw Error("PRIVATE");}}) :
    malformed === "proxy" ? new Proxy(good, {getPrototypeOf() {hooks++; throw Error("PRIVATE");}}) :
    malformed === "inherited" ? Object.create(good) :
    malformed === "oversized" ? {...good, resultJson: "x".repeat(HEADLESS_TOOL_RESULT_BYTES + 1)} : {...good, isError: "no"};
  const automation = new OrdinaryImageToolAutomation(assembly.admission);
  const invocation = {invoke: () => Promise.resolve(value as HeadlessToolCallOutcome), isSettled: () => Promise.resolve(false)};
  let exposed = 0;
  await assert.rejects(automation.start(f.owner, invocation, async outcome => {
    if (outcome.kind === "failed") throw outcome.error; exposed++; return outcome.acknowledgement;
  }));
  assert.equal(exposed, 0); assert.equal(hooks, 0);
  assert.equal(await automation.observeOriginalSettlement(), false);
  assert.equal((await assembly.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
});

for (const storage of ["Core", "SQLite"] as const)
test(`${storage} original shared image acknowledgment retains its lane through current same-task controls`, async t => {
  let externalForwards = 0;
  const assemble = rootImageAssembly(() => {externalForwards++;});
  const f = await imageToolFixture(t, storage, undefined, assemble); assert.ok(f.assembled);
  const {admission, rootEntry, automation, owner, context, original, result} = await startRootImage(f);
  assert.equal(result.kind, "reply"); assert.equal(externalForwards, 0); assert.equal(f.app.native.submissions, 1);
  assert.equal(await automation.observeOriginalSettlement(), false);
  assert.equal((await admission.acquire({...owner, automationId: randomUUID()})).kind, "busy");
  assert.equal(result.kind, "reply"); if (result.kind !== "reply") return;
  const taskId = JSON.parse(result.resultJson).value.reference.taskId;
  const control = {name: "aisb_model_workflow", argumentsJson: JSON.stringify({...f.target, selection: {kind: "image-task", taskId}})};
  assert.ok(original.controlTask);
  const foreign = rootEntry.run(() => original.controlTask!({...control, argumentsJson: JSON.stringify({...f.target,
    selection: {kind: "image-task", taskId: randomUUID()}})}, context())); assert.ok(foreign.entered);
  const refused = await foreign.value as HeadlessToolCallOutcome;
  assert.equal(refused.kind, "reply"); if (refused.kind === "reply") assert.equal(JSON.parse(refused.resultJson).ok, false);
  const progress = rootEntry.run(() => original.controlTask!(control, context())); assert.ok(progress.entered);
  const read = await progress.value as HeadlessToolCallOutcome; assert.equal(read.kind, "reply");
  assert.equal(await automation.observeOriginalSettlement(), false); assert.equal(f.app.native.submissions, 1);
  f.app.native.terminal = true;
  const output = rootEntry.run(() => original.controlTask!({...control, argumentsJson: JSON.stringify({...f.target,
    selection: {kind: "image-outputs", taskId}})}, context())); assert.ok(output.entered);
  const reviewed = await output.value as HeadlessToolCallOutcome; assert.equal(reviewed.kind, "reply");
  if (reviewed.kind !== "reply") return;
  const images = JSON.parse(reviewed.resultJson).value; assert.equal(images.importApprovalRequired, true);
  assert.equal(Object.keys(await f.imageRecords()).length, 0);
  assert.equal(await automation.observeOriginalSettlement(), true);
  const proposal = {...f.target, steps: [{operation: "models.import-images", idempotencyKey: randomUUID(), name: "Synthetic Root image",
    taskId, reviewDigest: images.reviewDigest, images: images.images}]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, f.target.hostIncarnationId, {allowLocalFileSave: false, allowModelImageImport: true}); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const target = {hostIncarnationId: f.target.hostIncarnationId, fingerprint, scope: f.f.effect.target.scope};
  assert.ok((await f.plans.propose({target, proposal, isCurrent: () => f.f.state.current})).ok);
  assert.ok((await f.decide(fingerprint)).ok);
  const save = f.invocationScope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...f.target,
    fingerprint, approvalRevision: 2, step: 1})}, context()); assert.ok(save);
  const saved = await automation.start({...owner, automationId: randomUUID()}, {
    invoke() {const entered = rootEntry.run(() => save.invoke()); assert.ok(entered.entered); return entered.value;}, isSettled: () => save.isSettled(),
  }, async outcome => {if (outcome.kind !== "started") throw outcome.error; return outcome.acknowledgement;});
  assert.equal(saved.kind, "reply"); if (saved.kind === "reply") assert.equal(JSON.parse(saved.resultJson).value.kind, "committed");
  assert.equal(Object.keys(await f.imageRecords()).length, 1); assert.equal(f.app.native.submissions, 1);
  assert.equal(await automation.observeOriginalSettlement(), true);
  assert.doesNotMatch(JSON.stringify([result, read, reviewed, saved]), new RegExp(f.f.prompt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(JSON.stringify([result, read, reviewed, saved]).includes(f.directory), false);
  const next = await admission.acquire({...owner, automationId: randomUUID()}); assert.equal(next.kind, "admitted");
  if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
});

for (const storage of ["Core", "SQLite"] as const)
test(`${storage} Root Stop acknowledgment retains capacity until independent original completion is observed`, async t => {
  const f = await imageToolFixture(t, storage, undefined, rootImageAssembly());
  const {admission, rootEntry, automation, owner, context, original, result} = await startRootImage(f);
  const taskId = JSON.parse(result.resultJson).value.reference.taskId; assert.ok(original.controlTask);
  assert.equal(await automation.observeOriginalSettlement(), false);
  const cancel = {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...f.startInput, imagePrompt: undefined, cancelImageTaskId: taskId})};
  for (let index = 0; index < 2; index++) {
    const entered = rootEntry.run(() => original.controlTask!(cancel, context())); assert.ok(entered.entered);
    const stopped = await entered.value as HeadlessToolCallOutcome; assert.equal(stopped.kind, "reply");
    if (stopped.kind === "reply") {
      const value = JSON.parse(stopped.resultJson).value;
      assert.equal(value.physicalCompletion, "not-proven"); assert.equal(value.replayed, index > 0);
    }
  }
  assert.equal(f.app.native.cancellations, 1); assert.equal(Object.keys(await f.imageRecords()).length, 0);
  assert.equal((await admission.acquire({...owner, automationId: randomUUID()})).kind, "busy");
  // The controlled native cancellation independently confirms exit. Only this
  // original observer can release capacity; neither Stop acknowledgment did.
  assert.equal(await automation.observeOriginalSettlement(), true);
});
