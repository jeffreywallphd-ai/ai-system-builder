import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import type {TestContext} from "node:test";
import {isDeepStrictEqual} from "node:util";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readHeadlessPlanReviewAgentRequest, type HeadlessPlanReviewDecisionChoice} from "../../../../contracts/headless";
import type {HeadlessPlanReviewTarget} from "../../../../application/ports/system-builder/headless-build-plan-review.port";
import {AuthorizeWorkspaceOperationService} from "../../../../application/services/security";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {composeManagedHeadlessPlanApprovals} from "../../../server/composition/composeManagedHeadlessPlanApprovals";
import {createStructuredHeadlessPlanReviewRepository, type ImageGenerationReviewOptions, type ImageImportReviewOptions}
  from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";

export type ImageApprovalHost = "Desktop" | "Managed";
export type ImageApprovalStorage = "Core" | "SQLite";
export type ImageApprovalFamily = "generation" | "import";
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Original host/repository/role-policy composition, with controlled declared
 * source metadata and a policy observer/denier. No checkpoint/output bytes,
 * engine, worker, provider, actual Root, browser or PostgreSQL qualification. */
export async function imageHostApprovalFixture(t: TestContext, host: ImageApprovalHost, storage: ImageApprovalStorage) {
  let database: DatabaseSync | undefined;
  if (storage === "SQLite") {database = new DatabaseSync(":memory:"); migrateLocalSqliteDatabase(database); t.after(() => database!.close());}
  const original = database ? createSqliteStructuredDocumentStore(database) : createInMemoryStructuredDocumentStore();
  const state = {current: true, host: true, read: true, document: true, now: Date.now(), nativeCalls: 0,
    source: true as boolean | "stale", sourceCalls: 0, onValidate: undefined as (() => void | Promise<void>) | undefined,
    deniedScopes: new Set<string>(), onNow: undefined as (() => void) | undefined,
    onCurrent: undefined as (() => void) | undefined, onDocument: undefined as (() => void) | undefined};
  const policyCalls: {operation: string; scopes: readonly string[]}[] = [];
  const originalAuthorization = AuthorizeWorkspaceOperationService.prototype.authorizeWorkspaceOperation;
  t.mock.method(AuthorizeWorkspaceOperationService.prototype, "authorizeWorkspaceOperation", function (
    this: AuthorizeWorkspaceOperationService, ...args: Parameters<typeof originalAuthorization>) {
    const input = args[0]; policyCalls.push({operation: input.operation, scopes: [...input.requiredScopes]});
    if (input.requiredScopes.some(scope => state.deniedScopes.has(scope))) return Promise.reject(Error("Synthetic policy refusal."));
    return Reflect.apply(originalAuthorization, this, args) as ReturnType<typeof originalAuthorization>;
  });
  const managedPlatform: StructuredDocumentStore = {...original, async publishWithStableReads(check, publish) {
    return original.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
  }};
  const platform = host === "Managed" ? managedPlatform : original;
  const at = new Date(state.now).toISOString(), identity = await initializeLocalIdentityProfile({documents: platform,
    organizationDisplayName: "Synthetic image approval", principalDisplayName: "Synthetic", now: () => at, createId: randomUUID});
  const rootDirectory = "synthetic-image-approval-root", documents = platform.forOrganization(identity.organizationId),
    workspaces = createLocalWorkspaceRepository({rootDirectory, documents}), workspaceId = createWorkspaceId("workspace.image-approval");
  const workspace = {organizationId: identity.organizationId, workspaceId, displayName: "Synthetic images", status: "active" as const, createdAt: at, updatedAt: at};
  await workspaces.saveWorkspace(workspace);
  const rawHostIncarnationId: string = randomUUID(); assert.ok(isHeadlessHostIncarnationId(rawHostIncarnationId));
  const hostIncarnationId = rawHostIncarnationId;
  const registeredClientId = randomUUID(), scope = {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId, registeredClientId};
  const context = {organizationId: identity.organizationId, principalId: identity.principalId}, contexts = {getCurrentOrganizationContext: () => context};
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId});
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity});
  const current = () => {state.onCurrent?.(); return state.current;}, hostCurrent = () => state.host,
    documentCurrent = () => {state.onDocument?.(); return state.document && state.host;},
    clock = () => {state.onNow?.(); return state.now;};
  const grant = {...scope, workspaceIds: [workspaceId] as const, operations: ["host.describe"] as const, planReview: true as const,
    modelSourceRead: true as const, isCurrent: current, isReadCurrent: () => state.current && state.read, isOperationCurrent: current};
  const registration = {...scope, purpose: "plan-review" as const, modelSourceRead: true as const, isCurrent: current};
  const model = {modelRecordId: "model.synthetic-image", updatedAt: at}, taskId = randomUUID(), reviewDigest = "sha256:" + "c".repeat(64);
  const checkpointReference = {workspaceId, ...model, fileName: "synthetic.safetensors", byteLength: 1024, sha256: "a".repeat(64)};
  const image = (index: number) => ({index, mediaType: "image/png", width: 64, height: 64, byteLength: 1234, sha256: String(index + 1).repeat(64)});
  await documents.writeDocument("image-approval-test-sources", "generation", {model, checkpointReference});
  await documents.writeDocument("image-approval-test-sources", taskId, {reviewDigest, images: [image(0), image(1)]});
  async function validate(family: ImageApprovalFamily, partition: StructuredDocumentStore, actual: HeadlessPlanReviewTarget,
    requests: Parameters<NonNullable<ImageGenerationReviewOptions["validate"]>>[2], owner: StructuredDocumentStore) {
    state.sourceCalls++; assert.equal(partition.organizationId, scope.organizationId); assert.equal(owner.organizationId, undefined);
    assert.equal(owner.runInOwnedTransaction, undefined); assert.deepEqual(actual.scope, scope);
    await state.onValidate?.(); if (state.source !== true) return state.source;
    for (const request of requests) {
      if (family === "generation" && request.operation === "models.generate-image") {
        const row = await partition.readDocument<{model: typeof model; checkpointReference: typeof checkpointReference}>("image-approval-test-sources", "generation");
        if (!row || !isDeepStrictEqual(row.value.model, request.input.model) || !isDeepStrictEqual(row.value.checkpointReference, request.input.checkpointReference)) return "stale";
      }
      if (family === "import" && request.operation === "models.import-images") {
        const row = await partition.readDocument<{reviewDigest: string; images: ReturnType<typeof image>[]}>("image-approval-test-sources", request.input.taskId);
        if (!row || row.value.reviewDigest !== request.input.reviewDigest || request.input.images.some(selected => !isDeepStrictEqual(row.value.images[selected.index], selected))) return "stale";
      }
    }
    return true;
  }
  const generation: ImageGenerationReviewOptions = {allowNew: true, allowStored: true,
    validate: (...args) => validate("generation", ...args)}, imports: ImageImportReviewOptions = {allowNew: true, allowStored: true,
    validate: (...args) => validate("import", ...args)};
  const systems = {composeHeadlessAuthoring() {state.nativeCalls++; assert.fail("Image approval cannot dispatch a System command.");}};
  const base = {hostIncarnationId, platform, rootDirectory, workspaces, authorization, systems};
  type Config = "both" | "none" | "generation" | "import";
  function configuration(config: Config) {return {...(config === "both" || config === "generation" ? {imageGenerationReview: generation} : {}),
    ...(config === "both" || config === "import" ? {imageImportReview: imports} : {})};}
  function compose(config: Config = "both", proof = true) {
    const source = configuration(config);
    return host === "Desktop" ? composeDesktopHeadlessPlanReview({...base, ...source, identity, isOpen: hostCurrent}) :
      composeManagedHeadlessPlanReview({...base, ...source, contexts, placement, ...(proof ? {isModelHostCurrent: hostCurrent} : {})});
  }
  function approvals(config: Config = "both") {
    const source = configuration(config);
    return host === "Desktop" ? composeDesktopHeadlessPlanApprovals({...base, ...source, identity, isOpen: hostCurrent,
      now: clock, capturePlanReviewClients: async () => [{registeredClientId, isCurrent: current}]}) :
      composeManagedHeadlessPlanApprovals({...base, ...source, contexts, placement, planClientId: registeredClientId,
        allowContextQuery: true, now: clock});
  }
  type ReviewOwner = ReturnType<typeof compose>;
  type ApprovalOwner = ReturnType<typeof approvals>;
  const owner = compose(), approval = approvals(), document = {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()};
  const capabilities = {allowLocalFileSave: false, allowContextQuery: true, allowModelImageGeneration: true, allowModelImageImport: true};
  function build(family: ImageApprovalFamily, ordinary = false, withContext = false) {
    const steps = family === "generation" ? [0, 1].map(index => ({operation: "models.generate-image", idempotencyKey: randomUUID(),
      name: "Synthetic illustration " + index, model, checkpointReference, promptDigest: "sha256:" + String(index + 2).repeat(64),
      settings: {width: 64, height: 64, steps: 1, cfg: 1, seed: index, numImages: 1}})) : [0, 1].map(index => ({operation: "models.import-images",
      idempotencyKey: randomUUID(), name: "Synthetic imported image " + index, taskId, reviewDigest, images: [image(index)]}));
    const proposal = {hostIncarnationId, workspaceId, steps: ordinary
      ? [{operation: "systems.create", idempotencyKey: randomUUID(), name: "Synthetic System", templateId: "reference.secured-data-review@1.0.0"}]
      : [...(withContext ? [{operation: "context.query", idempotencyKey: randomUUID(),
        reference: {workspaceId, contextId: randomUUID(), taskId: randomUUID(), kind: "rag-database", artifactDigest: "sha256:" + "d".repeat(64)},
        queryDigest: "sha256:" + "e".repeat(64), modelRecordId: "model.synthetic-embedding", modelUpdatedAt: at, maximumResults: 3, embeddingDevice: "cpu"}] : []), ...steps]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, hostIncarnationId, capabilities); assert.ok(parsed.ok);
    const fingerprint = hash(parsed.preview), target = {hostIncarnationId, fingerprint, scope}, selection = {workspaceId, registeredClientId, fingerprint};
    const submit = readHeadlessPlanReviewAgentRequest({version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit",
      input: {...proposal, fingerprint}}, hostIncarnationId, capabilities); assert.ok(submit.ok);
    const status = readHeadlessPlanReviewAgentRequest({version: HEADLESS_CONTRACT_VERSION, operation: "plan.status",
      input: {hostIncarnationId, workspaceId, fingerprint}}, hostIncarnationId, capabilities); assert.ok(status.ok);
    return {family, proposal, parsed, fingerprint, target, selection, submit: submit.request, status: status.request};
  }
  type Plan = ReturnType<typeof build>;
  const execute = (plan: Plan, action: "submit" | "status" = "submit", selected: ReviewOwner = owner) => host === "Desktop"
    ? (selected as ReturnType<typeof composeDesktopHeadlessPlanReview>).execute(plan[action], grant, async () => grant)
    : (selected as ReturnType<typeof composeManagedHeadlessPlanReview>)(plan[action], registration, current);
  const runStep = (plan: Plan, approvalRevision: number) => {
    const request = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step" as const,
      input: {hostIncarnationId, workspaceId, fingerprint: plan.fingerprint, approvalRevision, step: 1}} as const;
    return host === "Desktop" ? (owner as ReturnType<typeof composeDesktopHeadlessPlanReview>).runStep!(request, grant, async () => grant)
      : (owner as ReturnType<typeof composeManagedHeadlessPlanReview>).runStep!(request, registration, current);
  };
  async function open(plan: Plan, channel: "app-popup" | "authenticated-chat", selected: ApprovalOwner = approval) {
    if (host === "Desktop") {
      const raw = await (selected as ReturnType<typeof composeDesktopHeadlessPlanApprovals>).open(plan.selection, {channel, isCurrent: current});
      return raw.ok && "snapshot" in raw ? {ok: true as const, raw, revision: raw.snapshot.state.revision, viewId: undefined} : {ok: false as const, raw};
    }
    const raw = await (selected as ReturnType<typeof composeManagedHeadlessPlanApprovals>)({operation: "open", document, selection: plan.selection}, identity, documentCurrent, current, channel);
    if (!raw.ok || !("value" in raw) || !raw.value || typeof raw.value !== "object" || !("viewId" in raw.value) ||
        typeof raw.value.viewId !== "string" || !("state" in raw.value) || !raw.value.state || typeof raw.value.state !== "object" || !("revision" in raw.value.state) || typeof raw.value.state.revision !== "number") return {ok: false as const, raw};
    return {ok: true as const, raw, revision: raw.value.state.revision, viewId: raw.value.viewId};
  }
  async function decide(plan: Plan, decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat",
    opened?: Awaited<ReturnType<typeof open>>, selected: ApprovalOwner = approval, expectedRevision?: number) {
    const view = opened ?? await open(plan, channel, selected); assert.ok(view.ok, JSON.stringify(view.raw));
    const revision = expectedRevision ?? view.revision;
    return host === "Desktop" ? (selected as ReturnType<typeof composeDesktopHeadlessPlanApprovals>).decide(plan.selection,
      {fingerprint: plan.fingerprint, expectedRevision: revision, decision}, {channel, isCurrent: current}) :
      (selected as ReturnType<typeof composeManagedHeadlessPlanApprovals>)({operation: "decide", document,
        decision: {selection: plan.selection, viewId: view.viewId!, expectedRevision: revision, decision}}, identity, documentCurrent, current, channel);
  }
  async function publish(raw: unknown) {
    const result = raw as {publishIfCurrent?: (send: () => boolean) => Promise<boolean>}; assert.equal(typeof result.publishIfCurrent, "function");
    let sends = 0; const accepted = await result.publishIfCurrent!(() => {sends++; return true;});
    return {accepted, sends};
  }
  return {host, storage, state, platform, documents, identity, scope, context, contexts, grant, registration, workspaces, rootDirectory,
    hostIncarnationId, registeredClientId, capabilities, generation, imports, owner, approval, policyCalls, build, compose, approvals, execute, runStep, open, decide, publish,
    async suspendMembership() {await createStructuredOrganizationRepositories(platform).memberships.saveMembership({organizationId: identity.organizationId,
      principalId: identity.principalId, role: "owner", status: "suspended", createdAt: at, updatedAt: at});},
    async archiveWorkspace() {await workspaces.saveWorkspace({...workspace, status: "archived"});},
    async seed(plan: Plan) {
      const args: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [platform, async (_owner, actual) => isDeepStrictEqual(actual.scope, scope)];
      // Declared controlled eligibility for the mixed Context permission test;
      // no real retrieval or embedding work is performed here.
      args[3] = async () => true; args[12] = true;
      args[26] = generation; args[27] = imports;
      const seeded = await createStructuredHeadlessPlanReviewRepository(...args).propose({target: plan.target, proposal: plan.proposal, isCurrent: current});
      assert.ok(seeded.ok, JSON.stringify(seeded));
    }};
}
