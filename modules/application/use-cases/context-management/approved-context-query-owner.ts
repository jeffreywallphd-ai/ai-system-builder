import {createHash} from "node:crypto";
import {isAbsolute} from "node:path";
import {types} from "node:util";
import type {ApplicationRequestContext} from "../../ports";
import {APPROVED_CONTEXT_MAX_PENDING, APPROVED_CONTEXT_MAX_TASK_HISTORY, APPROVED_CONTEXT_MAX_SOURCES,
  type ApprovedContextQueryCommand, type ApprovedContextQueryOwnerAdmission, type AdmittedContextQueryStart,
  type AdmittedContextQueryMatch, type AdmittedContextQuerySnapshot, type ApprovedContextQueryAdmission,
  type ContextArtifactRuntimePort, type OriginalContextArtifactInvocation, type AdmittedContextQueryResult} from "../../ports/context-management";
import type {HeadlessAutomationInvocation} from "../../ports/headless-automation";
import {captureOriginalModelData, originalModelMethod, originalModelServiceMethod, observeOriginalModelPromise}
  from "../model/original-model-task-support";
import type {ContextBrowserUseCasesDependencies} from "./context-browser.use-cases";
import {readApprovedContextEmbeddingModelWitness} from "./approved-context-embedding-model";
import {CONTEXT_GENERATION_LIMITS, CONTEXT_RAG_DATABASE_MEDIA_TYPE, validateContextChunkCitation} from "../../../contracts/context-management";
import {isHeadlessContextQuestion} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {createRetrieveArtifactRequest, normalizeStorageArtifactKey} from "../../../contracts/storage";
import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const digest = /^sha256:[a-f0-9]{64}$/;
const hash = (text: string | Uint8Array) => "sha256:" + createHash("sha256").update(text).digest("hex");
const emptyBytes = new Uint8Array(0);
const byteLength = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "byteLength")!.get!;
const setBytes = Uint8Array.prototype.set;

type Dependencies = Pick<ContextBrowserUseCasesDependencies, "catalog" | "storageBindings" | "storage" | "runtime" | "embeddingModels" | "isAcceptingQueries">;
interface OriginalQueryAttempt {
  readonly current: () => boolean;
  readonly runtime: ContextArtifactRuntimePort;
  readonly prepare: NonNullable<ContextArtifactRuntimePort["prepareOriginalAdmittedQuery"]>;
  foregroundClosed: boolean;
  backgroundClosed: boolean;
  preparationEntered: boolean;
  knownNonentry: boolean;
  fault: boolean;
  native?: {receiver: OriginalContextArtifactInvocation<AdmittedContextQueryResult>; invoke: Function; cache: Function};
}
type Entry = {
  readonly original?: OriginalQueryAttempt;
  readonly context: Readonly<ApplicationRequestContext>;
  readonly proof: ApprovedContextQueryOwnerAdmission;
  state: AdmittedContextQuerySnapshot["state"];
  matches: readonly AdmittedContextQueryMatch[];
  accepted: boolean;
  acceptAttempted: boolean;
  issueOutcome?: "issued" | "denied" | "unconfirmed";
  portInvoked: boolean;
  cleanupRetired: boolean;
  settled: boolean;
  resolveStart?: (value: AdmittedContextQueryStart) => void;
};

function record(value: unknown, keys: readonly string[]) {
  if (types.isProxy(value)) throw new Error();
  return readStrictPassiveRecord(value, keys);
}
function actor(raw: ApplicationRequestContext): Readonly<ApplicationRequestContext> | undefined {
  try {
    const data = record(raw, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
    if (!isOrganizationId(data.organizationId) || !isWorkspaceId(data.workspaceId) || typeof data.principalId !== "string" ||
        !data.principalId || data.principalId.length > 160 || hasKnownPassiveCredential(data.principalId) ||
        data.principalId !== data.principalId.trim() || /[\u0000-\u001f\u007f]/u.test(data.principalId)) return;
    // Request/correlation metadata is neither authority nor needed by this private owner.
    return Object.freeze({organizationId: data.organizationId, principalId: data.principalId, workspaceId: data.workspaceId});
  } catch {return;}
}
function artifactKey(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512 && normalizeStorageArtifactKey(value) === value;
}
function parse(command: ApprovedContextQueryCommand, rawContext: ApplicationRequestContext, admission: ApprovedContextQueryOwnerAdmission) {
  try {
    const context = actor(rawContext);
    const input = record(command, ["artifactId", "query", "maximumResults", "embeddingDevice"]);
    const proof = record(admission, ["taskId", "organizationId", "principalId", "workspaceId", "artifactId", "artifactDigest", "artifactSizeBytes",
      "queryDigest", "maximumResults", "embeddingDevice", "embeddingModel", "sources", "isCurrent", "stillAllowed", "issue", "accept"]);
    if (!context || typeof proof.taskId !== "string" || !uuid.test(proof.taskId) || proof.organizationId !== context.organizationId ||
        proof.principalId !== context.principalId || proof.workspaceId !== context.workspaceId || !artifactKey(input.artifactId) ||
        !isHeadlessContextQuestion(input.query) || typeof input.maximumResults !== "number" || !Number.isSafeInteger(input.maximumResults) ||
        input.maximumResults < 1 || input.maximumResults > CONTEXT_GENERATION_LIMITS.maximumQueryResults ||
        (input.embeddingDevice !== "cpu" && input.embeddingDevice !== "cuda") || proof.artifactId !== input.artifactId ||
        typeof proof.artifactDigest !== "string" || !digest.test(proof.artifactDigest) || proof.queryDigest !== hash(input.query) ||
        proof.maximumResults !== input.maximumResults || proof.embeddingDevice !== input.embeddingDevice ||
        typeof proof.artifactSizeBytes !== "number" || !Number.isSafeInteger(proof.artifactSizeBytes) || proof.artifactSizeBytes < 1 ||
        proof.artifactSizeBytes > CONTEXT_GENERATION_LIMITS.maximumArtifactBytes ||
        ![proof.isCurrent, proof.stillAllowed, proof.issue, proof.accept].every(value => typeof value === "function")) return;
    if (types.isProxy(proof.embeddingModel)) return;
    const model = readApprovedContextEmbeddingModelWitness(proof.embeddingModel);
    if (!model || types.isProxy(proof.sources) || !Array.isArray(proof.sources) || proof.sources.length < 1 || proof.sources.length > APPROVED_CONTEXT_MAX_SOURCES) return;
    for (let i = 0; i < proof.sources.length; i++) {
      const descriptor = Object.getOwnPropertyDescriptor(proof.sources, String(i));
      if (!descriptor || !("value" in descriptor) || types.isProxy(descriptor.value)) return;
    }
    const copied = copyBoundedPassiveData(proof.sources);
    if (!Array.isArray(copied)) return;
    const sources = copied.map(value => {
      const source = record(value, ["artifactId", "digest"]);
      if (!artifactKey(source.artifactId) || typeof source.digest !== "string" || !digest.test(source.digest)) throw new Error();
      return Object.freeze({artifactId: source.artifactId, digest: source.digest});
    });
    if (new Set(sources.map(source => source.artifactId)).size !== sources.length) return;
    return {context, query: input.query, proof: Object.freeze({...proof, embeddingModel: model, sources: Object.freeze(sources)}) as unknown as ApprovedContextQueryOwnerAdmission};
  } catch {return;}
}

/** State belongs to the existing retained Browser. The runtime's existing lease
 * owns execution/custody; this class neither polls nor discovers runtime tasks. */
export class ApprovedContextQueryOwner {
  private readonly entries = new Map<string, Entry>();
  constructor(private readonly dependencies: Dependencies) {}

  /** Private original invocation; this factory starts no lookup, byte IO or runtime. */
  prepareOriginalInvocation(rawCommand: ApprovedContextQueryCommand, rawContext: ApplicationRequestContext,
    rawAdmission: ApprovedContextQueryOwnerAdmission): HeadlessAutomationInvocation<AdmittedContextQueryStart> | undefined {
    const unavailable = () => new Error("Original approved Context query is unavailable.");
    try {
      let parsed = parse(rawCommand, rawContext, rawAdmission); if (!parsed) return;
      const context = parsed.context;
      const data = (owner: object, key: string): unknown => {
        if (!owner || types.isProxy(owner)) throw unavailable();
        const field = Object.getOwnPropertyDescriptor(owner, key);
        if (field && !("value" in field) || !field && key in owner) throw unavailable();
        return field?.value;
      };
      const dependencies = data(this, "dependencies") as Dependencies, entries = data(this, "entries");
      const bindings = ["runtime", "catalog", "storageBindings", "storage", "embeddingModels", "isAcceptingQueries"]
        .map(key => ({key, value: data(dependencies, key)}));
      const runtime = data(dependencies, "runtime") as ContextArtifactRuntimePort;
      const prepare = originalModelMethod(runtime, "prepareOriginalAdmittedQuery", unavailable), rawStart = originalModelMethod(runtime, "queryAdmitted", unavailable);
      if (!prepare || types.isAsyncFunction(prepare)) return;
      const methods = ["startOwned", "run", "invoke", "readBytes", "current", "live", "accepting", "disclose", "awaitOriginal"]
        .map(key => ({key, value: originalModelServiceMethod(this, key, unavailable)}));
      const dependencyMethods = [
        {owner: dependencies.embeddingModels, key: "resolveExistingModel"}, {owner: dependencies.catalog, key: "readArtifactCatalogRecord"},
        {owner: dependencies.storageBindings, key: "readArtifactStorageBindings"}, {owner: dependencies.storage, key: "retrieveArtifact"},
      ].filter(value => value.owner !== undefined).map(value => ({...value,
        method: originalModelServiceMethod(value.owner!, value.key, unavailable)}));
      const prototype = Object.getPrototypeOf(rawAdmission);
      const callbacks = ["isCurrent", "stillAllowed", "issue", "accept"].map(key => ({key,
        method: originalModelMethod(rawAdmission, key as keyof ApprovedContextQueryOwnerAdmission, unavailable) as Function | undefined}));
      if (callbacks.some(value => !value.method)) return;
      const current = () => data(this, "dependencies") === dependencies && data(this, "entries") === entries &&
        bindings.every(value => data(dependencies, value.key) === value.value) &&
        methods.every(value => originalModelServiceMethod(this, value.key, unavailable) === value.value) &&
        dependencyMethods.every(value => originalModelServiceMethod(value.owner!, value.key, unavailable) === value.method) &&
        originalModelMethod(runtime, "prepareOriginalAdmittedQuery", unavailable) === prepare &&
        originalModelMethod(runtime, "queryAdmitted", unavailable) === rawStart && Object.getPrototypeOf(rawAdmission) === prototype &&
        callbacks.every(value => originalModelMethod(rawAdmission, value.key as keyof ApprovedContextQueryOwnerAdmission, unavailable) === value.method);
      if (!current()) return;
      const original: OriginalQueryAttempt = {current, runtime, prepare, foregroundClosed: false, backgroundClosed: false,
        preparationEntered: false, knownNonentry: false, fault: false};
      const synchronous = () => {
        try {
          if (!current()) throw unavailable();
          const value: unknown = Reflect.apply(callbacks[0].method!, rawAdmission, []);
          if (typeof value === "boolean" && current()) return value;
          observeOriginalModelPromise(value, () => undefined, () => undefined); original.fault = true; return false;
        } catch {original.fault = true; return false;}
      };
      const asynchronous = async <T>(index: number, args: readonly unknown[], valid: (value: unknown) => value is T): Promise<T> => {
        try {
          if (!current()) throw unavailable();
          const pending: unknown = Reflect.apply(callbacks[index].method!, rawAdmission, args);
          const observed = observeOriginalModelPromise(pending, value => {
            if (!valid(value)) throw unavailable();
            if (value === "unconfirmed") original.fault = true;
            return value;
          }, () => {throw unavailable();});
          if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
            if (observed) observeOriginalModelPromise(observed, () => undefined, () => undefined);
            throw unavailable();
          }
          const value = await observed; if (!current()) throw unavailable(); return value as T;
        } catch {original.fault = true; throw unavailable();}
      };
      const {isCurrent: _current, stillAllowed: _allowed, issue: _issue, accept: _accept, ...metadata} = parsed.proof;
      let command: ApprovedContextQueryCommand | undefined = Object.freeze({artifactId: parsed.proof.artifactId, query: parsed.query,
        maximumResults: parsed.proof.maximumResults, embeddingDevice: parsed.proof.embeddingDevice});
      let admission: ApprovedContextQueryOwnerAdmission | undefined = Object.freeze({...captureOriginalModelData(metadata),
        isCurrent: synchronous, stillAllowed: () => asynchronous(1, [], (value): value is boolean => typeof value === "boolean"),
        issue: () => asynchronous(2, [], (value): value is "issued" | "denied" | "unconfirmed" => value === "issued" || value === "denied" || value === "unconfirmed"),
        accept: (taskId: string) => asynchronous(3, [taskId], (value): value is boolean => typeof value === "boolean")});
      parsed = undefined;
      let used = false, confirmed = false;
      return Object.freeze({invoke: async () => {
        if (used) throw unavailable(); used = true; let entered = false;
        try {
          if (!current()) throw unavailable(); entered = true;
          return await this.awaitOriginal<AdmittedContextQueryStart>(Reflect.apply(methods[0].value, this,
            [command, context, admission, original]), original);
        } catch (error) {if (!entered) original.knownNonentry = true; throw error;}
        finally {command = undefined; admission = undefined; original.foregroundClosed = true;}
      }, isSettled: async () => {
        if (confirmed) return true;
        if (!used || !original.foregroundClosed || original.fault) return false;
        if (original.knownNonentry) {confirmed = true; return true;}
        if (!original.backgroundClosed) return false;
        if (!original.preparationEntered) {confirmed = true; return true;}
        const native = original.native; if (!native) return false;
        try {
          const same = () => originalModelMethod(native.receiver, "invoke", unavailable) === native.invoke &&
            originalModelMethod(native.receiver, "isSettled", unavailable) === native.cache;
          if (!same()) throw unavailable();
          const value: unknown = Reflect.apply(native.cache, native.receiver, []);
          if (typeof value !== "boolean") {observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();}
          if (!same()) throw unavailable();
          if (value && !original.fault) confirmed = true;
          return confirmed;
        } catch {original.fault = true; return false;}
      }});
    } catch {return;}
  }

  private async awaitOriginal<T>(pending: Promise<T>, original?: OriginalQueryAttempt): Promise<T> {
    if (!original) return await pending;
    const unavailable = () => new Error("Original Context query return is unconfirmed.");
    const observed = observeOriginalModelPromise(pending, value => value, error => {throw error;});
    if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
      original.fault = true; if (observed) observeOriginalModelPromise(observed, () => undefined, () => undefined);
      throw unavailable();
    }
    return await observed as T;
  }

  start(command: ApprovedContextQueryCommand, context: ApplicationRequestContext, admission: ApprovedContextQueryOwnerAdmission): Promise<AdmittedContextQueryStart> {
    return this.startOwned(command, context, admission);
  }

  private startOwned(command: ApprovedContextQueryCommand, context: ApplicationRequestContext, admission: ApprovedContextQueryOwnerAdmission,
    original?: OriginalQueryAttempt): Promise<AdmittedContextQueryStart> {
    const parsed = parse(command, context, admission);
    if (!parsed || this.entries.has(parsed.proof.taskId)) return Promise.resolve({kind: "unavailable"});
    if (!this.dependencies.runtime.queryAdmitted || !this.dependencies.embeddingModels || !this.accepting(original) ||
        this.entries.size >= APPROVED_CONTEXT_MAX_TASK_HISTORY ||
        [...this.entries.values()].filter(entry => !entry.settled || !entry.cleanupRetired).length >= APPROVED_CONTEXT_MAX_PENDING)
      {
        if (original && !original.fault) original.knownNonentry = true;
        return Promise.resolve({kind: "not-started"});
      }
    const entry: Entry = {context: parsed.context, proof: parsed.proof, state: "running", matches: [], accepted: false,
      acceptAttempted: false, portInvoked: false, cleanupRetired: false, settled: false, ...(original ? {original} : {})};
    const started = new Promise<AdmittedContextQueryStart>(resolve => {entry.resolveStart = resolve;});
    this.entries.set(parsed.proof.taskId, entry); // Reserve synchronously, before the first policy/model/byte await.
    const running = this.run(entry, parsed.query);
    if (original) {
      const observed = observeOriginalModelPromise(running, () => {original.backgroundClosed = true;}, () => {original.fault = true; original.backgroundClosed = true;});
      if (!observed || Object.getOwnPropertyDescriptor(running, "then")) original.fault = true;
      if (observed) observeOriginalModelPromise(observed, () => undefined, () => undefined);
    } else void running;
    return started;
  }

  async read(taskId: string, rawContext: ApplicationRequestContext): Promise<AdmittedContextQuerySnapshot | undefined> {
    const context = actor(rawContext), entry = typeof taskId === "string" && uuid.test(taskId) ? this.entries.get(taskId) : undefined;
    if (!context || !entry?.accepted || context.organizationId !== entry.context.organizationId || context.principalId !== entry.context.principalId ||
        context.workspaceId !== entry.context.workspaceId || !await this.current(entry)) return;
    const snapshot = Object.freeze({taskId, state: entry.state, matches: Object.freeze(entry.matches.map(match => Object.freeze({...match}))),
      cleanupPending: !entry.cleanupRetired});
    return this.live(entry) ? snapshot : undefined;
  }

  private accepting(original?: OriginalQueryAttempt): boolean {
    try {
      if (original && !original.current()) {original.fault = true; return false;}
      if (!this.dependencies.isAcceptingQueries) return false;
      const value: unknown = this.dependencies.isAcceptingQueries();
      if (original && !original.current()) {original.fault = true; return false;}
      if (original && typeof value !== "boolean") {original.fault = true; observeOriginalModelPromise(value, () => undefined, () => undefined);}
      return value === true;
    } catch {if (original) original.fault = true; return false;}
  }
  private live(entry: Entry): boolean {
    try {
      if (entry.original && !entry.original.current()) {entry.original.fault = true; return false;}
      return this.accepting(entry.original) && entry.proof.isCurrent() === true;
    } catch {if (entry.original) entry.original.fault = true; return false;}
  }
  private async current(entry: Entry): Promise<boolean> {
    try {return this.live(entry) && await entry.proof.stillAllowed() === true && this.live(entry);} catch {return false;}
  }
  private disclose(entry: Entry, value: AdmittedContextQueryStart) {
    const resolve = entry.resolveStart;
    entry.resolveStart = undefined;
    resolve?.(value);
  }

  private async run(entry: Entry, query: string) {
    let bytes: Uint8Array | undefined;
    let terminalResult = false;
    try {
      if (!await this.current(entry) || !this.live(entry)) return;
      const model = await this.awaitOriginal(this.dependencies.embeddingModels!.resolveExistingModel(entry.proof.embeddingModel,
        {...entry.context}, () => this.current(entry)), entry.original);
      if (!await this.current(entry) || !this.live(entry) || !model) return;
      const resolved = record(model, ["localModelReference"]);
      if (typeof resolved.localModelReference !== "string" || !isAbsolute(resolved.localModelReference) ||
          resolved.localModelReference.length > 4096 || /^[\\/]{2}/u.test(resolved.localModelReference) ||
          /[\u0000-\u001f\u007f]/u.test(resolved.localModelReference)) return;
      bytes = await this.readBytes(entry);
      if (!bytes || !await this.current(entry) || !this.live(entry)) return;
      const running = this.invoke(entry, query, bytes, resolved.localModelReference);
      query = ""; bytes = undefined; // Retained task/cleanup callbacks capture only entry metadata, never question/bytes.
      const result = record(await running, ["kind", "matches", "cleanupPending"]);
      if (result.kind === "not-started") {
        if (Object.keys(result).length !== 1 || entry.acceptAttempted || entry.issueOutcome === "unconfirmed") throw new Error();
        entry.cleanupRetired = true;
        this.disclose(entry, {kind: "not-started"});
        return;
      }
      if (!["succeeded", "failed", "unconfirmed"].includes(result.kind as string) || typeof result.cleanupPending !== "boolean") throw new Error();
      if (result.kind === "succeeded") {
        if (!entry.accepted || entry.issueOutcome !== "issued") throw new Error();
        terminalResult = true;
        if (result.cleanupPending === false) entry.cleanupRetired = true;
        const summary = summarize(result.matches, entry.proof);
        if (!await this.current(entry) || !this.live(entry)) throw new Error();
        entry.matches = summary;
        entry.state = "succeeded";
      } else {
        if ("matches" in result) throw new Error();
        if (result.kind === "failed" && (!entry.accepted || entry.issueOutcome !== "issued")) throw new Error();
        terminalResult = result.kind === "failed";
        if (result.cleanupPending === false) entry.cleanupRetired = true;
        entry.state = result.kind === "failed" && entry.accepted && entry.issueOutcome === "issued" ? "failed" : "unconfirmed";
      }
    } catch {
      entry.state = terminalResult ? "failed" : entry.portInvoked ? "unconfirmed" : "failed";
      entry.matches = [];
    } finally {
      query = ""; bytes = undefined;
      entry.settled = true;
      if (!entry.portInvoked) entry.cleanupRetired = true;
      this.disclose(entry, {kind: entry.portInvoked ? "unconfirmed" : "not-started"});
    }
  }

  private invoke(entry: Entry, query: string, content: Uint8Array, localModelReference: string) {
    const proof = entry.proof;
    const admission: ApprovedContextQueryAdmission = {taskId: proof.taskId, workspaceId: proof.workspaceId as never, artifactId: proof.artifactId,
      artifactDigest: proof.artifactDigest, queryDigest: proof.queryDigest, maximumResults: proof.maximumResults, embeddingDevice: proof.embeddingDevice,
      embeddingModel: {modelId: proof.embeddingModel.modelId, localModelReference}, isCurrent: () => this.live(entry), stillAllowed: () => this.current(entry),
      issue: async () => {
        if (entry.issueOutcome !== undefined) return "unconfirmed";
        entry.issueOutcome = "unconfirmed";
        if (!await this.current(entry) || !this.live(entry)) {entry.issueOutcome = "denied"; return "denied";}
        try {
          const issued = await proof.issue();
          entry.issueOutcome = issued === "issued" || issued === "denied" ? issued : "unconfirmed";
        } catch {entry.issueOutcome = "unconfirmed";}
        return entry.issueOutcome;
      },
      accept: async taskId => {
        if (entry.settled || entry.acceptAttempted || entry.issueOutcome !== "issued" || taskId !== proof.taskId) return false;
        entry.acceptAttempted = true;
        try {entry.accepted = await proof.accept(taskId) === true;} catch {entry.accepted = false;}
        // Record genuine already-issued acceptance even after outward revocation.
        this.disclose(entry, entry.accepted && await this.current(entry) && this.live(entry) ? {kind: "accepted", taskId} : {kind: "unconfirmed"});
        return entry.accepted;
      },
      cleanupRetired: taskId => {if (taskId === proof.taskId) entry.cleanupRetired = true;},
    };
    entry.portInvoked = true;
    const input = {workspaceId: proof.workspaceId as never, artifactId: proof.artifactId, content,
      mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE, digest: proof.artifactDigest, query,
      maximumResults: proof.maximumResults, embeddingDevice: proof.embeddingDevice};
    const original = entry.original;
    if (!original) return this.dependencies.runtime.queryAdmitted!(input, admission);
    const unavailable = () => new Error("Original query preparation could not be confirmed.");
    original.preparationEntered = true;
    try {
      const cap = Reflect.apply(original.prepare, original.runtime, [input, admission]) as OriginalContextArtifactInvocation<AdmittedContextQueryResult> | undefined;
      if (!cap || types.isProxy(cap) || types.isPromise(cap)) {
        observeOriginalModelPromise(cap, () => undefined, () => undefined); throw unavailable();
      }
      const fields = record(cap, ["invoke", "isSettled"]);
      const invoke = originalModelMethod(cap, "invoke", unavailable), cache = originalModelMethod(cap, "isSettled", unavailable);
      if (Object.keys(fields).length !== 2 || !invoke || !cache || types.isAsyncFunction(cache)) throw unavailable();
      original.native = {receiver: cap, invoke, cache};
      if (!original.current() || originalModelMethod(cap, "invoke", unavailable) !== invoke ||
          originalModelMethod(cap, "isSettled", unavailable) !== cache) throw unavailable();
      let pending: Promise<AdmittedContextQueryResult>;
      try {pending = Reflect.apply(invoke, cap, []);} catch {original.fault = true; throw unavailable();}
      return this.awaitOriginal(pending, original);
    } catch (error) {original.fault = true; throw error;}
  }

  /** Admitted-only exact read. No legacy checksum, backing or artifact-ID fallback. */
  private async readBytes(entry: Entry): Promise<Uint8Array | undefined> {
    const proof = entry.proof, context = {...entry.context};
    if (!await this.current(entry) || !this.live(entry)) return;
    const catalog = await this.awaitOriginal(this.dependencies.catalog.readArtifactCatalogRecord(
      {workspaceId: proof.workspaceId as never, storageKey: proof.artifactId}, context), entry.original);
    if (!catalog.ok) return;
    const selected = record(catalog.value.record, ["workspaceId", "storageKey", "artifactFamily", "mediaType", "sizeBytes", "sourceKind", "originalName", "createdAt", "checksum"]);
    const checksum = record(selected.checksum, ["algorithm", "value"]);
    if (selected.workspaceId !== proof.workspaceId || selected.storageKey !== proof.artifactId || selected.artifactFamily !== "binary" ||
        selected.sourceKind !== "generated" || selected.mediaType !== CONTEXT_RAG_DATABASE_MEDIA_TYPE || selected.sizeBytes !== proof.artifactSizeBytes ||
        checksum.algorithm !== "sha256" || checksum.value !== proof.artifactDigest.slice(7) || !await this.current(entry) || !this.live(entry)) return;
    const bindings = await this.awaitOriginal(this.dependencies.storageBindings.readArtifactStorageBindings(
      {workspaceId: proof.workspaceId as never, artifactId: proof.artifactId}, context), entry.original);
    if (!bindings.ok) return;
    const list = bindings.value.bindings;
    if (types.isProxy(list) || !Array.isArray(list) || Object.getPrototypeOf(list) !== Array.prototype || list.length > 128 ||
        Reflect.ownKeys(list).length !== list.length + 1) return;
    const primary: {workspaceId: unknown; artifactId: unknown; backing: Record<string, unknown>}[] = [];
    for (let index = 0; index < list.length; index++) {
      const item = Object.getOwnPropertyDescriptor(list, String(index));
      if (!item || !("value" in item)) return;
      const binding = record(item.value, ["workspaceId", "artifactId", "backing", "role", "createdAt"]);
      if (binding.role === "primary") {
        const backing = record(binding.backing, ["kind", "provider", "locator", "revision", "target", "verification"]);
        primary.push({workspaceId: binding.workspaceId, artifactId: binding.artifactId,
          backing: {kind: backing.kind, provider: backing.provider, locator: backing.locator}});
      }
    }
    if (primary.length !== 1 || primary[0].workspaceId !== proof.workspaceId || primary[0].artifactId !== proof.artifactId ||
        primary[0].backing.kind !== "artifact-object" || primary[0].backing.provider !== "local-filesystem" || primary[0].backing.locator !== proof.artifactId ||
        !await this.current(entry) || !this.live(entry)) return;
    const value = await this.awaitOriginal(this.dependencies.storage.retrieveArtifact<Uint8Array>(createRetrieveArtifactRequest(proof.artifactId,
      {maximumBytes: CONTEXT_GENERATION_LIMITS.maximumArtifactBytes}), context), entry.original);
    if (!value.ok) return;
    const raw = value.value.content;
    if (types.isProxy(raw) || !(raw instanceof Uint8Array) || byteLength.call(raw) !== proof.artifactSizeBytes) return;
    const snapshot = new Uint8Array(proof.artifactSizeBytes);
    setBytes.call(snapshot, raw); // Copy actual bytes before the next policy await.
    const descriptor = record(value.value.descriptor, ["key", "mediaType", "sizeBytes", "checksum", "metadata"]);
    if (descriptor.key !== proof.artifactId || (descriptor.mediaType !== undefined && descriptor.mediaType !== CONTEXT_RAG_DATABASE_MEDIA_TYPE) ||
        descriptor.sizeBytes !== proof.artifactSizeBytes || hash(snapshot) !== proof.artifactDigest || !await this.current(entry) || !this.live(entry)) return;
    return snapshot;
  }
}

function summarize(raw: unknown, proof: ApprovedContextQueryOwnerAdmission): readonly AdmittedContextQueryMatch[] {
  if (types.isProxy(raw) || !Array.isArray(raw) || raw.length > proof.maximumResults || Object.getPrototypeOf(raw) !== Array.prototype ||
      Reflect.ownKeys(raw).length !== raw.length + 1) throw new Error();
  const ids = new Set<string>(), output: AdmittedContextQueryMatch[] = [];
  for (let i = 0; i < raw.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, String(i));
    if (!descriptor || !("value" in descriptor)) throw new Error();
    const match = record(descriptor.value, ["id", "excerpt", "score", "citation"]);
    const citation = record(match.citation, ["sourceArtifactId", "sourceDigest", "chunkIndex", "rowIndex", "field", "normalizedStart", "normalizedEnd", "pageNumber", "regionKind"]);
    if (typeof match.id !== "string" || !match.id || match.id.length > 640 || ids.has(match.id) ||
        typeof match.excerpt !== "string" || !match.excerpt || match.excerpt.length > CONTEXT_GENERATION_LIMITS.maximumRetrievalExcerptCharacters ||
        typeof match.score !== "number" || !Number.isFinite(match.score) || match.score < -1 || match.score > 1 ||
        typeof citation.sourceArtifactId !== "string" || typeof citation.sourceDigest !== "string" || typeof citation.chunkIndex !== "number" ||
        citation.chunkIndex >= 1000) throw new Error();
    for (const field of ["rowIndex", "normalizedStart", "normalizedEnd", "pageNumber"] as const)
      if (field in citation && typeof citation[field] !== "number") throw new Error();
    if ("field" in citation && (typeof citation.field !== "string" || citation.field.length > 128)) throw new Error();
    if ("regionKind" in citation && (typeof citation.regionKind !== "string" || !citation.regionKind || citation.regionKind.length > 64 ||
        citation.regionKind !== citation.regionKind.trim() || /[\u0000-\u001f\u007f]/u.test(citation.regionKind))) throw new Error();
    const canonical = validateContextChunkCitation(citation as never);
    const ordinal = proof.sources.findIndex(source => source.artifactId === canonical.sourceArtifactId && source.digest === canonical.sourceDigest);
    if (ordinal < 0 || (citation.regionKind !== undefined && (typeof citation.regionKind !== "string" || !citation.regionKind || citation.regionKind.length > 64))) throw new Error();
    ids.add(match.id);
    output.push(Object.freeze({rank: i + 1, score: match.score, sourceOrdinal: ordinal + 1, chunkIndex: canonical.chunkIndex,
      ...(canonical.rowIndex === undefined ? {} : {rowIndex: canonical.rowIndex}),
      ...(canonical.normalizedStart === undefined ? {} : {normalizedStart: canonical.normalizedStart, normalizedEnd: canonical.normalizedEnd}),
      ...(canonical.pageNumber === undefined ? {} : {pageNumber: canonical.pageNumber})}));
  }
  return Object.freeze(output);
}
