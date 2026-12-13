/** Private fixed qualification profile. No app or deployment entry imports it. */
import assert from "node:assert/strict";
import {lstatSync, realpathSync} from "node:fs";
import path from "node:path";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {isOrganizationId} from "../../../../modules/contracts/organization";
import {isWorkspaceId} from "../../../../modules/contracts/workspace";
import {questionEvidenceRecord, questionEvidenceUnavailable, validateQuestionFailureEvidence,
  type QuestionWorkflowFailure} from "./headless-question-workflow-codec";
import {observeOwnedNativeProcessExit} from "./owned-native-process-exit.mjs";

export const MANAGED_QUESTION_WORKFLOW_ARGUMENTS = Object.freeze([
  "--import", "tsx", "dev-tools/scripts/qualification/visual-composer/managed-question-workflow.ts",
]);
export const MANAGED_QUESTION_FACTS = Object.freeze([
  "authenticated_document", "workspace", "saved_imports", "license_policy", "training_preferences", "system_details",
  "native_fallback", "validation_and_keyboard", "cancel", "expiry", "workspace_retirement", "pending_disconnect",
  "revocation", "tenant_isolation", "concurrency", "permission_separation", "original_continuation",
  "publication_popup_whole", "publication_popup_each", "publication_chat_whole", "publication_chat_each",
  "browser_closed", "mcp_native_exit", "original_host_closed", "original_host_exit", "owned_workers_retired",
  "fresh_database_stopped", "source_identity",
] as const);
export type ManagedQuestionFacts = Partial<Record<typeof MANAGED_QUESTION_FACTS[number], boolean>>;
export function managedQuestionReport(source: string | undefined, stage: string, passed: boolean,
  facts: ManagedQuestionFacts, failure?: QuestionWorkflowFailure) {
  if (source !== undefined && !/^source\.[a-f0-9]{64}$/.test(source) || !/^[a-z0-9.-]{1,80}$/.test(stage) || typeof passed !== "boolean")
    throw questionEvidenceUnavailable();
  const value = questionEvidenceRecord(facts, MANAGED_QUESTION_FACTS);
  if (Object.values(value).some(item => typeof item !== "boolean") || passed && (!source || MANAGED_QUESTION_FACTS.some(key => value[key] !== true)))
    throw questionEvidenceUnavailable();
  if (failure) validateQuestionFailureEvidence(failure, passed);
  const report = {schema_version: "managed-question-workflow-v1", source: source ?? null, stage, passed, facts: value, ...(failure ? {failure} : {})};
  if (Buffer.byteLength(JSON.stringify(report)) > 4096) throw questionEvidenceUnavailable();
  return report;
}

interface ManagedQuestionClientSettings {
  readonly origin: string; readonly credential: string; readonly organizationId: string; readonly workspaceId: string;
  readonly runRoot: string; readonly caFile: string; readonly mode: "author" | "plan-review";
}
/** Passive validation precedes every filesystem or process operation. The CA
 * must be the exact original fixture's local file, never an arbitrary input. */
export function readManagedQuestionClientSettings(raw: unknown): ManagedQuestionClientSettings {
  const fields = questionEvidenceRecord(raw, ["origin", "credential", "organizationId", "workspaceId", "runRoot", "caFile", "mode"]);
  if (Object.keys(fields).length !== 7 || typeof fields.origin !== "string" || fields.origin.length > 100 ||
      typeof fields.credential !== "string" || fields.credential.length < 1 || fields.credential.length > 8192 || /[\u0000-\u0020\u007f]/.test(fields.credential) ||
      !isOrganizationId(fields.organizationId) || !isWorkspaceId(fields.workspaceId) ||
      typeof fields.runRoot !== "string" || fields.runRoot.length > 1024 || !path.isAbsolute(fields.runRoot) ||
      typeof fields.caFile !== "string" || fields.caFile.length > 1100 ||
      !["author", "plan-review"].includes(fields.mode as string)) throw questionEvidenceUnavailable();
  let url: URL; try {url = new URL(fields.origin);} catch {throw questionEvidenceUnavailable();}
  if (url.protocol !== "https:" || url.hostname !== "127.0.0.1" || !url.port || url.origin !== fields.origin ||
      url.username || url.password || url.search || url.hash || url.pathname !== "/") throw questionEvidenceUnavailable();
  const base = path.resolve("artifacts/qualification/visual-composer/d");
  if (path.dirname(fields.runRoot) !== base || !/^managed-[a-f0-9]{32}$/.test(path.basename(fields.runRoot)) ||
      fields.caFile !== path.join(fields.runRoot, "tls/local-dev-ca.pem")) throw questionEvidenceUnavailable();
  return Object.freeze({origin: fields.origin, credential: fields.credential, organizationId: fields.organizationId,
    workspaceId: fields.workspaceId, runRoot: fields.runRoot, caFile: fields.caFile, mode: fields.mode as ManagedQuestionClientSettings["mode"]});
}
export async function connectManagedQuestionClient(raw: ManagedQuestionClientSettings) {
  const settings = readManagedQuestionClientSettings(raw);
  for (let cursor = settings.runRoot; cursor !== path.dirname(cursor); cursor = path.dirname(cursor)) {
    const facts = lstatSync(cursor); assert(facts.isDirectory() && !facts.isSymbolicLink() && realpathSync(cursor) === cursor);
  }
  const ca = lstatSync(settings.caFile);
  assert(ca.isFile() && !ca.isSymbolicLink() && ca.size <= 64 * 1024 && realpathSync(settings.caFile) === settings.caFile);
  const client = new Client({name: "managed-question-workflow-qualification", version: "1.0.0"});
  const transport = new StdioClientTransport({command: process.execPath,
    args: ["--import", "tsx", "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts"],
    env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: settings.origin,
      AISB_HEADLESS_MANAGED_CREDENTIAL: settings.credential, AISB_HEADLESS_MANAGED_ORGANIZATION_ID: settings.organizationId,
      AISB_HEADLESS_MANAGED_WORKSPACE_ID: settings.workspaceId, NODE_EXTRA_CA_CERTS: settings.caFile,
      NODE_OPTIONS: "--preserve-symlinks --preserve-symlinks-main", TSX_DISABLE_CACHE: "1",
      ...(settings.mode === "plan-review" ? {AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1"} : {AISB_HEADLESS_ENABLE_AUTHORING: "1"})},
    stderr: "ignore", maxBufferSize: 256 * 1024});
  try {await client.connect(transport);} catch {await client.close().catch(() => {}); throw questionEvidenceUnavailable();}
  const pid = transport.pid; assert(pid && Number.isInteger(pid));
  let attempted = false;
  return {client, async close() {
    assert.equal(attempted, false); attempted = true;
    let observer: Awaited<ReturnType<typeof observeOwnedNativeProcessExit>> | undefined, closeStarted = false;
    try {
      assert.equal(transport.pid, pid); observer = await observeOwnedNativeProcessExit(pid, {rootPid: process.pid});
      assert.equal(observer.admission.pid, pid); assert.equal(observer.admission.parentPid, process.pid);
      assert.equal(transport.pid, pid); closeStarted = true; await client.close();
      const outcome = await observer.outcome; assert.equal(outcome.pid, pid); assert.equal(outcome.exitCode, 0); return true;
    } finally {
      if (!closeStarted) await client.close().catch(() => {});
      await observer?.close();
    }
  }};
}
