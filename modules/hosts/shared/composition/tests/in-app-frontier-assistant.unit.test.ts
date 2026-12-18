import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createInAppAssistantService} from "../../../../application/services/frontier-assistant/in-app-assistant.service";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest, type FrontierAssistantCommand, type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {composeAssistantCredentialOwner} from "../composeAssistantCredentialOwner";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {composeOriginalHeadlessReadLifetime} from "../composeOriginalHeadlessReadLifetime";
import {hostAutomationFixture} from "./headless-host-automation.fixture";
import type {HeadlessCatalogForward} from "../../../../adapters/transport/headless-mcp/registerHeadlessToolCatalog";
import {readHeadlessPlanStepResult} from "../../../../contracts/headless";

function stream(tool: boolean, text = "Synthetic public answer.", serial = 1, call = {name: "aisb_host_describe", args: "{}"}) {
  const item = tool ? {id: `function-${serial}`, type: "function_call", name: call.name, call_id: "call-fixture", arguments: call.args, status: "completed"}
    : {id: `message-${serial}`, type: "message", role: "assistant", status: "completed", content: [{type: "output_text", text, annotations: []}]};
  const events = [{type: "response.created", response: {id: `response-${serial}`}},
    {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", ...(tool ? {arguments: ""} : {content: []})}},
    ...(tool ? [{type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: call.args},
      {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: call.args}]
      : [{type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: "", annotations: []}},
        {type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta: text},
        {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0, text},
        {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0, part: (item as any).content[0]}]),
    {type: "response.output_item.done", output_index: 0, item},
    {type: "response.completed", response: {id: `response-${serial}`, status: "completed", output: [item]}}];
  return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""),
    {headers: {"content-type": "text/event-stream"}});
}
const tick = () => new Promise<void>(done => setImmediate(done));
function fixture(planTools = false) {
  const f = hostAutomationFixture();
  const state = {current: true, allowed: true, keyReads: 0, providerCalls: 0, appCalls: 0, externalCalls: 0, reviews: 0,
    text: "Synthetic public answer.", useTool: true, externalPolicyAllowed: true};
  const credentials = composeAssistantCredentialOwner({async getSecret() {state.keyReads++; return "synthetic-openai-key";},
    async hasSecret() {return true;}, async setSecret() {}, async clearSecret() {}}, {currentScope: () => f.owner.organizationId});
  let tool = {name: "aisb_host_describe", args: "{}"}, rootForward: HeadlessCatalogForward | undefined;
  let observeToolOutput: ((output: unknown) => void) | undefined;
  const assembly = composeHeadlessHostAutomation({...f.options,
    catalog: {...(planTools ? {enablePlanReview: true, enableModelTaskControl: true} : {}),
      async forward() {state.externalCalls++; return {ok: false, code: "headless.forbidden"};}},
    assistant: {credentials, containsProtectedContent: text => text.includes("synthetic-private-source"), policy: async () => state.allowed && state.externalPolicyAllowed,
      async requestReview() {state.reviews++; assert.fail("App approval must not use the external channel.");},
      fetch: async (_url, init) => {
        state.providerCalls++;
        if (observeToolOutput && state.providerCalls === 2) {
          const body = JSON.parse(String(init?.body)) as {input: Array<{type: string; output?: string}>};
          const output = body.input.find(item => item.type === "function_call_output")?.output;
          assert.ok(output && output.length <= 256);
          observeToolOutput(JSON.parse(output));
        }
        return stream(state.useTool && state.providerCalls === 1, state.text, state.providerCalls, tool);
      }}});
  const original = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: randomUUID()}}, f.options.host.documents)!;
  original.bindOriginalOwners(Object.freeze({async observeOriginalSettlement() {return true;}, isCurrent: () => true}));
  const caller: InAppAssistantCaller = Object.freeze({key: {}, hostIncarnationId: f.owner.hostIncarnationId,
    organizationId: f.owner.organizationId, workspaceId: f.owner.workspaceId, principalId: f.owner.principalId,
    registeredClientId: randomUUID(), isCurrent: () => state.current, authorize: async () => state.allowed});
  const options = {async getDefaultSelection() {return {provider: "openai" as const, modelId: "fixture-model"};},
    forward: async (_caller: InAppAssistantCaller, ...args: Parameters<HeadlessCatalogForward>) => composeOriginalHeadlessReadLifetime({originalModelInvocationCapture: assembly.originals}, async () => {
      state.appCalls++; return rootForward ? rootForward(...args) as Promise<any> : {ok: false as const, code: "headless.forbidden" as const};})()};
  const factory = original.createInAppSource(options, "controlled-qualification"); assert.ok(factory);
  const service = createInAppAssistantService({hostIncarnationId: f.owner.hostIncarnationId, factory, issueId: randomUUID});
  const execute = (command: Record<string, unknown>, who = caller) => service.execute(createFrontierAssistantRequest(
    {version, workspaceId: caller.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), who);
  const readUntil = async (sessionId: string, phase: string) => {
    let last: unknown;
    for (let i = 0; i < 100; i++) {const response = await execute({kind: "read", sessionId});
      last = response;
      if (response.ok && response.value.phase === phase) return response.value;
      await tick();}
    assert.fail(`Expected assistant phase ${phase}; synthetic fixture: ${JSON.stringify({last, state})}.`);
  };
  const decide = (view: FrontierAssistantView) => {assert.ok(view.approval); return execute({kind: "decide", sessionId: view.sessionId,
    fingerprint: view.approval.fingerprint, expectedRevision: view.approval.revision, decision: {kind: "approve", mode: "whole-plan"}});};
  return {f, state, original, options, service, execute, caller, readUntil, decide, originals: assembly.originals,
    setTool(value: typeof tool) {tool = value;}, setRootForward(value: HeadlessCatalogForward) {rootForward = value;},
    observeToolOutput(value: (output: unknown) => void) {observeToolOutput = value;}};
}

test("the app uses the original controller, outbound review, provider and Root-forward scope", {timeout: 10000}, async t => {
  const f = fixture(); t.after(() => f.service.close());
  const opened = await f.execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId;
  assert.equal(f.state.keyReads, 1); assert.equal(f.state.providerCalls, 0);
  const turnId = randomUUID(); const submitted = await f.execute({kind: "submit", sessionId, turnId, text: "Describe this app."}); assert.ok(submitted.ok);
  const pending = await f.readUntil(sessionId, "approval-required"); assert.equal(f.state.providerCalls, 0);
  assert.equal(pending.approval?.permissions.provider, "openai"); assert.equal((await f.decide(pending)).ok, true);
  const completed = await f.readUntil(sessionId, "idle"); assert.equal(completed.turn?.text, "Synthetic public answer.");
  assert.equal(f.state.providerCalls, 2); assert.equal(f.state.appCalls, 1); assert.equal(f.state.externalCalls, 0); assert.equal(f.state.reviews, 0);
  assert.equal((await f.execute({kind: "submit", sessionId, turnId, text: "Describe this app."})).ok, true);
  assert.equal(f.state.providerCalls, 2); assert.equal(await f.service.observeOriginalSettlement(), true);
});

for (const sameWorkspace of [false, true])
  test(`release preparation settles through the original scope: same workspace ${sameWorkspace}`, {timeout: 90_000}, async t => {
    const f = fixture(true); t.after(() => f.service.close());
    const outputs: unknown[] = [];
    f.observeToolOutput(output => outputs.push(output));
    f.setRootForward(async () => ({ok: false, code: "headless.not-found"}));
    f.setTool({name: "aisb_read_system", args: JSON.stringify({hostIncarnationId: f.caller.hostIncarnationId,
      workspaceId: sameWorkspace ? f.caller.workspaceId : "workspace.other-synthetic",
      releaseRequest: {systemId: "system.example", revisionId: "revision.example", buildId: "build.example",
        buildRevision: 3, lockDigest: `sha256:${"1".repeat(64)}`, idempotencyKey: randomUUID()}})});
    const opened = await f.execute({kind: "open"}); assert.ok(opened.ok);
    const {sessionId} = opened.value;
    const submitted = await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Check the saved test release."});
    assert.ok(submitted.ok);
    const pending = await f.readUntil(sessionId, "approval-required");
    assert.equal((await f.decide(pending)).ok, true);
    await f.readUntil(sessionId, "idle");
    assert.equal(f.state.providerCalls, 2);
    assert.deepEqual(outputs, [{ok: false, code: sameWorkspace ? "headless.not-found" : "headless.forbidden"}]);
    assert.equal(f.state.appCalls, sameWorkspace ? 1 : 0);
    assert.equal(f.state.externalCalls, 0);
    assert.equal(await f.service.observeOriginalSettlement(), true);
  });

test("production refuses qualification fetch and app authority cannot impersonate another caller", async t => {
  const f = fixture(); t.after(() => f.service.close());
  assert.equal(f.original.createInAppSource(f.options), undefined);
  const opened = await f.execute({kind: "open"}); assert.ok(opened.ok);
  assert.equal((await f.execute({kind: "read", sessionId: opened.value.sessionId}, {...f.caller, key: {}})).ok, false);
  f.state.current = false;
  assert.equal((await f.execute({kind: "submit", sessionId: opened.value.sessionId, turnId: randomUUID(), text: "Do not send."})).ok, false);
  assert.equal(f.state.providerCalls, 0); assert.equal(f.state.appCalls, 0);
});

test("missing or stale approval never sends, and protected final text is never published", {timeout: 10000}, async t => {
  const f = fixture(); t.after(() => f.service.close()); f.state.useTool = false; f.state.text = "synthetic-openai-key synthetic-private-source";
  const opened = await f.execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId;
  await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "A public question."});
  const pending = await f.readUntil(sessionId, "approval-required"); assert.ok(pending.approval);
  const stale = await f.execute({kind: "decide", sessionId, fingerprint: pending.approval.fingerprint,
    expectedRevision: pending.approval.revision + 1, decision: {kind: "approve", mode: "whole-plan"}});
  assert.equal(stale.ok, false); assert.equal(f.state.providerCalls, 0);
  assert.equal((await f.decide(pending)).ok, true);
  const denied = await f.readUntil(sessionId, "unconfirmed"); assert.equal(denied.turn?.text, undefined);
  assert.equal(JSON.stringify(denied).includes("synthetic-openai-key"), false);
});

test("the original connected Root selects its actual key and stored policy without inheriting an external client", {timeout: 10000}, async t => {
  const f = fixture(); t.after(() => f.service.close()); f.state.useTool = false; f.state.externalPolicyAllowed = false;
  let keyReads = 0, policyChecks = 0;
  const credentials = composeAssistantCredentialOwner({async getSecret() {keyReads++; return "synthetic-root-original-key";},
    async hasSecret() {return true;}, async setSecret() {}, async clearSecret() {}}, {currentScope: () => f.caller.organizationId});
  const options = {...f.options, credentials, containsProtectedContent: (text: string) => text.includes("root-private-source"),
    async policy(_owner: unknown, target: {scope: {organizationId: string; principalId: string; workspaceId: string}}) {
      policyChecks++; return target.scope.organizationId === f.caller.organizationId && target.scope.principalId === f.caller.principalId && target.scope.workspaceId === f.caller.workspaceId;
    }};
  assert.equal(f.original.createRootInAppSource(options), undefined);
  const factory = f.original.createRootInAppSource(options, "controlled-qualification"); assert.ok(factory);
  assert.equal(f.original.createRootInAppSource(options, "controlled-qualification"), factory);
  assert.equal(f.original.createRootInAppSource({...options}, "controlled-qualification"), undefined);
  const service = createInAppAssistantService({hostIncarnationId: f.caller.hostIncarnationId, factory, issueId: randomUUID});
  t.after(() => service.close());
  const execute = (command: Record<string, unknown>) => service.execute(createFrontierAssistantRequest(
    {version, workspaceId: f.caller.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), f.caller);
  const opened = await execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId;
  assert.equal(keyReads, 1); assert.equal(f.state.keyReads, 0); assert.equal(f.state.providerCalls, 0);
  await execute({kind: "submit", sessionId, turnId: randomUUID(), text: "A public Root request."});
  let pending: FrontierAssistantView | undefined;
  for (let n = 0; n < 100; n++) {const read = await execute({kind: "read", sessionId});
    if (read.ok && read.value.approval) {pending = read.value; break;} await tick();}
  assert.ok(pending?.approval); assert.equal(f.state.providerCalls, 0);
  assert.equal((await execute({kind: "decide", sessionId, fingerprint: pending.approval.fingerprint,
    expectedRevision: pending.approval.revision, decision: {kind: "approve", mode: "whole-plan"}})).ok, true);
  let completed = false;
  for (let n = 0; n < 100; n++) {const read = await execute({kind: "read", sessionId});
    if (read.ok && read.value.phase === "idle") {completed = true; assert.equal(read.value.turn?.text, "Synthetic public answer."); break;} await tick();}
  assert.equal(completed, true); assert.ok(policyChecks > 0); assert.equal(f.state.providerCalls, 1);
  assert.equal(f.state.keyReads, 0); assert.equal(f.state.externalCalls, 0); assert.equal(f.state.reviews, 0);
});

test("Root configuration is fixed, closed and screened before any public open", async t => {
  for (const value of ["synthetic-root-original-key", "root-private-source", "synthetic-private-source"]) {
    const f = fixture(); t.after(() => f.service.close()); let reads = 0;
    const credentials = composeAssistantCredentialOwner({async getSecret() {reads++; return "synthetic-root-original-key";},
      async hasSecret() {return true;}, async setSecret() {}, async clearSecret() {}}, {currentScope: () => f.caller.organizationId});
    const options = {...f.options, credentials, async getDefaultSelection() {return {provider: "openai" as const, modelId: value};},
      containsProtectedContent: (text: string) => text.includes("root-private-source"), policy: async () => true};
    assert.equal(f.original.createRootInAppSource({...options, endpoint: "https://example.invalid"} as any, "controlled-qualification"), undefined);
    const factory = f.original.createRootInAppSource(options, "controlled-qualification"); assert.ok(factory);
    const service = createInAppAssistantService({hostIncarnationId: f.caller.hostIncarnationId, factory, issueId: randomUUID}); t.after(() => service.close());
    const reply = await service.execute(createFrontierAssistantRequest({version, kind: "open", workspaceId: f.caller.workspaceId}, randomUUID()), f.caller);
    assert.equal(reply.ok, false); assert.doesNotMatch(JSON.stringify(reply), new RegExp(value));
    assert.equal(reads, 1); assert.equal(f.state.keyReads, 0); assert.equal(f.state.providerCalls, 0); assert.equal(f.state.appCalls, 0);
  }
});

for (const extraReadIO of [false, true]) test(`original app tasks survive chat Stop and retain fresh history IO: extra=${extraReadIO}`, {timeout: 90000}, async t => {
  const trace = (stage: string) => {if (process.env.AISB_TASK_DIAGNOSTIC === "1") console.error("Synthetic task stage:", extraReadIO, stage);};
  trace("fixture");
  const f = fixture(true);
  const step = {hostIncarnationId: f.caller.hostIncarnationId, workspaceId: f.caller.workspaceId,
    fingerprint: "a".repeat(64), approvalRevision: 1, step: 1}, taskId = randomUUID();
  let nativeDone = false, readDone = !extraReadIO, starts = 0, reads = 0;
  t.after(() => {nativeDone = readDone = true; f.service.close();});
  f.setTool({name: "aisb_run_approved_build_step", args: JSON.stringify(step)});
  f.setRootForward(async request => {
    trace("Root " + request.operation);
    if (request.operation === "plan.run-step") {
      starts++; assert.equal(f.originals.retainOriginalModel({isSettled: () => nativeDone}), true);
      const ack = readHeadlessPlanStepResult({ok: true, value: {kind: "started", operation: "models.download", ...{
        fingerprint: step.fingerprint, approvalRevision: 1, step: 1, expiresAt: Date.now() + 60000},
        reference: {workspaceId: step.workspaceId, taskId}}}, step, {allowLocalFileSave: false, allowModelDownload: true});
      assert.ok(ack.ok); return ack;
    }
    if (request.operation === "models.task") {
      reads++; assert.deepEqual(request.input, {hostIncarnationId: step.hostIncarnationId, workspaceId: step.workspaceId,
        selection: {kind: "plan-step", fingerprint: step.fingerprint, step: 1}});
      if (nativeDone && extraReadIO) assert.equal(f.originals.retainOriginalInvocation({async invoke() {assert.fail("No second invocation.");},
        async isSettled() {return readDone;}}), true);
      return {ok: true, operation: "models.task", value: {workspaceId: step.workspaceId, taskId,
        plan: {fingerprint: step.fingerprint, step: 1}, state: nativeDone ? "failed" : "running", percent: 30,
        registration: "requires-separate-approval", runtimeReadiness: "not-checked"}};
    }
    return {ok: false, code: "headless.forbidden"};
  });
  trace("open"); const open = await f.execute({kind: "open"}); assert.ok(open.ok); const sessionId = open.value.sessionId;
  trace("submit");
  await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Run the synthetic approved task."});
  trace("approval-read"); const approval = await f.readUntil(sessionId, "approval-required"); trace("decide"); await f.decide(approval);
  trace("task-read");
  let visible: FrontierAssistantView | undefined, last: unknown;
  for (let i = 0; i < 6; i++) {const response = await f.execute({kind: "read", sessionId}); last = response;
    trace("read " + JSON.stringify(response.ok ? {phase: response.value.phase, turn: response.value.turn?.phase,
      code: response.value.turn?.code, tasks: response.value.tasks?.length} : {ok: false}));
    if (response.ok && response.value.tasks?.length) {visible = response.value; break;} await tick();}
  assert.ok(visible, `The original task must be visible: ${JSON.stringify({last, starts, reads, state: f.state})}`);
  assert.equal(starts, 1);
  trace("active-read"); const active = await f.execute({kind: "read", sessionId}); assert.ok(active.ok);
  assert.equal(active.value.tasks?.length, 1); const card = active.value.tasks![0];
  assert.equal(card.state, "running"); assert.equal(card.canStop, true); assert.equal(card.settlement, "not-confirmed");
  const keys = f.state.keyReads, providers = f.state.providerCalls;
  trace("stop"); await f.execute({kind: "stop", sessionId});
  assert.equal(await f.service.observeOriginalSettlement(), false);
  nativeDone = true;
  assert.equal(await f.service.observeOriginalSettlement(), true);
  trace("history"); const history = await f.execute({kind: "read", sessionId}); assert.ok(history.ok);
  assert.equal(history.value.tasks?.[0].sourceStatus, extraReadIO ? "unconfirmed" : "current");
  if (!extraReadIO) {assert.equal(history.value.tasks?.[0].state, "failed"); assert.equal(history.value.tasks?.[0].retry, "new-plan-required");}
  else {
    assert.equal(history.value.tasks?.[0].retry, "unavailable");
    assert.equal(await f.service.observeOriginalSettlement(), false, "A returned read must retain its separately registered IO.");
    f.state.current = false; assert.equal(await f.service.observeOriginalSettlement(), false);
    readDone = true; assert.equal(await f.service.observeOriginalSettlement(), true, "Original physical IO can close after role withdrawal.");
  }
  assert.ok(reads >= 2); assert.equal(starts, 1); assert.equal(f.state.keyReads, keys); assert.equal(f.state.providerCalls, providers);
  assert.equal(f.state.externalCalls, 0);
});
