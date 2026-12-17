import assert from "node:assert/strict";
import test from "node:test";
import {createOpenAIFrontierAssistantAdapter} from "../../../../modules/adapters/model/frontier/createOpenAIFrontierAssistantAdapter";
import {createHeadlessToolBroker} from "../../../../modules/adapters/transport/headless-mcp/createHeadlessToolBroker";
import portfolioPolicy from "../../../../docs/operations/headless-portfolio-qualification-policy.json";
import {ASSISTANT_WORKFLOW_SYNTHETIC_KEY, installAssistantWorkflowProtocol,
  type AssistantWorkflowGlobal} from "../visual-composer/assistant-workflow-protocol";

for (const managed of [false, true]) {
  test(`the ${managed ? "server" : "Desktop"} training protocol returns a missing input without starting or saving`, async t => {
    const sandbox = globalThis as AssistantWorkflowGlobal;
    const previousFetch = sandbox.fetch;
    const goal = portfolioPolicy.journeys.find(journey => journey.id === "bounded-tiny-training");
    assert.ok(goal);
    const hostIncarnationId = "11111111-1111-4111-8111-111111111111";
    const workspaceId = "workspace.synthetic";
    const modelRecordId = "model.synthetic";
    const dataset = {datasetId: "dataset.synthetic", versionId: "version.synthetic", versionDigest: "sha256:" + "c".repeat(64)};
    const model = {modelRecordId, updatedAt: "2026-11-28T00:00:00.000Z"};
    const tool = "aisb_model_workflow";
    const denial = {ok: false, code: "headless.not-found"} as const;
    let dispatches = 0;
    const broker = createHeadlessToolBroker({managed, enablePlanReview: true, async forward(request) {
      dispatches++;
      assert.equal(request.operation, "models.preview-training-inputs");
      assert.deepEqual(request.input, {hostIncarnationId, workspaceId, model, dataset});
      return denial;
    }});
    const selected = broker.describe({toolNames: [tool], guideIds: []});
    assert.ok(selected);
    assert.deepEqual(installAssistantWorkflowProtocol(), {installed: true});
    const protocol = sandbox.__aisbAssistantQualification;
    assert.ok(protocol);
    t.after(() => {
      protocol.close();
      sandbox.fetch = previousFetch;
      delete sandbox.__aisbAssistantQualification;
    });
    const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => ASSISTANT_WORKFLOW_SYNTHETIC_KEY,
      fetch: sandbox.fetch});
    const abort = new AbortController();
    const control = {signal: abort.signal, isCurrent: () => !abort.signal.aborted};
    const session = adapter.createConversation({modelId: "synthetic-training-protocol", instructions: "Use the selected tool to review the training inputs.",
      tools: selected.tools, maxOutputTokens: 128, timeoutMs: 4000}, control.isCurrent);
    assert.ok(session);
    t.after(() => session.close());

    const waitForProvider = async () => {
      for (let attempt = 0; attempt < 100 && !protocol.snapshot().pending; attempt++) {
        await new Promise<void>(resolve => setImmediate(resolve));
      }
      assert.ok(protocol.snapshot().pending);
    };

    const turn = session.reply({kind: "user", text: goal.goal}, control);
    await waitForProvider();
    protocol.tool(tool, JSON.stringify({hostIncarnationId, workspaceId, selection: {kind: "training-inputs", model, dataset}}));
    const response = await turn;
    assert.equal(response.kind, "tool-call");
    const failure = await broker.call(response.call, control);
    assert.equal(failure.kind, "reply");
    assert.equal(failure.isError, true);
    assert.deepEqual(JSON.parse(failure.resultJson), denial);

    const reply = session.reply({kind: "tool-result", callId: response.call.id, resultJson: failure.resultJson, isError: failure.isError}, control);
    await waitForProvider();
    assert.deepEqual(protocol.snapshot().result, denial);
    protocol.text();
    assert.equal((await reply).kind, "message");
    assert.equal(await session.isSettled(), true);
    assert.equal(dispatches, 1);
    assert.equal(protocol.snapshot().calls, 2);
  });
}
