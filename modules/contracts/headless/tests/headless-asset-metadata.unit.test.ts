import assert from "node:assert/strict";
import test from "node:test";
import {normalizeAssetId} from "../../asset";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../headless-protocol";
import {readHeadlessAssetMetadataRequest, readHeadlessAssetInventory, readHeadlessAssetRecord,
  type HeadlessAssetDefinitionReference} from "../headless-asset-metadata";

const hostIncarnationId = "06f5a599-0c24-4444-926a-fc2c5da9f062" as HeadlessHostIncarnationId;
const workspaceId = createWorkspaceId("workspace.asset-test");
const ref: HeadlessAssetDefinitionReference = {kind: "asset-definition", id: normalizeAssetId("custom.asset-test"), version: "1.0.0"};
const list = () => ({version, operation: "assets.list", input: {hostIncarnationId, workspaceId, limit: 1}});
const point = () => ({version, operation: "assets.read", input: {hostIncarnationId, workspaceId, definitionRef: {...ref}}});
const card = () => ({definitionRef: {...ref}, assetType: "ui-component", assetFamily: "structural", displayName: "Test field", lifecycleStatus: "published", source: {effectiveSourceKind: "workspace-local"}});
const inventory = () => ({workspaceId, assets: [card()], availability: "workspace-effective", executionReadiness: "not-checked"});
const detail = () => ({workspaceId, asset: {...card(), ports: [], requirements: [], dependencies: [], slots: [],
  configurationSchema: {fields: [{fieldId: "label", valueKind: "string", required: true}], requiredFieldIds: ["label"]}},
  availability: "workspace-effective", executionReadiness: "not-checked", detailScope: "planning-summary", configurationValues: "not-included"});

test("asset requests preserve exact versioned targets and detach their reference", () => {
  const request = point(); const parsed = readHeadlessAssetMetadataRequest(request, hostIncarnationId);
  assert.equal(parsed.ok, true);
  request.input.definitionRef.version = "2.0.0";
  if (!parsed.ok || parsed.request.operation !== "assets.read") throw new Error("Missing exact read.");
  assert.equal(parsed.request.input.definitionRef.version, "1.0.0");
  assert.equal(readHeadlessAssetMetadataRequest(list(), hostIncarnationId).ok, true);
});

test("unknown fields, missing versions, unsafe locators and malformed limits deny", () => {
  for (const request of [
    {...point(), actorId: "principal.override"},
    {...point(), input: {...point().input, definitionRef: {kind: "asset-definition", id: ref.id}}},
    {...point(), input: {...point().input, definitionRef: {...ref, metadata: {untrusted: true}}}},
    {...point(), input: {...point().input, definitionRef: {...ref, id: "../private"}}},
    {...point(), input: {...point().input, definitionRef: {...ref, version: "../private"}}},
    ...[0, 33, 1.5, NaN, "1"].map(limit => ({...list(), input: {...list().input, limit}})),
    {...list(), input: {...list().input, searchText: "https://private.invalid"}},
    {...list(), input: {...list().input, cursor: "x".repeat(8193)}},
  ]) assert.deepEqual(readHeadlessAssetMetadataRequest(request, hostIncarnationId), {ok: false, code: "headless.invalid-request"});
});

test("foreign host is distinct from invalid input; accessors never execute", () => {
  assert.deepEqual(readHeadlessAssetMetadataRequest({...point(), input: {...point().input, hostIncarnationId: "c619253c-f6ed-4609-aa4e-7f95a7aa5f80"}}, hostIncarnationId), {ok: false, code: "headless.host-changed"});
  let reads = 0;
  const request = Object.defineProperty({}, "version", {enumerable: true, get() {reads++; return version;}});
  assert.deepEqual(readHeadlessAssetMetadataRequest(request, hostIncarnationId), {ok: false, code: "headless.invalid-request"});
  assert.equal(reads, 0);
});

test("workspace-effective inventory is bounded, detached and never an execution qualification", () => {
  const input = list().input; const original = inventory();
  const result = readHeadlessAssetInventory(original, input);
  assert.ok(result); assert.equal(result.executionReadiness, "not-checked");
  original.assets[0].displayName = "Changed";
  assert.equal(result.assets[0].displayName, "Test field");
  assert.equal(readHeadlessAssetInventory({...inventory(), executionReadiness: "ready"}, input), undefined);
  assert.equal(readHeadlessAssetInventory({...inventory(), workspaceId: "workspace.foreign"}, input), undefined);
  assert.equal(readHeadlessAssetInventory({...inventory(), assets: [card(), card()]}, {...input, limit: 2}), undefined);
  assert.equal(readHeadlessAssetInventory({...inventory(), assets: [{...card(), source: {localPath: "private"}}]}, input), undefined);
});

test("original opaque pagination survives the generic text limit but stays bounded and advancing", () => {
  const cursor = "q".repeat(4096);
  assert.equal(readHeadlessAssetMetadataRequest({...list(), input: {...list().input, cursor}}, hostIncarnationId).ok, true);
  assert.equal(readHeadlessAssetInventory({...inventory(), nextCursor: cursor}, list().input)?.nextCursor, cursor);
  assert.equal(readHeadlessAssetInventory({...inventory(), nextCursor: cursor}, {...list().input, cursor}), undefined);
  assert.equal(readHeadlessAssetInventory({...inventory(), assets: [], nextCursor: cursor}, list().input), undefined);
  assert.equal(readHeadlessAssetInventory({...inventory(), nextCursor: "q".repeat(8193)}, list().input), undefined);
});

test("detail returns schema shape but rejects values, implementation source and readiness claims", () => {
  assert.ok(readHeadlessAssetRecord(detail(), point().input));
  for (const asset of [
    {...detail().asset, defaultConfiguration: {label: "private"}},
    {...detail().asset, sourceCode: "private"},
    {...detail().asset, configurationSchema: {fields: [{fieldId: "label", valueKind: "string", defaultValue: "private"}]}},
    {...detail().asset, definitionRef: {...ref, version: "9.0.0"}},
    {...detail().asset, source: {baseDefinitionRef: {kind: "asset-definition", id: ref.id}}},
  ]) assert.equal(readHeadlessAssetRecord({...detail(), asset}, point().input), undefined);
  assert.equal(readHeadlessAssetRecord({...detail(), configurationValues: "included"}, point().input), undefined);
});

test("detail validates real port, requirement, dependency and slot shapes", () => {
  const asset = {...detail().asset,
    ports: [{portId: "input", direction: "input", contract: {contractKind: "text"}, cardinality: {minConnections: 0, maxConnections: 1}}],
    requirements: [{requirementKind: "permission", required: true, permissionKind: "network"}],
    dependencies: [{dependencyKind: "asset", required: true, ref}],
    slots: [{slotId: "contents", displayName: "Contents", cardinality: {minItems: 0, maxItems: 10}, acceptedDefinitionRefs: [ref, {...ref, id: normalizeAssetId("custom.second")}]}],
  };
  assert.ok(readHeadlessAssetRecord({...detail(), asset}, point().input));
  for (const change of [
    {ports: [{portId: "input", direction: "sideways"}]},
    {requirements: [{requirementKind: "permission", required: "yes"}]},
    {dependencies: [{dependencyKind: "unknown", required: true}]},
    {slots: [{...asset.slots[0], cardinality: {minItems: 5, maxItems: 1}}]},
    {ports: [{...asset.ports[0], cardinality: {minConnections: 3, maxConnections: 1}}]},
    {configurationSchema: {fields: [], requiredFieldIds: ["missing"]}},
  ]) assert.equal(readHeadlessAssetRecord({...detail(), asset: {...asset, ...change}}, point().input), undefined);
});

test("private-looking text, sparse arrays, cyclic data and extra fields fail without partial output", () => {
  const sparse = new Array(1);
  const cyclic: Record<string, unknown> = {}; cyclic.source = cyclic;
  for (const assets of [sparse, [{...card(), displayName: "hf_abcdefghijklmnopqrstuv"}], [{...card(), source: cyclic}], [{...card(), displayName: "C:/private/value"}]])
    assert.equal(readHeadlessAssetInventory({...inventory(), assets}, list().input), undefined);
  assert.equal(readHeadlessAssetInventory({...inventory(), artifactBytes: "private"}, list().input), undefined);
});
