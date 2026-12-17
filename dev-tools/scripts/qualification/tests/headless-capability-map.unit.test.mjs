import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { capabilityMapPath, checkHeadlessCapabilityMap, validateHeadlessCapabilityMap } from "../check-headless-capability-map.mjs";

const repo = new URL("../../../../", import.meta.url);
const matrix = JSON.parse(readFileSync(new URL(capabilityMapPath, repo), "utf8"));
const initial = {schema_version: matrix.schema_version, coverage: "initial", evidence: matrix.evidence, capabilities:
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
    [row => {row.evidence = {owner: "modules/../outside.txt", test: "modules/../outside.txt"};}, /repository file/],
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
  assert.throws(() => validateHeadlessCapabilityMap(builtIn, reference), /does not exist in the registered catalog/);

  const publicEffect = structuredClone(initial);
  publicEffect.capabilities[0].hosts.desktop[0].selector = {
    tool: "aisb_run_approved_build_step", profile: null, pointer: "/properties/step",
  };
  assert.throws(() => validateHeadlessCapabilityMap(publicEffect, reference), /unreviewed or does not match/);

  const mislabeled = structuredClone(initial);
  mislabeled.capabilities[0].interaction = "approved-effect";
  assert.throws(() => validateHeadlessCapabilityMap(mislabeled, reference), /unreviewed or does not match/);
});

test("the complete crosswalk refuses missing tools, unknown evidence and disabled profile operations", () => {
  const independent = structuredClone(matrix);
  independent.capabilities = independent.capabilities.filter(row => row.id !== "home.renew-window");
  assert.throws(() => validateHeadlessCapabilityMap(independent, reference), /every published tool/);

  const badProof = structuredClone(initial);
  badProof.capabilities[0].hosts.desktop[0].evidence = "unsupported-evidence";
  assert.throws(() => validateHeadlessCapabilityMap(badProof, reference), /unknown evidence/);

  const badVariant = structuredClone(matrix);
  const example = badVariant.capabilities.find(row => row.id === "image-generation.plan-generation");
  example.hosts.managed[0].selector.profile = null;
  assert.throws(() => validateHeadlessCapabilityMap(badVariant, reference), /does not exist in the matching schema/);

  const widerAuthority = structuredClone(matrix);
  const read = widerAuthority.capabilities.find(row => row.id === "catalog.list");
  for (const row of Object.values(read.hosts).flat()) row.selector.variant.value = "prepare-draft-transition";
  assert.throws(() => validateHeadlessCapabilityMap(widerAuthority, reference), /does not match the documented interaction/);
});

test("other tool variants cannot stand in for unpublished actions in one host profile", () => {
  const candidate = structuredClone(matrix);
  const image = candidate.capabilities.find(row => row.id === "image-generation.image-outputs");
  image.hosts.managed = image.hosts.managed.filter(row => row.selector?.profile !== "managed-image-and-workspace-actions");
  assert.throws(() => validateHeadlessCapabilityMap(candidate, reference), /needs the managed-image-and-workspace-actions aisb_model_workflow operations/);

  const asset = structuredClone(matrix);
  asset.capabilities = asset.capabilities.filter(row => row.id !== "catalog.definition");
  assert.throws(() => validateHeadlessCapabilityMap(asset, reference), /needs every desktop aisb_asset_metadata operation/);
});

test("complete coverage preserves a dispatch field and each distinct reveal action", () => {
  for (const pointer of ["/properties/step", "/properties/fingerprint"]) {
    const candidate = structuredClone(matrix);
    candidate.capabilities.find(row => row.id === "workspaces.apply-approvals").hosts.desktop[0].selector.pointer = pointer;
    assert.throws(() => validateHeadlessCapabilityMap(candidate, reference), /does not match the documented interaction/);
  }
  const missingVariant = structuredClone(matrix);
  delete missingVariant.capabilities.find(row => row.id === "systems.show-validation").hosts.desktop[0].selector.variant;
  assert.throws(() => validateHeadlessCapabilityMap(missingVariant, reference), /does not match the documented interaction/);

  const missingReveal = structuredClone(matrix);
  missingReveal.capabilities = missingReveal.capabilities.filter(row => row.id !== "systems.show-validation");
  assert.throws(() => validateHeadlessCapabilityMap(missingReveal, reference), /needs every desktop aisb_present_in_window operation/);
});

test("Managed account administration has an external handoff and the Security page only offers status", () => {
  const admin = matrix.capabilities.find(row => row.id === "security.manage-identity").hosts.managed[0];
  assert.equal(admin.availability, "unavailable");
  assert.equal(admin.selector, null);
  assert.match(admin.requirement, /server or identity-provider administrator/);
  const status = matrix.capabilities.find(row => row.id === "security.connection-status").hosts.managed[0];
  assert.equal(status.availability, "conditional");
  assert.equal(status.selector, null);
  assert.match(status.requirement, /view the current connection and sign-in status/);
});
