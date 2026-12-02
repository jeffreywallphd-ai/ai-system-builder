import {createHash} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredSystemBuilderRepository} from "../../../adapters/persistence/system-builder";
import {createLocalModelRegistryAdapter} from "../../../adapters/persistence/model";
import type {SystemDesignChangeReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import type {OwnedSystemDesignChanges} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {HeadlessOperationScope, HeadlessOperationStorePort} from "../../../application/ports/system-builder";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import {SystemBuilderModelAuthorityService, ValidateSystemBuilderRevisionService} from "../../../application/services/system-builder";
import {HeadlessSystemAuthoringUseCase, PrepareHeadlessSystemDesignChangeUseCase} from "../../../application/use-cases/system-builder";
import type {HeadlessSystemDesignResourceObserver} from "../../../application/use-cases/system-builder/headless-system-design-preparation.use-case";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {headlessOriginalSystemDesignRequest, headlessSystemDesignResourceScope, readHeadlessSystemDesignPlanRequest,
  readHeadlessPreparedSystemDesignChange, readHeadlessSystemDesignPreparationRequest, readHeadlessSystemDesignPreparationReply, serializeHeadlessMutationInput,
  type HeadlessSystemDesignPlanRequest, type HeadlessSystemDesignPreparationRequest, type HeadlessSystemDesignResource,
  type HeadlessHostIncarnationId, type HeadlessReadResult} from "../../../contracts/headless";
import type {HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId} from "../../../contracts/organization";
import type {AssetReference} from "../../../contracts/asset";
import type {WorkspaceId} from "../../../contracts/workspace";
import {composeInternalAssetRegistry} from "./composeInternalAssetRegistry";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

type MetadataOptions = {
  readonly documents: StructuredDocumentStore;
  readonly definitionDocuments?: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly authorizeResource: HeadlessSystemDesignResourceObserver;
  readonly now?: () => string;
};
const noEffects: Pick<HeadlessOperationStorePort, "run"> = {async run() {throw new Error("System design preparation cannot write.");}};

/** Original semantic author/validator, backed only by existing metadata. No
 * installer, lazy feature, artifact bytes, model discovery or runtime owner. */
export function composeHeadlessSystemDesignAuthoring(options: MetadataOptions & {
  readonly operations: Pick<HeadlessOperationStorePort, "run">;
}): HeadlessSystemAuthoringUseCase {
  const {documents, definitionDocuments, rootDirectory, operations, now} = options;
  const organizationId = documents.organizationId;
  if (!isOrganizationId(organizationId)) throw new Error("System design requires an organization partition.");
  const partition = documents.forOrganization(organizationId);
  if (partition.organizationId !== organizationId) throw new Error("System design organization is unavailable.");
  const access = capture<WorkspaceAssetAccessPort["authorize"]>(options.workspaceAccess, "authorize"),
    observe = capture<HeadlessSystemDesignResourceObserver>(options, "authorizeResource");
  if (!access || !observe) throw new Error("System design authority is unavailable.");
  const registry = composeInternalAssetRegistry({documents: partition, definitionDocuments, rootDirectory, now});
  const models = createLocalModelRegistryAdapter({documents: partition, rootDirectory,
    filePath: `${rootDirectory}/model-registry/models.json`, discovery: {enabled: false}});
  const recorded = capture<NonNullable<typeof models.readRecordedModel>>(models, "readRecordedModel");
  const modelAuthority = new SystemBuilderModelAuthorityService({
    async listModels() {throw new Error("System design cannot discover models.");},
    async getModelRecord(workspaceId, modelRecordId) {
      await observe(workspaceId, {kind: "model-record", modelRecordId});
      if (!recorded) throw new Error("Recorded Model metadata is unavailable.");
      return recorded(workspaceId, modelRecordId);
    },
  });
  const exact = async (workspaceId: WorkspaceId, reference: AssetReference) => {
    if (reference.kind !== "asset-definition-version" || !reference.version) return undefined;
    await observe(workspaceId, {kind: "asset-reference", reference: {kind: reference.kind, id: reference.id, version: reference.version}});
    const detail = await registry.workspaceReadFacade.readDefinitionDetail(reference, {
      workspaceId, includeConfigurationSchema: true, includePorts: true, includeRequirements: true, includeMetadata: true,
    });
    const definition = detail?.definition;
    return definition?.definitionId === reference.id && definition.version === reference.version ? definition : undefined;
  };
  return new HeadlessSystemAuthoringUseCase({organizationId, allowConversationDesignChanges: true, allowFormDesignChanges: true,
    repository: createStructuredSystemBuilderRepository(partition), operations,
    access: {async authorize(...args) {
      if (documents.organizationId !== organizationId || partition.organizationId !== organizationId) throw new Error("System design organization changed.");
      await access(...args);
      if (documents.organizationId !== organizationId || partition.organizationId !== organizationId) throw new Error("System design organization changed.");
    }},
    templates: {materialize() {throw new Error("System design cannot materialize templates.");}},
    validator: workspaceId => new ValidateSystemBuilderRevisionService({readExactDefinition: reference => exact(workspaceId, reference)}, now, modelAuthority),
    resolveDefinition: exact, generateSystemId: () => {throw new Error("System design cannot create a System.");},
    digest: value => createHash("sha256").update(value, "utf8").digest("hex"), now,
  });
}

/** Preparation can construct only the original preview owner, with no mutation
 * port. The use case supplies its bounded per-resource observation fence. */
export function composeHeadlessSystemDesignPreparation(options: MetadataOptions) {
  const organizationId = options.documents.organizationId;
  if (!isOrganizationId(organizationId)) throw new Error("System design requires an organization partition.");
  const captured = {...options};
  const authorize = capture<HeadlessSystemDesignResourceObserver>(options, "authorizeResource"),
    access = capture<WorkspaceAssetAccessPort["authorize"]>(options.workspaceAccess, "authorize");
  if (!authorize || !access) throw new Error("System design authority is unavailable.");
  return new PrepareHeadlessSystemDesignChangeUseCase({organizationId, workspaceAccess: {authorize: access},
    resourceAccess: {authorize}, getPreview: observeResource => composeHeadlessSystemDesignAuthoring({...captured,
      workspaceAccess: {authorize: access}, authorizeResource: observeResource, operations: noEffects})});
}

export type HeadlessSystemDesignPolicy = (owner: StructuredDocumentStore, request: HeadlessSystemDesignPlanRequest,
  scope: HeadlessOperationScope, resource?: HeadlessSystemDesignResource) => Promise<boolean>;

/** A separate original System capability. Another Asset flag, an accessor or
 * an invalid definition placement cannot silently enable design mutations. */
export function captureHeadlessSystemDesignConfiguration(options: unknown) {
  if (!options || typeof options !== "object" || types.isProxy(options)) return;
  const enabled = Object.getOwnPropertyDescriptor(options, "allowSystemDesignChanges"),
    placement = Object.getOwnPropertyDescriptor(options, "systemDesignDefinitionScope");
  if (!enabled || !("value" in enabled) || enabled.value !== true || !placement || !("value" in placement) ||
      placement.value !== "organization" && placement.value !== "platform") return;
  return Object.freeze({definitionScope: placement.value as "organization" | "platform"});
}

/** Called by the existing plan engine with its actual root transaction owner.
 * Definition placement is trusted host configuration, never proposal data. */
export function composeOwnedHeadlessSystemDesignChanges(rootDirectory: string,
  definitionScope: "organization" | "platform", policy: HeadlessSystemDesignPolicy, now?: () => string): OwnedSystemDesignChanges {
  if (definitionScope !== "organization" && definitionScope !== "platform") throw new Error("System definition placement is unavailable.");
  const authorize = capture<HeadlessSystemDesignPolicy>({policy}, "policy");
  if (!authorize) throw new Error("System design policy is unavailable.");
  return Object.freeze<OwnedSystemDesignChanges>({async prepare(owner, incoming, incomingScope, isCurrent) {
    let live = true;
    const current = () => live = live && isHeadlessReadCurrent(isCurrent);
    try {
      const scope = copy(incomingScope) as HeadlessOperationScope; freeze(scope);
      const parsed = readHeadlessSystemDesignPlanRequest(copy(incoming), incoming.input.hostIncarnationId);
      if (!parsed.ok || owner.organizationId !== undefined || !isOrganizationId(scope.organizationId) ||
          scope.workspaceId !== parsed.request.input.workspaceId || !current()) return;
      const request = parsed.request; freeze(request);
      const allowed = async (resource?: HeadlessSystemDesignResource) => {
        if (!current() || resource && !request.input.requiredScopes.includes(headlessSystemDesignResourceScope(resource)) ||
            await authorize(owner, request, scope, resource) !== true || !current()) {live = false; return false;}
        return true;
      };
      if (!await allowed()) return;
      const partition = owner.forOrganization(scope.organizationId);
      if (partition.organizationId !== scope.organizationId) return;
      const workspaceAccess: WorkspaceAssetAccessPort = {async authorize(workspaceId) {
        if (workspaceId !== scope.workspaceId || !await allowed()) throw new Error("System design permission ended.");
      }};
      const service = composeHeadlessSystemDesignPreparation({documents: partition,
        definitionDocuments: definitionScope === "platform" ? owner : partition, rootDirectory, now, workspaceAccess,
        async authorizeResource(workspaceId, resource) {
          if (workspaceId !== scope.workspaceId || !await allowed(resource)) throw new Error("System resource permission ended.");
        }});
      const {previewDigest: _digest, ...input} = headlessOriginalSystemDesignRequest(request).input;
      const original = await service.execute({version: request.version, operation: "systems.prepare-design-change", input}, {
        hostIncarnationId: input.hostIncarnationId, clientId: scope.registeredClientId,
        context: {organizationId: scope.organizationId, principalId: scope.principalId, workspaceId: scope.workspaceId},
        isCurrent: current, stillAllowed: allowed,
      });
      // Own the passive result before any later authorization continuation.
      const value = original.ok ? readHeadlessPreparedSystemDesignChange(copy(original.value),
        {version: request.version, operation: "systems.prepare-design-change", input}) : undefined;
      if (!value || !await allowed()) return;
      freeze(value); return value;
    } catch {return undefined;}
  }});
}

/** Reuse the original proposal ledger. These checks grant no approval. */
export function createOwnedSystemDesignReviewValidation(changes: OwnedSystemDesignChanges,
  isCurrent: () => boolean): NonNullable<SystemDesignChangeReviewOptions["validate"]> {
  const prepare = capture<OwnedSystemDesignChanges["prepare"]>(changes, "prepare");
  return async (partition, incomingTarget, incomingRequests, owner) => {
    try {
      const target = copy(incomingTarget) as typeof incomingTarget, requests = copy(incomingRequests) as typeof incomingRequests;
      freeze(target); freeze(requests);
      if (!prepare || owner.organizationId !== undefined || partition.organizationId !== target.scope.organizationId || !isHeadlessReadCurrent(isCurrent)) return false;
      for (const request of requests) {
        if (request.operation !== "systems.apply-edits") continue;
        const {previewDigest: _digest, ...input} = headlessOriginalSystemDesignRequest(request).input;
        const expected: HeadlessSystemDesignPreparationRequest = {version: request.version, operation: "systems.prepare-design-change", input};
        const raw = await prepare(owner, request, target.scope, isCurrent);
        if (!isHeadlessReadCurrent(isCurrent)) return false;
        if (!raw) return "stale";
        const value = readHeadlessPreparedSystemDesignChange(copy(raw), expected);
        if (serializeHeadlessMutationInput(value.proposal.request) !== serializeHeadlessMutationInput(request) ||
            !isDeepStrictEqual(value.requiredScopes, request.input.requiredScopes) || !isDeepStrictEqual(value.summary, request.input.summary)) return "stale";
      }
      return isHeadlessReadCurrent(isCurrent);
    } catch {return false;}
  };
}

export type GetHeadlessSystemDesignPreparation = (authorizeResource: HeadlessSystemDesignResourceObserver) => Promise<Pick<PrepareHeadlessSystemDesignChangeUseCase, "execute">>;
export function captureHeadlessSystemDesignPreparationRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const parsed = readHeadlessSystemDesignPreparationRequest(copy(raw), host);
    if (parsed.ok) freeze(parsed.request);
    return parsed;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
function captureDesignOwnerReply(raw: unknown, request: HeadlessSystemDesignPreparationRequest) {
  try {
    const original = readStrictPassiveRecord(copy(raw), ["ok", "value", "code"]);
    if (Object.keys(original).length !== 2) return {ok: false, code: "headless.unavailable"} as const;
    const code = original.code === "headless.stale-revision" ? "headless.stale"
      : original.code === "headless.invalid-edit-batch" ? "headless.invalid-request" : original.code;
    return readHeadlessSystemDesignPreparationReply(original.ok === true ? {ok: true, operation: request.operation, value: original.value}
      : {ok: original.ok, code}, request);
  } catch {return {ok: false, code: "headless.unavailable"} as const;}
}

/** Read-only public bridge. Retain the original request/actor/methods, authorize
 * each resource before its original read, and own the reply before later waits. */
export function composeHeadlessSystemDesignRead(dependencies: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly getPreparation?: GetHeadlessSystemDesignPreparation;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
}) {
  const host = dependencies.hostIncarnationId;
  const factory = capture<GetHeadlessSystemDesignPreparation>(dependencies, "getPreparation"),
    readWorkspace = capture<WorkspaceRepository["readWorkspace"]>(dependencies.workspaces, "readWorkspace"),
    authorize = capture<WorkspaceOperationAuthorizationPort["authorizeWorkspaceOperation"]>(dependencies.authorization, "authorizeWorkspaceOperation");
  return async (raw: HeadlessSystemDesignPreparationRequest, authority: HeadlessSystemLifecycleAuthority): Promise<HeadlessReadResult> => {
    const forbidden = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;
    const parsed = captureHeadlessSystemDesignPreparationRequest(raw, host);
    if (!parsed.ok) return parsed;
    if (!factory) return {ok: false, code: "headless.unsupported-operation"};
    if (!readWorkspace || !authorize) return unavailable;
    const request = parsed.request, target = request.input.workspaceId, context = Object.freeze({...authority.context}), clientId = authority.clientId;
    const check = capture<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"),
      registrationAllowed = capture<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed");
    let live = true;
    const current = () => live = live && authority.hostIncarnationId === host && authority.clientId === clientId &&
      authority.context.organizationId === context.organizationId && authority.context.principalId === context.principalId &&
      authority.context.workspaceId === target && isHeadlessReadCurrent(check);
    const allowed = async (resource?: HeadlessSystemDesignResource) => {
      try {
        if (!current() || !registrationAllowed || await registrationAllowed() !== true || !current()) return live = false;
        const original = await readWorkspace(target);
        if (!current() || !original) return live = false;
        const workspace = copy(original) as typeof original;
        if (workspace.workspaceId !== target || workspace.organizationId !== context.organizationId || workspace.status !== "active") return live = false;
        const resourceScope = resource ? headlessSystemDesignResourceScope(resource) : undefined;
        const requiredScopes = ["workspace:read", "asset:read", "asset:write",
          ...(resourceScope && resourceScope !== "asset:read" ? [resourceScope] : [])] as const;
        await authorize({workspace, operation: "headless.systems.prepare-design-change", requiredScopes});
        return current() && await registrationAllowed() === true && current() || (live = false);
      } catch {return live = false;}
    };
    try {
      if (!await allowed()) return forbidden;
      const owner = await factory(async (workspaceId, resource) => {
        if (workspaceId !== target || !await allowed(resource)) throw new Error("System design resource is unavailable.");
      });
      const execute = capture<PrepareHeadlessSystemDesignChangeUseCase["execute"]>(owner, "execute");
      if (!await allowed()) return forbidden;
      if (!execute) return unavailable;
      const original = await execute(request, {hostIncarnationId: host, clientId, context, isCurrent: current, stillAllowed: allowed});
      if (!current()) return forbidden;
      const result = captureDesignOwnerReply(original, request);
      return await allowed() && current() ? result : forbidden;
    } catch {return current() ? unavailable : forbidden;}
  };
}
