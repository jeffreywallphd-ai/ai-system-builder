import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createOpenAIFrontierAssistantAdapter} from "../../../../modules/adapters/model/frontier/createOpenAIFrontierAssistantAdapter";
import {createHeadlessToolBroker} from "../../../../modules/adapters/transport/headless-mcp/createHeadlessToolBroker";
import {createHeadlessQuestionToolBroker, HEADLESS_QUESTION_TOOL_NAME} from "../../../../modules/application/services/headless-user-input/headless-question-tool-broker";
import {createHeadlessUserInputService} from "../../../../modules/application/services/headless-user-input/headless-user-input.service";
import {HEADLESS_USER_INPUT_VERSION, isHeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {createOrganizationId} from "../../../../modules/contracts/organization";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {composeHeadlessQuestionTemplates} from "../../../../modules/hosts/shared/composition/composeHeadlessQuestionTemplates";
import portfolioPolicy from "../../../../docs/operations/headless-portfolio-qualification-policy.json";
import {ASSISTANT_WORKFLOW_SYNTHETIC_KEY, installAssistantWorkflowProtocol,
  type AssistantWorkflowGlobal} from "../visual-composer/assistant-workflow-protocol";

async function waitForProvider(protocol: NonNullable<AssistantWorkflowGlobal["__aisbAssistantQualification"]>) {
  for (let attempt = 0; attempt < 100 && !protocol.snapshot().pending; attempt++) {
    await new Promise<void>(resolve => setImmediate(resolve));
  }
  assert.ok(protocol.snapshot().pending);
}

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

    const turn = session.reply({kind: "user", text: goal.goal}, control);
    await waitForProvider(protocol);
    protocol.tool(tool, JSON.stringify({hostIncarnationId, workspaceId, selection: {kind: "training-inputs", model, dataset}}));
    const response = await turn;
    assert.equal(response.kind, "tool-call");
    const failure = await broker.call(response.call, control);
    assert.equal(failure.kind, "reply");
    assert.equal(failure.isError, true);
    assert.deepEqual(JSON.parse(failure.resultJson), denial);

    const reply = session.reply({kind: "tool-result", callId: response.call.id, resultJson: failure.resultJson, isError: failure.isError}, control);
    await waitForProvider(protocol);
    assert.deepEqual(protocol.snapshot().result, denial);
    protocol.text();
    assert.equal((await reply).kind, "message");
    assert.equal(await session.isSettled(), true);
    assert.equal(dispatches, 1);
    assert.equal(protocol.snapshot().calls, 2);
  });

  test(`the ${managed ? "server" : "Desktop"} written request asks for a training limit without authorizing training`, async t => {
    const sandbox = globalThis as AssistantWorkflowGlobal;
    const previousFetch = sandbox.fetch;
    const hostIncarnationId = randomUUID(); assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
    const workspaceId = createWorkspaceId("workspace.training-portfolio"), organizationId = createOrganizationId("training-portfolio");
    const scope = {hostIncarnationId, workspaceId, organizationId, principalId: "operator.synthetic", isCurrent: () => true};
    const control = {signal: new AbortController().signal, isCurrent: scope.isCurrent};
    const at = "2026-12-01T00:00:00.000Z";
    const templates = composeHeadlessQuestionTemplates({hostIncarnationId, isCurrent: owner => owner.workspaceId === workspaceId,
      workspaces: {async readWorkspace(id) {
        assert.equal(id, workspaceId);
        return {workspaceId, organizationId, displayName: "Training portfolio", status: "active", createdAt: at, updatedAt: at};
      }},
      authorization: {async authorizeWorkspaceOperation(input) {assert.deepEqual(input.requiredScopes, ["workspace:read", "asset:read"]);}},
    });
    let issued = 0, forwarded = 0;
    const domain = createHeadlessUserInputService({now: () => 1000, issueId() {issued++; return randomUUID();}});
    const turn = domain.bind({...scope, key: {}, registeredClientId: randomUUID(), sessionId: randomUUID(), turnId: randomUUID(), deadline: 5000});
    assert.ok(turn);
    t.after(() => turn.withdraw());
    const plan = {hostIncarnationId, workspaceId, fingerprint: "a".repeat(64), approvalRevision: 1, step: 1};
    const original = createHeadlessToolBroker({managed, enablePlanReview: true, async forward(request) {
      forwarded++;
      assert.equal(request.operation, "plan.run-step");
      assert.deepEqual(request.input, plan);
      return {ok: false, code: "headless.forbidden"};
    }});
    const broker = createHeadlessQuestionToolBroker({broker: original, turn, isCurrent: scope.isCurrent, templates: [],
      async resolveTemplate(id, context) {return templates.getTemplate(scope, id, context);}});
    assert.ok(broker);
    const tools = broker.describe({toolNames: [HEADLESS_QUESTION_TOOL_NAME, "aisb_run_approved_build_step"], guideIds: []})?.tools;
    assert.ok(tools);
    assert.deepEqual(installAssistantWorkflowProtocol(), {installed: true});
    const protocol = sandbox.__aisbAssistantQualification;
    assert.ok(protocol);
    t.after(() => {protocol.close(); sandbox.fetch = previousFetch; delete sandbox.__aisbAssistantQualification;});
    const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => ASSISTANT_WORKFLOW_SYNTHETIC_KEY, fetch: sandbox.fetch});
    const session = adapter.createConversation({modelId: "synthetic-training-protocol", instructions: "Ask for the missing training limits.",
      tools, maxOutputTokens: 128, timeoutMs: 4000}, control.isCurrent);
    assert.ok(session);
    t.after(() => session.close());

    const pending = session.reply({kind: "user", text: "Fine-tune the selected model on the saved dataset. Ask me how many steps to use before requesting approval."}, control);
    await waitForProvider(protocol);
    protocol.tool(HEADLESS_QUESTION_TOOL_NAME, JSON.stringify({templateId: "training-settings"}));
    const response = await pending;
    assert.equal(response.kind, "tool-call");
    const ask = {name: response.call.name, argumentsJson: response.call.argumentsJson};
    const request = await broker.call(ask, control);
    assert.equal(request.kind, "reply");
    assert.equal(request.isError, false);
    const shown = turn.read();
    assert.equal(shown.kind, "pending");
    assert.equal(shown.question.kind, "form");
    assert.equal(shown.question.purpose, "configuration");
    assert.deepEqual(shown.question.fields.map(field => field.id), ["max_steps", "batch_size", "learning_rate", "seed"]);
    assert.deepEqual(JSON.parse(request.resultJson), {ok: true, version: HEADLESS_USER_INPUT_VERSION,
      inputRequired: {templateId: "training-settings", target: shown.question.target}});
    assert.deepEqual(await broker.call(ask, control), request);
    const start = {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(plan)};
    assert.deepEqual(await broker.call(start, control), {kind: "not-dispatched", code: "headless.busy"});
    assert.equal(forwarded, 0);
    const questionReply = session.reply({kind: "tool-result", callId: response.call.id,
      resultJson: request.resultJson, isError: request.isError}, control);
    await waitForProvider(protocol);
    assert.deepEqual(protocol.snapshot().result, JSON.parse(request.resultJson));
    protocol.text();
    assert.equal((await questionReply).kind, "message");
    assert.equal(await session.isSettled(), true);
    assert.equal(forwarded, 0);

    assert.deepEqual(turn.submit({version: HEADLESS_USER_INPUT_VERSION, target: shown.question.target, kind: "answer",
      values: [{fieldId: "max_steps", value: 1}, {fieldId: "batch_size", value: 1},
        {fieldId: "learning_rate", value: 0.0002}, {fieldId: "seed", value: 0}]}),
    {kind: "recorded", target: shown.question.target, status: "answered"});
    const unapproved = await broker.call(start, control);
    assert.equal(unapproved.kind, "reply");
    assert.equal(unapproved.isError, true);
    assert.deepEqual(JSON.parse(unapproved.resultJson), {ok: false, code: "headless.forbidden"});
    assert.equal(forwarded, 1);
    assert.equal(issued, 1);
  });
}
