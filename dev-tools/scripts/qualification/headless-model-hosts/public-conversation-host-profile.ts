/** Qualification configuration and bookkeeping. This module starts no process. */
import {lstat, mkdir, open, readdir, realpath} from "node:fs/promises";
import path from "node:path";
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
  "saved-result", "presentation", "shutdown", "complete"] as const;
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
export async function preparePublicTextHostObservation(repositoryRoot: string, mode: PublicTextHostMode, entrySha256: string) {
  try {
    need(validMode(mode) && sha(entrySha256)); await plainDirectory(repositoryRoot);
    const local = path.join(repositoryRoot, ".local-codex"); await plainDirectory(local);
    const directory = path.join(local, "headless-public-text-host-feature");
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
        need(result.mode === mode && result.entrySha256 === entrySha256);
        const current = await plainDirectory(directory);
        need(current.dev === original.dev && current.ino === original.ino);
        need(JSON.stringify(await readOwnedJson(consumedFile)) === JSON.stringify(consumed));
        finished = true; await writeExclusive(path.join(directory, own + ".json"), result);
      } catch {throw unavailable();}
    }});
  } catch {throw unavailable();}
}
