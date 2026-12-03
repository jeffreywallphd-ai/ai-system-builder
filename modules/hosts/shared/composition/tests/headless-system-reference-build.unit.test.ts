import assert from "node:assert/strict";
import {test} from "node:test";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createSha256SystemBuildHasher, createSystemBuildArtifactAdapter} from "../../../../adapters/storage/system-build";
import type {ArtifactObjectStoragePort} from "../../../../application/ports/storage";
import type {SystemBuildRecord, SystemBuildArtifactDescriptor} from "../../../../contracts/system-build";
import {normalizeSystemBuildId} from "../../../../contracts/system-build";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createStoreArtifactSuccessResult, createRetrieveArtifactSuccessResult, createRetrieveArtifactFailureResult, normalizeStorageArtifactKey} from "../../../../contracts/storage";
import {SYSTEM_FOUNDATION_CURRENT_PACK_MANIFEST} from "../../../../application/services/asset-packs/system-packs";
import {canonicalizeSystemBuildValue} from "../../../../application/services/system-build";
import {composeAssetImplementationKernel, SYSTEM_FOUNDATION_V3_TRUSTED_IMPLEMENTATION_SEEDS} from "../composeAssetImplementationKernel";
import {composeSystemBuilder} from "../composeSystemBuilder";
import {composeSystemBuild} from "../composeSystemBuild";
import {composeHeadlessSystemReferenceBuild as compose} from "../headlessSystemReferenceBuild";

const limits = {maxRecords: 4, maxAuditEntries: 32, maxStoredBytes: 128 * 1024}, workspaceId = createWorkspaceId("workspace-actual-reference-build"),
  timestamp = "2026-12-03T08:00:00.000Z";
function originalResponse<T>(value: T) {
  const {observedReport: _facts, ...original} = {...value, observedReport: undefined}; return original;
}
async function fixture() {
  const documents = createInMemoryStructuredDocumentStore(), definitions = new Map(SYSTEM_FOUNDATION_CURRENT_PACK_MANIFEST.assets.map(entry =>
    [JSON.stringify([entry.definition.definitionId, entry.definition.version]), entry.definition]));
  const get = async (ref: {id: string; version?: string}) => definitions.get(JSON.stringify([ref.id, ref.version]));
  const builder = composeSystemBuilder({documents, definitions: {readExactDefinition: get},
    assetRegistryRead: {listDefinitionCards: async () => ({items: []}), readDefinitionDetail: async () => undefined},
    generateSystemId: () => "system.actual-reference", now: () => timestamp});
  const created = await builder.useCases.createFromTemplate.execute({workspaceId, templateId: "reference.secured-data-entry@1.0.0",
    name: "Synthetic request intake", actorId: "reference-owner"}); assert.ok(created.ok);
  assert.ok(created.value.currentRevisionId);
  const kernel = composeAssetImplementationKernel({documents, definitions: {getDefinition: get,
    async saveDefinition() {assert.fail("Source tests cannot author definitions.");}, async listDefinitions() {return {definitions: []};}},
    trustedSeeds: SYSTEM_FOUNDATION_V3_TRUSTED_IMPLEMENTATION_SEEDS, now: () => timestamp});
  await kernel.ensureTrustedBuiltIns();
  const objects = new Map<string, Uint8Array>();
  const storage: ArtifactObjectStoragePort = {
    async storeArtifact(request, context) {
      assert.equal(context?.workspaceId, workspaceId); assert.equal(request.overwrite, false); assert.ok(request.content instanceof Uint8Array);
      const key = normalizeStorageArtifactKey(request.descriptor.key!); assert.equal(objects.has(key), false); objects.set(key, request.content.slice());
      return createStoreArtifactSuccessResult({...request.descriptor, key});
    },
    async retrieveArtifact<T>(request: Parameters<ArtifactObjectStoragePort["retrieveArtifact"]>[0], context?: Parameters<ArtifactObjectStoragePort["retrieveArtifact"]>[1]) {
      assert.equal(context?.workspaceId, workspaceId); const bytes = objects.get(request.key);
      return bytes ? createRetrieveArtifactSuccessResult({key: request.key}, bytes.slice() as T) : createRetrieveArtifactFailureResult<T>({code: "not-found", message: "Missing synthetic file."});
    },
    async hasArtifact() {assert.fail("No discovery is needed.");}, async deleteArtifact() {assert.fail("Tests grant no object deletion.");},
  };
  const hasher = createSha256SystemBuildHasher(), artifacts = createSystemBuildArtifactAdapter(storage),
    profile = {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop" as const, availableCapabilities: [],
      permittedTrustLevels: ["system-trusted" as const], hostApiVersion: "1.0.0", toolchainProfile: "system-builder/1.0.0"};
  const builds = composeSystemBuild({documents, systemBuilder: builder, artifacts, hasher, guidedProfile: profile,
    resolver: {resolve: query => kernel.useCases.resolve.execute(query)}, now: () => timestamp});
  const requested = await builds.useCases.request.execute({buildId: normalizeSystemBuildId("build.actual-reference"), workspaceId,
    systemId: created.value.systemId, systemRevisionId: created.value.currentRevisionId, deploymentProfile: profile.deploymentProfile,
    availableCapabilities: [], permittedTrustLevels: profile.permittedTrustLevels, hostApiVersion: profile.hostApiVersion,
    toolchainProfile: profile.toolchainProfile, actorId: "reference-owner"});
  assert.ok(requested.ok, JSON.stringify(requested)); assert.equal(requested.value.status, "succeeded"); const build = requested.value;
  assert.ok(build.lock && build.lockDigest); const manifest = build.outputArtifacts.find(item => item.kind === "manifest"); assert.ok(manifest);
  const target = {workspaceId, systemId: build.systemId, revisionId: build.systemRevisionId, buildId: build.buildId,
    lockDigest: build.lockDigest, manifestDigest: manifest.digest, entityType: "service-request"};
  const state = {current: true, reads: 0, resolves: 0, artifactReads: 0,
    readOverride: undefined as ((value: SystemBuildRecord | undefined) => SystemBuildRecord | undefined) | undefined,
    artifactOverride: undefined as ((bytes: Uint8Array) => Uint8Array) | undefined,
    onResolve: undefined as (() => Promise<void>) | undefined};
  const options: Parameters<typeof compose>[0] = {repository: {async readBuild(workspace, id) {
    state.reads++; const value = await builds.repository.readBuild(workspace, id); return state.readOverride ? state.readOverride(value) : value;
  }}, artifacts: {async readVerified<T>(workspace: typeof workspaceId, descriptor: SystemBuildArtifactDescriptor) {
    state.artifactReads++; const bytes = await artifacts.readVerified<Uint8Array>(workspace, descriptor);
    return (state.artifactOverride ? state.artifactOverride(bytes) : bytes) as T;
  }}, resolver: {async resolve(query) {state.resolves++; await state.onResolve?.(); return kernel.useCases.resolve.execute(query);}}, limits, maxDurationMs: 30000};
  return {state, options, owner: compose(options), target, build, manifest, artifacts, builds, hasher, kernel, objects};
}

test("reports only actual numeric progress and retains disposed partial facts on cancellation", async () => {
  const f = await fixture(), events: [string, number][] = [];
  const result = await f.owner.run(f.target, () => f.state.current, async (phase, completed) => {events.push([phase, completed]);});
  assert.equal(result.kind, "checked");
  assert.deepEqual(events, [["checking-source", 0], ["running-cases", 0], ...Array.from({length: 8}, (_, i) => ["running-cases", i + 1])]);
  const stopped = await f.owner.run(f.target, () => f.state.current, async (phase, completed) => {
    if (phase === "running-cases" && completed === 3) f.state.current = false;
  });
  assert.equal(stopped.kind, "cancelled");
  const observed = "observedReport" in stopped ? stopped.observedReport : undefined;
  assert.equal(observed?.status, "cancelled"); assert.equal(observed?.cases.length, 3); assert.equal(observed?.sourceDigest, f.target.manifestDigest);
  assert.equal(observed?.allocation.disposed, true); assert.equal(observed?.allocation.records, 0); assert.equal(observed?.allocation.auditEntries, 0);
});

test("an active progress callback is rejected before original source ports", async () => {
  const f = await fixture(); let evaluated = 0;
  const observer = new Proxy(async () => {}, {apply() {evaluated++; throw Error("PRIVATE");}});
  assert.deepEqual(await f.owner.run(f.target, () => true, observer), {kind: "unavailable", stage: "target"});
  assert.equal(evaluated, 0); assert.equal(f.state.reads, 0); assert.equal(f.state.artifactReads, 0); assert.equal(f.state.resolves, 0);
});

test("binds actual original template/build/seed resolution and verified bytes to fixed executed reference cases", async () => {
  const f = await fixture(), first = f.build.lock!.resolvedImplementations[0];
  const resolved = await f.kernel.useCases.resolve.execute({workspaceId, definitionRef: first.definitionRef,
    lockedReleaseId: first.releaseId as Parameters<typeof f.kernel.useCases.resolve.execute>[0]["lockedReleaseId"],
    requiredFacets: first.facets.map(item => item.kind), deploymentProfile: f.build.lock!.deploymentProfile,
    availableCapabilities: [], permittedTrustLevels: ["system-trusted"], hostApiVersion: f.build.lock!.hostApiVersion});
  assert.equal(resolved.status, "ready"); assert.deepEqual(resolved.selectedFacets, first.facets);
  assert.deepEqual([resolved.selectedRelease?.definitionRef.kind, resolved.selectedRelease?.definitionRef.id, resolved.selectedRelease?.definitionRef.version],
    [first.definitionRef.kind, first.definitionRef.id, first.definitionRef.version]);
  const query = {...f.target}, pending = f.owner.run(query, () => f.state.current); query.entityType = "changed-after-call";
  const result = await pending; assert.equal(result.kind, "checked", JSON.stringify(result)); if (result.kind !== "checked") assert.fail();
  assert.deepEqual(result.target, f.target); assert.equal(result.report.sourceDigest, f.target.manifestDigest);
  assert.equal(result.report.status, "completed"); assert.equal(result.report.counts.failed, 0); assert.ok(result.report.counts.passed >= 6);
  assert.equal(result.report.allocation.created, true); assert.equal(result.report.allocation.disposed, true);
  assert.equal(result.report.allocation.records, 0); assert.equal(result.report.allocation.storedBytes, 0);
  assert.equal(f.state.reads, 2); assert.equal(f.state.artifactReads, 1); assert.equal(f.state.resolves, f.build.lock!.resolvedImplementations.length * 2);
  assert.equal(Object.isFrozen(result), true); assert.equal(JSON.stringify(result).includes("selectedConfiguration"), false);
});

test("denies foreign, unfinished, cancelled, changed-lock and unsupported facet/model sources before artifact access", async () => {
  const f = await fixture();
  for (const mutate of [(value: SystemBuildRecord) => ({...value, targetWorkspaceId: createWorkspaceId("foreign")}),
    (value: SystemBuildRecord) => ({...value, status: "running" as const}), (value: SystemBuildRecord) => ({...value, cancellationRequested: true}),
    (value: SystemBuildRecord) => ({...value, lockDigest: "sha256:" + "b".repeat(64)}),
    (value: SystemBuildRecord) => ({...value, lock: {...value.lock!, toolchainProfile: "changed"}})]) {
    f.state.readOverride = value => value && mutate(value) as SystemBuildRecord;
    assert.deepEqual(await f.owner.run(f.target, () => true), {kind: "unavailable", stage: "build"});
  }
  assert.equal(f.state.artifactReads, 0);
  const forged = {...f.build, lock: {...f.build.lock!, resolvedImplementations: [
    {...f.build.lock!.resolvedImplementations[0], trustLevel: "workspace-approved" as const}, ...f.build.lock!.resolvedImplementations.slice(1)]}};
  const lockDigest = f.hasher.digest(canonicalizeSystemBuildValue(forged.lock)); f.state.readOverride = () => ({...forged, lockDigest});
  assert.deepEqual(await f.owner.run({...f.target, lockDigest}, () => true), {kind: "unavailable", stage: "build"}); assert.equal(f.state.artifactReads, 0);
  const modelLock = {...f.build.lock!, runtimeResourceBindings: [{instanceId: f.build.lock!.resolvedImplementations[0].instanceId,
    bindingKind: "model-record" as const, capabilityKind: "text-generation" as const, modelRecordId: "model.not-run",
    modelRevisionDigest: f.hasher.digest("Synthetic metadata only")} ]};
  const executableLock = {...f.build.lock!, resolvedImplementations: f.build.lock!.resolvedImplementations.map((item, index) => index ? item :
    {...item, facets: [{...item.facets[0], runtimeKind: "isolated-worker" as const}]})};
  for (const lock of [modelLock, executableLock]) {
    const lockDigest = f.hasher.digest(canonicalizeSystemBuildValue(lock)); f.state.readOverride = () => ({...f.build, lock, lockDigest});
    assert.deepEqual(await f.owner.run({...f.target, lockDigest}, () => true), {kind: "unavailable", stage: "build"});
  }
  f.state.readOverride = () => ({...f.build, outputArtifacts: f.build.outputArtifacts.map(item => item.kind === "manifest" ? {...item, sizeBytes: 256 * 1024 + 1} : item)});
  assert.deepEqual(await f.owner.run(f.target, () => true), {kind: "unavailable", stage: "build"}); assert.equal(f.state.artifactReads, 0);
});

test("uses the original verified reader and rejects corrupt bytes and mismatched but correctly hashed manifests", async () => {
  const f = await fixture(); f.state.artifactOverride = bytes => {const changed = bytes.slice(); changed[0] ^= 1; return changed;};
  assert.deepEqual(await f.owner.run(f.target, () => true), {kind: "unavailable", stage: "artifact"}); assert.equal(f.state.artifactReads, 1);
  f.state.artifactOverride = undefined;
  const original = JSON.parse(new TextDecoder().decode(await f.artifacts.readVerified<Uint8Array>(workspaceId, f.manifest)));
  original.systemRevisionId = "revision.foreign";
  const other = await f.artifacts.putImmutable({workspaceId, kind: "manifest", mediaType: f.manifest.mediaType, content: JSON.stringify(original)});
  f.state.readOverride = value => value && ({...value, outputArtifacts: value.outputArtifacts.map(item => item.kind === "manifest" ? other : item)});
  assert.deepEqual(await f.owner.run({...f.target, manifestDigest: other.digest}, () => true), {kind: "unavailable", stage: "manifest"}); assert.equal(f.state.artifactReads, 2);
});

test("original revocation before access and after execution prevents a checked result", async () => {
  for (const afterExecution of [false, true]) {
    const f = await fixture(), first = f.build.lock!.resolvedImplementations[0], count = f.build.lock!.resolvedImplementations.length;
    f.state.onResolve = async () => {
      if (f.state.resolves !== (afterExecution ? count + 1 : 1)) return;
      const result = await f.kernel.useCases.revokeRelease.execute({releaseId: first.releaseId as Parameters<typeof f.kernel.useCases.revokeRelease.execute>[0]["releaseId"],
        reasonCode: "qualification", message: "Synthetic revocation", actorId: "system"}); assert.ok(result.ok);
    };
    const checked = await f.owner.run(f.target, () => true);
    assert.deepEqual(originalResponse(checked), {kind: "unavailable", stage: afterExecution ? "implementation-after" : "implementation-before"});
    const observed = "observedReport" in checked ? checked.observedReport : undefined;
    if (afterExecution) {assert.equal(observed?.status, "completed"); assert.equal(observed?.counts.passed, 8); assert.equal(observed?.allocation.disposed, true);}
    else assert.equal(observed, undefined);
    assert.equal(f.state.artifactReads, afterExecution ? 1 : 0);
  }
});

test("a ready label cannot replace complete current original release proof", async () => {
  const f = await fixture(), original = f.options.resolver.resolve;
  for (const mutate of [(release: NonNullable<Awaited<ReturnType<typeof original>>["selectedRelease"]>) => ({...release, revoked: undefined}),
    (release: NonNullable<Awaited<ReturnType<typeof original>>["selectedRelease"]>) => ({...release, packageDigest: "sha256:" + "b".repeat(64)})]) {
    const owner = compose({...f.options, resolver: {async resolve(query) {
      const result = await original(query); assert.ok(result.selectedRelease);
      return {...result, selectedRelease: mutate(result.selectedRelease)} as Awaited<ReturnType<typeof original>>;
    }}});
    assert.deepEqual(await owner.run(f.target, () => true), {kind: "unavailable", stage: "implementation-before"});
  }
  assert.equal(f.state.artifactReads, 0);
});

test("checks native binary slots without invoking accessors and refuses shared mutable bytes", async () => {
  const f = await fixture(); let accessors = 0;
  f.state.artifactOverride = bytes => {
    Object.defineProperty(bytes, "byteLength", {get() {accessors++; throw Error("PRIVATE accessor");}}); return bytes;
  };
  assert.equal((await f.owner.run(f.target, () => true)).kind, "checked"); assert.equal(accessors, 0);
  f.state.artifactOverride = bytes => {const shared = new Uint8Array(new SharedArrayBuffer(bytes.length)); shared.set(bytes); return shared;};
  assert.deepEqual(await f.owner.run(f.target, () => true), {kind: "unavailable", stage: "artifact"});
});

test("rechecks the exact original build after execution and withholds changed or withdrawn results", async () => {
  const f = await fixture();
  f.state.readOverride = value => value && f.state.reads === 2 ? {...value, revision: value.revision + 1} : value;
  const changed = await f.owner.run(f.target, () => true);
  assert.deepEqual(originalResponse(changed), {kind: "unavailable", stage: "build-recheck"}); assert.equal(f.state.reads, 2);
  assert.equal("observedReport" in changed && changed.observedReport?.counts.passed, 8);
  f.state.reads = 0; f.state.readOverride = value => {if (f.state.reads === 2) f.state.current = false; return value;};
  const withdrawn = await f.owner.run(f.target, () => f.state.current);
  assert.deepEqual(originalResponse(withdrawn), {kind: "cancelled"});
  assert.equal("observedReport" in withdrawn && withdrawn.observedReport?.counts.passed, 8);
  f.state.current = true; f.state.readOverride = undefined;
  const result = await f.owner.run(f.target, () => true); assert.equal(result.kind, "checked");
  if (result.kind === "checked") assert.equal(result.report.allocation.disposed, true);
});

test("captures original methods, refuses concurrent work and latches currentness after awaits", async () => {
  const f = await fixture(), running = f.owner.run(f.target, () => f.state.current);
  assert.deepEqual(await f.owner.run(f.target, () => true), {kind: "busy"}); assert.equal((await running).kind, "checked");
  f.options.repository.readBuild = async () => {assert.fail("The captured original reader must remain selected.");};
  assert.equal((await f.owner.run(f.target, () => true)).kind, "checked");
  f.state.readOverride = value => {f.state.current = false; return value;};
  assert.deepEqual(await f.owner.run(f.target, () => f.state.current), {kind: "cancelled"});
  const before = f.state.reads; assert.deepEqual(await f.owner.run(f.target, () => false), {kind: "cancelled"}); assert.equal(f.state.reads, before);
});

test("denies active input without invoking traps and omits private errors", async () => {
  const f = await fixture(); let traps = 0;
  const proxy = new Proxy({}, {ownKeys() {traps++; throw Error("PRIVATE failure");}}), getter = {...f.target, get buildId() {traps++; throw Error("PRIVATE failure");}};
  for (const input of [proxy, getter, {...f.target, extra: "undeclared"}, {...f.target, buildId: "../path"}])
    assert.deepEqual(await f.owner.run(input, () => true), {kind: "unavailable", stage: "target"});
  assert.equal(traps, 0); assert.equal(f.state.reads, 0);
  f.state.readOverride = () => {throw Error("PRIVATE failure");};
  assert.equal(JSON.stringify(await f.owner.run(f.target, () => true)), '{"kind":"unavailable","stage":"build"}');
});
