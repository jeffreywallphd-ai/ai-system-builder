/** Fixed Desktop question qualification; never import from an app entry. */
import assert from "node:assert/strict";
import {connectMcp} from "./e2e/headless-desktop-fixture";
import {observeOwnedNativeProcessExit} from "./owned-native-process-exit.mjs";
import {questionEvidenceUnavailable as invalid, questionEvidenceRecord as record, validateQuestionFailureEvidence,
  type QuestionWorkflowFailure as DesktopQuestionFailure} from "./headless-question-workflow-codec";
export type {DesktopQuestionFailure};
export {readQuestionHandoff as readDesktopQuestionHandoff, readQuestionDenial as readDesktopQuestionDenial,
  readQuestionResolution as readDesktopQuestionResolution, questionWorkflowFailure as desktopQuestionFailure} from "./headless-question-workflow-codec";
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
export function desktopQuestionReport(source: string, stage: string, passed: boolean, facts: Facts, failure?: DesktopQuestionFailure) {
  if (!/^source\.[a-f0-9]{64}$/.test(source) || !/^[a-z0-9.-]{1,80}$/.test(stage) || typeof passed !== "boolean") throw invalid();
  const value = record(facts, DESKTOP_QUESTION_FACTS);
  if (Object.values(value).some(item => typeof item !== "boolean") || passed && DESKTOP_QUESTION_FACTS.some(key => value[key] !== true)) throw invalid();
  if (failure) validateQuestionFailureEvidence(failure, passed);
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
