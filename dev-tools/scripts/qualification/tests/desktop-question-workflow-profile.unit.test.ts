import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {SdkError, SdkErrorCode} from "@modelcontextprotocol/client";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, HEADLESS_USER_INPUT_VERSION,
  type HeadlessHostIncarnationId, type HeadlessUserInputTarget} from "../../../../modules/contracts/headless";
import {readDesktopQuestionHandoff, readDesktopQuestionResolution, readDesktopQuestionDenial, desktopQuestionReport, desktopQuestionFailure, DESKTOP_QUESTION_FACTS,
  connectDesktopQuestionClient, requireDesktopQuestionFocusConsent} from "../visual-composer/desktop-question-workflow-profile";
import {AssetWorkflowDiagnosticError} from "../visual-composer/headless-asset-workflow-journey";
const target: HeadlessUserInputTarget = {hostIncarnationId: randomUUID() as HeadlessHostIncarnationId,
  workspaceId: createWorkspaceId("desktop-question-test"), clientId: randomUUID(), sessionId: randomUUID(), turnId: randomUUID(), requestId: randomUUID(), revision: 1};
const wire = (value: unknown) => ({content: [{type: "text", text: JSON.stringify({ok: true, operation, value})}], isError: false});
const handoff = (value = target) => wire({kind: "app-handoff", target: value, reason: "unsupported-client"});

test("Desktop journey retains the complete original handoff and ordinary answer target", () => {
  assert.deepEqual(readDesktopQuestionHandoff(handoff(), target), target);
  const answer = {version: HEADLESS_USER_INPUT_VERSION, kind: "answer", target, values: [{fieldId: "licenses", value: "all"}]};
  const result = {content: [{type: "text", text: JSON.stringify({ok: true, version: HEADLESS_CONTRACT_VERSION, operation,
    value: {kind: "resolved", answer}})}]};
  assert.deepEqual(readDesktopQuestionResolution(result, target), answer);
  assert.equal(readDesktopQuestionResolution(wire({kind: "waiting", target}), target), undefined);
  assert.throws(() => readDesktopQuestionResolution(wire({kind: "waiting", target: {...target, requestId: randomUUID()}}), target));
  assert.throws(() => readDesktopQuestionHandoff(handoff({...target, workspaceId: createWorkspaceId("foreign")}), target));
  assert.throws(() => readDesktopQuestionResolution(result, {...target, requestId: randomUUID()}));
});

test("approval-shaped output, answer leaks and replacement owners cannot count as question evidence", () => {
  for (const value of [{kind: "app-handoff", target, reason: "unsupported-client", values: [{value: "private"}]},
    {kind: "approved", target}, {kind: "app-handoff", target: {...target, permission: true}, reason: "unsupported-client"}])
    assert.throws(() => readDesktopQuestionHandoff(wire(value), target));
  for (const answer of [{version: HEADLESS_USER_INPUT_VERSION, kind: "cancel", target, values: []},
    {version: HEADLESS_USER_INPUT_VERSION, kind: "approve", target}])
    assert.throws(() => readDesktopQuestionResolution(wire({kind: "resolved", answer}), target));
});

test("malformed or active SDK output executes no hooks and grants no result", () => {
  let hooks = 0;
  const active = Object.defineProperty({}, "content", {get() {hooks++; return [];}});
  const proxy = new Proxy({}, {getOwnPropertyDescriptor() {hooks++; throw Error("private");}});
  for (const value of [active, proxy, {content: [{type: "text", text: "x".repeat(8193)}]},
    {content: [{type: "text", text: "{"}]}, {content: [{type: "text", text: "{}"}, {type: "text", text: "{}"}]}])
    assert.throws(() => readDesktopQuestionHandoff(value, target));
  assert.equal(hooks, 0);
});

test("shared evidence retains every original neutral denial code through the Desktop exports", () => {
  for (const code of ["headless.invalid-request", "headless.host-changed", "headless.forbidden", "headless.not-found",
    "headless.stale", "headless.unavailable", "headless.busy"]) {
    const denied = {content: [{type: "text", text: JSON.stringify({ok: false, code})}]};
    assert.equal(readDesktopQuestionDenial(denied), code);
    try {readDesktopQuestionHandoff(denied, target); assert.fail("A denial cannot become a handoff.");}
    catch (error) {assert.equal(desktopQuestionFailure(error).code, code);}
  }
});

test("a passing bounded report needs every fixed observation and cannot contain raw payloads", () => {
  const source = "source." + "a".repeat(64), facts = Object.fromEntries(DESKTOP_QUESTION_FACTS.map(key => [key, true]));
  const report = desktopQuestionReport(source, "finished", true, facts);
  assert.equal(report.passed, true); assert(Buffer.byteLength(JSON.stringify(report)) <= 4096);
  assert.throws(() => desktopQuestionReport(source, "finished", true, {...facts, original_native_exit: false}));
  assert.throws(() => desktopQuestionReport(source, "finished", true, {...facts, rawAnswer: "private"} as never));
  assert.throws(() => desktopQuestionReport(source, "raw stage\nprivate", false, {}));
  assert.equal(desktopQuestionReport(source, "launch", false, {}).passed, false);
});

test("the actual Desktop focus preference remains explicit and cannot come from an inherited or active flag", () => {
  let hooks = 0;
  for (const environment of [{}, {AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: 1}, Object.create({AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "1"}),
    Object.defineProperty({}, "AISB_QUALIFICATION_ALLOW_ASSET_FOCUS", {get() {hooks++; return "1";}})])
    assert.throws(() => requireDesktopQuestionFocusConsent(environment));
  assert.equal(hooks, 0); requireDesktopQuestionFocusConsent({AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "1"});
});

test("failure diagnostics retain an owned source line but no raw error, private path or active hook", () => {
  const raw = {code: "ERR_ASSERTION", stack: "private path/desktop-question-journey.ts:123:5\nprivate answer"};
  assert.deepEqual(desktopQuestionFailure(raw), {kind: "assertion", line: 123});
  let hooks = 0;
  const active = Object.defineProperty({}, "stack", {get() {hooks++; return "private";}});
  assert.deepEqual(desktopQuestionFailure(active), {kind: "execution-error", line: 0}); assert.equal(hooks, 0);
  assert(!JSON.stringify(desktopQuestionFailure(raw)).includes("private"));
  assert.deepEqual(desktopQuestionFailure(new AssetWorkflowDiagnosticError("headless.forbidden")),
    {kind: "execution-error", line: 0, code: "headless.forbidden", toolCode: null});
  assert.equal(desktopQuestionFailure({code: "headless.forbidden"}).code, undefined, "Forged public fields grant no trusted tool diagnostics.");
  for (const code of ["headless.busy", "headless.forbidden", "headless.unavailable"]) {
    const failure = {content: [{type: "text", text: JSON.stringify({ok: false, code})}]};
    assert.equal(readDesktopQuestionDenial(failure), code);
    try {readDesktopQuestionHandoff(failure, target); assert.fail();}
    catch (error) {assert.equal(desktopQuestionFailure(error).code, code);}
  }
  assert.deepEqual(desktopQuestionFailure(new SdkError(SdkErrorCode.InputRequiredRoundsExceeded, "private upstream message")),
    {kind: "execution-error", line: 0, code: "qualification.sdk-failure", toolCode: SdkErrorCode.InputRequiredRoundsExceeded});
  assert.throws(() => readDesktopQuestionDenial({content: [{type: "text", text: JSON.stringify({ok: false, code: "headless.forbidden", value: "private"})}]}));
});

test("an unsupported private fixture mode is denied before launching any process", async () => {
  await assert.rejects(connectDesktopQuestionClient("unused", "unused", "unused", "conversation" as never));
});
