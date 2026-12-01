import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, readHeadlessAssetTrustRequest, readHeadlessAssetTrustValue,
  type HeadlessAssetTrustSelection, type HeadlessAssetTrustRequest, isHeadlessHostIncarnationId, parseHeadlessReadRequest} from "../index";
const rawHost = "914adbca-10b9-4033-85af-7ba9011180a1"; assert.ok(isHeadlessHostIncarnationId(rawHost));
const host = rawHost;
const workspaceId = "workspace.trust", digest = "sha256:" + "a".repeat(64);
const definitionRef = {kind: "asset-definition-version", id: "asset.example", version: "1.0.0"};
const selections = [
  {kind: "derived-draft", customizationId: "customization.example", expectedRevision: 1},
  {kind: "studio-proposal", workflowId: "proposal.example", expectedRevision: 1},
  {kind: "implementation", releaseId: "release.example", definitionRef},
  {kind: "package-inspection", inspectionId: "inspection.example", packageDigest: digest},
  {kind: "package", recordId: "package.example", packageDigest: digest, expectedRevision: 1},
  {kind: "studio-proposals", limit: 2}, {kind: "packages", limit: 2},
] as const;
const request = (selection: unknown) => ({version, operation: "assets.inspect-trust", input: {hostIncarnationId: host, workspaceId, selection}});
function parsed(selection: unknown): HeadlessAssetTrustRequest {const result = readHeadlessAssetTrustRequest(request(selection), host); assert.ok(result.ok); return result.request;}
const common = {workspaceId, effects: "none", admission: "not-granted", executionReadiness: "not-checked"};
const summaries = [
  {kind: "derived-draft", customizationId: "customization.example", definitionRef, revision: 1, status: "reviewed",
    base: {definitionRef, implementationReleaseId: "release.example", sourceSnapshotId: "snapshot.base", sourceDigest: digest, revoked: false},
    review: {sourceSnapshotId: "snapshot.review", sourceDigest: digest, semanticPatchDigest: digest, materializedFromRevision: 1}},
  {kind: "studio-proposal", workflowId: "proposal.example", implementationDraftId: "draft.example", definitionRef, revision: 1, status: "proposed",
    proposalDigest: digest, intentDigest: digest, planStepCount: 2, fileCount: 1, dependencyCount: 0, requestedCapabilities: []},
  {kind: "implementation", releaseId: "release.example", definitionRef, version: "1.0.0", status: "published", declaredTrustLevel: "workspace-approved",
    packageDigest: digest, revoked: false, revocationIds: [], facets: [{facetId: "facet.example", kind: "logic", runtimeKind: "declarative-engine", requiredCapabilities: [], deploymentProfiles: ["local-desktop"]}]},
  {kind: "package-inspection", inspectionId: "inspection.example", packageDigest: digest, definitionCount: 1, implementationCount: 1,
    entryCount: 2, expandedSizeBytes: 500, signatureStatus: "missing", provenanceStatus: "unverified", sbomStatus: "missing", declaredEligibility: false,
    requestedCapabilities: [], deploymentProfiles: ["local-desktop"]},
  {kind: "package", recordId: "package.example", packageId: "package.id", version: "1.0.0", packageDigest: digest, revision: 1, status: "disabled", requestedCapabilities: []},
];
test("all exact trust selectors and public read parsing are closed, detached and effect free", () => {
  for (const selection of selections) {
    const source = request(selection), result = readHeadlessAssetTrustRequest(source, host); assert.ok(result.ok);
    assert.deepEqual(parseHeadlessReadRequest(source, host), result); assert.deepEqual(result.request, source);
    assert.notStrictEqual(result.request.input.selection, selection);
    assert.deepEqual(readHeadlessAssetTrustRequest({...source, permission: true}, host), {ok: false, code: "headless.invalid-request"});
    assert.deepEqual(readHeadlessAssetTrustRequest({...source, input: {...source.input, selection: {...selection, execute: true}}}, host), {ok: false, code: "headless.invalid-request"});
  }
});
test("trust reads reject changed host, ambiguous identities, effects, active fields and unbounded queries", () => {
  for (const selection of [{kind: "packages", limit: 0}, {kind: "packages", limit: 33}, {kind: "packages", cursor: "../private"},
    {kind: "package", recordId: "../package", packageDigest: digest, expectedRevision: 1},
    {kind: "package", recordId: "package.example", packageDigest: digest, expectedRevision: 0},
    {kind: "implementation", releaseId: "release.example", definitionRef: {...definitionRef, version: undefined}},
    {kind: "studio-proposal", workflowId: "proposal.example", expectedRevision: 1, actorId: "other"}])
    assert.equal(readHeadlessAssetTrustRequest(request(selection), host).ok, false);
  const otherHost = "b78003cb-a4c0-4982-886b-c219c511b3f2";
  assert.deepEqual(readHeadlessAssetTrustRequest({...request(selections[0]), input: {...request(selections[0]).input, hostIncarnationId: otherHost}}, host), {ok: false, code: "headless.host-changed"});
  let calls = 0; const active = {...selections[0]}; Object.defineProperty(active, "expectedRevision", {enumerable: true, get() {calls++; return 1;}});
  assert.equal(readHeadlessAssetTrustRequest(request(active), host).ok, false); assert.equal(calls, 0);
});
test("safe exact summaries preserve metadata identity without granting executable authority", () => {
  for (let index = 0; index < summaries.length; index++) {
    const original = {...common, kind: "record", summary: summaries[index]};
    const value = readHeadlessAssetTrustValue(original, parsed(selections[index])); assert.deepEqual(value, original); assert.notStrictEqual(value, original);
    for (const bad of [{...original, admission: "approved"}, {...original, executionReadiness: "ready"},
      {...original, summary: {...summaries[index], sourceCode: "private"}}, {...original, workspaceId: "workspace.other"}])
      assert.throws(() => readHeadlessAssetTrustValue(bad, parsed(selections[index])));
  }
});
test("result correlation refuses substitutions, duplicate facets and contradictory revocation", () => {
  for (let index = 0; index < summaries.length; index++) {
    const input = selections[index] as HeadlessAssetTrustSelection;
    const changed = {...summaries[index], ...("expectedRevision" in input ? {revision: 2} : {packageDigest: "sha256:" + "b".repeat(64)})};
    if (index !== 2) assert.throws(() => readHeadlessAssetTrustValue({...common, kind: "record", summary: changed}, parsed(input)));
  }
  const implementation = summaries[2];
  for (const change of [{definitionRef: {...definitionRef, version: "2.0.0"}}, {revoked: true},
    {facets: [implementation.facets![0], implementation.facets![0]]}, {facets: [{...implementation.facets![0], deploymentProfiles: ["local-desktop", "local-desktop"]}]}])
    assert.throws(() => readHeadlessAssetTrustValue({...common, kind: "record", summary: {...implementation, ...change}}, parsed(selections[2])));
});
test("finite inventory pages accept only matching safe cards", () => {
  const proposal = summaries[1]; const item = {kind: "studio-proposal", workflowId: proposal.workflowId, implementationDraftId: proposal.implementationDraftId,
    definitionRef, revision: 1, status: "proposed"};
  const input = parsed({kind: "studio-proposals", limit: 1});
  assert.equal(readHeadlessAssetTrustValue({...common, kind: "studio-proposals", items: [item]}, input).kind, "studio-proposals");
  for (const items of [[item, item], [{...item, createdBy: "private"}], [{...item, kind: "package"}]])
    assert.throws(() => readHeadlessAssetTrustValue({...common, kind: "studio-proposals", items}, input));
});
