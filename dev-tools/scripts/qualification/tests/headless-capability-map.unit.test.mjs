import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { capabilityMapPath, checkHeadlessCapabilityMap, validateHeadlessCapabilityMap } from "../check-headless-capability-map.mjs";

const repo = new URL("../../../../", import.meta.url);
const matrix = JSON.parse(readFileSync(new URL(capabilityMapPath, repo), "utf8"));
const initial = {schema_version: matrix.schema_version, coverage: "initial", capabilities:
  ["workspace.active-status", "settings.runtime-preferences", "settings.configure-assistant-key"]
    .map(id => matrix.capabilities.find(row => row.id === id))};
const reference = JSON.parse(readFileSync(new URL("skills/control-ai-system-builder/references/mcp-tools.json", repo), "utf8"));

test("the versioned map names real owners and matching public selector schemas", () => {
  assert.deepEqual(checkHeadlessCapabilityMap(), {coverage: matrix.coverage, capabilities: matrix.capabilities.length,
    areas: new Set(matrix.capabilities.map(row => row.area)).size});
  const row = initial.capabilities[0].hosts.desktop[0];
  const configured = {...row, availability: "conditional", selector: {...row.selector, profile: "desktop-workspace-actions"}};
  const candidate = structuredClone(initial);
  candidate.capabilities[0].hosts.desktop.push(configured);
  assert.equal(validateHeadlessCapabilityMap(candidate, reference).capabilities, 3);
});

test("the map refuses missing areas, duplicate records, and absent hosts", () => {
  const bad = structuredClone(initial);
  bad.coverage = "complete";
  assert.throws(() => validateHeadlessCapabilityMap(bad, reference), /every app area/);
  bad.coverage = "initial";
  bad.capabilities.push(bad.capabilities[0]);
  assert.throws(() => validateHeadlessCapabilityMap(bad, reference), /duplicate identity/);
  bad.capabilities.pop();
  bad.capabilities[0].hosts.desktop.push(bad.capabilities[0].hosts.desktop[0]);
  assert.throws(() => validateHeadlessCapabilityMap(bad, reference), /repeats a channel/);
  bad.capabilities[0].hosts.desktop = [];
  assert.throws(() => validateHeadlessCapabilityMap(bad, reference), /Each host needs/);
});

test("configured public modes, selectors and human-only control boundaries fail closed", () => {
  for (const [change, message] of [
    [row => {row.mode = "managed-plan-review";}, /unknown channel or mode/],
    [row => {row.selector.pointer = "/properties/unknownField";}, /does not exist/],
    [row => {row.selector.profile = "not-a-published-profile";}, /unknown configured profile/],
    [row => {row.selector.profile = "desktop-workspace-actions";}, /additional prerequisite/],
    [row => {row.availability = "unavailable";}, /cannot claim a selector/],
    [row => {row.evidence.owner = "modules/../outside.txt";}, /repository file/],
  ]) {
    const candidate = structuredClone(initial);
    change(candidate.capabilities[0].hosts.desktop[0]);
    assert.throws(() => validateHeadlessCapabilityMap(candidate, reference), message);
  }
  const candidate = structuredClone(initial);
  candidate.capabilities[2].hosts.desktop[0] = candidate.capabilities[0].hosts.desktop[0];
  assert.throws(() => validateHeadlessCapabilityMap(candidate, reference), /user-only action/);
});

test("an unknown built-in field or a misclassified public selector cannot gain a capability", () => {
  const builtIn = structuredClone(initial);
  builtIn.capabilities[1].hosts.desktop[0].selector.pointer = "/properties/unknownField";
  assert.throws(() => validateHeadlessCapabilityMap(builtIn, reference), /unreviewed or does not match/);

  const publicEffect = structuredClone(initial);
  publicEffect.capabilities[0].hosts.desktop[0].selector = {
    tool: "aisb_run_approved_build_step", profile: null, pointer: "/properties/step",
  };
  assert.throws(() => validateHeadlessCapabilityMap(publicEffect, reference), /unreviewed or does not match/);

  const mislabeled = structuredClone(initial);
  mislabeled.capabilities[0].interaction = "approved-effect";
  assert.throws(() => validateHeadlessCapabilityMap(mislabeled, reference), /unreviewed or does not match/);
});
