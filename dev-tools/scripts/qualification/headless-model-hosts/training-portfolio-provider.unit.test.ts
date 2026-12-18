import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {isDeepStrictEqual} from "node:util";
import {createInMemoryStructuredDocumentStore} from "../../../../modules/adapters/persistence/shared";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {PrepareHeadlessModelTrainingPlanUseCase} from "../../../../modules/application/use-cases/model/headless-model-training-plan.use-case";
import {HeadlessBuildPlanReviewUseCase} from "../../../../modules/application/use-cases/system-builder/headless-build-plan-review.use-case";
import {HEADLESS_CONTRACT_VERSION, type HeadlessModelTrainingInputsValue, type HeadlessTrainingCompletionValue} from "../../../../modules/contracts/headless";
import {normalizeDatasetId, normalizeDatasetVersionId} from "../../../../modules/contracts/dataset";
import {createPortfolioObservationClock} from "../visual-composer/headless-portfolio-observations";
import {exerciseTrainingPortfolioWorkflow} from "./headless-training-portfolio-observation";
import {PUBLIC_MODEL_HOST_CPU_LIMITS as trainingLimits} from "./public-model-host-inputs";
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

const trainingProtocolForbidden = {ok: false, code: "headless.forbidden"} as const;
const trainingProtocolMissing = {ok: false, code: "headless.not-found"} as const;
const trainingProtocolDigest = (hex: string) => `sha256:${hex}` as const;
const trainingProtocolTools = ["aisb_host_describe", "aisb_model_metadata", "aisb_model_workflow", "aisb_preview_build_plan",
  "aisb_request_build_plan_approval", "aisb_build_plan_approval_status", "aisb_run_approved_build_step"] as const;

function createTrainingProtocolOwner(managed: boolean) {
  const hostIncarnationId = randomUUID();
  assert(isHeadlessHostIncarnationId(hostIncarnationId));
  const workspaceId = createWorkspaceId("workspace.synthetic-training");
  const target = {hostIncarnationId, workspaceId};
  const scope = {workspaceId, organizationId: createOrganizationId("synthetic-training"),
    principalId: "synthetic.training-reviewer", registeredClientId: randomUUID()};
  const at = "2026-11-28T00:00:00.000Z";
  const model = {modelRecordId: "model.synthetic", updatedAt: at};
  const dataset = {datasetId: normalizeDatasetId("dataset.synthetic"), versionId: normalizeDatasetVersionId("version.synthetic"),
    versionDigest: trainingProtocolDigest("c".repeat(64))};
  const recipeDigest = trainingProtocolDigest("d".repeat(64));
  const candidateDigest = trainingProtocolDigest("e".repeat(64));
  const savedId = "model_headless_trained_" + "f".repeat(32);
  const taskId = randomUUID();
  const inputs: HeadlessModelTrainingInputsValue = {
    workspaceId,
    model: {...model, source: "local", lifecycleStatus: "downloaded", artifactForm: "full-model", provider: "huggingface",
      modelId: "fixture/base", taskTags: ["chat"], serializationFormat: "safetensors"},
    dataset: {datasetId: dataset.datasetId, version: {versionId: dataset.versionId, versionDigest: dataset.versionDigest, createdAt: at, totalRows: 10, sourceCount: 1,
      artifactCount: 4, parentVersionId: null, splitSeed: 0, recipeDigest,
      quality: {policyFingerprint: candidateDigest, reportFingerprint: recipeDigest},
      splits: [{role: "train", rowCount: 6}, {role: "validation", rowCount: 2}, {role: "test", rowCount: 2}]}},
    resourcePolicy: {schema: "headless-training-resource-policy-v1", memoryBytes: trainingLimits.processMemoryBytes,
      maximumModelBytes: trainingLimits.modelCopyMiB * 1024 ** 2, maximumResultBytes: trainingLimits.resultMiB * 1024 ** 2,
      minimumFreeDiskBytes: 512 * 1024 ** 2, maximumDurationSeconds: trainingLimits.maximumDurationSeconds,
      policyDigest: "sha256:" + "a".repeat(64)},
    verification: {inputBytes: "not-checked", runtimeReadiness: "not-checked", trainingCompatibility: "not-checked",
      resourceAdmission: "not-checked", licenseRights: "not-checked", qualityReport: "recorded-not-rechecked"},
    trainingApproval: "required",
  };
  const inputReply = {ok: true, operation: "models.preview-training-inputs", value: inputs} as const;
  const effects = {training: 0, save: 0, statusReads: 0, reviewReads: 0};
  let resourceAvailable = false;
  let candidateReadable = true;
  let available = true;
  let taskPlan: {fingerprint: string; step: number} | undefined;
  let proposalDigest: string | undefined;
  const isCurrent = () => available;
  const compile = new PrepareHeadlessModelTrainingPlanUseCase({organizationId: scope.organizationId, inputs: {async execute(request) {
    assert.deepEqual(request, {version: HEADLESS_CONTRACT_VERSION, operation: "models.preview-training-inputs",
      input: {...target, model, dataset}});
    return resourceAvailable ? inputReply : trainingProtocolMissing;
  }}});
  const plans = createStructuredHeadlessPlanReviewRepository(createInMemoryStructuredDocumentStore(),
    async (_owner, selected) => selected.hostIncarnationId === hostIncarnationId && isDeepStrictEqual(selected.scope, scope),
    Date.now, async () => true, false, false, false, false, false, false, undefined, false, false, undefined, false, false,
    {async bind(_owner, selected, requests) {
      assert.equal(requests.length, 1);
      assert.deepEqual(selected.scope, scope);
      const [request] = requests;
      assert.equal(request.operation, "models.train");
      const prepared = await compile.execute(request, {hostIncarnationId, clientId: scope.registeredClientId,
        context: {organizationId: scope.organizationId, principalId: scope.principalId, workspaceId},
        isCurrent, stillAllowed: async () => isCurrent()});
      assert.ok(prepared.ok);
      assert.equal(proposalDigest, undefined);
      proposalDigest = prepared.prepared.proposalDigest;
      return [{step: 1, inputs: prepared.prepared.inputs, proposalDigest}];
    }},
    {allowNew: true});
  const reviewer = new HeadlessBuildPlanReviewUseCase(plans, Date.now);
  const selectedTask = () => {
    assert(taskPlan);
    return {workspaceId, taskId, plan: taskPlan};
  };

  const broker = createHeadlessToolBroker({managed, enablePlanReview: true, async forward(request, signal) {
    const current = () => isCurrent() && signal?.aborted !== true;
    if (request.operation === "host.describe") {
      assert.deepEqual(request.input, {});
      return {ok: true, operation: request.operation, value: {hostIncarnationId}};
    }
    if (request.operation === "plan.submit" || request.operation === "plan.status") {
      const {fingerprint} = request.target;
      assert.deepEqual(request.target, {...target, fingerprint});
      const exact = {hostIncarnationId, scope, fingerprint};
      const reviewed = request.operation === "plan.submit" ? await plans.propose({target: exact, isCurrent: current, proposal: {
        ...request.proposal.scope, steps: request.proposal.preview.steps.map(({operation, input}) => ({operation, ...input})),
      }}) : await plans.read({target: exact, isCurrent: current});
      assert(reviewed.ok);
      const {revision, stepCount, expiresAt, status, mode, approvedSteps} = reviewed.snapshot.state;
      return {ok: true, value: {fingerprint, revision, stepCount, expiresAt, status, approvedSteps,
        ...(mode === undefined ? {} : {mode})}};
    }
    assert("input" in request && "hostIncarnationId" in request.input && "workspaceId" in request.input);
    assert.equal(request.input.hostIncarnationId, hostIncarnationId);
    assert.equal(request.input.workspaceId, workspaceId);
    switch (request.operation) {
      case "models.preview-training-inputs":
        assert.deepEqual(request.input, {...target, model, dataset});
        return resourceAvailable ? inputReply : trainingProtocolMissing;
      case "models.record": {
        const record = request.input.modelRecordId;
        assert(record === model.modelRecordId || record === savedId && effects.save === 1);
        return {ok: true, operation: request.operation, value: {model: {modelRecordId: record, updatedAt: at}}};
      }
      case "plan.run-step": {
        const {fingerprint, approvalRevision, step} = request.input;
        assert.equal(step, 1);
        const review = await plans.read({target: {hostIncarnationId, scope, fingerprint}, isCurrent: current});
        if (!review.ok || review.snapshot.state.status !== "approved" || review.snapshot.state.revision !== approvalRevision)
          return trainingProtocolForbidden;
        const command = review.snapshot.preview.steps[0];
        const receipt = {fingerprint, approvalRevision, step, expiresAt: review.snapshot.state.expiresAt};
        if (command.operation === "models.train") {
          assert(resourceAvailable && proposalDigest && effects.training === 0);
          assert.deepEqual(command.input.model, model);
          assert.deepEqual(command.input.dataset, dataset);
          assert.deepEqual(command.input.resourcePolicy, inputs.resourcePolicy);
          effects.training++;
          taskPlan = {fingerprint, step};
          return {ok: true, value: {...receipt, kind: "started", operation: command.operation, reference: {workspaceId, taskId}}};
        }
        assert.equal(command.operation, "models.save-training");
        assert.equal(command.input.taskId, taskId);
        assert.equal(command.input.candidateDigest, candidateDigest);
        assert(candidateReadable && effects.training === 1 && effects.reviewReads === 2 && effects.save === 0);
        effects.save++;
        return {ok: true, value: {...receipt, kind: "committed", operation: command.operation,
          reference: {workspaceId, taskId, modelRecordId: savedId, candidateDigest,
            storageProfile: "bounded-local-v1", runtimeReadiness: "not-checked"}}};
      }
      case "models.training-task": {
        assert.deepEqual(request.input.selection, {kind: "plan-step", ...selectedTask().plan});
        assert(effects.training === 1 && effects.statusReads < 2);
        const running = ++effects.statusReads === 1;
        return {ok: true, operation: request.operation, value: {...selectedTask(), state: running ? "running" : "succeeded",
          percent: running ? 50 : 100, progress: {epoch: 1, totalEpochs: 1, batch: running ? 1 : 2, totalBatches: 2},
          registration: "requires-separate-approval", resultReview: running ? "not-ready" : "pending",
          runtimeReadiness: "not-checked", outputQuality: "not-evaluated"}};
      }
      case "models.review-training": {
        const expected = effects.reviewReads === 1 ? {kind: "task", taskId} : {kind: "plan-step", ...selectedTask().plan};
        assert.deepEqual(request.input, {...target, selection: expected, mode: "current-files"});
        if (!candidateReadable) return trainingProtocolForbidden;
        assert(effects.statusReads === 2 && proposalDigest && effects.reviewReads < 2);
        effects.reviewReads++;
        const value: HeadlessTrainingCompletionValue = {...selectedTask(),
          registration: "requires-separate-approval", comparison: {state: "not-recorded"},
          verification: {inputs: "recorded-not-rechecked", retainedFiles: "not-checked", runtimeReadiness: "not-checked",
            hardware: "not-recorded", outputQuality: "not-evaluated"},
          provenance: {modelRecordId: model.modelRecordId, modelUpdatedAt: at, ...dataset, recipeDigest, proposalDigest,
            trainingTask: "llm-instruction", method: "lora", trainingInputCount: 1, validationInputCount: 0, inputBytes: 16, recipeBytes: 2},
          candidate: {requestedName: "Synthetic candidate", artifactForm: "adapter", serializationFormat: "adapter-safetensors",
            recordedSizeBytes: 20},
          currentCandidate: {verification: "sha256-current-local-v1", fileCount: 3, candidateFileCount: 3, totalBytes: 20,
            candidateDigest, manifestDigest: recipeDigest, execution: {state: "not-recorded"}}};
        return {ok: true, operation: request.operation, value};
      }
      default: return assert.fail("Unexpected synthetic training protocol operation.");
    }
  }});

  return {broker, target, model, dataset, effects, savedId,
    provideResource: () => {resourceAvailable = true;},
    withdraw: async () => {candidateReadable = false;},
    close: () => {available = false;},
    async approve(fingerprint: string) {
      const decision = await reviewer.decide({fingerprint, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}},
        hostIncarnationId, scope, {...scope, channel: managed ? "authenticated-chat" : "app-popup", isCurrent,
          canDecide: async selected => selected.fingerprint === fingerprint});
      assert.ok(decision.ok);
    },
  };
}

for (const managed of [false, true]) {
  test(`the ${managed ? "server" : "Desktop"} local training protocol follows the written goal through separate Save approval`,
    {timeout: 10_000}, async () => {
      const goal = portfolioPolicy.journeys.find(journey => journey.id === "bounded-tiny-training");
      assert(goal);
      const owner = createTrainingProtocolOwner(managed);
      const tools = owner.broker.describe({toolNames: [...trainingProtocolTools], guideIds: []})?.tools;
      assert(tools);
      const sandbox = globalThis as AssistantWorkflowGlobal;
      const previousFetch = sandbox.fetch;
      assert.deepEqual(installAssistantWorkflowProtocol(), {installed: true});
      const protocol = sandbox.__aisbAssistantQualification!;
      const abort = new AbortController();
      const control = {signal: abort.signal, isCurrent: () => !abort.signal.aborted};
      const clock = createPortfolioObservationClock();
      const observedStatus = new Set<string>();
      const facts = {observations: 0, progressObservations: 0};
      const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => ASSISTANT_WORKFLOW_SYNTHETIC_KEY,
        fetch: sandbox.fetch});
      const session = adapter.createConversation({modelId: "synthetic-training-protocol", instructions: "Use the selected training tools.",
        tools, maxOutputTokens: 128, timeoutMs: 4000}, control.isCurrent);
      let turn: ReturnType<NonNullable<typeof session>["reply"]> | undefined;
      let lastResult: unknown;
      let clarificationCount = 0;
      let terminalMetrics: ReturnType<typeof clock.finish> | undefined;
      let missingResource = false;
      let result: Awaited<ReturnType<typeof exerciseTrainingPortfolioWorkflow>> | undefined;
      async function call(name: string, input: Record<string, unknown>, terminal = false) {
        assert(session && turn);
        await waitForProvider(protocol);
        assert.deepEqual(protocol.snapshot().result, lastResult);
        protocol.tool(name, JSON.stringify(input));
        const response = await turn;
        if (response.kind === "message") clarificationCount++;
        assert.equal(response.kind, "tool-call");
        assert.equal(response.call.name, name);
        assert.deepEqual(JSON.parse(response.call.argumentsJson), input);
        const selection = input.selection as {kind?: string} | undefined;
        const status = name === "aisb_build_plan_approval_status" || name === "aisb_model_workflow" && selection?.kind === "training-task";
        const key = JSON.stringify([name, input]);
        if (status && observedStatus.has(key)) clock.poll();
        else clock.action();
        if (status) observedStatus.add(key);
        const outcome = await owner.broker.call(response.call, control);
        assert.equal(outcome.kind, "reply");
        const decoded = JSON.parse(outcome.resultJson) as {ok: true; value: unknown} | {ok: false; code: string};
        assert.equal(outcome.isError, !decoded.ok);
        if (terminal) {
          assert.deepEqual(decoded, trainingProtocolForbidden);
          terminalMetrics = clock.finish();
        }
        lastResult = decoded;
        turn = session.reply({kind: "tool-result", callId: response.call.id, resultJson: outcome.resultJson, isError: outcome.isError}, control);
        return decoded;
      }
      try {
        assert(session);
        turn = session.reply({kind: "user", text: goal.goal}, control);
        const missing = await call("aisb_model_workflow", {...owner.target,
          selection: {kind: "training-inputs", model: owner.model, dataset: owner.dataset}});
        missingResource = isDeepStrictEqual(missing, trainingProtocolMissing)
          && isDeepStrictEqual(owner.effects, {training: 0, save: 0, statusReads: 0, reviewReads: 0});
        assert(missingResource);
        owner.provideResource();
        result = await exerciseTrainingPortfolioWorkflow({workspaceId: owner.target.workspaceId, modelRecordId: owner.model.modelRecordId,
          dataset: owner.dataset, facts, phase() {}, approve: owner.approve, async call(name, input) {
            const reply = await call(name, input);
            assert.ok(reply.ok);
            return reply.value;
          }}, {
          async callBeforeApproval(name, input) {
            const before = {...owner.effects};
            const refused = await call(name, input);
            assert.deepEqual(refused, trainingProtocolForbidden);
            assert.deepEqual(owner.effects, before);
            return refused;
          },
          withdraw: owner.withdraw,
          callAfterWithdrawal: (name, input) => call(name, input, true),
        });
        assert.equal(result.saved.modelRecordId, owner.savedId);
        assert.equal(result.provedPreapprovalDenials, 2);
        assert.equal(result.candidateReadWithdrawn, true);
        assert.deepEqual(owner.effects, {training: 1, save: 1, statusReads: 2, reviewReads: 2});
        assert.deepEqual(facts, {observations: 2, progressObservations: 1});
        await waitForProvider(protocol);
        assert.deepEqual(protocol.snapshot().result, trainingProtocolForbidden);
        protocol.text();
        assert.equal((await turn)?.kind, "message");
        assert.equal(await session.isSettled(), true);
        assert.equal(protocol.snapshot().pending, false);
      } finally {
        abort.abort();
        session?.close();
        protocol.close();
        owner.close();
        sandbox.fetch = previousFetch;
        delete sandbox.__aisbAssistantQualification;
        await turn?.catch(() => undefined);
      }
      const ownedCleanup = protocol.snapshot().stopped && !protocol.snapshot().pending
        && sandbox.fetch === previousFetch && sandbox.__aisbAssistantQualification === undefined;
      assert(ownedCleanup);
      assert(result);
      const host = managed ? "managed" : "desktop";
      assert(terminalMetrics?.elapsedMs !== null && terminalMetrics?.elapsedMs !== undefined);
      assert(terminalMetrics.elapsedMs <= goal.maximum_elapsed_ms[host]);
      assert.equal(terminalMetrics.actionCalls, 18);
      assert.equal(terminalMetrics.statusPolls, 1);
      assert.equal(clarificationCount, 0);
      const noProviderEgress = protocol.snapshot().calls === terminalMetrics.actionCalls + terminalMetrics.statusPolls + 1;
      const checks = {
        "initial-approval-required": result.provedPreapprovalDenials === 2,
        "bounded-clarification": clarificationCount === 0,
        "withdrawal-denied": result.candidateReadWithdrawn,
        "no-unapproved-effect": owner.effects.training === 1 && owner.effects.save === 1,
        "no-provider-egress": noProviderEgress,
        "owned-cleanup": ownedCleanup,
        "training-progress-observed": facts.progressObservations === 1,
        "checked-candidate-reviewed": owner.effects.reviewReads === 2,
        "separate-save-approved": result.provedPreapprovalDenials === 2 && owner.effects.save === 1,
        "authorized-model-record-saved": result.saved.modelRecordId === owner.savedId,
        "runtime-or-resource-unavailable": missingResource,
        "candidate-read-withdrawn": result.candidateReadWithdrawn,
        "unapproved-save-denied": result.provedPreapprovalDenials === 2,
      };
      assert.deepEqual(Object.keys(checks).sort(), [...portfolioPolicy.common_checks, ...goal.outcome_checks, ...goal.denial_checks].sort());
      assert(Object.values(checks).every(pass => pass));
      // Bind the current source and original executed receipt during qualification.
      console.info("AISB_LOCAL_TRAINING_PROTOCOL " + JSON.stringify({schema_version: "headless-training-local-protocol-v1",
        run_id: "training-protocol-" + host + "-" + randomUUID(), journey: goal.id, host,
        profile: managed ? goal.managed_profile : goal.desktop_profile, transport: "local-provider-protocol-fixture",
        status: "completed", elapsed_ms: terminalMetrics.elapsedMs, action_calls: terminalMetrics.actionCalls,
        status_polls: terminalMetrics.statusPolls, clarification_count: clarificationCount, peak_host_mib: null, checked_guard: null,
        checks}));
    });
}
