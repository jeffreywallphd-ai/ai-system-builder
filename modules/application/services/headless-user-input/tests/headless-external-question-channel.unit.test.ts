import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation,
  HEADLESS_USER_INPUT_VERSION, isHeadlessHostIncarnationId, type HeadlessExternalUserInputRequest,
  type HeadlessHostIncarnationId, type HeadlessAppUserInputRequest, type HeadlessUserInputQuestion, type HeadlessUserInputAnswer} from "../../../../contracts/headless";
import type {HeadlessExternalQuestionCaller, HeadlessAppQuestionCaller, HeadlessExternalQuestionSource,
  HeadlessExternalQuestionSourceFactory, HeadlessUserInputOwner} from "../../../ports/headless-user-input";
import {createHeadlessUserInputService} from "../headless-user-input.service";
import {createOriginalHeadlessUserInputWait} from "../headless-user-input-wait";
import {createHeadlessExternalQuestionChannel, captureExternalQuestionPublication} from "../headless-external-question-channel";

function fixture(t: TestContext, options: {throwAfterAnswer?: boolean; mutableSource?: boolean;
  readMode?: "empty" | "unavailable" | "malformed"; proxyPreparation?: boolean} = {}) {
  let now = 1000, registered = true, requestLive = true, allowed = true, appLive = true, allowResult = true;
  let factoryCalls = 0, submitCalls = 0, throwAfterAnswer = options.throwAfterAnswer === true;
  let onClock: (() => void) | undefined, preparationTraps = 0;
  const generatedHost = randomUUID(); assert(isHeadlessHostIncarnationId(generatedHost));
  const host: HeadlessHostIncarnationId = generatedHost;
  const scope = {hostIncarnationId: host, organizationId: createOrganizationId("question-service-org"),
    principalId: "synthetic-principal", workspaceId: createWorkspaceId("question-service-workspace"), registeredClientId: randomUUID()};
  const store = createHeadlessUserInputService({now: () => now, issueId: randomUUID});
  const native: {owner: HeadlessUserInputOwner; signal: AbortSignal; source: HeadlessExternalQuestionSource;
    wait: ReturnType<typeof createOriginalHeadlessUserInputWait>}[] = [];
  const factory: HeadlessExternalQuestionSourceFactory = {async prepare(owner, _template, control) {
    factoryCalls++;
    const turn = store.bind(owner); assert(turn);
    const published = turn.publish({kind: "form", purpose: "configuration", title: "Name the system",
      explanation: "Choose an ordinary name", fields: [{id: "name", kind: "text", label: "Name", required: true, minLength: 1, maxLength: 40}]});
    assert("question" in published);
    const wait = createOriginalHeadlessUserInputWait({turn, target: published.question.target, deadline: owner.deadline, now: () => now, control});
    let completed: Awaited<typeof wait.result> | undefined;
    void wait.result.then(value => {completed = value;});
    const source: HeadlessExternalQuestionSource = {
      read: () => options.readMode === "malformed" ? {kind: "pending"} as never : options.readMode ? {kind: options.readMode} : turn.read(),
      submit(answer) {
        submitCalls++; const receipt = turn.submit(answer);
        if (throwAfterAnswer) {throwAfterAnswer = false; throw new Error("Private diagnostic only");}
        return receipt;
      },
      result: () => completed && wait.isSettled() && allowResult ? completed : {kind: "pending"},
      withdraw: () => turn.withdraw(),
    };
    native.push({owner, signal: control.signal, source, wait});
    const prepared = {kind: "prepared" as const, source: options.mutableSource ? source : Object.freeze(source)};
    return options.proxyPreparation ? new Proxy(prepared, {ownKeys() {preparationTraps++; throw Error("Private trap.");},
      getPrototypeOf() {preparationTraps++; throw Error("Private trap.");}}) : prepared;
  }};
  const channel = createHeadlessExternalQuestionChannel({hostIncarnationId: host, factory, now: () => {onClock?.(); return now;},
    issueId: randomUUID, maximumTurnDurationMs: 60_000, isCurrent: () => true});
  const caller = (): HeadlessExternalQuestionCaller => ({...scope, isCurrent: () => registered,
    isRequestCurrent: () => requestLive, async authorize() {return allowed;}});
  const app = (): HeadlessAppQuestionCaller => ({hostIncarnationId: host, organizationId: scope.organizationId,
    principalId: scope.principalId, workspaceId: scope.workspaceId, key: {}, isCurrent: () => appLive,
    async authorize() {return allowed;}});
  const request = (input: HeadlessExternalUserInputRequest["input"]): HeadlessExternalUserInputRequest => ({version, operation, input});
  const prepare = (idempotencyKey = randomUUID()) => request({action: "prepare", hostIncarnationId: host,
    workspaceId: scope.workspaceId, templateId: "system-details", idempotencyKey});
  async function begin(originalCaller = caller(), preparedRequest = prepare()) {
    const reserved = await channel.execute(preparedRequest, originalCaller);
    assert(reserved.result.ok && reserved.result.value.kind === "prepared");
    const reservation = reserved.result.value;
    const beginRequest = request({action: "begin", hostIncarnationId: host, workspaceId: scope.workspaceId,
      requestKey: reservation.requestKey, templateId: "system-details"});
    const pending = await channel.execute(beginRequest, originalCaller);
    assert(pending.result.ok && pending.result.value.kind === "pending");
    return {reservation, beginRequest, pending, question: pending.result.value.question, preparedRequest};
  }
  t.after(async () => {
    channel.close(); await Promise.all(native.map(row => row.wait.result));
    assert(native.every(row => row.wait.isSettled()), "Only actual local question timers/observers, never native worker proof");
    store.close();
  });
  return {channel, caller, app, request, prepare, begin, scope, host, native, factory,
    counts: () => ({factoryCalls, submitCalls, preparationTraps}),
    setClockHook: (hook: (() => void) | undefined) => {onClock = hook;},
    setNow: (value: number) => {now = value;}, deny: () => {allowed = false;},
    revoke: () => {registered = false;}, closeReply: () => {requestLive = false;},
    freshReply: () => {requestLive = true;}, closeApp: () => {appLive = false;},
    holdResult: () => {allowResult = false;}, releaseResult: () => {allowResult = true;}};
}
const answerFor = (question: HeadlessUserInputQuestion, value = "Example"): HeadlessUserInputAnswer => ({
  version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "answer", values: [{fieldId: "name", value}],
});

test("passive preparation is idempotent, creates no executor, and cannot mint a caller-selected original key", async t => {
  const f = fixture(t), request = f.prepare(), caller = f.caller();
  const first = await f.channel.execute(request, caller), second = await f.channel.execute(request, f.caller());
  assert(first.result.ok && first.result.value.kind === "prepared");
  assert.deepEqual(second.result, first.result); assert.equal(f.counts().factoryCalls, 0);
  assert.notEqual(first.result.value.requestKey, request.input.action === "prepare" && request.input.idempotencyKey);
  const unknown = f.request({action: "begin", hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
    requestKey: randomUUID(), templateId: "system-details"});
  assert.deepEqual((await f.channel.execute(unknown, f.caller())).result, {ok: false, code: "headless.not-found"});
  assert.equal(f.counts().factoryCalls, 0);
  assert(first.canPublish()); f.closeReply(); assert(!first.canPublish());
});

test("a closed HTTP reply does not end the original question, change its signal, or reset its deadline", async t => {
  const f = fixture(t); let originalReplyLive = true;
  const originalCaller = {...f.caller(), isRequestCurrent: () => originalReplyLive};
  const {question, reservation} = await f.begin(originalCaller);
  const native = f.native[0], deadline = native.owner.deadline, signal = native.signal;
  originalReplyLive = false;
  assert(native.owner.isCurrent()); assert(!signal.aborted);
  assert(!originalCaller.isRequestCurrent());
  const status = f.request({action: "status", hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, requestKey: reservation.requestKey});
  const recovered = await f.channel.execute(status, f.caller());
  assert(recovered.result.ok && recovered.result.value.kind === "pending");
  assert.deepEqual(recovered.result.value.question, question); assert.equal(f.native[0].signal, signal);
  assert.equal(native.owner.deadline, deadline); assert.equal(f.counts().factoryCalls, 1);
});

test("the app answers the same original question without a provider key; only original result consumption receives values", async t => {
  const f = fixture(t), {question} = await f.begin();
  const listing: HeadlessAppUserInputRequest = {version, operation, input: {action: "list", hostIncarnationId: f.host, workspaceId: f.scope.workspaceId}};
  const listed = await f.channel.executeApp(listing, f.app());
  assert(listed.result.ok && listed.result.value.kind === "questions"); assert.deepEqual(listed.result.value.questions, [question]);
  const submit = f.request({action: "answer", answer: answerFor(question)});
  f.holdResult();
  const receipt = await f.channel.executeApp(submit as HeadlessAppUserInputRequest, f.app());
  assert(receipt.result.ok && receipt.result.value.kind === "acknowledged");
  assert(!JSON.stringify(receipt.result).includes('"values"'));
  const consume = f.request({action: "result", target: question.target});
  assert.deepEqual((await f.channel.execute(consume, f.caller())).result, {ok: true, version, operation, value: {kind: "waiting", target: question.target}});
  f.releaseResult(); await f.native[0].wait.result; await Promise.resolve();
  const completed = await f.channel.execute(consume, f.caller());
  assert(completed.result.ok && completed.result.value.kind === "resolved");
  assert.deepEqual(completed.result.value.answer, answerFor(question)); assert.equal(f.counts().factoryCalls, 1);
  assert.deepEqual((await f.channel.executeApp(consume as HeadlessAppUserInputRequest, f.app())).result, {ok: false, code: "headless.invalid-request"});
});

test("exact answer replay stays with the owner; a conflicting answer cannot poison the original replay", async t => {
  const f = fixture(t), {question} = await f.begin(), submit = f.request({action: "answer", answer: answerFor(question)});
  const first = await f.channel.execute(submit, f.caller()); assert(first.result.ok && first.result.value.kind === "acknowledged");
  assert.equal(first.result.value.receipt.kind, "recorded");
  const conflict = await f.channel.execute(f.request({action: "answer", answer: answerFor(question, "Different")}), f.caller());
  assert.deepEqual(conflict.result, {ok: false, code: "headless.stale"});
  const replay = await f.channel.execute(submit, f.caller()); assert(replay.result.ok && replay.result.value.kind === "acknowledged");
  assert.equal(replay.result.value.receipt.kind, "replayed"); assert.equal(f.counts().factoryCalls, 1);
});

test("an uncertain ordinary acknowledgement allows only exact original-owner replay, with no new invocation", async t => {
  const f = fixture(t, {throwAfterAnswer: true}), {question} = await f.begin(), submit = f.request({action: "answer", answer: answerFor(question)});
  assert.deepEqual((await f.channel.execute(submit, f.caller())).result, {ok: false, code: "headless.unavailable"});
  const calls = f.counts().submitCalls;
  assert.deepEqual((await f.channel.execute(f.request({action: "answer", answer: answerFor(question, "Replacement")}), f.caller())).result, {ok: false, code: "headless.stale"});
  assert.equal(f.counts().submitCalls, calls);
  const replay = await f.channel.execute(submit, f.caller()); assert(replay.result.ok && replay.result.value.kind === "acknowledged");
  assert.equal(replay.result.value.receipt.kind, "replayed"); assert.equal(f.counts().factoryCalls, 1);
});

test("foreign client/principal/workspace and unapproved field data never reach the original submitter", async t => {
  const f = fixture(t), {question, reservation} = await f.begin();
  const status = f.request({action: "status", hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, requestKey: reservation.requestKey});
  for (const change of [{registeredClientId: randomUUID()}, {principalId: "another-principal"}, {organizationId: createOrganizationId("another-org")},
    {workspaceId: createWorkspaceId("another-workspace")}]) {
    assert.deepEqual((await f.channel.execute(status, {...f.caller(), ...change})).result, {ok: false, code: "headless.not-found"});
  }
  for (const value of ["", " ", "x".repeat(41), "hf_" + "x".repeat(24)]) {
    assert.deepEqual((await f.channel.execute(f.request({action: "answer", answer: answerFor(question, value)}), f.caller())).result, {ok: false, code: "headless.invalid-request"});
  }
  const foreignApp = {...f.app(), principalId: "another-principal"};
  const read: HeadlessAppUserInputRequest = {version, operation, input: {action: "read", target: question.target}};
  assert.deepEqual((await f.channel.executeApp(read, foreignApp)).result, {ok: false, code: "headless.not-found"});
  assert.equal(f.counts().submitCalls, 0); assert.equal(f.counts().factoryCalls, 1);
});

test("expired keys cannot reconstruct their owner; fresh explicit preparation has a different key and native signal", async t => {
  const f = fixture(t), {reservation, beginRequest} = await f.begin(), old = f.native[0];
  f.setNow(reservation.expiresAt);
  assert.deepEqual((await f.channel.execute(beginRequest, f.caller())).result, {ok: false, code: "headless.not-found"});
  await old.wait.result; assert(old.signal.aborted); assert(old.wait.isSettled());
  const fresh = await f.begin(); assert.notEqual(fresh.reservation.requestKey, reservation.requestKey);
  assert.notEqual(f.native[1].signal, old.signal); assert.notEqual(f.native[1].owner.key, old.owner.key);
  assert.equal(f.counts().factoryCalls, 2);
  assert.deepEqual((await f.channel.execute(beginRequest, f.caller())).result, {ok: false, code: "headless.not-found"});
});

test("bounded passive reservations refuse extra capacity and reuse only expired non-authorizing slots", async t => {
  const f = fixture(t);
  for (let index = 0; index < 8; index++) assert((await f.channel.execute(f.prepare(), f.caller())).result.ok);
  assert.deepEqual((await f.channel.execute(f.prepare(), f.caller())).result, {ok: false, code: "headless.busy"});
  assert.equal(f.counts().factoryCalls, 0);
  f.setNow(61_000); assert((await f.channel.execute(f.prepare(), f.caller())).result.ok);
  assert.equal(f.counts().factoryCalls, 0);
});

test("late app-list and question deliveries fence original registration, app document and source identity", async t => {
  const f = fixture(t, {mutableSource: true}), {question} = await f.begin();
  const list: HeadlessAppUserInputRequest = {version, operation, input: {action: "list", hostIncarnationId: f.host, workspaceId: f.scope.workspaceId}};
  const listed = await f.channel.executeApp(list, f.app()); assert(listed.canPublish());
  f.revoke(); assert(!listed.canPublish());
  assert(!(await f.channel.execute(f.request({action: "read", target: question.target}), f.caller())).result.ok);
});

test("Node ingress and current authorization refuse active data and changed callbacks without executing traps", async t => {
  const f = fixture(t); let traps = 0;
  const proxy = new Proxy({}, {getPrototypeOf() {traps++; throw new Error("private");}, ownKeys() {traps++; return [];}});
  const getter = Object.defineProperty({}, "authorize", {enumerable: true, get() {traps++; return async () => true;}});
  for (const raw of [proxy, {version, operation, input: proxy}]) {
    assert(!(await f.channel.execute(raw as HeadlessExternalUserInputRequest, f.caller())).result.ok);
  }
  assert(!(await f.channel.execute(f.prepare(), getter as HeadlessExternalQuestionCaller)).result.ok);
  assert.equal(traps, 0); assert.equal(f.counts().factoryCalls, 0);
  f.deny(); assert.deepEqual((await f.channel.execute(f.prepare(), f.caller())).result, {ok: false, code: "headless.forbidden"});
  f.channel.close(); assert(!(await f.channel.execute(f.prepare(), f.caller())).result.ok);
});

test("final-clock publication cannot outlive the actual app document or short registered request", async t => {
  for (const app of [false, true]) {
    const f = fixture(t), {question} = await f.begin();
    const request = {version, operation, input: {action: "read", target: question.target}} as const;
    const publication = app ? await f.channel.executeApp(request, f.app()) : await f.channel.execute(request, f.caller());
    assert(publication.canPublish()); let clocks = 0;
    f.setClockHook(() => {if (++clocks === 2) (app ? f.closeApp : f.closeReply)();});
    assert.equal(publication.canPublish(), false, "The last clock callback cannot preserve retired delivery authority.");
    f.setClockHook(undefined);
  }
});

test("clock reentry before app submission never borrows the external owner's still-live authority", async t => {
  let exercisedBeforeSubmit = 0;
  for (let retireAt = 1; retireAt <= 24; retireAt++) {
    const f = fixture(t), {question} = await f.begin(); let clocks = 0, submitsAtRetirement: number | undefined;
    f.setClockHook(() => {if (++clocks === retireAt) {submitsAtRetirement = f.counts().submitCalls; f.closeApp();}});
    await f.channel.executeApp({version, operation, input: {action: "answer", answer: answerFor(question)}}, f.app());
    if (submitsAtRetirement === 0) {exercisedBeforeSubmit++; assert.equal(f.counts().submitCalls, 0);}
    f.setClockHook(undefined);
  }
  assert(exercisedBeforeSubmit > 5, "Exercise multiple distinct original policy/read/validation boundaries.");
});

test("only known empty preparation is loading; malformed, unavailable and active preparation results fail closed", async t => {
  for (const mode of ["empty", "unavailable", "malformed", "proxy"] as const) {
    const f = fixture(t, mode === "proxy" ? {proxyPreparation: true} : {readMode: mode});
    const prepared = await f.channel.execute(f.prepare(), f.caller()); assert(prepared.result.ok && prepared.result.value.kind === "prepared");
    const result = await f.channel.execute(f.request({action: "begin", hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      templateId: "system-details", requestKey: prepared.result.value.requestKey}), f.caller());
    assert(!result.result.ok);
    if (!result.result.ok) assert.equal(result.result.code === "headless.busy", mode === "empty");
    assert.equal(f.counts().preparationTraps, 0);
  }
});

test("publication capture rejects active containers, values and callbacks before reflection or conversion", () => {
  let traps = 0;
  const proxy = new Proxy({}, {ownKeys() {traps++; return [];}, getPrototypeOf() {traps++; return Object.prototype;}});
  const active = Object.defineProperty({}, "result", {enumerable: true, get() {traps++; return {};}});
  const callback = new Proxy(() => true, {apply() {traps++; return true;}});
  for (const raw of [proxy, active, {result: proxy, canPublish: () => true}, {result: {}, canPublish: callback},
    {result: {}, canPublish: () => true, extra: "unsupported"}]) assert.equal(captureExternalQuestionPublication(raw), undefined);
  assert.equal(traps, 0);
});

test("publication capture keeps detached data, original receiver and strict synchronous currentness", async () => {
  const body = {ok: false, code: "headless.not-found"}, source = {result: body, canPublish() {assert.equal(this, source); return true;}};
  const captured = captureExternalQuestionPublication(source)!; assert(captured); assert(captured.canPublish());
  body.code = "headless.stale"; assert.deepEqual(captured.result, {ok: false, code: "headless.not-found"});
  source.canPublish = () => true; assert(!captured.canPublish());
  for (const value of [1, "true", {then() {assert.fail("Do not assimilate foreign thenables.");}}, Promise.resolve(true), Promise.reject(Error("Synthetic rejected fence."))]) {
    const publication = captureExternalQuestionPublication({result: {}, canPublish: () => value}); assert(publication); assert(!publication.canPublish());
  }
  await new Promise<void>(resolve => setImmediate(resolve));
});
