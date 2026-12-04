import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, type HeadlessReadResult,
  type HeadlessSystemOperationReadRequest} from "../../../../contracts/headless";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {composeHeadlessSystemOperationReadMetadata, type GetHeadlessSystemOperationReadMetadata} from "../headlessSystemOperationRead";
import {systemOperationExecutionFixture} from "./headless-system-operation-execution.fixture";

/** Actual original secured multi-component System, immutable release, policy and
 * Core/SQLite repositories. These are software tests, not installed-host or
 * PostgreSQL/native qualification. Setup is complete before readonly admission. */
export async function publicSystemOperationReadFixture(t: TestContext, storage: "Core" | "SQLite", kind: "Desktop" | "Managed" = "Desktop") {
  const f = await systemOperationExecutionFixture(t, storage, kind), {workspaceId} = f.scope;
  const state = {live: true, allowed: true, planning: true, writes: 0, factories: 0, scopes: [] as string[][],
    onFactory: undefined as (() => void | Promise<void>) | undefined,
    onAuthorize: undefined as ((scopes: readonly string[]) => void | Promise<void>) | undefined,
    onReply: undefined as ((reply: unknown) => unknown | Promise<unknown>) | undefined};
  const current = () => state.live && f.current();
  const noWrite = async (): Promise<never> => {state.writes++; throw Error("Read access cannot write.");};
  function readonly(store: StructuredDocumentStore): StructuredDocumentStore {
    return {organizationId: store.organizationId, forOrganization: id => readonly(store.forOrganization(id)),
      readDocument: store.readDocument.bind(store), listNamespaces: store.listNamespaces.bind(store), listDocuments: store.listDocuments.bind(store),
      writeDocument: noWrite, deleteDocument: noWrite, runInTransaction: callback => store.runInTransaction(owner => callback(readonly(owner)))};
  }
  const authorization = {async authorizeWorkspaceOperation(request: Parameters<typeof f.authorization.authorizeWorkspaceOperation>[0]) {
    state.scopes.push([...request.requiredScopes]); await state.onAuthorize?.(request.requiredScopes);
    if (!state.allowed) throw Error("Synthetic permission withdrawn.");
    await f.authorization.authorizeWorkspaceOperation(request);
  }}, workspaceAccess = new WorkspaceAssetAccessService({workspaceRepository: f.workspaces, workspaceAuthorization: authorization});
  const getMetadata: GetHeadlessSystemOperationReadMetadata = async (authorizeResource, authorize) => {
    state.factories++; await state.onFactory?.();
    const original = composeHeadlessSystemOperationReadMetadata({documents: readonly(f.documents),
      definitionDocuments: readonly(kind === "Managed" ? f.platform : f.documents), rootDirectory: f.base.rootDirectory,
      profile: f.profile, workspaceAccess, authorizeResource, authorize, getHostPolicy: () => f.operationHost});
    return {status: {async execute(...args) {const result = await original.status.execute(...args); return state.onReply ? await state.onReply(result) as typeof result : result;}},
      prepare: {async execute(...args) {const result = await original.prepare.execute(...args); return state.onReply ? await state.onReply(result) as typeof result : result;}}};
  };
  function readers(enabled = true, factory = getMetadata) {
    const optional = enabled ? {getSystemOperationMetadata: factory} : {};
    const desktopRead = composeDesktopHeadlessReads({hostIncarnationId: f.host, identity: f.identity, workspaceRepository: f.workspaces,
      authorization, isOpen: current, getUseCases: () => assert.fail("Lifecycle reads cannot initialize features."), ...optional});
    const managedRead = composeManagedAgentReads({...f.base, contexts: f.contexts, authorization,
      systems: f.build.systemBuilder.useCases, ...optional});
    return {desktopRead, managedRead};
  }
  const {desktopRead, managedRead} = readers(), grant = {...f.grant, operations: HEADLESS_READ_OPERATIONS, isCurrent: current},
    getGrant = async () => ({...grant, planReview: state.planning ? true as const : undefined}),
    registration = {...f.registration, ...f.identity, registeredClientId: f.registeredClientId,
      purpose: "plan-review" as const, isCurrent: current};
  const query: HeadlessSystemOperationReadRequest = {version, operation: "systems.read-lifecycle",
    input: {hostIncarnationId: f.host, workspaceId, releaseId: f.release.releaseId}};
  const prepare: HeadlessSystemOperationReadRequest = {version, operation: "systems.prepare-operation", input: {...query.input,
    action: "install", expectedRevision: "not-installed", idempotencyKey: randomUUID()}};
  const read = (request: HeadlessSystemOperationReadRequest): Promise<HeadlessReadResult> => kind === "Desktop"
    ? desktopRead(request, getGrant) : managedRead(request, {...registration, purpose: state.planning ? "plan-review" : "agent"}, current);
  return {...f, readState: state, readCurrent: current, getMetadata, readers, desktopRead, managedRead, getGrant, registration,
    statusQuery: query, prepareQuery: prepare, read};
}
