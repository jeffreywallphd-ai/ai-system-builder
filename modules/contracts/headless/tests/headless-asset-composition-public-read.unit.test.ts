import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, parseHeadlessReadRequest,
  headlessAssetPreviewNeedsModelRead, type HeadlessAssetPreviewSelection, type HeadlessHostIncarnationId} from "..";

const host = "77f23dce-c69d-40d4-80cc-6496ac6c0428" as HeadlessHostIncarnationId;
const selection: HeadlessAssetPreviewSelection = {kind: "candidate", candidate: {profile: "workflow", nodes: [], roots: [], placements: [], bindings: []}};
test("the shared read protocol admits only an exact bounded correlated composition preview", () => {
  assert.ok(HEADLESS_READ_OPERATIONS.includes("assets.preview-composition"));
  const input = {hostIncarnationId: host, workspaceId: "workspace.preview", selection};
  const request = {version, operation: "assets.preview-composition", input};
  const valid = parseHeadlessReadRequest(request, host); assert.ok(valid.ok); assert.deepEqual(valid.request, request); assert.notEqual(valid.request, request);
  for (const value of [{...request, version: "future"}, {...request, input: {...input, extra: "private"}},
    {...request, input: {...input, hostIncarnationId: "77f23dce-c69d-40d4-80cc-6496ac6c0429"}},
    {...request, input: {...input, selection: {...selection, candidate: {...selection.candidate, nodes: [{nodeId: "a", definitionRef: {kind: "asset-definition", id: "a"}}]}}}}])
    assert.equal(parseHeadlessReadRequest(value, host).ok, false);
});
test("Model scope addition covers composer defaults and any explicit binding without burdening pure saved plans", () => {
  assert.equal(headlessAssetPreviewNeedsModelRead(selection), false);
  assert.equal(headlessAssetPreviewNeedsModelRead({...selection, candidate: {...selection.candidate,
    nodes: [{nodeId: "a", definitionRef: {kind: "asset-definition-version", id: "custom.asset" as never, version: "1.0.0"}}],
    substitutions: [{nodeId: "a", definitionRef: {kind: "asset-definition-version", id: "conversation.message-composer" as never, version: "1.0.0"}}]}}), true);
  assert.equal(headlessAssetPreviewNeedsModelRead({kind: "saved-plan", planId: "plan.preview" as never}), false);
  for (const node of [{nodeId: "a", definitionRef: {kind: "asset-definition-version" as const, id: "conversation.message-composer" as never, version: "1.0.0"}},
    {nodeId: "a", definitionRef: {kind: "asset-definition-version" as const, id: "custom.asset" as never, version: "1.0.0"}, configuration: {modelBinding: {modelRecordId: "synthetic"}}}])
    assert.equal(headlessAssetPreviewNeedsModelRead({...selection, candidate: {...selection.candidate, nodes: [node]}}), true);
});
