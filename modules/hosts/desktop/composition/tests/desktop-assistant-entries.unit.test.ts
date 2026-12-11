import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {test, type TestContext} from "node:test";
import {composeDesktopApplicationHost} from "../composeDesktopApplicationHost";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest,
  type FrontierAssistantCommand, type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {ASSISTANT_DEFAULT_MODEL_SETTING} from "../../../../contracts/settings";

async function fixture(t: TestContext, stages: string[] = []) {
  const f = await trainingPublicFixture(cleanup => t.after(cleanup));
  const host = composeDesktopApplicationHost({localIdentity: f.identity, persistence: f, runtimeDataRootDirectory: f.folder,
    settings: {localSettingsFilePath: join(f.folder, "application-settings.json")}, logSink(line) {
      const record = JSON.parse(line) as {message?: string};
      if (record.message?.startsWith("assistant-entry.")) {
        stages.push(record.message + ":" + Math.round(performance.now()));
        if (stages.length > 32) stages.shift();
      }
    },
    pythonRuntimeLaunch: {command: "__unavailable_entry_fixture_runtime__", args: ["absent.py"], cwd: f.folder}});
  f.attachHost(host);
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true},
    storageRootDirectory: f.folder, runtimeRootDirectory: join(f.folder, "runtime")});
  const read = host.getHeadlessReadHandler(); assert.ok(read);
  const grant = Object.freeze({registeredClientId: randomUUID(), principalId: f.identity.principalId,
    organizationId: f.identity.organizationId, workspaceIds: [f.workspaceId], operations: ["host.describe" as const]});
  return {...f, host, read, grant};
}

test("default application preserves public verified-grant reads and current grant withdrawal", {timeout: 40_000}, async t => {
  const f = await fixture(t), request = {version: "aisb-headless-v1", operation: "host.describe", input: {}};
  let reads = 0, current = true;
  const grant = Object.freeze({...f.grant, isCurrent: () => current});
  const result = await f.read(request, async () => {reads++; return grant;});
  assert.equal(result.ok, true); assert.ok(reads > 0); assert.equal(f.reads(), 0);
  current = false;
  assert.equal((await f.read(request, async () => current ? grant : undefined)).ok, false);
  assert.equal((await f.read(request, async () => undefined)).ok, false);
});

/** Labelled protocol fixture only. It executes no tool and produces no app result. */
function stream(tool: boolean) {
  const item = tool ? {id: "fixture-function", type: "function_call", name: "aisb_host_describe", call_id: "fixture-call", arguments: "{}", status: "completed"}
    : {id: "fixture-message", type: "message", role: "assistant", status: "completed",
      content: [{type: "output_text", text: "Controlled protocol completed.", annotations: []}]};
  const events = [{type: "response.created", response: {id: tool ? "fixture-response-1" : "fixture-response-2"}},
    {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", ...(tool ? {arguments: ""} : {content: []})}},
    ...(tool ? [{type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: "{}"},
      {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: "{}"}]
      : [{type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: "", annotations: []}},
        {type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta: "Controlled protocol completed."},
        {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0, text: "Controlled protocol completed."},
        {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: "Controlled protocol completed.", annotations: []}}]),
    {type: "response.output_item.done", output_index: 0, item},
    {type: "response.completed", response: {id: tool ? "fixture-response-1" : "fixture-response-2", status: "completed", output: [item]}}];
  return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""),
    {headers: {"content-type": "text/event-stream"}});
}

test("actual default Root frames private app broker reads without capturing concurrent public entry", {timeout: 90_000}, async t => {
  if (process.platform !== "win32") return;
  const stages: string[] = [];
  const f = await fixture(t, stages), app = f.host.getFrontierAssistant(); assert.ok(app);
  let documentChecks = 0;
  const document = Object.freeze({key: {}, isCurrent: () => {documentChecks++; return true;}, canDecide: () => true});
  const caller = await app.resolveCaller(document, f.workspaceId); assert.ok(caller);
  const execute = (command: Record<string, unknown>) => app.port.execute(createFrontierAssistantRequest(
    {version, workspaceId: f.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), caller);
  await f.host.applicationSettings.updateValue({key: ASSISTANT_DEFAULT_MODEL_SETTING, value: {provider: "openai", modelId: "synthetic/assistant"}});
  await f.host.applicationSecrets.setSecret("assistant.openai.apiKey", "synthetic-entry-key");
  const originalFetch = globalThis.fetch;
  let release!: () => void, entered!: () => void, returned!: () => void, calls = 0;
  const observed = {endpoint: false, method: false, credential: false, toolResult: false};
  const held = new Promise<void>(done => {release = done;}), started = new Promise<void>(done => {entered = done;});
  const secondStarted = new Promise<void>(done => {returned = done;});
  const controlled: typeof fetch = async (input, init) => {
    assert.ok(++calls <= 2);
    observed.endpoint = String(input) === "https://api.openai.com/v1/responses";
    observed.method = init?.method === "POST";
    observed.credential = new Headers(init?.headers).get("authorization") === "Bearer synthetic-entry-key";
    assert.ok(observed.endpoint && observed.method && observed.credential, "The controlled request did not match its fixed protocol.");
    stages.push("provider-entry-" + calls + ":" + Math.round(performance.now()));
    if (calls === 1) {entered(); await held; return stream(true);}
    returned();
    const body = JSON.parse(String(init?.body)) as {input: {type?: string; output?: string}[]};
    const actual = body.input.findLast(row => row.type === "function_call_output"); assert.ok(actual?.output);
    const result = JSON.parse(actual.output); observed.toolResult = result.ok === true && result.operation === "host.describe";
    assert.ok(observed.toolResult, "The original Root did not return its actual host metadata.");
    return stream(false);
  };
  globalThis.fetch = controlled;
  const until = async (sessionId: string, phase: FrontierAssistantView["phase"]) => {
    const deadline = performance.now() + 20_000;
    let last: {phase: string; turnPhase?: string; code?: string; approvalStep?: number} | undefined;
    while (performance.now() < deadline) {
      const reply = await execute({kind: "read", sessionId}); assert.ok(reply.ok);
      last = {phase: reply.value.phase, turnPhase: reply.value.turn?.phase, code: reply.value.turn?.code, approvalStep: reply.value.approval?.step};
      if (reply.value.phase === phase) return reply.value;
      if (reply.value.phase === "unconfirmed" || reply.value.phase === "closed")
        assert.fail(JSON.stringify({expected: phase, last, calls, observed, stages, documentChecks}));
      await new Promise(done => setTimeout(done, 200));
    }
    assert.fail(JSON.stringify({expected: phase, last, calls, observed, stages, documentChecks}));
  };
  try {
    const opened = await execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId;
    assert.equal((await execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Describe this app."})).ok, true);
    const pending = await until(sessionId, "approval-required"); assert.ok(pending.approval); assert.equal(calls, 0);
    assert.equal((await execute({kind: "decide", sessionId, fingerprint: pending.approval.fingerprint,
      expectedRevision: pending.approval.revision, decision: {kind: "approve", mode: "whole-plan"}})).ok, true);
    await new Promise<void>((resolve, reject) => {
      // Windows protected-key reads run through the original bounded native
      // adapter. They are real host IO, not an immediate in-memory mock.
      const timer = setTimeout(() => reject(new Error("The controlled request did not start.")), 20_000);
      void started.then(() => {clearTimeout(timer); resolve();});
    });
    assert.equal((await f.read({version: "aisb-headless-v1", operation: "host.describe", input: {}}, async () => f.grant)).ok, true);
    release();
    // Observe the controlled HTTP boundary directly; do not load the real
    // permission/store path with a synthetic 10ms status polling loop.
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(JSON.stringify({stage: "second-provider-entry", calls, observed, stages, documentChecks}))), 20_000);
      void secondStarted.then(() => {clearTimeout(timer); resolve();});
    });
    const done = await until(sessionId, "idle"); assert.equal(done.turn?.text, "Controlled protocol completed."); assert.equal(calls, 2);
    assert.equal(f.reads(), 0); assert.ok(!JSON.stringify(done).includes("synthetic-entry-key"));
    await execute({kind: "stop", sessionId});
  } finally {
    release(); assert.equal(globalThis.fetch, controlled); globalThis.fetch = originalFetch;
    await f.host.applicationSecrets.clearSecret("assistant.openai.apiKey");
  }
});
