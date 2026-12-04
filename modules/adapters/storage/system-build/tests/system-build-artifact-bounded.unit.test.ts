import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import type {ArtifactObjectStoragePort} from "../../../../application/ports/storage";
import type {ApplicationRequestContext} from "../../../../application/ports";
import {createRetrieveArtifactSuccessResult, createRetrieveArtifactFailureResult, type RetrieveArtifactRequest} from "../../../../contracts/storage";
import {normalizeSystemBuildArtifactId, normalizeSystemBuildDigest} from "../../../../contracts/system-build";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createSystemBuildArtifactAdapter} from "../createSystemBuildArtifactAdapter";

function fixture() {
  const bytes = new TextEncoder().encode("Synthetic saved report"), hex = createHash("sha256").update(bytes).digest("hex");
  const workspaceId = createWorkspaceId("workspace.report"), requests: RetrieveArtifactRequest[] = [];
  const descriptor = {artifactId: normalizeSystemBuildArtifactId(`system-artifact:evidence:${hex}`), kind: "evidence" as const,
    digest: normalizeSystemBuildDigest(`sha256:${hex}`), mediaType: "application/json", sizeBytes: bytes.byteLength};
  const state = {bytes, denied: false};
  const storage: ArtifactObjectStoragePort = {async storeArtifact() {assert.fail("A read cannot store.");},
    async deleteArtifact() {assert.fail("A read cannot delete.");}, async hasArtifact() {assert.fail("No unbounded metadata fallback.");},
    async retrieveArtifact<T>(request: RetrieveArtifactRequest, context?: ApplicationRequestContext) {
      requests.push(request); assert.equal(context?.workspaceId, workspaceId);
      if (state.denied || request.maximumBytes !== undefined && state.bytes.byteLength > request.maximumBytes)
        return createRetrieveArtifactFailureResult<T>({code: "validation", message: "Synthetic bounded denial"});
      return createRetrieveArtifactSuccessResult({key: request.key, sizeBytes: state.bytes.byteLength, mediaType: descriptor.mediaType}, state.bytes as T);
    }};
  return {bytes, state, workspaceId, requests, descriptor, adapter: createSystemBuildArtifactAdapter(storage)};
}

test("bounded verified reads forward original workspace and byte ceiling while legacy calls keep their request behavior", async () => {
  const f = fixture();
  assert.deepEqual(await f.adapter.readVerified(f.workspaceId, f.descriptor), f.bytes); assert.equal(f.requests[0]!.maximumBytes, undefined);
  assert.deepEqual(await f.adapter.readVerified(f.workspaceId, f.descriptor, {maximumBytes: 65536}), f.bytes);
  assert.equal(f.requests[1]!.maximumBytes, 65536); assert.equal(f.requests[1]!.key, f.requests[0]!.key);
});

test("invalid limits and oversized declared sizes deny before storage; actual storage bounds and checksum remain required", async () => {
  const f = fixture();
  for (const maximumBytes of [0, -1, Number.POSITIVE_INFINITY, 64 * 1024 * 1024 + 1])
    await assert.rejects(f.adapter.readVerified(f.workspaceId, f.descriptor, {maximumBytes}));
  await assert.rejects(f.adapter.readVerified(f.workspaceId, {...f.descriptor, sizeBytes: 65537}, {maximumBytes: 65536}));
  assert.equal(f.requests.length, 0);
  f.state.bytes = new Uint8Array(65537);
  await assert.rejects(f.adapter.readVerified(f.workspaceId, f.descriptor, {maximumBytes: 65536}));
  assert.equal(f.requests.length, 1);
  f.state.bytes = new Uint8Array(f.bytes.length);
  await assert.rejects(f.adapter.readVerified(f.workspaceId, f.descriptor, {maximumBytes: 65536}));
  f.state.bytes = f.bytes; f.state.denied = true;
  await assert.rejects(f.adapter.readVerified(f.workspaceId, f.descriptor, {maximumBytes: 65536}));
});
