import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_TEST_PROFILE, readHeadlessSystemTestPlanRequest} from "../../../../contracts/headless";
import {createOwnedSystemTestReviewValidation} from "../headlessSystemTestPlans";

function fixture() {
  const root = createInMemoryStructuredDocumentStore(), organizationId = createOrganizationId("organization.test-review"),
    workspaceId = createWorkspaceId("workspace.test-review"), hostIncarnationId = randomUUID() as never;
  const parsed = readHeadlessSystemTestPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-build", input: {
    hostIncarnationId, workspaceId, systemId: "system.test", revisionId: "revision.test", buildId: "build.test", lockDigest: "sha256:" + "a".repeat(64),
    manifestDigest: "sha256:" + "b".repeat(64), entityType: "service-request", profileId: HEADLESS_SYSTEM_TEST_PROFILE.id, idempotencyKey: randomUUID()}}, hostIncarnationId);
  assert.ok(parsed.ok);
  const target = {hostIncarnationId, fingerprint: "a".repeat(64), scope: {organizationId, workspaceId, principalId: "owner", registeredClientId: "client.test"}};
  return {root, target, requests: [parsed.request], partition: root.forOrganization(organizationId)};
}
test("metadata review needs an actual inner owner, exact organization/workspace and strict current policy", async () => {
  const f = fixture(); let calls = 0;
  const validate = createOwnedSystemTestReviewValidation(async () => {calls++; return true;}, () => true);
  assert.equal(await validate(f.partition, f.target, f.requests, f.root), false); assert.equal(calls, 0);
  await f.root.runInOwnedTransaction!(async owner => {
    const partition = owner.forOrganization(f.target.scope.organizationId);
    assert.equal(await validate(partition, f.target, f.requests, owner), "stale"); assert.equal(calls, 1);
    assert.equal(await validate(partition, {...f.target, scope: {...f.target.scope, workspaceId: createWorkspaceId("workspace.foreign")}}, f.requests, owner), false);
    assert.equal(await validate(owner.forOrganization(createOrganizationId("organization.foreign")), f.target, f.requests, owner), false);
    assert.equal(calls, 1);
    assert.equal(await createOwnedSystemTestReviewValidation(async () => false, () => true)(partition, f.target, f.requests, owner), false);
    assert.equal(await createOwnedSystemTestReviewValidation(async () => true, () => false)(partition, f.target, f.requests, owner), false);
  }, () => {});
});
test("active request/policy inputs are denied without evaluating getters or Proxy traps", async () => {
  const f = fixture(); let observed = 0;
  const validate = createOwnedSystemTestReviewValidation(async () => {observed++; return true;}, () => true);
  await f.root.runInOwnedTransaction!(async owner => {
    const partition = owner.forOrganization(f.target.scope.organizationId);
    const active = Object.defineProperty({}, "hostIncarnationId", {enumerable: true, get() {observed++; throw Error("PRIVATE");}});
    assert.equal(await validate(partition, active as never, f.requests, owner), false);
    const proxy = new Proxy(f.requests, {ownKeys() {observed++; throw Error("PRIVATE");}});
    assert.equal(await validate(partition, f.target, proxy, owner), false);
    const policy = new Proxy(async () => true, {apply() {observed++; throw Error("PRIVATE");}});
    assert.equal(await createOwnedSystemTestReviewValidation(policy, () => true)(partition, f.target, f.requests, owner), false);
  }, () => {});
  assert.equal(observed, 0);
});
test("a withdrawn currentness fence stays withdrawn and suppresses original source reads", async () => {
  const f = fixture(); let current = true, policies = 0;
  const validate = createOwnedSystemTestReviewValidation(async () => {policies++; current = false; return true;}, () => current);
  await f.root.runInOwnedTransaction!(async owner => {
    assert.equal(await validate(owner.forOrganization(f.target.scope.organizationId), f.target, f.requests, owner), false);
    assert.equal(policies, 1);
  }, () => {});
});
