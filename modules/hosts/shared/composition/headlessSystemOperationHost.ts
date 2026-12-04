import {types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {GuidedSystemBuildProfile} from "../../../application/use-cases/system-build";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture}
  from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_SYSTEM_OPERATION_SCOPES, type HeadlessSystemOperationDraft, type HeadlessSystemOperationScope,
  type HeadlessSystemResourceReference} from "../../../contracts/headless";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {HeadlessSystemOperationEffect} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemOperationAttemptStore";
import type {HeadlessSystemOperationExecutionOptions} from "./headlessSystemOperationExecution";
import type {HeadlessSystemOperationPlanPolicy, ResolveSystemOperationPreparation} from "./headlessSystemOperationPlans";
import {composeHeadlessSystemOperationReadMetadata} from "./headlessSystemOperationRead";
import {composeHeadlessSystemLifecycleInputs} from "./headlessSystemLifecycleInputs";
import {captureHeadlessSystemBuildConfiguration} from "./headlessSystemBuildPlans";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

type Execution = Omit<HeadlessSystemOperationExecutionOptions, "documents" | "authorize" | "prepare">;
/** Trusted original effect primitives only. The host supplies metadata and
 * current business authorization; a configuration cannot replace those. */
export type HeadlessSystemOperationNativePorts = Omit<Execution, "getInputs" | "resourceAccess">;
function fail(): never {throw Error("Original System lifecycle ports are unavailable.");}
function method<T extends (...args: any[]) => any>(owner: unknown, name: string): T {
  const value = capture<T>(owner, name); if (!value) fail(); return value;
}

/** Capturing configuration invokes no effect, source reader or host policy.
 * A missing, inherited, active, partial or malformed opt-in stays unavailable. */
export function captureHeadlessSystemOperationNativePorts(options: unknown): HeadlessSystemOperationNativePorts | undefined {
  try {
    if (!options || typeof options !== "object" || types.isProxy(options)) return;
    const flag = Object.getOwnPropertyDescriptor(options, "allowSystemOperations"),
      field = Object.getOwnPropertyDescriptor(options, "systemOperationNativePorts");
    if (!flag || !("value" in flag) || flag.value !== true || !field || !("value" in field) || types.isProxy(field.value)) return;
    const original = field.value, value = readStrictPassiveRecord(original,
      ["getHostPolicy", "artifacts", "runtime", "databases", "revocations", "resolveReleaseBindings"]);
    const runtime = Object.fromEntries(["inspect", "activate", "deactivate", "health", "start", "cancel", "supportsRuntimeProfile"]
      .map(name => [name, method(value.runtime, name)])) as unknown as Execution["runtime"];
    const databases = Object.fromEntries(["provision", "open", "migrate", "close", "retain"]
      .map(name => [name, method(value.databases, name)])) as unknown as Execution["databases"];
    const readPolicy = method<Execution["getHostPolicy"]>(original, "getHostPolicy");
    const getHostPolicy: Execution["getHostPolicy"] = () => {
      const value: unknown = readPolicy();
      if (types.isPromise(value)) {void Promise.prototype.then.call(value, undefined, () => {}); fail();}
      return value as ReturnType<Execution["getHostPolicy"]>;
    };
    return Object.freeze({getHostPolicy,
      artifacts: Object.freeze({readVerified: method<Execution["artifacts"]["readVerified"]>(value.artifacts, "readVerified")}),
      runtime: Object.freeze(runtime), databases: Object.freeze(databases),
      revocations: Object.freeze({listRevokedImplementationReleaseIds:
        method<Execution["revocations"]["listRevokedImplementationReleaseIds"]>(value.revocations, "listRevokedImplementationReleaseIds")}),
      ...(value.resolveReleaseBindings === undefined ? {} : {resolveReleaseBindings:
        method<NonNullable<Execution["resolveReleaseBindings"]>>(original, "resolveReleaseBindings")})});
  } catch {return undefined;}
}

/** Reuse the same trusted source profile/definition placement independently
 * of permission to request a new build. Operations consume existing releases. */
export function captureHeadlessSystemOperationHostConfiguration(options: unknown) {
  const native = captureHeadlessSystemOperationNativePorts(options);
  if (!native || !options || typeof options !== "object") return;
  const own = (name: string) => {const value = Object.getOwnPropertyDescriptor(options, name); return value && "value" in value ? value.value : undefined;};
  const source = captureHeadlessSystemBuildConfiguration({allowSystemBuilds: true,
    systemBuildProfile: own("systemBuildProfile"), systemBuildDefinitionScope: own("systemBuildDefinitionScope")});
  return source ? Object.freeze({...source, native}) : undefined;
}

function required(request: HeadlessSystemOperationDraft, observedModel: boolean): readonly HeadlessSystemOperationScope[] {
  const model = observedModel || [...request.input.resources, ...(request.input.relatedRelease?.resources ?? [])]
    .some(value => value.kind === "model-record");
  return HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read" || model);
}
type SourceOptions = {readonly rootDirectory: string; readonly profile: GuidedSystemBuildProfile;
  readonly definitionScope: "organization" | "platform"; readonly policy: HeadlessSystemOperationPlanPolicy;
  readonly native: HeadlessSystemOperationNativePorts};

function owned(options: SourceOptions, owner: StructuredDocumentStore, scope: HeadlessOperationScope,
  request: HeadlessSystemOperationDraft, check: () => boolean) {
  let live = true, observedModel = false;
  const current = () => live = live && isHeadlessReadCurrent(check);
  const allowed = async (resource?: HeadlessSystemResourceReference) => {
    if (resource?.kind === "model-record") observedModel = true;
    try {
      if (!current() || await options.policy(owner, request, scope, required(request, observedModel)) !== true || !current()) return live = false;
      return true;
    }
    catch {return live = false;}
  };
  const workspaceAccess = {async authorize(workspaceId: HeadlessOperationScope["workspaceId"]) {
    if (workspaceId !== scope.workspaceId || !await allowed()) fail();
  }};
  const authorizeResource = async (workspaceId: HeadlessOperationScope["workspaceId"], raw: HeadlessSystemResourceReference) => {
    const resource = copy(raw) as HeadlessSystemResourceReference;
    if (workspaceId !== scope.workspaceId || !await allowed(resource)) fail();
  };
  return {current, allowed, workspaceAccess, authorizeResource, documents: owner.forOrganization(scope.organizationId),
    definitionDocuments: options.definitionScope === "platform" ? owner : owner.forOrganization(scope.organizationId)};
}

/** Original no-effects preparation in the actual approval transaction owner.
 * Only the pure host-policy getter is read; no native effect method is called. */
export function composeOwnedHeadlessSystemOperationPreparation(options: SourceOptions): ResolveSystemOperationPreparation {
  return (owner, scope, request, current) => {
    const source = owned(options, owner, scope, request, current);
    return composeHeadlessSystemOperationReadMetadata({documents: source.documents, definitionDocuments: source.definitionDocuments,
      rootDirectory: options.rootDirectory, profile: options.profile, workspaceAccess: source.workspaceAccess,
      authorizeResource: source.authorizeResource,
      authorize: async workspaceId => workspaceId === scope.workspaceId && await source.allowed(),
      getHostPolicy: options.native.getHostPolicy}).prepare;
  };
}

/** Original runtime/database/artifact ports plus original owner-scoped source
 * and permission readers. No ambient store, feature initializer or window. */
export function composeOwnedHeadlessSystemOperationExecution(options: SourceOptions, current: () => boolean): Execution {
  return Object.freeze({...options.native,
    resourceAccess: {async authorize(owner: StructuredDocumentStore, effect: HeadlessSystemOperationEffect,
      workspaceId: HeadlessOperationScope["workspaceId"], resource: HeadlessSystemResourceReference) {
      const source = owned(options, owner, effect.target.scope, effect.request, current);
      await source.authorizeResource(workspaceId, resource);
    }},
    getInputs(owner: StructuredDocumentStore, effect: HeadlessSystemOperationEffect,
      observe: Parameters<Execution["getInputs"]>[2]) {
      const source = owned(options, owner, effect.target.scope, effect.request, current);
      return composeHeadlessSystemLifecycleInputs({documents: source.documents, definitionDocuments: source.definitionDocuments,
        rootDirectory: options.rootDirectory, profile: options.profile, workspaceAccess: source.workspaceAccess,
        async authorizeResource(workspaceId, resource) {await source.authorizeResource(workspaceId, resource); await observe(workspaceId, resource);},
      });
    },
  });
}
