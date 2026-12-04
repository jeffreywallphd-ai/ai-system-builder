import assert from "node:assert/strict";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildId, normalizeSystemBuildDigest} from "../../../../contracts/system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId, type SystemBuilderRecord} from "../../../../contracts/system-builder";
import {SYSTEM_PUBLISHED_LIFECYCLE_SCHEMA_VERSION, type SystemDeployment, type SystemDeploymentRun, type SystemPublishedLifecycleAction, type SystemPublishedLifecycleProjection} from "../../../../contracts/system-deployment";
import {HEADLESS_CONTRACT_VERSION, readHeadlessSystemOperationPlanRequest, readHeadlessSystemLifecycleInputsRequest,
  type HeadlessSystemOperationPreparationRequest, type HeadlessSystemResourceReference,
  type HeadlessSystemLifecycleInputs} from "../../../../contracts/headless";
import type {HeadlessSystemLifecycleAuthority} from "../../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import type {SystemPublishedLifecycleHostPolicy} from "../../../../application/use-cases/system-deployment/system-published-lifecycle.use-cases";
import {composeHeadlessPublishedSystemLifecycleRead, type HeadlessPublishedSystemLifecycleReadOptions} from "../headlessPublishedSystemLifecycleRead";
import {composeHeadlessSystemOperationPreparation, type HeadlessSystemOperationPreparationOptions} from "../headlessSystemOperationPreparation";

const organizationId = createOrganizationId("organization.operations"), workspaceId = createWorkspaceId("workspace.operations"),
  systemId = normalizeSystemBuilderSystemId("system.operations"), revisionId = normalizeSystemBuilderRevisionId("revision.1"),
  releaseId = normalizeSystemReleaseId("release.operations"), hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
const host = "14ac2fc6-adf1-4479-b2f1-e220f76455c1" as HeadlessSystemOperationPreparationRequest["input"]["hostIncarnationId"];
const request: HeadlessSystemOperationPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-operation",
  input: {hostIncarnationId: host, workspaceId, releaseId, action: "install", expectedRevision: "not-installed", idempotencyKey: "d2e1d7ee-11be-4744-9bed-b31cc020cab0"}};
const denied = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"}, stale = {ok: false, code: "headless.stale"};
const model: HeadlessSystemResourceReference = {instanceId: "node.model", kind: "model-record", modelRecordId: "model.saved", modelRevisionDigest: hash};
function fixture(action: SystemPublishedLifecycleAction = "install") {
  const state = {live: true, allowed: true, operationalAllowed: true, resourceAllowed: true, archived: false,
    factories: 0, statusReads: 0, inputReads: 0, policyReads: 0, effects: 0, deploymentReads: 0,
    deployment: undefined as SystemDeployment | undefined, scopes: [] as string[][],
    previous: undefined as SystemDeployment | undefined, candidates: [] as readonly SystemDeployment[],
    runs: [] as readonly SystemDeploymentRun[], priorRuns: [] as readonly SystemDeploymentRun[],
    resources: [] as HeadlessSystemResourceReference[], relatedResources: [] as HeadlessSystemResourceReference[], observations: 0,
    sourceHook: undefined as ((count: number) => void | Promise<void>) | undefined,
    statusHook: undefined as ((count: number) => void | Promise<void>) | undefined,
    policyHook: undefined as ((count: number) => void) | undefined,
    deploymentHook: undefined as ((count: number) => void | Promise<void>) | undefined,
    resourceHook: undefined as (() => void | Promise<void>) | undefined,
    changeSource: undefined as ((value: Extract<HeadlessSystemLifecycleInputs, {kind: "release"}>) => unknown) | undefined,
    observer: undefined as Parameters<HeadlessPublishedSystemLifecycleReadOptions["getInputs"]>[0] | undefined};
  const policy: SystemPublishedLifecycleHostPolicy = {hostTargetId: "local-desktop", deploymentProfile: "local-desktop", hostApiVersion: "1.0.0",
    hostCapabilities: [], sandboxQualified: false, installationPolicy: {allowedCapabilities: [], allowedSecretReferences: [],
      egress: {mode: "deny-all", allowedOrigins: []}, quotas: {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024, maximumConcurrentRuns: 1}}};
  if (action !== "install") state.deployment = {organizationId, workspaceId, releaseId, hostTargetId: policy.hostTargetId,
    releaseDigest: hash,
    deploymentProfile: policy.deploymentProfile, status: action === "activate" || action === "uninstall" ? "inactive" : "active",
    deploymentId: "deployment.original", revision: 2, policy: structuredClone(policy.installationPolicy)} as SystemDeployment;
  if (action === "stop") state.runs = [{organizationId, workspaceId, releaseId, deploymentId: state.deployment!.deploymentId,
    runId: "run.original", revision: 0, status: "running", cancellationRequested: false} as SystemDeploymentRun];
  const authority: HeadlessSystemLifecycleAuthority = {hostIncarnationId: host, clientId: "e56ca681-8c0c-486f-a2c5-cf86891884d3",
    context: {organizationId, principalId: "issuer|subject:opaque/path", workspaceId}, isCurrent: () => state.live, stillAllowed: async () => state.allowed};
  const lifecycle: SystemPublishedLifecycleProjection = {schemaVersion: SYSTEM_PUBLISHED_LIFECYCLE_SCHEMA_VERSION, releaseId,
    state: action === "install" ? "not-installed" : action === "stop" ? "running" : action === "activate" || action === "uninstall" ? "inactive-stopped" : "active-stopped",
    revision: action === "install" ? "not-installed" : action === "stop" ? "deployment:2:session:0" : "deployment:2:session:none", eligibleActions: [action], health: "stopped", diagnostics: []};
  const target = {...request, input: {...request.input, action, expectedRevision: lifecycle.revision}};
  const resourceAccess: HeadlessPublishedSystemLifecycleReadOptions["resourceAccess"] = {async authorize(workspace, resource) {
    assert.equal(workspace, workspaceId); assert.ok(Object.isFrozen(resource)); await state.resourceHook?.();
    if (!state.resourceAllowed) throw Error("PRIVATE resource failure"); state.observations++;
  }};
  const inputs = (operation: boolean): HeadlessPublishedSystemLifecycleReadOptions["getInputs"] => observe => {
    state.factories++; if (operation) state.observer = observe;
    return {async execute(input, child) {
      const parsed = readHeadlessSystemLifecycleInputsRequest(input, host); assert.equal(parsed.ok, true);
      if (!parsed.ok || parsed.request.input.selection.kind !== "release") throw Error("Original release selection expected.");
      const selectedRelease = parsed.request.input.selection.releaseId, related = selectedRelease !== releaseId;
      assert.ok(selectedRelease === releaseId || operation && (state.previous?.releaseId === selectedRelease ||
        state.candidates.some(candidate => candidate.releaseId === selectedRelease)));
      assert.deepEqual(input, {version: HEADLESS_CONTRACT_VERSION, operation: "systems.lifecycle-inputs",
        input: {hostIncarnationId: host, workspaceId, selection: {kind: "release", releaseId: selectedRelease}}});
      assert.ok(Object.isFrozen(child)); assert.ok(Object.isFrozen(input));
      if (operation) {state.inputReads++; await state.sourceHook?.(state.inputReads);}
      const resources = related ? state.relatedResources : state.resources;
      for (const resource of resources) await observe(workspaceId, resource);
      const value: Extract<HeadlessSystemLifecycleInputs, {kind: "release"}> = {workspaceId,
        systemId: related ? normalizeSystemBuilderSystemId("system.previous") : systemId,
        revisionId: related ? normalizeSystemBuilderRevisionId("revision.previous") : revisionId, kind: "release",
        effects: "none", executionReadiness: "not-checked", releaseId: selectedRelease,
        sourceBuildId: normalizeSystemBuildId(related ? "build.previous" : "build.1"),
        resources, lockDigest: hash, releaseDigest: hash, assurance: "repeatable", artifactCount: 1};
      return {ok: true, value: (operation && state.changeSource ? state.changeSource(value) : value) as typeof value};
    }};
  };
  const status = composeHeadlessPublishedSystemLifecycleRead({organizationId, resourceAccess, getInputs: inputs(false),
    workspaceAccess: {async authorize() {}}, lifecycleAccess: {async authorize() {return state.allowed;}},
    systems: {async readRecord() {return {systemId, targetWorkspaceId: workspaceId,
      status: state.archived ? "archived" : "validated", currentRevisionId: "revision.newer"} as SystemBuilderRecord;}},
    getLifecycle() {return {async execute() {state.statusReads++; await state.statusHook?.(state.statusReads); return {ok: true, value: lifecycle};}};}});
  const options: HeadlessSystemOperationPreparationOptions = {organizationId, status, getInputs: inputs(true), resourceAccess,
    deployments: {async readCurrentDeployment(org, workspace, release, targetId) {
      assert.equal(org, organizationId); assert.equal(workspace, workspaceId); assert.equal(release, releaseId); assert.equal(targetId, policy.hostTargetId);
      state.deploymentReads++; await state.deploymentHook?.(state.deploymentReads); return state.deployment;
    }, async readDeployment(org, workspace, id) {
      assert.equal(org, organizationId); assert.equal(workspace, workspaceId); assert.equal(id, state.deployment?.previousDeploymentId); return state.previous;
    }, async listDeployments(org, workspace) {
      assert.equal(org, organizationId); assert.equal(workspace, workspaceId); return state.candidates;
    }, async listRuns(org, workspace, id) {
      assert.equal(org, organizationId); assert.equal(workspace, workspaceId); return id === state.deployment?.deploymentId ? state.runs : state.priorRuns;
    }},
    async authorize(workspace, scopes) {assert.equal(workspace, workspaceId); assert.ok(Object.isFrozen(scopes));
      state.scopes.push([...scopes]); return state.operationalAllowed;},
    getHostPolicy() {state.policyReads++; state.policyHook?.(state.policyReads); return policy;}};
  return {state, policy, authority, target, lifecycle, options, prepare: composeHeadlessSystemOperationPreparation(options)};
}

test("preparation binds all original six operations, trusted policy and existing limits without effects", async () => {
  for (const action of ["install", "activate", "deactivate", "start", "stop", "uninstall"] as const) {
    const f = fixture(action), result = await f.prepare.execute(f.target, f.authority); assert.equal(result.ok, true);
    if (!result.ok) throw Error("Original operational proposal expected.");
    const draft = result.value.proposal.request;
    assert.deepEqual(draft.input.limits, f.policy.installationPolicy.quotas);
    assert.deepEqual(result.value.summary.lifecycleActions, action === "install" ? ["install", "activate"] : [action]);
    assert.equal(result.value.summary.runtimeData, action === "uninstall" ? "retained" : "not-deleted");
    assert.equal(result.value.summary.windowAuthority, "not-granted"); assert.equal(result.value.approval, "required");
    assert.equal(draft.input.lifecycle.operationalAuthority, "not-granted");
    assert.equal(readHeadlessSystemOperationPlanRequest(draft, host).ok, true);
    assert.equal(f.state.effects, 0); assert.equal(f.state.inputReads, 2); assert.equal(f.state.statusReads, 2); assert.equal(f.state.policyReads, 2);
    assert.ok(Object.isFrozen(draft.input.limits)); assert.notEqual(draft.input.limits, f.policy.installationPolicy.quotas);
    assert.doesNotMatch(JSON.stringify(result), /installationPolicy|allowedSecretReferences|issuer\|subject|launchDescriptor|diagnostics/);
  }
});

test("same scoped intent is deterministic and changed trusted host policy changes the fingerprint", async () => {
  const f = fixture(), first = await f.prepare.execute(f.target, f.authority), second = await f.prepare.execute(f.target, f.authority);
  assert.deepEqual(first, second);
  (f.policy.installationPolicy.quotas as {maximumRunSeconds: number}).maximumRunSeconds = 301;
  const changed = await f.prepare.execute(f.target, f.authority); assert.equal(changed.ok, true);
  if (!first.ok || !changed.ok) throw Error("Valid proposals expected.");
  assert.notEqual(first.value.proposal.sourceFingerprint, changed.value.proposal.sourceFingerprint);
  assert.notEqual(first.value.proposal.request.input.hostPolicyDigest, changed.value.proposal.request.input.hostPolicyDigest);
});

test("same-revision replacement runs cannot reuse exact Stop intent", async () => {
  const f = fixture("stop"), first = await f.prepare.execute(f.target, f.authority); assert.equal(first.ok, true);
  f.state.runs = [{...f.state.runs[0], runId: "run.replacement" as SystemDeploymentRun["runId"]}];
  const second = await f.prepare.execute(f.target, f.authority); assert.equal(second.ok, true);
  if (!first.ok || !second.ok) throw Error("Exact Stop metadata expected.");
  assert.notEqual(first.value.proposal.request.input.selectedRunDigest, second.value.proposal.request.input.selectedRunDigest);
  assert.notEqual(first.value.proposal.request.input.operationContextDigest, second.value.proposal.request.input.operationContextDigest);
  assert.notEqual(first.value.proposal.sourceFingerprint, second.value.proposal.sourceFingerprint);
  assert.equal(first.value.proposal.request.input.expectedRevision, second.value.proposal.request.input.expectedRevision);
  assert.doesNotMatch(JSON.stringify([first, second]), /run\.original|run\.replacement|deployment\.original/);
  const race = fixture("stop"); race.state.deploymentHook = count => {if (count === 2)
    race.state.runs = [{...race.state.runs[0], runId: "run.changed" as SystemDeploymentRun["runId"]}];};
  assert.deepEqual(await race.prepare.execute(race.target, race.authority), stale);
});

test("Install and Activate bind actual affected release source and permission without private runtime identities", async () => {
  for (const action of ["install", "activate"] as const) {
    const f = fixture(action), prior = {...fixture("start").state.deployment!, releaseId: normalizeSystemReleaseId("release.previous"),
      deploymentId: "deployment.previous" as SystemDeployment["deploymentId"], status: "active" as const};
    f.state.relatedResources = [{...model, instanceId: "node.previous-model"}];
    if (action === "install") f.state.candidates = [prior];
    else {f.state.deployment = {...f.state.deployment!, previousDeploymentId: prior.deploymentId}; f.state.previous = prior;}
    f.state.priorRuns = [{organizationId, workspaceId, releaseId: prior.releaseId, deploymentId: prior.deploymentId,
      runId: "run.previous" as SystemDeploymentRun["runId"], revision: 0, status: "running", cancellationRequested: false} as SystemDeploymentRun];
    const result = await f.prepare.execute(f.target, f.authority); assert.equal(result.ok, true);
    if (!result.ok) throw Error("Original related-release scope expected.");
    assert.equal(result.value.proposal.request.input.relatedRelease?.releaseId, prior.releaseId);
    assert.equal(result.value.summary.previousDeployment, "stop-and-deactivate");
    assert.ok(result.value.requiredScopes.includes("model:read")); assert.equal(f.state.inputReads, 4);
    assert.doesNotMatch(JSON.stringify(result), /deployment\.previous|run\.previous|installationPolicy/);
    assert.equal(f.state.effects, 0);
    f.state.resourceAllowed = false; assert.deepEqual(await f.prepare.execute(f.target, f.authority), denied);
  }
});

test("changing a prior installation or its source suppresses a proposal even when current lifecycle revision is unchanged", async () => {
  const build = () => {
    const f = fixture("activate"), prior = {...fixture("start").state.deployment!, releaseId: normalizeSystemReleaseId("release.previous"),
      deploymentId: "deployment.previous" as SystemDeployment["deploymentId"], status: "active" as const};
    f.state.deployment = {...f.state.deployment!, previousDeploymentId: prior.deploymentId}; f.state.previous = prior; return f;
  };
  const replacement = build(); replacement.state.deploymentHook = count => {if (count === 2) {
    replacement.state.previous = {...replacement.state.previous!, deploymentId: "deployment.changed" as SystemDeployment["deploymentId"]};
    replacement.state.deployment = {...replacement.state.deployment!, previousDeploymentId: replacement.state.previous.deploymentId};
  }};
  assert.deepEqual(await replacement.prepare.execute(replacement.target, replacement.authority), stale);
  const source = build(); source.state.changeSource = value => value.releaseId === source.state.previous?.releaseId && source.state.inputReads >= 4
    ? {...value, releaseDigest: normalizeSystemBuildDigest("sha256:" + "b".repeat(64))} : value;
  assert.deepEqual(await source.prepare.execute(source.target, source.authority), stale);
  const foreign = build(); foreign.state.previous = {...foreign.state.previous!, hostTargetId: "other-host"};
  assert.deepEqual(await foreign.prepare.execute(foreign.target, foreign.authority), {ok: false, code: "headless.source-not-ready"});
});

test("installed release and profile identity changes cannot reuse an otherwise identical context", async () => {
  for (const patch of [{releaseDigest: normalizeSystemBuildDigest("sha256:" + "c".repeat(64))}, {deploymentProfile: "campus-server"}]) {
    const f = fixture("start"); f.state.deploymentHook = count => {if (count === 2) Object.assign(f.state.deployment!, patch);};
    assert.deepEqual(await f.prepare.execute(f.target, f.authority), stale);
  }
});

test("stable installed release digests must match the actual authorized current and affected source", async () => {
  const mismatch = normalizeSystemBuildDigest("sha256:" + "d".repeat(64));
  const current = fixture("start"); current.state.deployment = {...current.state.deployment!, releaseDigest: mismatch};
  assert.deepEqual(await current.prepare.execute(current.target, current.authority), {ok: false, code: "headless.source-not-ready"});
  const prior = fixture("activate"), earlier = {...fixture("start").state.deployment!, releaseId: normalizeSystemReleaseId("release.previous"),
    deploymentId: "deployment.previous" as SystemDeployment["deploymentId"], releaseDigest: mismatch, status: "active" as const};
  prior.state.deployment = {...prior.state.deployment!, previousDeploymentId: earlier.deploymentId}; prior.state.previous = earlier;
  assert.deepEqual(await prior.prepare.execute(prior.target, prior.authority), {ok: false, code: "headless.source-not-ready"});
  assert.equal(current.state.effects, 0); assert.equal(prior.state.effects, 0);
});

test("existing operations bind original saved deployment limits instead of current installation defaults", async () => {
  const f = fixture("start"); (f.state.deployment!.policy.quotas as any).maximumRunSeconds = 60;
  (f.state.deployment!.policy.quotas as any).maximumMemoryMiB = 256;
  const first = await f.prepare.execute(f.target, f.authority); assert.equal(first.ok, true);
  if (!first.ok) throw Error("Exact persisted policy expected.");
  assert.equal(first.value.proposal.request.input.limits.maximumRunSeconds, 60);
  assert.equal(first.value.proposal.request.input.limits.maximumMemoryMiB, 256);
  assert.equal(f.policy.installationPolicy.quotas.maximumRunSeconds, 300);
  assert.doesNotMatch(JSON.stringify(first), /deployment\.original|allowedSecretReferences/);
  (f.state.deployment as any).deploymentId = "deployment.replacement";
  const second = await f.prepare.execute(f.target, f.authority); assert.equal(second.ok, true);
  if (!second.ok) throw Error("Replacement metadata expected.");
  assert.notEqual(first.value.proposal.request.input.operationPolicyDigest, second.value.proposal.request.input.operationPolicyDigest);
  assert.notEqual(first.value.proposal.sourceFingerprint, second.value.proposal.sourceFingerprint);
});

test("missing, foreign, changed or active deployment policy cannot become approved intent", async () => {
  const missing = fixture("start"); missing.state.deployment = undefined;
  assert.deepEqual(await missing.prepare.execute(missing.target, missing.authority), stale);
  const installed = fixture(); installed.state.deployment = {organizationId} as SystemDeployment;
  assert.deepEqual(await installed.prepare.execute(installed.target, installed.authority), stale);
  for (const field of ["organizationId", "workspaceId", "releaseId", "hostTargetId"]) {
    const f = fixture("start"); (f.state.deployment as any)[field] = "foreign";
    assert.deepEqual(await f.prepare.execute(f.target, f.authority), {ok: false, code: "headless.source-not-ready"});
  }
  for (const change of [(f: ReturnType<typeof fixture>) => {(f.state.deployment as any).deploymentId = "deployment.changed";},
    (f: ReturnType<typeof fixture>) => {(f.state.deployment as any).revision = 3;},
    (f: ReturnType<typeof fixture>) => {(f.state.deployment!.policy.quotas as any).maximumRunSeconds = 61;}]) {
    const f = fixture("start"); f.state.deploymentHook = count => {if (count === 2) change(f);};
    assert.deepEqual(await f.prepare.execute(f.target, f.authority), stale);
  }
  const active = fixture("start"); let traps = 0;
  Object.defineProperty(active.state.deployment, "policy", {enumerable: true, get() {traps++; return active.policy.installationPolicy;}});
  assert.deepEqual(await active.prepare.execute(active.target, active.authority), unavailable); assert.equal(traps, 0);
  const hidden = fixture("start"); Object.defineProperty(hidden.state.deployment, "launchDescriptor", {
    enumerable: true, get() {traps++; throw Error("Private descriptor must not be copied.");}});
  assert.equal((await hidden.prepare.execute(hidden.target, hidden.authority)).ok, true); assert.equal(traps, 0);
});

test("original zero revision and legacy host-target fallback remain eligible without borrowing a foreign target", async () => {
  const f = fixture("activate"); delete (f.state.deployment as any).hostTargetId; (f.state.deployment as any).revision = 0;
  (f.lifecycle as any).revision = "deployment:0:session:none";
  const target = {...f.target, input: {...f.target.input, expectedRevision: f.lifecycle.revision}};
  const result = await f.prepare.execute(target, f.authority); assert.equal(result.ok, true);
  if (!result.ok) throw Error("Original legacy deployment should remain eligible.");
  assert.deepEqual(result.value.proposal.request.input.limits, f.state.deployment!.policy.quotas);
  const foreign = fixture("activate"); (foreign.state.deployment as any).hostTargetId = "foreign-host";
  assert.deepEqual(await foreign.prepare.execute(foreign.target, foreign.authority), {ok: false, code: "headless.source-not-ready"});
  const explicit = fixture("activate"); let traps = 0;
  Object.defineProperty(explicit.state.deployment, "deploymentProfile", {enumerable: true, get() {traps++; throw Error("Operation context requires passive profile metadata.");}});
  assert.deepEqual(await explicit.prepare.execute(explicit.target, explicit.authority), unavailable); assert.equal(traps, 0);
  for (const revision of [-1, 0.5, Infinity]) {
    const invalid = fixture("activate"); (invalid.state.deployment as any).revision = revision;
    assert.deepEqual(await invalid.prepare.execute(invalid.target, invalid.authority), unavailable);
  }
});

test("operational scope, exact actor and original source eligibility remain required", async () => {
  for (const change of [(f: ReturnType<typeof fixture>) => {f.state.operationalAllowed = false;},
    (f: ReturnType<typeof fixture>) => {f.state.allowed = false;}, (f: ReturnType<typeof fixture>) => {f.state.live = false;},
    (f: ReturnType<typeof fixture>) => {(f.authority.context as any).workspaceId = "workspace.foreign";},
    (f: ReturnType<typeof fixture>) => {(f.authority.context as any).organizationId = "organization.foreign";}]) {
    const f = fixture(); change(f); assert.deepEqual(await f.prepare.execute(f.target, f.authority), denied);
    assert.equal(f.state.factories, 0); assert.equal(f.state.effects, 0);
  }
  const ineligible = fixture(); (ineligible.lifecycle as any).eligibleActions = [];
  assert.deepEqual(await ineligible.prepare.execute(ineligible.target, ineligible.authority), stale);
  const revision = fixture(); assert.deepEqual(await revision.prepare.execute({...revision.target,
    input: {...revision.target.input, expectedRevision: "deployment:99:session:none"}}, revision.authority), stale);
  const archived = fixture(); archived.state.archived = true;
  assert.deepEqual(await archived.prepare.execute(archived.target, archived.authority), {ok: false, code: "headless.source-not-ready"});
});

test("source, lifecycle and original host-policy drift cannot become stable approval intent", async () => {
  const source = fixture(); source.state.changeSource = value => ({...value, artifactCount: source.state.inputReads});
  assert.deepEqual(await source.prepare.execute(source.target, source.authority), stale);
  const status = fixture(); status.state.statusHook = count => {if (count === 2) (status.lifecycle as any).health = "unknown";};
  assert.deepEqual(await status.prepare.execute(status.target, status.authority), stale);
  const policy = fixture(); policy.state.policyHook = count => {if (count === 2) (policy.policy.installationPolicy.quotas as any).maximumMemoryMiB = 513;};
  assert.deepEqual(await policy.prepare.execute(policy.target, policy.authority), stale);
  const foreign = fixture(); foreign.state.changeSource = value => ({...value, revisionId: "revision.foreign"});
  assert.deepEqual(await foreign.prepare.execute(foreign.target, foreign.authority), {ok: false, code: "headless.source-not-ready"});
});

test("permission and caller loss across awaits latch and suppress private errors", async () => {
  for (const stage of ["source", "status", "policy", "resource"] as const) {
    const f = fixture(); f.state.resources = [model]; const deny = () => {f.state.allowed = false;};
    if (stage === "source") f.state.sourceHook = deny;
    if (stage === "status") f.state.statusHook = deny;
    if (stage === "policy") f.state.policyHook = deny;
    if (stage === "resource") f.state.resourceHook = deny;
    assert.deepEqual(await f.prepare.execute(f.target, f.authority), denied); assert.equal(f.state.effects, 0);
  }
  const caller = fixture(); caller.state.sourceHook = () => {(caller.authority.context as any).principalId = "foreign.actor";};
  assert.deepEqual(await caller.prepare.execute(caller.target, caller.authority), denied);
  const throwing = fixture(); throwing.state.sourceHook = () => {throw Error("PRIVATE source failure");};
  assert.deepEqual(await throwing.prepare.execute(throwing.target, throwing.authority), unavailable);
});

test("original locked Model resources require Model scope and final authorization without model calls", async () => {
  const f = fixture(); f.state.resources = [model]; const result = await f.prepare.execute(f.target, f.authority);
  assert.equal(result.ok, true); assert.ok(f.state.scopes.some(scopes => scopes.includes("model:read"))); assert.equal(f.state.effects, 0);
  const deniedModel = fixture(); deniedModel.state.resources = [model]; deniedModel.state.resourceAllowed = false;
  assert.deepEqual(await deniedModel.prepare.execute(deniedModel.target, deniedModel.authority), denied);
  const unseen = fixture(); unseen.state.changeSource = value => ({...value, resources: [model]});
  assert.deepEqual(await unseen.prepare.execute(unseen.target, unseen.authority), denied); assert.equal(unseen.state.statusReads, 0);
  const prior = f.state.observations; await assert.rejects(f.state.observer!(workspaceId, model)); assert.equal(f.state.observations, prior);
});

test("active, Proxy, missing and malformed trusted configuration remains unavailable without traps", async () => {
  const f = fixture(); let traps = 0;
  const active = {...f.options}; Object.defineProperty(active, "getHostPolicy", {enumerable: true, get() {traps++; return f.options.getHostPolicy;}});
  assert.deepEqual(await composeHeadlessSystemOperationPreparation(active).execute(f.target, f.authority), unavailable);
  const nested = new Proxy({...f.target.input}, {ownKeys() {traps++; throw Error("PRIVATE trap");}});
  assert.equal((await f.prepare.execute({...f.target, input: nested}, f.authority)).ok, false);
  const policy = {...f.policy}; Object.defineProperty(policy, "installationPolicy", {enumerable: true, get() {traps++; return f.policy.installationPolicy;}});
  assert.deepEqual(await composeHeadlessSystemOperationPreparation({...f.options, getHostPolicy: () => policy}).execute(f.target, f.authority), unavailable);
  assert.deepEqual(await composeHeadlessSystemOperationPreparation({...f.options, status: {} as any}).execute(f.target, f.authority), unavailable);
  assert.equal(traps, 0); assert.equal(f.state.effects, 0);
});

test("quota and metadata bounds deny instead of changing original limits", async () => {
  for (const maximumMemoryMiB of [0, -1, NaN, Infinity, 1.5]) {
    const f = fixture(); (f.policy.installationPolicy.quotas as any).maximumMemoryMiB = maximumMemoryMiB;
    assert.deepEqual(await f.prepare.execute(f.target, f.authority), unavailable); assert.equal(f.state.statusReads, 0);
  }
  const excessive = fixture(); excessive.state.resources = Array.from({length: 65}, (_, i) => ({...model, instanceId: `node.${i}`}));
  assert.deepEqual(await excessive.prepare.execute(excessive.target, excessive.authority), denied);
  const oversized = fixture(); (oversized.policy as any).hostCapabilities = ["x".repeat(201)];
  assert.deepEqual(await oversized.prepare.execute(oversized.target, oversized.authority), unavailable);
});
