import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_EXTERNAL_INPUT_TEMPLATE_IDS, HEADLESS_EXTERNAL_QUESTION_RECORDS,
  HEADLESS_EXTERNAL_USER_INPUT_OPERATION, HEADLESS_USER_INPUT_VERSION, isHeadlessHostIncarnationId,
  readHeadlessAppUserInputRequest as appRequest, readHeadlessAppUserInputResult as appResult,
  readHeadlessExternalUserInputRequest as agentRequest, readHeadlessExternalUserInputResult as agentResult,
  readHeadlessUserInputQuestionPresentation, readManagedAppUserInputEnvelope,
  readDesktopCurrentQuestionsRequest, readHeadlessAppQuestionSnapshot, DESKTOP_CURRENT_QUESTIONS_CHANNEL,
  type HeadlessExternalUserInputRequest, type HeadlessUserInputQuestion, type HeadlessUserInputTarget} from "..";

const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
const workspaceId = createWorkspaceId("external-question-contract");
const target: HeadlessUserInputTarget = {hostIncarnationId: host, workspaceId, clientId: randomUUID(),
  sessionId: randomUUID(), turnId: randomUUID(), requestId: randomUUID(), revision: 1};
const requestKey = randomUUID();
const question: HeadlessUserInputQuestion = {version: HEADLESS_USER_INPUT_VERSION, target, kind: "form", purpose: "configuration",
  title: "Name the system", explanation: "Enter an ordinary display name", expiresAt: 1000,
  fields: [{id: "name", label: "Name", kind: "text", required: true, minLength: 1, maxLength: 40}]};
const answer = {version: HEADLESS_USER_INPUT_VERSION, target, kind: "answer", values: [{fieldId: "name", value: "Example"}]} as const;
const request = (input: unknown) => ({version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION, input});
const begin = request({action: "begin", hostIncarnationId: host, workspaceId, requestKey, templateId: "system-details"});
const prepare = request({action: "prepare", hostIncarnationId: host, workspaceId, idempotencyKey: randomUUID(), templateId: "system-details"});
const status = request({action: "status", hostIncarnationId: host, workspaceId, requestKey});
const read = request({action: "read", target});
const submit = request({action: "answer", answer});
const consume = request({action: "result", target});
const list = request({action: "list", hostIncarnationId: host, workspaceId});
const success = (value: unknown) => ({ok: true, version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION, value});

test("Desktop current-question discovery takes only a workspace and correlates bounded ordinary list data", () => {
  assert.equal(DESKTOP_CURRENT_QUESTIONS_CHANNEL, "aisb:headless:user-input:current");
  assert.deepEqual(readDesktopCurrentQuestionsRequest({workspaceId}), {workspaceId});
  for (const raw of [{}, {workspaceId, hostIncarnationId: host}, {workspaceId, operation: "approve"}, {workspaceId: ""}])
    assert.equal(readDesktopCurrentQuestionsRequest(raw), undefined);
  const raw = {version: HEADLESS_CONTRACT_VERSION, hostIncarnationId: host, workspaceId, result: success({kind: "questions", questions: [question]})};
  const parsed = readHeadlessAppQuestionSnapshot(raw, workspaceId); assert(parsed?.result.ok);
  assert.equal(parsed.hostIncarnationId, host); assert(Object.isFrozen(parsed)); assert.equal(parsed.result.value.kind, "questions");
  assert.deepEqual(readHeadlessAppQuestionSnapshot({...raw, result: success({kind: "questions", questions: []})}, workspaceId)?.result,
    success({kind: "questions", questions: []}));
  for (const bad of [{...raw, version: "other"}, {...raw, hostIncarnationId: randomUUID()}, {...raw, workspaceId: "other"},
    {...raw, credential: "unexpected"}, {...raw, result: success({kind: "resolved", answer})},
    {...raw, result: success({kind: "questions", questions: Array.from({length: 9}, () => question)})}])
    assert.equal(readHeadlessAppQuestionSnapshot(bad, workspaceId), undefined);
  assert.equal(readHeadlessAppQuestionSnapshot(raw, createWorkspaceId("other")), undefined);
});

test("Desktop current-question snapshots do not execute accessors or expose answer values", () => {
  let reads = 0;
  const request = Object.defineProperty({}, "workspaceId", {enumerable: true, get() {reads++; return workspaceId;}});
  assert.equal(readDesktopCurrentQuestionsRequest(request), undefined);
  const snapshot = Object.defineProperty({version: HEADLESS_CONTRACT_VERSION, hostIncarnationId: host, workspaceId}, "result",
    {enumerable: true, get() {reads++; return success({kind: "questions", questions: [question]});}});
  assert.equal(readHeadlessAppQuestionSnapshot(snapshot, workspaceId), undefined); assert.equal(reads, 0);
  assert.equal(readHeadlessAppQuestionSnapshot({version: HEADLESS_CONTRACT_VERSION, hostIncarnationId: host, workspaceId,
    result: success({kind: "questions", questions: [{...question, values: answer.values}]})}, workspaceId), undefined);
});

test("Managed app envelopes bind only ordinary question actions to the exact original document workspace", () => {
  const document = {hostIncarnationId: host, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()};
  for (const raw of [list, read, submit]) assert.deepEqual(readManagedAppUserInputEnvelope({document, request: raw}), {document, request: raw});
  for (const raw of [prepare, begin, status, consume]) assert.equal(readManagedAppUserInputEnvelope({document, request: raw}), undefined);
  assert.equal(readManagedAppUserInputEnvelope({document: {...document, workspaceId: createWorkspaceId("foreign")}, request: read}), undefined);
  assert.equal(readManagedAppUserInputEnvelope({document: {...document, hostIncarnationId: randomUUID()}, request: read}), undefined);
  assert.equal(readManagedAppUserInputEnvelope({document, request: list, proof: "extra"}), undefined);
});

test("fixed ordinary template and action vocabulary is detached from permission and executor selection", () => {
  for (const raw of [prepare, begin, status, read, submit, consume]) assert.deepEqual(agentRequest(raw), raw);
  for (const templateId of HEADLESS_EXTERNAL_INPUT_TEMPLATE_IDS) {
    assert(agentRequest(request({...begin.input as object, templateId})));
  }
  for (const templateId of ["approval", "run", "arbitrary-executor", "", "workspace "]) {
    assert.equal(agentRequest(request({...begin.input as object, templateId})), undefined);
  }
  for (const action of ["approve", "decide", "stop", "restart", "list"]) assert.equal(agentRequest(request({action, target})), undefined);
  assert.equal(agentRequest({...begin, approved: true}), undefined);
  assert.equal(agentRequest(request({...begin.input as object, approved: true})), undefined);
  assert.equal(agentRequest({...begin, version: HEADLESS_USER_INPUT_VERSION}), undefined);
  assert.equal(agentRequest({...begin, operation: "systems.execute"}), undefined);
});

test("app documents only list, read or answer existing questions; no agent result/start or original-owner reconstruction", () => {
  for (const raw of [list, read, submit]) assert.deepEqual(appRequest(raw), raw);
  for (const raw of [prepare, begin, status, consume]) assert.equal(appRequest(raw), undefined);
  assert.equal(appRequest(request({...list.input as object, clientId: target.clientId})), undefined);
  assert.equal(appRequest(request({...list.input as object, principalId: "someone"})), undefined);
  assert.equal(appRequest(request({...list.input as object, requestKey})), undefined);
  assert.equal(appRequest(request({action: "read", target, source: {}})), undefined);
});

test("passive preparation returns only a host-issued locator, immutable scope and original deadline", () => {
  const value = {kind: "prepared", hostIncarnationId: host, workspaceId, clientId: target.clientId,
    requestKey, templateId: "system-details", expiresAt: 1000};
  assert.deepEqual(agentResult(success(value), prepare, target.clientId), success(value));
  assert.equal(appResult(success(value), read), undefined);
  for (const change of [{hostIncarnationId: randomUUID()}, {workspaceId: createWorkspaceId("foreign")},
    {clientId: "bad"}, {requestKey: "selected-source"}, {templateId: "sources"}, {expiresAt: 0},
    {expiresAt: 1.5}, {expiresAt: Infinity}, {grant: true}, {source: {}}]) {
    assert.equal(agentResult(success({...value, ...change}), prepare, target.clientId), undefined);
  }
  assert.equal(agentResult(success(value), prepare, randomUUID()), undefined);
  assert.equal(agentRequest(request({...prepare.input as object, requestKey})), undefined);
  assert.equal(agentRequest(request({...begin.input as object, idempotencyKey: randomUUID()})), undefined);
});

test("begin/status correlations and full original targets survive bounded round trips", () => {
  for (const original of [begin, status]) {
    const raw = success({kind: "pending", requestKey, question});
    assert.deepEqual(agentResult(raw, original, target.clientId), raw);
    assert.equal(agentResult(success({kind: "pending", requestKey: randomUUID(), question}), original, target.clientId), undefined);
    assert.equal(agentResult(raw, original, randomUUID()), undefined);
    for (const change of [{hostIncarnationId: randomUUID()}, {workspaceId: createWorkspaceId("other-workspace")}]) {
      assert.equal(agentResult(success({kind: "pending", requestKey, question: {...question, target: {...target, ...change}}}), original), undefined);
    }
    assert.equal(agentResult(success({kind: "pending", question}), original), undefined);
  }
  for (const kind of ["pending", "answered", "cancelled"]) {
    const raw = success({kind, question});
    assert.deepEqual(agentResult(raw, read, target.clientId), raw); assert.deepEqual(appResult(raw, read), raw);
    assert.equal(agentResult(success({kind, question, requestKey}), read), undefined);
  }
  for (const key of ["clientId", "sessionId", "turnId", "requestId"] as const) {
    assert.equal(agentResult(success({kind: "pending", question: {...question, target: {...target, [key]: randomUUID()}}}), read), undefined);
  }
  assert.equal(agentResult(success({kind: "pending", question: {...question, target: {...target, revision: 2}}}), read), undefined);
});

test("public question and acknowledgement replies never carry private answers", () => {
  const acknowledgement = success({kind: "acknowledged", receipt: {kind: "recorded", target, status: "answered"}});
  assert.deepEqual(agentResult(acknowledgement, submit, target.clientId), acknowledgement);
  assert.deepEqual(appResult(acknowledgement, submit), acknowledgement);
  assert.equal(agentResult(success({...acknowledgement.value as object, answer}), submit), undefined);
  assert.equal(agentResult(success({kind: "resolved", answer}), read), undefined);
  assert.equal(agentResult(success({kind: "resolved", answer}), submit), undefined);
  assert.equal(appResult(success({kind: "resolved", answer}), consume), undefined);
  assert.equal(appResult(success({kind: "resolved", answer}), read), undefined);
  assert.equal(agentResult(success({kind: "pending", question, answer}), read), undefined);
  assert.equal(agentResult(success({kind: "acknowledged", receipt: {kind: "recorded", target, status: "cancelled"}}), submit), undefined);
  const cancellation = request({action: "answer", answer: {version: HEADLESS_USER_INPUT_VERSION, target, kind: "cancel"}});
  const cancelled = success({kind: "acknowledged", receipt: {kind: "replayed", target, status: "cancelled"}});
  assert.deepEqual(agentResult(cancelled, cancellation), cancelled);
  assert.equal(agentResult(acknowledgement, cancellation), undefined);
});

test("only the explicit original result action can receive bounded ordinary candidate values", () => {
  const waiting = success({kind: "waiting", target}), resolved = success({kind: "resolved", answer});
  assert.deepEqual(agentResult(waiting, consume, target.clientId), waiting);
  assert.deepEqual(agentResult(resolved, consume, target.clientId), resolved);
  assert.equal(agentResult(resolved, consume, randomUUID()), undefined);
  assert.equal(agentResult(success({kind: "resolved", answer: {...answer, target: {...target, revision: 2}}}), consume), undefined);
  assert.equal(agentResult(success({kind: "resolved", answer, permission: true}), consume), undefined);
  assert.equal(agentResult(success({kind: "resolved", answer: {...answer, humanVerified: true}}), consume), undefined);
  assert.equal(agentResult(success({kind: "waiting", target, answer}), consume), undefined);
  const boolZero = {...answer, values: [{fieldId: "boolean", value: false}, {fieldId: "number", value: 0}]};
  assert.deepEqual(agentResult(success({kind: "resolved", answer: boolZero}), consume)?.ok, true);
  // Transport syntax is deliberately not field/schema validation or current authorization.
  const syntax = request({action: "answer", answer: boolZero});
  assert(agentRequest(syntax));
});

test("app lists are bounded exact-scope current-form syntax, without answer data or permission references", () => {
  const forms = Array.from({length: HEADLESS_EXTERNAL_QUESTION_RECORDS}, () => ({...question, target: {...target, requestId: randomUUID()}}));
  const raw = success({kind: "questions", questions: forms});
  assert.deepEqual(appResult(raw, list), raw); assert.equal(agentResult(raw, list), undefined);
  assert.deepEqual(appResult(success({kind: "questions", questions: []}), list), success({kind: "questions", questions: []}));
  for (const questions of [[question, question], [...forms, question], [{...question, target: {...target, hostIncarnationId: randomUUID()}}],
    [{...question, target: {...target, workspaceId: createWorkspaceId("foreign")}}]]) {
    assert.equal(appResult(success({kind: "questions", questions}), list), undefined);
  }
  assert.equal(appResult(success({kind: "questions", questions: forms, answer}), list), undefined);
  const reference = {version: question.version, target, title: question.title, explanation: question.explanation,
    expiresAt: question.expiresAt, kind: "approval-reference",
    reference: {kind: "plan-review", fingerprint: "a".repeat(64), revision: 1}};
  assert.equal(readHeadlessUserInputQuestionPresentation(reference)?.kind, "approval-reference");
  assert.equal(appResult(success({kind: "questions", questions: [reference]}), list), undefined);
  assert.equal(agentResult(success({kind: "pending", question: reference}), read), undefined);
});

test("failure vocabulary is finite and contains no private details or successful payload", () => {
  for (const code of ["headless.invalid-request", "headless.host-changed", "headless.forbidden", "headless.not-found", "headless.stale", "headless.unavailable", "headless.busy"]) {
    assert.deepEqual(agentResult({ok: false, code}, begin), {ok: false, code});
    assert.deepEqual(appResult({ok: false, code}, list), {ok: false, code});
    assert.equal(agentResult({ok: false, code, message: "private"}, begin), undefined);
    assert.equal(appResult({ok: false, code, answer}, list), undefined);
  }
  assert.equal(agentResult({ok: false, code: "private-error"}, begin), undefined);
  assert.equal(agentResult({...success({kind: "pending", requestKey, question}), version: "other"}, begin), undefined);
  assert.equal(agentResult({...success({kind: "pending", requestKey, question}), operation: "models.execute"}, begin), undefined);
});

test("malformed IDs, unknown data, dangerous object shapes and byte bounds refuse without accessors", () => {
  let getters = 0;
  const accessor = Object.defineProperty({}, "version", {enumerable: true, get() {getters++; return HEADLESS_CONTRACT_VERSION;}});
  const cycle: Record<string, unknown> = {}; cycle.self = cycle;
  for (const bad of [null, [], "{}", accessor, cycle, new Date(), {...begin, extra: true},
    request({...begin.input as object, requestKey: "selected-owner"}), request({...begin.input as object, workspaceId: ""}),
    request({...begin.input as object, hostIncarnationId: "wrong"}), request({...begin.input as object, requestKey: "x".repeat(8192)}),
    request({action: "answer", answer: {...answer, values: [{fieldId: "name", value: "hf_" + "x".repeat(24)}]}}),
    JSON.parse('{"version":"aisb-headless-v1","operation":"questions.interact","input":{"__proto__":{}}}')]) {
    assert.equal(agentRequest(bad), undefined); assert.equal(appRequest(bad), undefined);
  }
  const tooLarge = {...answer, values: Array.from({length: 5}, (_, index) => ({fieldId: `field-${index}`, value: "x".repeat(1024)}))};
  assert.equal(agentRequest(request({action: "answer", answer: tooLarge})), undefined);
  assert.equal(agentResult(success({kind: "resolved", answer: tooLarge}), consume), undefined);
  assert.equal(getters, 0);
});

test("accepted DTOs are detached and frozen, with no source key, native owner or grant added", () => {
  const mutable = structuredClone(begin), parsed = agentRequest(mutable); assert(parsed);
  assert(Object.isFrozen(parsed)); assert(Object.isFrozen(parsed.input));
  (mutable.input as {templateId: string}).templateId = "sources";
  assert.equal((parsed.input as {templateId: string}).templateId, "system-details");
  const response = agentResult(success({kind: "resolved", answer}), consume); assert(response?.ok);
  if (response.value.kind === "resolved" && response.value.answer.kind === "answer") {
    assert(Object.isFrozen(response.value.answer.values)); assert(Object.isFrozen(response.value.answer.values[0]));
  }
  assert(!JSON.stringify(response).includes("isCurrent")); assert(!JSON.stringify(response).includes("permission"));
  const typed: HeadlessExternalUserInputRequest | undefined = agentRequest(begin); assert(typed);
});
