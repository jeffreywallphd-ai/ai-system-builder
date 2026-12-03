import {createHash} from "node:crypto";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import {PrepareHeadlessSystemBuildUseCase, type HeadlessSystemBuildResourceObserver} from "../../../application/use-cases/system-build/headless-system-build-preparation.use-case";
import {captureHeadlessSystemBuildProfile} from "../../../application/use-cases/system-build/headless-build-profile";
import type {GuidedSystemBuildProfile} from "../../../application/use-cases/system-build";
import {HEADLESS_SYSTEM_BUILD_SCOPES, readHeadlessSystemBuildPreparationRequest, readHeadlessSystemBuildPreparationReply,
  type HeadlessSystemBuildPreparationRequest, type HeadlessReadResult, type HeadlessHostIncarnationId, type HeadlessSystemBuildScope} from "../../../contracts/headless";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import {composeHeadlessSystemLifecycleInputs} from "./headlessSystemLifecycleInputs";

/** Private no-effects preparation. Roots supply existing authorization; missing
 * configuration is not advertised as an executable build capability. */
export function composeHeadlessSystemBuildPreparation(options: {
  readonly documents: StructuredDocumentStore;
  readonly definitionDocuments?: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly profile: GuidedSystemBuildProfile;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly buildAccess: {authorize(workspaceId: Parameters<HeadlessSystemBuildResourceObserver>[0], scopes: readonly HeadlessSystemBuildScope[]): Promise<boolean>};
  readonly resourceAccess: {authorize: HeadlessSystemBuildResourceObserver};
}) {
  const profile = captureHeadlessSystemBuildProfile(options);
  const {documents, definitionDocuments, rootDirectory, workspaceAccess, buildAccess, resourceAccess} = options;
  const organizationId = documents.organizationId;
  if (!organizationId) throw new Error("System build preparation requires an organization partition.");
  return new PrepareHeadlessSystemBuildUseCase({organizationId, profile, workspaceAccess, buildAccess, resourceAccess,
    getInputs(capturedProfile, authorizeResource) {
      return composeHeadlessSystemLifecycleInputs({documents, definitionDocuments, rootDirectory, workspaceAccess, profile: capturedProfile, authorizeResource});
    }, digest(value) {return createHash("sha256").update(value).digest("hex");}});
}

export type GetHeadlessSystemBuildPreparation = (observe: HeadlessSystemBuildResourceObserver,
  authorizeBuild: (workspaceId: Parameters<HeadlessSystemBuildResourceObserver>[0], scopes: readonly HeadlessSystemBuildScope[]) => Promise<boolean>
) => Promise<Pick<PrepareHeadlessSystemBuildUseCase, "execute">>;
export function captureHeadlessSystemBuildPreparationRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const parsed = readHeadlessSystemBuildPreparationRequest(copy(raw), host);
    if (parsed.ok) freeze(parsed.request); return parsed;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
function captureBuildOwnerReply(raw: unknown, request: HeadlessSystemBuildPreparationRequest) {
  try {
    const original = readStrictPassiveRecord(copy(raw), ["ok", "value", "code"]);
    if (Object.keys(original).length !== 2) return {ok: false, code: "headless.unavailable"} as const;
    return readHeadlessSystemBuildPreparationReply(original.ok === true ? {ok: true, operation: request.operation, value: original.value} : original, request);
  } catch {return {ok: false, code: "headless.unavailable"} as const;}
}
/** Original read-only bridge; a draft is not user approval or a callable build. */
export function composeHeadlessSystemBuildRead(dependencies: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly getPreparation?: GetHeadlessSystemBuildPreparation;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
}) {
  const host = dependencies.hostIncarnationId, factory = capture<GetHeadlessSystemBuildPreparation>(dependencies, "getPreparation"),
    readWorkspace = capture<WorkspaceRepository["readWorkspace"]>(dependencies.workspaces, "readWorkspace"),
    authorize = capture<WorkspaceOperationAuthorizationPort["authorizeWorkspaceOperation"]>(dependencies.authorization, "authorizeWorkspaceOperation");
  return async (raw: HeadlessSystemBuildPreparationRequest, authority: HeadlessSystemLifecycleAuthority): Promise<HeadlessReadResult> => {
    const forbidden = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;
    const parsed = captureHeadlessSystemBuildPreparationRequest(raw, host); if (!parsed.ok) return parsed;
    if (!factory) return {ok: false, code: "headless.unsupported-operation"}; if (!readWorkspace || !authorize) return unavailable;
    const request = parsed.request, workspaceId = request.input.workspaceId, context = Object.freeze({...authority.context}), clientId = authority.clientId;
    const check = capture<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"),
      registrationAllowed = capture<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed");
    const scopes = new Set<HeadlessSystemBuildScope>(HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read"));
    let live = true;
    const current = () => live = live && authority.hostIncarnationId === host && authority.clientId === clientId &&
      authority.context.organizationId === context.organizationId && authority.context.principalId === context.principalId &&
      authority.context.workspaceId === workspaceId && isHeadlessReadCurrent(check);
    const allowed = async (resource?: Parameters<HeadlessSystemBuildResourceObserver>[1]) => {
      try {
        if (resource?.kind === "model-record") scopes.add("model:read");
        if (!current() || !registrationAllowed || await registrationAllowed() !== true || !current()) return live = false;
        const original = await readWorkspace(workspaceId); if (!current() || !original) return live = false;
        const workspace = copy(original) as typeof original;
        if (workspace.workspaceId !== workspaceId || workspace.organizationId !== context.organizationId || workspace.status !== "active") return live = false;
        const requiredScopes = HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scopes.has(scope)); freeze(requiredScopes);
        await authorize({workspace, operation: "headless.systems.prepare-build", requiredScopes});
        return current() && await registrationAllowed() === true && current() || (live = false);
      } catch {return live = false;}
    };
    try {
      if (!await allowed()) return forbidden;
      const owner = await factory(async (workspace, resource) => {
        if (workspace !== workspaceId || !await allowed(resource)) throw Error("System build resource is unavailable.");
      }, async (workspace, requested) => {
        try {
          const values = copy(requested);
          if (workspace !== workspaceId || !Array.isArray(values) || values.some(scope => !HEADLESS_SYSTEM_BUILD_SCOPES.includes(scope)) ||
              JSON.stringify(values) !== JSON.stringify(HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read" || values.includes(scope)))) return false;
          if (values.includes("model:read")) scopes.add("model:read");
          return allowed();
        } catch {return false;}
      });
      const execute = capture<PrepareHeadlessSystemBuildUseCase["execute"]>(owner, "execute");
      if (!await allowed()) return forbidden; if (!execute) return unavailable;
      const original = await execute(request, {hostIncarnationId: host, clientId, context, isCurrent: current, stillAllowed: allowed});
      if (!current()) return forbidden;
      const result = captureBuildOwnerReply(original, request);
      if (result.ok && result.value.proposal.request.input.resources.some(resource => resource.kind === "model-record")) scopes.add("model:read");
      return await allowed() && current() ? result : forbidden;
    } catch {return current() ? unavailable : forbidden;}
  };
}
