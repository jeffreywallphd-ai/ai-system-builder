import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {test as nodeTest, type TestContext} from "node:test";
import {composeDesktopHost, type ComposeDesktopHostOptions} from "../composeDesktopHost";
import {composeHostAutomationAdmission} from "../../../shared/composition/composeHostAutomationAdmission";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {DurableAutomationAdmissionPort, DurableAutomationAdmissionResult, HeadlessAutomationInvocation,
  HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {ContextManagementTransportCommand} from "../../../../contracts/context-management";
import {
  DESKTOP_MODEL_DOWNLOAD_REQUEST_CHANNEL, DESKTOP_MODEL_DOWNLOAD_START_REQUEST_CHANNEL,
  DESKTOP_MODEL_TRAIN_REQUEST_CHANNEL, DESKTOP_MODEL_VALIDATE_REQUEST_CHANNEL, DESKTOP_MODEL_LIST_REQUEST_CHANNEL,
  createDesktopModelDownloadRequest, createDesktopModelDownloadStartRequest, createDesktopModelTrainRequest,
  createDesktopModelValidateRequest, createDesktopModelListRequest,
  DESKTOP_CONTEXT_MANAGEMENT_EXECUTE_REQUEST_CHANNEL, createDesktopContextManagementExecuteRequest,
  DESKTOP_DATASET_PREPARE_TRAINING_START_REQUEST_CHANNEL, createDesktopPrepareTrainingDatasetStartRequest,
  DESKTOP_IMAGE_GENERATION_START_REQUEST_CHANNEL, createDesktopImageGenerationStartRequest,
} from "../../../../contracts/ipc";

const test = (name: string, run: (t: TestContext) => void | Promise<void>) => nodeTest(name, {timeout: 20_000}, run);

async function fixture(t: TestContext, configured = true, competing = true) {
  const f = await trainingPublicFixture(cleanup => t.after(cleanup), true);
  const environment = {COMFYUI_AUTO_INSTALL: process.env.COMFYUI_AUTO_INSTALL, COMFYUI_INSTALL_ROOT: process.env.COMFYUI_INSTALL_ROOT};
  // A missing binding must fail safely, even on a machine with a real image
  // installation. Never let a regression install software or use that runtime.
  process.env.COMFYUI_AUTO_INSTALL = "0"; process.env.COMFYUI_INSTALL_ROOT = join(f.folder, "absent-image-runtime");
  t.after(() => {for (const [key, value] of Object.entries(environment)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }});
  const hostId = randomUUID(); assert(isHeadlessHostIncarnationId(hostId));
  const assembly = composeHostAutomationAdmission({documents: f.documents, hostIncarnationId: hostId,
    isHostCurrent: () => true, isAdmissionReady: () => true});
  const owner: HeadlessAutomationOwner = {hostIncarnationId: hostId, organizationId: f.identity.organizationId,
    principalId: f.identity.principalId, workspaceId: f.workspaceId, registeredClientId: "synthetic-external",
    automationId: randomUUID(), isCurrent: () => true};
  const reservation = configured && competing ? await assembly.admission.acquire(owner) : undefined;
  assert(!reservation || reservation.kind === "admitted");
  const observed: HeadlessAutomationOwner[] = [], acquisitionKinds: string[] = [];
  type Admitted = Extract<DurableAutomationAdmissionResult, {kind: "admitted"}>;
  let hook: ((value: Admitted) => Promise<DurableAutomationAdmissionResult | void>) | undefined;
  const port: DurableAutomationAdmissionPort = {async acquire(value) {
    assert.equal(this, port); observed.push(value);
    const result = await assembly.admission.acquire(value); acquisitionKinds.push(result.kind);
    return result.kind === "admitted" ? await hook?.(result) ?? result : result;
  }};
  const profile = {admission: port, hostIncarnationId: hostId, registeredClientId: "synthetic-desktop-models"};
  const options: ComposeDesktopHostOptions = {localIdentity: f.identity, persistence: f, runtimeDataRootDirectory: f.folder,
    now: () => "2026-12-09T00:00:00.000Z", logSink() {},
    // A broken wiring regression cannot start an installed worker or model.
    pythonRuntimeLaunch: {command: "__unavailable_root_fixture_runtime__", args: ["absent.py"], cwd: f.folder},
    ...(configured ? {ordinaryModelAutomationAdmission: profile} : {}),
  };
  const host = composeDesktopHost(options);
  f.attachHost({async shutdownBackgroundTasks() {
    if (reservation?.kind === "admitted") assert.equal(await reservation.lease.retire(), "retired");
    await host.shutdownBackgroundTasks();
  }});
  const handlers = new Map<string, Function>();
  host.registerDesktopIpc({ipcMain: {handle(channel, handler) {handlers.set(channel, handler);}},
    senderTrust: {isTrustedSender: () => true}, storageRootDirectory: f.folder, runtimeRootDirectory: join(f.folder, "runtime")});
  const invoke = async (channel: {value: string}, request: unknown): Promise<any> => {
    const handler = handlers.get(channel.value); assert.ok(handler); return Reflect.apply(handler, undefined, [{}, request]);
  };
  return {...f, host, options, profile, port, observed, assembly, invoke, acquisitionKinds,
    onAcquired(value: typeof hook) {hook = value;}};
}

async function modelEntries(f: Awaited<ReturnType<typeof fixture>>) {
  const download = {workspaceId: f.workspaceId, provider: "huggingface" as const, modelRecordId: "model.root-download",
    modelId: "synthetic/root-model", revision: "a".repeat(40), displayName: "Synthetic root model"};
  return [
    () => f.invoke(DESKTOP_MODEL_DOWNLOAD_START_REQUEST_CHANNEL, createDesktopModelDownloadStartRequest(download)),
    () => f.invoke(DESKTOP_MODEL_DOWNLOAD_REQUEST_CHANNEL, createDesktopModelDownloadRequest(download)),
    () => f.invoke(DESKTOP_MODEL_VALIDATE_REQUEST_CHANNEL, createDesktopModelValidateRequest({workspaceId: f.workspaceId, modelRecordId: f.model.modelRecordId})),
    () => f.invoke(DESKTOP_MODEL_TRAIN_REQUEST_CHANNEL, createDesktopModelTrainRequest({workspaceId: f.workspaceId,
      trainingTask: "llm-classification", baseModel: {provider: "huggingface", modelId: "fixture/base"},
      datasets: [{artifactId: "dataset.synthetic", splitRole: "train"}], method: "full-finetune", commonParameters: {maxSteps: 1},
      output: {outputModelName: "Synthetic root training", destination: {local: {enabled: true}}}})),
  ];
}

function assertRuntimeCold(f: Awaited<ReturnType<typeof fixture>>) {
  const entries = f.host.getFeatureLifecycleState();
  for (const key of ["runtime-task-registry", "comfyui-image-runtime", "artifact-local"])
    assert.equal(entries.find(entry => entry.featureKey === key)?.loaded, false, key);
  assert.equal(f.reads(), 0, "Busy admission must precede provider discovery.");
}

test("actual Desktop Root IPC routes all four Model starts through the same original admission before runtime work", async t => {
  const f = await fixture(t);
  for (const enter of await modelEntries(f)) {
    const result = await enter(); assert.equal(result.ok, false, JSON.stringify(result));
    assertRuntimeCold(f);
  }
  assert.equal(f.observed.length, 4);
  for (const owner of f.observed) {
    assert.equal(owner.hostIncarnationId, f.profile.hostIncarnationId); assert.equal(owner.registeredClientId, f.profile.registeredClientId);
    assert.equal(owner.organizationId, f.identity.organizationId); assert.equal(owner.principalId, f.identity.principalId);
    assert.equal(owner.workspaceId, f.workspaceId); assert.equal(owner.isCurrent(), true);
  }
  assert.equal(new Set(f.observed.map(owner => owner.automationId)).size, 4);
  assert.equal((await f.assembly.inspect()).phase, "reserved");
});

test("Root captures Model profile and original port receiver before lazy entry", async t => {
  const f = await fixture(t), hostId = f.profile.hostIncarnationId, clientId = f.profile.registeredClientId;
  let replacements = 0;
  f.port.acquire = async () => {replacements++; return {kind: "unavailable"};};
  f.profile.registeredClientId = "synthetic-replacement";
  const changedHost = randomUUID(); assert(isHeadlessHostIncarnationId(changedHost)); f.profile.hostIncarnationId = changedHost;
  f.options.ordinaryModelAutomationAdmission = {...f.profile};
  for (const enter of await modelEntries(f)) assert.equal((await enter()).ok, false);
  assert.equal(f.observed.length, 4); assert.equal(replacements, 0);
  for (const owner of f.observed) {assert.equal(owner.hostIncarnationId, hostId); assert.equal(owner.registeredClientId, clientId);}
  assertRuntimeCold(f);
});

test("current stored Desktop permission still denies all starts before shared admission", async t => {
  const f = await fixture(t);
  const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
  await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
  for (const enter of await modelEntries(f)) assert.equal((await enter()).ok, false);
  assert.equal(f.observed.length, 0); assertRuntimeCold(f);
});

test("Root with no Model profile preserves ordinary Model listing without warming a runtime", async t => {
  const f = await fixture(t, false);
  const listed = await f.invoke(DESKTOP_MODEL_LIST_REQUEST_CHANNEL, createDesktopModelListRequest({workspaceId: f.workspaceId}));
  assert.equal(listed.ok, true, JSON.stringify(listed)); assert.match(JSON.stringify(listed), /model.public-training/);
  assert.equal(f.observed.length, 0); assertRuntimeCold(f);
});

test("configured Root rejects missing authority and active profile input before callbacks", () => {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host)); let callbacks = 0;
  const profile = {hostIncarnationId: host, registeredClientId: "synthetic-client", admission: {async acquire() {callbacks++; return {kind: "busy"} as const;}}};
  assert.throws(() => composeDesktopHost({ordinaryModelAutomationAdmission: profile}));
  const options: ComposeDesktopHostOptions = {};
  Object.defineProperty(options, "ordinaryModelAutomationAdmission", {enumerable: true, get() {callbacks++; return profile;}});
  assert.throws(() => composeDesktopHost(options)); assert.equal(callbacks, 0);
});

test("actual Root retires a closed original family before another family starts and at shutdown", async t => {
  const f = await fixture(t, true, false);
  const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
  const originals: HeadlessAutomationInvocation<unknown>[] = [];
  f.onAcquired(async result => {
    // Withdraw permission only after actual acknowledged acquisition. Each
    // original invocation must then prove nonentry before runtime/provider IO.
    await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
    const lease = result.lease;
    return {kind: "admitted", lease: Object.freeze({
      call<T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal) {
        originals.push(invocation); return lease.call(invocation, signal);
      },
      retire() {return lease.retire();},
    })};
  });
  const entries = await modelEntries(f);
  assert.equal((await entries[3]()).ok, false);
  assert.deepEqual(f.acquisitionKinds, ["admitted"]); assert.equal(originals.length, 1);
  assert.equal(await originals[0].isSettled(), true); assertRuntimeCold(f);
  await f.repositories.memberships.saveMembership({...membership, status: "active"});
  assert.equal((await entries[2]()).ok, false);
  assert.deepEqual(f.acquisitionKinds, ["admitted", "admitted"], "Validation must not inherit a settled training slot.");
  assert.equal(originals.length, 2); assert.equal(await originals[1].isSettled(), true); assertRuntimeCold(f);
  // The Root alone retires its normal original leases. The fixture does not
  // consume a raw retirement capability to satisfy the product assertion.
  await f.host.shutdownBackgroundTasks();
  assert.equal((await f.assembly.inspect()).phase, "idle"); assertRuntimeCold(f);
});

test("Root observations retain an unconfirmed original lease until its own late proof becomes available", async t => {
  const f = await fixture(t, true, false);
  const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
  let proofAvailable = false;
  f.onAcquired(async result => {
    await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
    const lease = result.lease;
    return {kind: "admitted", lease: Object.freeze({
      call<T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal) {
        // Preserve this original execution and receiver while withholding its
        // completion fact. No public result/status can replace that fact.
        return lease.call(Object.freeze({invoke: () => invocation.invoke(),
          isSettled: async () => proofAvailable && await invocation.isSettled()}), signal);
      },
      retire() {return lease.retire();},
    })};
  });
  const entries = await modelEntries(f);
  assert.equal((await entries[3]()).ok, false); assertRuntimeCold(f);
  await f.repositories.memberships.saveMembership({...membership, status: "active"});
  assert.equal((await entries[2]()).ok, false);
  assert.deepEqual(f.acquisitionKinds, ["admitted", "busy"]);
  assert.equal((await f.assembly.inspect()).phase, "unconfirmed"); assertRuntimeCold(f);
  proofAvailable = true;
  await f.host.shutdownBackgroundTasks();
  assert.equal((await f.assembly.inspect()).phase, "idle"); assertRuntimeCold(f);
});

function remainingEntries(f: Awaited<ReturnType<typeof fixture>>) {
  const chunking = {strategy: "fixed-length" as const, chunkCharacters: 256, overlapCharacters: 32};
  const context = (command: ContextManagementTransportCommand) => f.invoke(DESKTOP_CONTEXT_MANAGEMENT_EXECUTE_REQUEST_CHANNEL,
    createDesktopContextManagementExecuteRequest({boundary: {host: "desktop", source: "synthetic-root", workspaceId: f.workspaceId}, command}));
  return {
    Context: [
      () => context({action: "generation-start", command: {kind: "rag-database", name: "Synthetic knowledge",
        sources: [{artifactId: "source.synthetic"}], chunking,
        embedding: {provider: "transformers", modelId: "fixture/context"}}}),
      () => context({action: "source-inspect", artifactId: "source.synthetic", chunking}),
      () => context({action: "browser-detail", artifactId: "context.synthetic"}),
      () => context({action: "browser-query", request: {artifactId: "context.synthetic", query: "What must be verified?", maximumResults: 3}}),
    ],
    Dataset: [() => f.invoke(DESKTOP_DATASET_PREPARE_TRAINING_START_REQUEST_CHANNEL,
      createDesktopPrepareTrainingDatasetStartRequest({boundary: {host: "desktop", source: "synthetic-root", workspaceId: f.workspaceId}, command: {
        sourceArtifactIds: ["source.synthetic"], recipe: {task: {taskType: "llm-instruction", textInputMode: "generate"},
          normalization: {targetFormat: "markdown"}, chunking: {strategy: "character", chunkSize: 500, chunkOverlap: 0},
          generation: {mode: "qa", model: {provider: "transformers", modelId: "fixture/dataset"}}},
        split: {trainRatio: 0.8, testRatio: 0.2}, output: {format: "jsonl"}}}))],
    Image: [() => f.invoke(DESKTOP_IMAGE_GENERATION_START_REQUEST_CHANNEL,
      createDesktopImageGenerationStartRequest({workspaceId: f.workspaceId, prompt: "Synthetic diagram", model: "absent.safetensors", width: 64, height: 64, steps: 1}))],
  };
}

for (const family of ["Context", "Dataset", "Image"] as const)
  test(`actual Root ${family} entry shares the occupied Model reservation before original model work`, async t => {
    const f = await fixture(t);
    const entries = remainingEntries(f)[family];
    for (const enter of entries) assert.equal((await enter()).ok, false);
    assert.equal(f.observed.length, entries.length, `${family} must use the original shared host port.`);
    for (const owner of f.observed) {
      assert.equal(owner.hostIncarnationId, f.profile.hostIncarnationId);
      assert.equal(owner.registeredClientId, f.profile.registeredClientId);
      assert.equal(owner.organizationId, f.identity.organizationId); assert.equal(owner.principalId, f.identity.principalId);
      assert.equal(owner.workspaceId, f.workspaceId);
    }
    assert.equal((await f.assembly.inspect()).phase, "reserved");
    assert.equal((await f.host.readPythonRuntimeStatus()).supervisorStatus, "stopped");
    assert.equal(f.reads(), 0);
  });

test("Root retires known-unused Context, Dataset and image owners across normal families", async t => {
  const f = await fixture(t, true, false);
  const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
  const originals: HeadlessAutomationInvocation<unknown>[] = [];
  f.onAcquired(async result => {
    await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
    const lease = result.lease;
    return {kind: "admitted", lease: Object.freeze({
      call<T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal) {
        originals.push(invocation); return lease.call(invocation, signal);
      }, retire() {return lease.retire();},
    })};
  });
  const entries = remainingEntries(f);
  for (const [index, enter] of [entries.Context[0], entries.Dataset[0], entries.Image[0]].entries()) {
    await f.repositories.memberships.saveMembership({...membership, status: "active"});
    assert.equal((await enter()).ok, false);
    assert.equal(originals.length, index + 1);
    assert.equal(await originals[index].isSettled(), true, "The original refused invocation must prove its own nonentry.");
    assert.equal((await f.host.readPythonRuntimeStatus()).supervisorStatus, "stopped");
  }
  assert.deepEqual(f.acquisitionKinds, ["admitted", "admitted", "admitted"]);
  await f.host.shutdownBackgroundTasks();
  assert.equal((await f.assembly.inspect()).phase, "idle"); assert.equal(f.reads(), 0);
});

test("unconfirmed Context work excludes image work until the original proof is available", async t => {
  const f = await fixture(t, true, false);
  const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
  let proofAvailable = false;
  f.onAcquired(async result => {
    await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
    const lease = result.lease;
    return {kind: "admitted", lease: Object.freeze({
      call<T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal) {
        return lease.call(Object.freeze({invoke: () => invocation.invoke(),
          isSettled: async () => proofAvailable && await invocation.isSettled()}), signal);
      }, retire() {return lease.retire();},
    })};
  });
  const entries = remainingEntries(f);
  assert.equal((await entries.Context[0]()).ok, false);
  await f.repositories.memberships.saveMembership({...membership, status: "active"});
  assert.equal((await entries.Image[0]()).ok, false);
  assert.deepEqual(f.acquisitionKinds, ["admitted", "busy"]);
  assert.equal((await f.assembly.inspect()).phase, "unconfirmed");
  proofAvailable = true; await f.host.shutdownBackgroundTasks();
  assert.equal((await f.assembly.inspect()).phase, "idle"); assert.equal(f.reads(), 0);
});

test("current stored permission denies all remaining normal families before reservation", async t => {
  const f = await fixture(t);
  const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
  await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
  for (const entries of Object.values(remainingEntries(f)))
    for (const enter of entries) assert.equal((await enter()).ok, false);
  assert.equal(f.observed.length, 0); assert.equal(f.reads(), 0);
  assert.equal((await f.host.readPythonRuntimeStatus()).supervisorStatus, "stopped");
});

test("Root cannot replace its captured actor with an equivalent later identity object", async t => {
  const f = await fixture(t);
  // The stored principal and permissions remain valid. This tests construction
  // identity stability rather than relying on a missing member to deny entry.
  f.options.localIdentity = {...f.identity};
  for (const enter of [...await modelEntries(f), ...Object.values(remainingEntries(f)).flat()])
    assert.equal((await enter()).ok, false);
  assert.equal(f.observed.length, 0); assert.equal(f.reads(), 0);
  assert.equal((await f.assembly.inspect()).phase, "reserved");
  assert.equal((await f.host.readPythonRuntimeStatus()).supervisorStatus, "stopped");
});
