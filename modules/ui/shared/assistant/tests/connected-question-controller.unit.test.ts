import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, HEADLESS_USER_INPUT_VERSION,
  type HeadlessAppQuestionSnapshot, type HeadlessAppUserInputResult, type HeadlessHostIncarnationId,
  type HeadlessUserInputAnswer, type HeadlessUserInputQuestion, type HeadlessUserInputTarget} from "../../../../contracts/headless";
import type {ConnectedQuestionClient, ConnectedQuestionNotice} from "../connectedQuestionClient";
import {createConnectedQuestionController} from "../connectedQuestionController";

type Form = Extract<HeadlessUserInputQuestion, {kind: "form"}>;
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const success = (value: unknown) => ({ok: true, version, operation, value}) as HeadlessAppUserInputResult;
function fixture() {
  const workspaceId = createWorkspaceId("connected-question-controller"), host = randomUUID() as HeadlessHostIncarnationId;
  const target: HeadlessUserInputTarget = {hostIncarnationId: host, workspaceId, clientId: randomUUID(), sessionId: randomUUID(),
    turnId: randomUUID(), requestId: randomUUID(), revision: 1};
  const question: Form = {version: HEADLESS_USER_INPUT_VERSION, target, kind: "form", purpose: "configuration", title: "Name the system",
    explanation: "An ordinary answer grants no permission.", expiresAt: 5000,
    fields: [{id: "name", kind: "text", label: "System name", required: true, minLength: 1, maxLength: 40}]};
  const state = {now: 1000, current: true, selected: true, visible: true, host, listed: [question] as readonly Form[],
    listMode: "normal" as "normal" | "lost" | "forbidden", lostAnswer: false, status: "pending" as "pending" | "answered" | "cancelled",
    readOverride: undefined as HeadlessAppUserInputResult | undefined, heldRead: undefined as Promise<HeadlessAppUserInputResult | undefined> | undefined,
    listCalls: 0, readCalls: 0, disposeCalls: 0, sent: [] as HeadlessUserInputAnswer[], notices: [] as ConnectedQuestionNotice[], announcements: [] as HeadlessUserInputTarget[]};
  const client: ConnectedQuestionClient = {
    isCurrent: () => state.current,
    async list(id) {assert.equal(this, client); assert.equal(id, workspaceId); state.listCalls++;
      if (state.listMode === "lost") return;
      return {version, hostIncarnationId: state.host, workspaceId,
        result: state.listMode === "forbidden" ? {ok: false, code: "headless.forbidden"} : success({kind: "questions", questions: state.listed})} satisfies HeadlessAppQuestionSnapshot;
    },
    async read(input) {assert.equal(this, client); assert.deepEqual(input, target); state.readCalls++;
      if (state.heldRead) {const pending = state.heldRead; state.heldRead = undefined; return pending;}
      return state.readOverride ?? success({kind: state.status, question});
    },
    async submit(answer) {assert.equal(this, client); state.sent.push(structuredClone(answer));
      if (state.lostAnswer) return;
      state.status = answer.kind === "answer" ? "answered" : "cancelled";
      return success({kind: "acknowledged", receipt: {kind: "recorded", target: answer.target, status: state.status}});
    },
    dispose() {state.disposeCalls++;},
  };
  const controller = createConnectedQuestionController({workspaceId, client, notify: code => state.notices.push(code),
    onQuestion: value => state.announcements.push(value), isSelected: () => state.selected, canAnswer: () => state.visible, now: () => state.now});
  return {controller, client, state, question, target, workspaceId};
}
const entry = (f: ReturnType<typeof fixture>) => {const value = f.controller.getSnapshot().entries[0]; assert(value); return value;};

test("synchronous busy subscribers can withdraw an answer or cancel before transport dispatch", async () => {
  for (const mode of ["retire", "workspace", "close"] as const) for (const cancel of [false, true]) {
    const f = fixture(); await f.controller.refresh(); f.controller.setValue(f.question, "name", "Private current draft");
    let armed = true;
    f.controller.subscribe(() => {
      if (!armed || !f.controller.getSnapshot().entries.some(item => item.busy)) return;
      armed = false;
      if (mode === "retire") f.controller.retire();
      else if (mode === "workspace") f.state.selected = false;
      else f.state.visible = false;
    });
    assert.equal(await f.controller.answer(f.question, cancel), false, mode);
    assert.equal(f.state.sent.length, 0, mode);
    if (mode === "close") {assert.equal(entry(f).unconfirmed, false); assert.equal(entry(f).draft.name, "Private current draft");}
    f.controller.retire();
  }
});

test("synchronous loading subscribers retire the original selection before list dispatch", async () => {
  for (const mode of ["retire", "workspace"] as const) {
    const f = fixture(); let armed = true;
    f.controller.subscribe(() => {
      if (!armed || !f.controller.getSnapshot().loading) return;
      armed = false;
      if (mode === "retire") f.controller.retire(); else f.state.selected = false;
    });
    assert.equal(await f.controller.refresh(), false); assert.equal(f.state.listCalls, 0); assert.equal(f.state.readCalls, 0);
    assert.equal(f.controller.getSnapshot().retired, true);
  }
});

test("withdrawing an explicit retry before dispatch preserves the earlier unknown answer", async () => {
  const f = fixture(); await f.controller.refresh(); f.controller.setValue(f.question, "name", "Original exact answer");
  f.state.lostAnswer = true; assert.equal(await f.controller.answer(f.question), false);
  await f.controller.refresh(); assert(entry(f).canRetry);
  let armed = true;
  f.controller.subscribe(() => {if (armed && f.controller.getSnapshot().entries.some(item => item.busy)) {armed = false; f.state.visible = false;}});
  assert.equal(await f.controller.retryAnswer(f.question), false); assert.equal(f.state.sent.length, 1); assert(entry(f).unconfirmed);
  f.state.visible = true; await f.controller.refresh(); assert(entry(f).canRetry); f.state.lostAnswer = false;
  assert(await f.controller.retryAnswer(f.question)); assert.deepEqual(f.state.sent[0], f.state.sent[1]); f.controller.retire();
});

test("ordinary question controls use the exact current target, validate drafts and clear private values on receipt", async () => {
  const f = fixture(); assert(await f.controller.refresh()); assert.equal(entry(f).unavailable, false);
  assert.equal(f.controller.getSnapshot().pendingCount, 1); assert.equal(f.state.announcements.length, 1);
  assert.equal(await f.controller.answer(f.question), false); assert.equal(f.state.sent.length, 0);
  assert(f.controller.setValue(f.question, "name", "Invoice helper")); assert(await f.controller.answer(f.question));
  assert.deepEqual(f.state.sent, [{version: HEADLESS_USER_INPUT_VERSION, target: f.target, kind: "answer", values: [{fieldId: "name", value: "Invoice helper"}]}]);
  assert.equal(entry(f).state, "answered"); assert.deepEqual(entry(f).draft, {});
  assert(!JSON.stringify(f.controller.getSnapshot()).includes("Invoice helper")); assert.equal(f.controller.getSnapshot().pendingCount, 0);
  assert.equal(await f.controller.answer(f.question), false); assert.equal(f.state.sent.length, 1); f.controller.retire();
});

test("closing the presentation disables changes but ordinary status does not require internal chat or focus", async () => {
  const f = fixture(); f.state.visible = false; assert(await f.controller.refresh());
  assert.equal(f.state.listCalls, 1); assert.equal(f.state.readCalls, 1);
  assert.equal(f.controller.setValue(f.question, "name", "Hidden edit"), false); assert.equal(await f.controller.answer(f.question, true), false);
  f.state.visible = true; assert(await f.controller.answer(f.question, true));
  assert.deepEqual(f.state.sent, [{version: HEADLESS_USER_INPUT_VERSION, target: f.target, kind: "cancel"}]);
  assert.equal(entry(f).state, "cancelled"); f.controller.retire(); assert.equal(f.state.disposeCalls, 0);
});

test("unknown answers lock edits and never automatically resend; a later pending read permits only explicit identical retry", async () => {
  const f = fixture(); await f.controller.refresh(); f.controller.setValue(f.question, "name", "Original value"); f.state.lostAnswer = true;
  assert.equal(await f.controller.answer(f.question), false); assert(entry(f).unconfirmed); assert.equal(entry(f).canRetry, false);
  assert.equal(f.controller.setValue(f.question, "name", "Different value"), false); assert.equal(await f.controller.answer(f.question), false);
  assert.equal(await f.controller.retryAnswer(f.question), false); await f.controller.refresh();
  assert(entry(f).unconfirmed); assert(entry(f).canRetry); assert.equal(f.state.sent.length, 1);
  f.state.lostAnswer = false; assert(await f.controller.retryAnswer(f.question));
  assert.deepEqual(f.state.sent[1], f.state.sent[0]); assert.equal(entry(f).state, "answered"); assert.deepEqual(entry(f).draft, {});
  assert.deepEqual(f.state.notices, ["uncertain"]); f.controller.retire();
});

test("a status read started before an unknown write cannot unlock that write", async () => {
  const f = fixture(); await f.controller.refresh(); f.controller.setValue(f.question, "name", "Retained value");
  let finish!: (value: HeadlessAppUserInputResult) => void;
  f.state.heldRead = new Promise(resolve => {finish = resolve;}); const refresh = f.controller.refresh(); await tick();
  f.state.lostAnswer = true; assert.equal(await f.controller.answer(f.question), false);
  finish(success({kind: "pending", question: f.question})); await refresh;
  assert(entry(f).unconfirmed); assert.equal(entry(f).canRetry, false); assert.equal(await f.controller.retryAnswer(f.question), false);
  assert.equal(f.state.sent.length, 1); f.controller.retire();
});

test("background status reads preserve ongoing edits and cannot reset a field or its original definition", async () => {
  const f = fixture(); await f.controller.refresh(); let finish!: (value: HeadlessAppUserInputResult) => void;
  f.state.heldRead = new Promise(resolve => {finish = resolve;}); const refresh = f.controller.refresh(); await tick();
  assert(f.controller.setValue(f.question, "name", "Typing during a poll"));
  finish(success({kind: "pending", question: f.question})); assert(await refresh);
  assert.equal(entry(f).draft.name, "Typing during a poll"); assert.equal(f.state.announcements.length, 1); f.controller.retire();
});

test("replacement document or selected workspace retires private presentation without a backend Stop", async () => {
  for (const mode of ["document", "workspace", "method"] as const) {
    const f = fixture(); await f.controller.refresh(); f.controller.setValue(f.question, "name", "Private draft");
    if (mode === "document") f.state.current = false;
    if (mode === "workspace") f.state.selected = false;
    if (mode === "method") f.client.read = async () => {assert.fail("A replacement cannot run.");};
    assert.equal(await f.controller.refresh(), false); assert(f.controller.getSnapshot().retired);
    assert.deepEqual(f.controller.getSnapshot().entries, []); assert.equal(await f.controller.answer(f.question), false);
    assert.equal(f.state.sent.length + f.state.disposeCalls, 0);
  }
});

test("late reads cannot restore a retired draft or announce an expired question", async () => {
  for (const mode of ["retired", "expired"] as const) {
    const f = fixture(); let finish!: (value: HeadlessAppUserInputResult) => void;
    f.state.heldRead = new Promise(resolve => {finish = resolve;}); const refresh = f.controller.refresh(); await tick();
    if (mode === "retired") f.controller.retire(); else f.state.now = 5000;
    finish(success({kind: "pending", question: f.question})); await refresh;
    assert.equal(f.state.announcements.length, 0); assert.equal(f.controller.getSnapshot().pendingCount, 0);
    assert.equal(await f.controller.answer(f.question), false); f.controller.retire();
  }
});

test("a changed host or immutable question definition cannot be adopted", async () => {
  const f = fixture(); await f.controller.refresh(); f.state.listed = [{...f.question, title: "Changed title"}];
  assert.equal(await f.controller.refresh(), false); assert(entry(f).unavailable); assert.equal(entry(f).question.title, f.question.title);
  assert.equal(f.controller.setValue(f.question, "name", "Changed"), false); assert.equal(f.state.readCalls, 1);
  f.state.listed = []; f.state.host = randomUUID() as HeadlessHostIncarnationId;
  assert.equal(await f.controller.refresh(), false); assert(f.controller.getSnapshot().retired); assert.deepEqual(f.controller.getSnapshot().entries, []);
  assert.equal(f.state.sent.length, 0);
});

test("permission loss clears private drafts; repeated delivery failures produce one notice per outage", async () => {
  const f = fixture(); await f.controller.refresh(); f.controller.setValue(f.question, "name", "Private draft");
  f.state.listMode = "forbidden"; assert.equal(await f.controller.refresh(), false); assert.deepEqual(f.controller.getSnapshot().entries, []);
  assert.equal(f.controller.setValue(f.question, "name", "Not authorized"), false);
  f.state.listMode = "lost"; await f.controller.refresh(true); await f.controller.refresh(true);
  assert.deepEqual(f.state.notices, ["forbidden", "unavailable"]);
  f.state.listMode = "normal"; assert(await f.controller.refresh()); assert.equal(entry(f).draft.name, "");
  f.state.listMode = "lost"; await f.controller.refresh(); assert.deepEqual(f.state.notices, ["forbidden", "unavailable", "unavailable"]);
  f.controller.retire();
});

test("background discovery stays quiet before any question exists, while an explicit failed check reports guidance", async () => {
  const f = fixture(); f.state.listMode = "lost";
  assert.equal(await f.controller.refresh(), false); assert.equal(await f.controller.refresh(), false); assert.deepEqual(f.state.notices, []);
  assert.equal(await f.controller.refresh(true), false); assert.deepEqual(f.state.notices, ["unavailable"]); f.controller.retire();
});

test("a terminal read resolves unknown answer status without exposing values or resetting to pending", async () => {
  const f = fixture(); await f.controller.refresh(); f.controller.setValue(f.question, "name", "Retained answer");
  f.state.lostAnswer = true; await f.controller.answer(f.question); f.state.status = "answered"; await f.controller.refresh();
  assert.equal(entry(f).state, "answered"); assert.equal(entry(f).unconfirmed, false); assert.deepEqual(entry(f).draft, {});
  f.state.status = "pending"; assert.equal(await f.controller.refresh(), false); assert(entry(f).unavailable);
  assert.equal(entry(f).state, "answered"); assert.equal(await f.controller.answer(f.question), false);
  assert.equal(f.state.sent.length, 1); f.controller.retire();
});
