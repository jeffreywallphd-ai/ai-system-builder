import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {parseManagedBrowserPresentation, MANAGED_BROWSER_ASSET_CONTENTS_MAX_RESULT_BYTES, MANAGED_BROWSER_SYSTEM_CONTENTS_MAX_RESULT_BYTES} from "..";

test("private browser Asset request binds one document and delivered command without caller-selected contents", () => {
  const document = {hostIncarnationId: randomUUID(), windowId: randomUUID(), uiIncarnationId: randomUUID(), workspaceId: "workspace.saved"};
  const target = {...document, requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1};
  const input = {target, sequence: 1, commandId: randomUUID()};
  const request = {operation: "asset-contents", document, input};
  assert.deepEqual(parseManagedBrowserPresentation(request, "asset-contents"), {operation: "asset-contents", document, payload: input});
  for (const invalid of [{...request, input: {...input, assetTarget: {kind: "catalog"}}},
    {...request, input: {...input, sequence: 0}}, {...request, input: {...input, commandId: "bad"}},
    ...["workspaceId", "windowId", "uiIncarnationId", "hostIncarnationId"].map(key => ({...request,
      document: {...document, [key]: key === "workspaceId" ? "workspace.other" : randomUUID()}}))]) {
    assert.equal(parseManagedBrowserPresentation(invalid, "asset-contents"), undefined);
  }
  assert.equal(parseManagedBrowserPresentation(request, "pull"), undefined);
  assert.equal(MANAGED_BROWSER_ASSET_CONTENTS_MAX_RESULT_BYTES, 8 * 1024 * 1024);
});

test("private browser System request reuses the exact delivered position and document contract", () => {
  const document = {hostIncarnationId: randomUUID(), windowId: randomUUID(), uiIncarnationId: randomUUID(), workspaceId: "workspace.saved"};
  const target = {...document, requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1};
  const input = {target, sequence: 1, commandId: randomUUID()}, request = {operation: "system-contents", document, input};
  assert.deepEqual(parseManagedBrowserPresentation(request, "system-contents"), {operation: "system-contents", document, payload: input});
  for (const value of [{...request, input: {...input, systemId: "system.caller"}}, {...request, input: {...input, revisionId: "revision.caller"}},
    {...request, input: {...input, sequence: 0}}, {...request, input: {...input, commandId: "bad"}},
    ...["workspaceId", "windowId", "uiIncarnationId", "hostIncarnationId"].map(key => ({...request,
      document: {...document, [key]: key === "workspaceId" ? "workspace.other" : randomUUID()}}))]) {
    assert.equal(parseManagedBrowserPresentation(value, "system-contents"), undefined);
  }
  assert.equal(parseManagedBrowserPresentation(request, "asset-contents"), undefined);
  assert.equal(MANAGED_BROWSER_SYSTEM_CONTENTS_MAX_RESULT_BYTES, MANAGED_BROWSER_ASSET_CONTENTS_MAX_RESULT_BYTES);
});
