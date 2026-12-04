import {types} from "node:util";
import {isOrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES, HEADLESS_SYSTEM_OPERATION_SCOPES,
  isDesktopHeadlessClientId, readHeadlessSystemOperationReadRequest, readHeadlessSystemOperationReadReply,
  type HeadlessSystemOperationReadRequest, type HeadlessSystemOperationScope, type HeadlessSystemResourceReference,
  type HeadlessHostIncarnationId, type HeadlessReadResult} from "../../../contracts/headless";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import type {GuidedSystemBuildProfile} from "../../../application/use-cases/system-build";
import type {HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import {ReadSystemPublishedLifecycleUseCase, type SystemPublishedLifecycleHostPolicy} from "../../../application/use-cases/system-deployment/system-published-lifecycle.use-cases";
import {SystemDeploymentReleaseBindingService} from "../../../application/services/system-deployment";
import {SystemBuilderModelAuthorityService} from "../../../application/services/system-builder";
import {createStructuredSystemDeploymentRepository, createStructuredSystemRuntimeInstanceRepository} from "../../../adapters/persistence/system-deployment";
import {createStructuredSystemBuildRepository} from "../../../adapters/persistence/system-build";
import {createStructuredSystemBuilderRepository} from "../../../adapters/persistence/system-builder";
import {createLocalModelRegistryAdapter} from "../../../adapters/persistence/model";
import {createSha256SystemBuildHasher} from "../../../adapters/storage/system-build";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {composeHeadlessSystemLifecycleInputs} from "./headlessSystemLifecycleInputs";
import {composeHeadlessPublishedSystemLifecycleRead} from "./headlessPublishedSystemLifecycleRead";
import {composeHeadlessSystemOperationPreparation} from "./headlessSystemOperationPreparation";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

type Observer = (workspaceId: WorkspaceId, resource: HeadlessSystemResourceReference) => Promise<void>;
type Authorize = (workspaceId: WorkspaceId, scopes: readonly HeadlessSystemOperationScope[]) => Promise<boolean>;
type Metadata = {readonly status: Pick<ReturnType<typeof composeHeadlessPublishedSystemLifecycleRead>, "execute">;
  readonly prepare: Pick<ReturnType<typeof composeHeadlessSystemOperationPreparation>, "execute">};
export type GetHeadlessSystemOperationReadMetadata = (observe: Observer, authorize: Authorize) => Promise<Metadata>;

/** Original persisted metadata only. There is no command, runtime adapter,
 * worker, catalog installer or artifact-storage initializer in this factory. */
export function composeHeadlessSystemOperationReadMetadata(options: {
  readonly documents: StructuredDocumentStore; readonly definitionDocuments?: StructuredDocumentStore;
  readonly rootDirectory: string; readonly profile: GuidedSystemBuildProfile;
  readonly workspaceAccess: WorkspaceAssetAccessPort; readonly authorizeResource: Observer; readonly authorize: Authorize;
  readonly getHostPolicy: () => SystemPublishedLifecycleHostPolicy;
}): Metadata {
  const organizationId = options.documents.organizationId;
  if (!isOrganizationId(organizationId)) throw Error("Original lifecycle metadata requires its organization partition.");
  const documents = options.documents.forOrganization(organizationId), builds = createStructuredSystemBuildRepository(documents),
    systems = createStructuredSystemBuilderRepository(documents), deployments = createStructuredSystemDeploymentRepository(documents),
    instances = createStructuredSystemRuntimeInstanceRepository(documents),
    models = createLocalModelRegistryAdapter({documents, rootDirectory: options.rootDirectory,
      filePath: `${options.rootDirectory}/model-registry/models.json`, discovery: {enabled: false}}),
    readModel = capture<NonNullable<typeof models.readRecordedModel>>(models, "readRecordedModel");
  const modelAuthority = new SystemBuilderModelAuthorityService({async listModels() {throw Error("Lifecycle metadata performs no discovery.");},
    async getModelRecord(workspaceId, recordId) {if (!readModel) throw Error("Recorded Model metadata is unavailable."); return readModel(workspaceId, recordId);}}),
    bindings = new SystemDeploymentReleaseBindingService({builds, modelAuthority, hasher: createSha256SystemBuildHasher()}),
    getInputs = (authorizeResource: Observer) => composeHeadlessSystemLifecycleInputs({documents, definitionDocuments: options.definitionDocuments,
      rootDirectory: options.rootDirectory, profile: options.profile, workspaceAccess: options.workspaceAccess, authorizeResource}),
    lifecycle = new ReadSystemPublishedLifecycleUseCase({repository: deployments, runtimeInstances: instances, builds, systems,
      host: options.getHostPolicy(), resolveReleaseBindings: deployment => bindings.resolve(deployment)}),
    status = composeHeadlessPublishedSystemLifecycleRead({organizationId, systems, workspaceAccess: options.workspaceAccess,
      resourceAccess: {authorize: options.authorizeResource}, lifecycleAccess: {authorize: options.authorize}, getInputs, getLifecycle: () => lifecycle}),
    prepare = composeHeadlessSystemOperationPreparation({organizationId, status, getInputs, resourceAccess: {authorize: options.authorizeResource},
      deployments, authorize: options.authorize, getHostPolicy: options.getHostPolicy});
  return Object.freeze({status, prepare});
}

export function captureHeadlessSystemOperationReadRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {const parsed = readHeadlessSystemOperationReadRequest(copy(raw), host); if (parsed.ok) freeze(parsed.request); return parsed;}
  catch {return {ok: false, code: "headless.invalid-request"} as const;}
}

/** Current scoped planning access only. The original metadata owners perform
 * safe projections; returned data cannot grant approval or execute an action. */
export function composeHeadlessSystemOperationRead(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId; readonly getMetadata?: GetHeadlessSystemOperationReadMetadata;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">; readonly authorization: WorkspaceOperationAuthorizationPort;
}) {
  const host = options.hostIncarnationId, factory = capture<GetHeadlessSystemOperationReadMetadata>(options, "getMetadata"),
    readWorkspace = capture<WorkspaceRepository["readWorkspace"]>(options.workspaces, "readWorkspace"),
    authorize = capture<WorkspaceOperationAuthorizationPort["authorizeWorkspaceOperation"]>(options.authorization, "authorizeWorkspaceOperation");
  return async (raw: HeadlessSystemOperationReadRequest, authority: HeadlessSystemLifecycleAuthority): Promise<HeadlessReadResult> => {
    const forbidden = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const,
      parsed = captureHeadlessSystemOperationReadRequest(raw, host);
    if (!parsed.ok) return parsed;
    if (!factory) return {ok: false, code: "headless.unsupported-operation"};
    if (!readWorkspace || !authorize) return unavailable;
    let open = true, live = true;
    try {
      if (types.isProxy(authority)) return forbidden;
      const keys = ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"], caller = readStrictPassiveRecord(authority, keys),
        source = caller.context, context = readStrictPassiveRecord(copy(source), ["organizationId", "principalId", "workspaceId"]),
        fence = capture<() => boolean>(authority, "isCurrent"), registration = capture<() => Promise<boolean>>(authority, "stillAllowed"),
        request = parsed.request, workspaceId = request.input.workspaceId;
      if (caller.hostIncarnationId !== host || !isDesktopHeadlessClientId(caller.clientId) || !isOrganizationId(context.organizationId) ||
          context.workspaceId !== workspaceId || typeof context.principalId !== "string" || !context.principalId || !fence || !registration) return forbidden;
      const current = () => {try {
        const actual = readStrictPassiveRecord(authority, keys), who = readStrictPassiveRecord(actual.context, ["organizationId", "principalId", "workspaceId"]);
        return live = open && live && actual.hostIncarnationId === caller.hostIncarnationId && actual.clientId === caller.clientId && actual.context === source &&
          actual.isCurrent === caller.isCurrent && actual.stillAllowed === caller.stillAllowed && who.organizationId === context.organizationId &&
          who.principalId === context.principalId && who.workspaceId === workspaceId && isHeadlessReadCurrent(fence);
      } catch {return live = false;}};
      const permitted = request.operation === "systems.read-lifecycle" ? HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES : HEADLESS_SYSTEM_OPERATION_SCOPES,
        scopes = new Set<HeadlessSystemOperationScope>(permitted.filter(scope => scope !== "model:read"));
      const allowed = async (resource?: HeadlessSystemResourceReference) => {
        try {
          if (resource?.kind === "model-record") scopes.add("model:read");
          if (!current() || await registration() !== true || !current()) return live = false;
          const original = await readWorkspace(workspaceId); if (!original || !current()) return live = false;
          const workspace = copy(original) as typeof original;
          if (workspace.workspaceId !== workspaceId || workspace.organizationId !== context.organizationId || workspace.status !== "active") return live = false;
          const requiredScopes = permitted.filter(scope => scopes.has(scope)); freeze(requiredScopes);
          await authorize({workspace, operation: `headless.${request.operation}`, requiredScopes});
          return live = current() && await registration() === true && current();
        } catch {return live = false;}
      };
      if (!await allowed()) return forbidden;
      const metadata = await factory(async (workspace, resource) => {if (workspace !== workspaceId || !await allowed(resource)) throw Error("Lifecycle resource access ended.");},
        async (workspace, required) => {
          try {
            const values = copy(required);
            // Preparation invokes the original readonly status owner too. Its
            // exact read scope set is valid here; the outer allowed() still
            // requires every operational scope throughout the preparation.
            const owners = request.operation === "systems.read-lifecycle" ? [HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES]
              : [HEADLESS_SYSTEM_OPERATION_SCOPES, HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES];
            if (workspace !== workspaceId || !Array.isArray(values) || !owners.some(scopes => JSON.stringify(values) === JSON.stringify(
                scopes.filter(scope => scope !== "model:read" || values.includes(scope))))) return false;
            if (values.includes("model:read")) scopes.add("model:read"); return allowed();
          } catch {return false;}
        });
      if (!await allowed() || types.isProxy(metadata)) return forbidden;
      const owners = readStrictPassiveRecord(metadata, ["status", "prepare"]),
        execute = request.operation === "systems.read-lifecycle" ? capture<Metadata["status"]["execute"]>(owners.status, "execute") : capture<Metadata["prepare"]["execute"]>(owners.prepare, "execute");
      if (!execute) return unavailable;
      const child: HeadlessSystemLifecycleAuthority = {hostIncarnationId: host, clientId: caller.clientId,
        context: {organizationId: context.organizationId, workspaceId, principalId: context.principalId}, isCurrent: current, stillAllowed: allowed}; freeze(child);
      // Both original methods accept their own exact parsed request. Keep the
      // selected call separate rather than widening either owner contract.
      const original = request.operation === "systems.read-lifecycle"
        ? await (execute as Metadata["status"]["execute"])(request, child)
        : await (execute as Metadata["prepare"]["execute"])(request, child);
      if (!current()) return forbidden;
      const row = readStrictPassiveRecord(copy(original), ["ok", "operation", "value", "code"]);
      if (row.ok === true) {
        readStrictPassiveRecord(row, request.operation === "systems.read-lifecycle" ? ["ok", "operation", "value"] : ["ok", "value"]);
        if (request.operation === "systems.read-lifecycle" && row.operation !== request.operation) return unavailable;
      } else readStrictPassiveRecord(row, ["ok", "code"]);
      const result = readHeadlessSystemOperationReadReply(row.ok === true ? {ok: true, operation: request.operation, value: row.value} : row, request);
      if (result.ok && result.operation === "systems.prepare-operation" &&
          [...result.value.proposal.request.input.resources, ...(result.value.proposal.request.input.relatedRelease?.resources ?? [])].some(resource => resource.kind === "model-record")) scopes.add("model:read");
      if (!await allowed()) return forbidden; freeze(result); return result;
    } catch {return live ? unavailable : forbidden;} finally {open = false;}
  };
}
