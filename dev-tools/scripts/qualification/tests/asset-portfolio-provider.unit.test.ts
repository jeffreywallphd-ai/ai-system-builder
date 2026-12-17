import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {createOpenAIFrontierAssistantAdapter} from "../../../../modules/adapters/model/frontier/createOpenAIFrontierAssistantAdapter";
import {createHeadlessToolBroker} from "../../../../modules/adapters/transport/headless-mcp/createHeadlessToolBroker";
import {HEADLESS_QUESTION_TOOL_NAME} from "../../../../modules/application/services/headless-user-input/headless-question-tool-broker";
import {createHeadlessUserInputService} from "../../../../modules/application/services/headless-user-input/headless-user-input.service";
import {composeInAppQuestionToolView, composeInAppQuestionTurn} from "../../../../modules/hosts/shared/composition/composeInAppQuestionTurn";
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
  test(`${managed ? "server" : "Desktop"} Asset protocol waits for the destination answer and grants no publication permission`, async t => {
    let issued = 0;
    let forwarded = 0;
    const service = createHeadlessUserInputService({now: () => 1000, issueId() {issued++; return randomUUID();}});
    const owner = {...scope, key: {}, organizationId: createOrganizationId("asset-portfolio-fixture"), principalId: "operator.synthetic",
      registeredClientId: randomUUID(), sessionId: randomUUID(), turnId: randomUUID(), deadline: 4000, isCurrent: () => true};
    const original = createHeadlessToolBroker({managed, enablePlanReview: true, async forward(request) {
      forwarded++;
      assert.equal(request.operation, "plan.run-step");
      assert.deepEqual(request.input, pendingStep);
      return {ok: false, code: "headless.forbidden"};
    }});
    const destinationField = {id: "workspace", kind: "resource", label: "Destination workspace", required: true,
      choices: [{id: "current", label: "Inventory workspace"}, {id: "test", label: "Testing workspace"}]};
    const turn = composeInAppQuestionTurn({store: service, owner, broker: original, now: () => 1000, templates: [{id: "workspace",
      proposal: {kind: "form", purpose: "resource-selection", title: "Choose a destination workspace", explanation: "Choose where to prepare the release.",
        fields: [destinationField]}}]});
    const broker = composeInAppQuestionToolView(original, owner.isCurrent);
    assert.ok(turn && broker);
    t.after(() => {turn.withdraw(); service.close();});
    const tool = HEADLESS_QUESTION_TOOL_NAME;
    const tools = broker.describe({toolNames: [tool, "aisb_read_system", "aisb_run_approved_build_step"], guideIds: []})?.tools;
    assert.ok(tools);
    const {session, control, protocol, waitForRequest} = providerFixture(t, tools, "Ask for the destination workspace when it is missing.");
    const missingDestination = "Reuse the selected assets to build and test an inventory form. I have not chosen a workspace to receive the release.";
    const pending = session.reply({kind: "user", text: missingDestination}, control);
    await waitForRequest();
    protocol.tool(tool, JSON.stringify({templateId: "workspace"}));
    const response = await pending;
    assert.equal(response.kind, "tool-call");
    const questionCall = {name: response.call.name, argumentsJson: response.call.argumentsJson};
    const invocation = turn.prepare(questionCall, control);
    assert.ok(invocation);
    const waiting = invocation.invoke();
    await new Promise<void>(resolve => setImmediate(resolve));
    const shown = turn.read(control);
    assert.equal(shown.kind, "pending");
    assert.equal(shown.question.kind, "form");
    assert.deepEqual(shown.question.fields, [destinationField]);
    assert.equal(await invocation.isSettled(), false);
    assert.equal(turn.prepare(questionCall, control), undefined, "The pending question cannot be replaced.");
    assert.equal(issued, 1);
    assert.equal(forwarded, 0);
    assert.equal(protocol.snapshot().calls, 1);

    const answer = {version: HEADLESS_USER_INPUT_VERSION, target: shown.question.target, kind: "answer" as const,
      values: [{fieldId: "workspace", value: "current"}]};
    assert.equal(turn.submit(answer, control).kind, "recorded");
    const questionResult = await waiting;
    assert.equal(questionResult.kind, "reply");
    assert.equal(questionResult.isError, false);
    const acceptedAnswer = {ok: true, version: HEADLESS_USER_INPUT_VERSION,
      inputResponse: {target: shown.question.target, status: "answered", values: answer.values}};
    assert.deepEqual(JSON.parse(questionResult.resultJson), acceptedAnswer);
    assert.equal(await invocation.isSettled(), true);
    assert.equal(forwarded, 0);

    const resume = session.reply({kind: "tool-result", callId: response.call.id, resultJson: questionResult.resultJson, isError: false}, control);
    await waitForRequest();
    assert.deepEqual(protocol.snapshot().result, acceptedAnswer);
    protocol.tool("aisb_run_approved_build_step", JSON.stringify(pendingStep));
    const proposed = await resume;
    assert.equal(proposed.kind, "tool-call");
    const denied = await broker.call({name: proposed.call.name, argumentsJson: proposed.call.argumentsJson}, control);
    assert.equal(denied.kind, "reply");
    assert.equal(denied.isError, true);
    assert.deepEqual(JSON.parse(denied.resultJson), {ok: false, code: "headless.forbidden"});
    const terminal = session.reply({kind: "tool-result", callId: proposed.call.id, resultJson: denied.resultJson, isError: true}, control);
    await waitForRequest();
    protocol.text();
    assert.equal((await terminal).kind, "message");
    assert.equal(await session.isSettled(), true);
    assert.equal(forwarded, 1);
  });
}
