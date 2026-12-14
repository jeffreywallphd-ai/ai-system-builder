import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createInMemoryStructuredDocumentStore} from "../../shared";
import {captureHeadlessImageTaskEffect} from "../createStructuredHeadlessImageTaskStore";
import {hasStructuredHeadlessPriorStepReceipts} from "../createStructuredHeadlessPlanStepOperationStore";

function effect() {
  const workspaceId = createWorkspaceId("workspace.image-store"), hostIncarnationId = randomUUID();
  return captureHeadlessImageTaskEffect({target: {hostIncarnationId, fingerprint: "a".repeat(64), scope: {
    organizationId: createOrganizationId("organization.image-store"), workspaceId, principalId: "principal.image-store", registeredClientId: randomUUID()}},
    approvalRevision: 1, step: 1, request: {version: "aisb-headless-v1", operation: "models.generate-image", input: {
      hostIncarnationId, workspaceId, idempotencyKey: randomUUID(), name: "Synthetic image", model: {modelRecordId: "model.image-store", updatedAt: "2026-12-14T00:00:00.000Z"},
      promptDigest: "sha256:" + "b".repeat(64), settings: {width: 64, height: 64, steps: 1, cfg: 1, seed: 0, numImages: 1},
      checkpointReference: {workspaceId, modelRecordId: "model.image-store", updatedAt: "2026-12-14T00:00:00.000Z", fileName: "synthetic.safetensors", byteLength: 1000, sha256: "c".repeat(64)}}}});
}

test("image effect capture detaches and freezes the complete exact request without private text or effect ports", () => {
  const f = effect(), raw = structuredClone(f), captured = captureHeadlessImageTaskEffect(raw);
  (raw.request.input.settings as {seed: number}).seed = 3;
  assert.equal(captured.request.input.settings.seed, 0); assert.ok(Object.isFrozen(captured.request.input.settings));
  assert.equal("prompt" in captured.request.input, false); assert.equal("invoke" in captured, false);
  assert.deepEqual(captureHeadlessImageTaskEffect(JSON.parse(JSON.stringify(captured))), captured);
});

test("foreign scope, unsupported fields, active metadata and malformed image identities refuse without hooks", () => {
  const f = effect(); let hooks = 0;
  const cases: unknown[] = [{...f, step: 0}, {...f, approvalRevision: 0}, {...f, request: {...f.request, input: {...f.request.input, workspaceId: "workspace.foreign"}}},
    {...f, request: {...f.request, input: {...f.request.input, prompt: "private text"}}}, new Proxy(f, {get() {hooks++; return undefined;}})];
  const active = {...f}; Object.defineProperty(active, "target", {enumerable: true, get() {hooks++; return f.target;}}); cases.push(active);
  for (const value of cases) assert.throws(() => captureHeadlessImageTaskEffect(value));
  assert.equal(hooks, 0);
});

test("generic predecessor checks stay closed for image plans without the separate original receipt reader", async () => {
  const f = effect(), documents = createInMemoryStructuredDocumentStore();
  const approved = {expiresAt: 2000, requests: [f.request, f.request], contextModels: [], modelDownloads: []};
  await documents.runInOwnedTransaction!(async owner => {
    const partition = owner.forOrganization(f.target.scope.organizationId);
    assert.equal(await hasStructuredHeadlessPriorStepReceipts(partition, f.target, approved, 1, 1, () => 1000, () => true), false);
    assert.equal(await hasStructuredHeadlessPriorStepReceipts(partition, f.target, approved, 2, 1, () => 1000, () => true), false);
    let reads = 0;
    assert.equal(await hasStructuredHeadlessPriorStepReceipts(partition, f.target, approved, 2, 1, () => 1000, () => true,
      undefined, undefined, async (request, step) => {reads++; assert.equal(request, f.request); assert.equal(step, 1); return true;}), true);
    assert.equal(reads, 1);
    assert.equal(await hasStructuredHeadlessPriorStepReceipts(partition, f.target, approved, 2, 1, () => 1000, () => true,
      undefined, undefined, async () => false), false);
  }, () => {});
});

test("image predecessor unknown returns, withdrawal and expiry cannot become receipt proof", async () => {
  const f = effect(), documents = createInMemoryStructuredDocumentStore();
  const approved = {expiresAt: 2000, requests: [f.request, f.request], contextModels: [], modelDownloads: []};
  await documents.runInOwnedTransaction!(async owner => {
    const partition = owner.forOrganization(f.target.scope.organizationId);
    for (const kind of ["thenable", "then", "constructor", "proxy"] as const) {
      let hooks = 0; const promise = Promise.resolve(true); let result: unknown = promise;
      if (kind === "thenable") result = {then() {hooks++;}};
      if (kind === "then" || kind === "constructor") Object.defineProperty(promise, kind, {get() {hooks++; return () => {};}});
      if (kind === "proxy") result = new Proxy(promise, {get() {hooks++; return undefined;}});
      assert.equal(await hasStructuredHeadlessPriorStepReceipts(partition, f.target, approved, 2, 1, () => 1000, () => true,
        undefined, undefined, (() => result) as () => Promise<boolean>), false);
      assert.equal(hooks, 0);
    }
    let current = true;
    assert.equal(await hasStructuredHeadlessPriorStepReceipts(partition, f.target, approved, 2, 1, () => 1000, () => current,
      undefined, undefined, async () => {current = false; return true;}), false);
    assert.equal(await hasStructuredHeadlessPriorStepReceipts(partition, f.target, approved, 2, 1, () => 2000, () => true,
      undefined, undefined, async () => true), false);
  }, () => {});
});
