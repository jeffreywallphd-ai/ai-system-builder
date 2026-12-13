import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {getEventListeners} from "node:events";
import {HEADLESS_USER_INPUT_VERSION as version, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createHeadlessUserInputService} from "../headless-user-input.service";
import {createOriginalHeadlessUserInputWait as wait} from "../headless-user-input-wait";

function fixture(duration = 3000) {
  const state = {now: 1000, current: true, caller: true};
  const service = createHeadlessUserInputService({now: () => state.now, issueId: randomUUID});
  const owner = {key: {}, hostIncarnationId: randomUUID() as HeadlessHostIncarnationId, organizationId: createOrganizationId("wait-org"),
    principalId: "person.synthetic", workspaceId: createWorkspaceId("wait-workspace"), registeredClientId: randomUUID(),
    sessionId: randomUUID(), turnId: randomUUID(), deadline: state.now + duration, isCurrent: () => state.current};
  const turn = service.bind(owner)!;
  const proposal = {kind: "form", purpose: "configuration", title: "Name the new system",
    explanation: "This answer prepares a draft and grants no permission.", fields: [
      {id: "name", kind: "text", label: "System name", required: true, minLength: 1, maxLength: 80}]};
  const published = turn.publish(proposal); assert.equal(published.kind, "pending"); if (published.kind !== "pending") throw Error("Missing original question.");
  const abort = new AbortController(), control = {signal: abort.signal, isCurrent: () => state.caller};
  const options = {turn, target: published.question.target, deadline: owner.deadline, now: () => state.now, control};
  const answer = () => ({version, target: published.question.target, kind: "answer", values: [{fieldId: "name", value: "Research café 📄"}]} as const);
  return {state, service, owner, turn, proposal, question: published.question, abort, control, options, answer};
}
function observerFree(f: ReturnType<typeof fixture>) {
  assert.equal(getEventListeners(f.abort.signal, "abort").length, 0);
  const dispose = f.turn.observeChanges!(() => {}); assert.ok(dispose); dispose();
}

test("a pending actual owner wakes only after its valid record and cleans its own listener", async () => {
  const f = fixture(), original = wait(f.options); let resolved = false;
  void original.result.then(() => {resolved = true;}); await Promise.resolve();
  assert.equal(resolved, false); assert.equal(original.isSettled(), false);
  assert.equal(getEventListeners(f.abort.signal, "abort").length, 1);
  assert.equal(f.turn.observeChanges!(() => {}), undefined);
  assert.equal(f.turn.submit({...f.answer(), values: [{fieldId: "name", value: ""}]}).kind, "invalid");
  await Promise.resolve(); assert.equal(resolved, false);
  assert.equal(f.turn.submit(f.answer()).kind, "recorded");
  assert.deepEqual(await original.result, {kind: "resolved", answer: f.answer()});
  assert.equal(original.isSettled(), true); observerFree(f); f.service.close();
});

test("already-recorded answers need no observer, timer wait or new effect", async () => {
  const f = fixture(); f.turn.submit(f.answer()); const original = wait(f.options);
  assert.deepEqual(await original.result, {kind: "resolved", answer: f.answer()});
  assert.equal(original.isSettled(), true); observerFree(f);
  assert.equal(f.turn.submit(f.answer()).kind, "replayed"); f.service.close();
});

test("cancellation is recorded data and supplies no permission or backend control", async () => {
  const f = fixture(), original = wait(f.options), cancel = {version, target: f.question.target, kind: "cancel"} as const;
  f.turn.submit(cancel); assert.deepEqual(await original.result, {kind: "resolved", answer: cancel});
  assert.equal(original.isSettled(), true); observerFree(f);
  assert.deepEqual(Object.keys(original).sort(), ["isSettled", "result"]); f.service.close();
});

test("native signal cancellation ends only this local wait and never rewrites the question", async () => {
  for (const before of [false, true]) {
    const f = fixture(); if (before) f.abort.abort();
    const original = wait(f.options); if (!before) f.abort.abort();
    assert.deepEqual(await original.result, {kind: "unavailable"}); assert.equal(original.isSettled(), true);
    assert.deepEqual(f.turn.read(), {kind: "pending", question: f.question}); observerFree(f); f.service.close();
  }
});

test("the original deadline expires without polling or a replacement budget", async () => {
  const f = fixture(20), original = wait(f.options); f.state.now = f.owner.deadline;
  assert.deepEqual(await original.result, {kind: "unavailable"}); assert.equal(original.isSettled(), true);
  assert.equal(getEventListeners(f.abort.signal, "abort").length, 0); f.service.close();
});

test("supersession, withdrawal and close cannot resume an old pending request", async () => {
  for (const mode of ["supersede", "withdraw", "close"] as const) {
    const f = fixture(), original = wait(f.options);
    if (mode === "supersede") f.turn.publish({...f.proposal, title: "Name a different system"});
    if (mode === "withdraw") f.turn.withdraw();
    if (mode === "close") f.service.close();
    assert.deepEqual(await original.result, {kind: "unavailable"}, mode); assert.equal(original.isSettled(), true, mode);
    assert.equal(getEventListeners(f.abort.signal, "abort").length, 0);
    if (mode === "supersede") {assert.notDeepEqual(f.turn.read(), {kind: "pending", question: f.question}); observerFree(f);}
    f.service.close();
  }
});

test("current caller, exact target, original methods and monotonic clock remain pinned", async () => {
  for (const mode of ["caller", "target", "method", "clock"] as const) {
    const f = fixture(), target = {...f.question.target}, turn = {...f.turn}, options = {...f.options, target, turn};
    const original = wait(options);
    if (mode === "caller") f.state.caller = false;
    if (mode === "target") target.turnId = randomUUID();
    if (mode === "method") turn.readAnswer = () => {assert.fail("Replaced method must not run.");};
    if (mode === "clock") options.now = () => 999;
    f.turn.submit(f.answer()); assert.deepEqual(await original.result, {kind: "unavailable"}, mode);
    assert.equal(original.isSettled(), true); observerFree(f); f.service.close();
  }
});

test("unsupported legacy observation, forged signals and excessive deadlines stay unavailable", async () => {
  const f = fixture(), {observeChanges: _observe, ...legacy} = f.turn;
  for (const options of [{...f.options, turn: legacy}, {...f.options, deadline: f.owner.deadline + 1},
    {...f.options, deadline: 1000 + 180001}, {...f.options, control: {signal: {aborted: false} as AbortSignal, isCurrent: () => true}}]) {
    const original = wait(options); assert.deepEqual(await original.result, {kind: "unavailable"}); assert.equal(original.isSettled(), true);
  }
  observerFree(f); f.service.close();
});

test("active source fields are refused without invoking getters or proxy traps", async () => {
  const f = fixture(); let traps = 0;
  const active = Object.defineProperty({...f.options}, "target", {enumerable: true, get() {traps++; return f.question.target;}});
  const proxy = new Proxy({...f.question.target}, {ownKeys() {traps++; return [];}, getPrototypeOf() {traps++; return Object.prototype;}});
  for (const options of [active, {...f.options, target: proxy}]) {
    const original = wait(options); assert.deepEqual(await original.result, {kind: "unavailable"}); assert.equal(original.isSettled(), true);
  }
  assert.equal(traps, 0); observerFree(f); f.service.close();
});

test("an unresolved owner state cannot be replaced by a forged resolved result", async () => {
  const f = fixture(), turn = {...f.turn, readAnswer: () => ({kind: "resolved", answer: f.answer()} as const)};
  const original = wait({...f.options, turn}); assert.deepEqual(await original.result, {kind: "unavailable"});
  assert.equal(original.isSettled(), true); assert.deepEqual(f.turn.read(), {kind: "pending", question: f.question}); observerFree(f); f.service.close();
});

test("unknown observer cleanup cannot certify even the local invocation as settled", async () => {
  const f = fixture(), turn = {...f.turn, observeChanges(listener: () => void) {
    const dispose = f.turn.observeChanges!(listener)!;
    return () => {dispose(); throw Error("Lost observer cleanup acknowledgement.");};
  }};
  const original = wait({...f.options, turn}); f.turn.submit(f.answer());
  assert.deepEqual(await original.result, {kind: "unavailable"}); assert.equal(original.isSettled(), false);
  observerFree(f); f.service.close();
});

test("async source returns are drained and never become completion proof", async () => {
  const f = fixture(), turn = {...f.turn, readAnswer: (() => Promise.reject(Error("Unsupported async source."))) as unknown as typeof f.turn.readAnswer};
  const original = wait({...f.options, turn});
  assert.deepEqual(await original.result, {kind: "unavailable"}); assert.equal(original.isSettled(), false);
  observerFree(f); f.service.close();
});

test("a lost registration acknowledgement cannot prove the local observer was removed", async () => {
  const f = fixture(); let dispose: (() => void) | undefined;
  const turn = {...f.turn, observeChanges(listener: () => void) {
    dispose = f.turn.observeChanges!(listener); return undefined;
  }};
  const original = wait({...f.options, turn});
  assert.deepEqual(await original.result, {kind: "unavailable"}); assert.equal(original.isSettled(), false);
  assert.equal(f.turn.observeChanges!(() => {}), undefined);
  dispose!(); observerFree(f); f.service.close();
  assert.equal(original.isSettled(), false, "Later retirement cannot replace a missing original cleanup acknowledgement.");
});
