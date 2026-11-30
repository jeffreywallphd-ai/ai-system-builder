import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../headless-protocol";
import {headlessAssetDraftChangeTarget, readHeadlessAssetDraftChangeRequest} from "../headless-asset-draft-change";

const host = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId;
const input = {hostIncarnationId: host, workspaceId: "workspace.drafts", idempotencyKey: "2bf65111-160a-4ab6-93f2-d7f4c8c83277"};
const ref = (id = "asset.summary") => ({kind: "asset-definition-version", id, version: "1.0.0"});
const semantic = {assetType: "tool", assetFamily: "behavioral", displayName: "Summary tool", description: "Produce a bounded report.",
  configurationSchema: {fields: [{fieldId: "maximum", valueKind: "number", label: "Maximum rows"}], strict: true},
  defaultConfiguration: {maximum: 20}, ports: [{portId: "rows", direction: "input"}, {portId: "report", direction: "output"}],
  dependencies: [{dependencyId: "data", dependencyKind: "asset", ref: ref("asset.source"), required: true}]};
const patch = {"display-name": "Team summary", "configuration-schema": semantic.configurationSchema, "default-configuration": {maximum: 10}, ports: semantic.ports};
const changes = [
  {kind: "create-studio", definitionRef: ref(), semanticDefinition: semantic},
  {kind: "edit-studio", draftId: "studio.existing", expectedRevision: 2, semanticDefinition: semantic},
  {kind: "create-derived", baseDefinitionRef: ref("asset.base"), baseImplementationReleaseId: "implementation-release.base.1", derivedDefinitionRef: ref(), semanticPatch: patch},
  {kind: "edit-derived", customizationId: "customization.existing", expectedRevision: 3, semanticPatch: patch},
];
const request = (change: unknown) => ({version, operation: "assets.change-draft", input: {...input, change}});

test("four original declarative intents preserve schemas, defaults, ports, dependencies and exact identities", () => {
  for (const change of changes) {
    const raw = request(change), result = readHeadlessAssetDraftChangeRequest(raw, host);
    assert.ok(result.ok, JSON.stringify(change)); assert.deepEqual(result.request, raw); assert.notEqual(result.request.input.change, change);
    const target = headlessAssetDraftChangeTarget(result.request);
    assert.deepEqual(target, change.kind === "create-studio" ? {kind: "studio", draftId: `studio.headless-${input.idempotencyKey}`}
      : change.kind === "create-derived" ? {kind: "derived", customizationId: `customization.headless-${input.idempotencyKey}`}
      : change.kind === "edit-studio" ? {kind: "studio", draftId: change.draftId} : {kind: "derived", customizationId: change.customizationId});
  }
});
test("raw source, actor, protected provenance, lifecycle and cross-intent fields cannot become draft inputs", () => {
  for (const change of changes) for (const key of ["resources", "sourceChanges", "sourceOverlay", "clearSourceOverlay", "actorId", "authoringOrigin", "provenance", "status", "review", "trust", "approval", "base", "record"])
    assert.equal(readHeadlessAssetDraftChangeRequest(request({...change, [key]: "forged"}), host).ok, false, key);
  for (const key of ["definitionId", "version", "ownership", "provenance", "lifecycleStatus", "reviewStatus", "implementation", "sourceChanges"])
    assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[0], semanticDefinition: {...semantic, [key]: "forged"}}), host).ok, false, key);
  for (const key of ["identity", "provenance", "package", "trust", "implementation-release", "source-snapshot"])
    assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[2], semanticPatch: {...patch, [key]: "forged"}}), host).ok, false, key);
  assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[0], expectedRevision: 1}), host).ok, false);
  assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[2], semanticPatch: {}}), host).ok, false);
});
test("original exact references and optimistic revisions remain mandatory", () => {
  for (const bad of [ref("../asset"), {...ref(), kind: "asset-definition"}, {...ref(), version: undefined}, {...ref(), version: " "}, {...ref(), owner: "forged"}])
    assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[0], definitionRef: bad}), host).ok, false);
  for (const expectedRevision of [0, -1, 1.5, "2", Number.MAX_SAFE_INTEGER + 1])
    assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[1], expectedRevision}), host).ok, false);
  assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[2], baseDefinitionRef: ref()}), host).ok, false);
  assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[1], draftId: "../outside"}), host).ok, false);
});
test("passive bounded data rejects accessors, inheritance, cycles, sparse arrays and known credential material without evaluation", () => {
  let reads = 0; const active = {...semantic}; Object.defineProperty(active, "description", {enumerable: true, get() {reads++; return "Never";}});
  const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic;
  const sparse = new Array(2);
  for (const bad of [active, Object.assign(Object.create({inherited: true}), semantic), {...semantic, metadata: cyclic},
    {...semantic, ports: sparse}, {...semantic, description: "x".repeat(2049)}, {...semantic, metadata: {authorization: "hf_" + "a".repeat(40)}}])
    assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[0], semanticDefinition: bad}), host).ok, false);
  assert.equal(reads, 0);
});
test("version, host, workspace, nonce and source tag are data constraints rather than permission", () => {
  const raw = request(changes[0]);
  assert.deepEqual(readHeadlessAssetDraftChangeRequest({...raw, version: "future"}, host), {ok: false, code: "headless.unsupported-version"});
  assert.deepEqual(readHeadlessAssetDraftChangeRequest({...raw, input: {...raw.input, hostIncarnationId: "2bf65111-160a-4ab6-93f2-d7f4c8c83277"}}, host), {ok: false, code: "headless.host-changed"});
  for (const bad of [{workspaceId: "../outside"}, {idempotencyKey: "not-a-key"}, {sourceFingerprint: "not-a-source-tag"}, {approved: true}])
    assert.equal(readHeadlessAssetDraftChangeRequest({...raw, input: {...raw.input, ...bad}}, host).ok, false);
  const result = readHeadlessAssetDraftChangeRequest({...raw, input: {...raw.input, sourceFingerprint: "sha256:" + "a".repeat(64)}}, host);
  assert.ok(result.ok); assert.equal("approval" in result.request.input, false);
});
test("existing family identities and Headless version safety bounds remain compatible", () => {
  for (const version of ["draft-2026", "latest"]) {
    const definitionRef = {...ref("asset:summary"), version};
    const result = readHeadlessAssetDraftChangeRequest(request({...changes[0], definitionRef}), host);
    assert.ok(result.ok); if (result.request.input.change.kind === "create-studio") assert.deepEqual(result.request.input.change.definitionRef, definitionRef);
  }
  const derived = readHeadlessAssetDraftChangeRequest(request({...changes[2], baseImplementationReleaseId: "implementation-release:base:1"}), host);
  assert.ok(derived.ok);
  for (const version of ["x".repeat(129), "https://provider.example/private", "private\nversion", "hf_" + "a".repeat(40)])
    assert.equal(readHeadlessAssetDraftChangeRequest(request({...changes[0], definitionRef: {...ref(), version}}), host).ok, false);
});
