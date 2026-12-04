import assert from "node:assert/strict";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemBuildId, normalizeSystemBuildDigest, normalizeSystemReleaseId,
  type SystemBuildLockManifest, type SystemBuildRecord, type SystemRelease} from "../../../../contracts/system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId,
  type SystemBuilderRecord, type SystemBuilderRevision} from "../../../../contracts/system-builder";
import {HEADLESS_CONTRACT_VERSION, type HeadlessPublishedSystemLifecycleReadRequest, type HeadlessSystemLifecycleInputs,
  type HeadlessSystemResourceReference} from "../../../../contracts/headless";
import {ReadHeadlessSystemLifecycleInputsUseCase, type HeadlessSystemLifecycleAuthority} from "../../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import {ReadSystemPublishedLifecycleUseCase, type SystemPublishedLifecycleDependencies} from "../../../../application/use-cases/system-deployment/system-published-lifecycle.use-cases";
import {composeHeadlessPublishedSystemLifecycleRead, type HeadlessPublishedSystemLifecycleReadOptions} from "../headlessPublishedSystemLifecycleRead";

const organizationId = createOrganizationId("organization.lifecycle"), workspaceId = createWorkspaceId("workspace.lifecycle");
const systemId = normalizeSystemBuilderSystemId("system.example"), revisionId = normalizeSystemBuilderRevisionId("revision.1");
const releaseId = normalizeSystemReleaseId("release:1"), hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
const host = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessPublishedSystemLifecycleReadRequest["input"]["hostIncarnationId"];
const request: HeadlessPublishedSystemLifecycleReadRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.read-lifecycle",
  input: {hostIncarnationId: host, workspaceId, releaseId}};
const forbidden = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"};
const model: HeadlessSystemResourceReference = {instanceId: "node.model", kind: "model-record", modelRecordId: "model.saved", modelRevisionDigest: hash};

function fixture() {
  const state = {live: true, allowed: true, runtimeAllowed: true, resourceAllowed: true, archived: false,
    inputs: 0, lifecycle: 0, factories: 0, effects: 0, systemReads: 0, scopes: [] as string[][], resources: [] as HeadlessSystemResourceReference[],
    observed: [] as HeadlessSystemResourceReference[], deployment: undefined as any, run: undefined as any,
    release: undefined as SystemRelease | undefined, system: undefined as SystemBuilderRecord | undefined,
    beforeInput: undefined as (() => void | Promise<void>) | undefined,
    beforeLifecycle: undefined as (() => void | Promise<void>) | undefined,
    beforeResource: undefined as (() => void | Promise<void>) | undefined,
    changeInput: undefined as ((value: Extract<HeadlessSystemLifecycleInputs, {kind: "release"}>) => unknown) | undefined,
    changeLifecycle: undefined as ((value: any) => any) | undefined,
    observe: undefined as Parameters<HeadlessPublishedSystemLifecycleReadOptions["getInputs"]>[0] | undefined};
  const systems: HeadlessPublishedSystemLifecycleReadOptions["systems"] = {async readRecord(workspace, id) {
    state.systemReads++; assert.equal(workspace, workspaceId); assert.equal(id, systemId);
    return state.system ?? {systemId, targetWorkspaceId: workspaceId, status: state.archived ? "archived" : "validated",
      currentRevisionId: "revision.newer"} as SystemBuilderRecord;
  }};
  const authority: HeadlessSystemLifecycleAuthority = {hostIncarnationId: host, clientId: "6a485089-99f0-42f6-a053-54c079fe7c44",
    context: {organizationId, principalId: "principal.synthetic", workspaceId}, isCurrent: () => state.live, stillAllowed: async () => state.allowed};
  const noEffect = async () => {state.effects++; throw Error("An action was invoked by a readonly query.");};
  const original = new ReadSystemPublishedLifecycleUseCase({
    repository: {createDeployment: noEffect, readDeployment: noEffect, listDeployments: noEffect,
      createCurrentDeployment: noEffect, updateDeployment: noEffect, retireCurrentDeployment: noEffect,
      createRun: noEffect, readRun: noEffect, updateRun: noEffect, appendAudit: noEffect, listAudit: noEffect,
      async readCurrentDeployment(org, workspace, release) {
      assert.equal(org, organizationId); assert.equal(workspace, workspaceId); assert.equal(release, releaseId); return state.deployment;
    }, async listRuns() {return state.run ? [state.run] : [];}},
    runtimeInstances: {async readRuntimeInstanceByDeployment() {return undefined;}},
    builds: {async readRelease(workspace, release) {assert.equal(workspace, workspaceId); assert.equal(release, releaseId);
      return state.release ?? {releaseId, targetWorkspaceId: workspaceId, systemId, systemRevisionId: revisionId} as any;}} as SystemPublishedLifecycleDependencies["builds"],
    systems: systems as SystemPublishedLifecycleDependencies["systems"],
    host: {hostTargetId: "local-desktop", deploymentProfile: "local-desktop", hostApiVersion: "1.0.0", hostCapabilities: [], sandboxQualified: false,
      installationPolicy: {allowedCapabilities: [], allowedSecretReferences: [], egress: {mode: "deny-all", allowedOrigins: []},
        quotas: {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024, maximumConcurrentRuns: 1}}},
    install: {execute: noEffect}, activate: {execute: noEffect}, deactivate: {execute: noEffect}, uninstall: {execute: noEffect},
    start: {execute: noEffect}, stop: {execute: noEffect}, generateDeploymentId: () => {throw Error("No generated deployment expected.");},
    generateRunId: () => {throw Error("No generated run expected.");},
  });
  const options: HeadlessPublishedSystemLifecycleReadOptions = {organizationId, systems,
    workspaceAccess: {async authorize(workspace, operation, scope) {assert.equal(workspace, workspaceId);
      assert.equal(operation, "headless.systems.read-lifecycle"); assert.equal(scope, "asset:read");}},
    lifecycleAccess: {async authorize(workspace, scopes) {assert.equal(workspace, workspaceId); assert.ok(Object.isFrozen(scopes));
      state.scopes.push([...scopes]); return state.runtimeAllowed;}},
    resourceAccess: {async authorize(workspace, resource) {assert.equal(workspace, workspaceId); assert.ok(Object.isFrozen(resource));
      await state.beforeResource?.(); if (!state.resourceAllowed) throw Error("PRIVATE resource denial"); state.observed.push(resource);}},
    getInputs(observe) {state.factories++; state.observe = observe; return {async execute(input, child) {
      state.inputs++; assert.deepEqual(input, {version: HEADLESS_CONTRACT_VERSION, operation: "systems.lifecycle-inputs",
        input: {hostIncarnationId: host, workspaceId, selection: {kind: "release", releaseId}}});
      assert.ok(Object.isFrozen(input)); assert.ok(Object.isFrozen(child));
      await state.beforeInput?.(); for (const resource of state.resources) await observe(workspaceId, resource);
      const value: Extract<HeadlessSystemLifecycleInputs, {kind: "release"}> = {workspaceId, effects: "none", executionReadiness: "not-checked",
        systemId, revisionId, resources: state.resources, kind: "release", releaseId, sourceBuildId: normalizeSystemBuildId("build.1"),
        lockDigest: hash, releaseDigest: hash, assurance: "repeatable", artifactCount: 1};
      return {ok: true, value: (state.changeInput?.(value) ?? value) as typeof value};
    }};},
    getLifecycle() {state.factories++; return {async execute(query) {state.lifecycle++; await state.beforeLifecycle?.();
      const result = await original.execute(query); return state.changeLifecycle?.(result) ?? result;}};},
  };
  return {state, authority, options, original, read: composeHeadlessPublishedSystemLifecycleRead(options)};
}

test("private read uses the original facade and preserves its states, eligibility and older published revision", async () => {
  for (const status of [undefined, "active", "inactive", "uninstalling", "running"] as const) {
    const f = fixture();
    if (status) f.state.deployment = {organizationId, workspaceId, releaseId, deploymentId: "deployment.1", revision: 2,
      status: status === "running" ? "active" : status, health: {status: "unknown", diagnostics: []}};
    if (status === "running") f.state.run = {status: "running", revision: 3, runtimeKind: "service", diagnostics: [
      {message: "PRIVATE diagnostic", code: "PRIVATE", severity: "error"}], launchDescriptor: {private: "x".repeat(200_000)}};
    const expected = await f.original.execute({organizationId, workspaceId, actorId: f.authority.context.principalId, releaseId});
    assert.equal(expected.ok, true);
    const result = await f.read.execute(request, f.authority); assert.equal(result.ok, true);
    if (!result.ok || !expected.ok) throw Error("Original lifecycle status expected.");
    assert.equal(result.value.state, expected.value.state); assert.deepEqual(result.value.eligibleActions, expected.value.eligibleActions);
    assert.equal(result.value.revision, expected.value.revision); assert.equal(result.value.revisionId, revisionId);
    assert.equal(result.value.operationalAuthority, "not-granted"); assert.equal(result.value.executionReadiness, "not-checked");
    assert.equal(f.state.effects, 0); assert.equal(f.state.inputs, 2); assert.equal(f.state.lifecycle, 1);
    assert.ok(Object.isFrozen(result.value.eligibleActions));
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|launchDescriptor|diagnostics|x{100}/);
    assert.ok(f.state.scopes.every(scopes => !scopes.includes("model:read")));
  }
});

test("source resources add model-read authority and remain authorized at final disclosure", async () => {
  const f = fixture(); f.state.resources = [model];
  const result = await f.read.execute(request, f.authority); assert.equal(result.ok, true);
  assert.ok(f.state.scopes.some(scopes => scopes.includes("model:read")));
  assert.equal(f.state.observed.length, 3); assert.equal(f.state.effects, 0);
  assert.ok(!JSON.stringify(result).includes("model.saved"));
  const denied = fixture(); denied.state.resources = [model]; denied.state.resourceAllowed = false;
  assert.deepEqual(await denied.read.execute(request, denied.authority), forbidden); assert.equal(denied.state.lifecycle, 0);
});

test("trusted opaque principal identifiers retain the original source-reader semantics", async () => {
  const f = fixture(); (f.authority.context as any).principalId = "issuer|subject:opaque/path";
  const result = await f.read.execute(request, f.authority); assert.equal(result.ok, true);
  assert.equal(f.state.effects, 0); assert.ok(!JSON.stringify(result).includes("issuer|subject"));
});

test("actual original source and lifecycle readers reconcile the saved release without requiring the latest draft", async () => {
  const f = fixture(), at = "2026-12-03T00:00:00.000Z", buildId = normalizeSystemBuildId("build.1");
  const composition: SystemBuilderRevision["composition"] = {compositionId: "composition.1", compositionType: "system", displayName: "PRIVATE name",
    version: "1.0.0", lifecycleStatus: "validated", rootInstanceRefs: [], instanceRefs: [], provenance: {sourceKind: "system-generated"}};
  const revision: SystemBuilderRevision = {systemId, revisionId, targetWorkspaceId: workspaceId, revisionNumber: 1, composition,
    instances: [], bindings: [], validationIssues: [], createdAt: at, createdBy: "synthetic"};
  const system: SystemBuilderRecord = {systemId, targetWorkspaceId: workspaceId, name: "PRIVATE name", description: "PRIVATE description",
    status: "validated", revision: 3, currentRevisionId: normalizeSystemBuilderRevisionId("revision.newer"), composition,
    createdAt: at, updatedAt: at, createdBy: "synthetic", updatedBy: "synthetic"};
  const lock: SystemBuildLockManifest = {schemaVersion: "1.0", systemId, systemRevisionId: revisionId, systemRevisionDigest: hash,
    deploymentProfile: "local-desktop", hostApiVersion: "1.0.0", toolchainProfile: "fixture/1", policyCompilerVersion: "1",
    workflowCompilerVersion: "1", schemaCompilerVersion: "1", resolvedImplementations: []};
  const build: SystemBuildRecord = {buildId, systemId, systemRevisionId: revisionId, targetWorkspaceId: workspaceId, status: "succeeded",
    revision: 2, lock, lockDigest: hash, outputArtifacts: [], evidenceArtifacts: [], diagnostics: [], assurance: "repeatable",
    cancellationRequested: false, createdAt: at, requestedBy: "synthetic"};
  const release: SystemRelease = {releaseId, targetWorkspaceId: workspaceId, systemId, systemRevisionId: revisionId, sourceBuildId: buildId,
    lock, lockDigest: hash, releaseDigest: hash, artifacts: [], compatibility: {deploymentProfiles: ["local-desktop"], hostApiVersion: "1.0.0"},
    assurance: "repeatable", approvedAt: at, approvedBy: "synthetic", createdAt: at};
  f.state.release = release; f.state.system = system; let reads = 0;
  const read = composeHeadlessPublishedSystemLifecycleRead({...f.options, getInputs(observe) {
    const original = new ReadHeadlessSystemLifecycleInputsUseCase({organizationId,
      systems: {async readRecord() {reads++; return system;}, async readRevision() {return revision;}},
      builds: {async readBuild() {return build;}, async readRelease() {return release;}},
      workspaceAccess: {async authorize(workspace, operation, scope) {assert.equal(workspace, workspaceId);
        assert.equal(operation, "headless.systems.lifecycle-inputs"); assert.equal(scope, "asset:read");}},
      resourceAccess: {authorize: observe}});
    return {execute: (input, child) => original.execute(input, child)};
  }});
  const result = await read.execute(request, f.authority); assert.equal(result.ok, true);
  if (!result.ok) throw Error("Actual original readonly queries expected.");
  assert.equal(result.value.revisionId, revisionId); assert.equal(result.value.state, "not-installed");
  assert.equal(reads, 2); assert.equal(f.state.effects, 0); assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  f.state.changeLifecycle = value => {(system as {status: string}).status = "archived"; return value;};
  assert.deepEqual(await read.execute(request, f.authority), {ok: false, code: "headless.source-not-ready"});
  assert.equal(f.state.effects, 0);
});

test("foreign, invalid and unconfigured requests never reach original readers", async () => {
  for (const mutate of [(f: ReturnType<typeof fixture>) => {f.state.runtimeAllowed = false;},
    (f: ReturnType<typeof fixture>) => {f.state.allowed = false;}, (f: ReturnType<typeof fixture>) => {f.state.live = false;},
    (f: ReturnType<typeof fixture>) => {(f.authority.context as any).workspaceId = "workspace.foreign";},
    (f: ReturnType<typeof fixture>) => {(f.authority.context as any).organizationId = "organization.foreign";}]) {
    const f = fixture(); mutate(f); assert.deepEqual(await f.read.execute(request, f.authority), forbidden); assert.equal(f.state.factories, 0);
  }
  const f = fixture();
  assert.equal((await f.read.execute({...request, operation: "systems.invoke-lifecycle"}, f.authority)).ok, false); assert.equal(f.state.factories, 0);
  assert.deepEqual(await composeHeadlessPublishedSystemLifecycleRead({...f.options, getLifecycle: undefined} as any).execute(request, f.authority), unavailable);
});

test("withdrawal and caller mutation across original awaits deny without effects or private error text", async () => {
  for (const stage of ["beforeInput", "beforeLifecycle", "beforeResource"] as const) {
    const f = fixture(); f.state.resources = [model]; f.state[stage] = async () => {f.state.allowed = false;};
    assert.deepEqual(await f.read.execute(request, f.authority), forbidden); assert.equal(f.state.effects, 0);
  }
  for (const change of [(f: ReturnType<typeof fixture>) => {(f.authority.context as any).principalId = "foreign.actor";},
    (f: ReturnType<typeof fixture>) => {(f.authority as any).clientId = "f9e1253a-2e5a-49ea-a76c-f6b0d89a3972";}]) {
    const f = fixture(); f.state.beforeLifecycle = async () => change(f);
    assert.deepEqual(await f.read.execute(request, f.authority), forbidden);
  }
  const archived = fixture(); archived.state.archived = true;
  assert.deepEqual(await archived.read.execute(request, archived.authority), {ok: false, code: "headless.source-not-ready"});
});

test("foreign original replies, changing source and unseen resources never become lifecycle status", async () => {
  const foreign = fixture(); foreign.state.changeLifecycle = value => ({...value, value: {...value.value, releaseId: "release.foreign"}});
  assert.deepEqual(await foreign.read.execute(request, foreign.authority), unavailable);
  const drift = fixture(); drift.state.changeInput = value => ({...value, artifactCount: drift.state.inputs});
  assert.deepEqual(await drift.read.execute(request, drift.authority), {ok: false, code: "headless.source-not-ready"});
  const unseen = fixture(); unseen.state.changeInput = value => ({...value, resources: [model]});
  assert.deepEqual(await unseen.read.execute(request, unseen.authority), forbidden); assert.equal(unseen.state.lifecycle, 0);
});

test("archival during the original lifecycle read is denied by the final active-source check", async () => {
  const f = fixture(); f.state.changeLifecycle = value => {f.state.archived = true; return value;};
  assert.deepEqual(await f.read.execute(request, f.authority), {ok: false, code: "headless.source-not-ready"});
  assert.equal(f.state.lifecycle, 1); assert.equal(f.state.effects, 0);
  assert.equal(f.state.systemReads, 3);
});

test("original active-source metadata rejects missing, foreign and active fields without copying composition", async () => {
  for (const source of [undefined, {systemId: "system.foreign", targetWorkspaceId: workspaceId, status: "validated"},
    {systemId, targetWorkspaceId: "workspace.foreign", status: "validated"},
    {systemId, targetWorkspaceId: workspaceId, status: "unknown"}]) {
    const f = fixture(), read = composeHeadlessPublishedSystemLifecycleRead({...f.options, systems: {async readRecord() {return source as any;}}});
    assert.deepEqual(await read.execute(request, f.authority), {ok: false, code: "headless.source-not-ready"});
    assert.equal(f.state.lifecycle, 0); assert.equal(f.state.effects, 0);
  }
  let traps = 0; const source = {systemId, targetWorkspaceId: workspaceId, status: "validated", composition: "x".repeat(200_000)};
  Object.defineProperty(source, "composition", {enumerable: true, get() {traps++; throw Error("Private composition must not be read.");}});
  const f = fixture(), options = {...f.options, systems: {async readRecord() {return source as any;}}};
  assert.equal((await composeHeadlessPublishedSystemLifecycleRead(options).execute(request, f.authority)).ok, true);
  Object.defineProperty(source, "status", {enumerable: true, get() {traps++; return "validated";}});
  assert.deepEqual(await composeHeadlessPublishedSystemLifecycleRead(options).execute(request, f.authority), {ok: false, code: "headless.source-not-ready"});
  assert.equal(traps, 0);
});

test("active configuration and proxy requests cannot invoke getters or factories", async () => {
  const f = fixture(); let traps = 0;
  const active = {...f.options}; Object.defineProperty(active, "getLifecycle", {enumerable: true, get() {traps++; return f.options.getLifecycle;}});
  assert.deepEqual(await composeHeadlessPublishedSystemLifecycleRead(active).execute(request, f.authority), unavailable);
  const proxy = new Proxy({...request.input}, {ownKeys() {traps++; throw Error("PRIVATE trap");}});
  assert.equal((await f.read.execute({...request, input: proxy}, f.authority)).ok, false);
  assert.equal(traps, 0); assert.equal(f.state.factories, 0);
  const reply = fixture(); reply.state.changeLifecycle = value => ({...value, value: {...value.value,
    eligibleActions: new Proxy(["install"], {ownKeys() {traps++; throw Error("PRIVATE reply trap");}})}});
  assert.deepEqual(await reply.read.execute(request, reply.authority), unavailable); assert.equal(traps, 0);
});

test("unsettled and excessive source observations cannot reach the lifecycle reader", async () => {
  const f = fixture(); let settle!: () => void;
  const held = new Promise<void>(resolve => {settle = resolve;}); f.state.beforeResource = async () => held;
  const originalGetInputs = f.options.getInputs;
  const read = composeHeadlessPublishedSystemLifecycleRead({...f.options, getInputs(observe) {
    const original = originalGetInputs(observe);
    return {async execute(input, child) {
      const value = await original.execute(input, child);
      void observe(workspaceId, model).catch(() => {});
      return value;
    }};
  }});
  try {assert.deepEqual(await read.execute(request, f.authority), forbidden); assert.equal(f.state.lifecycle, 0);}
  finally {settle(); await new Promise(resolve => setTimeout(resolve, 0));}
  const many = fixture(); many.state.resources = Array.from({length: 65}, (_, i) => ({...model, instanceId: `node.model.${i}`}));
  assert.deepEqual(await many.read.execute(request, many.authority), forbidden); assert.equal(many.state.lifecycle, 0);
  assert.equal(many.state.effects, 0);
});

test("a retained resource observer cannot authorize work after the readonly request ends", async () => {
  const f = fixture(); assert.equal((await f.read.execute(request, f.authority)).ok, true);
  const before = f.state.observed.length;
  await assert.rejects(f.state.observe!(workspaceId, model)); assert.equal(f.state.observed.length, before); assert.equal(f.state.effects, 0);
});
