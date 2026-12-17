import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = realpathSync(fileURLToPath(new URL("../../../", import.meta.url)));
export const capabilityMapPath = "docs/operations/headless-capability-map.json";
const referencePath = "skills/control-ai-system-builder/references/mcp-tools.json";
const hosts = ["desktop", "managed"];
const areas = ["home", "workspaces", "data", "context", "models", "image-generation", "catalog", "studio", "user-library",
  "systems", "release-runtime", "notifications", "settings", "security"];
const interactions = ["read", "plan", "approved-effect", "reveal", "user-only"];
const availability = ["available", "conditional", "unavailable"];
// Presence in the tool schema does not establish an operation's authority.
// Only these specifically reviewed example selectors are documented in the initial map.
const selectorInteractions = new Map([
  ["mcp:aisb_host_describe:/properties/workspaceStatus", "read"],
  ["assistant:aisb_host_describe:/properties/settingsReadiness", "read"],
]);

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

function referencesSchema(schema, pointer) {
  const segments = pointer === "" ? [] : pointer.slice(1).split("/");
  let field = schema;
  for (const segment of segments) {
    if (!field || typeof field !== "object" || !Object.hasOwn(field, segment)) return false;
    field = field[segment];
  }
  return Boolean(field && typeof field === "object" && !Array.isArray(field));
}

function checkSelector(row, interaction, reference) {
  const selector = row.selector;
  fields(selector, ["tool", "profile", "pointer"], "A tool selector");
  requireCondition(typeof selector.tool === "string" && /^aisb_[a-z_]{1,64}$/.test(selector.tool) &&
    (selector.pointer === "" || boundedText(selector.pointer, 180) && /^(\/[a-zA-Z0-9_-]+)+$/.test(selector.pointer)), "A tool selector is invalid.");
  const tool = reference.tools.find(item => item.name === selector.tool);
  requireCondition(tool, "A selector names an unknown tool.");
  if (row.channel === "assistant") {
    requireCondition(selector.profile === null, "A built-in selector must not claim an external tool profile.");
  } else {
    const mode = reference.modes.find(item => item.mode === row.mode);
    requireCondition(mode?.tools.includes(selector.tool), "The public mode does not register the selected tool.");
    const profile = selector.profile === null ? undefined : reference.schema_overrides.find(item => item.mode === row.mode && item.profile === selector.profile);
    requireCondition(selector.profile === null || profile, "A selector names an unknown configured profile.");
    requireCondition(!profile || row.availability === "conditional", "A configured selector must state its additional prerequisite.");
    const schema = profile?.tools.find(item => item.name === selector.tool)?.inputSchema ?? tool.inputSchema;
    requireCondition(referencesSchema(schema, selector.pointer), "A public selector does not exist in the matching schema.");
  }
  const reviewedInteraction = selectorInteractions.get(`${row.channel}:${selector.tool}:${selector.pointer}`);
  requireCondition(reviewedInteraction === interaction, "A selector is unreviewed or does not match the documented interaction.");
}

function checkHostEntries(host, entries, interaction, reference) {
  requireCondition(Array.isArray(entries) && entries.length > 0 && entries.length <= 16, "Each host needs a bounded list of capability entries.");
  const entriesSeen = new Set();
  for (const row of entries) {
    fields(row, ["channel", "mode", "availability", "requirement", "selector", "evidence"], "A host entry");
    requireCondition(availability.includes(row.availability) && boundedText(row.requirement, 350), "A host entry needs an availability and a short requirement.");
    const publicMode = typeof row.mode === "string" && reference.modes.some(item => item.mode === row.mode) &&
      (row.mode === "read" || row.mode.startsWith("managed-") === (host === "managed"));
    const modeAllowed = row.channel === "app-ui" && row.mode === "interactive" || row.channel === "assistant" && row.mode === "built-in" ||
      row.channel === "mcp" && publicMode;
    requireCondition(modeAllowed, "A host entry has an unknown channel or mode.");
    const key = JSON.stringify([row.channel, row.mode, row.selector?.profile ?? null]);
    requireCondition(!entriesSeen.has(key), "A host entry repeats a channel and configured mode.");
    entriesSeen.add(key);
    if (row.availability === "unavailable") {
      requireCondition(row.selector === null, "An unavailable capability cannot claim a selector.");
    } else {
      if (interaction === "user-only") requireCondition(row.channel === "app-ui" && row.selector === null, "A user-only action cannot expose an assistant selector.");
      else requireCondition(row.channel !== "app-ui", "An assistant operation needs an assistant channel.");
      if (row.channel !== "app-ui") checkSelector(row, interaction, reference);
    }
    if (row.availability !== "unavailable" || row.evidence !== null) {
      fields(row.evidence, ["owner", "test"], "Capability evidence");
      repositoryFile(row.evidence.owner);
      repositoryFile(row.evidence.test);
    }
  }
}

/** Validate repository documentation. A valid map grants no product authority. */
export function validateHeadlessCapabilityMap(map, reference) {
  fields(map, ["schema_version", "coverage", "capabilities"], "The capability map");
  requireCondition(map.schema_version === "headless-capability-map-v1" && ["initial", "complete"].includes(map.coverage), "The capability map version or coverage is invalid.");
  requireCondition(reference?.schema_version === "headless-mcp-tool-reference-v2" && Array.isArray(reference.modes) &&
    Array.isArray(reference.tools) && Array.isArray(reference.schema_overrides), "The portable tool reference format is invalid.");
  requireCondition(Array.isArray(map.capabilities) && map.capabilities.length > 0 && map.capabilities.length <= 160, "The capability list is outside its supported bounds.");
  const ids = new Set(), includedAreas = new Set();
  for (const capability of map.capabilities) {
    fields(capability, ["id", "area", "label", "interaction", "hosts"], "A capability");
    requireCondition(typeof capability.id === "string" && /^[a-z][a-z0-9-]{0,39}\.[a-z][a-z0-9-]{0,55}$/.test(capability.id) &&
      !ids.has(capability.id) && areas.includes(capability.area) && interactions.includes(capability.interaction) &&
      boundedText(capability.label, 100), "A capability has an invalid or duplicate identity.");
    ids.add(capability.id);
    includedAreas.add(capability.area);
    fields(capability.hosts, hosts, "Capability hosts");
    for (const host of hosts) checkHostEntries(host, capability.hosts[host], capability.interaction, reference);
  }
  requireCondition(map.coverage !== "complete" || areas.every(area => includedAreas.has(area)), "Complete coverage needs an entry for every app area.");
  return Object.freeze({coverage: map.coverage, capabilities: map.capabilities.length, areas: includedAreas.size});
}

export function checkHeadlessCapabilityMap() {
  return validateHeadlessCapabilityMap(readJson(capabilityMapPath, 256 * 1024), readJson(referencePath, 8 * 1024 * 1024));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  console.log(JSON.stringify(checkHeadlessCapabilityMap()));
}
