import assert from "node:assert/strict";
import test from "node:test";
import {normalizeAssetId, type AssetDefinition} from "../../../../contracts/asset";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId, type WorkspaceRecord} from "../../../../contracts/workspace";
import {normalizeAssetCompositionPlan, type AssetCompositionPlan} from "../../../../contracts/asset-composition";
import {normalizeEffectiveAssetProjectionRecord, type EffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../../../../contracts/headless/headless-protocol";
import type {HeadlessAssetCandidate, HeadlessAssetCompositionPreviewRequest} from "../../../../contracts/headless/headless-asset-composition-preview";
import {createCanonicalSystemBuilderStructure} from "../../../services/system-builder";
import {SystemBuilderModelAuthorityService} from "../../../services/system-builder";
import {createSystemBuilderModelBinding} from "../../../../contracts/system-builder";
import type {ModelInventoryRecord} from "../../../../contracts/model";
import {AssetRegistryReadFacade} from "../../../services/asset/asset-registry-read-facade.service";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalAssetDefinitionRepositoryAdapter, createLocalAssetInstanceRepositoryAdapter, createLocalAssetCompositionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {WorkspaceAssetRegistryReadFacade} from "../../../services/asset/workspace-asset-registry-read-facade.service";
import {ListWorkspaceSystemPackActivationsUseCase} from "../../workspace/list-workspace-system-pack-activations.use-case";
import {createSystemFoundationWorkspaceActivation} from "../../workspace/workspace-system-pack-activation-policy";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION} from "../../../services/asset-packs/system-packs/system-foundation-pack.constants";
import {PreviewHeadlessAssetCompositionUseCase} from "../headless-asset-composition-preview.use-case";

const organizationId = createOrganizationId("preview-org"), workspaceId = createWorkspaceId("preview-workspace"), principalId = "preview-principal";
const host = "9415659d-e5dc-4969-8780-1bb5f9cb1a2b" as HeadlessHostIncarnationId, at = "2026-11-30T00:00:00.000Z";
const denied = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"};
const ref = (id: string) => ({kind: "asset-definition-version" as const, id: normalizeAssetId(id), version: "1.0.0"});
const definition = (id: string, assetType: AssetDefinition["assetType"], ports: AssetDefinition["ports"] = []): AssetDefinition => ({
  definitionId: normalizeAssetId(id), version: "1.0.0", assetType, assetFamily: "behavioral", displayName: id,
  description: "Synthetic planning definition", lifecycleStatus: "published", provenance: {sourceKind: "human-authored"}, ports,
});
const outputPort = {portId: "out", direction: "output" as const, contract: {contractKind: "text" as const}};
const inputPort = {portId: "in", direction: "input" as const, contract: {contractKind: "text" as const}, cardinality: {minConnections: 1, maxConnections: 1}};
const definitions = () => [definition("example.data", "data-source", [outputPort]),
  {...definition("example.format", "workflow-step", [inputPort, outputPort]), configurationSchema: {fields: [{fieldId: "prefix", valueKind: "string" as const, required: true}]}},
  definition("example.report", "document", [inputPort]), definition("example.other", "workflow-step", [inputPort, outputPort])];
const candidate = (): HeadlessAssetCandidate => ({profile: "workflow", nodes: [
  {nodeId: "data", definitionRef: ref("example.data")}, {nodeId: "format", definitionRef: ref("example.format"), configuration: {prefix: "Summary"}},
  {nodeId: "report", definitionRef: ref("example.report")},
], roots: ["data", "format", "report"], placements: [], bindings: [
  {bindingId: "data-to-format", bindingKind: "output", sourceNodeId: "data", targetNodeId: "format", sourcePortId: "out", targetPortId: "in"},
  {bindingId: "format-to-report", bindingKind: "output", sourceNodeId: "format", targetNodeId: "report", sourcePortId: "out", targetPortId: "in"},
]});
const request = (value = candidate()): HeadlessAssetCompositionPreviewRequest => ({version, operation: "assets.preview-composition",
  input: {hostIncarnationId: host, workspaceId, selection: {kind: "candidate", candidate: value}}});
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function fixture() {
  const context = {organizationId, principalId, workspaceId};
  const state = {allowed: true, live: true, reads: 0, policies: 0, writes: 0, onRead: () => {}, onPolicy: () => {},
    values: definitions(), override: undefined as unknown, plan: undefined as AssetCompositionPlan | undefined, projection: undefined as EffectiveAssetProjectionRecord | undefined};
  const workspaceAccess = {async authorize(id: unknown, _operation: string, scope: unknown) {assert.equal(this, workspaceAccess); assert.equal(id, workspaceId); assert.equal(scope, "asset:read");
    if (!state.allowed) throw new Error("Synthetic private permission denial.");}};
  const registry = {async listDefinitionCards() {assert.fail("Preview performs no unrelated discovery.");}, async readDefinitionDetail(reference: unknown, options?: {workspaceId?: unknown}) {
    assert.equal(this, registry); assert.equal(options?.workspaceId, workspaceId); state.reads++; state.onRead();
    if (state.override !== undefined) return state.override as never;
    const r = reference as {id: string; version: string}, found = state.values.find(value => value.definitionId === r.id && value.version === r.version);
    return found ? {definition: found} : undefined;
  }};
  const write = async () => {state.writes++; assert.fail("Preview cannot write.");};
  const plans = {async readAssetCompositionPlanRecord() {state.reads++; state.onRead(); return state.plan && clone(state.plan);}, updateAssetCompositionPlanRecord: write, saveAssetCompositionPlanRecord: write};
  const projections = {async readEffectiveAssetProjectionRecord() {state.reads++; state.onRead(); return state.projection && clone(state.projection);}, updateEffectiveAssetProjectionRecord: write};
  const deps = {organizationId, registry, workspaceAccess, plans, projections};
  const owner = new PreviewHeadlessAssetCompositionUseCase(deps);
  const authority = {hostIncarnationId: host, context, isCurrent: () => state.live, async stillAllowed() {state.policies++; state.onPolicy(); return state.allowed;}};
  return {state, context, registry, deps, owner, authority};
}

test("a data-to-format-to-report candidate uses original port/configuration rules without effects", async () => {
  const f = fixture(), input = candidate();
  const result = await f.owner.execute(request(input), f.authority);
  assert.ok(result.ok); assert.equal(result.value.planningStatus, "valid"); assert.equal(result.value.executionReadiness, "not-checked");
  assert.equal(result.value.effects, "none"); assert.equal(result.value.nodes.length, 3);
  assert.equal(JSON.stringify(result).includes("Summary"), false); assert.equal(f.state.writes, 0);
  assert.deepEqual(input, candidate());
  const reordered = {...candidate(), nodes: candidate().nodes.map(node => ({...node,
    definitionRef: {version: node.definitionRef.version, id: node.definitionRef.id, kind: node.definitionRef.kind}}))};
  const stable = await f.owner.execute(request(reordered), f.authority); assert.ok(stable.ok); assert.equal(stable.value.planningStatus, "valid");
});

test("missing configuration, ports, dependencies and released definitions are visible as safe planning failures", async () => {
  for (const change of [
    (value: HeadlessAssetCandidate) => ({...value, nodes: value.nodes.map(node => node.nodeId === "format" ? {...node, configuration: {}} : node)}),
    (value: HeadlessAssetCandidate) => ({...value, bindings: [{...value.bindings[0]!, targetPortId: "missing"}, value.bindings[1]!]}),
    (value: HeadlessAssetCandidate) => ({...value, bindings: [value.bindings[1]!]}),
    (value: HeadlessAssetCandidate) => ({...value, nodes: value.nodes.map(node => node.nodeId === "format" ? {...node, definitionRef: ref("example.missing")} : node)}),
  ]) {
    const f = fixture(), result = await f.owner.execute(request(change(candidate())), f.authority);
    assert.ok(result.ok); assert.notEqual(result.value.planningStatus, "valid"); assert.ok(result.value.issues.some(issue => ["error", "warning"].includes(issue.severity)));
    assert.equal(JSON.stringify(result).includes("selectedConfiguration"), false); assert.equal(f.state.writes, 0);
  }
  const f = fixture(); f.state.values[1] = {...f.state.values[1]!, lifecycleStatus: "archived"};
  const result = await f.owner.execute(request(), f.authority); assert.ok(result.ok); assert.equal(result.value.planningStatus, "blocked");
  assert.ok(result.value.issues.some(issue => issue.code === "asset-definition-not-released"));
});

test("substitutions are separately checked against the whole candidate and are never applied", async () => {
  const f = fixture(), input = {...candidate(), substitutions: [{nodeId: "format", definitionRef: ref("example.other")}, {nodeId: "format", definitionRef: ref("example.report")}]};
  const result = await f.owner.execute(request(input), f.authority); assert.ok(result.ok);
  assert.equal(result.value.substitutions[0]!.planningStatus, "valid"); assert.equal(result.value.substitutions[1]!.planningStatus, "invalid");
  assert.deepEqual(result.value.substitutions[0]!.issueCodes, []);
  assert.ok(result.value.substitutions[1]!.issueCodes.includes("asset-preview-binding"));
  assert.equal(result.value.nodes[1]!.assetRef?.id, "example.format"); assert.equal(f.state.writes, 0);
});

test("actual persisted custom definitions retain schema/defaults/ports through both original facades", async () => {
  const f = fixture(), documents = createInMemoryStructuredDocumentStore().forOrganization(organizationId), options = {rootDir: "synthetic-preview", documents};
  const definitionRepository = createLocalAssetDefinitionRepositoryAdapter(options);
  const stored = definitions(); stored[1] = {...stored[1]!, defaultConfiguration: {prefix: "Default summary"},
    configurationExamples: [{label: "Private example", values: {prefix: "Private example value"}}]};
  for (const item of stored) await definitionRepository.saveDefinition(item);
  const global = new AssetRegistryReadFacade({definitionRepository, instanceRepository: createLocalAssetInstanceRepositoryAdapter(options), compositionRepository: createLocalAssetCompositionRepositoryAdapter(options)});
  const thin = await global.readDefinitionDetail(ref("example.format"), {workspaceId});
  assert.ok(thin); assert.equal(thin.definition.ports, undefined); assert.equal(thin.definition.configurationSchema, undefined);
  const workspace: WorkspaceRecord = {organizationId, workspaceId, displayName: "Fixture", status: "active", createdAt: at, updatedAt: at};
  const noWrite = async (): Promise<never> => assert.fail("Preview must not mutate workspace state.");
  let published = true;
  const registry = new WorkspaceAssetRegistryReadFacade({assetRegistryRead: global,
    workspacePublishedAssetSources: [{async readPublishedAssetReferences(id) {assert.equal(id, workspaceId); return published ? stored.map(item => ref(String(item.definitionId))) : [];}}],
    workspaceRepository: {async readWorkspace() {return workspace;}, async listWorkspaces() {return [workspace];}, saveWorkspace: noWrite, updateWorkspace: noWrite, archiveWorkspace: noWrite},
    listWorkspaceSystemPackActivations: new ListWorkspaceSystemPackActivationsUseCase({systemPackActivationRepository: {
      async listWorkspaceSystemPackActivations() {return [];}, async readWorkspaceSystemPackActivation() {return undefined;}, saveWorkspaceSystemPackActivation: noWrite, updateWorkspaceSystemPackActivation: noWrite}})});
  const observed: unknown[] = [], guarded = {listDefinitionCards: registry.listDefinitionCards.bind(registry), async readDefinitionDetail(...args: Parameters<typeof registry.readDefinitionDetail>) {
    observed.push(args[1]); return registry.readDefinitionDetail(...args);
  }};
  const owner = new PreviewHeadlessAssetCompositionUseCase({...f.deps, registry: guarded});
  const input = candidate(); const withDefaults = {...input, nodes: input.nodes.map(node => node.nodeId === "format" ? {...node, configuration: {}} : node)};
  const result = await owner.execute(request(withDefaults), f.authority); assert.ok(result.ok); assert.equal(result.value.planningStatus, "valid");
  assert.equal(JSON.stringify(result).includes("Default summary"), false); assert.equal(JSON.stringify(result).includes("Private example"), false);
  assert.ok(observed.length >= 6);
  for (const value of observed) assert.deepEqual(value, {workspaceId, includeConfigurationSchema: true, includePorts: true, includeRequirements: true,
    includeValidation: false, includeAiContext: false, includeMetadata: false, includeResourceBackings: false});
  const bad = {...withDefaults, bindings: [{...withDefaults.bindings[0]!, targetPortId: "not-a-port"}, withDefaults.bindings[1]!]};
  const invalid = await owner.execute(request(bad), f.authority); assert.ok(invalid.ok); assert.equal(invalid.value.planningStatus, "invalid");
  const original = await definitionRepository.getDefinition(ref("example.format")); assert.deepEqual(original?.defaultConfiguration, {prefix: "Default summary"});
  published = false; assert.deepEqual(await owner.execute(request(withDefaults), f.authority), unavailable);
});

function modelFixture() {
  const f = fixture(); f.state.values.push(definition("conversation.message-composer", "ui-component"));
  const input: HeadlessAssetCandidate = {profile: "workflow", nodes: [{nodeId: "composer", definitionRef: ref("conversation.message-composer"), configuration: {modelBinding: createSystemBuilderModelBinding("model.synthetic")}}], roots: ["composer"], placements: [], bindings: []};
  const state = {calls: 0, atPolicy: 0, onRead: async () => {}, record: {workspaceId, modelRecordId: "model.synthetic", displayName: "Synthetic metadata",
    source: "local", lifecycleStatus: "downloaded", artifactForm: "full-model", provider: "huggingface", modelId: "synthetic/metadata", createdAt: at, taskTags: ["chat"], validationStatus: "valid"} as ModelInventoryRecord | undefined};
  const service = new SystemBuilderModelAuthorityService({async listModels() {assert.fail("Preview performs no Model discovery.");}, async getModelRecord(id, modelId) {
    assert.equal(id, workspaceId); assert.equal(modelId, "model.synthetic"); state.calls++; state.atPolicy = f.state.policies; await state.onRead(); return state.record;
  }});
  return {f, input, state, service, owner: new PreviewHeadlessAssetCompositionUseCase({...f.deps, modelAuthority: service})};
}

test("original Model metadata resolution stays bound and separately guarded without loading a model", async () => {
  const m = modelFixture(); m.f.state.onRead = () => {m.service.resolve = async () => assert.fail("No replacement resolver.");};
  const result = await m.owner.execute(request(m.input), m.f.authority); assert.ok(result.ok); assert.equal(m.state.calls, 1);
  assert.equal(result.value.issues.some(issue => issue.fieldId === "modelBinding"), false, "The original compatible binding is accepted; unrelated UI structure rules remain in force.");
  const absent = modelFixture(); absent.state.record = undefined;
  const denied = await absent.owner.execute(request(absent.input), absent.f.authority); assert.ok(denied.ok); assert.equal(denied.value.planningStatus, "invalid");
  assert.ok(denied.value.issues.some(issue => issue.fieldId === "modelBinding"));
  assert.equal(JSON.stringify(denied).includes("Synthetic metadata"), false);
});

test("held and queued Model resolution withdrawal prevents stale output and post-withdrawal dispatch", async () => {
  const baseline = modelFixture(); assert.equal((await baseline.owner.execute(request(baseline.input), baseline.f.authority)).ok, true);
  for (const atPolicy of [baseline.state.atPolicy - 1, baseline.state.atPolicy]) {
    const m = modelFixture(); m.f.state.onPolicy = () => {if (m.f.state.policies === atPolicy) queueMicrotask(() => queueMicrotask(() => {m.f.state.live = false;}));};
    assert.deepEqual(await m.owner.execute(request(m.input), m.f.authority), denied); assert.equal(m.state.calls, 0);
  }
  const m = modelFixture(); let entered!: () => void, resume!: () => void;
  const ready = new Promise<void>(resolve => {entered = resolve;}), held = new Promise<void>(resolve => {resume = resolve;});
  m.state.onRead = async () => {entered(); await held;};
  const pending = m.owner.execute(request(m.input), m.f.authority); await ready; m.f.state.allowed = false; resume();
  assert.deepEqual(await pending, denied); assert.equal(m.state.calls, 1);
});

test("missing, active or inconsistent Model result ownership cannot claim a compatible binding", async () => {
  const missing = modelFixture(); missing.service.resolve = async () => ({status: "ready"}) as never;
  assert.deepEqual(await missing.owner.execute(request(missing.input), missing.f.authority), unavailable);
  const foreign = modelFixture(); foreign.state.record = {...foreign.state.record!, modelRecordId: "model.foreign"};
  assert.deepEqual(await foreign.owner.execute(request(foreign.input), foreign.f.authority), unavailable);
  const active = modelFixture(); let getters = 0;
  Object.defineProperty(active.service, "resolve", {get() {getters++; throw new Error("Private accessor.");}});
  const result = await active.owner.execute(request(active.input), active.f.authority);
  assert.ok(result.ok); assert.equal(result.value.planningStatus, "invalid"); assert.equal(getters, 0); assert.equal(active.state.calls, 0);
});

test("Node proxies, accessors, foreign context and lost policy are denied before owner reads", async () => {
  const f = fixture(); let traps = 0;
  for (const value of [new Proxy(request(), {ownKeys() {traps++; return [];}}),
    {...request(), input: new Proxy(request().input, {getPrototypeOf() {traps++; return null;}})}])
    assert.deepEqual(await f.owner.execute(value, f.authority), {ok: false, code: "headless.invalid-request"});
  assert.equal(traps, 0); assert.equal(f.state.reads, 0);
  f.context.principalId = ""; assert.deepEqual(await f.owner.execute(request(), f.authority), denied); f.context.principalId = principalId;
  f.context.organizationId = createOrganizationId("foreign"); assert.deepEqual(await f.owner.execute(request(), f.authority), denied); f.context.organizationId = organizationId;
  f.state.allowed = false; assert.deepEqual(await f.owner.execute(request(), f.authority), denied); assert.equal(f.state.reads, 0);
});

test("authority and input changes across original reads cannot leak a candidate result", async () => {
  for (const field of ["live", "permission", "principal", "workspace", "host"] as const) {
    const f = fixture(); f.state.onRead = () => {
      if (field === "live") f.state.live = false;
      if (field === "permission") f.state.allowed = false;
      if (field === "principal") f.context.principalId = "changed";
      if (field === "workspace") f.context.workspaceId = createWorkspaceId("changed");
      if (field === "host") f.authority.hostIncarnationId = "8e3f7bb6-e34b-40f7-b6ec-665fed57114a" as HeadlessHostIncarnationId;
    };
    assert.deepEqual(await f.owner.execute(request(), f.authority), denied, field);
  }
  const f = fixture(), input = candidate();
  f.state.onRead = () => {(input.nodes[1]!.configuration as Record<string, unknown>).prefix = "Changed private input";
    f.deps.registry = {listDefinitionCards: f.registry.listDefinitionCards, readDefinitionDetail: async () => assert.fail("No replacement reader.")};};
  const result = await f.owner.execute(request(input), f.authority); assert.ok(result.ok);
  assert.equal(result.value.planningStatus, "valid"); assert.equal(JSON.stringify(result).includes("Changed private input"), false);
});

test("queued policy withdrawal at permission continuations cannot release a preview", async () => {
  const baseline = fixture(); assert.equal((await baseline.owner.execute(request(), baseline.authority)).ok, true);
  for (const policyCount of [2, 4, 6, baseline.state.policies - 1, baseline.state.policies]) {
    const f = fixture(); f.state.onPolicy = () => {if (f.state.policies === policyCount) queueMicrotask(() => queueMicrotask(() => {f.state.live = false;}));};
    assert.deepEqual(await f.owner.execute(request(), f.authority), denied, String(policyCount));
  }
  for (const fence of [() => Promise.resolve(true), () => Promise.reject(new Error("Synthetic private failure.")), () => {throw new Error("Synthetic private failure.");}]) {
    const f = fixture(); f.authority.isCurrent = fence as never;
    assert.deepEqual(await f.owner.execute(request(), f.authority), denied); assert.equal(f.state.reads, 0);
  }
});

test("private definition fields stay unread; active selected adapter fields and changed rereads fail closed", async () => {
  const f = fixture(); let getters = 0;
  Object.defineProperty(f.state.values[0]!, "aiContext", {enumerable: true, get() {getters++; throw new Error("Private author context.");}});
  assert.equal((await f.owner.execute(request(), f.authority)).ok, true); assert.equal(getters, 0);
  const g = fixture(); let traps = 0;
  g.state.override = new Proxy({}, {getOwnPropertyDescriptor() {traps++; throw new Error("private");}});
  assert.deepEqual(await g.owner.execute(request(), g.authority), unavailable); assert.equal(traps, 0);
  const h = fixture(); h.state.onRead = () => {if (h.state.reads === 4) h.state.values[0] = {...h.state.values[0]!, version: "2.0.0"};};
  assert.deepEqual(await h.owner.execute(request(), h.authority), unavailable);
});

function saved(f: ReturnType<typeof fixture>) {
  const assetRef = ref("example.data"), projectionId = "projection.data" as never;
  f.state.projection = normalizeEffectiveAssetProjectionRecord({projectionId, targetWorkspaceId: workspaceId,
    source: {sourceKind: "workspace-authored", targetWorkspaceId: workspaceId, effectiveAssetReference: assetRef},
    target: {targetWorkspaceId: workspaceId, effectiveAssetReference: assetRef, intendedPolicy: "safe-fields-only"},
    effectiveAssetReference: assetRef, sourceKind: "workspace-authored", status: "ready", policy: "safe-fields-only", projectedFields: {}, diagnostics: [], blockers: [],
    provenance: {kind: "projected-from-authored-asset-revision", targetWorkspaceId: workspaceId, operationAt: at}, createdAt: at, updatedAt: at});
  f.state.plan = normalizeAssetCompositionPlan({planId: "plan.data" as never, targetWorkspaceId: workspaceId, name: "Data plan", status: "draft",
    selectedProjections: [{targetWorkspaceId: workspaceId, projectionId, effectiveAssetReference: assetRef}],
    nodes: [{nodeId: "node.data" as never, targetWorkspaceId: workspaceId, selectedProjection: {targetWorkspaceId: workspaceId, projectionId},
      effectiveAssetReference: assetRef, role: "data-source", status: "planned", requiredCapabilities: [], providedCapabilities: [], diagnostics: [], blockers: [], createdAt: at, updatedAt: at}],
    relationships: [], compatibilityDiagnostics: [], blockers: [], provenance: [], createdAt: at, updatedAt: at,
    planningSummary: {totalNodes: 1, compatibleNodeCount: 0, blockedNodeCount: 0, conflictedNodeCount: 0, missingDependencyCount: 0,
      staleProjectionCount: 0, unsupportedCount: 0, totalRelationships: 0, compatibleRelationshipCount: 0, blockedRelationshipCount: 0, planningReadiness: "draft-not-yet-validated"}});
  return {version, operation: "assets.preview-composition", input: {hostIncarnationId: host, workspaceId, selection: {kind: "saved-plan", planId: f.state.plan.planId}}};
}

test("saved composition preview reuses original rules without publishing status or provenance", async () => {
  const f = fixture(), input = saved(f), before = clone(f.state.plan);
  const result = await f.owner.execute(input, f.authority); assert.ok(result.ok);
  assert.equal(result.value.planningStatus, "valid"); assert.equal(result.value.planningReadiness, "planning-valid");
  assert.equal(result.value.sourcePlan?.status, "draft"); assert.deepEqual(f.state.plan, before); assert.equal(f.state.writes, 0);
  for (const status of ["stale", "disabled", "conflicted", "draft-only", "unsupported", "source-missing"] as const) {
    f.state.projection!.status = status;
    const changed = await f.owner.execute(input, f.authority); assert.ok(changed.ok); assert.notEqual(changed.value.planningStatus, "valid", status);
  }
});

test("saved-plan missing dependencies, foreign projections and mid-read changes never become valid", async () => {
  const f = fixture(), input = saved(f);
  f.state.plan = {...f.state.plan!, relationships: [{relationshipId: "edge.missing" as never, targetWorkspaceId: workspaceId, sourceNodeId: "node.data" as never,
    targetNodeId: "node.missing" as never, kind: "depends-on", compatibilityStatus: "unknown", diagnostics: [], blockers: [], createdAt: at, updatedAt: at}]};
  const result = await f.owner.execute(input, f.authority); assert.ok(result.ok); assert.equal(result.value.planningStatus, "blocked");
  const g = fixture(), other = saved(g); g.state.projection = {...g.state.projection!, targetWorkspaceId: createWorkspaceId("foreign")};
  assert.deepEqual(await g.owner.execute(other, g.authority), unavailable);
  const h = fixture(), changed = saved(h); h.state.onRead = () => {if (h.state.reads === 3) h.state.plan = {...h.state.plan!, status: "archived"};};
  assert.deepEqual(await h.owner.execute(changed, h.authority), unavailable);
  const j = fixture(), mismatched = saved(j); j.state.plan = {...j.state.plan!, selectedProjections: [{...j.state.plan!.selectedProjections[0]!, effectiveAssetReference: {...ref("example.data"), version: "2.0.0"}}]};
  assert.deepEqual(await j.owner.execute(mismatched, j.authority), unavailable);
});

test("real current Foundation form seed remains valid and rejects a field outside its form", async () => {
  const f = fixture(); let active = true;
  const workspace: WorkspaceRecord = {organizationId, workspaceId, displayName: "Fixture", status: "active", createdAt: at, updatedAt: at};
  const noWrite = async (): Promise<never> => assert.fail("Read-only preview must not write.");
  const registry = new WorkspaceAssetRegistryReadFacade({assetRegistryRead: {async listDefinitionCards() {return {items: []};}, async readDefinitionDetail() {return undefined;}},
    workspaceRepository: {async readWorkspace() {return workspace;}, async listWorkspaces() {return [workspace];}, saveWorkspace: noWrite, updateWorkspace: noWrite, archiveWorkspace: noWrite},
    listWorkspaceSystemPackActivations: new ListWorkspaceSystemPackActivationsUseCase({systemPackActivationRepository: {
      async listWorkspaceSystemPackActivations() {return active ? [createSystemFoundationWorkspaceActivation(workspaceId, at, undefined, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION)] : [];},
      async readWorkspaceSystemPackActivation() {return undefined;}, saveWorkspaceSystemPackActivation: noWrite, updateWorkspaceSystemPackActivation: noWrite}})});
  const seed = createCanonicalSystemBuilderStructure({systemId: "preview-form", compositionId: "preview-form.composition", name: "Contact form",
    actorId: principalId, timestamp: at, profile: "interactive", starter: "form"});
  const value: HeadlessAssetCandidate = {profile: "interactive", layoutPresetRef: seed.structure.layoutPresetRef as never,
    nodes: seed.instances.map(instance => ({nodeId: String(instance.instanceId), definitionRef: {kind: "asset-definition-version", id: instance.definitionRef.id, version: instance.definitionRef.version!}, configuration: instance.selectedConfiguration})),
    roots: seed.rootInstanceRefs.map(ref => String(ref.id)), placements: seed.placements.map(edge => ({parentNodeId: String(edge.parentInstanceRef.id), childNodeId: String(edge.childInstanceRef.id), slotId: edge.slotId, order: edge.order})), bindings: []};
  const observed: string[] = [];
  const traced = {listDefinitionCards: registry.listDefinitionCards.bind(registry), async readDefinitionDetail(...args: Parameters<typeof registry.readDefinitionDetail>) {
    observed.push(String(args[0].id)); return registry.readDefinitionDetail(...args);
  }};
  const owner = new PreviewHeadlessAssetCompositionUseCase({...f.deps, registry: traced});
  const result = await owner.execute(request(value), f.authority); assert.ok(result.ok, JSON.stringify({result, observed})); assert.equal(result.value.planningStatus, "valid");
  const formPage = value.nodes.find(node => node.definitionRef.id === "builtin.form.field-group")!;
  const moved = {...value, placements: value.placements.map(edge => edge.childNodeId === formPage.nodeId ? {...edge, parentNodeId: "preview-form.page-1", slotId: "content"} : edge)};
  const invalid = await owner.execute(request(moved), f.authority); assert.ok(invalid.ok); assert.equal(invalid.value.planningStatus, "invalid");
  active = false; assert.deepEqual(await owner.execute(request(value), f.authority), unavailable);
});
