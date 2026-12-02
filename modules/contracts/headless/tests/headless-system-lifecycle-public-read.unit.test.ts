import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, parseHeadlessReadRequest,
  readHeadlessSystemLifecycleInputsReply, type HeadlessSystemLifecycleInputsRequest} from "../index";

const hostIncarnationId = "c425ba17-cf4b-4eac-8bb9-294a4d7afc6e" as HeadlessSystemLifecycleInputsRequest["input"]["hostIncarnationId"];
const target = {hostIncarnationId, workspaceId: "workspace.lifecycle"};
const selection = {kind: "system", systemId: "system.example", revisionId: "revision.1"} as const;
function request() {const parsed = parseHeadlessReadRequest({version, operation: "systems.lifecycle-inputs", input: {...target, selection: {...selection}}}, hostIncarnationId);
  assert.ok(parsed.ok && parsed.request.operation === "systems.lifecycle-inputs"); return parsed.request;}
const value = () => ({workspaceId: target.workspaceId, kind: "system", systemId: selection.systemId, revisionId: selection.revisionId,
  effects: "none", executionReadiness: "not-checked", resources: [], recordStatus: "validated", recordRevision: 1, revisionNumber: 1,
  isCurrentRevision: true, instanceCount: 3, bindingCount: 2});
const unavailable = {ok: false, code: "headless.unavailable"};

test("the public read family includes only the four exact lifecycle selectors", () => {
  assert.ok(HEADLESS_READ_OPERATIONS.includes("systems.lifecycle-inputs"));
  for (const selected of [selection, {...selection, kind: "build-preparation"}, {kind: "build", buildId: "build.1"}, {kind: "release", releaseId: "release.1"}]) {
    const raw = {version, operation: "systems.lifecycle-inputs", input: {...target, selection: {...selected}}};
    const parsed = parseHeadlessReadRequest(raw, hostIncarnationId); assert.ok(parsed.ok && parsed.request.operation === "systems.lifecycle-inputs");
    assert.deepEqual(parsed.request.input.selection, selected);
    Object.assign(raw.input.selection, {private: true}); assert.equal("private" in parsed.request.input.selection, false);
  }
  assert.deepEqual(parseHeadlessReadRequest({version: "future", operation: "systems.lifecycle-inputs", input: {...target, selection}}, hostIncarnationId), {ok: false, code: "headless.unsupported-version"});
  assert.deepEqual(parseHeadlessReadRequest({version, operation: "systems.lifecycle-inputs", input: {...target, hostIncarnationId: "b85325b0-e310-428d-8e03-cac4c2c369ce", selection}}, hostIncarnationId), {ok: false, code: "headless.host-changed"});
});
test("public parsing rejects paths, effects, incomplete selectors and getters", () => {
  for (const selected of [{...selection, revisionId: "../private"}, {...selection, approved: true}, {kind: "build", buildId: "C:private"}, {kind: "release"}, {kind: "execute", systemId: selection.systemId}])
    assert.deepEqual(parseHeadlessReadRequest({version, operation: "systems.lifecycle-inputs", input: {...target, selection: selected}}, hostIncarnationId), {ok: false, code: "headless.invalid-request"});
  let reads = 0;
  const input = Object.defineProperty({...target}, "selection", {enumerable: true, get() {reads++; return selection;}});
  assert.equal(parseHeadlessReadRequest({version, operation: "systems.lifecycle-inputs", input}, hostIncarnationId).ok, false); assert.equal(reads, 0);
});
test("the whole reply is detached and correlated, with no mixed or private envelope", () => {
  const selected = request(), raw = {ok: true, operation: selected.operation, value: value()};
  const reply = readHeadlessSystemLifecycleInputsReply(raw, selected); assert.ok(reply.ok);
  raw.value.instanceCount = 99; assert.equal(reply.value.kind === "system" && reply.value.instanceCount, 3);
  for (const bad of [{...raw, private: "PRIVATE"}, {...raw, code: "headless.forbidden"}, {...raw, operation: "systems.read"},
    {...raw, value: {...value(), systemId: "system.foreign"}}, {...raw, value: {...value(), revisionId: "revision.foreign"}},
    {...raw, value: {...value(), effects: "write"}}, {...raw, value: {...value(), configuration: {prompt: "PRIVATE"}}}])
    assert.deepEqual(readHeadlessSystemLifecycleInputsReply(bad, selected), unavailable);
});
test("only finite failures survive and passive errors never execute getters", () => {
  const selected = request();
  for (const code of ["headless.forbidden", "headless.not-found"]) assert.deepEqual(readHeadlessSystemLifecycleInputsReply({ok: false, code}, selected), {ok: false, code});
  for (const raw of [{ok: false, code: "PRIVATE"}, {ok: false, code: "headless.forbidden", value: "PRIVATE"}, {ok: false, code: "headless.forbidden", message: "PRIVATE"}])
    assert.deepEqual(readHeadlessSystemLifecycleInputsReply(raw, selected), unavailable);
  let reads = 0; const raw = Object.defineProperty({}, "ok", {enumerable: true, get() {reads++; return true;}});
  assert.deepEqual(readHeadlessSystemLifecycleInputsReply(raw, selected), unavailable); assert.equal(reads, 0);
});
