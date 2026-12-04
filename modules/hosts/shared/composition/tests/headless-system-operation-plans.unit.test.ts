import assert from "node:assert/strict";
import test from "node:test";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildDigest} from "../../../../contracts/system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../../../contracts/system-builder";
import {HEADLESS_CONTRACT_VERSION, headlessOriginalSystemOperationPreparation, headlessPreparedSystemOperationForPlan,
  type HeadlessSystemOperationDraft} from "../../../../contracts/headless";
import {captureHeadlessSystemOperationConfiguration, createOwnedSystemOperationReviewValidation, type ResolveSystemOperationPreparation} from "../headlessSystemOperationPlans";
const host = "14ac2fc6-adf1-4479-b2f1-e220f76455c1" as HeadlessSystemOperationDraft["input"]["hostIncarnationId"],
  workspaceId = createWorkspaceId("workspace.operation-plan"), releaseId = normalizeSystemReleaseId("release.operation-plan"),
  hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
function request(): HeadlessSystemOperationDraft {
  return {version: HEADLESS_CONTRACT_VERSION, operation: "systems.invoke-lifecycle", input: {hostIncarnationId: host, workspaceId, releaseId,
    action: "install", expectedRevision: "not-installed", idempotencyKey: "d2e1d7ee-11be-4744-9bed-b31cc020cab0",
    lifecycle: {workspaceId, releaseId, systemId: normalizeSystemBuilderSystemId("system.operation-plan"), revisionId: normalizeSystemBuilderRevisionId("revision.1"),
      effects: "none", executionReadiness: "not-checked", operationalAuthority: "not-granted", state: "not-installed", revision: "not-installed", eligibleActions: ["install"], health: "stopped"},
    lockDigest: hash, releaseDigest: hash, hostPolicyDigest: "b".repeat(64), operationPolicyDigest: "c".repeat(64),
    preparationDigest: "d".repeat(64), operationContextDigest: "e".repeat(64), selectedRunDigest: null, relatedRelease: null, resources: [],
    limits: {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024, maximumConcurrentRuns: 1}}};
}
test("private operation configuration captures only an own passive complete factory", () => {
  let traps = 0; const factory: ResolveSystemOperationPreparation = () => {throw Error("Must not initialize.");};
  for (const config of [{allowSystemOperations: true}, {getSystemOperationPreparation: factory},
    Object.create({allowSystemOperations: true, getSystemOperationPreparation: factory}),
    Object.defineProperty({getSystemOperationPreparation: factory}, "allowSystemOperations", {get() {traps++; return true;}}),
    new Proxy({}, {ownKeys() {traps++; throw Error("PRIVATE");}})]) assert.equal(captureHeadlessSystemOperationConfiguration(config), undefined);
  const config = {allowSystemOperations: true, getSystemOperationPreparation: factory}, captured = captureHeadlessSystemOperationConfiguration(config);
  assert.ok(captured); assert.ok(Object.isFrozen(captured)); config.getSystemOperationPreparation = () => {throw Error("Changed.");}; assert.equal(traps, 0);
});
test("actual owning transaction reproduces exact operation and retires retained authority", async () => {
  const root = createInMemoryStructuredDocumentStore(), organizationId = createOrganizationId("organization.operation"), original = request(),
    target = {hostIncarnationId: host, fingerprint: "a".repeat(64), scope: {organizationId, workspaceId, principalId: "owner", registeredClientId: "client.operation"}};
  let retained: (() => boolean) | undefined, calls = 0, live = true, changed = false;
  const factory: ResolveSystemOperationPreparation = (owner, scope, value, current) => {
    assert.equal(owner.runInOwnedTransaction, undefined); assert.equal(owner.organizationId, undefined);
    assert.deepEqual(scope, target.scope); assert.deepEqual(value, original);
    const reader = {async execute(selected: unknown, authority: Parameters<ReturnType<ResolveSystemOperationPreparation>["execute"]>[1]) {
      assert.equal(this, reader); assert.deepEqual(selected, headlessOriginalSystemOperationPreparation(original));
      assert.deepEqual(authority.context, {organizationId, workspaceId, principalId: "owner"}); assert.equal(authority.clientId, "client.operation");
      retained = authority.isCurrent; assert.equal(current(), true); assert.equal(await authority.stillAllowed(), true); calls++;
      const result = headlessPreparedSystemOperationForPlan(original);
      return {ok: true as const, value: changed ? {...result, proposal: {...result.proposal,
        request: {...original, input: {...original.input, operationContextDigest: "f".repeat(64)}}}} : result};
    }}; return reader;
  };
  const validate = createOwnedSystemOperationReviewValidation(async () => true, factory, () => live);
  assert.equal(await validate(root.forOrganization(organizationId), target, [original], root), false); assert.equal(calls, 0);
  await root.runInOwnedTransaction!(async owner => {
    const p = owner.forOrganization(organizationId);
    assert.equal(await validate(p, target, [original], owner), true); assert.equal(retained!(), false);
    changed = true; assert.equal(await validate(p, target, [original], owner), "stale"); changed = false;
    assert.equal(await validate(p, {...target, scope: {...target.scope, workspaceId: createWorkspaceId("foreign")}}, [original], owner), false);
    assert.equal(await validate(p, target, [original, original], owner), false);
    const revoked = createOwnedSystemOperationReviewValidation(async () => {live = false; return true;}, factory, () => live);
    assert.equal(await revoked(p, target, [original], owner), false); assert.equal(calls, 2); live = true;
    let traps = 0; const active = Object.defineProperty({}, "scope", {enumerable: true, get() {traps++; throw Error("PRIVATE");}});
    assert.equal(await validate(p, active as never, [original], owner), false); assert.equal(traps, 0);
    const asyncFactory = (async () => {throw Error("PRIVATE");}) as unknown as ResolveSystemOperationPreparation;
    assert.equal(await createOwnedSystemOperationReviewValidation(async () => true, asyncFactory, () => true)(p, target, [original], owner), false);
  }, () => {});
});
