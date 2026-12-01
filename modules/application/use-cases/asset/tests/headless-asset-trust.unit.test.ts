import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version} from "../../../../contracts/headless";
import {ASSET_PACKAGE_MEDIA_TYPE} from "../../../../contracts/asset-package";
import {normalizeSha256Digest} from "../../../../contracts/asset-implementation";
import type {AssetPackageRecord, AssetPackageInspectionRecord} from "../../../../contracts/asset-package";
import type {AssetStudioWorkflowRecord} from "../../../../contracts/asset-studio";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {ReadHeadlessAssetTrustUseCase, captureHeadlessAssetTrustRequest} from "../headless-asset-trust.use-case";
import {draftFixture, organizationId, workspaceId, host, exact, at} from "./headless-asset-draft-fixture";
const digest = normalizeSha256Digest("sha256:" + "a".repeat(64));
async function fixture() {
  const f = await draftFixture();
  await f.implementations.createDraft({draftId: "implementation.proposal" as never, workspaceId, definitionRef: exact("asset.base"),
    displayName: "Private implementation title", status: "draft", revision: 1, createdAt: at, updatedAt: at, createdBy: "private-author"});
  const proposal: AssetStudioWorkflowRecord = {workflowId: "proposal.1", workspaceId, implementationDraftId: "implementation.proposal" as never,
    definitionRef: exact("asset.base"), mode: "manual", status: "proposed", intentDigest: digest,
    proposalArtifact: {artifactId: "artifact.private-proposal" as never, kind: "source", digest, mediaType: "application/json", sizeBytes: 40},
    proposalDigest: digest, planStepCount: 2, fileCount: 1, dependencyCount: 0, requestedCapabilities: [],
    diagnostics: [{severity: "warning", code: "source.review", message: "Private diagnostic", path: "private/code.ts"}],
    revision: 1, createdBy: "private-author", createdAt: at, updatedAt: at};
  const packageRecord: AssetPackageRecord = {recordId: "package.1", workspaceId, packageId: "package.example", version: "1.0.0",
    displayName: "Private package label", publisher: "Private publisher", packageDigest: digest,
    artifact: {artifactId: "artifact.private-package", digest, mediaType: ASSET_PACKAGE_MEDIA_TYPE, sizeBytes: 40},
    status: "disabled", trustLevel: "workspace-approved", definitionCount: 1, implementationCount: 1, requestedCapabilities: [], revision: 1,
    createdAt: at, updatedAt: at};
  const inspection: AssetPackageInspectionRecord = {inspectionId: "inspection.1", workspaceId, artifact: packageRecord.artifact,
    createdBy: "private-author", createdAt: at, summary: {inspectionId: "inspection.1", workspaceId, packageDigest: digest,
      definitionCount: 1, implementationCount: 1, entryCount: 2, expandedSizeBytes: 40, requestedCapabilities: [], supportedDeploymentProfiles: ["local-desktop"],
      signatureStatus: "missing", provenanceStatus: "unverified", sbomStatus: "missing", conflicts: ["Private conflict"],
      issues: [{severity: "warning", code: "package.review", message: "Private diagnostic", path: "private/code.ts"}], eligibleForAdmission: false, inspectedAt: at}};
  const proposalRows = [proposal], packageRows = [packageRecord];
  const calls: string[] = [];
  const dependencies = {organizationId, workspaceAccess: f.workspaceAccess, customizations: f.customizations,
    proposals: {async read(_workspace: unknown, id: string) {calls.push("proposal"); return proposalRows.find(row => row.workflowId === id);},
      async list() {calls.push("proposals"); return proposalRows;}},
    implementations: f.implementations,
    packages: {async readPackage(_workspace: unknown, id: string) {calls.push("package"); return packageRows.find(row => row.recordId === id);},
      async listPackages() {calls.push("packages"); return packageRows;}, async readInspection(_workspace: unknown, id: string) {calls.push("inspection"); return id === inspection.inspectionId ? inspection : undefined;}}};
  const owner = new ReadHeadlessAssetTrustUseCase(dependencies);
  const request = (selection: unknown) => ({version, operation: "assets.inspect-trust", input: {hostIncarnationId: host, workspaceId, selection}});
  return {...f, dependencies, owner, request, proposal, packageRecord, inspection, proposalRows, packageRows, calls};
}
async function metadata(f: Awaited<ReturnType<typeof fixture>>) {
  const rows = []; for (const namespace of await f.documents.listNamespaces()) rows.push([namespace, await f.documents.listDocuments(namespace)]);
  return JSON.stringify(rows);
}
test("original metadata inspection covers all records and inventories without writes, private content or admission", async () => {
  const f = await fixture(), before = await metadata(f), bytes = structuredClone([...f.bytes.values]);
  for (const selection of [{kind: "derived-draft", customizationId: "customization.existing", expectedRevision: 1},
    {kind: "studio-proposal", workflowId: "proposal.1", expectedRevision: 1}, {kind: "implementation", releaseId: "implementation-release.base.1", definitionRef: exact("asset.base")},
    {kind: "package-inspection", inspectionId: "inspection.1", packageDigest: digest}, {kind: "package", recordId: "package.1", packageDigest: digest, expectedRevision: 1},
    {kind: "studio-proposals"}, {kind: "packages"}]) {
    const result = await f.owner.execute(f.request(selection), f.authority); assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.value.effects, "none"); assert.equal(result.value.admission, "not-granted"); assert.equal(result.value.executionReadiness, "not-checked");
    assert.doesNotMatch(JSON.stringify(result), /Private|private-|private\/|createdBy|publishedBy|sourceArtifact|sourceOverlay|proposalArtifact|entryKey|diagnostics|artifactId|semanticPatch"/);
  }
  assert.equal(await metadata(f), before); assert.deepEqual([...f.bytes.values], bytes);
});
test("revision, workspace, selected digest and exact definition substitutions are refused", async () => {
  for (const fault of ["revision", "workspace", "digest", "artifact-digest", "definition", "missing"] as const) {
    const f = await fixture(); let selection: unknown = {kind: "package", recordId: "package.1", packageDigest: digest, expectedRevision: 1};
    if (fault === "revision") f.packageRecord = f.packageRows[0] = {...f.packageRecord, revision: 2};
    if (fault === "workspace") f.packageRecord = f.packageRows[0] = {...f.packageRecord, workspaceId: createWorkspaceId("workspace.other")};
    if (fault === "digest") selection = {...selection as object, packageDigest: "sha256:" + "b".repeat(64)};
    if (fault === "artifact-digest") f.packageRows[0] = {...f.packageRecord, artifact: {...f.packageRecord.artifact, digest: "sha256:" + "b".repeat(64) as never}};
    if (fault === "definition") selection = {kind: "implementation", releaseId: "implementation-release.base.1", definitionRef: exact("asset.other")};
    if (fault === "missing") selection = {kind: "studio-proposal", workflowId: "proposal.missing", expectedRevision: 1};
    assert.equal((await f.owner.execute(f.request(selection), f.authority)).ok, false, fault);
  }
});
test("permission and captured context withdrawal during original reads suppress late results", async () => {
  for (const fault of ["permission", "current", "actor", "workspace", "client", "host"] as const) {
    const f = await fixture(), read = f.dependencies.packages.readPackage;
    f.dependencies.packages.readPackage = async (...args) => {const result = await read(...args);
      if (fault === "permission") f.state.allowed = false;
      if (fault === "current") f.state.current = false;
      if (fault === "actor") f.authority.context.principalId = "other";
      if (fault === "workspace") f.authority.context.workspaceId = createWorkspaceId("workspace.other");
      if (fault === "client") f.authority.clientId = "8ac88ae0-4392-435d-866f-9d37d0864173";
      if (fault === "host") f.authority.hostIncarnationId = "b78003cb-a4c0-4982-886b-c219c511b3f2" as never;
      return result;
    };
    assert.deepEqual(await f.owner.execute(f.request({kind: "package", recordId: "package.1", packageDigest: digest, expectedRevision: 1}), f.authority), {ok: false, code: "headless.forbidden"}, fault);
  }
});
test("post-read permission continuations cannot replace a borrowed original release", async () => {
  const f = await fixture(), original = f.implementations.readRelease.bind(f.implementations);
  let borrowed: Awaited<ReturnType<typeof original>>;
  f.dependencies.implementations.readRelease = async (...args) => borrowed = await original(...args);
  f.state.hook = async kind => {if (kind === "policy" && borrowed) (borrowed as {version: string}).version = "9.9.9";};
  const result = await f.owner.execute(f.request({kind: "implementation", releaseId: "implementation-release.base.1", definitionRef: exact("asset.base")}), f.authority);
  assert.ok(result.ok && result.value.kind === "record" && result.value.summary.kind === "implementation", JSON.stringify(result));
  assert.equal(result.value.summary.version, "1.0.0"); assert.equal(borrowed?.version, "9.9.9");
});
test("proposal and package results also detach before post-read policy waits", async () => {
  for (const kind of ["studio-proposal", "package"] as const) {
    const f = await fixture(); let returned = false;
    if (kind === "package") {const read = f.dependencies.packages.readPackage;
      f.dependencies.packages.readPackage = async (...args) => {const value = await read(...args); returned = true; return value;};
    } else {const read = f.dependencies.proposals.read;
      f.dependencies.proposals.read = async (...args) => {const value = await read(...args); returned = true; return value;};}
    f.state.hook = async stage => {if (stage === "policy" && returned) {
      if (kind === "package") (f.packageRecord as {version: string}).version = "9.9.9";
      else (f.proposal as {planStepCount: number}).planStepCount = 9;
    }};
    const selection = kind === "package" ? {kind, recordId: "package.1", packageDigest: digest, expectedRevision: 1} : {kind, workflowId: "proposal.1", expectedRevision: 1};
    const result = await f.owner.execute(f.request(selection), f.authority); assert.ok(result.ok && result.value.kind === "record", JSON.stringify(result));
    if (result.value.summary.kind === "package") assert.equal(result.value.summary.version, "1.0.0");
    else {assert.equal(result.value.summary.kind, "studio-proposal"); assert.equal((result.value.summary as {planStepCount: number}).planStepCount, 2);}
  }
});
test("revocation remains visible but grants no use; original preparation still refuses the revoked base", async () => {
  const f = await fixture(); await f.implementations.saveRevocation({revocationId: "revocation.base" as never, releaseId: "implementation-release.base.1" as never,
    organizationId, reasonCode: "review", message: "Private reason", revokedAt: at, revokedBy: "private-author"});
  const result = await f.owner.execute(f.request({kind: "implementation", releaseId: "implementation-release.base.1", definitionRef: exact("asset.base")}), f.authority);
  assert.ok(result.ok && result.value.kind === "record" && result.value.summary.kind === "implementation"); assert.equal(result.value.summary.revoked, true);
  assert.equal(result.value.admission, "not-granted");
  const actual = await f.compiler.execute({version, operation: "assets.change-draft", input: {hostIncarnationId: host, workspaceId,
    idempotencyKey: "2bf65111-160a-4ab6-93f2-d7f4c8c83277", change: f.changes[2]}}, f.authority);
  assert.equal(actual.ok, false);
});
test("implementation build, snapshot and draft metadata must describe one exact lineage", async () => {
  const f = await fixture(), base = await f.implementations.readRelease("implementation-release.base.1" as never, workspaceId); assert.ok(base);
  await f.implementations.saveSourceSnapshot({snapshotId: "snapshot.linked" as never, workspaceId, draftId: "implementation.proposal" as never,
    artifact: f.proposal.proposalArtifact, createdAt: at, createdBy: "private-author"});
  await f.implementations.saveBuild({buildId: "build.linked" as never, workspaceId, draftId: "implementation.other" as never, sourceSnapshotId: "snapshot.linked" as never,
    toolchainProfile: "synthetic-builder", status: "succeeded", requestedFacets: ["logic"], outputArtifacts: [], evidenceArtifacts: [], diagnostics: [], createdAt: at, requestedBy: "private-author"});
  await f.implementations.saveRelease({...base, releaseId: "release.linked" as never, sourceSnapshotId: "snapshot.linked" as never, sourceBuildId: "build.linked" as never});
  const request = f.request({kind: "implementation", releaseId: "release.linked", definitionRef: exact("asset.base")});
  assert.deepEqual(await f.owner.execute(request, f.authority), {ok: false, code: "headless.unavailable"});
  const read = f.implementations.readBuild.bind(f.implementations);
  f.dependencies.implementations.readBuild = async (...args) => {const row = await read(...args); return row ? {...row, draftId: "implementation.proposal" as never} : undefined;};
  assert.ok((await f.owner.execute(request, f.authority)).ok);
});
test("inventories paginate exact captured views and reject changed view, actor and limits", async () => {
  const f = await fixture(); f.packageRows.push({...f.packageRecord, recordId: "package.2"});
  const first = await f.owner.execute(f.request({kind: "packages", limit: 1}), f.authority);
  assert.ok(first.ok && first.value.kind === "packages" && first.value.nextCursor); const cursor = first.value.nextCursor;
  const next = await f.owner.execute(f.request({kind: "packages", limit: 1, cursor}), f.authority);
  assert.ok(next.ok && next.value.kind === "packages"); assert.notDeepEqual(next.value.items, first.value.items);
  assert.deepEqual(await f.owner.execute(f.request({kind: "packages", limit: 2, cursor}), f.authority), {ok: false, code: "headless.stale"});
  f.packageRows[1] = {...f.packageRows[1], revision: 2};
  assert.deepEqual(await f.owner.execute(f.request({kind: "packages", limit: 1, cursor}), f.authority), {ok: false, code: "headless.stale"});
  f.authority.clientId = "8ac88ae0-4392-435d-866f-9d37d0864173";
  assert.deepEqual(await f.owner.execute(f.request({kind: "packages", limit: 1, cursor}), f.authority), {ok: false, code: "headless.stale"});
});
test("active inputs, borrowed proxy records and missing owners fail closed without evaluating traps", async () => {
  const f = await fixture(); let traps = 0;
  const proxy = new Proxy({}, {get() {traps++; throw new Error("Private");}, ownKeys() {traps++; throw new Error("Private");}, getPrototypeOf() {traps++; throw new Error("Private");}});
  assert.equal(captureHeadlessAssetTrustRequest(proxy, host).ok, false); assert.equal(traps, 0);
  f.dependencies.packages.readPackage = (() => proxy) as never;
  assert.deepEqual(await f.owner.execute(f.request({kind: "package", recordId: "package.1", packageDigest: digest, expectedRevision: 1}), f.authority), {ok: false, code: "headless.unavailable"});
  assert.equal(traps, 0);
  const thenable = Object.defineProperty({}, "then", {get() {traps++; throw new Error("Private");}});
  f.dependencies.packages.readPackage = (() => thenable) as never;
  assert.deepEqual(await f.owner.execute(f.request({kind: "package", recordId: "package.1", packageDigest: digest, expectedRevision: 1}), f.authority), {ok: false, code: "headless.unavailable"});
  assert.equal(traps, 0); Object.defineProperty(f.dependencies.packages, "readPackage", {enumerable: true, configurable: true, get() {traps++; return () => proxy;}});
  assert.equal((await f.owner.execute(f.request({kind: "package", recordId: "package.1", packageDigest: digest, expectedRevision: 1}), f.authority)).ok, false); assert.equal(traps, 0);
});
