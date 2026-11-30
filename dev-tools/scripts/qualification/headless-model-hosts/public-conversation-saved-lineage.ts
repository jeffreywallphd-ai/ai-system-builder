/** Private qualification only. Reads original repositories; never executes a task. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import type {createLocalConversationRepositoryAdapters} from "../../../../modules/adapters/persistence/conversations";
import type {createLocalExecutionRunRepositoryAdapters} from "../../../../modules/adapters/persistence/execution-runs";
import {normalizeConversationSessionId, normalizeConversationTurnId} from "../../../../modules/contracts/conversations";
import {normalizeExecutionApprovalId, normalizeExecutionAttemptId, normalizeExecutionRunId} from "../../../../modules/contracts/execution-runs";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";

export type PublicTextSavedCheckpoint = "saved-turn" | "saved-response" | "saved-result" | "saved-run" |
  "saved-attempt" | "saved-session" | "saved-approval" | "replay-count";
export interface PublicTextSavedLineageInput {
  readonly conversations: ReturnType<typeof createLocalConversationRepositoryAdapters>;
  readonly execution: ReturnType<typeof createLocalExecutionRunRepositoryAdapters>;
  readonly target: Readonly<{workspaceId: string; sessionId: string; turnId: string; runId: string;
    planId: string; planRevision: string; runtimeId: string; approvalId: string}>;
  readonly expected: Readonly<{sha256: string; characters: number}>;
  readonly onCheckpoint?: (checkpoint: PublicTextSavedCheckpoint) => void;
  readonly onResponseVerified?: () => void;
}

export async function verifyPublicTextSavedLineage(input: PublicTextSavedLineageInput) {
  const target = Object.freeze({...input.target}), expected = Object.freeze({...input.expected});
  const check = input.onCheckpoint, verified = input.onResponseVerified;
  const c = input.conversations, e = input.execution;
  const turnRead = c.conversationTurnRepository.getConversationTurnById.bind(c.conversationTurnRepository);
  const responseRead = c.assistantResponseRepository.getAssistantResponseById.bind(c.assistantResponseRepository);
  const sessionRead = c.conversationSessionRepository.getConversationSessionById.bind(c.conversationSessionRepository);
  const turnsRead = c.conversationTurnRepository.listConversationTurnsBySession.bind(c.conversationTurnRepository);
  const resultRead = e.executionResultRepository.getExecutionResultById.bind(e.executionResultRepository);
  const runRead = e.executionRunRepository.getExecutionRunById.bind(e.executionRunRepository);
  const attemptRead = e.executionAttemptRepository.getExecutionAttemptById.bind(e.executionAttemptRepository);
  const approvalRead = e.executionApprovalRepository.getExecutionApprovalById.bind(e.executionApprovalRepository);
  const need: (value: unknown) => asserts value = value => assert.ok(value, "The original saved text association is unconfirmed.");
  need(Object.values(target).every(value => typeof value === "string" && value.length > 0 && value.length <= 256));
  need(/^[a-f0-9]{64}$/.test(expected.sha256) && Number.isSafeInteger(expected.characters)
    && expected.characters > 0 && expected.characters <= 8_000);
  const workspace = createWorkspaceId(target.workspaceId);
  check?.("saved-turn");
  const turn = await turnRead(workspace, normalizeConversationTurnId(target.turnId));
  need(turn?.workspaceId === workspace && turn.status === "succeeded" && turn.conversationSessionId === target.sessionId
    && turn.executionRunId === target.runId && turn.sourceExecutionPlanId === target.planId && turn.assistantResponseId);
  check?.("saved-response");
  const response = await responseRead(workspace, turn.assistantResponseId);
  need(response?.workspaceId === workspace && response.status === "completed" && response.conversationTurnId === target.turnId
    && response.executionRunId === target.runId && response.conversationSessionId === target.sessionId
    && typeof response.text === "string" && response.text.length === expected.characters
    && createHash("sha256").update(response.text).digest("hex") === expected.sha256);
  verified?.(); // Positive text comparison only, not the remaining lineage or a parent pass.
  check?.("saved-result");
  const result = await resultRead(workspace, response.executionResultId);
  need(result?.workspaceId === workspace && result.status === "completed" && result.kind === "assistant-response"
    && result.assistantResponseId === response.id && result.conversationTurnId === target.turnId
    && result.executionRunId === target.runId && result.executionAttemptId);
  check?.("saved-run");
  const run = await runRead(workspace, normalizeExecutionRunId(target.runId));
  need(run?.workspaceId === workspace && run.status === "succeeded" && run.sourceContextKind === "conversation-turn"
    && run.sourceContextId === target.turnId && run.sourceExecutionPlanId === target.planId
    && run.resultIds.includes(result.id) && run.attemptIds.includes(result.executionAttemptId));
  check?.("saved-attempt");
  const attempt = await attemptRead(workspace, normalizeExecutionAttemptId(result.executionAttemptId));
  need(attempt?.workspaceId === workspace && attempt.status === "succeeded" && attempt.executionRunId === run.id
    && attempt.resultId === result.id && attempt.runtimeReferenceId === target.runtimeId);
  check?.("saved-session");
  const session = await sessionRead(workspace, normalizeConversationSessionId(target.sessionId));
  need(session?.workspaceId === workspace && (session.status === "approved" || session.status === "active")
    && session.sourceExecutionPlanId === target.planId && session.runtimeReferenceId === target.runtimeId
    && session.executionApprovalId === target.approvalId && session.turnIds.includes(turn.id)
    && (session.executionApprovalStatus === "granted" || session.executionApprovalStatus === "approved")
    && !session.closedAt && !session.archivedAt);
  check?.("saved-approval");
  const approval = await approvalRead(workspace, normalizeExecutionApprovalId(target.approvalId));
  need(approval?.workspaceId === workspace && approval.approvalStatus === "granted"
    && approval.approvalKind === "conversation-session-execution" && approval.sourceExecutionPlanId === target.planId
    && approval.conversationSessionId === target.sessionId && approval.runtimeReferenceId === target.runtimeId
    && approval.sourcePlanRevision === target.planRevision && !approval.revokedAt && !approval.invalidatedAt);
  check?.("replay-count");
  const turns = await turnsRead(workspace, normalizeConversationSessionId(target.sessionId));
  need(turns.length === 1 && turns[0]?.id === turn.id);
  return Object.freeze({exactSavedResponse: true as const, responseCharacters: expected.characters, associationChecks: 8 as const});
}
