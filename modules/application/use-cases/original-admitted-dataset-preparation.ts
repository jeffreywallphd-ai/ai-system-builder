/** Host-private provided-row invocation. No model, transport or new task authority. */
import {types} from "node:util";
import {isOrganizationId} from "../../contracts/organization";
import {isWorkspaceId} from "../../contracts/workspace";
import {readStrictPassiveRecord} from "../../contracts/shared";
import type {ApplicationRequestContext} from "../ports";
import type {HeadlessAutomationInvocation} from "../ports/headless-automation";
import type {LocalDatasetPreparationAdmission, RuntimeTaskRegistryPort} from "../ports/runtime";
import type {OriginalDatasetPreparationOptions, OriginalDatasetSettlementWitness} from "./original-dataset-preparation";
import {captureOriginalDatasetData} from "./original-dataset-data";
import {originalModelMethod, originalModelServiceMethod, observeOriginalModelPromise} from "./model/original-model-task-support";
import type {PrepareTrainingDatasetFromArtifactsUseCase, PrepareTrainingDatasetFromArtifactsCommand} from "./prepare-training-dataset-from-artifacts.use-case";

type Result = Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["startAdmittedLocalProvidedDataset"]>>;
export interface OriginalAdmittedDatasetExecution {
  readonly options: OriginalDatasetPreparationOptions;
  attach(witness: OriginalDatasetSettlementWitness): void;
}

export function prepareOriginalAdmittedDatasetInvocation(owner: object, rawCommand: PrepareTrainingDatasetFromArtifactsCommand,
  rawContext: ApplicationRequestContext, rawAdmission: LocalDatasetPreparationAdmission,
  validate: (command: PrepareTrainingDatasetFromArtifactsCommand, admission: LocalDatasetPreparationAdmission,
    sources: LocalDatasetPreparationAdmission["sources"]) => boolean): HeadlessAutomationInvocation<Result> | undefined {
  const unavailable = () => new Error("Original provided-row preparation is unavailable.");
  try {
    let command: PrepareTrainingDatasetFromArtifactsCommand | undefined = captureOriginalDatasetData(rawCommand);
    const context = captureOriginalDatasetData(rawContext);
    readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
    if (!isOrganizationId(context.organizationId) || !isWorkspaceId(context.workspaceId) ||
        typeof context.principalId !== "string" || !context.principalId.trim() || context.principalId.length > 160) return;
    if (types.isProxy(rawAdmission)) return;
    const fields = readStrictPassiveRecord(rawAdmission, ["taskId", "sources", "isCurrent", "stillAllowed", "issue"]);
    const metadata = captureOriginalDatasetData({taskId: fields.taskId, sources: fields.sources});
    const callbacks = ["isCurrent", "stillAllowed", "issue"].map(key => ({key,
      method: originalModelMethod(rawAdmission, key as keyof LocalDatasetPreparationAdmission, unavailable) as Function | undefined}));
    if (callbacks.some(value => !value.method)) return;
    const prototype = Object.getPrototypeOf(rawAdmission);
    const data = (receiver: object, key: string): unknown => {
      if (!receiver || types.isProxy(receiver)) throw unavailable();
      const field = Object.getOwnPropertyDescriptor(receiver, key);
      if (!field || !("value" in field)) throw unavailable();
      return field.value;
    };
    const bindings = ["runtimeTaskRegistry", "taskReconciler", "storageBindings", "storage", "artifactRepoStorage", "artifactCatalog",
      "taskPowerLifecycle", "runtimeCapabilityGuard", "datasetQualityPolicyProvider", "sourceIntegrityHasher", "datasetVersionFinalizer",
      "datasetVersionHasher", "readWorkerCapabilities", "now", "originalDatasetOwners", "localDatasetStarts", "localDatasetStartsByTask",
      "taskScopeByRequestId", "runtimeWorkingDirsByRequestId"].map(key => ({key, value: data(owner, key)}));
    const runtime = data(owner, "runtimeTaskRegistry") as RuntimeTaskRegistryPort;
    const prepare = originalModelMethod(runtime, "prepareDatasetTask", unavailable);
    if (!prepare || !data(owner, "taskReconciler") || !data(owner, "sourceIntegrityHasher")) return;
    const methods = ["startAdmittedLocalProvidedDatasetOwned", "startOriginalDataset", "startOwned", "stageRuntimeInputs",
      "cleanupRuntimeWorkingDir", "retainOriginalDatasetStart", "retainUnconfirmedLocalDatasetStart", "originalEffect", "originalBusiness"]
      .map(key => ({key, method: originalModelServiceMethod(owner, key, unavailable)}));
    const dependencyMethods = [
      {field: "storageBindings", key: "readArtifactStorageBindings"}, {field: "storage", key: "retrieveArtifact"},
      {field: "sourceIntegrityHasher", key: "digest"}, {field: "artifactCatalog", key: "readArtifactCatalogRecord"},
      {field: "runtimeCapabilityGuard", key: "requireCapabilityReady"},
      {field: "datasetQualityPolicyProvider", key: "resolveDatasetQualityPolicy"},
      {field: "taskPowerLifecycle", key: "startTask"}, {field: "taskPowerLifecycle", key: "completeTask"},
      {field: "taskReconciler", key: "reserve"}, {field: "taskReconciler", key: "assertAccepting"},
    ].map(value => ({...value, receiver: data(owner, value.field) as object | undefined}))
      .filter(value => value.receiver !== undefined).map(value => ({...value,
        method: originalModelServiceMethod(value.receiver!, value.key, unavailable)}));
    const current = () => bindings.every(value => data(owner, value.key) === value.value) &&
      methods.every(value => originalModelServiceMethod(owner, value.key, unavailable) === value.method) &&
      dependencyMethods.every(value => originalModelServiceMethod(value.receiver!, value.key, unavailable) === value.method) &&
      originalModelMethod(runtime, "prepareDatasetTask", unavailable) === prepare && Object.getPrototypeOf(rawAdmission) === prototype &&
      callbacks.every(value => originalModelMethod(rawAdmission, value.key as keyof LocalDatasetPreparationAdmission, unavailable) === value.method);
    if (!current()) return;
    let fault = false, used = false, closed = false, unused = false, confirmed = false;
    let source: {receiver: OriginalDatasetSettlementWitness; cache: Function} | undefined;
    const synchronous = () => {
      try {
        if (!current()) throw unavailable();
        const value: unknown = Reflect.apply(callbacks[0].method!, rawAdmission, []);
        if (typeof value === "boolean" && current()) return value;
        observeOriginalModelPromise(value, () => undefined, () => undefined); fault = true; return false;
      } catch {fault = true; return false;}
    };
    const native = async <T>(pending: unknown, valid: (value: unknown) => value is T): Promise<T> => {
      const observed = observeOriginalModelPromise(pending, value => {if (!valid(value)) throw unavailable(); return value;}, () => {throw unavailable();});
      if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
        if (observed) observeOriginalModelPromise(observed, () => undefined, () => undefined);
        throw unavailable();
      }
      return await observed as T;
    };
    const asynchronous = async <T>(index: number, valid: (value: unknown) => value is T): Promise<T> => {
      try {
        if (!current()) throw unavailable();
        const value = await native(Reflect.apply(callbacks[index].method!, rawAdmission, []), valid);
        if (!current()) throw unavailable();
        if (value === "unconfirmed") fault = true;
        return value;
      } catch {fault = true; throw unavailable();}
    };
    let admission: LocalDatasetPreparationAdmission | undefined = Object.freeze({...metadata,
      isCurrent: synchronous, stillAllowed: () => asynchronous(1, (value): value is boolean => typeof value === "boolean"),
      issue: () => asynchronous(2, (value): value is "issued" | "denied" | "unconfirmed" => value === "issued" || value === "denied" || value === "unconfirmed")}) as LocalDatasetPreparationAdmission;
    if (!validate(command, admission, admission.sources)) return;
    const selected = admission;
    const options: OriginalDatasetPreparationOptions = Object.freeze({createId: () => selected.taskId,
      async prepareAdmission() {return Object.freeze({assertCurrent() {if (!synchronous()) throw unavailable();},
        async assertAllowed() {if (!synchronous() || !await selected.stillAllowed() || !synchronous()) throw unavailable();}});}});
    const execution: OriginalAdmittedDatasetExecution = Object.freeze({options, attach(witness: OriginalDatasetSettlementWitness) {
      if (source || closed || !witness || types.isProxy(witness)) {fault = true; throw unavailable();}
      const fields = readStrictPassiveRecord(witness, ["isSettled"]), cache = originalModelMethod(witness, "isSettled", unavailable);
      if (Object.keys(fields).length !== 1 || !cache || types.isAsyncFunction(cache)) {fault = true; throw unavailable();}
      source = {receiver: witness, cache};
    }});
    return Object.freeze({async invoke() {
      if (used) throw unavailable(); used = true; let entered = false;
      try {
        if (!current()) throw unavailable(); entered = true;
        return await native<Result>(Reflect.apply(methods[0].method, owner, [command, context, admission, execution]),
          (value): value is Result => !!value && typeof value === "object" && !types.isProxy(value) && typeof Object.getOwnPropertyDescriptor(value, "ok")?.value === "boolean");
      } catch (error) {if (!entered) unused = true; else fault = true; throw error;}
      finally {command = undefined; admission = undefined; closed = true;}
    }, async isSettled() {
      if (confirmed) return true;
      if (!used || !closed || fault) return false;
      if (unused) {confirmed = true; return true;}
      if (!source) return false;
      try {
        const same = () => originalModelMethod(source!.receiver, "isSettled", unavailable) === source!.cache;
        if (!same()) throw unavailable();
        const value: unknown = Reflect.apply(source.cache, source.receiver, []);
        if (typeof value !== "boolean") {observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();}
        if (!same()) throw unavailable();
        if (value && !fault) confirmed = true;
        return confirmed;
      } catch {fault = true; return false;}
    }});
  } catch {return;}
}
