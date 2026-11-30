import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, parseHeadlessReadRequest, type HeadlessHostIncarnationId} from "../index";

const host = "914adbca-10b9-4033-85af-7ba9011180a1" as HeadlessHostIncarnationId;
const target = {hostIncarnationId: host, workspaceId: "workspace.asset-test"};
const definitionRef = {kind: "asset-definition-version", id: "builtin.form.field", version: "3.0.0"};

test("the shared public protocol admits only finite exact Asset selectors and detaches references", () => {
  assert.ok(HEADLESS_READ_OPERATIONS.includes("assets.list") && HEADLESS_READ_OPERATIONS.includes("assets.read"));
  const request = {version, operation: "assets.read", input: {...target, definitionRef: {...definitionRef}}};
  const result = parseHeadlessReadRequest(request, host); assert.ok(result.ok && result.request.operation === "assets.read");
  request.input.definitionRef.version = "4.0.0";
  assert.equal(result.request.input.definitionRef.version, "3.0.0");
  const cursor = "q".repeat(4096);
  assert.equal(parseHeadlessReadRequest({version, operation: "assets.list", input: {...target, cursor}}, host).ok, true);
});

test("shared parsing retains version/host checks and rejects paths, active fields and write-shaped data", () => {
  const request = {version, operation: "assets.read", input: {...target, definitionRef}};
  assert.deepEqual(parseHeadlessReadRequest({...request, version: "future"}, host), {ok: false, code: "headless.unsupported-version"});
  assert.deepEqual(parseHeadlessReadRequest({...request, input: {...target, hostIncarnationId: "b78003cb-a4c0-4982-886b-c219c511b3f2", definitionRef}}, host), {ok: false, code: "headless.host-changed"});
  for (const input of [{...target, definitionRef: {...definitionRef, id: "../private"}},
    {...target, definitionRef, sourceCode: "private"}, {...target, definitionRef, approve: true}, {...target, definitionRef: {...definitionRef, metadata: {private: true}}}])
    assert.deepEqual(parseHeadlessReadRequest({...request, input}, host), {ok: false, code: "headless.invalid-request"});
  let reads = 0;
  const input = Object.defineProperty({...target}, "definitionRef", {enumerable: true, get() {reads++; return definitionRef;}});
  assert.deepEqual(parseHeadlessReadRequest({...request, input}, host), {ok: false, code: "headless.invalid-request"});
  assert.equal(reads, 0);
});
