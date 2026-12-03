import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createOrganizationId} from "../../../../contracts/organization";
import {normalizeAssetId} from "../../../../contracts/asset";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId, createSystemBuilderModelBinding,
  type SystemBuilderRecord, type SystemBuilderRevision} from "../../../../contracts/system-builder";
import {normalizeSystemBuildId, normalizeSystemReleaseId, normalizeSystemBuildDigest, normalizeSystemBuildArtifactId, type SystemBuildRecord, type SystemRelease,
  type SystemBuildLockManifest, type SystemBuildPreparation} from "../../../../contracts/system-build";
import {HEADLESS_CONTRACT_VERSION, type HeadlessSystemLifecycleSelection} from "../../../../contracts/headless";
import {ReadHeadlessSystemLifecycleInputsUseCase as Reader, type HeadlessSystemLifecycleAuthority} from "../headless-system-lifecycle-inputs.use-case";

type Dependencies = ConstructorParameters<typeof Reader>[0];
const organizationId = createOrganizationId("organization.lifecycle"), workspaceId = createWorkspaceId("workspace.lifecycle");
const systemId = normalizeSystemBuilderSystemId("system.example"), revisionId = normalizeSystemBuilderRevisionId("revision.1");
const buildId = normalizeSystemBuildId("build.1"), releaseId = normalizeSystemReleaseId("release:1"), hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
const at = "2026-12-02T00:00:00.000Z";
function fixture() {
  const composition: SystemBuilderRevision["composition"] = {compositionId: "composition.1", compositionType: "system", displayName: "PRIVATE system",
    version: "1.0.0", lifecycleStatus: "validated", rootInstanceRefs: [], instanceRefs: [], provenance: {sourceKind: "system-generated"}};
  const revision: SystemBuilderRevision = {revisionId, systemId, targetWorkspaceId: workspaceId, revisionNumber: 1, composition,
    instances: [{instanceId: "node.model", definitionRef: {kind: "asset-definition-version", id: normalizeAssetId("builtin.model"), version: "1.0.0"},
      lifecycleStatus: "validated", provenance: {sourceKind: "system-generated"},
      selectedConfiguration: {modelBinding: createSystemBuilderModelBinding("model.saved"), privatePrompt: "PRIVATE prompt"},
      resourceRefs: [{kind: "resource", id: normalizeAssetId("source.rag"), label: "PRIVATE label", metadata: {privateValue: "PRIVATE source"}}]}],
    bindings: [], validationIssues: [], createdAt: at, createdBy: "synthetic-author"};
  const system: SystemBuilderRecord = {systemId, targetWorkspaceId: workspaceId, name: "PRIVATE name", description: "PRIVATE description", status: "validated",
    revision: 3, currentRevisionId: revisionId, composition, createdAt: at, updatedAt: at, createdBy: "synthetic-author", updatedBy: "synthetic-author"};
  const lock: SystemBuildLockManifest = {schemaVersion: "1.0", systemId, systemRevisionId: revisionId, systemRevisionDigest: hash,
    deploymentProfile: "local-desktop", hostApiVersion: "1.0.0", toolchainProfile: "PRIVATE host policy", policyCompilerVersion: "1", workflowCompilerVersion: "1", schemaCompilerVersion: "1",
    resolvedImplementations: [], runtimeResourceBindings: [{instanceId: "node.model", bindingKind: "model-record", capabilityKind: "text-generation", modelRecordId: "model.saved", modelRevisionDigest: hash}]};
  const build: SystemBuildRecord = {buildId, targetWorkspaceId: workspaceId, systemId, systemRevisionId: revisionId, status: "succeeded", revision: 2, lock, lockDigest: hash,
    outputArtifacts: [], evidenceArtifacts: [], diagnostics: [{severity: "error", code: "PRIVATE", message: "PRIVATE C:\\synthetic\\file"}],
    assurance: "repeatable", cancellationRequested: false, createdAt: at, requestedBy: "synthetic-author"};
  const release: SystemRelease = {releaseId, targetWorkspaceId: workspaceId, systemId, systemRevisionId: revisionId, sourceBuildId: buildId, lockDigest: hash,
    releaseDigest: hash, lock, artifacts: [], compatibility: {deploymentProfiles: ["local-desktop"], hostApiVersion: "1.0.0"}, assurance: "repeatable",
    approvedAt: at, approvedBy: "synthetic-author", createdAt: at};
  const prepared: SystemBuildPreparation = {systemId, systemRevisionId: revisionId, systemName: "PRIVATE name", targetLabel: "PRIVATE environment", revisionNumber: 1,
    status: "ready", checks: (["saved", "active", "current", "valid", "implementations"] as const).map(id => ({id, label: "PRIVATE label", message: "PRIVATE diagnostic", status: "passed"}))};
  const state = {live: true, allowed: true, assetAllowed: true, resourceAllowed: true, system, revision, build: build as SystemBuildRecord | undefined,
    release: release as SystemRelease | undefined, prepared, reads: [] as string[], resources: [] as string[], beforeRead: undefined as ((kind: string) => void | Promise<void>) | undefined,
    beforePolicy: undefined as (() => void | Promise<void>) | undefined};
  const authority: HeadlessSystemLifecycleAuthority = {hostIncarnationId: "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessSystemLifecycleAuthority["hostIncarnationId"],
    clientId: "6a485089-99f0-42f6-a053-54c079fe7c44", context: {organizationId, principalId: "principal.synthetic", workspaceId},
    isCurrent: () => state.live, stillAllowed: async () => {await state.beforePolicy?.(); return state.allowed;}};
  const systems: Dependencies["systems"] = {
    async readRecord(workspace, id) {assert.equal(this, systems); assert.equal(workspace, workspaceId); assert.equal(id, systemId);
      state.reads.push("system"); await state.beforeRead?.("system"); return state.system;},
    async readRevision(workspace, id, revision) {assert.equal(this, systems); assert.equal(workspace, workspaceId); assert.equal(id, systemId); assert.equal(revision, revisionId);
      state.reads.push("revision"); await state.beforeRead?.("revision"); return state.revision;},
  };
  const builds: NonNullable<Dependencies["builds"]> = {
    async readBuild(workspace, id) {assert.equal(this, builds); assert.equal(workspace, workspaceId); assert.equal(id, buildId);
      state.reads.push("build"); await state.beforeRead?.("build"); return state.build;},
    async readRelease(workspace, id) {assert.equal(this, builds); assert.equal(workspace, workspaceId); assert.equal(id, releaseId);
      state.reads.push("release"); await state.beforeRead?.("release"); return state.release;},
  };
  const dependencies: Dependencies = {organizationId, systems, builds,
    workspaceAccess: {async authorize(workspace, operation, scope) {assert.equal(workspace, workspaceId); assert.equal(scope, "asset:read"); assert.equal(operation, "headless.systems.lifecycle-inputs"); if (!state.assetAllowed) throw new Error("PRIVATE denial");}},
    preparation: {async execute(query) {assert.deepEqual(query, {workspaceId, systemId, systemRevisionId: revisionId}); state.reads.push("prepare");
      await state.beforeRead?.("prepare"); return {ok: true, value: state.prepared};}},
    resourceAccess: {async authorize(workspace, value) {assert.equal(workspace, workspaceId); assert.ok(Object.isFrozen(value));
      state.resources.push(value.kind); if (!state.resourceAllowed) throw new Error("PRIVATE resource denial");}},
  };
  const reader = new Reader(dependencies);
  const query = (selection: HeadlessSystemLifecycleSelection = {kind: "system", systemId, revisionId}) =>
    ({version: HEADLESS_CONTRACT_VERSION, operation: "systems.lifecycle-inputs", input: {hostIncarnationId: authority.hostIncarnationId, workspaceId, selection}});
  const run = (selection?: HeadlessSystemLifecycleSelection) => reader.execute(query(selection), authority);
  return {state, authority, dependencies, reader, systems, builds, query, run};
}
const forbidden = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"};

test("original build metadata exposes only one bounded recorded manifest digest without reading artifact bytes", async () => {
  const f = fixture(), manifest = {artifactId: normalizeSystemBuildArtifactId("manifest.synthetic"), kind: "manifest" as const,
    digest: hash, mediaType: "application/vnd.ai-system-builder.system-manifest+json", sizeBytes: 128};
  f.state.build = {...f.state.build!, outputArtifacts: [manifest]};
  const observed = await f.run({kind: "build", buildId}); assert.ok(observed.ok && observed.value.kind === "build");
  assert.equal(observed.value.manifestDigest, hash); assert.equal(observed.value.executionReadiness, "not-checked");
  assert.deepEqual(f.state.reads, ["build", "system", "revision"]); assert.equal(JSON.stringify(observed).includes("PRIVATE"), false);
  for (const artifacts of [[], [manifest, manifest]]) {
    f.state.build = {...f.state.build!, outputArtifacts: artifacts};
    const legacy = await f.run({kind: "build", buildId}); assert.ok(legacy.ok && legacy.value.kind === "build");
    assert.equal(legacy.value.manifestDigest, undefined, "Missing or ambiguous metadata cannot identify an exact test source.");
  }
});

test("original template descriptions do not make a valid saved revision unreadable or escape its metadata view", async () => {
  const f = fixture(); f.state.revision = Object.assign({...f.state.revision}, {description: "PRIVATE template description"});
  for (const selection of [{kind: "system", systemId, revisionId}, {kind: "build", buildId}] as const) {
    const result = await f.run(selection); assert.ok(result.ok, JSON.stringify(result));
    assert.equal(JSON.stringify(result).includes("PRIVATE"), false);
  }
  let getters = 0;
  Object.defineProperty(f.state.revision, "description", {enumerable: true, get() {getters++; return "PRIVATE";}});
  assert.deepEqual(await f.run(), unavailable); assert.equal(getters, 0);
});

test("malformed and active manifest metadata deny without evaluating getters or leaking original diagnostics", async () => {
  const manifest = {artifactId: normalizeSystemBuildArtifactId("manifest.synthetic"), kind: "manifest" as const,
    digest: hash, mediaType: "application/vnd.ai-system-builder.system-manifest+json", sizeBytes: 128};
  let getters = 0;
  for (const bad of [{...manifest, sizeBytes: 256 * 1024 + 1}, {...manifest, digest: "PRIVATE"}, {...manifest, mediaType: "text/plain"},
    {...manifest, path: "PRIVATE"}, Object.defineProperty({...manifest}, "digest", {enumerable: true, get() {getters++; return hash;}}),
    new Proxy(manifest, {getPrototypeOf() {getters++; throw Error("PRIVATE");}})]) {
    const f = fixture(); f.state.build = {...f.state.build!, outputArtifacts: [bad] as unknown as SystemBuildRecord["outputArtifacts"]};
    assert.deepEqual(await f.run({kind: "build", buildId}), unavailable);
  }
  assert.equal(getters, 0);
});

test("exact system metadata requires resource policy and discloses no private composition/configuration", async () => {
  const f = fixture(), result = await f.run(); assert.ok(result.ok && result.value.kind === "system");
  assert.equal(result.value.systemId, systemId); assert.equal(result.value.revisionId, revisionId); assert.equal(result.value.instanceCount, 1);
  assert.deepEqual(result.value.resources, [{instanceId: "node.model", kind: "model-record", modelRecordId: "model.saved"},
    {instanceId: "node.model", kind: "asset-reference", reference: {kind: "resource", id: "source.rag"}}]);
  assert.deepEqual(f.state.resources, ["model-record", "asset-reference"]);
  assert.equal(JSON.stringify(result).includes("PRIVATE"), false); assert.ok(Object.isFrozen(result.value.resources));
});
test("build, immutable release and preparation use only their captured original readers", async () => {
  for (const selection of [{kind: "build", buildId}, {kind: "release", releaseId}, {kind: "build-preparation", systemId, revisionId}] as const) {
    const f = fixture(), result = await f.run(selection); assert.ok(result.ok); assert.equal(result.value.kind, selection.kind);
    assert.equal(JSON.stringify(result).includes("PRIVATE"), false);
    assert.equal(result.value.executionReadiness, "not-checked"); assert.equal(result.value.effects, "none");
    if (result.value.kind === "build") assert.equal(result.value.lockDigest, hash);
    if (result.value.kind === "release") assert.equal(result.value.sourceBuildId, buildId);
    if (result.value.kind === "build-preparation") assert.equal(result.value.ready, true);
    if (selection.kind !== "build-preparation") assert.ok(result.value.resources.some(value => value.kind === "model-record" && value.modelRevisionDigest === hash));
  }
});
test("workspace, actor, asset and resource denials withhold data before disclosure", async () => {
  for (const denial of ["actor", "policy", "asset", "resource"] as const) {
    const f = fixture();
    if (denial === "actor") Object.assign(f.authority.context, {organizationId: createOrganizationId("foreign")});
    if (denial === "policy") f.state.allowed = false;
    if (denial === "asset") f.state.assetAllowed = false;
    if (denial === "resource") f.state.resourceAllowed = false;
    assert.deepEqual(await f.run(), forbidden);
    if (denial !== "resource") assert.deepEqual(f.state.reads, []);
  }
  const f = fixture(); assert.deepEqual(await f.reader.execute({...f.query(), input: {...f.query().input, workspaceId: createWorkspaceId("foreign")}}, f.authority), forbidden);
  assert.deepEqual(f.state.reads, []);
});
test("withdrawal during each original await cannot publish late metadata", async () => {
  for (const stage of ["system", "revision", "build", "release", "prepare"] as const) {
    const f = fixture(); f.state.beforeRead = kind => {if (kind === stage) f.state.live = false;};
    const selection: HeadlessSystemLifecycleSelection = stage === "build" ? {kind: "build", buildId} : stage === "release" ? {kind: "release", releaseId}
      : stage === "prepare" ? {kind: "build-preparation", systemId, revisionId} : {kind: "system", systemId, revisionId};
    assert.deepEqual(await f.run(selection), forbidden);
  }
});
test("missing selected owners and resource policy never use another reader or fallback", async () => {
  const f = fixture();
  assert.deepEqual(await new Reader({...f.dependencies, builds: undefined}).execute(f.query({kind: "build", buildId}), f.authority), unavailable);
  assert.deepEqual(f.state.reads, []);
  assert.deepEqual(await new Reader({...f.dependencies, resourceAccess: undefined}).execute(f.query(), f.authority), unavailable);
  assert.deepEqual(await new Reader({...f.dependencies, preparation: undefined}).execute(f.query({kind: "build-preparation", systemId, revisionId}), f.authority), unavailable);
});
test("captured original method/receiver survives replacement after authorization starts", async () => {
  const f = fixture(); let replacement = 0, replaced = false;
  f.state.beforePolicy = () => {if (!replaced) {replaced = true; f.systems.readRecord = async () => {replacement++; throw new Error("PRIVATE replacement");};}};
  assert.equal((await f.run()).ok, true); assert.equal(replacement, 0); assert.deepEqual(f.state.reads, ["system", "revision"]);
});
test("replacement of the original policy or context retires the read", async () => {
  for (const change of ["policy", "context"] as const) {
    const f = fixture(); f.state.beforePolicy = () => {
      if (change === "policy") Object.assign(f.authority, {stillAllowed: async () => true});
      else Object.assign(f.authority, {context: {...f.authority.context}});
    };
    assert.deepEqual(await f.run(), forbidden); assert.deepEqual(f.state.reads, []);
  }
});
test("proxy/accessor request, authority and selected records execute no traps or getters", async () => {
  const f = fixture(); let calls = 0;
  const proxy = new Proxy({}, {getPrototypeOf() {calls++; return Object.prototype;}, ownKeys() {calls++; return [];}});
  assert.equal((await f.reader.execute(proxy, f.authority)).ok, false);
  assert.equal((await f.reader.execute(f.query(), proxy as HeadlessSystemLifecycleAuthority)).ok, false);
  assert.equal(calls, 0);
  Object.defineProperty(f.state.revision, "instances", {get() {calls++; return [];}, enumerable: true});
  assert.deepEqual(await f.run(), unavailable); assert.equal(calls, 0);
});
test("foreign, mismatched and unsafe saved targets never reach alternate repositories", async () => {
  for (const change of ["workspace", "system", "revision", "source"] as const) {
    const f = fixture();
    if (change === "workspace") f.state.build = {...f.state.build!, targetWorkspaceId: createWorkspaceId("foreign")};
    if (change === "system") f.state.build = {...f.state.build!, systemId: normalizeSystemBuilderSystemId("other")};
    if (change === "revision") f.state.revision = {...f.state.revision, revisionId: normalizeSystemBuilderRevisionId("other")};
    if (change === "source") f.state.release = {...f.state.release!, sourceBuildId: "C:\\private\\source" as typeof buildId};
    const result = await f.run(change === "source" ? {kind: "release", releaseId} : {kind: "build", buildId});
    assert.deepEqual(result, unavailable);
    if (change === "source") assert.equal(f.state.reads.includes("build"), false);
  }
});
test("inconsistent saved resource locks and release source evidence fail safely", async () => {
  const f = fixture(); f.state.build = {...f.state.build!, lock: {...f.state.build!.lock!, runtimeResourceBindings: [{...f.state.build!.lock!.runtimeResourceBindings![0], modelRecordId: "different"}]}};
  assert.deepEqual(await f.run({kind: "build", buildId}), unavailable);
  const g = fixture(); g.state.build = {...g.state.build!, lockDigest: normalizeSystemBuildDigest("sha256:" + "b".repeat(64))};
  assert.deepEqual(await g.run({kind: "release", releaseId}), unavailable);
});
test("missing build and original safe failures retain finite error envelopes", async () => {
  const f = fixture(); f.state.build = undefined; assert.deepEqual(await f.run({kind: "build", buildId}), {ok: false, code: "headless.not-found"});
  const g = fixture(); g.state.beforeRead = () => {throw new Error("PRIVATE C:\\failure sk-" + "x".repeat(32));};
  assert.deepEqual(await g.run(), unavailable);
});
test("readiness output keeps failure status and strips original diagnostic copy", async () => {
  const f = fixture(); f.state.prepared = {...f.state.prepared, status: "blocked", checks: f.state.prepared.checks.map(row => row.id === "current" ? {...row, status: "blocked"} : row)};
  const result = await f.run({kind: "build-preparation", systemId, revisionId}); assert.ok(result.ok && result.value.kind === "build-preparation");
  assert.equal(result.value.ready, false); assert.equal(JSON.stringify(result).includes("PRIVATE"), false);
});
test("revocation while checking a selected resource withholds all references", async () => {
  const f = fixture();
  const reader = new Reader({...f.dependencies, resourceAccess: {async authorize() {f.state.live = false;}}});
  assert.deepEqual(await reader.execute(f.query(), f.authority), forbidden);
});
test("invalid live predicate cannot authorize work or leak an unhandled rejection", async () => {
  const f = fixture(); Object.assign(f.authority, {isCurrent: () => Promise.reject(new Error("PRIVATE invalid fence"))});
  assert.deepEqual(await f.run(), forbidden); assert.deepEqual(f.state.reads, []);
  await new Promise<void>(resolve => setImmediate(resolve));
});
test("an authorized saved System retains existing maximum-length Asset references", async () => {
  const f = fixture(), instanceId = "i".repeat(200), id = normalizeAssetId("r".repeat(200)), version = "v".repeat(128);
  f.state.revision = {...f.state.revision, instances: [{...f.state.revision.instances[0], instanceId,
    resourceRefs: [{kind: "resource", id, version}]}]};
  const result = await f.run(); assert.ok(result.ok);
  assert.ok(result.value.resources.some(value => value.kind === "asset-reference" && value.instanceId === instanceId && value.reference.id === id && value.reference.version === version));
  assert.ok(result.value.resources.some(value => value.kind === "model-record" && value.instanceId === instanceId));
});
test("preparation envelopes reject success/value getters without invoking them", async () => {
  for (const key of ["ok", "value"]) {
    const f = fixture(); let calls = 0;
    const envelope = {ok: true, value: f.state.prepared};
    Object.defineProperty(envelope, key, {enumerable: true, get() {calls++; return key === "ok" ? true : f.state.prepared;}});
    const preparation: NonNullable<Dependencies["preparation"]> = {async execute() {
      return envelope as Awaited<ReturnType<NonNullable<Dependencies["preparation"]>["execute"]>>;
    }};
    const result = await new Reader({...f.dependencies, preparation}).execute(f.query({kind: "build-preparation", systemId, revisionId}), f.authority);
    assert.deepEqual(result, unavailable); assert.equal(calls, 0);
  }
});
