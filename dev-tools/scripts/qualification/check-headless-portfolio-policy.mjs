import { readFileSync, realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const policyFile = fileURLToPath(new URL("../../../docs/operations/headless-portfolio-qualification-policy.json", import.meta.url));
const journeyGuards = new Map([["source-to-rag", "existing-pinned-minilm"], ["bounded-tiny-training", "existing-tiny-training"],
  ["asset-to-workspace-release", "existing-fixed-system-test"]]);
const hosts = ["desktop", "managed"];
const hostFields = ["desktop_profile", "managed_profile"];
const commonChecks = ["initial-approval-required", "bounded-clarification", "withdrawal-denied", "no-unapproved-effect",
  "no-provider-egress", "owned-cleanup"];
const digest = /^[a-f0-9]{64}$/;
const identifier = /^[a-z][a-z0-9-]{0,79}$/;
const observationFields = ["run_id", "source_digest", "evidence_digest", "host", "profile", "transport", "status",
  "elapsed_ms", "action_calls", "status_polls", "clarification_count", "peak_host_mib", "checked_guard", "checks"];

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function exactFields(value, fields, label) {
  requireCondition(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key)), label);
}

function integer(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function id(value) {
  return typeof value === "string" && identifier.test(value);
}

function digestValue(value) {
  return typeof value === "string" && digest.test(value);
}

function idList(value, minimum, maximum) {
  return Array.isArray(value) && integer(value.length, minimum, maximum) &&
    value.every(id) && new Set(value).size === value.length;
}

export function validatePortfolioPolicy(policy) {
  exactFields(policy, ["schema_version", "hosts", "minimum_host_passes", "maximum_observations_per_host",
    "maximum_status_polls", "maximum_clarifications", "protocol", "common_checks", "journeys"],
  "Use the supported portfolio policy format.");
  requireCondition(policy.schema_version === "headless-portfolio-qualification-v1" && idList(policy.hosts, 2, 2) &&
    hosts.every(host => policy.hosts.includes(host)), "The policy requires Desktop and Managed.");
  requireCondition(policy.minimum_host_passes === 2 && integer(policy.maximum_observations_per_host, 2, 8) &&
    integer(policy.maximum_status_polls, 1, 240) &&
    policy.maximum_clarifications === 1, "A portfolio limit is outside the approved range.");
  exactFields(policy.protocol, ["maintained_client", "assistant_transport", "live_provider_required"], "Use the fixed protocol choices.");
  requireCondition(policy.protocol.maintained_client === "official-mcp-stdio" &&
    policy.protocol.assistant_transport === "local-provider-protocol-fixture" && policy.protocol.live_provider_required === false,
  "The portfolio uses official stdio and the local provider protocol fixture.");
  requireCondition(idList(policy.common_checks, commonChecks.length, commonChecks.length) &&
    commonChecks.every(check => policy.common_checks.includes(check)), "The policy is missing common safety checks.");
  requireCondition(Array.isArray(policy.journeys) && policy.journeys.length === journeyGuards.size, "Use exactly the three declared journeys.");
  const seen = new Set();
  for (const journey of policy.journeys) {
    const assistantBudgets = journey?.id === "asset-to-workspace-release"
      ? hosts.filter(host => Object.hasOwn(journey, `${host}_assistant_maximum_elapsed_ms`))
      : [];
    exactFields(journey, ["id", "goal", ...hostFields, "runtime_guard", "maximum_action_calls", "maximum_elapsed_ms", "outcome_checks", "denial_checks",
      ...assistantBudgets.map(host => `${host}_assistant_maximum_elapsed_ms`)],
      "A portfolio journey has unexpected fields.");
    requireCondition(journeyGuards.has(journey.id) && !seen.has(journey.id), "A portfolio journey is unknown or duplicated.");
    seen.add(journey.id);
    requireCondition(typeof journey.goal === "string" && journey.goal.length > 0 && journey.goal.length <= 400 &&
      !/[\x00-\x1f\x7f]/.test(journey.goal) && hostFields.every(field => id(journey[field])) &&
      journey.runtime_guard === journeyGuards.get(journey.id), "A journey needs its bounded goal and original resource guard.");
    exactFields(journey.maximum_elapsed_ms, hosts, "Both hosts need time budgets.");
    requireCondition(integer(journey.maximum_action_calls, 1, 256) &&
      Object.values(journey.maximum_elapsed_ms).every(value => integer(value, 10_000, 690_000)),
      "A journey action or time budget is outside the supported range.");
    for (const host of assistantBudgets)
      requireCondition(integer(journey[`${host}_assistant_maximum_elapsed_ms`], journey.maximum_elapsed_ms[host], 900_000),
        "The Asset assistant budget is outside the supported range.");
    requireCondition(idList(journey.outcome_checks, 3, 8) && idList(journey.denial_checks, 3, 8),
      "A journey needs bounded positive and denial checks.");
    const checks = [...policy.common_checks, ...journey.outcome_checks, ...journey.denial_checks];
    requireCondition(new Set(checks).size === checks.length, "A journey needs distinct positive and denial checks.");
  }
  return policy;
}

export function readPortfolioPolicy() {
  const file = realpathSync(policyFile);
  const info = statSync(file);
  requireCondition(file === resolve(policyFile) && info.isFile() && info.size <= 32 * 1024, "The portfolio policy must use its fixed bounded file.");
  const bytes = readFileSync(file);
  requireCondition(bytes.length <= 32 * 1024, "The portfolio policy is too large.");
  return validatePortfolioPolicy(JSON.parse(bytes.toString("utf8")));
}

function assess(policy, journey, observation, expectedSourceDigest) {
  exactFields(observation, observationFields, "The observation fields must be finite and contain no raw output.");
  const {host, status, transport, checks} = observation;
  requireCondition(hosts.includes(host) && id(observation.run_id) && digestValue(observation.source_digest) &&
    digestValue(observation.evidence_digest) && ["completed", "failed", "unavailable"].includes(status) &&
    [policy.protocol.maintained_client, policy.protocol.assistant_transport].includes(transport),
  "The observation identity, status or transport is invalid.");
  requireCondition(observation.profile === journey[host + "_profile"], "Use the existing fixture profile for the current host.");
  const checksRequired = [...policy.common_checks, ...journey.outcome_checks, ...journey.denial_checks];
  requireCondition(checks && typeof checks === "object" && !Array.isArray(checks) &&
    Object.entries(checks).every(([check, value]) => checksRequired.includes(check) && typeof value === "boolean"),
  "The observation has an unknown check.");
  for (const field of ["elapsed_ms", "action_calls", "status_polls", "clarification_count", "peak_host_mib"]) {
    requireCondition(observation[field] === null || integer(observation[field], 0, 10_000_000),
      "An observed metric is outside the record bound.");
  }
  requireCondition(observation.checked_guard === null || observation.checked_guard === journey.runtime_guard,
    "A different resource guard cannot qualify this journey.");

  if (observation.source_digest !== expectedSourceDigest) return "stale";
  if (status === "failed" || Object.values(checks).includes(false)) return "failed";
  if (status === "unavailable") return "unavailable";
  if (!checksRequired.every(check => Object.hasOwn(checks, check) && checks[check] === true) || !observation.elapsed_ms ||
      !observation.action_calls || observation.status_polls === null || observation.clarification_count === null) return "pending";
  const elapsedLimit = transport === policy.protocol.assistant_transport
    ? journey[`${host}_assistant_maximum_elapsed_ms`] ?? journey.maximum_elapsed_ms[host]
    : journey.maximum_elapsed_ms[host];
  if (observation.elapsed_ms > elapsedLimit || observation.action_calls > journey.maximum_action_calls ||
      observation.status_polls > policy.maximum_status_polls || observation.clarification_count > policy.maximum_clarifications) return "failed";
  if (transport === policy.protocol.assistant_transport) return "protocol-pass";
  return observation.checked_guard && observation.peak_host_mib > 0 ? "host-pass" : "pending";
}

export function summarizePortfolioJourney(rawPolicy, journeyId, observations, sourceDigest) {
  const policy = validatePortfolioPolicy(rawPolicy);
  const journey = policy.journeys.find(row => row.id === journeyId);
  requireCondition(journey && digestValue(sourceDigest) && Array.isArray(observations) &&
    observations.length <= policy.maximum_observations_per_host * hosts.length, "Use a declared journey, exact source, and bounded observation list.");
  const summaries = Object.fromEntries(hosts.map(host => [host, {host_passes: 0, protocol_passes: 0, observations: 0}]));
  const receipts = new Set(), runIds = new Set();
  const results = [];
  for (const observation of observations) {
    const result = assess(policy, journey, observation, sourceDigest);
    requireCondition(!receipts.has(observation.evidence_digest) && !runIds.has(observation.run_id),
      "An exact trial cannot count twice.");
    receipts.add(observation.evidence_digest);
    runIds.add(observation.run_id);
    const host = summaries[observation.host];
    requireCondition(++host.observations <= policy.maximum_observations_per_host, "Too many results for one host.");
    if (result === "host-pass") host.host_passes++;
    if (result === "protocol-pass") host.protocol_passes++;
    results.push({run_id: observation.run_id, result});
  }
  const qualified = results.every(row => row.result !== "failed") && Object.values(summaries).every(host =>
    host.host_passes >= policy.minimum_host_passes && host.protocol_passes >= 1);
  return {journey: journey.id, qualification: qualified ? "evidence-satisfies-policy" : "pending", summaries, results};
}

export function summarizePortfolio(rawPolicy, observationsByJourney, sourceDigest) {
  const policy = validatePortfolioPolicy(rawPolicy);
  requireCondition(digestValue(sourceDigest), "Use the exact source fingerprint for the portfolio.");
  const declaredJourneys = policy.journeys.map(journey => journey.id);
  requireCondition(observationsByJourney && typeof observationsByJourney === "object" && !Array.isArray(observationsByJourney) &&
    Object.keys(observationsByJourney).every(journey => declaredJourneys.includes(journey)),
  "The portfolio must use only declared journeys.");

  const runIds = new Set();
  const receipts = new Set();
  const journeys = declaredJourneys.map(journey => {
    const observations = Object.hasOwn(observationsByJourney, journey) ? observationsByJourney[journey] : [];
    const summary = summarizePortfolioJourney(policy, journey, observations, sourceDigest);
    for (const observation of observations) {
      requireCondition(!runIds.has(observation.run_id) && !receipts.has(observation.evidence_digest),
        "An exact trial cannot count in more than one journey.");
      runIds.add(observation.run_id);
      receipts.add(observation.evidence_digest);
    }
    return summary;
  });
  const qualified = journeys.every(journey => journey.qualification === "evidence-satisfies-policy");
  return {source_digest: sourceDigest, qualification: qualified ? "evidence-satisfies-policy" : "pending", journeys};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.length !== 2) throw new Error("The portfolio policy command accepts no arguments.");
  const policy = readPortfolioPolicy();
  console.log(JSON.stringify({journeys: policy.journeys.length, hosts: policy.hosts, qualification: "pending-evidence"}));
}

