/** Trusted qualification composition only. Importing creates no client or effect. */
import assert from "node:assert/strict";
import {
  HEADLESS_CONTRACT_VERSION, parseHeadlessApprovedTurnRequest, readHeadlessApprovedTurnResult,
  readHeadlessWorkflowReadResult, type HeadlessHostIncarnationId, type HeadlessReadRequest,
} from "../../../../modules/contracts/headless";
import type {WorkspaceId} from "../../../../modules/contracts/workspace";

export const PUBLIC_CONVERSATION_TEST_TEXT = "Give a short reply.";
const POLL_MS = 50, MAXIMUM_MS = 120_000, MAXIMUM_OBSERVATIONS = 2401;
type Status = Extract<ReturnType<typeof readHeadlessWorkflowReadResult>,
  {ok: true; operation: "conversation-tasks.read"}>["value"];
export interface PublicConversationWorkflowOptions {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId;
  readonly planId: string;
  readonly planRevision: string;
  readonly sessionId: string;
  readonly key: string;
  /** Whole parsed tool envelope; the caller retains the original client owner. */
  readonly call: (name: string, input: Record<string, unknown>) => Promise<unknown>;
  /** Original status only, for the trusted paired-view fixture. No output text. */
  readonly onStatus?: (status: Readonly<Status>) => Promise<void>;
  /** Inert test clock; fixed production-facing entries must use the default. */
  readonly clock?: {readonly now: () => number; readonly pause: (ms: number) => Promise<void>};
}

/** Exercise one already-approved session, without approving or configuring it.
 * Replays deliberately reuse the original key; they grant no retry authority.
 * Host drivers separately prove original execution, saved bytes and cleanup. */
export async function exercisePublicConversationWorkflow(options: PublicConversationWorkflowOptions) {
  const {hostIncarnationId, workspaceId, planId, planRevision, sessionId, key} = options;
  const call = options.call.bind(options), observe = options.onStatus?.bind(options);
  const clock = options.clock;
  const now = clock ? clock.now.bind(clock) : () => performance.now();
  const pause = clock ? clock.pause.bind(clock) : (ms: number) => new Promise<void>(done => setTimeout(done, ms));
  const target = Object.freeze({hostIncarnationId, workspaceId});
  // Validate the complete captured target before any client call, even before
  // preparation supplies its eventual snapshot revision.
  const targetCheck = parseHeadlessApprovedTurnRequest({version: HEADLESS_CONTRACT_VERSION,
    operation: "conversation.send-approved-turn", input: {...target, planId, planRevision, sessionId,
      snapshotRevision: "qualification-preflight", key, text: PUBLIC_CONVERSATION_TEST_TEXT}}, hostIncarnationId);
  assert.ok(targetCheck.ok, "The fixed public conversation target is invalid.");
  const prepareRequest: HeadlessReadRequest = Object.freeze({version: HEADLESS_CONTRACT_VERSION, operation: "workflows.prepare",
    input: Object.freeze({...target, profileId: "builtin.workflow.conversation@1.0.0",
      source: Object.freeze({kind: "reviewed-execution-plan", sourceId: planId, sourceRevision: planRevision})})});
  const prepared = readHeadlessWorkflowReadResult(await call("aisb_prepare_workflow", prepareRequest.input),
    prepareRequest, {allowApprovedSessionIds: true});
  assert.ok(prepared.ok && prepared.operation === "workflows.prepare", "The exact public workflow is unavailable.");
  assert.ok(prepared.value.profile.availability === "available" && prepared.value.approvedSessionIds?.includes(sessionId),
    "The original session is not approved for this workflow.");
  const parsed = parseHeadlessApprovedTurnRequest({version: HEADLESS_CONTRACT_VERSION,
    operation: "conversation.send-approved-turn", input: {...target, planId, planRevision, sessionId,
      snapshotRevision: prepared.value.snapshotRevision, key, text: PUBLIC_CONVERSATION_TEST_TEXT}}, hostIncarnationId);
  assert.ok(parsed.ok, "The prepared public conversation target is invalid.");
  const input = Object.freeze(parsed.request.input);
  const sent = readHeadlessApprovedTurnResult(await call("aisb_send_approved_turn", input));
  assert.ok(sent.ok, "The original public conversation was not accepted.");
  const accepted = Object.freeze({...sent.value});
  const replay = async () => {
    const repeated = readHeadlessApprovedTurnResult(await call("aisb_send_approved_turn", input));
    assert.ok(repeated.ok && repeated.value.turnId === accepted.turnId && repeated.value.runId === accepted.runId,
      "The original public conversation replay changed its saved identity.");
  };
  await replay();
  const changed = readHeadlessApprovedTurnResult(await call("aisb_send_approved_turn",
    {...input, text: "A different qualification request."}));
  assert.ok(!changed.ok && changed.code === "headless.idempotency-conflict",
    "A changed request reused the approved conversation key.");
  const request: HeadlessReadRequest = Object.freeze({version: HEADLESS_CONTRACT_VERSION, operation: "conversation-tasks.read",
    input: Object.freeze({...target, sessionId, turnId: accepted.turnId})});
  const started = now();
  assert.ok(Number.isFinite(started), "The qualification clock is unavailable.");
  let observations = 0;
  for (;;) {
    const before = now();
    assert.ok(Number.isFinite(before) && before >= started && before - started < MAXIMUM_MS &&
      observations < MAXIMUM_OBSERVATIONS, "The original conversation status did not settle within its budget.");
    const status = readHeadlessWorkflowReadResult(await call("aisb_read_conversation_task", request.input), request);
    assert.ok(status.ok && status.operation === "conversation-tasks.read", "The original public conversation status is unavailable.");
    assert.ok(status.value.run?.runId === accepted.runId, "Public status names a different execution run.");
    observations++;
    const captured = Object.freeze({...status.value, run: status.value.run ? Object.freeze({...status.value.run}) : null});
    await observe?.(captured);
    const after = now();
    assert.ok(Number.isFinite(after) && after >= before && after - started < MAXIMUM_MS,
      "The original conversation status exceeded its time budget.");
    // Turn and run records settle in separate original writes, and the status
    // reader may cross that boundary. Keep polling the same owner until both
    // succeed; explicit failure/cancellation and the original budget still win.
    assert.ok((status.value.turnStatus === "generating" || status.value.turnStatus === "succeeded") &&
      (status.value.run.status === "running" || status.value.run.status === "succeeded"),
      "The original public conversation did not succeed.");
    if (status.value.turnStatus === "succeeded" && status.value.run.status === "succeeded") break;
    await pause(POLL_MS);
  }
  await replay();
  return Object.freeze({...accepted, observations, exactReplayChecks: 2 as const, changedRequestDenied: true as const,
    modelQualityTested: false as const});
}
