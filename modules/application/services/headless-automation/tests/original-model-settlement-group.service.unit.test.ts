import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {OriginalModelSettlementGroupService} from "../original-model-settlement-group.service";
import {ExclusiveAutomationAdmissionService} from "../exclusive-automation-admission.service";
import type {OriginalModelSettlementWitness} from "../../../ports/headless-automation";
import type {PreparedRuntimeOrdinaryTrainingTask, RuntimeTaskRegistryPort} from "../../../ports/runtime";
import {OriginalOrdinaryTrainingSession} from "../../../use-cases/model/original-ordinary-training";
import type {OriginalOrdinaryTrainingOptions} from "../../../use-cases/model/original-ordinary-training";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {TaskType} from "../../../../contracts/runtime";
import type {ModelTrainingRequest} from "../../../../contracts/model";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";

function originalTraining(unsupported = false) {
  const state = {native: false, allowed: true, starts: 0, reads: 0, cancels: 0, refreshes: 0};
  const workspaceId = createWorkspaceId("workspace.original-group"), requestId = "training.original.group";
  const cap: PreparedRuntimeOrdinaryTrainingTask = {
    async start() {state.starts++; return {requestId, status: "running"};},
    async read() {state.reads++; return {requestId, workspaceId, taskType: TaskType.MODEL_TRAINING,
      concurrencyClass: "cpu-heavy", status: "succeeded"};},
    async cancel() {state.cancels++; return {requestId, status: "cancelled", cancelled: true};},
    isSettled() {return state.native;}, async refreshSettlement() {state.refreshes++; return state.native;},
    releaseUnused() {return state.starts === 0;},
  };
  const deny = async (): Promise<never> => {throw new Error("No generic operation.");};
  const registry: RuntimeTaskRegistryPort = {startTask: deny, getTaskStatus: deny, cancelTask: deny, listTasks: deny,
    async prepareOrdinaryTrainingTask() {return unsupported ? undefined : cap;}};
  const options: OriginalOrdinaryTrainingOptions = {createId: () => requestId, async prepareAdmission() {
    return {assertCurrent() {}, async assertAllowed() {if (!state.allowed) throw new Error("Permission withdrawn.");}};
  }};
  const request: ModelTrainingRequest = {workspaceId, trainingTask: "llm-classification", baseModel: {modelId: "synthetic/base"},
    datasets: [{artifactId: "dataset", splitRole: "train"}], method: "full-finetune", commonParameters: {maxSteps: 1},
    output: {outputModelName: "Synthetic", destination: {local: {enabled: true}}}};
  const session = new OriginalOrdinaryTrainingSession(options, registry, request, () => true);
  const start = async () => {
    try {await session.admit(); await session.start({requestId, workspaceId, taskType: TaskType.MODEL_TRAINING, payload: {}});}
    finally {session.afterApplicationStart();}
  };
  // This direct-session fixture has no staging files or app I/O. Explicitly
  // simulate its successful no-files application cleanup, separately from the
  // native task. Actual application/owned-files regressions live beside TrainModel.
  const completeSyntheticApplicationCleanup = () => session.afterApplicationCleanup();
  return {session, state, workspaceId, start, completeSyntheticApplicationCleanup};
}

test("an empty or open registration group never supplies model completion", () => {
  const empty = new OriginalModelSettlementGroupService(); empty.seal(); assert.equal(empty.isSettled(), false);
  const group = new OriginalModelSettlementGroupService(); let reads = 0;
  assert.equal(group.registerOriginal({isSettled() {reads++; return true;}}), true);
  assert.equal(reads, 0); assert.equal(group.isSettled(), false); group.seal(); assert.equal(reads, 0);
  assert.equal(group.isSettled(), true); assert.equal(reads, 1);
});

test("all original receivers must report a true permanent fact before aggregate confirmation", () => {
  const group = new OriginalModelSettlementGroupService();
  const first = {done: true, isSettled() {assert.equal(this, first); return this.done;}},
    second = {done: false, isSettled() {assert.equal(this, second); return this.done;}};
  assert.equal(group.registerOriginal(first), true); assert.equal(group.registerOriginal(second), true); group.seal();
  assert.equal(group.isSettled(), false); second.done = true; assert.equal(group.isSettled(), true);
  first.isSettled = () => {throw new Error("Historical fact must not be reacquired.");};
  assert.equal(group.isSettled(), true); assert.equal(group.registerOriginal({isSettled: () => true}), false);
});

test("actual original training terminal data and Cancel ACK do not settle its group", async () => {
  const f = originalTraining(), group = new OriginalModelSettlementGroupService();
  assert.equal(group.registerOriginal(f.session), true); await f.start(); group.seal();
  assert.equal((await f.session.read()).status, "succeeded"); assert.equal((await f.session.cancel()).cancelled, true);
  assert.equal(group.isSettled(), false); assert.equal(f.state.refreshes, 0);
  f.state.native = true; await f.session.refreshExecution();
  assert.equal(group.isSettled(), false, "Native completion alone cannot bypass missing app cleanup");
  f.completeSyntheticApplicationCleanup();
  const before = {...f.state}; assert.equal(group.isSettled(), true); assert.deepEqual(f.state, before);
  f.state.allowed = false; assert.equal(group.isSettled(), true);
  await assert.rejects(f.session.business(async () => "private-result"));
});

test("the original producer's positive nonissue fact can close registered unused training", async () => {
  const f = originalTraining(true), group = new OriginalModelSettlementGroupService();
  assert.equal(group.registerOriginal(f.session), true); await assert.rejects(f.start()); group.seal();
  assert.equal(f.state.starts, 0); assert.equal(f.session.provesUnused(), true); assert.equal(group.isSettled(), false);
  f.completeSyntheticApplicationCleanup(); assert.equal(group.isSettled(), true);
});

test("shared admission stays occupied through an original background task and its settlement wait", async () => {
  const f = originalTraining(), group = new OriginalModelSettlementGroupService(); group.registerOriginal(f.session);
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const admission = new ExclusiveAutomationAdmissionService({hostIncarnationId: host, isAdmissionReady: () => true});
  const owner = {hostIncarnationId: host, organizationId: createOrganizationId("original-group"), workspaceId: f.workspaceId,
    principalId: "synthetic", registeredClientId: "synthetic-client", automationId: randomUUID(), isCurrent: () => true};
  const accepted = admission.tryAcquire(owner); assert.equal(accepted.kind, "admitted"); if (accepted.kind !== "admitted") throw Error("Expected admission.");
  let release!: () => void, entered!: () => void;
  const held = new Promise<void>(r => {release = r;}), observing = new Promise<void>(r => {entered = r;});
  const running = accepted.lease.call({async invoke() {await f.start(); group.seal(); return "start-accepted";},
    async isSettled() {entered(); await held; return group.isSettled();}}, new AbortController().signal);
  try {
    await observing; assert.equal(group.isSettled(), false);
    assert.equal(admission.tryAcquire({...owner, automationId: randomUUID()}).kind, "busy");
    assert.equal(accepted.lease.retire(), false);
    f.state.native = true; await f.session.refreshExecution(); f.completeSyntheticApplicationCleanup(); release();
    assert.deepEqual(await running, {kind: "settled", value: "start-accepted"});
    assert.equal(accepted.lease.retire(), true); assert.equal(admission.tryAcquire({...owner, automationId: randomUUID()}).kind, "admitted");
  } finally {release(); await running;}
});

test("an actual original training business frame keeps the group pending even after native proof", async () => {
  const f = originalTraining(), group = new OriginalModelSettlementGroupService(); group.registerOriginal(f.session);
  await f.start(); group.seal();
  let release!: () => void, entered!: () => void;
  const held = new Promise<void>(r => {release = r;}), waiting = new Promise<void>(r => {entered = r;});
  const business = f.session.business(async () => {entered(); await held; return "synthetic-result";});
  try {
    await waiting; f.state.native = true; await f.session.refreshExecution(); f.completeSyntheticApplicationCleanup(); assert.equal(group.isSettled(), false);
    release(); assert.equal(await business, "synthetic-result"); assert.equal(group.isSettled(), true);
  } finally {release(); await business;}
});

test("a failed original cache read stays uncertain without retrying a replacement witness", () => {
  const group = new OriginalModelSettlementGroupService(); let calls = 0;
  const witness: OriginalModelSettlementWitness = {isSettled() {calls++; throw new Error("Synthetic unavailable original fact.");}};
  group.registerOriginal(witness); group.seal(); assert.equal(group.isSettled(), false);
  witness.isSettled = () => true;
  assert.equal(group.isSettled(), false); assert.equal(calls, 1);
});

test("status rows and caller completion flags cannot register an original witness", () => {
  for (const value of [undefined, null, true, {status: "succeeded", settled: true, resourcesClosed: true}, {isSettled: true}]) {
    const group = new OriginalModelSettlementGroupService();
    assert.equal(group.registerOriginal(value as unknown as OriginalModelSettlementWitness), false); group.seal(); assert.equal(group.isSettled(), false);
  }
});

test("getter and Proxy witnesses are refused before their hooks run", () => {
  let hooks = 0;
  const getter = {get isSettled() {hooks++; return () => true;}}, proxy = new Proxy({isSettled: () => true}, {
    getOwnPropertyDescriptor() {hooks++; throw Error("Do not reflect.");}, getPrototypeOf() {hooks++; throw Error("Do not reflect.");}});
  const fn = new Proxy(() => true, {apply() {hooks++; return true;}});
  for (const value of [getter, proxy, {isSettled: fn}, Object.create(proxy)]) {
    const group = new OriginalModelSettlementGroupService(); assert.equal(group.registerOriginal(value), false);
    group.seal(); assert.equal(group.isSettled(), false);
  }
  assert.equal(hooks, 0);
});

test("only synchronous literal Boolean facts are accepted, with rejected native Promises observed safely", async () => {
  let hooks = 0;
  const values = ["true", 1, null, undefined, {get then() {hooks++; throw Error("Do not call.");}}, Promise.reject(new Error("Synthetic"))];
  for (const value of values) {
    const group = new OriginalModelSettlementGroupService();
    assert.equal(group.registerOriginal({isSettled: () => value} as unknown as OriginalModelSettlementWitness), true);
    group.seal(); assert.equal(group.isSettled(), false);
  }
  await Promise.resolve(); assert.equal(hooks, 0);
});

test("method replacement before or during observation cannot qualify a restored or changed witness", () => {
  for (const during of [false, true]) {
    const group = new OriginalModelSettlementGroupService();
    const original = () => {if (during) witness.isSettled = () => true; return true;};
    const witness = {isSettled: original}; group.registerOriginal(witness); group.seal();
    if (!during) witness.isSettled = () => true;
    assert.equal(group.isSettled(), false); witness.isSettled = original; assert.equal(group.isSettled(), false);
  }
});

test("reentrant observation, registration and seal cannot create a positive completion fact", () => {
  for (const action of ["observe", "register", "seal"] as const) {
    const group = new OriginalModelSettlementGroupService();
    group.registerOriginal({isSettled() {
      if (action === "observe") group.isSettled(); else if (action === "register") group.registerOriginal({isSettled: () => true}); else group.seal();
      return true;
    }}); group.seal(); assert.equal(group.isSettled(), false); assert.equal(group.isSettled(), false);
  }
});

test("a later witness cannot replace an earlier original method before group confirmation", () => {
  const group = new OriginalModelSettlementGroupService();
  const original = () => true, first = {isSettled: original};
  const second = {isSettled() {first.isSettled = () => false; return true;}};
  group.registerOriginal(first); group.registerOriginal(second); group.seal();
  assert.equal(group.isSettled(), false);
  first.isSettled = original; assert.equal(group.isSettled(), false);
});

test("duplicate original registration is idempotent, but a late or overflow witness cannot be dropped", () => {
  const group = new OriginalModelSettlementGroupService(), original = {isSettled: () => true};
  for (let at = 0; at < 512; at++) assert.equal(group.registerOriginal(original), true);
  group.seal(); assert.equal(group.isSettled(), true);
  const late = new OriginalModelSettlementGroupService(); late.registerOriginal(original); late.seal();
  assert.equal(late.registerOriginal({isSettled: () => true}), false); assert.equal(late.isSettled(), false);
  const full = new OriginalModelSettlementGroupService();
  for (let at = 0; at < 256; at++) assert.equal(full.registerOriginal({isSettled: () => true}), true);
  assert.equal(full.registerOriginal({isSettled: () => false}), false); full.seal(); assert.equal(full.isSettled(), false);
});
