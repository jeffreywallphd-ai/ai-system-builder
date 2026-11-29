import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { types } from "node:util";
import { BOUNDED_TRAINING_CPU_ENVIRONMENT, boundedTrainingTempParent, GENERATED_TINY_MODEL_INPUT_FILES, QUALIFIED_TRAINING_PYTHON_SHA256 } from "../headless-training/bounded-training-feature-profile";

const MiB = 1024 ** 2;
// The original Windows controller owns interpreter isolation flags. Its
// supervisor accepts the entry file only, never caller-supplied Python flags.
export const PUBLIC_MODEL_HOST_WORKER_ARGS = Object.freeze(["main.py"] as const);
const names = Object.freeze(Object.keys(GENERATED_TINY_MODEL_INPUT_FILES).sort());
type Pins = Readonly<Record<string, readonly [number, string]>>;
const unavailable = () => new Error("The fixed local Model qualification inputs are unavailable.");
function need(value: unknown): asserts value { if (!value) throw unavailable(); }

/** Developer fixture IO only; no model imports, runtime start or dependency setup.
 * The actual entry point always supplies the immutable existing generated pins.
 * This generic verifier also supports tiny synthetic filesystem unit fixtures. */
export async function readVerifiedModelHostFiles(directory: string, supplied: Pins) {
  need(supplied && typeof supplied === "object" && !types.isProxy(supplied) && Object.getPrototypeOf(supplied) === Object.prototype);
  const descriptors = Object.getOwnPropertyDescriptors(supplied);
  need(Reflect.ownKeys(descriptors).length === names.length && names.every(name => Object.prototype.hasOwnProperty.call(descriptors, name)));
  const pins = new Map<string, readonly [number, string]>();
  let declaredBytes = 0;
  for (const name of names) {
    const descriptor = descriptors[name]; need(descriptor && "value" in descriptor && descriptor.enumerable);
    const pair: unknown = descriptor.value;
    need(Array.isArray(pair) && !types.isProxy(pair) && Object.getPrototypeOf(pair) === Array.prototype);
    const length = Object.getOwnPropertyDescriptor(pair, "length"), first = Object.getOwnPropertyDescriptor(pair, "0"), second = Object.getOwnPropertyDescriptor(pair, "1");
    need(Reflect.ownKeys(pair).length === 3 && length?.value === 2 && first && "value" in first && second && "value" in second);
    const size: unknown = first.value, sha: unknown = second.value;
    need(typeof size === "number" && Number.isSafeInteger(size) && size > 0 && size <= MiB);
    need(typeof sha === "string" && /^[a-f0-9]{64}$/.test(sha));
    declaredBytes += size; need(declaredBytes <= MiB); pins.set(name, [size, sha]);
  }
  const root = await plainPath(directory, true), before = await lstat(root, { bigint: true });
  const expected = [...names, "input.json"].sort();
  need(JSON.stringify((await readdir(root)).sort()) === JSON.stringify(expected));
  // The input descriptor is not executable authority. Never read its contents.
  const descriptor = await lstat(path.join(root, "input.json"));
  need(descriptor.isFile() && !descriptor.isSymbolicLink() && descriptor.nlink === 1 && descriptor.size > 0 && descriptor.size <= 32 * 1024);
  const files = new Map<string, Buffer>();
  for (const [name, [size, sha]] of pins) {
    const bytes = await checkedFile(path.join(root, name), size);
    need(createHash("sha256").update(bytes).digest("hex") === sha); files.set(name, bytes);
  }
  const after = await lstat(root, { bigint: true });
  need(before.dev === after.dev && before.ino === after.ino && after.isDirectory() && !after.isSymbolicLink() && await realpath(root) === root);
  need(JSON.stringify((await readdir(root)).sort()) === JSON.stringify(expected));
  return { directory: root, files: files as ReadonlyMap<string, Buffer>, totalBytes: declaredBytes };
}

export async function readPinnedPublicModelHostInputs(environment: NodeJS.ProcessEnv) {
  need(process.platform === "win32" && process.arch === "x64");
  const python = await plainPath(environment.ASB_HEADLESS_TRAINING_TEST_PYTHON, false);
  need(/^python\.exe$/i.test(path.basename(python)));
  const executable = await checkedFile(python);
  need(createHash("sha256").update(executable).digest("hex") === QUALIFIED_TRAINING_PYTHON_SHA256);
  need(typeof environment.ASB_HEADLESS_TRAINING_TEST_INPUT === "string");
  const model = await readVerifiedModelHostFiles(environment.ASB_HEADLESS_TRAINING_TEST_INPUT, GENERATED_TINY_MODEL_INPUT_FILES);
  return { python, model };
}

/** Check the established short Windows parent before allocating the owned fixture. */
export async function publicModelHostTemporaryParent(localAppData: unknown): Promise<string> {
  return plainPath(boundedTrainingTempParent(localAppData), true);
}

async function plainPath(raw: unknown, directory: boolean) {
  need(typeof raw === "string" && raw.length > 0 && raw.length <= 2048 && path.isAbsolute(raw) && !/^[\\/]{2}|[\x00-\x1f\x7f]/.test(raw));
  const resolved = path.resolve(raw); need(path.parse(resolved).root !== resolved && await realpath(resolved) === resolved);
  let cursor = path.parse(resolved).root;
  for (const part of resolved.slice(cursor.length).split(path.sep)) {
    cursor = path.join(cursor, part); const row = await lstat(cursor);
    need(!row.isSymbolicLink() && (cursor === resolved && !directory ? row.isFile() : row.isDirectory()));
  }
  return resolved;
}

async function checkedFile(file: string, expectedSize?: number) {
  await plainPath(file, false);
  const before = await lstat(file, { bigint: true });
  need(before.isFile() && !before.isSymbolicLink() && before.nlink === 1n && before.size > 0n && before.size <= BigInt(MiB));
  need(expectedSize === undefined || before.size === BigInt(expectedSize));
  const handle = await open(file, "r"), chunks: Buffer[] = [], buffer = Buffer.alloc(64 * 1024);
  const same = (row: typeof before) => (["dev", "ino", "size", "mtimeNs", "ctimeNs", "nlink"] as const).every(key => row[key] === before[key]);
  try {
    need(same(await handle.stat({ bigint: true })));
    let total = 0;
    for (;;) {
      const read = await handle.read(buffer, 0, Math.min(buffer.length, Number(before.size) + 1 - total), null);
      if (!read.bytesRead) break;
      total += read.bytesRead; need(total <= Number(before.size)); chunks.push(Buffer.from(buffer.subarray(0, read.bytesRead)));
    }
    need(total === Number(before.size) && same(await handle.stat({ bigint: true })) && same(await lstat(file, { bigint: true })));
    return Buffer.concat(chunks, total);
  } finally { await handle.close(); }
}

export const PUBLIC_MODEL_HOST_CPU_LIMITS = Object.freeze({ processMemoryBytes: 2 * 1024 ** 3,
  jobMemoryBytes: 4 * 1024 ** 3, maximumDurationSeconds: 600, modelCopyMiB: 8, resultMiB: 8, accuracyTested: false as const });

/** Keep developer credentials, supplier/cache overrides and older qualification
 * scenarios out of the original runtime. All caches belong to the new fixture. */
export function publicModelHostEnvironment(base: NodeJS.ProcessEnv, root: string, port: number): NodeJS.ProcessEnv {
  need(path.isAbsolute(root) && root.length <= 2048 && path.parse(root).root !== root && !/^[\\/]{2}|[\x00-\x1f\x7f]/.test(root));
  need(Number.isSafeInteger(port) && port > 0 && port <= 65535);
  const result: NodeJS.ProcessEnv = {};
  const allowed = new Set(["SYSTEMROOT", "WINDIR", "PATH", "PATHEXT", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "PROGRAMDATA", "TEMP", "TMP",
    // Python's Windows architecture fallback needs these existing host facts
    // when WMI is unavailable. Do not invent values or copy broader machine data.
    "PROCESSOR_ARCHITECTURE", "PROCESSOR_ARCHITEW6432",
    "ASB_HEADLESS_TRAINING_TEST_PYTHON", "ASB_HEADLESS_TRAINING_TEST_INPUT", "ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION"]);
  for (const [key, value] of Object.entries(base)) if (allowed.has(key.toUpperCase()) && typeof value === "string") result[key] = value;
  return Object.assign(result, BOUNDED_TRAINING_CPU_ENVIRONMENT, {
    NODE_OPTIONS: "--preserve-symlinks --preserve-symlinks-main", TSX_DISABLE_CACHE: "1",
    TEMP: root, TMP: root,
    HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_DATASETS_OFFLINE: "1", PIP_NO_INDEX: "1", PIP_DISABLE_PIP_VERSION_CHECK: "1",
    PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1", HF_HUB_CACHE: path.join(root, "actual-model-cache"), HF_HOME: path.join(root, "hf-home"),
    HF_DATASETS_CACHE: path.join(root, "datasets-cache"), TORCH_HOME: path.join(root, "torch-cache"),
    HF_HUB_DISABLE_TELEMETRY: "1", DO_NOT_TRACK: "1", WANDB_MODE: "disabled", TOKENIZERS_PARALLELISM: "false",
    PYTHON_RUNTIME_HOST: "127.0.0.1", PYTHON_RUNTIME_PORT: String(port), PYTHON_RUNTIME_BASE_URL: `http://127.0.0.1:${port}`,
  });
}

/** No caller-supplied command or model profile can select execution. */
export function requirePublicModelHostExecution(environment: NodeJS.ProcessEnv, argv: readonly string[]) {
  assert.equal(argv.length, 2, "The fixed Model host driver accepts no arguments.");
  need(environment.ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION === "1");
}

export const PUBLIC_MODEL_HOST_STAGES = Object.freeze(["admission", "input-check", "fixture", "root", "pair", "review",
  "training-approval", "training-start", "training", "candidate", "save", "save-approval", "save-start", "saved-record", "shutdown", "complete"] as const);
export type PublicModelHostStage = typeof PUBLIC_MODEL_HOST_STAGES[number];
export interface PublicModelHostObservation {
  readonly schema_version: "public-model-host-observation-v1";
  readonly status: "passed" | "failed";
  readonly stage: PublicModelHostStage;
  readonly observations: number;
  readonly progressObservations: number;
  readonly originalShutdownConfirmed: boolean;
  readonly freshFixtureRemoved: boolean;
  readonly errorKind: "Error" | "AssertionError" | "TypeError" | "RangeError" | null;
  readonly publicCode: string | null;
  readonly modelQualityTested: false;
}

/** Closed diagnostic facts, never raw exception text, paths or model data. */
export function checkedPublicModelHostObservation(raw: unknown): PublicModelHostObservation {
  need(!!raw && typeof raw === "object" && !types.isProxy(raw) && Object.getPrototypeOf(raw) === Object.prototype);
  const descriptors = Object.getOwnPropertyDescriptors(raw);
  const fields = ["schema_version", "status", "stage", "observations", "progressObservations", "originalShutdownConfirmed",
    "freshFixtureRemoved", "errorKind", "publicCode", "modelQualityTested"];
  need(Reflect.ownKeys(descriptors).length === fields.length);
  const row: Record<string, unknown> = {};
  for (const key of fields) { const field = descriptors[key]; need(field && "value" in field && field.enumerable); row[key] = field.value; }
  need(row.schema_version === "public-model-host-observation-v1" && (row.status === "passed" || row.status === "failed"));
  need(PUBLIC_MODEL_HOST_STAGES.some(value => value === row.stage));
  need(typeof row.observations === "number" && Number.isSafeInteger(row.observations) && row.observations >= 0 && row.observations <= 10000);
  need(typeof row.progressObservations === "number" && Number.isSafeInteger(row.progressObservations) && row.progressObservations >= 0 && row.progressObservations <= row.observations);
  need(typeof row.originalShutdownConfirmed === "boolean" && typeof row.freshFixtureRemoved === "boolean" && row.modelQualityTested === false);
  need(row.errorKind === null || ["Error", "AssertionError", "TypeError", "RangeError"].includes(row.errorKind as string));
  need(row.publicCode === null || typeof row.publicCode === "string" && /^headless\.[a-z-]{1,64}$/.test(row.publicCode));
  if (row.status === "passed") need(row.stage === "complete" && row.originalShutdownConfirmed && row.freshFixtureRemoved && row.errorKind === null && row.publicCode === null);
  return Object.freeze(row) as unknown as PublicModelHostObservation;
}

/** One create-only terminal record per original invocation. A partial write or
 * missing record stays unconfirmed and never rearms a trial. ADR49 trust applies. */
export async function preparePublicModelHostObservation(repositoryRoot: string) {
  const root = await plainPath(repositoryRoot, true), parent = await plainPath(path.join(root, ".local-codex"), true);
  const directory = path.join(parent, "headless-public-model-host-feature");
  try { await mkdir(directory); } catch (error) { if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) throw error; }
  await plainPath(directory, true);
  const original = await lstat(directory, { bigint: true });
  need((await readdir(directory)).length < 64);
  const recordId = randomUUID().replace(/-/g, ""), destination = path.join(directory, recordId + ".json");
  let consumed = false;
  const write = async (raw: unknown) => {
    need(!consumed); const value = checkedPublicModelHostObservation(raw);
    const bytes = Buffer.from(JSON.stringify(value) + "\n"); need(bytes.length <= 2048);
    await plainPath(directory, true);
    const current = await lstat(directory, { bigint: true });
    need(original.dev === current.dev && original.ino === current.ino && (await readdir(directory)).length < 64);
    consumed = true;
    const handle = await open(destination, "wx", 0o600);
    try { await handle.writeFile(bytes); await handle.sync(); }
    finally { await handle.close(); }
  };
  return Object.freeze(Object.assign(write, {recordId}));
}

/** No registered original owner means unknown cleanup, even if the loop is empty. */
export async function closePublicModelHostFixture(callbacks: readonly (() => Promise<void>)[]): Promise<boolean> {
  if (callbacks.length === 0) return false;
  for (const close of [...callbacks].reverse()) await close();
  return true;
}

export const PUBLIC_TRAINING_DIAGNOSTIC_ENUMS = Object.freeze({
  operation: ["task-status", "output-read", "output-ack"],
  producerState: ["queued", "running", "succeeded", "failed", "cancelled"],
  producerStage: ["starting", "training", "initializing", "serializing", "validating", "completed", "failed"],
  failureStage: ["initializing", "base-model-resolution", "dataset-loading", "model-loading", "sequence-length", "tokenization",
    "adapter-configuration", "training-arguments", "training-loop", "serialization", "validation", "publication"],
  outputPhase: ["unbound", "bound", "active", "complete", "failed"],
  frameKind: ["manifest", "data", "file-eof", "streams-complete"],
  errorCode: ["original_training_unavailable", "private_training_failed", "private_training_output_unconfirmed", "training_failed", "fetch-rejected"],
} as const);
for (const values of Object.values(PUBLIC_TRAINING_DIAGNOSTIC_ENUMS)) Object.freeze(values);
export interface PublicTrainingRuntimeDiagnostic {
  readonly schema_version: "public-training-runtime-diagnostic-v1";
  readonly observations: number;
  readonly unavailable: boolean;
  readonly changes: readonly Readonly<Record<keyof typeof PUBLIC_TRAINING_DIAGNOSTIC_ENUMS | "httpStatus", string | number | null>>[];
}

export function checkedPublicTrainingRuntimeDiagnostic(raw: unknown): PublicTrainingRuntimeDiagnostic {
  const own = (value: unknown, fields: readonly string[]) => {
    need(!!value && typeof value === "object" && !types.isProxy(value) && Object.getPrototypeOf(value) === Object.prototype);
    const descriptors = Object.getOwnPropertyDescriptors(value); need(Reflect.ownKeys(descriptors).length === fields.length);
    const result: Record<string, unknown> = {};
    for (const name of fields) {const d = descriptors[name]; need(d && "value" in d && d.enumerable); result[name] = d.value;}
    return result;
  };
  const value = own(raw, ["schema_version", "observations", "unavailable", "changes"]);
  need(value.schema_version === "public-training-runtime-diagnostic-v1" && typeof value.observations === "number" &&
    Number.isSafeInteger(value.observations) && value.observations >= 0 && value.observations <= 1_000_000 && typeof value.unavailable === "boolean");
  need(Array.isArray(value.changes) && !types.isProxy(value.changes) && Object.getPrototypeOf(value.changes) === Array.prototype && value.changes.length <= 32);
  const items = Object.getOwnPropertyDescriptors(value.changes);
  need(Reflect.ownKeys(items).length === value.changes.length + 1);
  const fields = [...Object.keys(PUBLIC_TRAINING_DIAGNOSTIC_ENUMS), "httpStatus"];
  const rows = [];
  for (let index = 0; index < value.changes.length; index++) {
    const item = items[String(index)]; need(item && "value" in item && item.enumerable);
    const row = own(item.value, fields);
    need(typeof row.httpStatus === "number" && Number.isInteger(row.httpStatus) &&
      (row.httpStatus === 0 || row.httpStatus >= 100 && row.httpStatus <= 599));
    for (const [key, allowed] of Object.entries(PUBLIC_TRAINING_DIAGNOSTIC_ENUMS))
      need(row[key] === null && key !== "operation" || typeof row[key] === "string" && (allowed as readonly string[]).includes(row[key] as string));
    need((row.httpStatus === 0) === (row.errorCode === "fetch-rejected"));
    rows.push(Object.freeze(row));
  }
  const result = {schema_version: "public-training-runtime-diagnostic-v1", observations: value.observations,
    unavailable: value.unavailable, changes: Object.freeze(rows)};
  need(Buffer.byteLength(JSON.stringify(result)) <= 16 * 1024);
  return Object.freeze(result) as PublicTrainingRuntimeDiagnostic;
}

/** Separate create-only telemetry; never replaces original terminal evidence. */
export async function preparePublicTrainingRuntimeDiagnostic(repositoryRoot: string, observationId: string) {
  need(typeof observationId === "string" && /^[a-f0-9]{32}$/.test(observationId));
  const root = await plainPath(repositoryRoot, true), parent = await plainPath(path.join(root, ".local-codex"), true);
  const directory = path.join(parent, "headless-public-model-diagnostics");
  try {await mkdir(directory);} catch (error) {if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) throw error;}
  await plainPath(directory, true); const original = await lstat(directory, {bigint: true});
  need((await readdir(directory)).length < 64);
  const destination = path.join(directory, observationId + ".json"); let consumed = false;
  return async (raw: unknown) => {
    need(!consumed); const bytes = Buffer.from(JSON.stringify({schema_version: "public-training-runtime-record-v1",
      observation_id: observationId, diagnostic: checkedPublicTrainingRuntimeDiagnostic(raw)}) + "\n");
    need(bytes.length <= 16 * 1024);
    await plainPath(directory, true); const current = await lstat(directory, {bigint: true});
    need(current.dev === original.dev && current.ino === original.ino && (await readdir(directory)).length < 64);
    consumed = true; const handle = await open(destination, "wx", 0o600);
    try {await handle.writeFile(bytes); await handle.sync();} finally {await handle.close();}
  };
}
