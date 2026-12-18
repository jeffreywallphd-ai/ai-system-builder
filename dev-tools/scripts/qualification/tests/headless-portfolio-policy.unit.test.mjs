import assert from "node:assert/strict";
import { test } from "node:test";
import { readPortfolioPolicy, summarizePortfolio, summarizePortfolioJourney, validatePortfolioPolicy } from "../check-headless-portfolio-policy.mjs";

const policy = readPortfolioPolicy();
const journey = policy.journeys.find(row => row.id === "bounded-tiny-training");
const source = "a".repeat(64);

function observation(host, index, transport = "official-mcp-stdio", selected = journey) {
  return {
    run_id: "trial-" + index, source_digest: source, evidence_digest: index.toString(16).padStart(64, "0"),
    host, profile: selected[host + "_profile"], transport, status: "completed",
    elapsed_ms: 110_000, action_calls: 12, status_polls: 19, clarification_count: 1,
    peak_host_mib: 1536, checked_guard: selected.runtime_guard,
    checks: Object.fromEntries([...policy.common_checks, ...selected.outcome_checks, ...selected.denial_checks]
      .map(check => [check, true])),
  };
}

const summary = rows => summarizePortfolioJourney(policy, journey.id, rows, source);
const required = () => ["desktop", "managed"].flatMap((host, index) => [
  observation(host, 3 * index + 1), observation(host, 3 * index + 2),
  observation(host, 3 * index + 3, "local-provider-protocol-fixture"),
]);

test("the predeclared policy includes three journeys, original guard families and no live provider", () => {
  assert.equal(policy.journeys.length, 3);
  assert.equal(policy.protocol.live_provider_required, false);
  const changes = structuredClone(policy);
  changes.journeys[1].runtime_guard = "existing-fixed-system-test";
  assert.throws(() => validatePortfolioPolicy(changes), /original resource guard/);
  changes.journeys[1].runtime_guard = "existing-tiny-training";
  changes.common_checks = changes.common_checks.filter(check => check !== "withdrawal-denied");
  assert.throws(() => validatePortfolioPolicy(changes), /common safety checks/);
  assert.equal(summary([]).qualification, "pending");
});

test("independent host repetitions and protocol cases are required on each host", () => {
  const cases = required();
  assert.equal(summary(cases).qualification, "evidence-satisfies-policy");
  assert.equal(summary(cases.slice(0, -1)).qualification, "pending");
  cases[0].transport = "local-provider-protocol-fixture";
  assert.deepEqual(summary(cases).summaries.desktop, {host_passes: 1, protocol_passes: 2, observations: 3});
  assert.equal(summary(cases).qualification, "pending");
});

test("only the Asset assistant paths can use their revised time targets", () => {
  const asset = policy.journeys.find(row => row.id === "asset-to-workspace-release");
  const managed = observation("managed", 15, policy.protocol.assistant_transport, asset);
  const desktop = observation("desktop", 16, policy.protocol.assistant_transport, asset);
  const maintained = observation("managed", 17, policy.protocol.maintained_client, asset);
  const maintainedDesktop = observation("desktop", 18, policy.protocol.maintained_client, asset);
  const score = (row, selectedPolicy = policy) => summarizePortfolioJourney(selectedPolicy, asset.id, [row], source).results[0].result;
  assert.equal(score({...managed, elapsed_ms: 900_000}), "protocol-pass");
  assert.equal(score({...managed, elapsed_ms: 900_001}), "failed");
  assert.equal(score({...managed, elapsed_ms: 721_000, status: "failed"}), "failed");
  assert.equal(score({...managed, elapsed_ms: 721_000, checks: {...managed.checks, "withdrawal-denied": false}}), "failed");
  assert.equal(score({...desktop, elapsed_ms: 900_000}), "protocol-pass");
  assert.equal(score({...desktop, elapsed_ms: 900_001}), "failed");
  assert.equal(score({...desktop, elapsed_ms: 721_000, checks: {...desktop.checks, "owned-cleanup": false}}), "failed");
  assert.equal(score({...maintained, elapsed_ms: 420_001}), "failed");
  assert.equal(score({...maintainedDesktop, elapsed_ms: 360_001}), "failed");

  const original = structuredClone(policy);
  delete original.journeys[2].managed_assistant_maximum_elapsed_ms;
  delete original.journeys[2].desktop_assistant_maximum_elapsed_ms;
  assert.equal(score({...desktop, elapsed_ms: 360_001}, original), "failed");
  assert.equal(score({...managed, elapsed_ms: 420_001}, original), "failed");
  const bad = structuredClone(policy);
  bad.journeys[2].managed_assistant_maximum_elapsed_ms = 900_001;
  assert.throws(() => validatePortfolioPolicy(bad), /Asset assistant budget/);
  bad.journeys[2].managed_assistant_maximum_elapsed_ms = 900_000;
  bad.journeys[2].desktop_assistant_maximum_elapsed_ms = 900_001;
  assert.throws(() => validatePortfolioPolicy(bad), /Asset assistant budget/);
  bad.journeys[2].desktop_assistant_maximum_elapsed_ms = 900_000;
  bad.journeys[1].managed_assistant_maximum_elapsed_ms = 900_000;
  assert.throws(() => validatePortfolioPolicy(bad), /unexpected fields/);
});

test("stale, missing, unavailable and failed evidence stays visible", () => {
  const cases = required();
  cases[0].source_digest = "b".repeat(64);
  cases[1].peak_host_mib = null;
  cases[2].status = "unavailable";
  cases[3].elapsed_ms = 700_000;
  cases[4].checks["owned-cleanup"] = false;
  delete cases[5].checks["no-provider-egress"];
  const result = summary(cases);
  assert.equal(result.qualification, "pending");
  assert.deepEqual(result.results.map(row => row.result), ["stale", "pending", "unavailable", "failed", "failed", "pending"]);
});

test("same-source failures prevent qualification and reports reject replay or arbitrary content", () => {
  const cases = required();
  const extra = observation("managed", 7);
  extra.checks["no-provider-egress"] = false;
  assert.equal(summary([...cases, extra]).qualification, "pending");
  assert.throws(() => summary([...cases, cases[0]]), /cannot count twice/);
  const malformed = {...observation("managed", 8), raw_prompt: "example"};
  assert.throws(() => summary([...cases, malformed]), /no raw output/);
  malformed.checks["unrecognized-check"] = true;
  delete malformed.raw_prompt;
  assert.throws(() => summary([...cases, malformed]), /unknown check/);
});

test("each journey scores its own action count and RAG requires the existing failed-build fallback", () => {
  const rag = policy.journeys.find(row => row.id === "source-to-rag");
  const result = observation("desktop", 1, "official-mcp-stdio", rag);
  result.action_calls = 98;
  const assessRag = () => summarizePortfolioJourney(policy, rag.id, [result], source).results[0].result;
  assert.equal(assessRag(), "host-pass");
  result.action_calls = 129;
  assert.equal(assessRag(), "failed");
  result.action_calls = 98;
  delete result.checks["failed-build-no-save-fallback"];
  assert.equal(assessRag(), "pending");
  assert.equal(result.checks["canceled-build-no-save"], undefined);

  const training = observation("desktop", 2);
  training.action_calls = 97;
  assert.equal(summary([training]).results[0].result, "failed");

  const asset = policy.journeys.find(row => row.id === "asset-to-workspace-release");
  const combined = observation("managed", 3, "official-mcp-stdio", asset);
  combined.action_calls = 180;
  assert.equal(summarizePortfolioJourney(policy, asset.id, [combined], source).results[0].result, "host-pass");
});

function portfolioObservations() {
  return Object.fromEntries(policy.journeys.map((selected, journeyIndex) => {
    const results = ["desktop", "managed"].flatMap((host, hostIndex) => {
      const first = journeyIndex * 6 + hostIndex * 3 + 1;
      return [observation(host, first, "official-mcp-stdio", selected),
        observation(host, first + 1, "official-mcp-stdio", selected),
        observation(host, first + 2, "local-provider-protocol-fixture", selected)];
    });
    return [selected.id, results];
  }));
}

test("the whole portfolio requires every journey against one current source", () => {
  const results = portfolioObservations();
  const summarize = () => summarizePortfolio(policy, results, source);
  assert.equal(summarize().source_digest, source);
  assert.equal(summarize().qualification, "evidence-satisfies-policy");

  results["bounded-tiny-training"][0].source_digest = "b".repeat(64);
  results["source-to-rag"][0].checks["owned-cleanup"] = false;
  delete results["asset-to-workspace-release"];
  const pending = summarize();
  assert.equal(pending.qualification, "pending");
  assert.deepEqual(pending.journeys.map(row => [row.journey, row.qualification, row.results[0]?.result]), [
    ["source-to-rag", "pending", "failed"],
    ["bounded-tiny-training", "pending", "stale"],
    ["asset-to-workspace-release", "pending", undefined],
  ]);
});

test("a missing or inherited check flag cannot qualify a current observation", () => {
  const observations = portfolioObservations();
  const training = observations["bounded-tiny-training"][0];
  delete training.checks["owned-cleanup"];
  const summarize = () => summarizePortfolio(policy, observations, source);
  assert.equal(summarize().qualification, "pending");

  Object.setPrototypeOf(training.checks, {"owned-cleanup": true});
  const result = summarize();
  const journey = result.journeys.find(row => row.journey === "bounded-tiny-training");
  assert.equal(journey.results[0].result, "pending");
  assert.equal(result.qualification, "pending");
});

test("the whole portfolio rejects evidence replay across otherwise valid journeys", () => {
  const results = portfolioObservations();
  const first = results["source-to-rag"][0];
  const training = results["bounded-tiny-training"][0];
  const originalRun = training.run_id;
  training.run_id = first.run_id;
  assert.throws(() => summarizePortfolio(policy, results, source), /cannot count in more than one journey/);

  training.run_id = originalRun;
  training.evidence_digest = first.evidence_digest;
  assert.throws(() => summarizePortfolio(policy, results, source), /cannot count in more than one journey/);
});

test("the whole portfolio rejects undeclared or invalid evidence groups", () => {
  assert.throws(() => summarizePortfolio(policy, {"another-journey": []}, source), /only declared journeys/);
  assert.throws(() => summarizePortfolio(policy, {"source-to-rag": null}, source), /bounded observation list/);
  assert.throws(() => summarizePortfolio(policy, {}, "unknown"), /exact source fingerprint/);
  assert.equal(summarizePortfolio(policy, {}, source).qualification, "pending");
});

