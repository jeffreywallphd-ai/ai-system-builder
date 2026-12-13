import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../../../../../../modules/contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, HEADLESS_USER_INPUT_VERSION,
  type HeadlessAppQuestionSnapshot, type HeadlessAppUserInputRequest, type HeadlessAppUserInputResult,
  type HeadlessHostIncarnationId, type HeadlessUserInputQuestion, type HeadlessUserInputTarget} from "../../../../../../../modules/contracts/headless";
import {ASSISTANT_DELIVERY_TIMEOUT_MS} from "../../../../../../../modules/ui/shared/assistant/assistantClient";
import {createDesktopQuestionClient} from "../api/desktopQuestionClient";

const workspaceId = createWorkspaceId("question-client-workspace");
function fixture() {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
  const target: HeadlessUserInputTarget = {hostIncarnationId, workspaceId, clientId: randomUUID(), sessionId: randomUUID(),
    turnId: randomUUID(), requestId: randomUUID(), revision: 1};
  const question: HeadlessUserInputQuestion = {version: HEADLESS_USER_INPUT_VERSION, target, kind: "form", purpose: "configuration",
    title: "Name the system", explanation: "Enter an ordinary name. This grants no permission.", expiresAt: Date.now() + 60_000,
    fields: [{id: "name", kind: "text", label: "System name", required: true, minLength: 1, maxLength: 40}]};
  const state = {host: hostIncarnationId, reads: 0, calls: 0, malformed: false, throwing: false, foreignReply: false};
  const bridge = {
    async readCurrentHeadlessQuestions(id: string): Promise<HeadlessAppQuestionSnapshot | undefined> {
      assert.equal(this, bridge); state.reads++; assert.equal(id, workspaceId);
      if (state.malformed) return undefined;
      return {version, hostIncarnationId: state.host, workspaceId, result: {ok: true, version, operation,
        value: {kind: "questions", questions: [{...question, target: {...target, hostIncarnationId: state.host}}]}}};
    },
    async headlessUserInput(request: HeadlessAppUserInputRequest): Promise<HeadlessAppUserInputResult | undefined> {
      assert.equal(this, bridge); state.calls++;
      if (state.throwing) throw Error("synthetic-private-body");
      if (request.input.action === "answer") return {ok: true, version, operation, value: {kind: "acknowledged",
        receipt: {kind: "recorded", target: request.input.answer.target, status: request.input.answer.kind === "answer" ? "answered" : "cancelled"}}};
      return {ok: true, version, operation, value: {kind: "pending", question: state.foreignReply ?
        {...question, target: {...target, requestId: randomUUID()}} : question}};
    },
  };
  let selected = bridge;
  const client = createDesktopQuestionClient(() => selected);
  return {client, bridge, state, target, question, replace() {selected = {...bridge};}};
}

test("Desktop questions use the original current bridge without an internal chat/key/focus call", async () => {
  const f = fixture(); assert(f.client.isCurrent());
  assert.equal(await f.client.read(f.target), undefined); assert.equal(f.state.calls, 0, "No guessed host before discovery.");
  const listed = await f.client.list(workspaceId); assert(listed?.result.ok && listed.result.value.kind === "questions");
  assert.equal(f.state.reads, 1); assert.equal((await f.client.read(f.target))?.ok, true);
  const answer = {version: HEADLESS_USER_INPUT_VERSION, target: f.target, kind: "answer" as const, values: [{fieldId: "name", value: "Invoice helper"}]};
  const result = await f.client.submit(answer); assert(result?.ok && result.value.kind === "acknowledged");
  assert(!JSON.stringify(result).includes("Invoice helper")); assert.equal(f.state.calls, 2); f.client.dispose();
});

test("Desktop question requests refuse foreign/unknown targets and never adopt a changed host or bridge", async () => {
  const f = fixture(); await f.client.list(workspaceId);
  for (const target of [{...f.target, hostIncarnationId: randomUUID() as HeadlessHostIncarnationId},
    {...f.target, workspaceId: createWorkspaceId("another")}]) assert.equal(await f.client.read(target), undefined);
  assert.equal(f.state.calls, 0); f.state.host = randomUUID() as HeadlessHostIncarnationId;
  assert.equal(await f.client.list(workspaceId), undefined); assert.equal(f.client.isCurrent(), false);
  assert.equal(await f.client.read(f.target), undefined); assert.equal(f.state.calls, 0); f.client.dispose();
  const other = fixture(); await other.client.list(workspaceId); other.replace();
  assert.equal(other.client.isCurrent(), false); assert.equal(await other.client.read(other.target), undefined); other.client.dispose();
});

test("missing support, malformed data and exceptions stay private and do not call another API", async () => {
  const missing = createDesktopQuestionClient(() => ({})); assert.equal(missing.isCurrent(), false);
  assert.equal(await missing.list(workspaceId), undefined); missing.dispose();
  const f = fixture(); f.state.malformed = true; assert.equal(await f.client.list(workspaceId), undefined);
  assert.equal(await f.client.read(f.target), undefined); assert.equal(f.state.calls, 0);
  f.state.malformed = false; await f.client.list(workspaceId);
  f.state.throwing = true;
  assert.equal(await f.client.read(f.target), undefined); assert.equal(f.state.calls, 1); assert(f.client.isCurrent());
  f.state.throwing = false; f.state.foreignReply = true;
  assert.equal(await f.client.read(f.target), undefined); assert.equal(f.state.calls, 2);
  f.bridge.headlessUserInput = async () => {assert.fail("A replaced method cannot run.");};
  assert.equal(await f.client.read(f.target), undefined); assert.equal(f.state.calls, 2); f.client.dispose();
});

test("late question replies and disposal cannot publish through a retired original method", async () => {
  const f = fixture(); let finish!: (value: HeadlessAppQuestionSnapshot) => void;
  const bridge = {...f.bridge, readCurrentHeadlessQuestions: () => new Promise<HeadlessAppQuestionSnapshot>(resolve => {finish = resolve;})};
  const client = createDesktopQuestionClient(() => bridge), pending = client.list(workspaceId);
  client.dispose(); assert.equal(await pending, undefined);
  finish({version, hostIncarnationId: f.target.hostIncarnationId, workspaceId,
    result: {ok: true, version, operation, value: {kind: "questions", questions: [f.question as Extract<HeadlessUserInputQuestion, {kind: "form"}>]}}});
  await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(client.isCurrent(), false); f.client.dispose();
});

test("bounded delivery timeout never resends a question request or claims backend cancellation", async t => {
  t.mock.timers.enable({apis: ["setTimeout"]});
  const f = fixture(); let calls = 0, reject!: () => void;
  const bridge = {...f.bridge, readCurrentHeadlessQuestions: () => {calls++; return new Promise<never>((_resolve, deny) => {reject = () => deny(Error("late-private-failure"));});}};
  const client = createDesktopQuestionClient(() => bridge), pending = client.list(workspaceId);
  t.mock.timers.tick(ASSISTANT_DELIVERY_TIMEOUT_MS + 1); assert.equal(await pending, undefined); assert.equal(calls, 1);
  reject(); await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(calls, 1); client.dispose(); f.client.dispose();
});

test("workspace changes fence late discovery and answer replies without retiring the shared bridge", async () => {
  const f = fixture(), second = createWorkspaceId("second-question-workspace");
  let finishList!: (value: HeadlessAppQuestionSnapshot) => void;
  let finishAnswer!: (value: HeadlessAppUserInputResult) => void;
  const snapshot = (id: typeof workspaceId): HeadlessAppQuestionSnapshot => ({version, hostIncarnationId: f.target.hostIncarnationId,
    workspaceId: id, result: {ok: true, version, operation, value: {kind: "questions", questions: []}}});
  const bridge = {...f.bridge,
    readCurrentHeadlessQuestions: (id: string) => id === workspaceId ?
      new Promise<HeadlessAppQuestionSnapshot>(resolve => {finishList = resolve;}) : Promise.resolve(snapshot(createWorkspaceId(id))),
    headlessUserInput: (_request: HeadlessAppUserInputRequest) => new Promise<HeadlessAppUserInputResult>(resolve => {finishAnswer = resolve;}),
  };
  const client = createDesktopQuestionClient(() => bridge), oldList = client.list(workspaceId);
  assert((await client.list(second))?.result.ok); finishList(snapshot(workspaceId));
  assert.equal(await oldList, undefined); assert.equal(await client.read(f.target), undefined);
  const currentList = client.list(workspaceId); finishList(snapshot(workspaceId)); assert((await currentList)?.result.ok);
  const answer = {version: HEADLESS_USER_INPUT_VERSION, target: f.target, kind: "answer" as const, values: [{fieldId: "name", value: "Private draft"}]};
  const oldAnswer = client.submit(answer); await client.list(second);
  finishAnswer({ok: true, version, operation, value: {kind: "acknowledged", receipt: {kind: "recorded", target: f.target, status: "answered"}}});
  assert.equal(await oldAnswer, undefined); assert(client.isCurrent());
  assert.equal(await client.submit(answer), undefined); client.dispose(); f.client.dispose();
});
