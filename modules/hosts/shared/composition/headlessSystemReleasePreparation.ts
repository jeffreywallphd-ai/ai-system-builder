import {createHash} from "node:crypto";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredSystemBuildRepository} from "../../../adapters/persistence/system-build";
import {createSha256SystemBuildHasher} from "../../../adapters/storage/system-build";
import {PrepareHeadlessSystemReleaseUseCase} from "../../../application/use-cases/system-build/headless-system-release-preparation.use-case";
import {PrepareSystemReleaseUseCase, CompareSystemReleasesUseCase} from "../../../application/use-cases/system-build/system-build-use-cases";
import {captureHeadlessSystemBuildProfile} from "../../../application/use-cases/system-build/headless-build-profile";
import type {GuidedSystemBuildProfile} from "../../../application/use-cases/system-build";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import {HEADLESS_SYSTEM_RELEASE_SCOPES, readHeadlessSystemReleaseReadRequest, readHeadlessSystemReleaseReadReply,
  type HeadlessSystemReleaseReadRequest, type HeadlessReadResult, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import {composeHeadlessSystemLifecycleInputs} from "./headlessSystemLifecycleInputs";
import type {ResolveSystemReleasePreparation, HeadlessSystemReleasePlanPolicy} from "./headlessSystemReleasePlans";
import type {composeHeadlessSystemTestSteps} from "./headlessSystemTestStep";

type Dependencies = ConstructorParameters<typeof PrepareHeadlessSystemReleaseUseCase>[0];
type Observer = Dependencies["resourceAccess"]["authorize"];
type ReleaseAuthorization = Dependencies["releaseAccess"]["authorize"];
type Preparation = Pick<PrepareHeadlessSystemReleaseUseCase, "execute" | "compare">;
export type OwnedSystemReleaseTestReader = ReturnType<typeof composeHeadlessSystemTestSteps>["readTaskOwned"];
export function composeHeadlessSystemReleaseTestRead(documents: StructuredDocumentStore,
  resolve: () => Promise<OwnedSystemReleaseTestReader | undefined>): NonNullable<Dependencies["getTestTask"]> {
  const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction");
  return () => ({async execute(request, authority) {
    const check = capture<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"), current = () => isHeadlessReadCurrent(check);
    if (!transaction || !current()) return {ok: false, code: "headless.forbidden"};
    const reader = await resolve(); if (!reader || !current()) return {ok: false, code: "headless.unavailable"};
    const scope = Object.freeze({...authority.context, registeredClientId: authority.clientId});
    const value = await transaction(owner => reader(owner, request, scope, current), () => {if (!current()) throw Error("System test read ended.");});
    return value && current() ? {ok: true, value} : {ok: false, code: "headless.unavailable"};
  }});
}
/** Original metadata owners only. This constructor never reads artifact bytes,
 * initializes a runtime, publishes a release or grants approval. */
export function composeHeadlessSystemReleasePreparation(options: {
  readonly documents: StructuredDocumentStore; readonly definitionDocuments?: StructuredDocumentStore;
  readonly rootDirectory: string; readonly profile: GuidedSystemBuildProfile;
  readonly workspaceAccess: Dependencies["workspaceAccess"]; readonly authorizeResource: Observer;
  readonly authorizeRelease: ReleaseAuthorization; readonly getTestTask?: Dependencies["getTestTask"];
}): Preparation {
  const profile = captureHeadlessSystemBuildProfile(options), {documents, definitionDocuments, rootDirectory, workspaceAccess} = options;
  const organizationId = documents.organizationId;
  if (!organizationId) throw Error("System release preparation requires an organization partition.");
  const repository = createStructuredSystemBuildRepository(documents);
  return new PrepareHeadlessSystemReleaseUseCase({organizationId, workspaceAccess,
    resourceAccess: {authorize: options.authorizeResource}, releaseAccess: {authorize: options.authorizeRelease},
    getInputs: authorizeResource => composeHeadlessSystemLifecycleInputs({documents, definitionDocuments, rootDirectory, workspaceAccess, profile, authorizeResource}),
    getPreparation: () => new PrepareSystemReleaseUseCase(repository, createSha256SystemBuildHasher()),
    getComparison: () => new CompareSystemReleasesUseCase(repository), ...(options.getTestTask ? {getTestTask: options.getTestTask} : {}),
    digest: value => createHash("sha256").update(value).digest("hex")});
}
export type GetHeadlessSystemReleasePreparation = (observe: Observer, authorize: ReleaseAuthorization) => Promise<Preparation>;
/** Reuse the original read owners inside the ledger's actual transaction.
 * Optional test metadata comes from that same view, never an ambient task read. */
export function composeOwnedHeadlessSystemReleasePreparation(rootDirectory: string, profile: GuidedSystemBuildProfile,
  definitionScope: "organization" | "platform", policy: HeadlessSystemReleasePlanPolicy,
  readTest?: ReturnType<typeof composeHeadlessSystemTestSteps>["readTaskOwned"]): ResolveSystemReleasePreparation {
  return (owner, scope, request, check) => {
    let live = true;
    const current = () => live = live && isHeadlessReadCurrent(check);
    const allowed = async (scopes: Parameters<ReleaseAuthorization>[1]) => current() &&
      await policy(owner, request, scope, scopes) === true && current();
    const workspaceAccess: Dependencies["workspaceAccess"] = {async authorize(workspaceId) {
      if (workspaceId !== scope.workspaceId || !await allowed(request.input.requiredScopes)) throw Error("System release workspace is unavailable.");
    }};
    return composeHeadlessSystemReleasePreparation({rootDirectory, profile, documents: owner.forOrganization(scope.organizationId),
      definitionDocuments: definitionScope === "platform" ? owner : owner.forOrganization(scope.organizationId), workspaceAccess,
      authorizeRelease: async (workspaceId, scopes) => workspaceId === scope.workspaceId && await allowed(scopes),
      async authorizeResource(workspaceId, resource) {
        if (workspaceId !== scope.workspaceId || !await allowed(HEADLESS_SYSTEM_RELEASE_SCOPES.filter(s => s !== "model:read" || resource.kind === "model-record" || request.input.requiredScopes.includes(s))))
          throw Error("System release resource is unavailable.");
      }, ...(readTest ? {getTestTask: () => ({async execute(query) {
        if (!await allowed(request.input.requiredScopes)) return {ok: false, code: "headless.forbidden"};
        const value = await readTest(owner, query, scope, current);
        return value && await allowed(request.input.requiredScopes) ? {ok: true, value} : {ok: false, code: "headless.unavailable"};
      }})} : {})});
  };
}
export function captureHeadlessSystemReleaseReadRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {const parsed = readHeadlessSystemReleaseReadRequest(copy(raw), host); if (parsed.ok) freeze(parsed.request); return parsed;}
  catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
export function composeHeadlessSystemReleaseRead(dependencies: {
  readonly hostIncarnationId: HeadlessHostIncarnationId; readonly getPreparation?: GetHeadlessSystemReleasePreparation;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">; readonly authorization: WorkspaceOperationAuthorizationPort;
}) {
  const host = dependencies.hostIncarnationId, factory = capture<GetHeadlessSystemReleasePreparation>(dependencies, "getPreparation"),
    readWorkspace = capture<WorkspaceRepository["readWorkspace"]>(dependencies.workspaces, "readWorkspace"),
    authorize = capture<WorkspaceOperationAuthorizationPort["authorizeWorkspaceOperation"]>(dependencies.authorization, "authorizeWorkspaceOperation");
  return async (raw: HeadlessSystemReleaseReadRequest, authority: HeadlessSystemLifecycleAuthority): Promise<HeadlessReadResult> => {
    const forbidden = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;
    const parsed = captureHeadlessSystemReleaseReadRequest(raw, host); if (!parsed.ok) return parsed;
    if (!factory) return {ok: false, code: "headless.unsupported-operation"}; if (!readWorkspace || !authorize) return unavailable;
    const request = parsed.request, workspaceId = request.input.workspaceId, context = Object.freeze({...authority.context}), clientId = authority.clientId;
    const fence = capture<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"),
      registration = capture<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed");
    const scopes = new Set(HEADLESS_SYSTEM_RELEASE_SCOPES.filter(scope => scope !== "model:read" &&
      (request.operation === "systems.prepare-release" || !scope.endsWith(":write"))));
    let live = true;
    const current = () => live = live && authority.hostIncarnationId === host && authority.clientId === clientId &&
      authority.context.organizationId === context.organizationId && authority.context.principalId === context.principalId &&
      authority.context.workspaceId === workspaceId && isHeadlessReadCurrent(fence);
    const allowed = async (resource?: Parameters<Observer>[1]) => {
      try {
        if (resource?.kind === "model-record") scopes.add("model:read");
        if (!current() || !registration || await registration() !== true || !current()) return live = false;
        const original = await readWorkspace(workspaceId); if (!current() || !original) return live = false;
        const workspace = copy(original) as typeof original;
        if (workspace.workspaceId !== workspaceId || workspace.organizationId !== context.organizationId || workspace.status !== "active") return live = false;
        const requiredScopes = HEADLESS_SYSTEM_RELEASE_SCOPES.filter(scope => scopes.has(scope)); freeze(requiredScopes);
        await authorize({workspace, operation: `headless.${request.operation}`, requiredScopes});
        return current() && await registration() === true && current() || (live = false);
      } catch {return live = false;}
    };
    try {
      if (!await allowed()) return forbidden;
      const owner = await factory(async (workspace, resource) => {if (workspace !== workspaceId || !await allowed(resource)) throw Error("System release resource is unavailable.");},
        async (workspace, requested) => {
          try {
            const values = copy(requested), base = HEADLESS_SYSTEM_RELEASE_SCOPES.filter(scope => scope !== "model:read" &&
              (request.operation === "systems.prepare-release" || !scope.endsWith(":write")));
            if (workspace !== workspaceId || !Array.isArray(values) || JSON.stringify(values) !== JSON.stringify(
              HEADLESS_SYSTEM_RELEASE_SCOPES.filter(scope => base.includes(scope) || scope === "model:read" && values.includes(scope)))) return false;
            if (values.includes("model:read")) scopes.add("model:read"); return allowed();
          } catch {return false;}
        });
      const execute = request.operation === "systems.prepare-release" ? capture<Preparation["execute"]>(owner, "execute") : capture<Preparation["compare"]>(owner, "compare");
      if (!await allowed()) return forbidden; if (!execute) return unavailable;
      const original = await execute(request, {hostIncarnationId: host, clientId, context, isCurrent: current, stillAllowed: allowed});
      if (!current()) return forbidden;
      const row = readStrictPassiveRecord(copy(original), ["ok", "value", "code"]);
      if (Object.keys(row).length !== 2) return unavailable;
      const result = readHeadlessSystemReleaseReadReply(row.ok === true ? {ok: true, operation: request.operation, value: row.value} : row, request);
      if (result.ok && result.operation === "systems.prepare-release" && result.value.proposal.request.input.resources.some(r => r.kind === "model-record")) scopes.add("model:read");
      return await allowed() && current() ? result : forbidden;
    } catch {return current() ? unavailable : forbidden;}
  };
}
