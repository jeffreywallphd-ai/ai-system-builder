import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_USER_INPUT_VERSION, type HeadlessHostIncarnationId, type HeadlessUserInputAnswer} from "../../../../contracts/headless";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest,
  type FrontierAssistantCommand, type FrontierAssistantResponse} from "../../../../contracts/frontier-assistant";
import type {InAppAssistantCaller, InAppAssistantPreparedSource, InAppAssistantSourceFactory} from "../../../ports/frontier-assistant";
import type {HeadlessUserInputTurnPort} from "../../../ports/headless-user-input";
import {createHeadlessUserInputService} from "../../headless-user-input/headless-user-input.service";
import {createInAppAssistantService} from "../in-app-assistant.service";

const flush = () => new Promise<void>(done => setImmediate(done));
const deferred = () => {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};};
const proposal = () => ({kind: "form", purpose: "configuration", title: "Name the system",
  explanation: "This answer prepares a draft and grants no permission.", fields: [
    {id: "name", kind: "text", label: "System name", required: true, minLength: 1, maxLength: 80} ]});
function fixture(questionless = false) {
  const workspaceId = createWorkspaceId("question-app"), hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
  const state = {now: 1000, current: true, allowed: true, submits: 0, stops: 0, decisions: 0, questionReads: 0, answers: 0,
    readHook: undefined as (() => Promise<unknown>) | undefined, answerHook: undefined as (() => Promise<unknown>) | undefined};
  const turnWait = deferred(), questionStore = createHeadlessUserInputService({now: () => state.now, issueId: randomUUID});
  const owner: InAppAssistantCaller = {key: {}, hostIncarnationId, workspaceId, organizationId: createOrganizationId("question-app"),
    principalId: "synthetic-operator", registeredClientId: randomUUID(), isCurrent: () => state.current,
    authorize: async () => state.allowed};
  let port: HeadlessUserInputTurnPort | undefined, source!: InAppAssistantPreparedSource, originalSession: string | undefined;
  const factory: InAppAssistantSourceFactory = {async prepare(actual, control) {
    assert.equal(actual, owner); originalSession = control.sessionId; assert.ok(originalSession);
    source = {selection: {provider: "openai", modelId: "synthetic-no-provider"}, async submit(turn, active) {
      state.submits++;
      port = questionStore.bind({key: {}, hostIncarnationId, workspaceId, organizationId: owner.organizationId,
        principalId: owner.principalId, registeredClientId: owner.registeredClientId,
        sessionId: originalSession!, turnId: turn.turnId, deadline: 5000,
        isCurrent: () => owner.isCurrent() && active.isCurrent()}); assert.ok(port);
      assert.equal(port.publish(proposal()).kind, "pending");
      await turnWait.promise; return {kind: "message", text: "Prepared a synthetic draft."};
    }, stop() {state.stops++;}, async observeOriginalSettlement() {return true;}, isPublicText: () => true,
    async decide() {state.decisions++; return {kind: "not-dispatched"};},
    async readQuestion(active) {state.questionReads++; assert(active.isCurrent());
      return (state.readHook ? await state.readHook() : port?.read() ?? {kind: "empty"}) as never;},
    async submitQuestion(answer, active) {state.answers++; assert(active.isCurrent());
      return (state.answerHook ? await state.answerHook() : port?.submit(answer) ?? {kind: "unavailable"}) as never;}};
    if (questionless) {delete source.readQuestion; delete source.submitQuestion;}
    return {kind: "prepared", source};
  }};
  const service = createInAppAssistantService({hostIncarnationId, factory, issueId: randomUUID});
  const request = (command: Record<string, unknown>) => createFrontierAssistantRequest({version, workspaceId, ...command} as FrontierAssistantCommand, randomUUID());
  const execute = (command: Record<string, unknown>, caller = owner) => service.execute(request(command), caller);
  return {state, owner, factory, service, execute, request, turnWait, questionStore,
    get source() {return source;}, get port() {assert.ok(port); return port;},
    async start() {const sessionId = value(await execute({kind: "open"})).sessionId; assert.equal(sessionId, originalSession);
      const turnId = randomUUID(); value(await execute({kind: "submit", sessionId, turnId, text: "Prepare a system."}));
      const view = value(await execute({kind: "read", sessionId})); assert.equal(view.question?.state, "pending");
      assert.ok(view.question); return {sessionId, turnId, question: view.question.question};},
    async cleanup() {service.close(); turnWait.resolve(); await flush(); questionStore.close();}
  };
}
function value(reply: FrontierAssistantResponse) {assert(reply.ok); return reply.value;}
const reply = (target: HeadlessUserInputAnswer["target"]): HeadlessUserInputAnswer => ({version: HEADLESS_USER_INPUT_VERSION,
  kind: "answer", target, values: [{fieldId: "name", value: "Reference system"}]});

test("normal app requests use the actual original question owner, replay receipts and never approve or resubmit", async t => {
  const f = fixture(); t.after(() => f.cleanup()); const {sessionId, question} = await f.start();
  assert.equal(value(await f.execute({kind: "read", sessionId})).phase, "input-required");
  const answer = reply(question.target), first = value(await f.execute({kind: "answer-question", sessionId, answer}));
  assert.equal(first.questionReceipt?.kind, "recorded"); assert.equal(first.question?.state, "answered");
  assert.equal(first.phase, "running"); assert.equal("values" in first.questionReceipt!, false);
  assert.equal(JSON.stringify(first).includes("Reference system"), false);
  assert.equal(value(await f.execute({kind: "answer-question", sessionId, answer})).questionReceipt?.kind, "replayed");
  assert.equal((await f.execute({kind: "answer-question", sessionId, answer: {...answer, values: [{fieldId: "name", value: "Changed"}]}})).ok, false);
  assert.equal(value(await f.execute({kind: "read", sessionId})).questionReceipt, undefined);
  assert.equal(f.state.submits, 1); assert.equal(f.state.decisions + f.state.stops, 0);
  assert.equal(await f.service.observeOriginalSettlement(), false, "An answer never settles a still-running original turn.");
  f.turnWait.resolve(); await flush(); assert.equal(value(await f.execute({kind: "read", sessionId})).phase, "idle");
  assert.equal(await f.service.observeOriginalSettlement(), true);
});

test("cancellation and historical exact retries cannot erase a newer pending question", async t => {
  const f = fixture(); t.after(() => f.cleanup()); const {sessionId, question} = await f.start();
  const answer = {version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "cancel"};
  assert.equal(value(await f.execute({kind: "answer-question", sessionId, answer})).question?.state, "cancelled");
  const newer = f.port.publish({...proposal(), title: "Choose the revised name"}); assert.equal(newer.kind, "pending");
  if (newer.kind !== "pending") return;
  const replay = value(await f.execute({kind: "answer-question", sessionId, answer}));
  assert.equal(replay.questionReceipt?.kind, "replayed"); assert.equal(replay.question?.question.target.requestId, newer.question.target.requestId);
  assert.equal(replay.question?.state, "pending"); assert.equal(replay.phase, "input-required");
  assert.equal(f.state.submits, 1); assert.equal(f.state.decisions + f.state.stops, 0);
});

test("foreign targets, caller identities, actual form errors, replacement and expiry refuse without another source", async t => {
  const f = fixture(); t.after(() => f.cleanup()); const {sessionId, question} = await f.start(), answer = reply(question.target);
  for (const change of [{hostIncarnationId: randomUUID()}, {clientId: randomUUID()}, {turnId: randomUUID()}])
    assert.equal((await f.execute({kind: "answer-question", sessionId, answer: {...answer, target: {...answer.target, ...change}}})).ok, false);
  assert.equal(f.state.answers, 0);
  for (const change of [{key: {}}, {organizationId: createOrganizationId("other")}, {principalId: "other"}, {registeredClientId: randomUUID()}])
    assert.equal((await f.execute({kind: "answer-question", sessionId, answer}, {...f.owner, ...change})).ok, false);
  for (const values of [[], [{fieldId: "different", value: false}], [{fieldId: "name", value: false}]])
    assert.equal((await f.execute({kind: "answer-question", sessionId, answer: {...answer, values}})).ok, false);
  const newer = f.port.publish(proposal()); assert.equal(newer.kind, "pending");
  assert.equal((await f.execute({kind: "answer-question", sessionId, answer})).ok, false);
  f.state.now = 5000; assert.equal((await f.execute({kind: "answer-question", sessionId, answer})).ok, false);
  assert.equal(f.state.submits, 1); assert.equal(f.state.decisions + f.state.stops, 0);
});

test("held question calls remain counted across close and cannot publish after owner withdrawal", async t => {
  for (const action of ["read", "answer"] as const) {
    const f = fixture(), wait = deferred(); t.after(() => f.cleanup()); const {sessionId, question} = await f.start();
    if (action === "read") f.state.readHook = async () => {await wait.promise; return f.port.read();};
    else f.state.answerHook = async () => {await wait.promise; return f.port.submit(reply(question.target));};
    const pending = f.execute(action === "read" ? {kind: "read", sessionId} : {kind: "answer-question", sessionId, answer: reply(question.target)});
    await flush(); assert.equal((await f.execute({kind: "read", sessionId})).ok, false);
    f.service.close(); f.turnWait.resolve(); await flush(); assert.equal(await f.service.observeOriginalSettlement(), false);
    f.state.current = false; wait.resolve(); assert.equal((await pending).ok, false);
    assert.equal(f.state.stops, 1); assert.equal(f.state.submits, 1);
  }
});

test("only captured paired question methods are eligible, including changes during their original wait", async t => {
  for (const action of ["read", "answer", "half"] as const) {
    const f = fixture(); t.after(() => f.cleanup()); const {sessionId, question} = await f.start();
    if (action === "half") {f.source.submitQuestion = undefined;
      assert.equal((await f.execute({kind: "read", sessionId})).ok, false); continue;}
    const wait = deferred();
    if (action === "read") f.state.readHook = async () => {await wait.promise; return f.port.read();};
    else f.state.answerHook = async () => {await wait.promise; return f.port.submit(reply(question.target));};
    const pending = f.execute(action === "read" ? {kind: "read", sessionId} : {kind: "answer-question", sessionId, answer: reply(question.target)});
    await flush(); f.source.readQuestion = async () => ({kind: "empty"}); wait.resolve(); assert.equal((await pending).ok, false);
    assert.equal(await f.service.observeOriginalSettlement(), false); assert.equal(f.state.submits, 1);
  }
});

test("active nested answers and source question payloads deny before any trap executes", async t => {
  const f = fixture(); t.after(() => f.cleanup()); const {sessionId, question} = await f.start(); let traps = 0;
  const active = new Proxy({}, {getPrototypeOf() {traps++; throw new Error("private");}, ownKeys() {traps++; return [];}});
  const request = f.request({kind: "answer-question", sessionId, answer: reply(question.target)});
  assert.equal((await f.service.execute({...request, payload: {...request.payload, answer: {...reply(question.target), target: active}}} as never, f.owner)).ok, false);
  assert.equal(f.state.answers, 0);
  f.state.readHook = async () => ({kind: "pending", question: {...question, fields: [active]}});
  assert.equal((await f.execute({kind: "read", sessionId})).ok, false); assert.equal(traps, 0);
});

test("questionless original sources retain ordinary chat and deny answer commands", async t => {
  const f = fixture(true); t.after(() => f.cleanup());
  const sessionId = value(await f.execute({kind: "open"})).sessionId, turnId = randomUUID();
  value(await f.execute({kind: "submit", sessionId, turnId, text: "Prepare the same synthetic draft."}));
  const view = value(await f.execute({kind: "read", sessionId})); assert.equal("question" in view, false);
  const pending = f.port.read(); assert.equal(pending.kind, "pending"); if (pending.kind !== "pending") return;
  assert.equal((await f.execute({kind: "answer-question", sessionId, answer: reply(pending.question.target)})).ok, false);
  assert.equal(f.state.answers, 0); assert.equal(f.state.submits, 1);
});
