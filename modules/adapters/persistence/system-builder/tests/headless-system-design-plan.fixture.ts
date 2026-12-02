import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {TestContext} from "node:test";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../sqlite";
import {HEADLESS_CONTRACT_VERSION, parseHeadlessBuildPlanProposal, readHeadlessSystemDesignPlanRequest, headlessOriginalSystemDesignRequest,
  serializeHeadlessMutationInput, type HeadlessHostIncarnationId, type HeadlessSemanticEdit, type HeadlessPreparedSystemDesignChange,
  type HeadlessSystemDesignPreparationRequest} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {SYSTEM_FOUNDATION_PACK_V3_MANIFEST} from "../../../../application/services/asset-packs/system-packs";
import {ValidateSystemBuilderRevisionService} from "../../../../application/services/system-builder";
import {CreateSystemBuilderSystemUseCase, HeadlessSystemAuthoringUseCase, PrepareHeadlessSystemDesignChangeUseCase} from "../../../../application/use-cases/system-builder";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import type {HeadlessOperationStorePort} from "../../../../application/ports/system-builder";
import {createStructuredSystemBuilderRepository} from "../createStructuredSystemBuilderRepository";
import {createStructuredHeadlessOperationStore} from "../createStructuredHeadlessOperationStore";
import {createStructuredHeadlessPlanReviewRepository} from "../createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStepWithSystemDesigns, type OwnedSystemDesignChanges} from "../createStructuredHeadlessPlanStepOperationStore";

export async function systemDesignPlanFixture(t: TestContext, storage: "Core" | "SQLite" = "Core", children = false) {
  let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;
  if (storage === "SQLite") {
    const boundary = await realpath(tmpdir()), directory = await realpath(await mkdtemp(join(boundary, "system-design-")));
    const identity = await lstat(directory, {bigint: true});
    database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory})});
    t.after(async () => {await database?.close(); const current = await lstat(directory, {bigint: true});
      assert.equal(dirname(directory), boundary); assert.equal(await realpath(directory), directory);
      assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
      await rm(directory, {recursive: true});});
  }
  const platform = database?.documents ?? createInMemoryStructuredDocumentStore();
  const scope = {organizationId: createOrganizationId("organization.design-plan"), workspaceId: createWorkspaceId("workspace.design-plan"),
    principalId: "principal.design-plan", registeredClientId: "338f8450-d7a0-45cc-89bd-8e97889b6a55"};
  const host = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId;
  const partition = platform.forOrganization(scope.organizationId), repository = createStructuredSystemBuilderRepository(partition);
  const flags = {current: true, allowed: true, now: 1000, compilations: 0, policyCalls: 0, sourceAllowed: true,
    mutateReply: undefined as ((value: HeadlessPreparedSystemDesignChange) => unknown) | undefined,
    onAuthorize: undefined as (() => void) | undefined};
  const now = () => "2026-12-02T16:00:00.000Z";
  const exact = async (ref: {id: unknown; version?: string}) => SYSTEM_FOUNDATION_PACK_V3_MANIFEST.assets.map(v => v.definition).find(v => v.definitionId === ref.id && v.version === ref.version);
  const validator = new ValidateSystemBuilderRevisionService({readExactDefinition: exact}, now);
  const access = {async authorize(workspace: typeof scope.workspaceId) {if (workspace !== scope.workspaceId || !flags.allowed) throw new Error("PRIVATE access denial");}};
  const created = await new CreateSystemBuilderSystemUseCase({repository, validator, now, generateSystemId: () => "system.design-plan"})
    .execute({workspaceId: scope.workspaceId, name: "PRIVATE existing name", actorId: scope.principalId});
  assert.ok(created.ok); assert.ok(created.value.currentRevisionId);
  const initial = await repository.readRevision(scope.workspaceId, created.value.systemId, created.value.currentRevisionId); assert.ok(initial);
  const page = initial.instances.find(v => v.definitionRef.id === "builtin.layout.page.single"); assert.ok(page);
  const add = (instanceId: string, parent = page.instanceId, order = 0): HeadlessSemanticEdit => ({kind: "add", instanceId,
    definitionId: "builtin.ui.container", version: "3.0.0", configuration: {label: "Synthetic area"}, parentInstanceId: parent, slotId: "content", order});
  const current = () => flags.current;
  const grant = {organizationId: scope.organizationId, principalId: scope.principalId, registeredClientId: scope.registeredClientId,
    canUse: async () => flags.allowed && flags.current, isCurrent: current};
  function author(owner: StructuredDocumentStore, operations: Pick<HeadlessOperationStorePort, "run">) {
    return new HeadlessSystemAuthoringUseCase({organizationId: scope.organizationId,
      repository: createStructuredSystemBuilderRepository(owner.forOrganization(scope.organizationId)), access, operations,
      templates: {materialize() {throw new Error("No template loading in design edits.");}}, validator: () => validator,
      resolveDefinition: async (workspace, ref) => workspace === scope.workspaceId ? exact(ref) : undefined,
      generateSystemId: () => "never.generated", digest: text => createHash("sha256").update(text).digest("hex"), now});
  }
  if (children) {
    const original = author(platform, createStructuredHeadlessOperationStore(platform, () => flags.now, {authorize: async () => true}));
    const input = {hostIncarnationId: host, workspaceId: scope.workspaceId, systemId: created.value.systemId,
      baseRecordRevision: 1, baseRevisionId: initial.revisionId, edits: [add("node.parent"), add("node.child", "node.parent" as never)]};
    const preview = await original.execute({version: HEADLESS_CONTRACT_VERSION, operation: "systems.preview-edits", input}, host, grant);
    assert.ok(preview.ok && preview.value.kind === "preview");
    const saved = await original.execute({version: HEADLESS_CONTRACT_VERSION, operation: "systems.apply-edits",
      input: {...input, previewDigest: preview.value.previewDigest, idempotencyKey: "24aaa01a-1104-4d75-81cc-4d1baa530001"}}, host, grant);
    assert.ok(saved.ok && saved.value.kind === "committed");
  }
  const record = await repository.readRecord(scope.workspaceId, created.value.systemId); assert.ok(record?.currentRevisionId);
  const base = await repository.readRevision(scope.workspaceId, record.systemId, record.currentRevisionId); assert.ok(base);
  const desired = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-design-change", input: {hostIncarnationId: host,
    workspaceId: scope.workspaceId, systemId: record.systemId, baseRecordRevision: record.revision, baseRevisionId: base.revisionId,
    idempotencyKey: "aa3f9e7b-10c6-4699-95b3-ef04d6e19801", edits: children ? [{kind: "remove", instanceId: "node.parent"} as const]
      : [add("node.first"), add("node.second", page.instanceId, 1), {kind: "configure", instanceId: "node.first", values: {label: "Reviewed area"}} as const]}};
  const prepare = async (owner: StructuredDocumentStore, input: HeadlessSystemDesignPreparationRequest["input"] = desired.input) => {
    const original = author(owner, {async run() {throw new Error("No effects in preparation.");}});
    return new PrepareHeadlessSystemDesignChangeUseCase({organizationId: scope.organizationId, workspaceAccess: access, getPreview: () => original})
      .execute({...desired, input}, {hostIncarnationId: host, clientId: scope.registeredClientId,
        context: {organizationId: scope.organizationId, principalId: scope.principalId, workspaceId: scope.workspaceId},
        isCurrent: current, stillAllowed: async () => flags.allowed && flags.current && flags.sourceAllowed});
  };
  const first = await prepare(platform); assert.ok(first.ok, JSON.stringify(first));
  const decoded = readHeadlessSystemDesignPlanRequest({...first.value.proposal.request,
    input: {...first.value.proposal.request.input, requiredScopes: first.value.requiredScopes, summary: first.value.summary}}, host); assert.ok(decoded.ok);
  const {hostIncarnationId: _host, workspaceId: _workspace, ...stepInput} = decoded.request.input;
  const proposal = {hostIncarnationId: host, workspaceId: scope.workspaceId, steps: [{operation: decoded.request.operation, ...stepInput}]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowSystemDesignChanges: true}); assert.ok(parsed.ok);
  const target = {hostIncarnationId: host, scope, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")};
  const authorize = async (owner: StructuredDocumentStore, actual: typeof scope) => {
    assert.equal(owner.organizationId, undefined); assert.deepEqual(actual, scope); flags.policyCalls++; flags.onAuthorize?.();
    return flags.current && flags.allowed;
  };
  const owner: OwnedSystemDesignChanges = {async prepare(owned, request, actual, fence) {
    assert.equal(this, owner); assert.equal(owned.organizationId, undefined); assert.deepEqual(actual, scope); flags.compilations++;
    if (!fence() || !flags.sourceAllowed) return;
    const original = headlessOriginalSystemDesignRequest(request), {previewDigest: _digest, ...input} = original.input;
    const result = await prepare(owned, input); if (!result.ok) return;
    return (flags.mutateReply ? flags.mutateReply(result.value) : result.value) as HeadlessPreparedSystemDesignChange;
  }};
  const options: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [platform, async owned => authorize(owned, scope), () => flags.now];
  options[21] = {allowNew: true, allowStored: true, async validate(_partition, selected, requests, owning) {
    for (const request of requests) if (request.operation === "systems.apply-edits") {
      const value = await owner.prepare(owning, request, selected.scope, current);
      if (!value || serializeHeadlessMutationInput(value.proposal.request) !== serializeHeadlessMutationInput(request) ||
          !isDeepStrictEqual(value.requiredScopes, request.input.requiredScopes) || !isDeepStrictEqual(value.summary, request.input.summary)) return false;
    }
    return flags.current;
  }};
  const reviews = createStructuredHeadlessPlanReviewRepository(...options);
  const query = {target, isCurrent: current};
  const propose = () => reviews.propose({...query, proposal});
  const decide = (expectedRevision: number, decision: {kind: "approve"; mode: "whole-plan"} | {kind: "approve"; mode: "each-change"; step: number} | {kind: "revoke"}, channel: "app-popup" | "authenticated-chat" = "app-popup") =>
    new HeadlessBuildPlanReviewUseCase(reviews, () => flags.now).decide({fingerprint: target.fingerprint, expectedRevision, decision}, host, scope,
      {organizationId: scope.organizationId, principalId: scope.principalId, channel, isCurrent: current, canDecide: async () => flags.allowed});
  const stepOptions = (approvalRevision = 2): Parameters<typeof prepareStructuredHeadlessPlanStepWithSystemDesigns> => {
    const values: Parameters<typeof prepareStructuredHeadlessPlanStepWithSystemDesigns> = [platform, {...query, approvalRevision, step: 1}, authorize, () => flags.now];
    values[19] = owner; return values;
  };
  const open = (approvalRevision = 2) => prepareStructuredHeadlessPlanStepWithSystemDesigns(...stepOptions(approvalRevision));
  const execute = async (approvalRevision = 2) => {const step = await open(approvalRevision); if (!step || step.kind !== "system") return;
    return author(platform, step.operations).execute(step.request, host, grant);};
  return {platform, partition, repository, scope, host, flags, record, base, first: first.value, decoded: decoded.request,
    desired, proposal, parsed, target, query, owner, options, reviews, propose, decide, stepOptions, open, execute, author, grant};
}
