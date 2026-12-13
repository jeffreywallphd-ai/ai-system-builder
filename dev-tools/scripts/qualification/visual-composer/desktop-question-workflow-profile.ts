/** Fixed question-only qualification. Never import this from an app entry. */
import assert from "node:assert/strict";
import {types} from "node:util";
import {SdkError, SdkErrorCode} from "@modelcontextprotocol/client";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_EXTERNAL_USER_INPUT_OPERATION, HEADLESS_USER_INPUT_VERSION,
  readHeadlessUserInputAnswerData, type HeadlessUserInputAnswer, type HeadlessUserInputTarget} from "../../../../modules/contracts/headless";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {connectMcp} from "./e2e/headless-desktop-fixture";
import {observeOwnedNativeProcessExit} from "./owned-native-process-exit.mjs";
import {AssetWorkflowDiagnosticError, assetWorkflowFailureFacts} from "./headless-asset-workflow-journey";
export {requireDesktopAssetFocusConsent as requireDesktopQuestionFocusConsent} from "./desktop-asset-workflow-profile";

export const DESKTOP_QUESTION_WORKFLOW_TITLE = "packaged Desktop answers connected questions through original app controls";
export const DESKTOP_QUESTION_WORKFLOW_ARGUMENTS = Object.freeze([
  "node_modules/@playwright/test/cli.js", "test", "--config=dev-tools/config/playwright.visual-composer.config.ts",
  "--project=packaged-desktop", "--workers=1", "--retries=0", "--forbid-only",
  `--grep=${DESKTOP_QUESTION_WORKFLOW_TITLE}$`, "packaged-desktop-questions.e2e.spec.ts",
]);
export const DESKTOP_QUESTION_FACTS = Object.freeze([
  "workspace", "saved_imports", "license_policy", "training_preferences", "system_details", "native_fallback",
  "validation_and_keyboard", "cancel", "ui_expiry", "workspace_retirement", "pending_disconnect", "concurrency", "permission_separation",
  "original_continuation", "original_app_closed", "original_native_exit", "fresh_profile_removed", "mcp_native_exit",
  "publication_popup_whole", "publication_popup_each", "publication_chat_whole", "publication_chat_each",
] as const);
type Facts = Partial<Record<typeof DESKTOP_QUESTION_FACTS[number], boolean>>;
export interface DesktopQuestionFailure {readonly kind: "assertion" | "execution-error"; readonly line: number;
  readonly code?: string; readonly toolCode?: number | string | null}
const invalid = () => Error("The fixed Desktop question evidence is unavailable.");
const questionCodes = ["headless.invalid-request", "headless.host-changed", "headless.forbidden", "headless.not-found",
  "headless.stale", "headless.unavailable", "headless.busy"] as const;
const questionFailures = new WeakMap<object, string>();
function denied(code: unknown) {
  if (typeof code !== "string" || !(questionCodes as readonly string[]).includes(code)) return invalid();
  const error = Error("The original question transport did not succeed."); questionFailures.set(error, code); return error;
}
function record(raw: unknown, keys: readonly string[]) {
  if (types.isProxy(raw)) throw invalid();
  return readStrictPassiveRecord(raw, keys);
}
function toolValue(raw: unknown) {
  // Inspect only data descriptors; neither accessors nor SDK metadata execute.
  if (!raw || typeof raw !== "object" || types.isProxy(raw)) throw invalid();
  const content = Object.getOwnPropertyDescriptor(raw, "content");
  if (!content || !("value" in content) || types.isProxy(content.value) || !Array.isArray(content.value) ||
      Object.getPrototypeOf(content.value) !== Array.prototype || Reflect.ownKeys(content.value).length !== 2) throw invalid();
  const item = Object.getOwnPropertyDescriptor(content.value, "0");
  if (!item || !("value" in item)) throw invalid();
  const text = record(item.value, ["type", "text"]);
  if (text.type !== "text" || typeof text.text !== "string" || text.text.length > 8192 || Buffer.byteLength(text.text) > 8192) throw invalid();
  const response = record(JSON.parse(text.text), ["ok", "version", "operation", "value", "code"]);
  if (response.ok === false) {
    if (Object.keys(response).length !== 2 || !("code" in response)) throw invalid();
    throw denied(response.code);
  }
  if (response.ok !== true || response.operation !== HEADLESS_EXTERNAL_USER_INPUT_OPERATION ||
      "code" in response || response.version !== undefined && response.version !== HEADLESS_CONTRACT_VERSION) throw invalid();
  return response.value;
}
export function readDesktopQuestionHandoff(raw: unknown, scope: Pick<HeadlessUserInputTarget, "workspaceId" | "hostIncarnationId">): HeadlessUserInputTarget {
  const value = record(toolValue(raw), ["kind", "target", "reason"]);
  const answer = readHeadlessUserInputAnswerData({version: HEADLESS_USER_INPUT_VERSION, kind: "cancel", target: value.target});
  if (value.kind !== "app-handoff" || typeof value.reason !== "string" || !["unsupported-client", "app-permission-review", "unsupported-form"].includes(value.reason) ||
      !answer || answer.target.workspaceId !== scope.workspaceId || answer.target.hostIncarnationId !== scope.hostIncarnationId) throw invalid();
  return answer.target;
}
export function readDesktopQuestionDenial(raw: unknown): typeof questionCodes[number] {
  try {toolValue(raw);} catch (error) {
    const code = error && typeof error === "object" && !types.isProxy(error) ? questionFailures.get(error) : undefined;
    if (code) return code as typeof questionCodes[number];
    throw error;
  }
  throw invalid();
}
export function readDesktopQuestionResolution(raw: unknown, target: HeadlessUserInputTarget): HeadlessUserInputAnswer | undefined {
  const rawValue = toolValue(raw);
  const waiting = record(rawValue, ["kind", "answer", "target"]);
  if (waiting.kind === "waiting") {
    const same = readHeadlessUserInputAnswerData({version: HEADLESS_USER_INPUT_VERSION, kind: "cancel", target: waiting.target});
    if (!same || JSON.stringify(same.target) !== JSON.stringify(target) || "answer" in waiting) throw invalid();
    return;
  }
  const value = record(rawValue, ["kind", "answer"]), answer = readHeadlessUserInputAnswerData(value.answer);
  if (value.kind !== "resolved" || !answer || JSON.stringify(answer.target) !== JSON.stringify(target)) throw invalid();
  return answer;
}
export function desktopQuestionFailure(raw: unknown): DesktopQuestionFailure {
  let line = 0, assertion = false;
  const questionCode = raw && typeof raw === "object" && !types.isProxy(raw) ? questionFailures.get(raw) : undefined;
  let owned = questionCode ? {code: questionCode, toolCode: null as number | string | null} : assetWorkflowFailureFacts(raw);
  if (!owned && raw && typeof raw === "object" && !types.isProxy(raw) && raw instanceof SdkError) {
    const code = Object.getOwnPropertyDescriptor(raw, "code")?.value;
    if (typeof code === "string" && (Object.values(SdkErrorCode) as readonly string[]).includes(code))
      owned = {code: "qualification.sdk-failure", toolCode: code};
  }
  if (raw && typeof raw === "object" && !types.isProxy(raw)) {
    assertion = Object.getOwnPropertyDescriptor(raw, "code")?.value === "ERR_ASSERTION";
    const stack = Object.getOwnPropertyDescriptor(raw, "stack")?.value;
    if (typeof stack === "string" && stack.length <= 16384) {
      const match = /desktop-question-journey\.ts:(\d{1,5}):\d{1,5}/.exec(stack);
      if (match && Number(match[1]) <= 10000) line = Number(match[1]);
    }
  }
  return {kind: assertion ? "assertion" : "execution-error", line, ...(owned ? {code: owned.code, toolCode: owned.toolCode} : {})};
}
export function desktopQuestionReport(source: string, stage: string, passed: boolean, facts: Facts, failure?: DesktopQuestionFailure) {
  if (!/^source\.[a-f0-9]{64}$/.test(source) || !/^[a-z0-9.-]{1,80}$/.test(stage) || typeof passed !== "boolean") throw invalid();
  const value = record(facts, DESKTOP_QUESTION_FACTS);
  if (Object.values(value).some(item => typeof item !== "boolean") || passed && DESKTOP_QUESTION_FACTS.some(key => value[key] !== true)) throw invalid();
  if (failure) {
    const details = record(failure, ["kind", "line", "code", "toolCode"]);
    if (passed || typeof details.kind !== "string" || !["assertion", "execution-error"].includes(details.kind) ||
        typeof details.line !== "number" || !Number.isSafeInteger(details.line) || details.line < 0 || details.line > 10000) throw invalid();
    if (details.code !== undefined || details.toolCode !== undefined) {
      if (typeof details.code !== "string" || details.toolCode !== null && typeof details.toolCode !== "string" && typeof details.toolCode !== "number") throw invalid();
      const sdk = details.code === "qualification.sdk-failure" && typeof details.toolCode === "string" &&
        (Object.values(SdkErrorCode) as readonly string[]).includes(details.toolCode);
      const normalized = sdk ? {code: details.code, toolCode: details.toolCode} : (questionCodes as readonly string[]).includes(details.code) && details.toolCode === null ?
        {code: details.code, toolCode: null} : assetWorkflowFailureFacts(new AssetWorkflowDiagnosticError(details.code,
          details.toolCode === null ? {} : {toolCode: details.toolCode}));
      if (normalized?.code !== details.code || normalized.toolCode !== details.toolCode) throw invalid();
    }
  }
  const report = {schema_version: "desktop-question-workflow-v1", source, stage, passed, facts: value, ...(failure ? {failure} : {})};
  if (Buffer.byteLength(JSON.stringify(report)) > 4096) throw invalid();
  return report;
}

/** Reuse original pairing/stdio and the existing native exit observer. The
 * metadata callback exposes no stream, credential or command capability. */
export async function connectDesktopQuestionClient(address: string, fingerprint: string, credential: string, mode: "author" | "plan-review" = "author") {
  assert(mode === "author" || mode === "plan-review");
  let identity: Readonly<{readPid(): number | null}> | undefined;
  const client = await connectMcp(address, fingerprint, credential, undefined, mode, value => {identity = value;});
  const pid = identity?.readPid(); assert(pid && Number.isInteger(pid));
  let attempted = false;
  return {client, async close() {
    assert.equal(attempted, false); attempted = true;
    let observer: Awaited<ReturnType<typeof observeOwnedNativeProcessExit>> | undefined, closeStarted = false;
    try {
      assert.equal(identity?.readPid(), pid);
      observer = await observeOwnedNativeProcessExit(pid, {rootPid: process.pid});
      assert.equal(observer.admission.pid, pid); assert.equal(observer.admission.parentPid, process.pid);
      assert.equal(identity?.readPid(), pid);
      closeStarted = true; await client.close(); const outcome = await observer.outcome;
      assert.equal(outcome.pid, pid); assert.equal(outcome.exitCode, 0);
      return true;
    } finally {
      // Even failed observer admission must end the original delivery process.
      // This best effort supplies no native-exit or cleanup pass.
      if (!closeStarted) await client.close().catch(() => {});
      await observer?.close();
    }
  }};
}
