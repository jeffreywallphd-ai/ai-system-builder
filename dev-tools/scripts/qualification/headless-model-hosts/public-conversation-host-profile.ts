/** Qualification configuration and bookkeeping. This module starts no process. */
import {lstat, mkdir, open, readdir, realpath} from "node:fs/promises";
import path from "node:path";
import {createHash} from "node:crypto";
import type {CreatePythonRuntimePortOptions} from "../../../../modules/adapters/runtime/python";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {mapTaskStatusResponse} from "../../../../modules/adapters/runtime/python/protocol/pythonRuntimeHttpProtocol";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_READ_OPERATIONS, isHeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {isWorkspaceId} from "../../../../modules/contracts/workspace";

const GiB = 1024 ** 3;
export const PUBLIC_TEXT_NATIVE_PROFILE = Object.freeze({schema: "windows-original-worker-job-v1" as const,
  profileId: "headless-public-tiny-text-v1", processMemoryBytes: 2 * GiB, jobMemoryBytes: 4 * GiB,
  maximumActiveProcesses: 32, maximumDurationMs: 690_000, observationMs: 5_000});
export type PublicTextHostMode = "Desktop" | "Managed";
export const PUBLIC_TEXT_HOST_STAGES = ["input", "fixture", "cache", "root", "pair", "prepare", "conversation",
  "original-output", "saved-turn", "saved-response", "saved-result", "saved-run", "saved-attempt", "saved-session",
  "saved-approval", "replay-count", "presentation", "withdrawal", "source-stability", "shutdown", "complete"] as const;
export const PUBLIC_TEXT_PUBLIC_CODES = ["headless.invalid-request", "headless.host-changed", "headless.forbidden", "headless.not-found",
  "headless.unavailable", "headless.operation-unconfirmed", "headless.idempotency-conflict", "headless.unsupported-operation"] as const;
export const PUBLIC_TEXT_FAILURE_CLASSES = ["RuntimeError", "ValueError", "TypeError", "IndexError", "OSError", "MemoryError",
  "GenerationModelLoadError", "GenerationModelDownloadIncompleteError", "GenerationRuntimeDependencyError",
  "GenerationInsufficientResourcesError", "other"] as const;
type Stage = typeof PUBLIC_TEXT_HOST_STAGES[number];
const unavailable = () => Error("The fixed public text qualification is unavailable.");
const need: (value: unknown) => asserts value = value => {if (value !== true) throw unavailable();};

export function requirePublicTextHostMode(environment: NodeJS.ProcessEnv): PublicTextHostMode {
  need(environment.ASB_RUN_PUBLIC_TEXT_HOSTS === "1");
  const mode = environment.ASB_PUBLIC_TEXT_HOST;
  need(mode === "Desktop" || mode === "Managed"); return mode;
}

/** The selected fixed Vitest config supplies this field, overriding ambient
 * values. A missing or unknown selector never chooses a fresh namespace. */
export function requirePublicTextTrial(environment: NodeJS.ProcessEnv): "initial" | "correction" | "saved-lineage" {
  need(environment.ASB_RUN_PUBLIC_TEXT_HOSTS === "1");
  const trial = environment.ASB_PUBLIC_TEXT_TRIAL;
  need(trial === "initial" || trial === "correction" || trial === "saved-lineage"); return trial;
}

/** Match the original conversation adapter's task prefix, not a bare UUID or
 * a different task family. The identifier stays in private fixture memory. */
export function publicTextTaskPathId(pathname: string): string | undefined {
  return /^\/tasks\/(conversation-text-generation-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.exec(pathname)?.[1];
}

/** Generic task GET is flat. Only approved-training endpoints wrap a record.
 * The normalized text is private comparison input, never diagnostic output. */
export function readPublicTextWorkerStatus(raw: unknown, expectedId: string) {
  try {
    need(publicTextTaskPathId("/tasks/" + expectedId) === expectedId);
    const value = mapTaskStatusResponse(readStrictPassiveRecord(raw, ["requestId", "taskType", "status", "progress",
      "data", "error", "startedAt", "updatedAt", "completedAt", "metadata"]));
    const status = (["queued", "running", "succeeded", "failed", "cancelled"] as const).find(status => status === value.status);
    need(value.requestId === expectedId && value.taskType === "conversation-text-generation" && status !== undefined);
    const data = value.data === null || value.data === undefined ? undefined
      : readStrictPassiveRecord(value.data, ["assistantResponseText"]);
    if (value.status === "succeeded") need(data !== undefined && typeof data.assistantResponseText === "string"
      && data.assistantResponseText.length > 0 && data.assistantResponseText.length <= 8_000);
    return Object.freeze({...value, status, data: data ? Object.freeze({...data}) : undefined});
  } catch {throw unavailable();}
}

/** Discovery is identity/capabilities, not permission to enumerate Managed
 * tenant workspaces. The real scoped prepare request must still authorize one. */
export function readPublicTextHostDescription(raw: unknown, mode: PublicTextHostMode, workspaceId: string) {
  try {
    need(validMode(mode) && isWorkspaceId(workspaceId));
    const result = readStrictPassiveRecord(raw, ["ok", "operation", "value"]);
    need(result.ok === true && result.operation === "host.describe");
    const value = readStrictPassiveRecord(result.value, ["version", "hostIncarnationId", "workspaces", "operations"]);
    const hostId = value.hostIncarnationId;
    need(value.version === HEADLESS_CONTRACT_VERSION && isHeadlessHostIncarnationId(hostId));
    const workspaces = value.workspaces, operations = value.operations;
    need(Array.isArray(workspaces) && workspaces.length <= 100 && workspaces.every(isWorkspaceId)
      && new Set(workspaces).size === workspaces.length);
    need(mode === "Managed" ? workspaces.length === 0 : workspaces.includes(workspaceId));
    need(Array.isArray(operations) && operations.length > 0 && operations.length <= HEADLESS_READ_OPERATIONS.length
      && operations.every(operation => HEADLESS_READ_OPERATIONS.some(known => operation === known))
      && new Set(operations).size === operations.length
      && ["host.describe", "workflows.prepare", "conversation-tasks.read"].every(operation => operations.includes(operation)));
    return hostId;
  } catch {throw unavailable();}
}

/** Trusted Vitest factory configuration only. The driver must call the original
 * factory with this result and return that SAME original Foundation unchanged.
 * Original token/admission/verification/runtime/start/exit methods are retained. */
export function boundedPublicTextRuntimeOptions(options: CreatePythonRuntimePortOptions): CreatePythonRuntimePortOptions {
  need(options.supervisor.nativeWorkerResourceProfile === undefined);
  const {boundedLocalWorkerResourceProfile: _localTrainingOnly, ...supervisor} = options.supervisor;
  return Object.freeze({...options, supervisor: Object.freeze({...supervisor,
    nativeWorkerResourceProfile: PUBLIC_TEXT_NATIVE_PROFILE})});
}

export interface PublicTextHostOutcome {
  readonly schema: "public-text-host-outcome-v1";
  readonly mode: PublicTextHostMode;
  readonly entrySha256: string;
  readonly status: "passed" | "failed";
  readonly stage: Stage;
  readonly statusObservations: number;
  readonly runtimeStarts: number;
  readonly responseCharacters: number;
  readonly exactSavedResponse: boolean;
  readonly originalHostShutdownConfirmed: boolean;
  readonly freshRootRemoved: boolean;
  readonly managedDatabaseRemoved: boolean | null;
  readonly managedContainerStopped: boolean | null;
  readonly publicCode: string | null;
  readonly runtimeTaskStatus: "queued" | "running" | "succeeded" | "failed" | "cancelled" | null;
  readonly runtimeFailureCode: "task_failed" | "generation_insufficient_resources" | "other" | null;
  readonly runtimeFailureClass: typeof PUBLIC_TEXT_FAILURE_CLASSES[number] | null;
  readonly errorKind: "Error" | "AssertionError" | "TypeError" | "RangeError" | null;
  readonly modelQualityTested: false;
}
const outcomeFields = ["schema", "mode", "entrySha256", "status", "stage", "statusObservations", "runtimeStarts", "responseCharacters",
  "exactSavedResponse", "originalHostShutdownConfirmed", "freshRootRemoved", "managedDatabaseRemoved",
  "managedContainerStopped", "publicCode", "runtimeTaskStatus", "runtimeFailureCode", "runtimeFailureClass", "errorKind", "modelQualityTested"];
function validMode(mode: unknown): mode is PublicTextHostMode {return mode === "Desktop" || mode === "Managed";}
function sha(value: unknown): value is string {return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);}

/** Closed numeric facts only. No text, tokens, prompts, URLs, paths or raw error. */
export function readPublicTextHostOutcome(raw: unknown): PublicTextHostOutcome {
  const value = readStrictPassiveRecord(raw, outcomeFields);
  need(Object.keys(value).length === outcomeFields.length && value.schema === "public-text-host-outcome-v1"
    && validMode(value.mode) && sha(value.entrySha256) && (value.status === "passed" || value.status === "failed")
    && PUBLIC_TEXT_HOST_STAGES.some(stage => stage === value.stage) && value.modelQualityTested === false);
  for (const name of ["statusObservations", "responseCharacters"] as const)
    need(Number.isSafeInteger(value[name]) && (value[name] as number) >= 0 && (value[name] as number) <= (name === "responseCharacters" ? 8_000 : 2_401));
  need(Number.isSafeInteger(value.runtimeStarts) && (value.runtimeStarts as number) >= 0 && (value.runtimeStarts as number) <= 10_000);
  for (const name of ["exactSavedResponse", "originalHostShutdownConfirmed", "freshRootRemoved"])
    need(typeof value[name] === "boolean");
  for (const name of ["managedDatabaseRemoved", "managedContainerStopped"])
    need(value.mode === "Desktop" ? value[name] === null : typeof value[name] === "boolean");
  need(value.errorKind === null || ["Error", "AssertionError", "TypeError", "RangeError"].includes(value.errorKind as string));
  need(value.publicCode === null || PUBLIC_TEXT_PUBLIC_CODES.some(code => code === value.publicCode));
  need(value.runtimeTaskStatus === null || ["queued", "running", "succeeded", "failed", "cancelled"].includes(value.runtimeTaskStatus as string));
  need(value.runtimeFailureCode === null || ["task_failed", "generation_insufficient_resources", "other"].includes(value.runtimeFailureCode as string));
  need(value.runtimeFailureClass === null || PUBLIC_TEXT_FAILURE_CLASSES.some(kind => kind === value.runtimeFailureClass));
  if (value.status === "passed") need(value.stage === "complete" && (value.statusObservations as number) > 0 && (value.responseCharacters as number) > 0
    && value.exactSavedResponse === true && value.originalHostShutdownConfirmed === true && value.freshRootRemoved === true
    && value.errorKind === null && value.runtimeStarts === 1 && value.runtimeTaskStatus === "succeeded" && value.runtimeFailureCode === null
    && value.runtimeFailureClass === null && (value.mode === "Desktop" || value.managedDatabaseRemoved === true && value.managedContainerStopped === true));
  return Object.freeze({...value}) as unknown as PublicTextHostOutcome;
}

async function plainDirectory(directory: string) {
  need(path.isAbsolute(directory) && path.parse(directory).root !== directory && !/^[\\/]{2}|[\x00-\x1f\x7f]/.test(directory));
  need(await realpath(directory) === directory);
  let current = path.parse(directory).root;
  for (const part of directory.slice(current.length).split(path.sep)) {
    current = path.join(current, part); const row = await lstat(current);
    need(row.isDirectory() && !row.isSymbolicLink());
  }
  return lstat(directory, {bigint: true});
}
async function readOwnedJson(file: string) {
  const before = await lstat(file, {bigint: true});
  need(before.isFile() && !before.isSymbolicLink() && before.nlink === 1n && before.size > 0n && before.size <= 4096n);
  need(await realpath(file) === file);
  const handle = await open(file, "r"), buffer = Buffer.alloc(4097);
  const same = (value: typeof before) => (["dev", "ino", "size", "mtimeNs", "ctimeNs", "nlink"] as const)
    .every(key => value[key] === before[key]);
  try {
    need(same(await handle.stat({bigint: true}))); let bytes = 0;
    while (bytes < buffer.length) {
      const next = await handle.read(buffer, bytes, buffer.length - bytes, null);
      if (!next.bytesRead) break; bytes += next.bytesRead;
    }
    need(BigInt(bytes) === before.size && same(await handle.stat({bigint: true})) && same(await lstat(file, {bigint: true})));
    const text = buffer.subarray(0, bytes).toString("utf8"), value: unknown = JSON.parse(text);
    need(text === JSON.stringify(value) + "\n"); // Generated canonical records only; duplicates cannot survive this check.
    return value;
  } finally {await handle.close();}
}
async function writeExclusive(file: string, value: unknown) {
  const bytes = Buffer.from(JSON.stringify(value) + "\n"); need(bytes.length <= 4096);
  const handle = await open(file, "wx", 0o600);
  try {await handle.writeFile(bytes); await handle.sync();} finally {await handle.close();}
}

/** Cooperative one-use developer ledger, not a permission grant or hostile-user
 * fence. Missing/failed closure stays unconfirmed. It never deletes or adopts
 * an old root, rearms a trial or touches a successful training grant. */
const originalAuditHashes: Readonly<Record<string, string>> = Object.freeze({
  "desktop.consumed.json": "a00df38a92822edc67004546e0f3de5959f0a6d53b464d9979dba6408c65ef1b",
  "desktop.json": "de3837e5d98fab3e8b0be17075a6af4ca121da3003c1f2294a4ddfea75f531c9",
  "managed.consumed.json": "c2cdaf5a0f736e54615a1cba86cdaa1dc1068dd7994f628e9bd21c766998d035",
  "managed.json": "a64f96615bd95d63732554a511821721ff7c67bebe0dfe1a7bc24a3024dccff7",
});

async function requireOriginalCorrectionHistory(local: string) {
  const directory = path.join(local, "headless-public-text-host-feature"); await plainDirectory(directory);
  const names = Object.keys(originalAuditHashes);
  need(JSON.stringify((await readdir(directory)).sort()) === JSON.stringify([...names].sort()));
  const records = new Map<string, unknown>();
  for (const name of names) {
    const value = await readOwnedJson(path.join(directory, name));
    need(createHash("sha256").update(JSON.stringify(value) + "\n").digest("hex") === originalAuditHashes[name]);
    records.set(name, value);
  }
  for (const [prefix, mode] of [["desktop", "Desktop"], ["managed", "Managed"]] as const) {
    const consumed = readStrictPassiveRecord(records.get(prefix + ".consumed.json"),
      ["schema", "mode", "entrySha256", "attempt", "modelQualityTested"]);
    const result = readPublicTextHostOutcome(records.get(prefix + ".json"));
    need(Object.keys(consumed).length === 5 && consumed.schema === "public-text-host-consumed-v1"
      && consumed.mode === mode && consumed.entrySha256 === result.entrySha256 && consumed.attempt === 1
      && consumed.modelQualityTested === false && result.mode === mode && result.status === "failed"
      && result.originalHostShutdownConfirmed && result.freshRootRemoved
      && (mode === "Desktop" || result.managedDatabaseRemoved && result.managedContainerStopped));
  }
}

const correctedAuditHashes: Readonly<Record<string, string>> = Object.freeze({
  "desktop.consumed.json": "ba0a4a1286efce8b9e4c09f0612761e826d080001f90fb978c638645fbab4084",
  "desktop.json": "c02d1922221e7c0cedc35c7c79067df46db657b80d50923663bbb78b9cc1afa6",
  "managed.consumed.json": "52efb7865d7eb9bb798a17675e7fa92102b7058eaf064c80fd2f4589082fee18",
  "managed.json": "08edf070b17251a2a642511a8f0322771bc3b7a259f9b8d80b23275a00bfad2a",
});

/** Preserve the failed Desktop correction and successful Managed correction.
 * This reads only their known audit files, never either old runtime tree. */
async function requireSavedLineageCorrectionHistory(local: string) {
  const directory = path.join(local, "headless-public-text-correction-feature"); await plainDirectory(directory);
  const names = Object.keys(correctedAuditHashes);
  need(JSON.stringify((await readdir(directory)).sort()) === JSON.stringify([...names].sort()));
  const records = new Map<string, unknown>();
  for (const name of names) {
    const value = await readOwnedJson(path.join(directory, name));
    need(createHash("sha256").update(JSON.stringify(value) + "\n").digest("hex") === correctedAuditHashes[name]);
    records.set(name, value);
  }
  for (const [prefix, mode] of [["desktop", "Desktop"], ["managed", "Managed"]] as const) {
    const consumed = readStrictPassiveRecord(records.get(prefix + ".consumed.json"),
      ["schema", "mode", "entrySha256", "attempt", "modelQualityTested"]);
    const result = readPublicTextHostOutcome(records.get(prefix + ".json"));
    need(Object.keys(consumed).length === 5 && consumed.schema === "public-text-host-consumed-v1"
      && consumed.mode === mode && consumed.entrySha256 === result.entrySha256 && consumed.attempt === 1
      && consumed.modelQualityTested === false && result.mode === mode
      && result.status === (mode === "Desktop" ? "failed" : "passed")
      && result.originalHostShutdownConfirmed && result.freshRootRemoved
      && (mode === "Desktop" || result.managedDatabaseRemoved && result.managedContainerStopped));
  }
}

async function prepareTextHostObservation(repositoryRoot: string, mode: PublicTextHostMode, entrySha256: string,
  correction: boolean, savedLineage = false) {
  try {
    need(validMode(mode) && sha(entrySha256)); await plainDirectory(repositoryRoot);
    const local = path.join(repositoryRoot, ".local-codex"); await plainDirectory(local);
    if (correction) await requireOriginalCorrectionHistory(local);
    if (savedLineage) {need(correction && mode === "Desktop"); await requireSavedLineageCorrectionHistory(local);}
    const directory = path.join(local, savedLineage ? "headless-public-text-lineage-feature"
      : correction ? "headless-public-text-correction-feature" : "headless-public-text-host-feature");
    try {await mkdir(directory);} catch (error) {need((error as NodeJS.ErrnoException).code === "EEXIST");}
    const original = await plainDirectory(directory);
    const allowed = ["desktop.consumed.json", "desktop.json", "managed.consumed.json", "managed.json"];
    const files = await readdir(directory); need(files.length <= allowed.length && files.every(name => allowed.includes(name)));
    const own = mode === "Desktop" ? "desktop" : "managed", peer = own === "desktop" ? "managed" : "desktop";
    need(!files.includes(own + ".consumed.json") && !files.includes(own + ".json"));
    if (files.includes(peer + ".consumed.json")) {
      const consumed = readStrictPassiveRecord(await readOwnedJson(path.join(directory, peer + ".consumed.json")),
        ["schema", "mode", "entrySha256", "attempt", "modelQualityTested"]);
      need(Object.keys(consumed).length === 5 && consumed.schema === "public-text-host-consumed-v1"
        && consumed.mode === (mode === "Desktop" ? "Managed" : "Desktop") && sha(consumed.entrySha256)
        && consumed.attempt === 1 && consumed.modelQualityTested === false && files.includes(peer + ".json"));
      const previous = readPublicTextHostOutcome(await readOwnedJson(path.join(directory, peer + ".json")));
      need(previous.mode === consumed.mode && previous.entrySha256 === consumed.entrySha256
        && previous.originalHostShutdownConfirmed && previous.freshRootRemoved
        && (previous.mode === "Desktop" || previous.managedDatabaseRemoved && previous.managedContainerStopped));
    } else need(!files.includes(peer + ".json"));
    const consumed = {schema: "public-text-host-consumed-v1", mode, entrySha256, attempt: 1, modelQualityTested: false};
    const consumedFile = path.join(directory, own + ".consumed.json");
    await writeExclusive(consumedFile, consumed);
    let finished = false;
    return Object.freeze({async write(raw: PublicTextHostOutcome) {
      try {
        need(!finished); const result = readPublicTextHostOutcome(raw);
        if (correction) await requireOriginalCorrectionHistory(local);
        if (savedLineage) await requireSavedLineageCorrectionHistory(local);
        need(result.mode === mode && result.entrySha256 === entrySha256);
        const current = await plainDirectory(directory);
        need(current.dev === original.dev && current.ino === original.ino);
        need(JSON.stringify(await readOwnedJson(consumedFile)) === JSON.stringify(consumed));
        finished = true; await writeExclusive(path.join(directory, own + ".json"), result);
      } catch {throw unavailable();}
    }});
  } catch {throw unavailable();}
}

export function preparePublicTextHostObservation(repositoryRoot: string, mode: PublicTextHostMode, entrySha256: string) {
  return prepareTextHostObservation(repositoryRoot, mode, entrySha256, false);
}

/** One fresh post-fix ticket per host. The exact canonical Work, completed
 * causal fix/current-source proofs and independent pre-effect review still own
 * admission; these immutable audit checks are cooperative bookkeeping only. */
export function prepareCorrectedPublicTextHostObservation(repositoryRoot: string, mode: PublicTextHostMode, entrySha256: string) {
  return prepareTextHostObservation(repositoryRoot, mode, entrySha256, true);
}

/** One Desktop-only post-lineage-fix ticket; no Managed repeat or automatic run.
 * Current Work, causal fix/current Source and effect review still own admission. */
export function prepareSavedLineagePublicTextHostObservation(repositoryRoot: string, mode: PublicTextHostMode, entrySha256: string) {
  return prepareTextHostObservation(repositoryRoot, mode, entrySha256, true, true);
}
