import assert from "node:assert/strict";
import test from "node:test";
import {runInNewContext} from "node:vm";
import {installAssistantWorkflowProtocol, ASSISTANT_WORKFLOW_SYNTHETIC_KEY,
  ASSISTANT_WORKFLOW_COMPLETION, createAssistantShutdownDiagnosticReader,
  type AssistantWorkflowGlobal} from "../visual-composer/assistant-workflow-protocol";
import {readAssistantWorkflowInstaller} from "../visual-composer/desktop-assistant-workflow-profile";
import {createOpenAIFrontierAssistantAdapter} from "../../../../modules/adapters/model/frontier/createOpenAIFrontierAssistantAdapter";

const root = globalThis as AssistantWorkflowGlobal;
const url = "https://api.openai.com/v1/responses";
const request = (input: unknown[] = [], signal?: AbortSignal) => ({method: "POST",
  headers: {authorization: "Bearer " + ASSISTANT_WORKFLOW_SYNTHETIC_KEY}, body: JSON.stringify({input}), signal});

const shutdownLine = (component: string, stage: string, event = "desktop.shutdown.unconfirmed") =>
  JSON.stringify({event, component, message: "Synthetic private diagnostic payload.", data: {stage}}) + "\n";

test("shutdown diagnostics retain exact original labels at every stream split", () => {
  const line = shutdownLine("desktop-host", "app-observers");
  for (let split = 0; split <= line.length; split++) {
    const reader = createAssistantShutdownDiagnosticReader();
    reader.accept(line.slice(0, split)); reader.accept(line.slice(split));
    assert.deepEqual(reader.snapshot(), ["shutdown-app-observers"]);
    assert.equal(JSON.stringify(reader.snapshot()).includes("private"), false);
  }
});

test("shutdown failure stages and returned-background facts remain distinct", () => {
  const reader = createAssistantShutdownDiagnosticReader();
  const root = ["connection", "system-owners", "owned-runtimes", "conversation", "model-observers", "app-observers", "audit"];
  const main = ["runtime-windows", "background", "sidecar", "runtime-databases", "platform-database"];
  for (const stage of root) reader.accept(shutdownLine("desktop-host", stage));
  for (const stage of main) reader.accept(shutdownLine("desktop-main", stage));
  reader.accept(shutdownLine("desktop-main", "background-drained", "desktop.shutdown.background_drained"));
  const expected = [...root, ...main].map(value => "shutdown-" + value).concat("shutdown-background-returned").sort();
  assert.deepEqual(reader.snapshot(), expected); assert.ok(Object.isFrozen(reader.snapshot()));
  for (let n = 0; n < 10; n++) reader.accept(shutdownLine("desktop-host", "audit"));
  assert.deepEqual(reader.snapshot(), expected);
});

test("shutdown diagnostics reject mismatched sources, unknown stages and malformed data", () => {
  const reader = createAssistantShutdownDiagnosticReader();
  for (const line of [shutdownLine("desktop-main", "app-observers"), shutdownLine("desktop-host", "platform-database"),
    shutdownLine("foreign", "audit"), shutdownLine("desktop-host", "unknown"),
    shutdownLine("desktop-host", "audit", "foreign.event"),
    JSON.stringify({event: "desktop.shutdown.unconfirmed", component: "desktop-host", data: {stage: "audit", extra: "Private"}}) + "\n",
    'null\n[]\n{"event":\n']) reader.accept(line);
  assert.deepEqual(reader.snapshot(), []);
});

test("oversized or invalid shutdown output discards its line then recovers at a real boundary", () => {
  for (const invalid of [undefined, "x".repeat(16 * 1024 + 1)]) {
    const reader = createAssistantShutdownDiagnosticReader();
    reader.accept(shutdownLine("desktop-host", "audit").slice(0, 20)); reader.accept(invalid);
    reader.accept("\n" + shutdownLine("desktop-main", "platform-database"));
    assert.deepEqual(reader.snapshot(), ["shutdown-platform-database"]);
  }
  const reader = createAssistantShutdownDiagnosticReader();
  reader.accept("x".repeat(4097) + shutdownLine("desktop-host", "audit"));
  assert.deepEqual(reader.snapshot(), []);
  reader.accept(shutdownLine("desktop-main", "background-drained", "desktop.shutdown.background_drained"));
  assert.deepEqual(reader.snapshot(), ["shutdown-background-returned"]);
});

test("separate native output streams cannot complete one another's diagnostic frames", () => {
  const stdout = createAssistantShutdownDiagnosticReader(), stderr = createAssistantShutdownDiagnosticReader();
  const frame = shutdownLine("desktop-host", "connection"), split = Math.floor(frame.length / 2);
  stdout.accept(frame.slice(0, split)); stderr.accept(frame.slice(split));
  assert.deepEqual(stdout.snapshot(), []); assert.deepEqual(stderr.snapshot(), []);
  stdout.accept(frame.slice(split)); assert.deepEqual(stdout.snapshot(), ["shutdown-connection"]);
});
function fixture() {
  const original = root.fetch;
  assert.deepEqual(installAssistantWorkflowProtocol(), {installed: true});
  const owner = root.__aisbAssistantQualification!;
  return {owner, close() {owner.close(); root.fetch = original; assert.equal(root.__aisbAssistantQualification, owner);
    delete root.__aisbAssistantQualification;}};
}
test("controlled protocol emits a tool request and observes only the next original tool result", async () => {
  const f = fixture();
  try {
    const first = root.fetch(url, request());
    assert.deepEqual(f.owner.snapshot(), {revision: 1, calls: 1, pending: true, stopped: false});
    f.owner.tool("aisb_host_describe", "{}");
    const text = await (await first).text();
    assert.ok(text.includes('"name":"aisb_host_describe"')); assert.ok(!text.includes(ASSISTANT_WORKFLOW_SYNTHETIC_KEY));
    const actual = {ok: true, operation: "host.describe", value: {hostIncarnationId: "synthetic-source"}};
    const second = root.fetch(url, request([{type: "function_call_output", call_id: "qualification-call-1", output: JSON.stringify(actual)}]));
    assert.deepEqual(f.owner.snapshot().result, actual);
    const copied = f.owner.snapshot().result as {ok: boolean}; copied.ok = false;
    assert.deepEqual(f.owner.snapshot().result, actual);
    f.owner.text(); assert.ok((await (await second).text()).includes(ASSISTANT_WORKFLOW_COMPLETION));
    assert.equal(f.owner.snapshot().pending, false); assert.equal(f.owner.snapshot().calls, 2);
  } finally {f.close();}
});
test("unexpected destinations, credentials, methods and request bounds never fall through to network", async () => {
  const f = fixture();
  try {
    for (const [input, init] of [["https://unapproved.invalid/", request()], [url, {...request(), method: "GET"}],
      [url, {...request(), headers: {authorization: "Bearer private-invalid-value"}}],
      [url, {...request(), body: "x".repeat(256 * 1024 + 1)}], [url, request(Array(129).fill({}))]] as const)
      await assert.rejects(root.fetch(input, init), error => error instanceof Error && !error.message.includes("private-invalid-value"));
    assert.equal(f.owner.snapshot().calls, 0);
    assert.throws(() => installAssistantWorkflowProtocol());
  } finally {f.close();}
});

test("explicit closed-tool retirement permits a new chat without inventing the missing tool result", async () => {
  const f = fixture();
  try {
    assert.throws(() => f.owner.retireClosedToolTurn());
    const first = root.fetch(url, request());
    assert.throws(() => f.owner.retireClosedToolTurn());
    f.owner.tool("aisb_host_describe", "{}"); await first;
    await assert.rejects(root.fetch(url, request()));
    assert.equal(f.owner.snapshot().calls, 1);
    f.owner.retireClosedToolTurn();
    assert.equal(f.owner.snapshot().result, undefined);
    assert.equal(f.owner.snapshot().calls, 1);
    assert.throws(() => f.owner.retireClosedToolTurn());
    const fresh = root.fetch(url, request());
    assert.equal(f.owner.snapshot().result, undefined);
    assert.throws(() => f.owner.retireClosedToolTurn());
    f.owner.text(); assert.ok((await (await fresh).text()).includes(ASSISTANT_WORKFLOW_COMPLETION));
    f.owner.close(); assert.throws(() => f.owner.retireClosedToolTurn());
  } finally {f.close();}
});
test("malformed commands, concurrent requests and wrong original correlation cannot manufacture success", async () => {
  const f = fixture();
  try {
    const first = root.fetch(url, request());
    for (const [name, args] of [["not_a_tool", "{}"], ["aisb_host_describe", "[]"], ["aisb_host_describe", "x".repeat(8193)]])
      assert.throws(() => f.owner.tool(name, args));
    await assert.rejects(root.fetch(url, request()));
    assert.equal(f.owner.snapshot().calls, 1); assert.equal(f.owner.snapshot().pending, true);
    f.owner.tool("aisb_host_describe", "{}"); await first;
    await assert.rejects(root.fetch(url, request([{type: "function_call_output", call_id: "foreign", output: '{"ok":true}'}])));
    assert.equal(f.owner.snapshot().calls, 1); assert.throws(() => f.owner.text());
  } finally {f.close();}
});
test("abort and close settle held HTTP promises and leave a denying replacement installed", async () => {
  const f = fixture();
  try {
    const control = new AbortController(), held = root.fetch(url, request([], control.signal));
    const denied = assert.rejects(held); control.abort(); await denied;
    assert.equal(f.owner.snapshot().pending, false);
    const next = root.fetch(url, request()), closed = assert.rejects(next);
    f.owner.close(); await closed;
    assert.equal(f.owner.snapshot().stopped, true); assert.equal(f.owner.snapshot().pending, false);
    await assert.rejects(root.fetch(url, request())); assert.throws(() => f.owner.tool("aisb_host_describe", "{}"));
  } finally {f.close();}
});
test("main-process installation is self-contained when serialized by Playwright", () => {
  const isolated = {Response, Headers, AbortSignal, TextEncoder};
  const installed = runInNewContext("(" + readAssistantWorkflowInstaller().toString() + ")()", isolated, {timeout: 1000});
  assert.equal(installed.installed, true);
  assert.equal(typeof (isolated as unknown as AssistantWorkflowGlobal).__aisbAssistantQualification?.snapshot, "function");
  (isolated as unknown as AssistantWorkflowGlobal).__aisbAssistantQualification?.close();
});
for (const ending of ["aborted", "terminal"] as const) {
  test("protocol " + ending + " preserves the actual original provider settlement distinction", async () => {
    const f = fixture();
    const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => ASSISTANT_WORKFLOW_SYNTHETIC_KEY,
      fetch: root.fetch});
    const session = adapter.createConversation({modelId: "synthetic/fixture-custody", instructions: "Public synthetic instructions.",
      tools: [], maxOutputTokens: 64, timeoutMs: 1000}, () => true); assert.ok(session);
    try {
      const control = new AbortController();
      const pending = session.reply({kind: "user", text: "Synthetic fixture message."}, {signal: control.signal, isCurrent: () => true});
      for (let n = 0; n < 100 && !f.owner.snapshot().pending; n++) await new Promise<void>(done => setImmediate(done));
      assert.equal(f.owner.snapshot().pending, true);
      if (ending === "aborted") control.abort(); else f.owner.text();
      const result = await pending;
      assert.equal(result.kind, ending === "aborted" ? "unconfirmed" : "message");
      assert.equal(f.owner.snapshot().pending, false);
      assert.equal(await session.isSettled(), ending === "terminal");
    } finally {session.close(); f.close();}
  });
}
