import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {normalizeSystemReleaseId} from "../../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../system-builder";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_READ_OPERATIONS, HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_REPLY_BYTES, parseHeadlessReadRequest,
  readHeadlessPublishedSystemLifecycleRequest, readHeadlessPublishedSystemLifecycle,
  readHeadlessPublishedSystemLifecycleReply, type HeadlessPublishedSystemLifecycleReadRequest} from "..";

const host = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessPublishedSystemLifecycleReadRequest["input"]["hostIncarnationId"];
const request: HeadlessPublishedSystemLifecycleReadRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.read-lifecycle",
  input: {hostIncarnationId: host, workspaceId: createWorkspaceId("workspace.lifecycle"), releaseId: normalizeSystemReleaseId("release.lifecycle")}};
const status = () => ({workspaceId: request.input.workspaceId, releaseId: request.input.releaseId,
  systemId: normalizeSystemBuilderSystemId("system.lifecycle"), revisionId: normalizeSystemBuilderRevisionId("revision.1"),
  effects: "none" as const, executionReadiness: "not-checked" as const, operationalAuthority: "not-granted" as const,
  state: "not-installed" as const, revision: "not-installed", eligibleActions: ["install"], health: "stopped" as const});

test("published lifecycle status is an exact private read, without public command registration", () => {
  assert.deepEqual(readHeadlessPublishedSystemLifecycleRequest(request, host), {ok: true, request});
  assert.equal((HEADLESS_READ_OPERATIONS as readonly string[]).includes(request.operation), false);
  assert.deepEqual(parseHeadlessReadRequest(request, host), {ok: false, code: "headless.unsupported-operation"});
  for (const input of [{...request.input, action: "start"}, {...request.input, policy: {}}, {...request.input, actorId: "foreign"},
    {...request.input, workspaceId: "x".repeat(161)}, {...request.input, releaseId: "../private"},
    {...request.input, releaseId: "token_private"}]) {
    assert.equal(readHeadlessPublishedSystemLifecycleRequest({...request, input}, host).ok, false);
  }
  assert.deepEqual(readHeadlessPublishedSystemLifecycleRequest({...request, input: {...request.input,
    hostIncarnationId: "c425ba17-cf4b-4eac-8bb9-294a4d7afc6e"}}, host), {ok: false, code: "headless.host-changed"});
  assert.equal(readHeadlessPublishedSystemLifecycleRequest({...request, version: "unsupported"}, host).ok, false);
  for (const workspaceId of ["workspace/opaque-é", "x".repeat(97), "workspace..invalid"]) {
    assert.equal(readHeadlessPublishedSystemLifecycleRequest({...request, input: {...request.input, workspaceId}}, host).ok, false);
  }
});

test("status preserves all original finite lifecycle states and action names without granting authority", () => {
  for (const [state, eligibleActions] of [["not-installed", ["install"]], ["active-stopped", ["start", "deactivate", "uninstall"]],
    ["inactive-stopped", ["activate", "uninstall"]], ["running", ["stop"]], ["recovering", ["uninstall"]]] as const) {
    const value = {...status(), state, eligibleActions, revision: state === "not-installed" ? "not-installed" : "deployment:2:session:none"};
    assert.deepEqual(readHeadlessPublishedSystemLifecycle(value, request), value);
    assert.ok(new TextEncoder().encode(JSON.stringify(value)).byteLength <= HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_REPLY_BYTES);
  }
  const service = {...status(), runtimeKind: "service", health: "ready"};
  assert.deepEqual(readHeadlessPublishedSystemLifecycleReply({ok: true, operation: request.operation, value: service}, request),
    {ok: true, operation: request.operation, value: service});
});

test("foreign, private, active, oversized and unknown status fields fail closed", () => {
  for (const patch of [{workspaceId: "workspace.foreign"}, {releaseId: "release.foreign"}, {systemId: "../private"},
    {revisionId: "token_private"}, {effects: "started"}, {executionReadiness: "ready"}, {operationalAuthority: "granted"},
    {state: "unknown"}, {health: "unknown-private"}, {runtimeKind: "executable"}, {eligibleActions: ["rollback"]},
    {eligibleActions: ["start", "start"]}, {revision: "x".repeat(161)}, {launchDescriptor: {url: "https://invalid.example/private"}},
    {diagnostics: ["private runtime detail"]}, {eligibleActions: Array(7).fill("install")}]) {
    assert.throws(() => readHeadlessPublishedSystemLifecycle({...status(), ...patch}, request));
  }
  let reads = 0;
  const active = {...status()}; Object.defineProperty(active, "health", {enumerable: true, get() {reads++; return "ready";}});
  assert.throws(() => readHeadlessPublishedSystemLifecycle(active, request)); assert.equal(reads, 0);
  assert.throws(() => readHeadlessPublishedSystemLifecycle({...status(), diagnostics: "x".repeat(100_000)}, request));
});

test("reply correlation and failure envelopes cannot carry private diagnostics or extra authority", () => {
  for (const raw of [{ok: true, operation: "systems.invoke-lifecycle", value: status()},
    {ok: true, operation: request.operation, value: status(), approval: "granted"},
    {ok: false, code: "private.error"}, {ok: false, code: "headless.forbidden", message: "private detail"}]) {
    assert.deepEqual(readHeadlessPublishedSystemLifecycleReply(raw, request), {ok: false, code: "headless.unavailable"});
  }
  assert.deepEqual(readHeadlessPublishedSystemLifecycleReply({ok: false, code: "headless.forbidden"}, request),
    {ok: false, code: "headless.forbidden"});
});
