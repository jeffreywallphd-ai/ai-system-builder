import assert from "node:assert/strict";
import test from "node:test";
import {normalizeAssetId, type AssetDefinition} from "../../../../contracts/asset";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId, type WorkspaceRecord} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../../../../contracts/headless/headless-protocol";
import type {HeadlessAssetDefinitionReference} from "../../../../contracts/headless/headless-asset-metadata";
import type {AssetRegistryDefinitionReadPort} from "../../../ports/asset/asset-registry-read.port";
import type {AssetDefinitionCard, AssetDefinitionDetail} from "../../../services/asset/asset-registry-read-facade.types";
import {WorkspaceAssetRegistryReadFacade} from "../../../services/asset/workspace-asset-registry-read-facade.service";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION} from "../../../services/asset-packs/system-packs/system-foundation-pack.constants";
import {readSystemFoundationManifest} from "../../../services/asset-packs/system-packs";
import {ListWorkspaceSystemPackActivationsUseCase} from "../../workspace/list-workspace-system-pack-activations.use-case";
import {createSystemFoundationWorkspaceActivation} from "../../workspace/workspace-system-pack-activation-policy";
import {ReadHeadlessAssetMetadataUseCase} from "../headless-asset-metadata.use-case";

const organizationId = createOrganizationId("org.asset-test"), workspaceId = createWorkspaceId("workspace.asset-test");
const principalId = "principal.asset-test";
const hostIncarnationId = "06f5a599-0c24-4444-926a-fc2c5da9f062" as HeadlessHostIncarnationId;
const ref: HeadlessAssetDefinitionReference = {kind: "asset-definition", id: normalizeAssetId("custom.asset-test"), version: "1.0.0"};
const list = () => ({version, operation: "assets.list", input: {hostIncarnationId, workspaceId, limit: 1}});
const point = () => ({version, operation: "assets.read", input: {hostIncarnationId, workspaceId, definitionRef: {...ref}}});
function rawDefinition(): AssetDefinition {
  return {definitionId: ref.id, version: ref.version, assetType: "ui-component", assetFamily: "structural", displayName: "Example field",
    description: "Private author material", lifecycleStatus: "published", provenance: {sourceKind: "human-authored", createdBy: "private-author"},
    defaultConfiguration: {label: "private-value"}, aiContext: {private: "private-context"} as never, metadata: {private: "private-metadata"},
    configurationSchema: {fields: [{fieldId: "label", valueKind: "string", label: "Label", required: true, defaultValue: "private-default", exampleValues: ["private-example"]}], requiredFieldIds: ["label"], strict: true},
    ports: [{portId: "submitted", direction: "event", contract: {contractKind: "json"}, metadata: {private: true}}],
    requirements: [{requirementKind: "user-approval", required: true, summary: "Review before publication", details: {private: true}}],
    dependencies: [{dependencyKind: "asset", required: true, ref, metadata: {private: true}}],
    portRefs: [{kind: "asset-definition-version", id: normalizeAssetId("custom.port"), version: "1.0.0", metadata: {private: true}}],
    requirementRefs: [{kind: "asset-requirement", id: normalizeAssetId("requirement.synthetic")}],
    slots: [{schemaVersion: "asset-slot-definition.v1", slotId: "contents" as never, displayName: "Contents", cardinality: {minItems: 0, maxItems: 10}, metadata: {private: true}}],
  };
}
function rawCard(): AssetDefinitionCard {
  return {definitionRef: {...ref, metadata: {private: true}}, definitionId: ref.id, version: ref.version, assetType: "ui-component", assetFamily: "structural", displayName: "Example field", lifecycleStatus: "published",
    summary: "Reusable field", metadata: {private: true}, effectiveSourceSummary: {targetWorkspaceId: workspaceId, effectiveSourceKind: "user-library-linked", relationshipKind: "link", assetReference: ref, sourceWorkspaceId: createWorkspaceId("private-source-workspace")},
    assetAuthoringEffectiveSourceSummary: {targetWorkspaceId: workspaceId, effectiveSourceKind: "workspace-customized", assetReference: ref, baseAssetReference: ref}};
}
function fixture() {
  const calls: unknown[] = [], authorizations: unknown[] = [];
  const detail: AssetDefinitionDetail = {definition: rawDefinition(), effectiveSourceSummary: {targetWorkspaceId: workspaceId, effectiveSourceKind: "workspace-local", assetReference: ref}};
  const registry: AssetRegistryDefinitionReadPort = {
    async listDefinitionCards(query) {calls.push(query); return {items: [rawCard()], nextCursor: "opaque-next"};},
    async readDefinitionDetail(reference, options) {calls.push({reference, options}); return detail;},
  };
  const workspaceAccess = {async authorize(...args: Parameters<import("../../../ports/asset/workspace-asset-access.port").WorkspaceAssetAccessPort["authorize"]>) {authorizations.push(args);}};
  const context = {organizationId, workspaceId, principalId};
  const authority = {hostIncarnationId, context, stillAllowed: async () => true, isCurrent: () => true};
  const owner = new ReadHeadlessAssetMetadataUseCase({organizationId, registry, workspaceAccess});
  return {owner, registry, workspaceAccess, authority, calls, authorizations, detail};
}

test("read interface uses the original workspace authority and exact registry options without a write port", async () => {
  const f = fixture(); const result = await f.owner.execute(point(), f.authority);
  assert.equal(result.ok, true);
  assert.equal(f.authorizations.length, 3);
  assert.deepEqual(f.authorizations, Array(3).fill([workspaceId, "headless.assets.read", "asset:read"]));
  assert.deepEqual(f.calls, [{reference: ref, options: {workspaceId, includeValidation: false, includeAiContext: false,
    includeConfigurationSchema: true, includePorts: true, includeRequirements: true, includeResourceBackings: false, includeMetadata: false}}]);
  if (!result.ok || result.operation !== "assets.read") throw new Error("Missing asset record.");
  assert.equal(result.value.asset.configurationSchema?.fields[0].fieldId, "label");
  assert.equal(result.value.asset.ports[0].portId, "submitted");
  assert.equal(result.value.asset.dependencies[0].ref?.version, ref.version);
  assert.equal(result.value.asset.portRefs?.[0].version, "1.0.0");
  assert.equal(result.value.asset.requirementRefs?.[0].id, "requirement.synthetic");
  assert.equal(result.value.executionReadiness, "not-checked");
  assert.equal(result.value.configurationValues, "not-included");
  assert.doesNotMatch(JSON.stringify(result), /private-|metadata|aiContext|defaultValue|defaultConfiguration|exampleValues|createdBy/);
});

test("list preserves safe provenance and opaque pagination without source-workspace disclosure", async () => {
  const f = fixture(); const result = await f.owner.execute({...list(), input: {...list().input, searchText: "field", cursor: "opaque-old"}}, f.authority);
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{workspaceId, limit: 1, includeMetadata: false, searchText: "field", cursor: "opaque-old"}]);
  if (!result.ok || result.operation !== "assets.list") throw new Error("Missing asset inventory.");
  assert.equal(result.value.assets[0].source.effectiveSourceKind, "user-library-linked");
  assert.deepEqual(result.value.assets[0].source.baseDefinitionRef, ref);
  assert.equal(result.value.nextCursor, "opaque-next");
  assert.doesNotMatch(JSON.stringify(result), /private|sourceWorkspaceId|metadata|trustStatus|system-trusted/);
});

test("private unselected accessors never execute and selected accessors fail closed", async () => {
  const f = fixture(); let evaluated = 0;
  for (const name of ["metadata", "aiContext", "defaultConfiguration", "description"])
    Object.defineProperty(f.detail.definition, name, {enumerable: true, get() {evaluated++; throw new Error("private");}});
  assert.equal((await f.owner.execute(point(), f.authority)).ok, true);
  Object.defineProperty(f.detail.definition, "displayName", {enumerable: true, get() {evaluated++; return "private";}});
  assert.deepEqual(await f.owner.execute(point(), f.authority), {ok: false, code: "headless.unavailable"});
  assert.equal(evaluated, 0);
});

test("malformed and local proxy requests deny before any authorization or metadata I/O", async () => {
  const f = fixture(); let traps = 0;
  for (const request of [
    new Proxy(point(), {ownKeys() {traps++; return [];}}),
    {...point(), input: new Proxy(point().input, {ownKeys() {traps++; return [];}})},
    {...point(), input: {...point().input, definitionRef: new Proxy(ref, {ownKeys() {traps++; return [];}})}},
    {...list(), input: {...list().input, limit: 33}},
    {...point(), input: {...point().input, defaultConfiguration: {private: true}}},
  ]) assert.deepEqual(await f.owner.execute(request, f.authority), {ok: false, code: "headless.invalid-request"});
  assert.equal(traps, 0); assert.equal(f.calls.length + f.authorizations.length, 0);
});

test("wrong organization, missing actor, wrong workspace or changed host deny before reads", async () => {
  for (const changes of [{organizationId: "org.foreign"}, {principalId: undefined}, {workspaceId: "workspace.foreign"}]) {
    const f = fixture(); Object.assign(f.authority.context, changes);
    assert.deepEqual(await f.owner.execute(point(), f.authority), {ok: false, code: "headless.forbidden"});
    assert.equal(f.calls.length + f.authorizations.length, 0);
  }
  const f = fixture();
  assert.deepEqual(await f.owner.execute({...point(), input: {...point().input, hostIncarnationId: "c619253c-f6ed-4609-aa4e-7f95a7aa5f80"}}, f.authority), {ok: false, code: "headless.host-changed"});
  assert.equal(f.calls.length + f.authorizations.length, 0);
});

test("policy fences surround original workspace authorization, data read and result release", async () => {
  for (let allowedUntil = 0; allowedUntil < 6; allowedUntil++) {
    const f = fixture(); let checks = 0;
    f.authority.stillAllowed = async () => ++checks <= allowedUntil;
    assert.deepEqual(await f.owner.execute(point(), f.authority), {ok: false, code: "headless.forbidden"});
    assert.equal(f.calls.length, allowedUntil < 2 ? 0 : 1);
  }
  const f = fixture(); f.workspaceAccess.authorize = async () => {throw new Error("private authorization reason");};
  assert.deepEqual(await f.owner.execute(point(), f.authority), {ok: false, code: "headless.unavailable"});
  assert.equal(f.calls.length, 0);
});

test("held reads reject actor, workspace, host or context replacement and never retarget input", async () => {
  for (const change of ["request", "principal", "workspace", "organization", "host", "context"]) {
    const f = fixture(); let finish!: (value: AssetDefinitionDetail) => void;
    f.registry.readDefinitionDetail = async () => new Promise(resolve => {finish = resolve;});
    const request = point(); const pending = f.owner.execute(request, f.authority);
    await new Promise<void>(resolve => setImmediate(resolve));
    if (change === "request") request.input.definitionRef.version = "2.0.0";
    if (change === "principal") f.authority.context.principalId = "principal.foreign";
    if (change === "workspace") f.authority.context.workspaceId = createWorkspaceId("workspace.foreign");
    if (change === "organization") f.authority.context.organizationId = createOrganizationId("org.foreign");
    if (change === "host") f.authority.hostIncarnationId = "c619253c-f6ed-4609-aa4e-7f95a7aa5f80" as HeadlessHostIncarnationId;
    if (change === "context") f.authority.context = {...f.authority.context};
    finish(f.detail); const result = await pending;
    assert.equal(result.ok, change === "request");
    if (result.ok && result.operation === "assets.read") assert.equal(result.value.asset.definitionRef.version, "1.0.0");
  }
});

test("foreign or missing records have no legacy lookup fallback and expose no adapter details", async () => {
  for (const detail of [undefined, {...fixture().detail, definition: {...rawDefinition(), version: "9.0.0"}}]) {
    const f = fixture(); f.registry.readDefinitionDetail = async () => detail;
    assert.deepEqual(await f.owner.execute(point(), f.authority), {ok: false, code: "headless.not-found"});
  }
  const f = fixture(); f.registry.readDefinitionDetail = async () => {throw new Error("C:/private/adapter token");};
  assert.deepEqual(await f.owner.execute(point(), f.authority), {ok: false, code: "headless.unavailable"});
  const absent = new ReadHeadlessAssetMetadataUseCase({organizationId, registry: {} as AssetRegistryDefinitionReadPort, workspaceAccess: f.workspaceAccess});
  assert.deepEqual(await absent.execute(point(), f.authority), {ok: false, code: "headless.unavailable"});
});

test("contaminated lists, foreign source summaries and mismatched card identities expose no partial result", async () => {
  for (const items of [new Array(1), [rawCard(), rawCard()], [{...rawCard(), version: "2.0.0"}], [{...rawCard(), effectiveSourceSummary: {...rawCard().effectiveSourceSummary!, targetWorkspaceId: createWorkspaceId("workspace.foreign")}}]]) {
    const f = fixture(); f.registry.listDefinitionCards = async () => ({items});
    assert.deepEqual(await f.owner.execute(list(), f.authority), {ok: false, code: "headless.unavailable"});
  }
  const f = fixture(); let evaluated = 0;
  f.registry.listDefinitionCards = async () => Object.defineProperty({}, "items", {enumerable: true, get() {evaluated++; return [rawCard()];}}) as never;
  assert.deepEqual(await f.owner.execute(list(), f.authority), {ok: false, code: "headless.unavailable"});
  assert.equal(evaluated, 0);
});

test("asynchronous currentness cannot become a permission grant", async () => {
  const f = fixture();
  f.authority.isCurrent = (() => Promise.reject(new Error("private fence"))) as unknown as () => boolean;
  assert.deepEqual(await f.owner.execute(point(), f.authority), {ok: false, code: "headless.forbidden"});
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(f.calls.length + f.authorizations.length, 0);
});

for (const operation of ["assets.list", "assets.read"]) {
  for (const withdrawOnCall of [2, 4, 6]) {
    test(`queued authority withdrawal fences ${operation} at policy call ${withdrawOnCall}`, async () => {
      const f = fixture(); let calls = 0;
      f.authority.stillAllowed = async () => {
        if (++calls === withdrawOnCall) queueMicrotask(() => queueMicrotask(() => {
          f.authority.context.principalId = "principal.withdrawn";
        }));
        return true;
      };
      const result = await f.owner.execute(operation === "assets.list" ? list() : point(), f.authority);
      assert.deepEqual(result, {ok: false, code: "headless.forbidden"});
      assert.equal(f.calls.length, withdrawOnCall === 2 ? 0 : 1, "A withdrawn grant cannot dispatch original data I/O.");
    });
  }
}

test("actual workspace facade keeps foundation activation and query binding on the Headless read path", async () => {
  const f = fixture(); let active = true;
  const at = "2026-11-30T00:00:00.000Z";
  const workspace: WorkspaceRecord = {organizationId, workspaceId, displayName: "Test", status: "active", createdAt: at, updatedAt: at};
  const noWrite = async () => {throw new Error("A read must not write.");};
  const registry = new WorkspaceAssetRegistryReadFacade({
    assetRegistryRead: {async listDefinitionCards() {return {items: []};}, async readDefinitionDetail() {return undefined;}},
    workspaceRepository: {async readWorkspace(id) {return id === workspaceId ? workspace : undefined;}, async listWorkspaces() {return [workspace];}, saveWorkspace: noWrite, updateWorkspace: noWrite, archiveWorkspace: noWrite},
    listWorkspaceSystemPackActivations: new ListWorkspaceSystemPackActivationsUseCase({systemPackActivationRepository: {
      async listWorkspaceSystemPackActivations() {return active ? [createSystemFoundationWorkspaceActivation(workspaceId, at, undefined, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION)] : [];},
      async readWorkspaceSystemPackActivation() {return undefined;}, saveWorkspaceSystemPackActivation: noWrite, updateWorkspaceSystemPackActivation: noWrite,
    }}),
  });
  const owner = new ReadHeadlessAssetMetadataUseCase({organizationId, registry, workspaceAccess: f.workspaceAccess});
  const page = await owner.execute(list(), f.authority);
  assert.equal(page.ok, true);
  if (!page.ok || page.operation !== "assets.list") throw new Error("Missing effective foundation.");
  assert.equal(page.value.assets.length, 1);
  assert.equal(page.value.assets[0].source.effectiveSourceKind, "system-activated");
  const cursor = page.value.nextCursor; assert.ok(cursor);
  assert.deepEqual(await owner.execute({...list(), input: {...list().input, cursor, searchText: "changed query"}}, f.authority), {ok: false, code: "headless.unavailable"});
  const readRequest = {version, operation: "assets.read", input: {hostIncarnationId, workspaceId, definitionRef: page.value.assets[0].definitionRef}};
  assert.equal((await owner.execute(readRequest, f.authority)).ok, true);
  const seen = new Set<string>();
  let nextCursor: string | undefined;
  do {
    const next = await owner.execute({version, operation: "assets.list", input: {hostIncarnationId, workspaceId, limit: 32, ...(nextCursor ? {cursor: nextCursor} : {})}}, f.authority);
    assert.ok(next.ok && next.operation === "assets.list");
    for (const asset of next.value.assets) {
      const key = `${asset.definitionRef.id}@${asset.definitionRef.version}`;
      assert.equal(seen.has(key), false); seen.add(key);
      const detail = await owner.execute({version, operation: "assets.read", input: {hostIncarnationId, workspaceId, definitionRef: asset.definitionRef}}, f.authority);
      assert.equal(detail.ok, true, `Current Foundation detail must be readable: ${key}`);
    }
    nextCursor = next.value.nextCursor;
  } while (nextCursor);
  assert.ok(seen.size > 32, "Exercise real catalog pagination as well as individual schema shapes.");
  assert.equal(seen.size, readSystemFoundationManifest(SYSTEM_FOUNDATION_CURRENT_PACK_VERSION)!.assets.length);
  active = false;
  const result = await owner.execute(readRequest, f.authority);
  assert.deepEqual(result, {ok: false, code: "headless.unavailable"});
});
