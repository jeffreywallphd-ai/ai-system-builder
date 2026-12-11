import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {join} from "node:path";
import {test} from "node:test";
import {composeDesktopApplicationHost} from "../composeDesktopApplicationHost";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest,
  type FrontierAssistantCommand, type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentResult} from "../../../../contracts/headless";
import {ASSISTANT_DEFAULT_MODEL_SETTING} from "../../../../contracts/settings";

const SYNTHETIC_KEY = "synthetic-plan-io-key";
const COMPLETION = "Controlled original plan checks completed.";

function response(sequence: number, tool?: {name: string; arguments: object}) {
  const item = tool ? {id: "fixture-function-" + sequence, type: "function_call", name: tool.name,
    call_id: "fixture-call-" + sequence, arguments: JSON.stringify(tool.arguments), status: "completed"}
    : {id: "fixture-message", type: "message", role: "assistant", status: "completed",
      content: [{type: "output_text", text: COMPLETION, annotations: []}]};
  const events = [{type: "response.created", response: {id: "fixture-response-" + sequence}},
    {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", ...(tool ? {arguments: ""} : {content: []})}},
    ...(tool ? [{type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: item.arguments},
      {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: item.arguments}]
      : [{type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: "", annotations: []}},
        {type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta: COMPLETION},
        {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0, text: COMPLETION},
        {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: COMPLETION, annotations: []}}]),
    {type: "response.output_item.done", output_index: 0, item},
    {type: "response.completed", response: {id: "fixture-response-" + sequence, status: "completed", output: [item]}}];
  return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""),
    {headers: {"content-type": "text/event-stream"}});
}

async function within<T>(pending: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {return await Promise.race([pending, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(label)), 20_000);
  })]);} finally {if (timer) clearTimeout(timer);}
}

test("default Desktop Root returns its original pending proposal and status through the actual assistant", {timeout: 90_000}, async t => {
  if (process.platform !== "win32") {t.skip("Original protected Desktop key adapter requires Windows."); return;}
  const f = await trainingPublicFixture(cleanup => t.after(cleanup));
  const host = composeDesktopApplicationHost({localIdentity: f.identity, persistence: f, runtimeDataRootDirectory: f.folder,
    settings: {localSettingsFilePath: join(f.folder, "application-settings.json")}, logSink() {},
    pythonRuntimeLaunch: {command: "__unavailable_plan_fixture_runtime__", args: ["absent.py"], cwd: f.folder}});
  f.attachHost(host);
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true},
    storageRootDirectory: f.folder, runtimeRootDirectory: join(f.folder, "runtime")});
  const app = host.getFrontierAssistant(); assert.ok(app);
  const document = Object.freeze({key: {}, isCurrent: () => true, canDecide: () => true});
  const caller = await app.resolveCaller(document, f.workspaceId); assert.ok(caller);
  const execute = (command: Record<string, unknown>) => app.port.execute(createFrontierAssistantRequest(
    {version, workspaceId: f.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), caller);
  await host.applicationSettings.updateValue({key: ASSISTANT_DEFAULT_MODEL_SETTING, value: {provider: "openai", modelId: "synthetic/plan-io"}});
  await host.applicationSecrets.setSecret("assistant.openai.apiKey", SYNTHETIC_KEY);
  const originalFetch = globalThis.fetch;
  let release!: () => void, entered!: () => void, finished!: () => void, calls = 0, sessionId: string | undefined;
  const held = new Promise<void>(done => {release = done;}), started = new Promise<void>(done => {entered = done;});
  const completed = new Promise<void>(done => {finished = done;});
  let proposal!: {hostIncarnationId: string; workspaceId: string; steps: object[]; fingerprint: string};
  const returned: ReturnType<typeof readHeadlessPlanReviewAgentResult>[] = [];
  const controlled: typeof fetch = async (input, init) => {
    assert.ok(++calls <= 3);
    assert.equal(String(input), "https://api.openai.com/v1/responses"); assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + SYNTHETIC_KEY);
    if (calls === 1) {entered(); await held; return response(calls, {name: "aisb_request_build_plan_approval", arguments: proposal});}
    const body = JSON.parse(String(init?.body)) as {input: {type?: string; output?: string}[]};
    const actual = body.input.findLast(row => row.type === "function_call_output"); assert.ok(actual?.output);
    // The fixture emits requests, never tool results. Validate the original
    // broker/Root's actual typed proposal/status result, not just an ok field.
    const result = readHeadlessPlanReviewAgentResult(JSON.parse(actual.output), proposal.fingerprint, 1);
    assert.ok(result.ok); assert.equal(result.value.status, "pending"); assert.equal(result.value.approvedSteps, 0);
    returned.push(result);
    if (calls === 2) return response(calls, {name: "aisb_build_plan_approval_status",
      arguments: {hostIncarnationId: proposal.hostIncarnationId, workspaceId: proposal.workspaceId, fingerprint: proposal.fingerprint}});
    finished(); return response(calls);
  };
  const until = async (phase: FrontierAssistantView["phase"]) => {
    const end = performance.now() + 20_000;
    while (performance.now() < end) {
      const read = await execute({kind: "read", sessionId}); assert.ok(read.ok);
      if (read.value.phase === phase) return read.value;
      assert.ok(!["closed", "unconfirmed"].includes(read.value.phase), "Original plan delivery became unavailable.");
      await new Promise(done => setTimeout(done, 200));
    }
    assert.fail("The original assistant did not reach its expected phase.");
  };
  globalThis.fetch = controlled;
  try {
    const opened = await execute({kind: "open"}); assert.ok(opened.ok); sessionId = opened.value.sessionId;
    const request = {hostIncarnationId: opened.value.hostIncarnationId, workspaceId: f.workspaceId,
      steps: [{operation: "systems.create", name: "Synthetic original plan", idempotencyKey: randomUUID(), templateId: "reference.secured-data-review@1.0.0"}]};
    const parsed = parseHeadlessBuildPlanProposal(request, opened.value.hostIncarnationId); assert.ok(parsed.ok);
    proposal = {...request, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")};
    assert.equal((await execute({kind: "submit", sessionId, turnId: randomUUID(),
      text: "Request a synthetic System plan and check its status. Do not approve or execute the native plan."})).ok, true);
    const pending = await until("approval-required"); assert.ok(pending.approval); assert.equal(calls, 0);
    // Approve data sharing only. The original native System plan stays pending.
    assert.equal((await execute({kind: "decide", sessionId, fingerprint: pending.approval.fingerprint,
      expectedRevision: pending.approval.revision, decision: {kind: "approve", mode: "whole-plan"}})).ok, true);
    await within(started, "The controlled provider request did not start.");
    const publicRead = host.getHeadlessReadHandler(); assert.ok(publicRead);
    const grant = Object.freeze({registeredClientId: randomUUID(), principalId: f.identity.principalId,
      organizationId: f.identity.organizationId, workspaceIds: [f.workspaceId], operations: ["host.describe" as const]});
    assert.equal((await publicRead({version: "aisb-headless-v1", operation: "host.describe", input: {}}, async () => grant)).ok, true);
    release(); await within(completed, "The original plan did not return through both provider boundaries.");
    const done = await until("idle"); assert.equal(done.turn?.text, COMPLETION);
    assert.equal(calls, 3); assert.equal(returned.length, 2); assert.equal(f.reads(), 0);
    assert.ok(!JSON.stringify(done).includes(SYNTHETIC_KEY));
    const approvals = host.getHeadlessPlanApprovals(); assert.ok(approvals);
    const listed = await approvals.list(f.workspaceId, () => true); assert.ok(listed.ok);
    assert.equal(listed.requests.filter(row => row.fingerprint === proposal.fingerprint).length, 1);
  } finally {
    release();
    if (sessionId) await execute({kind: "stop", sessionId});
    assert.equal(globalThis.fetch, controlled); globalThis.fetch = originalFetch;
    await host.applicationSecrets.clearSecret("assistant.openai.apiKey");
  }
});
