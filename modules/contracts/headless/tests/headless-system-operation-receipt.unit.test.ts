import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildDigest} from "../../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../system-builder";
import {HEADLESS_CONTRACT_VERSION, readHeadlessSystemOperationReference, readHeadlessSystemOperationReferenceProjection, type HeadlessSystemOperationDraft} from "..";
const host = "14ac2fc6-adf1-4479-b2f1-e220f76455c1" as HeadlessSystemOperationDraft["input"]["hostIncarnationId"],
  workspaceId = createWorkspaceId("workspace.operation-plan"), releaseId = normalizeSystemReleaseId("release.operation-plan"),
  hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
function request(): HeadlessSystemOperationDraft {
  return {version: HEADLESS_CONTRACT_VERSION, operation: "systems.invoke-lifecycle", input: {hostIncarnationId: host, workspaceId, releaseId,
    action: "install", expectedRevision: "not-installed", idempotencyKey: "d2e1d7ee-11be-4744-9bed-b31cc020cab0",
    lifecycle: {workspaceId, releaseId, systemId: normalizeSystemBuilderSystemId("system.operation-plan"), revisionId: normalizeSystemBuilderRevisionId("revision.1"),
      effects: "none", executionReadiness: "not-checked", operationalAuthority: "not-granted", state: "not-installed", revision: "not-installed", eligibleActions: ["install"], health: "stopped"},
    lockDigest: hash, releaseDigest: hash, hostPolicyDigest: "b".repeat(64), operationPolicyDigest: "c".repeat(64),
    preparationDigest: "d".repeat(64), operationContextDigest: "e".repeat(64), selectedRunDigest: null, relatedRelease: null, resources: [],
    limits: {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024, maximumConcurrentRuns: 1}}};
}function result(original = request()) {
  const t = original.input;
  return {workspaceId: t.workspaceId, releaseId: t.releaseId, action: t.action, operationContextDigest: t.operationContextDigest,
    observation: "at-operation-completion" as const, lifecycle: {...t.lifecycle, state: "active-stopped" as const,
      revision: "deployment:0:session:none", eligibleActions: ["start", "deactivate", "uninstall"] as const, health: "ready" as const}, windowAuthority: "not-granted" as const};
}

test("an operation reference is exact historical metadata and grants no new authority", () => {
  const original = request(), raw = result(); const decoded = readHeadlessSystemOperationReference(raw, original);
  assert.deepEqual(decoded, raw); assert.notEqual(decoded.lifecycle, raw.lifecycle);
  assert.equal(decoded.observation, "at-operation-completion"); assert.equal(decoded.lifecycle.operationalAuthority, "not-granted");
  assert.equal(decoded.lifecycle.executionReadiness, "not-checked"); assert.equal(decoded.windowAuthority, "not-granted");
});
test("foreign targets, current-state claims and active/private result payloads deny", () => {
  const original = request(), raw = result();
  for (const patch of [{workspaceId: createWorkspaceId("foreign")}, {releaseId: "release.foreign"}, {action: "start"},
    {operationContextDigest: "f".repeat(64)}, {observation: "live-current-state"}, {windowAuthority: "granted"},
    {lifecycle: {...raw.lifecycle, revisionId: "revision.foreign"}}, {lifecycle: {...raw.lifecycle, systemId: "system.foreign"}},
    {lifecycle: {...raw.lifecycle, operationalAuthority: "granted"}}, {lifecycle: {...raw.lifecycle, launchDescriptor: {private: "hidden"}}},
    {runId: "private.run"}, {recordDigest: "a".repeat(64)}]) assert.throws(() => readHeadlessSystemOperationReference({...raw, ...patch}, original));
  let traps = 0; const active = Object.defineProperty({...raw}, "lifecycle", {enumerable: true, get() {traps++; throw Error("PRIVATE");}});
  assert.throws(() => readHeadlessSystemOperationReference(active, original)); assert.equal(traps, 0);
  // Portable contracts cannot identify a JavaScript Proxy without reflection.
  // The Node-owned journal rejects proxies before it calls this wire codec.
  assert.throws(() => readHeadlessSystemOperationReference(new Proxy(raw, {ownKeys() {throw Error("PRIVATE");}}), original));
});

test("a finite public projection cannot replace original request-bound result evidence", () => {
  const original = request(), raw = result(), scope = {hostIncarnationId: host, workspaceId}, otherRelease = normalizeSystemReleaseId("release.other");
  assert.deepEqual(readHeadlessSystemOperationReferenceProjection(raw, scope), raw);
  // A bounded self-consistent historical shape proves no original source or
  // approval. The private decoder must still reject a different approved intent.
  for (const patch of [{action: "activate"}, {operationContextDigest: "f".repeat(64)},
    {releaseId: otherRelease, lifecycle: {...raw.lifecycle, releaseId: otherRelease}},
    {lifecycle: {...raw.lifecycle, systemId: normalizeSystemBuilderSystemId("system.other")}},
    {lifecycle: {...raw.lifecycle, revisionId: normalizeSystemBuilderRevisionId("revision.other")}}]) {
    const candidate = {...raw, ...patch};
    assert.doesNotThrow(() => readHeadlessSystemOperationReferenceProjection(candidate, scope));
    assert.throws(() => readHeadlessSystemOperationReference(candidate, original));
  }
});
