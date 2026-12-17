import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHeadlessToolBroker } from "../../../modules/adapters/transport/headless-mcp/createHeadlessToolBroker.ts";

const root = realpathSync(fileURLToPath(new URL("../../../", import.meta.url)));
export const capabilityMapPath = "docs/operations/headless-capability-map.json";
const referencePath = "skills/control-ai-system-builder/references/mcp-tools.json";
const hosts = ["desktop", "managed"];
const areas = ["home", "workspaces", "data", "context", "models", "image-generation", "catalog", "studio", "user-library",
  "systems", "release-runtime", "notifications", "settings", "security"];
const interactions = ["read", "plan", "approved-effect", "reveal", "user-only"];
const availability = ["available", "conditional", "unavailable"];
const appInteractions = {interactive: "user-only", "assistant-status": "read", "assistant-handoff": "reveal"};
// Keep intent independent of the crosswalk and of SDK discovery hints. A tool
// can accept several operations with different side effects and permissions.
const toolsByInteraction = {
  read: ["list_windows", "window_status", "window_context", "list_workspaces", "list_systems", "list_templates",
    "saved_system_snapshot", "saved_system_changes", "list_workflows", "read_conversation_task", "ingestion_status",
    "dataset_versions", "compare_dataset_versions", "dataset_task_status", "dataset_task_review", "context_models",
    "context_task", "read_context", "model_metadata", "plan_capabilities", "build_plan_approval_status"],
  plan: ["request_window", "request_user_input", "prepare_workflow", "preview_edits", "preview_build_plan",
    "request_build_plan_approval", "preview_selected_local_file", "preview_selected_provider_file",
    "preview_dataset_preparation", "preview_context_generation", "preview_context_rebuild", "preview_context_query"],
  "approved-effect": ["release_window", "renew_window", "create_system", "rename_system", "clone_system", "apply_edits",
    "send_approved_turn", "cancel_model_download", "cancel_model_training", "run_approved_build_step"],
  reveal: ["present_in_window"],
};
const ordinaryInteractions = new Map(Object.entries(toolsByInteraction).flatMap(([interaction, tools]) =>
  tools.map(tool => [`aisb_${tool}`, interaction])));
const modelReads = new Set(["task", "plan-step", "completed-download", "training-task", "completed-training", "image-task", "image-outputs"]);
const modelPlans = new Set(["training-inputs", "source", "image-plan", "image-inputs"]);
const assetReads = new Set(["inspect-trust", "draft-inputs", "list", "definition", "plan-inputs"]);
const assetPlans = new Set(["prepare-draft-transition", "prepare-draft-change", "composition-preview", "prepare-plan-change"]);
const systemPlans = new Set(["designChange", "buildRequest", "releaseRequest", "operationRequest"]);
const systemReads = new Set(["systemId", "lifecycle", "systemTest", "releaseComparison", "publishedStatus"]);
const exactEffectFields = new Map([
  ["workspaces.apply-approvals", "workspaceAction"], ["context.run-rag-query", "contextQuery"],
  ["image-generation.generate", "imagePrompt"], ["image-generation.stop", "cancelImageTaskId"],
  ["systems.stop-build", "cancelBuildId"], ["systems.stop-test", "cancelTestTaskId"],
  ...["data.run-data-actions", "context.run-context-step", "models.run-model-step", "image-generation.import",
    "studio.apply-draft-step", "user-library.apply-composition-change", "systems.apply-system-step", "release-runtime.apply-release-step"]
    .map(capability => [capability, "step"]),
]);
const multiplexedSelectors = [
  ["aisb_model_workflow", "/properties/selection", "kind"],
  ["aisb_model_metadata", "/properties/selection", "kind"],
  ["aisb_asset_metadata", "/properties/selection", "kind"],
  ["aisb_preview_build_plan", "/properties/steps/items", "operation"],
  ["aisb_present_in_window", "/properties/intent", "action"],
];

function selectorInteraction(capabilityId, selector) {
  const {tool, pointer, variant} = selector;
  if (tool === "aisb_host_describe")
    return ["", "/properties/workspaceStatus", "/properties/settingsReadiness"].includes(pointer) && !variant ? "read" : undefined;
  if (tool === "aisb_model_workflow" || tool === "aisb_asset_metadata") {
    if (pointer !== "/properties/selection" || variant?.field !== "kind") return;
    const [reads, plans] = tool === "aisb_model_workflow" ? [modelReads, modelPlans] : [assetReads, assetPlans];
    if (reads.has(variant.value)) return "read";
    if (plans.has(variant.value)) return "plan";
    return;
  }
  if (tool === "aisb_read_system") {
    if (!pointer.startsWith("/properties/") || variant) return;
    const field = pointer.slice("/properties/".length);
    if (systemReads.has(field)) return "read";
    if (systemPlans.has(field)) return "plan";
    return;
  }
  if (tool === "aisb_run_approved_build_step") {
    const expected = exactEffectFields.get(capabilityId);
    return expected && !variant && pointer === `/properties/${expected}` ? "approved-effect" : undefined;
  }
  if (tool === "aisb_plan_capabilities") {
    const expected = capabilityId === "workspaces.inspect-action-support" ? "/properties/includeWorkspaceActions" : "";
    return !variant && pointer === expected ? "read" : undefined;
  }
  if (tool === "aisb_preview_build_plan" && capabilityId === "security.preview-plan")
    return pointer === "" && !variant ? "plan" : undefined;
  const multiplexed = multiplexedSelectors.find(([name]) => name === tool);
  if (multiplexed)
    return pointer === multiplexed[1] && variant?.field === multiplexed[2] ? ordinaryInteractions.get(tool) : undefined;
  return pointer === "" && !variant ? ordinaryInteractions.get(tool) : undefined;
}

const desktopModes = new Map([
  ["read", {}], ["authoring", {enableAuthoring: true}], ["conversation", {enableConversation: true}],
  ["authoring-and-conversation", {enableAuthoring: true, enableConversation: true}],
  ["presentation", {enablePresentation: true}], ["all", {enableAuthoring: true, enableConversation: true, enablePresentation: true}],
  ["plan-review", {enablePlanReview: true}], ["model-task-control", {enablePlanReview: true, enableModelTaskControl: true}],
]);
const managedModes = new Map([
  ["managed-read", {}], ["managed-authoring", {enableAuthoring: true}], ["managed-conversation", {enableConversation: true}],
  ["managed-consent", {enableManagedConsent: true}],
  ["managed-presentation", {enableManagedConsent: true, enableManagedDelivery: true}],
  ["managed-plan-review", {enablePlanReview: true}],
  ["managed-model-task-control", {enablePlanReview: true, enableModelTaskControl: true}],
]);

export function catalogOptions(host, channel, mode, variant) {
  const managed = host === "managed";
  const workspaceFlag = managed ? "enableManagedWorkspaceActions" : "enableWorkspaceActions";
  if (channel === "assistant" && mode === "built-in" && variant === null) return {managed, enablePlanReview: true,
    enableModelTaskControl: true, enableImageActions: true, [workspaceFlag]: true, enableAppSettingsReadiness: true};
  if (channel !== "mcp") return;
  const options = (managed ? managedModes : desktopModes).get(mode);
  if (!options) return;
  if (variant === null) return {managed, ...options};
  if (mode !== (managed ? "managed-plan-review" : "plan-review")) return;
  if (variant === `${host}-image-actions`) return {managed, ...options, enableImageActions: true};
  if (variant === `${host}-workspace-actions`) return {managed, ...options, [workspaceFlag]: true};
  if (variant === `${host}-image-and-workspace-actions`) return {managed, ...options, enableImageActions: true, [workspaceFlag]: true};
}

function registeredTools(host, channel, mode, profile, reference, cache) {
  const key = JSON.stringify([host, channel, mode, profile]);
  if (!cache.has(key)) {
    const options = catalogOptions(host, channel, mode, profile);
    requireCondition(options, "A host entry has an unknown channel or mode.");
    const tools = new Map(createHeadlessToolBroker(options).listTools().map(row => [row.name, JSON.parse(row.inputSchemaJson)]));
    // Stdio adds this separately from the shared catalog in ordinary modes.
    if (channel === "mcp" && !options.enablePlanReview) {
      const question = reference.tools.find(tool => tool.name === "aisb_request_user_input");
      if (question) tools.set(question.name, question.inputSchema);
    }
    cache.set(key, tools);
  }
  return cache.get(key);
}

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function fields(value, expected, label) {
  requireCondition(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key)), `${label} has unexpected fields.`);
}

function boundedText(value, limit) {
  return typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);
}

function repositoryFile(path) {
  requireCondition(typeof path === "string" && /^(?:apps|dev-tools|docs|modules|skills)\/(?:[\w.-]+\/)*[\w.-]+$/.test(path) &&
    !path.split("/").some(part => part === "." || part === ".."), "An evidence path must name a repository file.");
  const file = realpathSync(resolve(root, path));
  const fromRoot = relative(root, file);
  requireCondition(fromRoot === path.replaceAll("/", process.platform === "win32" ? "\\" : "/") && !isAbsolute(fromRoot) && statSync(file).isFile(),
    "An evidence path must name an original repository file.");
  return file;
}

function readJson(path, maximumBytes) {
  const file = repositoryFile(path);
  requireCondition(statSync(file).size <= maximumBytes, "A capability map input is too large.");
  const data = readFileSync(file);
  requireCondition(data.length <= maximumBytes, "A capability map input is too large.");
  return JSON.parse(data.toString("utf8"));
}

function getSchemaField(schema, pointer) {
  const segments = pointer === "" ? [] : pointer.slice(1).split("/");
  let field = schema;
  for (const segment of segments) {
    if (!field || typeof field !== "object" || !Object.hasOwn(field, segment)) return;
    field = field[segment];
  }
  if (field && typeof field === "object" && !Array.isArray(field)) return field;
}

function variantValues(field, discriminator) {
  if (!field) return [];
  return (field.oneOf ?? field.anyOf ?? [field]).map(arm => arm.properties?.[discriminator]?.const);
}

function referencesSchema(schema, pointer, variant) {
  const field = getSchemaField(schema, pointer);
  return Boolean(field && (!variant || variantValues(field, variant.field).includes(variant.value)));
}

function checkSelector(host, row, capability, reference, cache) {
  const selector = row.selector;
  fields(selector, selector?.variant === undefined ? ["tool", "profile", "pointer"] : ["tool", "profile", "pointer", "variant"], "A tool selector");
  requireCondition(typeof selector.tool === "string" && /^aisb_[a-z_]{1,64}$/.test(selector.tool) &&
    (selector.pointer === "" || boundedText(selector.pointer, 180) && /^(\/[a-zA-Z0-9_-]+)+$/.test(selector.pointer)), "A tool selector is invalid.");
  if (selector.variant !== undefined) {
    fields(selector.variant, ["field", "value"], "A selector variant");
    requireCondition(["kind", "operation", "action"].includes(selector.variant.field) &&
      typeof selector.variant.value === "string" && /^[a-z][a-z0-9.-]{0,79}$/.test(selector.variant.value), "A selector variant is invalid.");
  }
  const tool = reference.tools.find(item => item.name === selector.tool);
  requireCondition(tool, "A selector names an unknown tool.");
  if (row.channel === "assistant") {
    requireCondition(selector.profile === null, "A built-in selector must not claim an external tool profile.");
  } else {
    const mode = reference.modes.find(item => item.mode === row.mode);
    requireCondition(!mode || mode.tools.includes(selector.tool), "The public mode does not register the selected tool.");
    const profile = selector.profile === null ? undefined : reference.schema_overrides.find(item => item.mode === row.mode && item.profile === selector.profile);
    requireCondition(selector.profile === null || profile, "A selector names an unknown configured profile.");
    requireCondition(!profile || row.availability === "conditional", "A configured selector must state its additional prerequisite.");
    if (mode) {
      const schema = profile?.tools.find(item => item.name === selector.tool)?.inputSchema ?? tool.inputSchema;
      requireCondition(referencesSchema(schema, selector.pointer, selector.variant), "A public selector does not exist in the matching schema.");
    }
  }
  const runtimeSchema = registeredTools(host, row.channel, row.mode, selector.profile, reference, cache).get(selector.tool);
  requireCondition(referencesSchema(runtimeSchema, selector.pointer, selector.variant), "A selector does not exist in the registered catalog.");
  requireCondition(selectorInteraction(capability.id, selector) === capability.interaction,
    "A selector is unreviewed or does not match the documented interaction.");
}

function checkEvidence(evidence) {
  fields(evidence, ["owner", "test"], "Capability evidence");
  repositoryFile(evidence.owner);
  repositoryFile(evidence.test);
}

function checkHostEntries(host, entries, capability, reference, cache, listedTools, evidenceIndex) {
  const {interaction} = capability;
  requireCondition(Array.isArray(entries) && entries.length > 0 && entries.length <= 16, "Each host needs a bounded list of capability entries.");
  const entriesSeen = new Set();
  for (const row of entries) {
    fields(row, ["channel", "mode", "availability", "requirement", "selector", "evidence"], "A host entry");
    requireCondition(availability.includes(row.availability) && boundedText(row.requirement, 350), "A host entry needs an availability and a short requirement.");
    const modeAllowed = row.channel === "app-ui" ? Object.hasOwn(appInteractions, row.mode) :
      catalogOptions(host, row.channel, row.mode, null) !== undefined;
    requireCondition(modeAllowed, "A host entry has an unknown channel or mode.");
    const key = JSON.stringify([row.channel, row.mode, row.selector?.profile ?? null]);
    requireCondition(!entriesSeen.has(key), "A host entry repeats a channel and configured mode.");
    entriesSeen.add(key);
    if (row.availability === "unavailable") {
      requireCondition(row.selector === null, "An unavailable capability cannot claim a selector.");
    } else {
      if (interaction === "user-only") requireCondition(row.channel === "app-ui" && row.selector === null, "A user-only action cannot expose an assistant selector.");
      if (row.channel === "app-ui") {
        requireCondition(row.selector === null && interaction === appInteractions[row.mode], "An app control has no tool selector and needs its exact interaction.");
      } else {
        checkSelector(host, row, capability, reference, cache);
        if (row.channel === "mcp") listedTools.add(row.selector.tool);
      }
    }
    if (row.availability !== "unavailable" || row.evidence !== null) {
      if (typeof row.evidence === "string") {
        requireCondition(evidenceIndex.has(row.evidence), "A capability refers to unknown evidence.");
        evidenceIndex.set(row.evidence, true);
      } else checkEvidence(row.evidence);
    }
  }
}

function checkCompleteSelectors(capabilities, reference) {
  const ids = new Map(capabilities.map(capability => [capability.id, capability]));
  for (const host of hosts) {
    const covered = new Set(capabilities.flatMap(capability => capability.hosts[host])
      .filter(row => row.channel === "mcp" && row.selector?.variant)
      .map(({selector: {tool, profile, variant}}) => JSON.stringify([tool, profile, variant.value])));
    for (const [tool, pointer, discriminator] of multiplexedSelectors) {
      const standard = reference.tools.find(row => row.name === tool)?.inputSchema;
      const base = variantValues(getSchemaField(standard, pointer), discriminator);
      requireCondition(base.length > 0 && base.every(value => typeof value === "string" && covered.has(JSON.stringify([tool, null, value]))),
        `Complete coverage needs every ${host} ${tool} operation.`);
      for (const profile of reference.schema_overrides) {
        if (!profile.profile.startsWith(`${host}-`)) continue;
        const changed = profile.tools.find(row => row.name === tool);
        if (!changed) continue;
        const alternatives = variantValues(getSchemaField(changed.inputSchema, pointer), discriminator);
        requireCondition(alternatives.length > 0 && alternatives.every(value => typeof value === "string" &&
          covered.has(JSON.stringify([tool, base.includes(value) ? null : profile.profile, value]))),
          `Complete coverage needs the ${profile.profile} ${tool} operations.`);
      }
    }
    for (const [id, field] of exactEffectFields) {
      requireCondition(ids.get(id)?.hosts[host].some(row => row.channel === "mcp" &&
        row.selector?.tool === "aisb_run_approved_build_step" && row.selector.pointer === `/properties/${field}`),
        `Complete coverage needs the exact ${host} effect for ${id}.`);
    }
  }
}

/** Validate repository documentation. A valid map grants no product authority. */
export function validateHeadlessCapabilityMap(map, reference) {
  const expected = ["schema_version", "coverage", "capabilities"];
  if (map?.evidence !== undefined) expected.push("evidence");
  fields(map, expected, "The capability map");
  requireCondition(map.schema_version === "headless-capability-map-v1" && ["initial", "complete"].includes(map.coverage), "The capability map version or coverage is invalid.");
  requireCondition(reference?.schema_version === "headless-mcp-tool-reference-v2" && Array.isArray(reference.modes) &&
    Array.isArray(reference.tools) && Array.isArray(reference.schema_overrides), "The portable tool reference format is invalid.");
  requireCondition(Array.isArray(map.capabilities) && map.capabilities.length > 0 && map.capabilities.length <= 160, "The capability list is outside its supported bounds.");
  const index = map.evidence === undefined ? {} : map.evidence;
  requireCondition(index && typeof index === "object" && !Array.isArray(index) && Object.keys(index).length <= 128, "The evidence index is outside its supported bounds.");
  const evidenceIndex = new Map();
  for (const [id, evidence] of Object.entries(index)) {
    requireCondition(/^[a-z][a-z0-9-]{0,95}$/.test(id), "The evidence index contains an invalid identity.");
    checkEvidence(evidence);
    evidenceIndex.set(id, false);
  }
  const ids = new Set(), includedAreas = new Set(), listedTools = new Set(), cache = new Map();
  for (const capability of map.capabilities) {
    fields(capability, ["id", "area", "label", "interaction", "hosts"], "A capability");
    requireCondition(typeof capability.id === "string" && /^[a-z][a-z0-9-]{0,39}\.[a-z][a-z0-9-]{0,55}$/.test(capability.id) &&
      !ids.has(capability.id) && areas.includes(capability.area) && interactions.includes(capability.interaction) &&
      boundedText(capability.label, 100), "A capability has an invalid or duplicate identity.");
    ids.add(capability.id);
    includedAreas.add(capability.area);
    fields(capability.hosts, hosts, "Capability hosts");
    for (const host of hosts) checkHostEntries(host, capability.hosts[host], capability, reference, cache, listedTools, evidenceIndex);
  }
  requireCondition(map.coverage !== "complete" || areas.every(area => includedAreas.has(area)), "Complete coverage needs an entry for every app area.");
  requireCondition(map.coverage !== "complete" || reference.tools.every(tool => listedTools.has(tool.name)), "Complete coverage needs every published tool.");
  if (map.coverage === "complete") checkCompleteSelectors(map.capabilities, reference);
  requireCondition(map.coverage !== "complete" || [...evidenceIndex.values()].every(Boolean), "Complete coverage cannot retain unused evidence entries.");
  return Object.freeze({coverage: map.coverage, capabilities: map.capabilities.length, areas: includedAreas.size});
}

export function checkHeadlessCapabilityMap() {
  return validateHeadlessCapabilityMap(readJson(capabilityMapPath, 256 * 1024), readJson(referencePath, 8 * 1024 * 1024));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  console.log(JSON.stringify(checkHeadlessCapabilityMap()));
}
