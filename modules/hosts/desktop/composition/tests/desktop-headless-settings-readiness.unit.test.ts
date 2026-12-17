import assert from "node:assert/strict";
import {test} from "node:test";

import {createLocalApplicationSettingsAdapter} from "../../../../adapters/persistence/settings";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createDesktopHeadlessClientAuthority} from "../../../../adapters/security/headless";
import {ReadHeadlessSettingsReadinessUseCase} from "../../../../application/use-cases/workspace/read-headless-settings-readiness.use-case";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {SHARED_MODEL_STORAGE_DIRECTORY_SETTING_KEY} from "../../../../contracts/settings";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {composeDesktopHeadlessReads} from "../composeDesktopHeadlessReads";

const hostIncarnationId = "41155d53-5771-4870-b31d-574bb19dfb02";
assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
const workspaceId = createWorkspaceId("settings-fixture-workspace"), organizationId = createOrganizationId("settings-fixture-org");
const principalId = "settings-fixture-principal", target = {hostIncarnationId, workspaceId};
const request = {version, operation: "settings.readiness", input: target} as const;
const denied = {ok: false, code: "headless.forbidden"};

test("Desktop returns finite Settings preferences for the exact current read grant", async () => {
  const identity = {organizationId, principalId};
  const at = "2026-12-17T00:00:00.000Z";
  const settings = createLocalApplicationSettingsAdapter({filePath: "settings-fixture", documents: createInMemoryStructuredDocumentStore()});
  await settings.updateValue({key: "runtime.python.defaultDevice", value: "cuda"});
  await settings.updateValue({key: SHARED_MODEL_STORAGE_DIRECTORY_SETTING_KEY, value: "C:/unrelated-fixture"});
  let live = true, response = true, allowed = true, revokeOnRead = false, reads = 0, stateReads = 0;
  const readiness = new ReadHeadlessSettingsReadinessUseCase({settings: {async readValues(input) {
    reads++;
    const values = await settings.readValues(input);
    if (revokeOnRead) live = false;
    return values;
  }}, readPythonStatus() {stateReads++; return "stopped";}});
  const read = composeDesktopHeadlessReads({hostIncarnationId, identity, settingsReadiness: readiness,
    workspaceRepository: {async readWorkspace(id) {return {workspaceId: id, organizationId, status: "active",
      displayName: "Fixture", createdAt: at, updatedAt: at};}},
    authorization: {async authorizeWorkspaceOperation(input) {
      assert.deepEqual(input.requiredScopes, ["workspace:read", "settings:read", "runtime:read"]);
      if (!allowed) throw Error("No Settings access for this request.");
    }},
    getUseCases: () => assert.fail("Settings metadata must not open System services."), isOpen: () => true});
  const grant = async () => ({...identity, workspaceIds: [workspaceId], registeredClientId: "settings-fixture-registration",
    operations: [...HEADLESS_READ_OPERATIONS, "settings.readiness"] as const,
    isCurrent: () => live, isReadCurrent: () => response});
  const pairing = createDesktopHeadlessClientAuthority({
    documents: createInMemoryStructuredDocumentStore().forOrganization(organizationId),
    identity,
    canReadWorkspace: async (id) => id === workspaceId,
    canReviewPlans: async (id) => id === workspaceId,
    allowNewModelSourcePairings: true,
  });
  try {
    for (const access of ["read", "plan-review"] as const) {
      const pending = await pairing.beginPairing(workspaceId, () => true, access);
      assert.equal(pending.status, "ready");
      const paired = await pairing.completePairing(pending.pairingCode);
      assert.equal(paired.status, "paired");
      const existingGrant = await pairing.verifyCredential(paired.credential);
      assert.ok(existingGrant);
      assert.ok(existingGrant.isCurrent());
      assert.equal(existingGrant.modelSourceRead, access === "plan-review" ? true : undefined);
      assert.equal(existingGrant.operations.includes("settings.readiness"), false);
      assert.deepEqual(await read(request, async () => ({...existingGrant, isReadCurrent: () => true})), denied);
    }
  } finally {
    pairing.close();
  }
  assert.deepEqual(await read({...request, input: {...target, workspaceId: createWorkspaceId("other-workspace")}}, grant), denied);
  allowed = false;
  assert.deepEqual(await read(request, grant), denied);
  allowed = true;
  response = false;
  assert.deepEqual(await read(request, grant), denied);
  assert.equal(reads, 0);
  response = true;
  assert.deepEqual(await read(request, grant), {ok: true, operation: "settings.readiness", value: {...target,
    pythonDevice: "cuda", pythonDtype: "auto", imageGpuType: "auto", pythonRuntimeStatus: "stopped"}});
  assert.equal(reads, 1);
  assert.equal(stateReads, 1);
  revokeOnRead = true;
  assert.deepEqual(await read(request, grant), denied);
  assert.equal(stateReads, 1);
});
