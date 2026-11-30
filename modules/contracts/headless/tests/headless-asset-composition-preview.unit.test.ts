import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../headless-protocol";
import {readHeadlessAssetCompositionPreviewRequest, readHeadlessAssetCompositionPreview, type HeadlessAssetCandidate} from "../headless-asset-composition-preview";
const host = "a033e76a-0587-4d66-a333-f2c883c3dd14" as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("preview-workspace");
const ref = {kind: "asset-definition-version" as const, id: "example.source" as never, version: "1.0.0"};
const candidate = (): HeadlessAssetCandidate => ({profile: "workflow", nodes: [{nodeId: "source", definitionRef: {...ref}, configuration: {label: "Example"}}], roots: ["source"], placements: [], bindings: []});
const request = (value = candidate()) => ({version, operation: "assets.preview-composition", input: {hostIncarnationId: host, workspaceId, selection: {kind: "candidate", candidate: value}}});

test("preview contract detaches finite version-pinned candidates without activating a public operation", () => {
  const input = candidate(), parsed = readHeadlessAssetCompositionPreviewRequest(request(input), host);
  assert.ok(parsed.ok && parsed.request.input.selection.kind === "candidate");
  (input.nodes[0]!.configuration as Record<string, unknown>).label = "Changed";
  assert.equal(parsed.request.input.selection.candidate.nodes[0]!.configuration?.label, "Example");
  assert.deepEqual(readHeadlessAssetCompositionPreviewRequest({...request(), operation: "assets.save-plan"}, host), {ok: false, code: "headless.invalid-request"});
  assert.deepEqual(readHeadlessAssetCompositionPreviewRequest({...request(), input: {...request().input, hostIncarnationId: "149b41ea-1ef0-452f-9fd0-b550942b53e9"}}, host), {ok: false, code: "headless.host-changed"});
});

test("preview rejects unknown/private fields, unsafe configuration, mixed versions, bounds and active data", () => {
  for (const value of [
    {...candidate(), nodes: [...candidate().nodes, {...candidate().nodes[0], nodeId: "other", definitionRef: {...ref, version: "2.0.0"}}]},
    {...candidate(), nodes: Array.from({length: 65}, (_, index) => ({...candidate().nodes[0], nodeId: "node" + index}))},
    {...candidate(), roots: ["../private"]}, {...candidate(), runtimeReadiness: "ready"},
    ...[{apiKey: "synthetic"}, {label: "https://private.example"}, {label: "hf_" + "a".repeat(32)}, {token: "synthetic"}].map(configuration => ({...candidate(), nodes: [{...candidate().nodes[0], configuration}]})),
    {...candidate(), substitutions: [{nodeId: "unknown", definitionRef: ref}]},
  ]) assert.equal(readHeadlessAssetCompositionPreviewRequest(request(value as HeadlessAssetCandidate), host).ok, false);
  let getters = 0;
  const active = Object.defineProperty({}, "profile", {enumerable: true, get() {getters++; return "workflow";}});
  assert.equal(readHeadlessAssetCompositionPreviewRequest(request(active as HeadlessAssetCandidate), host).ok, false); assert.equal(getters, 0);
  assert.equal(readHeadlessAssetCompositionPreviewRequest(request({...candidate(), nodes: [{...candidate().nodes[0]!, configuration: {maxTokens: 64}}]}), host).ok, true);
});

test("preview results correlate exact candidate references and reject private output or false execution claims", () => {
  const parsed = readHeadlessAssetCompositionPreviewRequest(request(), host); assert.ok(parsed.ok);
  const value = {workspaceId, kind: "candidate", planningStatus: "valid", planningReadiness: "planning-valid",
    nodes: [{nodeId: "source", assetRef: ref, status: "selected"}], issues: [], substitutions: [], executionReadiness: "not-checked", effects: "none"};
  assert.deepEqual(readHeadlessAssetCompositionPreview(value, parsed.request), value);
  assert.deepEqual(readHeadlessAssetCompositionPreview({...value, nodes: [{...value.nodes[0], assetRef: {version: ref.version, id: ref.id, kind: ref.kind}}]}, parsed.request), value);
  for (const other of [{...value, executionReadiness: "ready"}, {...value, effects: "saved"}, {...value, privateConfiguration: {label: "private"}},
    {...value, workspaceId: "foreign"}, {...value, nodes: [{...value.nodes[0], assetRef: {...ref, version: "2.0.0"}}]},
    {...value, issues: [{severity: "error", category: "configuration", code: "private-arbitrary-message"}]},
    {...value, issues: [{severity: "error", category: "configuration", code: "asset-preview-configuration"}]},
    {...value, planningReadiness: "planning-blocked"},
    {...value, nodes: [{...value.nodes[0], status: "runtime-ready"}]}]) assert.equal(readHeadlessAssetCompositionPreview(other, parsed.request), undefined);
});

test("saved-plan results require the exact original plan identity and keep its saved status separate", () => {
  const parsed = readHeadlessAssetCompositionPreviewRequest({version, operation: "assets.preview-composition",
    input: {hostIncarnationId: host, workspaceId, selection: {kind: "saved-plan", planId: "plan.example"}}}, host); assert.ok(parsed.ok);
  const value = {workspaceId, kind: "saved-plan", planningStatus: "valid", planningReadiness: "planning-valid",
    nodes: [{nodeId: "source", assetRef: ref, status: "ready-for-planning"}], issues: [], substitutions: [],
    sourcePlan: {planId: "plan.example", updatedAt: "2026-11-30T00:00:00.000Z", status: "draft"}, executionReadiness: "not-checked", effects: "none"};
  assert.deepEqual(readHeadlessAssetCompositionPreview(value, parsed.request), value);
  assert.equal(readHeadlessAssetCompositionPreview({...value, sourcePlan: {...value.sourcePlan, planId: "plan.foreign"}}, parsed.request), undefined);
  assert.equal(readHeadlessAssetCompositionPreview({...value, sourcePlan: undefined}, parsed.request), undefined);
});

test("substitution reasons stay finite, unique, exact and free of messages or values", () => {
  const other = {...ref, id: "example.other" as never};
  const parsed = readHeadlessAssetCompositionPreviewRequest(request({...candidate(), substitutions: [{nodeId: "source", definitionRef: other}]}), host); assert.ok(parsed.ok);
  const substitution = {nodeId: "source", definitionRef: other, planningStatus: "invalid", issueCodes: ["asset-preview-binding"]};
  const value = {workspaceId, kind: "candidate", planningStatus: "valid", planningReadiness: "planning-valid", nodes: [{nodeId: "source", assetRef: ref, status: "selected"}],
    issues: [], substitutions: [substitution], executionReadiness: "not-checked", effects: "none"};
  assert.deepEqual(readHeadlessAssetCompositionPreview(value, parsed.request), value);
  for (const alternative of [{...substitution, issueCodes: []}, {...substitution, issueCodes: ["asset-preview-binding", "asset-preview-binding"]},
    {...substitution, issueCodes: Array(17).fill("asset-preview-binding")}, {...substitution, issueCodes: ["C:/private"]},
    {...substitution, nodeId: "another"}, {...substitution, definitionRef: ref}, {...substitution, message: "Private configuration"}])
    assert.equal(readHeadlessAssetCompositionPreview({...value, substitutions: [alternative]}, parsed.request), undefined);
});
