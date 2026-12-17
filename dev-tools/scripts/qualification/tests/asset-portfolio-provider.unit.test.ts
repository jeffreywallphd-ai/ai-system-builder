import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {createOpenAIFrontierAssistantAdapter} from "../../../../modules/adapters/model/frontier/createOpenAIFrontierAssistantAdapter";
import {createHeadlessToolBroker} from "../../../../modules/adapters/transport/headless-mcp/createHeadlessToolBroker";
import {createHeadlessQuestionToolBroker, HEADLESS_QUESTION_TOOL_NAME} from "../../../../modules/application/services/headless-user-input/headless-question-tool-broker";
import {createHeadlessUserInputService} from "../../../../modules/application/services/headless-user-input/headless-user-input.service";
import type {HeadlessToolDescription} from "../../../../modules/application/ports/headless-tools";
import {HEADLESS_USER_INPUT_VERSION, isHeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {createOrganizationId} from "../../../../modules/contracts/organization";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import portfolioPolicy from "../../../../docs/operations/headless-portfolio-qualification-policy.json";
import {ASSISTANT_WORKFLOW_SYNTHETIC_KEY, installAssistantWorkflowProtocol,
  type AssistantWorkflowGlobal} from "../visual-composer/assistant-workflow-protocol";

const goal = portfolioPolicy.journeys.find(journey => journey.id === "asset-to-workspace-release");
assert.ok(goal);
const hostIncarnationId = "11111111-1111-4111-8111-111111111111";
assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
const scope = {workspaceId: createWorkspaceId("workspace.asset-portfolio"), hostIncarnationId};
const definitionRef = {kind: "asset-definition-version", id: "builtin.form.text-field", version: "99.99.99"};
const foreignScope = {...scope, workspaceId: "workspace.foreign-portfolio"};
const releaseRequest = {idempotencyKey: "99999999-9999-4999-8999-999999999999", systemId: "system.example",
  revisionId: "revision.example", buildId: "build.example", buildRevision: 1, lockDigest: "sha256:" + "b".repeat(64),
  testTaskId: "22222222-2222-4222-8222-222222222222"};
const pendingStep = {...scope, fingerprint: "a".repeat(64), approvalRevision: 1, step: 1};
const cases = [
  {name: "a missing Asset", tool: "aisb_asset_metadata", operation: "assets.read", code: "headless.not-found",
    input: {...scope, selection: {kind: "definition", definitionRef}}, forwarded: {...scope, definitionRef}},
  {name: "publication to another workspace", tool: "aisb_read_system", operation: "systems.prepare-release", code: "headless.forbidden",
    input: {...foreignScope, releaseRequest}, forwarded: {...foreignScope, ...releaseRequest}},
  {name: "a pending release step", tool: "aisb_run_approved_build_step", operation: "plan.run-step", code: "headless.forbidden",
    input: pendingStep, forwarded: pendingStep},
] as const;

function providerFixture(t: TestContext, tools: readonly HeadlessToolDescription[], instructions: string) {
  const root = globalThis as AssistantWorkflowGlobal;
  const previousFetch = root.fetch;
  assert.deepEqual(installAssistantWorkflowProtocol(), {installed: true});
  const protocol = root.__aisbAssistantQualification;
  assert.ok(protocol);
  t.after(() => {protocol.close(); root.fetch = previousFetch; delete root.__aisbAssistantQualification;});
  const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => ASSISTANT_WORKFLOW_SYNTHETIC_KEY, fetch: root.fetch});
  const abort = new AbortController();
  const control = {signal: abort.signal, isCurrent: () => !abort.signal.aborted};
  const session = adapter.createConversation({modelId: "synthetic-asset-portfolio-protocol", instructions, tools,
    maxOutputTokens: 128, timeoutMs: 4000}, control.isCurrent);
  assert.ok(session);
  t.after(() => {abort.abort(); session.close();});
  return {session, control, protocol, async waitForRequest() {
    for (let attempt = 0; attempt < 100 && !protocol.snapshot().pending; attempt++) await new Promise<void>(resolve => setImmediate(resolve));
    assert.ok(protocol.snapshot().pending);
  }};
}

for (const managed of [false, true]) for (const scenario of cases) {
  test(`${managed ? "server" : "Desktop"} Asset portfolio protocol receives the denial for ${scenario.name} and stops`, async t => {
    const forwarded: string[] = [];
    const denial = {ok: false, code: scenario.code} as const;
    const broker = createHeadlessToolBroker({managed, enablePlanReview: true, async forward(request) {
      forwarded.push(request.operation);
      assert.equal(request.operation, scenario.operation);
      assert.deepEqual(request.input, scenario.forwarded);
      return denial;
    }});
    const tools = broker.describe({toolNames: [scenario.tool], guideIds: []})?.tools;
    assert.ok(tools);
    const {session, control, protocol, waitForRequest} = providerFixture(t, tools, "Use the offered tool only to review the selected inputs.");

    const pending = session.reply({kind: "user", text: goal.goal}, control);
    await waitForRequest();
    protocol.tool(scenario.tool, JSON.stringify(scenario.input));
    const response = await pending;
    assert.equal(response.kind, "tool-call");
    const refused = await broker.call({name: response.call.name, argumentsJson: response.call.argumentsJson}, control);
    assert.equal(refused.kind, "reply");
    assert.equal(refused.isError, true);
    assert.deepEqual(JSON.parse(refused.resultJson), denial);

    const terminal = session.reply({kind: "tool-result", callId: response.call.id, resultJson: refused.resultJson, isError: refused.isError}, control);
    await waitForRequest();
    assert.deepEqual(protocol.snapshot().result, denial);
    protocol.text();
    assert.equal((await terminal).kind, "message");
    assert.equal(await session.isSettled(), true);
    assert.deepEqual(forwarded, [scenario.operation]);
    assert.equal(protocol.snapshot().calls, 2);
  });
}

for (const managed of [false, true]) {
  test(`${managed ? "server" : "Desktop"} Asset protocol holds release preparation while one destination question is pending`, async t => {
    let issued = 0;
    let forwarded = 0;
    const service = createHeadlessUserInputService({now: () => 1000, issueId() {issued++; return randomUUID();}});
    const turn = service.bind({...scope, key: {}, organizationId: createOrganizationId("asset-portfolio-fixture"), principalId: "operator.synthetic",
      registeredClientId: randomUUID(), sessionId: randomUUID(), turnId: randomUUID(), deadline: 4000, isCurrent: () => true});
    assert.ok(turn);
    t.after(() => turn.withdraw());
    const original = createHeadlessToolBroker({managed, enablePlanReview: true, async forward() {
      forwarded++;
      return {ok: false, code: "headless.forbidden"};
    }});
    const destinationField = {id: "workspace", kind: "resource", label: "Destination workspace", required: true,
      choices: [{id: "current", label: "Inventory workspace"}, {id: "test", label: "Testing workspace"}]};
    const broker = createHeadlessQuestionToolBroker({broker: original, turn, isCurrent: () => true, templates: [{id: "workspace",
      proposal: {kind: "form", purpose: "resource-selection", title: "Choose a destination workspace", explanation: "Choose where to prepare the release.",
        fields: [destinationField]}}]});
    assert.ok(broker);
    const tool = HEADLESS_QUESTION_TOOL_NAME;
    const tools = broker.describe({toolNames: [tool, "aisb_read_system"], guideIds: []})?.tools;
    assert.ok(tools);
    const {session, control, protocol, waitForRequest} = providerFixture(t, tools, "Ask for the destination workspace when it is missing.");
    const missingDestination = "Reuse the selected assets to build and test an inventory form. I have not chosen a workspace to receive the release.";
    const pending = session.reply({kind: "user", text: missingDestination}, control);
    await waitForRequest();
    protocol.tool(tool, JSON.stringify({templateId: "workspace"}));
    const response = await pending;
    assert.equal(response.kind, "tool-call");
    const questionCall = {name: response.call.name, argumentsJson: response.call.argumentsJson};
    const questionResult = await broker.call(questionCall, control);
    assert.equal(questionResult.kind, "reply");
    assert.equal(questionResult.isError, false);
    const shown = turn.read();
    assert.equal(shown.kind, "pending");
    assert.equal(shown.question.kind, "form");
    assert.deepEqual(shown.question.fields, [destinationField]);
    assert.deepEqual(JSON.parse(questionResult.resultJson), {ok: true, version: HEADLESS_USER_INPUT_VERSION,
      inputRequired: {templateId: "workspace", target: shown.question.target}});
    const proposedRelease = {name: "aisb_read_system", argumentsJson: JSON.stringify({...scope, releaseRequest})};
    assert.deepEqual(await broker.call(proposedRelease, control), {kind: "not-dispatched", code: "headless.busy"});
    assert.deepEqual(await broker.call(questionCall, control), questionResult);
    assert.equal(issued, 1);
    assert.equal(forwarded, 0);
    assert.equal(protocol.snapshot().calls, 1);
  });
}
