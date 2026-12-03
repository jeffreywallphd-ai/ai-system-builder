import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {publicSystemDesignFixture} from "./headless-system-design-public-save.fixture";
import {composeAssetImplementationKernel, SYSTEM_FOUNDATION_V3_TRUSTED_IMPLEMENTATION_SEEDS} from "../composeAssetImplementationKernel";
import {composeHeadlessSystemBuildPreparation} from "../headlessSystemBuildPreparation";
import {HEADLESS_CONTRACT_VERSION, readHeadlessSystemBuildPreparationReply, type HeadlessSystemBuildPreparationRequest} from "../../../../contracts/headless";

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
test(`${kind}/${storage} prepares through original recorded definitions, implementation resolution and guided checks without writes`, async t => {
  const f = await publicSystemDesignFixture(t, kind, storage), {workspaceId, organizationId, principalId} = f.scope;
  const saved = await f.repository.readRevision(workspaceId, f.record.systemId, f.record.currentRevisionId!); assert.ok(saved);
  const definitions = createLocalAssetDefinitionRepositoryAdapter({documents: kind === "Managed" ? f.platform : f.documents, rootDir: f.base.rootDirectory});
  // Arrange real recorded implementation metadata BEFORE switching to the
  // read-only owner. Preparation has no registration/installer callback.
  const kernel = composeAssetImplementationKernel({documents: f.documents, definitions,
    trustedSeeds: SYSTEM_FOUNDATION_V3_TRUSTED_IMPLEMENTATION_SEEDS.filter(seed => saved.instances.some(instance => instance.definitionRef.id === seed.definitionRef.id))});
  await kernel.ensureTrustedBuiltIns();
  let writes = 0;
  const noWrite = async (): Promise<never> => {writes++; throw Error("Preparation must not write.");};
  function readOnly(store: StructuredDocumentStore): StructuredDocumentStore {
    return {organizationId: store.organizationId, forOrganization: id => readOnly(store.forOrganization(id)),
      readDocument: store.readDocument.bind(store), listNamespaces: store.listNamespaces.bind(store), listDocuments: store.listDocuments.bind(store),
      writeDocument: noWrite, deleteDocument: noWrite, runInTransaction: callback => store.runInTransaction(owner => callback(readOnly(owner)))};
  }
  const query: HeadlessSystemBuildPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-build", input: {
    hostIncarnationId: f.host, workspaceId, systemId: f.record.systemId, baseRecordRevision: f.record.revision,
    baseRevisionId: saved.revisionId, idempotencyKey: randomUUID()}};
  const profile = {id: kind === "Desktop" ? "local-desktop" : "campus-server", label: kind === "Desktop" ? "This computer" : "Server",
    deploymentProfile: kind === "Desktop" ? "local-desktop" as const : "campus-server" as const, availableCapabilities: [],
    permittedTrustLevels: ["system-trusted" as const], hostApiVersion: "1.0.0", toolchainProfile: "ai-system-builder/1.0.0"};
  const required: string[][] = [], original = composeHeadlessSystemBuildPreparation({documents: readOnly(f.documents),
    definitionDocuments: readOnly(kind === "Managed" ? f.platform : f.documents), rootDirectory: f.base.rootDirectory, profile,
    workspaceAccess: {async authorize(id) {assert.equal(id, workspaceId);}},
    buildAccess: {async authorize(id, scopes) {
      assert.equal(id, workspaceId); required.push([...scopes]); const workspace = await f.workspaces.readWorkspace(id); assert.ok(workspace);
      await f.authorization.authorizeWorkspaceOperation({workspace, operation: "headless.systems.prepare-build", requiredScopes: scopes}); return true;
    }}, resourceAccess: {async authorize() {assert.fail("No reference was selected in the synthetic base system.");}}});
  const authority = {hostIncarnationId: f.host, clientId: f.registeredClientId,
    context: {organizationId, principalId, workspaceId}, isCurrent: f.current, stillAllowed: async () => f.current()};
  const prepared = await original.execute(query, authority); assert.ok(prepared.ok, JSON.stringify(prepared));
  assert.equal(prepared.value.profile.deploymentProfile, profile.deploymentProfile);
  assert.equal(prepared.value.summary.instanceCount, saved.instances.length); assert.equal(prepared.value.summary.bindingCount, saved.bindings.length);
  assert.ok(required.every(scopes => scopes.includes("asset:write") && scopes.includes("artifact:write")));
  assert.deepEqual(readHeadlessSystemBuildPreparationReply({ok: true, operation: query.operation, value: prepared.value}, query), {ok: true, operation: query.operation, value: prepared.value});
  assert.equal(writes, 0); assert.doesNotMatch(JSON.stringify(prepared), /PRIVATE|toolchain|permittedTrustLevels|sourceCode|selectedConfiguration/);
  assert.equal((await f.repository.readRecord(workspaceId, f.record.systemId))?.revision, f.record.revision);
  f.state.live = false; assert.deepEqual(await original.execute(query, authority), {ok: false, code: "headless.forbidden"}); assert.equal(writes, 0);
});

test("invalid trusted configuration fails before stores or dependency getters are touched", () => {
  let effects = 0;
  const bad = Object.defineProperties({}, {profile: {enumerable: true, get() {effects++; throw Error("PRIVATE");}}, documents: {get() {effects++; throw Error("PRIVATE");}}});
  assert.throws(() => composeHeadlessSystemBuildPreparation(bad as never)); assert.equal(effects, 0);
});
