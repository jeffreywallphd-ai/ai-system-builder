import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredSystemBuilderRepository} from "../../../adapters/persistence/system-builder";
import {createStructuredSystemBuildRepository} from "../../../adapters/persistence/system-build";
import {createStructuredAssetImplementationRepository} from "../../../adapters/persistence/asset-implementation";
import {createStructuredAssetPackageRepository} from "../../../adapters/persistence/asset-package";
import {createLocalModelRegistryAdapter} from "../../../adapters/persistence/model";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import {ReadHeadlessSystemLifecycleInputsUseCase, type HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import {PrepareGuidedSystemBuildUseCase, type GuidedSystemBuildProfile} from "../../../application/use-cases/system-build";
import {captureHeadlessSystemBuildProfile} from "../../../application/use-cases/system-build/headless-build-profile";
import {ResolveAssetImplementationUseCase} from "../../../application/use-cases/asset-implementation";
import {SystemBuilderModelAuthorityService, ValidateSystemBuilderRevisionService} from "../../../application/services/system-builder";
import {copyHeadlessAssetPlanningData, freezeHeadlessAssetPlanningData, captureHeadlessAssetPlanningMethod} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {isOrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessSystemLifecycleInputsRequest, readHeadlessSystemLifecycleInputsReply,
  type HeadlessSystemLifecycleInputsRequest, type HeadlessHostIncarnationId, type HeadlessReadResult} from "../../../contracts/headless";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import {composeInternalAssetRegistry} from "./composeInternalAssetRegistry";

export type HeadlessSystemResourceAuthorizer = NonNullable<ConstructorParameters<typeof ReadHeadlessSystemLifecycleInputsUseCase>[0]["resourceAccess"]>["authorize"];
export type GetHeadlessSystemLifecycleInputs = (authorizeResource: HeadlessSystemResourceAuthorizer) => Promise<Pick<ReadHeadlessSystemLifecycleInputsUseCase, "execute">>;

/** The original metadata owners only. Never call a feature initializer,
 * ensureTrustedBuiltIns, provider, artifact store or model discovery. */
export function composeHeadlessSystemLifecycleInputs(options: {
  readonly documents: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly definitionDocuments?: StructuredDocumentStore;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly authorizeResource: HeadlessSystemResourceAuthorizer;
  readonly profile: GuidedSystemBuildProfile;
}) {
  const profile = captureHeadlessSystemBuildProfile(options);
  const organizationId = options.documents.organizationId;
  if (!isOrganizationId(organizationId)) throw new Error("System lifecycle inputs require an organization partition.");
  const documents = options.documents.forOrganization(organizationId);
  if (documents.organizationId !== organizationId) throw new Error("System lifecycle inputs organization is unavailable.");
  const systems = createStructuredSystemBuilderRepository(documents), builds = createStructuredSystemBuildRepository(documents);
  const registry = composeInternalAssetRegistry({documents, rootDirectory: options.rootDirectory, definitionDocuments: options.definitionDocuments});
  const models = createLocalModelRegistryAdapter({documents, rootDirectory: options.rootDirectory,
    filePath: `${options.rootDirectory}/model-registry/models.json`, discovery: {enabled: false}});
  const readRecordedModel = models.readRecordedModel?.bind(models);
  const modelAuthority = new SystemBuilderModelAuthorityService({
    async listModels() {throw new Error("System lifecycle inputs perform no model discovery.");},
    async getModelRecord(workspaceId, modelRecordId) {
      if (!readRecordedModel) throw new Error("Recorded Model metadata is unavailable.");
      return readRecordedModel(workspaceId, modelRecordId);
    },
  });
  const resolver = new ResolveAssetImplementationUseCase(createStructuredAssetImplementationRepository(documents), createStructuredAssetPackageRepository(documents));
  const prepare = {async execute(query: Parameters<PrepareGuidedSystemBuildUseCase["execute"]>[0]) {
    const validator = new ValidateSystemBuilderRevisionService({async readExactDefinition(reference) {
      const detail = await registry.workspaceReadFacade.readDefinitionDetail(reference, {
        workspaceId: query.workspaceId, includeConfigurationSchema: true, includePorts: true, includeRequirements: true, includeMetadata: true,
      });
      const definition = detail?.definition;
      return reference.kind === "asset-definition-version" && definition?.definitionId === reference.id && definition.version === reference.version ? definition : undefined;
    }}, undefined, modelAuthority);
    return new PrepareGuidedSystemBuildUseCase(systems, validator, profile, {resolve: request => resolver.execute(request)}).execute(query);
  }};
  return new ReadHeadlessSystemLifecycleInputsUseCase({organizationId, systems, builds, workspaceAccess: options.workspaceAccess,
    preparation: prepare, resourceAccess: {authorize: options.authorizeResource}});
}

export function captureHeadlessSystemLifecycleInputsRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const parsed = readHeadlessSystemLifecycleInputsRequest(copyHeadlessAssetPlanningData(raw), host);
    if (parsed.ok) freezeHeadlessAssetPlanningData(parsed.request);
    return parsed;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
/** Bridge the original private use-case result, never a wire-shaped substitute. */
export function captureHeadlessSystemLifecycleOwnerReply(raw: unknown, request: HeadlessSystemLifecycleInputsRequest) {
  try {
    const row = readStrictPassiveRecord(copyHeadlessAssetPlanningData(raw), ["ok", "code", "value"]);
    if (Object.keys(row).length !== 2) return {ok: false, code: "headless.unavailable"} as const;
    return readHeadlessSystemLifecycleInputsReply(row.ok === true ? {ok: true, operation: request.operation, value: row.value} : row, request);
  }
  catch {return {ok: false, code: "headless.unavailable"} as const;}
}

/** Host-owned policy/reader methods are captured at composition, before any
 * request permission await. Each request keeps a denial-only authority fence. */
export function composeHeadlessSystemLifecycleRead(dependencies: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly getInputs?: GetHeadlessSystemLifecycleInputs;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
}) {
  const host = dependencies.hostIncarnationId;
  const factory = captureHeadlessAssetPlanningMethod<GetHeadlessSystemLifecycleInputs>(dependencies, "getInputs");
  const readWorkspace = captureHeadlessAssetPlanningMethod<WorkspaceRepository["readWorkspace"]>(dependencies.workspaces, "readWorkspace");
  const authorize = captureHeadlessAssetPlanningMethod<WorkspaceOperationAuthorizationPort["authorizeWorkspaceOperation"]>(dependencies.authorization, "authorizeWorkspaceOperation");
  return async (request: HeadlessSystemLifecycleInputsRequest, authority: HeadlessSystemLifecycleAuthority): Promise<HeadlessReadResult> => {
    const denied = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;
    const captured = captureHeadlessSystemLifecycleInputsRequest(request, host);
    if (!captured.ok) return captured;
    if (!factory) return {ok: false, code: "headless.unsupported-operation"};
    if (!readWorkspace || !authorize) return unavailable;
    const target = captured.request.input.workspaceId, context = Object.freeze({...authority.context});
    const check = authority.isCurrent, registrationAllowed = authority.stillAllowed, clientId = authority.clientId;
    let live = true;
    const current = () => live = live && authority.hostIncarnationId === host && authority.clientId === clientId &&
      authority.context.organizationId === context.organizationId && authority.context.principalId === context.principalId &&
      authority.context.workspaceId === target && isHeadlessReadCurrent(check);
    const allowed = async (resource?: Parameters<HeadlessSystemResourceAuthorizer>[1]) => {
      try {
        if (!current() || await registrationAllowed() !== true || !current()) return live = false;
        const raw = await readWorkspace(target);
        if (!current() || !raw) return live = false;
        const workspace = copyHeadlessAssetPlanningData(raw) as typeof raw;
        if (workspace.workspaceId !== target || workspace.organizationId !== context.organizationId || workspace.status !== "active") return live = false;
        const requiredScopes = resource?.kind === "model-record" ? ["workspace:read", "asset:read", "model:read"] as const
          : resource?.kind === "asset-reference" && ["artifact", "resource", "external-repository-object", "resource-backed-asset", "asset-resource-backing"].includes(resource.reference.kind)
            ? ["workspace:read", "asset:read", "artifact:read"] as const : ["workspace:read", "asset:read"] as const;
        await authorize({workspace, operation: "headless.systems.lifecycle-inputs", requiredScopes});
        if (!current() || await registrationAllowed() !== true || !current()) return live = false;
        return true;
      } catch {return live = false;}
    };
    try {
      if (!await allowed()) return denied;
      const owner = await factory(async (workspaceId, resource) => {
        if (workspaceId !== target || !await allowed(resource)) throw new Error("System resource access is unavailable.");
      });
      const execute = captureHeadlessAssetPlanningMethod<ReadHeadlessSystemLifecycleInputsUseCase["execute"]>(owner, "execute");
      if (!await allowed()) return denied;
      if (!execute) return unavailable;
      const raw = await execute(captured.request, {hostIncarnationId: host, clientId, context, isCurrent: current, stillAllowed: allowed});
      if (!current()) return denied;
      const result = captureHeadlessSystemLifecycleOwnerReply(raw, captured.request);
      return await allowed() && current() ? result : denied;
    } catch {return current() ? unavailable : denied;}
  };
}
