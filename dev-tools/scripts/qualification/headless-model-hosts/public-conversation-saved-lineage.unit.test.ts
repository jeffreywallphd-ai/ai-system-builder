import assert from "node:assert/strict";
import test from "node:test";
import {exerciseComposedTextWorkflow} from "../../../../modules/hosts/desktop/composition/tests/headless-text-workflow.fixture";
import {verifyPublicTextSavedLineage, type PublicTextSavedLineageInput, type PublicTextSavedCheckpoint} from "./public-conversation-saved-lineage";

test("the original Core fixture keeps its default behavior without the optional saved-record hook", async t => {
  const facts = await exerciseComposedTextWorkflow(t, "Core");
  assert.equal(facts.starts, 1); assert.equal(facts.associationChecks, 4);
  assert.equal(facts.modelQualityTested, false); assert.equal(facts.artifactImported, false);
});

test("original Core producer records qualify through attempt/session/approval without optional run copies", async t => {
  let inspections = 0;
  const facts = await exerciseComposedTextWorkflow(t, "Core", {async onSavedRecords(original) {
    inspections++;
    const baseRun = original.execution.executionRunRepository;
    const input: PublicTextSavedLineageInput = {...original, execution: {...original.execution,
      executionRunRepository: {...baseRun, async getExecutionRunById(...args) {
        const saved = await baseRun.getExecutionRunById(...args);
        if (!saved) return saved;
        const copy = {...saved}; delete copy.runtimeReferenceId; delete copy.approvalId; return copy;
      }}}};
    const stages: PublicTextSavedCheckpoint[] = []; let compared = 0;
    const result = await verifyPublicTextSavedLineage({...input, onCheckpoint: stage => stages.push(stage), onResponseVerified: () => {compared++;}});
    assert.deepEqual(result, {exactSavedResponse: true, responseCharacters: original.expected.characters, associationChecks: 8});
    assert.equal(compared, 1);
    assert.deepEqual(stages, ["saved-turn", "saved-response", "saved-result", "saved-run", "saved-attempt", "saved-session", "saved-approval", "replay-count"]);
    const changed = {...original.target}; let mutated = false;
    await verifyPublicTextSavedLineage({...input, target: changed, onCheckpoint() {
      if (!mutated) {mutated = true; changed.runtimeId = "foreign-runtime"; changed.approvalId = "foreign-approval";}
    }});
    assert.equal(mutated, true, "The expected target was captured before a caller callback.");
  }});
  assert.equal(inspections, 1); assert.equal(facts.starts, 1); assert.equal(facts.modelQualityTested, false);
});

test("actual Core records deny changed output or wrong result/attempt/runtime/session/approval links with precise stages", async t => {
  let inspections = 0;
  await exerciseComposedTextWorkflow(t, "Core", {async onSavedRecords(input) {
    inspections++;
    const cases: Array<[PublicTextSavedCheckpoint, PublicTextSavedLineageInput]> = [
      ["saved-response", {...input, expected: {...input.expected, sha256: "0".repeat(64)}}],
      ["saved-result", {...input, execution: {...input.execution, executionResultRepository: {...input.execution.executionResultRepository,
        async getExecutionResultById(...args) {const r = await input.execution.executionResultRepository.getExecutionResultById(...args); return r && {...r, conversationTurnId: "foreign-turn"};}}}}],
      ["saved-run", {...input, execution: {...input.execution, executionRunRepository: {...input.execution.executionRunRepository,
        async getExecutionRunById(...args) {const r = await input.execution.executionRunRepository.getExecutionRunById(...args); return r && {...r, resultIds: []};}}}}],
      ["saved-attempt", {...input, execution: {...input.execution, executionAttemptRepository: {...input.execution.executionAttemptRepository,
        async getExecutionAttemptById(...args) {const r = await input.execution.executionAttemptRepository.getExecutionAttemptById(...args); return r && {...r, runtimeReferenceId: "foreign-runtime"};}}}}],
      ["saved-session", {...input, conversations: {...input.conversations, conversationSessionRepository: {...input.conversations.conversationSessionRepository,
        async getConversationSessionById(...args) {const r = await input.conversations.conversationSessionRepository.getConversationSessionById(...args); return r && {...r, executionApprovalStatus: "revoked"};}}}}],
      ["saved-approval", {...input, execution: {...input.execution, executionApprovalRepository: {...input.execution.executionApprovalRepository,
        async getExecutionApprovalById(...args) {const r = await input.execution.executionApprovalRepository.getExecutionApprovalById(...args); return r && {...r, runtimeReferenceId: "foreign-runtime"};}}}}],
      ["saved-approval", {...input, execution: {...input.execution, executionApprovalRepository: {...input.execution.executionApprovalRepository,
        async getExecutionApprovalById(...args) {const r = await input.execution.executionApprovalRepository.getExecutionApprovalById(...args); return r && {...r, approvalStatus: "revoked" as const};}}}}],
    ];
    for (const [expectedStage, modified] of cases) {
      let stage: PublicTextSavedCheckpoint | undefined, compared = false;
      await assert.rejects(verifyPublicTextSavedLineage({...modified, onCheckpoint: value => {stage = value;}, onResponseVerified: () => {compared = true;}}),
        /^AssertionError/);
      assert.equal(stage, expectedStage);
      assert.equal(compared, expectedStage !== "saved-response", "Only an established private text match becomes positive evidence.");
    }
  }});
  assert.equal(inspections, 1);
});
