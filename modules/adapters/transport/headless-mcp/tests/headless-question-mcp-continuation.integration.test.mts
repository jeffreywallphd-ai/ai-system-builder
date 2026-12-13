import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {Client} from "@modelcontextprotocol/client";
import {McpServer, InMemoryTransport} from "@modelcontextprotocol/server";
import {serveStdio} from "@modelcontextprotocol/server/stdio";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import path from "node:path";
import headless from "../../../../contracts/headless/index.js";
import hostFixture from "../../../../hosts/shared/composition/tests/headless-host-automation.fixture.js";
import hostAutomation from "../../../../hosts/shared/composition/composeHeadlessHostAutomation.js";
import originalScope from "../../../../hosts/shared/composition/originalModelInvocationScope.js";
import desktopInput from "../../../../hosts/desktop/composition/composeDesktopHeadlessUserInput.js";
import security from "../../../security/headless/index.js";
import loopback from "../../headless-loopback/index.js";
import type {HeadlessExternalUserInputRequest} from "../../../../contracts/headless/index.js";
import {createHeadlessQuestionMcpSession} from "../registerHeadlessQuestionTool.mjs";
import {createHeadlessMcpReadForwarder, createManagedHeadlessMcpReadForwarder} from "../createHeadlessMcpReadForwarder.mjs";

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function parse(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as {type: string; text: string}[];
  assert(content[0]?.type === "text"); return JSON.parse(content[0].text);
}
async function fixture(t: TestContext, mode: "core" | "openai" | "legacy" | "unsupported" = "core", action: "accept" | "cancel" | "decline" = "accept",
  options: {mutate?: (params: any) => void; onForm?: () => void | Promise<void>; loseAck?: boolean; clock?: () => number;
    stdio?: boolean; beforeAnswer?: () => Promise<void>; busyStatus?: boolean; holdRead?: () => Promise<void>} = {}) {
  const f = hostFixture.hostAutomationFixture(), assembly = hostAutomation.composeHeadlessHostAutomation({...f.options,
    assistant: {...f.options.assistant, ...(options.clock ? {now: options.clock} : {})}});
  const root = originalScope.captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: f.owner.registeredClientId}}, f.documents)!;
  root.bindOriginalOwners(Object.freeze({isCurrent: () => true, async observeOriginalSettlement() {return true;}}));
  const at = "2026-12-13T00:00:00.000Z", identity = {organizationId: f.owner.organizationId, principalId: f.owner.principalId,
    principalDisplayName: "Synthetic person", createdAt: at, updatedAt: at};
  const questions = desktopInput.composeDesktopHeadlessUserInput({hostIncarnationId: f.owner.hostIncarnationId, identity,
    workspaces: {async readWorkspace(workspaceId) {return {workspaceId, organizationId: identity.organizationId, displayName: "Synthetic workspace",
      status: "active", createdAt: at, updatedAt: at};}}, authorization: {async authorizeWorkspaceOperation() {}},
    createNative: root.createRootExternalQuestions, isOpen: () => true, ...(options.clock ? {now: options.clock} : {})})!;
  const grant = {organizationId: identity.organizationId, principalId: identity.principalId, registeredClientId: f.owner.registeredClientId,
    workspaceIds: [f.owner.workspaceId] as const, operations: ["host.describe"] as const, isCurrent: () => true};
  const calls: HeadlessExternalUserInputRequest[] = [];
  let loseAck = options.loseAck === true;
  const session = createHeadlessQuestionMcpSession({...(options.clock ? {now: options.clock} : {}), async forward(request, signal) {
    calls.push(request);
    if (request.input.action === "answer") await options.beforeAnswer?.();
    if (request.input.action === "status" && options.busyStatus) return {ok: false, code: "headless.busy"};
    const publication = await questions.execute(request, grant, () => !signal?.aborted);
    if (request.input.action === "answer" && loseAck) {loseAck = false; return {ok: false, code: "headless.unavailable"};}
    return publication.canPublish() ? publication.result : {ok: false, code: "headless.forbidden"};
  }});
  const server = new McpServer({name: "synthetic-question-server", version: "1"}, {capabilities: {tools: {}}, ...session.serverOptions});
  session.register(server);
  const capabilities = mode === "legacy" || mode === "unsupported" ? {} : {elicitation: {form: {}},
    ...(mode === "openai" ? {extensions: {"openai/elicitation": {form: {}}}} : {})};
  const client = new Client({name: "synthetic-question-client", version: "1"}, {capabilities,
    ...(mode === "legacy" ? {} : {versionNegotiation: {mode: {pin: "2026-07-28"}}}), inputRequired: {maxRounds: 8}});
  let forms = 0;
  if (mode === "core" || mode === "openai") client.setRequestHandler("elicitation/create", async request => {
    const params = request.params;
    assert(params.mode !== "url");
    forms++; assert.equal(params.mode ?? "form", "form");
    assert(params.message.includes("connected assistant"));
    if (mode === "openai") {
      assert.deepEqual(params.requestedSchema, {type: "object", properties: {}});
      assert(params._meta?.["openai/elicitation"]);
    } else assert.equal(Object.keys(params.requestedSchema.properties).length, 1);
    await options.onForm?.();
    return action === "accept" ? {action, content: {field_0: "all"}} : {action};
  });
  const [memoryClient, serverTransport] = InMemoryTransport.createLinkedPair();
  let connector: Awaited<ReturnType<typeof loopback.startDesktopHeadlessLoopback>> | undefined;
  let registrations: ReturnType<typeof security.createDesktopHeadlessClientAuthority> | undefined;
  let reads = 0;
  let direct: ReturnType<typeof createHeadlessMcpReadForwarder>;
  if (options.stdio) {
    registrations = security.createDesktopHeadlessClientAuthority({documents: f.documents.forOrganization(identity.organizationId), identity,
      canReadWorkspace: async id => id === f.owner.workspaceId});
    const prepared = await registrations.beginPairing(f.owner.workspaceId, () => true); assert.equal(prepared.status, "ready");
    if (prepared.status !== "ready") assert.fail();
    const paired = await registrations.completePairing(prepared.pairingCode); assert.equal(paired.status, "paired");
    if (paired.status !== "paired") assert.fail();
    connector = await loopback.startDesktopHeadlessLoopback({registrations, userInput: {async execute(request, ...args) {
      calls.push(request); return questions.execute(request, ...args);
    }}, async read() {reads++; await options.holdRead?.(); return {ok: false, code: "headless.forbidden"};}});
    direct = createHeadlessMcpReadForwarder(connector.endpoint, connector.fingerprint, paired.credential);
    // Official SDK child transport hides its Windows console. Only the existing
    // pinned local connector and synthetic registration enter this child.
    memoryClient.close();
    const transport = new StdioClientTransport({command: process.execPath,
      args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      env: {TSX_DISABLE_CACHE: "1", NODE_OPTIONS: process.env.NODE_OPTIONS ?? "", AISB_HEADLESS_ENDPOINT: connector.endpoint,
        AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: paired.credential}, stderr: "ignore", maxBufferSize: 256 * 1024});
    return connect(transport);
  }
  return connect(memoryClient);
  async function connect(clientTransport: InMemoryTransport | StdioClientTransport) {
  const clientRequests: any[] = [], send = clientTransport.send.bind(clientTransport), serverSend = serverTransport.send.bind(serverTransport);
  let standaloneRequests = 0;
  const captureSend: InMemoryTransport["send"] = (message, ...args) => {
    if ("method" in message && message.method === "tools/call" && "params" in message) {
      const copied = JSON.parse(JSON.stringify(message)); options.mutate?.(copied.params); clientRequests.push(JSON.parse(JSON.stringify(copied.params)));
      return send(copied, ...args);
    }
    return send(message, ...args);
  };
  clientTransport.send = captureSend;
  serverTransport.send = (message, ...args) => {if ("method" in message && "id" in message) standaloneRequests++; return serverSend(message, ...args);};
  const handle = options.stdio ? undefined : serveStdio(() => server, {transport: serverTransport, maxSubscriptions: 1, onerror: () => {}});
  t.after(async () => {session.close(); await client.close(); await handle?.close(); registrations?.close(); await connector?.close();
    questions.close(); assembly.stopAdmission(); await tick(); await tick();
    assert(await questions.observeOriginalSettlement(), "Only the actual original native observer proves retirement.");});
  await client.connect(clientTransport);
  const args = {hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, templateId: "data-licenses"};
  return {f, assembly, questions, client, calls, args, clientRequests, direct, stopSession: () => session.close(),
    reads: () => reads, forms: () => forms, standaloneRequests: () => standaloneRequests,
    ask: (arguments_ = args) => client.callTool({name: "aisb_request_user_input", arguments: arguments_})};
  }
}

for (const mode of ["core", "openai"] as const) test(`official SDK modern ${mode} form resumes the same original authenticated question`, {timeout: 10_000}, async t => {
  const f = await fixture(t, mode), result = parse(await f.ask());
  assert(result.ok && result.value.kind === "resolved"); assert.equal(result.value.answer.kind, "answer");
  assert.deepEqual(result.value.answer.values, [{fieldId: "licenses", value: "all"}]);
  assert.equal(f.forms(), 1); assert.equal(f.calls.filter(call => call.input.action === "prepare").length, 1);
  assert.equal(f.standaloneRequests(), 0);
  assert.equal(f.calls.filter(call => call.input.action === "begin").length, 1); assert.equal((await f.assembly.inspect()).phase, "idle");
  assert.equal(f.f.state.reads + f.f.state.forwards + f.f.state.policies + f.f.state.reviews, 0);
});

for (const mode of ["core", "openai"] as const) test(`production ${mode} MCP stdio and pinned TLS preserve the original native question`, {timeout: 15_000}, async t => {
  const f = await fixture(t, mode, "accept", {stdio: true}), result = parse(await f.ask());
  assert(result.ok && result.value.kind === "resolved"); assert.deepEqual(result.value.answer.values, [{fieldId: "licenses", value: "all"}]);
  assert.equal(f.forms(), 1); assert.equal(f.calls.filter(call => call.input.action === "prepare").length, 1);
  assert.equal(f.calls.filter(call => call.input.action === "begin").length, 1); assert.equal(f.reads(), 0);
  assert.equal((await f.assembly.inspect()).phase, "idle");
});

test("production unrelated tools reject question continuation before any read or effect dispatch", {timeout: 15_000}, async t => {
  const f = await fixture(t, "core", "accept", {stdio: true, mutate(params) {
    if (params.requestState) {params.name = "aisb_host_describe"; params.arguments = {};}
  }});
  const result = parse(await f.ask()); assert.equal(result.ok, false); assert.equal(result.code, "headless.invalid-request");
  assert.equal(f.reads(), 0); assert.equal(f.calls.filter(call => call.input.action === "answer").length, 0);
});

test("question forwarding shares the original four-request lane and keeps Managed workspace binding", {timeout: 15_000}, async t => {
  let release!: () => void, reached!: () => void, entered = 0;
  const ready = new Promise<void>(resolve => {reached = resolve;}), hold = new Promise<void>(resolve => {release = resolve;});
  const f = await fixture(t, "core", "accept", {stdio: true, async holdRead() {if (++entered === 4) reached(); await hold;}});
  assert(f.direct?.questions);
  const reads = Array.from({length: 4}, () => f.direct!({version: headless.HEADLESS_CONTRACT_VERSION, operation: "host.describe", input: {}}));
  const input = {version: headless.HEADLESS_CONTRACT_VERSION, operation: headless.HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
    input: {action: "prepare" as const, hostIncarnationId: f.f.owner.hostIncarnationId, workspaceId: f.f.owner.workspaceId,
      templateId: "data-licenses" as const, idempotencyKey: "d84dceec-19bf-4da0-b18f-3b57aecff90f"}} satisfies HeadlessExternalUserInputRequest;
  try {
    await ready;
    assert.deepEqual(await f.direct.questions(input), {ok: false, code: "headless.unavailable"});
    assert.equal(f.calls.length, 0, "The question must not bypass the occupied original transport lane.");
  } finally {release(); await Promise.all(reads);}
  const prepared = await f.direct.questions(input); assert(prepared.ok && prepared.value.kind === "prepared");
  const managed = createManagedHeadlessMcpReadForwarder({httpsOrigin: "https://127.0.0.1:1", credential: "synthetic-question-bearer",
    organizationId: f.f.owner.organizationId, workspaceId: f.f.owner.workspaceId}); assert(managed?.questions);
  const foreign = {...input, input: {...input.input, workspaceId: (f.f.owner.workspaceId + "-other") as typeof f.f.owner.workspaceId}};
  assert.deepEqual(await managed.questions(foreign), {ok: false, code: "headless.forbidden"});
  assert.equal(f.calls.length, 1);
});

test("official SDK rejects altered protected state before the original answer dispatcher", {timeout: 10_000}, async t => {
  let alterations = 0;
  const f = await fixture(t, "core", "accept", {mutate(params) {
    if (typeof params.requestState !== "string") return;
    const original = params.requestState, separator = original.lastIndexOf("."), tag = original.slice(separator + 1);
    assert(separator > 0 && /^[A-Za-z0-9_-]{4,}$/.test(tag));
    // Change protected bytes, not unused bits in the final encoded character.
    // Retain the original envelope and length so this still tests integrity.
    const altered = (tag[0] === "a" ? "b" : "a") + tag.slice(1);
    assert.notDeepEqual(Buffer.from(altered, "base64url"), Buffer.from(tag, "base64url"));
    params.requestState = original.slice(0, separator + 1) + altered; alterations++;
  }});
  await assert.rejects(f.ask(), /Invalid or expired requestState/);
  assert.equal(alterations, 1);
  assert.equal(f.calls.filter(call => call.input.action === "answer").length, 0);
  assert.equal(f.calls.filter(call => call.input.action === "prepare").length, 1); assert.equal(f.standaloneRequests(), 0);
});

for (const fault of ["arguments", "values", "wrapped-response"] as const) test(`modern ${fault} tampering cannot record an answer or replace its owner`, {timeout: 10_000}, async t => {
  const f = await fixture(t, "core", "accept", {mutate(params) {
    if (!params.requestState) return;
    if (fault === "arguments") params.arguments.templateId = "system-details";
    else {const key = Object.keys(params.inputResponses ?? {})[0]; if (!key) return;
      if (fault === "values") params.inputResponses[key].content.field_0 = "unapproved-choice";
      else params.inputResponses[key] = {method: "elicitation/create", result: params.inputResponses[key]};}
  }});
  const result = parse(await f.ask()); assert.equal(result.ok, false);
  assert.equal(f.calls.filter(call => call.input.action === "answer").length, 0);
  assert.equal(f.calls.filter(call => call.input.action === "prepare").length, 1);
});

test("exact modern replay and an uncertain acknowledgement recover the original answer without a new invocation", {timeout: 10_000}, async t => {
  const f = await fixture(t, "core", "accept", {loseAck: true}), first = parse(await f.ask()); assert(first.ok);
  const original = f.clientRequests.find(params => params.requestState && params.inputResponses); assert(original);
  const replay = parse(await f.client.callTool(original)); assert.deepEqual(replay, first);
  const before = f.calls.filter(call => call.input.action === "answer").length;
  const changed = JSON.parse(JSON.stringify(original)), key = Object.keys(changed.inputResponses)[0]; changed.inputResponses[key].content.field_0 = "open";
  assert.equal(parse(await f.client.callTool(changed)).ok, false);
  assert.equal(f.calls.filter(call => call.input.action === "answer").length, before);
  assert.equal(f.calls.filter(call => call.input.action === "prepare").length, 1);
  const answers = f.calls.filter(call => call.input.action === "answer"); assert(answers.length >= 2);
  assert(answers.every(call => JSON.stringify(call.input) === JSON.stringify(answers[0].input))); assert(f.calls.length <= 16);
});

test("native expiry refuses a still-valid signed continuation without resetting the original budget", {timeout: 10_000}, async t => {
  let at = Date.now();
  const f = await fixture(t, "core", "accept", {clock: () => at, onForm() {at += 60_000;}});
  assert.equal(parse(await f.ask()).ok, false);
  assert.equal(f.calls.filter(call => call.input.action === "prepare").length, 1);
  assert.equal(f.calls.filter(call => call.input.action === "answer").length, 0);
});

test("overlapping continuations cannot clear the original busy guard or dispatch a second answer", {timeout: 10_000}, async t => {
  let release!: () => void, entered!: () => void;
  const ready = new Promise<void>(resolve => {entered = resolve;}), hold = new Promise<void>(resolve => {release = resolve;});
  const f = await fixture(t, "core", "accept", {async beforeAnswer() {entered(); await hold;}});
  const pending = f.ask();
  try {
    await ready;
    const original = f.clientRequests.find(params => params.requestState && params.inputResponses); assert(original);
    for (let attempt = 0; attempt < 2; attempt++) assert.equal(parse(await f.client.callTool(original)).ok, false);
    assert.equal(f.calls.filter(call => call.input.action === "answer").length, 1);
  } finally {release();}
  assert.equal(parse(await pending).ok, true);
  assert.equal(f.calls.filter(call => call.input.action === "prepare").length, 1);
});

test("state-only retries stop at the cumulative call budget without a new owner", {timeout: 10_000}, async t => {
  const f = await fixture(t, "core", "accept", {busyStatus: true});
  assert.equal(parse(await f.ask()).ok, false); assert.equal(f.calls.length, 16); assert.equal(f.forms(), 0);
  assert.equal(f.calls.filter(call => call.input.action === "prepare").length, 1);
  assert.equal(f.standaloneRequests(), 0);
});

test("closing the SDK session refuses a late answer and proves no native cleanup by itself", {timeout: 10_000}, async t => {
  let close = () => {};
  const f = await fixture(t, "core", "accept", {onForm() {close();}}); close = f.stopSession;
  assert.equal(parse(await f.ask()).ok, false); assert.equal(f.calls.filter(call => call.input.action === "answer").length, 0);
  assert.notEqual((await f.assembly.inspect()).phase, "idle");
});

for (const action of ["cancel", "decline"] as const) test(`official SDK ${action} ends only the original ordinary question`, {timeout: 10_000}, async t => {
  const f = await fixture(t, "core", action), result = parse(await f.ask());
  assert(result.ok && result.value.kind === "resolved"); assert.equal(result.value.answer.kind, "cancel");
  assert.equal("values" in result.value.answer, false); assert.equal(f.forms(), 1); assert.equal(f.f.state.forwards, 0);
});

for (const mode of ["legacy", "unsupported"] as const) test(`${mode} client gets an exact app handoff and reads its original answer without a replacement`, {timeout: 10_000}, async t => {
  const f = await fixture(t, mode), first = parse(await f.ask());
  assert(first.ok && first.value.kind === "app-handoff"); assert.equal("fields" in first.value, false); assert.equal(f.forms(), 0);
  const target = first.value.target;
  const answered = await f.questions.executeApp({version: headless.HEADLESS_CONTRACT_VERSION, operation: headless.HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
    input: {action: "answer", answer: {version: headless.HEADLESS_USER_INPUT_VERSION, target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}}},
    {key: {}, isCurrent: () => true}); assert(answered.result.ok); await tick();
  const result = parse(await f.client.callTool({name: "aisb_request_user_input", arguments: {...f.args, resumeTarget: target}}));
  assert(result.ok && result.value.kind === "resolved"); assert.deepEqual(result.value.answer.target, target);
  assert.equal(f.calls.filter(call => call.input.action === "prepare").length, 1); assert.equal(f.calls.filter(call => call.input.action === "begin").length, 1);
});
