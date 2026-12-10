import {types} from "node:util";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {tenantPlacementAllowsOrganization, type TenantPlacementConfig} from "../../../contracts/config";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import type {OrganizationRequestContextProviderPort} from "../../../application/ports/organization";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import {originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {observeOriginalHeadlessPromise} from "../../shared/composition/originalHeadlessPromise";
import type {CapturedOriginalHeadlessHostAssembly} from "../../shared/composition/originalModelInvocationScope";

export interface ManagedModelAutomationAdmission {
  readonly admission: DurableAutomationAdmissionPort;
  readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"];
  readonly registeredClientId: string;
}
interface Options {
  ordinaryModelAutomationAdmission?: ManagedModelAutomationAdmission;
  persistence?: {documents: StructuredDocumentStore; organizationDocuments?: StructuredDocumentStore};
  organizationContextProvider?: OrganizationRequestContextProviderPort;
  organizationAuthorizer?: object;
  originalModelDownloads?: {readonly placement: TenantPlacementConfig};
  ordinaryImageGenerationAdmission?: unknown;
  ordinaryDatasetPreparationAdmission?: unknown;
}
const unavailable = () => new Error("Original server model admission is unavailable.");

/** Private Root selection. Actor capture happens inside the original request,
 * never at host construction or while observing physical retirement. */
export function composeManagedNormalModelAdmission(options: Options, isOpen: () => boolean, shared?: CapturedOriginalHeadlessHostAssembly) {
  if (types.isProxy(options)) throw unavailable();
  const property = shared ? {value: {admission: shared.admission, hostIncarnationId: shared.hostIncarnationId,
    registeredClientId: shared.registeredClientId}} : Object.getOwnPropertyDescriptor(options, "ordinaryModelAutomationAdmission");
  if (!property && "ordinaryModelAutomationAdmission" in options || property && !("value" in property)) throw unavailable();
  if (!property || property.value === undefined) return;
  if (!property.value || types.isProxy(property.value)) throw unavailable();
  const selection = readStrictPassiveRecord(property.value, ["admission", "hostIncarnationId", "registeredClientId"]);
  const platform = options.persistence?.documents, organizationDocuments = options.persistence?.organizationDocuments,
    contexts = options.organizationContextProvider, authorizer = options.organizationAuthorizer,
    downloads = options.originalModelDownloads, placement = downloads?.placement;
  if (Object.keys(selection).length !== 3 || !isHeadlessHostIncarnationId(selection.hostIncarnationId) ||
      typeof selection.registeredClientId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(selection.registeredClientId) ||
      !platform || platform.organizationId !== undefined || !platform.runInOwnedTransaction || !organizationDocuments ||
      !contexts || !authorizer || !downloads || !placement || options.ordinaryImageGenerationAdmission !== undefined ||
      options.ordinaryDatasetPreparationAdmission !== undefined) throw unavailable();
  if (types.isProxy(placement)) throw unavailable();
  const placementValue = readStrictPassiveRecord(placement, ["mode", "organizationId"]);
  if (!(placementValue.mode === "pooled" && Object.keys(placementValue).length === 1 ||
      placementValue.mode === "dedicated" && isOrganizationId(placementValue.organizationId) && Object.keys(placementValue).length === 2)) throw unavailable();
  const fixedPlacement = Object.freeze({...placementValue}) as TenantPlacementConfig;
  const contextMethod = originalModelServiceMethod(contexts, "getCurrentOrganizationContext", unavailable),
    authorize = originalModelServiceMethod(authorizer, "execute", unavailable),
    transaction = originalModelServiceMethod(platform, "runInOwnedTransaction", unavailable);
  const original = selection.admission as DurableAutomationAdmissionPort;
  const acquire = originalModelServiceMethod(original, "acquire", unavailable);
  const current = () => {try {return isOpen() && (!shared || shared.isCurrent()) && platform.organizationId === undefined && options.persistence?.documents === platform &&
    options.persistence?.organizationDocuments === organizationDocuments && options.organizationContextProvider === contexts &&
    options.organizationAuthorizer === authorizer && originalModelServiceMethod(authorizer, "execute", unavailable) === authorize &&
    options.originalModelDownloads === downloads && downloads.placement === placement &&
    placement.mode === fixedPlacement.mode && (placement.mode !== "dedicated" ||
      fixedPlacement.mode === "dedicated" && placement.organizationId === fixedPlacement.organizationId) &&
    originalModelServiceMethod(platform, "runInOwnedTransaction", unavailable) === transaction &&
    originalModelServiceMethod(contexts, "getCurrentOrganizationContext", unavailable) === contextMethod;
  } catch {return false;}};
  const getAuthoritativeContext = () => {
    if (!current()) return;
    const raw: unknown = Reflect.apply(contextMethod, contexts, []);
    if (raw && typeof raw === "object" && types.isProxy(raw)) throw unavailable();
    const actor = readStrictPassiveRecord(raw,
      ["organizationId", "principalId", "requestId", "correlationId"]);
    if (!isOrganizationId(actor.organizationId) || !tenantPlacementAllowsOrganization(fixedPlacement, actor.organizationId) ||
        typeof actor.principalId !== "string" || !actor.principalId.trim() || actor.principalId.length > 160 ||
        hasKnownPassiveCredential(actor.principalId) || [actor.requestId, actor.correlationId].some(value =>
          value !== undefined && (typeof value !== "string" || !value || value.length > 160))) throw unavailable();
    return Object.freeze(actor) as {organizationId: typeof actor.organizationId; principalId: string; requestId?: string; correlationId?: string};
  };
  const observers: {receiver: object; key: string; method: Function}[] = [];
  let generation = 0;
  const retain = (owner: object, keys: readonly string[]) => {
    if (observers.some(source => source.receiver === owner)) return;
    const sources = keys.map(key => ({receiver: owner, key, method: originalModelServiceMethod(owner, key, unavailable)}));
    if (sources.length === 0 || observers.length + sources.length > 256) throw unavailable();
    observers.push(...sources); generation++;
  };
  const observe = async () => {
    const started = generation, sources = [...observers];
    const stable = () => started === generation && sources.every(source =>
      originalModelServiceMethod(source.receiver, source.key, unavailable) === source.method);
    let complete = true;
    for (const source of sources) {
      if (!stable()) throw unavailable();
      const pending: unknown = Reflect.apply(source.method, source.receiver, []);
      let supported = false;
      const observed = observeOriginalHeadlessPromise(pending, value => {
        if (!supported || typeof value !== "boolean") throw unavailable(); return value;
      }, () => {throw unavailable();});
      supported = !!observed && !Object.getOwnPropertyDescriptor(pending, "then");
      if (!supported) {
        if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
        throw unavailable();
      }
      if (await observed !== true) complete = false;
      if (!stable()) throw unavailable();
    }
    if (!stable()) throw unavailable();
    return complete;
  };
  const profile = Object.freeze({hostIncarnationId: selection.hostIncarnationId, registeredClientId: selection.registeredClientId,
    getAuthoritativeContext, isHostCurrent: current,
    admission: Object.freeze({async acquire(owner: Parameters<DurableAutomationAdmissionPort["acquire"]>[0]) {
      if (!shared) await observe();
      if (!current()) return {kind: "unavailable" as const};
      return Reflect.apply(acquire, original, [owner]) as ReturnType<DurableAutomationAdmissionPort["acquire"]>;
    }})});
  return Object.freeze({profile, retain, observe});
}
