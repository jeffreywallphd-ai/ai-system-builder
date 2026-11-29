/** Explicit developer diagnostic. It never resumes the application process. */
import {createHash, randomBytes, randomUUID} from "node:crypto";
import {lstat, mkdir, mkdtemp, open, readdir, realpath, rmdir, unlink} from "node:fs/promises";
import path from "node:path";
import {types} from "node:util";
import type {BigIntStats} from "node:fs";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {HEADLESS_TRAINING_RESOURCE_SETTINGS as keys} from "../../../../modules/contracts/settings";
import {composeHeadlessTrainingResources} from "../../../../modules/hosts/shared/composition/composeHeadlessTrainingResources";
import {createWindowsOriginalWorkerLaunch, type ManagedOriginalPythonWorker} from "../../../../modules/adapters/runtime/python/supervisor/windowsOriginalWorkerLaunch";
import {QUALIFIED_TRAINING_PYTHON_SHA256} from "../headless-training/bounded-training-feature-profile";
import {publicModelHostEnvironment, publicModelHostTemporaryParent} from "./public-model-host-inputs";

const unavailable = () => new Error("The original paused-controller diagnostic is unavailable.");
function need(value: unknown): asserts value {if (value !== true) throw unavailable();}
export const NATIVE_ACK_DIAGNOSTIC_LIMITS = Object.freeze({processMemoryBytes: 2 * 1024 ** 3,
  jobMemoryBytes: 2 * 1024 ** 3, maximumActiveProcesses: 4, maximumDurationMs: 60_000, observationMs: 5_000});
/** Closed predecessor for the user's single corrected launcher-only check.
 * These opaque audit identities confer no old retirement or model authority. */
export const NATIVE_ACK_APPROVED_PREDECESSOR = Object.freeze({
  runId: "f8401a63bd9442ad99b3c6ff551bb247",
  receiptDigest: "7636b3ca97892f8ffbd8060d0008b30e3bf4d464d71b41ebd2662c82085b4f7a",
  startSha256: "8ab7d7376d53fc9f9984ef1eac2a79f549ca481d3a9978459078da1495923616",
  resultSha256: "1db9ce0629281aee28a65ef97e0a513be2fe20b7b69a2365490321735a96a97b",
});
const directoryName = "headless-native-controller-ack";
type Stage = "preparation" | "retirement" | "cleanup" | "complete";
type ErrorKind = "Error" | "TypeError" | "RangeError";
type OriginalController = Pick<ManagedOriginalPythonWorker, "prepare" | "assertCurrent" | "retireOriginal">;
type ControllerObservation = {stage: Stage; suspendedObserved: boolean; originalRetirementConfirmed: boolean; errorKind: ErrorKind | null};

function kind(error: unknown): ErrorKind {
  if (!types.isProxy(error) && error instanceof TypeError) return "TypeError";
  if (!types.isProxy(error) && error instanceof RangeError) return "RangeError";
  return "Error";
}

export function requireNativeAckDiagnostic(environment: NodeJS.ProcessEnv, argv: readonly string[]) {
  need(argv.length === 2 && environment.ASB_RUN_NATIVE_CONTROLLER_ACK_DIAGNOSTIC === "1");
  need(environment.ASB_RUN_APPROVED_NATIVE_ACK_CHECK === undefined || environment.ASB_RUN_APPROVED_NATIVE_ACK_CHECK === "1");
}

/** Direct preparation bypasses the supervisor that normally supplies these
 * private boot fields. Never inherit their values from the parent process. */
export function nativeAckDiagnosticEnvironment(base: NodeJS.ProcessEnv, root: string): Readonly<NodeJS.ProcessEnv> {
  const environment = publicModelHostEnvironment(base, root, 43111);
  delete environment.ASB_HEADLESS_TRAINING_TEST_INPUT;
  delete environment.ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION;
  environment.PYTHON_RUNTIME_STARTUP_PROOF = randomBytes(32).toString("hex");
  environment.PYTHON_RUNTIME_AUTH_TOKEN = randomBytes(32).toString("hex");
  return Object.freeze(environment);
}

/** Capture the exact original facade before any wait. There is no resume capability. */
export async function observePausedController(raw: OriginalController): Promise<Readonly<ControllerObservation>> {
  need(!!raw && typeof raw === "object" && !types.isProxy(raw));
  const methods = readStrictPassiveRecord(raw, ["prepare", "assertCurrent", "retireOriginal"]);
  need(Object.keys(methods).length === 3 && Object.values(methods).every(value => typeof value === "function" && !types.isProxy(value)));
  const prepare = (methods.prepare as Function).bind(raw), current = (methods.assertCurrent as Function).bind(raw),
    retire = (methods.retireOriginal as Function).bind(raw);
  const result: ControllerObservation = {stage: "preparation", suspendedObserved: false, originalRetirementConfirmed: false, errorKind: null};
  try {await prepare(); need(current() === undefined); result.suspendedObserved = true;}
  catch (error) {result.errorKind = kind(error);}
  finally {
    try {
      result.originalRetirementConfirmed = await retire() === true;
      if (!result.originalRetirementConfirmed && result.errorKind === null) {result.stage = "retirement"; result.errorKind = "Error";}
    } catch (error) {if (result.errorKind === null) {result.stage = "retirement"; result.errorKind = kind(error);}}
  }
  if (result.suspendedObserved && result.originalRetirementConfirmed && result.errorKind === null) result.stage = "complete";
  return Object.freeze(result);
}

export interface NativeAckDiagnosticObservation extends ControllerObservation {
  readonly schema_version: "native-controller-ack-observation-v1";
  readonly status: "passed" | "failed";
  readonly freshRootRemoved: boolean;
  readonly applicationResumed: false;
  readonly modelLoaded: false;
}

export function checkedNativeAckObservation(raw: unknown): Readonly<NativeAckDiagnosticObservation> {
  need(!!raw && typeof raw === "object" && !types.isProxy(raw));
  const keys = ["schema_version", "status", "stage", "suspendedObserved", "originalRetirementConfirmed", "errorKind",
    "freshRootRemoved", "applicationResumed", "modelLoaded"];
  const row = readStrictPassiveRecord(raw, keys); need(Object.keys(row).length === keys.length);
  need(row.schema_version === "native-controller-ack-observation-v1" && ["passed", "failed"].includes(row.status as string));
  need(["preparation", "retirement", "cleanup", "complete"].includes(row.stage as string));
  need(["suspendedObserved", "originalRetirementConfirmed", "freshRootRemoved"].every(key => typeof row[key] === "boolean"));
  need(row.applicationResumed === false && row.modelLoaded === false &&
    (row.errorKind === null || ["Error", "TypeError", "RangeError"].includes(row.errorKind as string)));
  need(row.freshRootRemoved !== true || row.originalRetirementConfirmed === true);
  if (row.status === "passed") need(row.stage === "complete" && row.suspendedObserved === true &&
    row.originalRetirementConfirmed === true && row.freshRootRemoved === true && row.errorKind === null);
  else need(row.stage !== "complete" && row.errorKind !== null);
  return Object.freeze({...row}) as unknown as Readonly<NativeAckDiagnosticObservation>;
}

async function plainDirectory(name: string) {
  need(path.isAbsolute(name) && path.resolve(name) === name && !/^[\\/]{2}|[\x00-\x1f\x7f]/.test(name));
  const row = await lstat(name, {bigint: true});
  need(row.isDirectory() && !row.isSymbolicLink() && await realpath(name) === name); return row;
}
async function boundedFile(name: string, maximum: number) {
  const before = await lstat(name, {bigint: true});
  need(before.isFile() && !before.isSymbolicLink() && before.nlink === 1n && before.size > 0n && before.size <= BigInt(maximum) && await realpath(name) === name);
  const handle = await open(name, "r"), buffer = Buffer.alloc(maximum + 1); let total = 0;
  const same = (row: typeof before) => ["dev", "ino", "size", "mtimeNs", "ctimeNs", "nlink"].every(key =>
    row[key as keyof typeof row] === before[key as keyof typeof before]);
  try {
    need(same(await handle.stat({bigint: true})));
    for (;;) {
      const read = await handle.read(buffer, total, buffer.length - total, total); total += read.bytesRead;
      need(total <= maximum); if (!read.bytesRead) break;
    }
    need(BigInt(total) === before.size && same(await handle.stat({bigint: true})) && same(await lstat(name, {bigint: true})));
    return buffer.subarray(0, total);
  } finally {await handle.close();}
}
async function writeNew(name: string, value: unknown) {
  const bytes = Buffer.from(JSON.stringify(value) + "\n"); need(bytes.length <= 4096);
  const handle = await open(name, "wx", 0o600);
  try {await handle.writeFile(bytes); await handle.sync();} finally {await handle.close();}
  return bytes;
}

/** A bounded developer audit namespace. Unknown runs retain exclusive admission. */
export async function prepareNativeAckRecords(repository: string) {
  await plainDirectory(repository);
  const parent = path.join(repository, ".local-codex"); await plainDirectory(parent);
  const directory = path.join(parent, directoryName);
  try {await mkdir(directory);} catch (error) {need(!!error && typeof error === "object" && "code" in error && error.code === "EEXIST");}
  const identity = await plainDirectory(directory), entries = await readdir(directory);
  need(entries.length <= 60 && entries.every(name => /^[a-f0-9]{32}\.(?:started|result)\.json$/.test(name)));
  const starts = entries.filter(name => name.endsWith(".started.json"));
  need(entries.length === starts.length * 2);
  for (const name of starts) {
    const begun = JSON.parse((await boundedFile(path.join(directory, name), 4096)).toString("utf8"));
    const start = readStrictPassiveRecord(begun, ["schema_version", "runId", "limits"]);
    need(Object.keys(start).length === 3 && start.schema_version === "native-controller-ack-start-v1" && start.runId === name.slice(0, 32));
    const limits = readStrictPassiveRecord(start.limits, Object.keys(NATIVE_ACK_DIAGNOSTIC_LIMITS));
    need(Object.keys(limits).length === Object.keys(NATIVE_ACK_DIAGNOSTIC_LIMITS).length &&
      Object.entries(NATIVE_ACK_DIAGNOSTIC_LIMITS).every(([key, value]) => limits[key] === value));
    const resultName = name.replace(".started.json", ".result.json"); need(entries.includes(resultName));
    const result = checkedNativeAckObservation(JSON.parse((await boundedFile(path.join(directory, resultName), 4096)).toString("utf8")));
    need(result.originalRetirementConfirmed && result.freshRootRemoved);
  }
  const runId = randomUUID().replace(/-/g, ""), active = path.join(directory, "active.json");
  const marker = {schema_version: "native-controller-ack-start-v1", runId, limits: NATIVE_ACK_DIAGNOSTIC_LIMITS};
  const bytes = await writeNew(active, marker), activeIdentity = await lstat(active, {bigint: true});
  await writeNew(path.join(directory, runId + ".started.json"), marker);
  let recorded = false;
  return Object.freeze({async finish(raw: unknown) {
    need(!recorded); const result = checkedNativeAckObservation(raw);
    const current = await plainDirectory(directory); need(current.dev === identity.dev && current.ino === identity.ino);
    recorded = true; await writeNew(path.join(directory, runId + ".result.json"), result);
    if (result.originalRetirementConfirmed && result.freshRootRemoved) {
      const currentMarker = await lstat(active, {bigint: true});
      need(currentMarker.dev === activeIdentity.dev && currentMarker.ino === activeIdentity.ino && (await boundedFile(active, 4096)).equals(bytes));
      await unlink(active);
    }
    return result;
  }});
}

/** The user approved one fresh check while the known old failure stays unknown.
 * Keep its active marker intact. The new start marker is NEVER deleted/rearmed. */
export async function prepareApprovedNativeAckRecords(repository: string) {
  await plainDirectory(repository); await plainDirectory(path.join(repository, ".local-codex"));
  const directory = path.join(repository, ".local-codex", directoryName), identity = await plainDirectory(directory);
  const prior = NATIVE_ACK_APPROVED_PREDECESSOR;
  const expected = new Map([["active.json", prior.startSha256], [prior.runId + ".started.json", prior.startSha256],
    [prior.runId + ".result.json", prior.resultSha256]]);
  const startedName = "approved-check-1.started.json", resultName = "approved-check-1.result.json";
  const sameDirectory = async () => {
    const current = await plainDirectory(directory); need(current.dev === identity.dev && current.ino === identity.ino);
  };
  const checkPrior = async (extra: readonly string[]) => {
    await sameDirectory(); const entries = await readdir(directory), allowed = new Set([...expected.keys(), ...extra]);
    need(entries.length === allowed.size && entries.every(name => allowed.has(name)));
    for (const [name, sha] of expected) need(createHash("sha256").update(await boundedFile(path.join(directory, name), 4096)).digest("hex") === sha);
    await sameDirectory();
  };
  await checkPrior([]);
  const start = path.join(directory, startedName), bytes = await writeNew(start, {
    schema_version: "native-controller-approved-check-start-v1", runId: randomUUID().replace(/-/g, ""),
    authorityRef: "user-approved-one-guarded-launcher-only-check-20261129", priorReceiptDigest: prior.receiptDigest,
    limits: NATIVE_ACK_DIAGNOSTIC_LIMITS,
  });
  const startIdentity = await lstat(start, {bigint: true});
  await checkPrior([startedName]);
  let recorded = false;
  return Object.freeze({async finish(raw: unknown) {
    need(!recorded); const result = checkedNativeAckObservation(raw); recorded = true;
    await checkPrior([startedName]);
    const current = await lstat(start, {bigint: true});
    need(current.dev === startIdentity.dev && current.ino === startIdentity.ino && (await boundedFile(start, 4096)).equals(bytes));
    await writeNew(path.join(directory, resultName), result);
    // Retain BOTH old admission and the new consumed marker, even on success.
    return result;
  }});
}

async function main() {
  requireNativeAckDiagnostic(process.env, process.argv); need(process.platform === "win32" && process.arch === "x64");
  const repository = await realpath(path.resolve(".")), command = process.env.ASB_HEADLESS_TRAINING_TEST_PYTHON;
  need(typeof command === "string" && path.isAbsolute(command) &&
    createHash("sha256").update(await boundedFile(command, 1024 * 1024)).digest("hex") === QUALIFIED_TRAINING_PYTHON_SHA256);
  const resources = await composeHeadlessTrainingResources({rootDirectory: repository,
    settings: {async readValues() {return [{key: keys.memoryMiB, configured: true, value: 2048},
      {key: keys.durationMinutes, configured: true, value: 1}, {key: keys.modelCopyMiB, configured: true, value: 8},
      {key: keys.resultMiB, configured: true, value: 8}];}}})();
  need(!!resources && Object.entries(NATIVE_ACK_DIAGNOSTIC_LIMITS).every(([key, value]) =>
    resources.workerProfile[key as keyof typeof resources.workerProfile] === value));
  const boundary = await publicModelHostTemporaryParent(process.env.LOCALAPPDATA);
  const records = process.env.ASB_RUN_APPROVED_NATIVE_ACK_CHECK === "1" ?
    await prepareApprovedNativeAckRecords(repository) : await prepareNativeAckRecords(repository);
  let root: string | undefined, identity: BigIntStats | undefined, owner: ManagedOriginalPythonWorker | undefined;
  let observation: Readonly<ControllerObservation> | undefined, freshRootRemoved = false;
  try {
    root = await realpath(await mkdtemp(path.join(boundary, "aisb-native-ack-"))); identity = await lstat(root, {bigint: true});
    const environment = nativeAckDiagnosticEnvironment(process.env, root);
    owner = createWindowsOriginalWorkerLaunch({command, cwd: await realpath(path.resolve("modules/adapters/runtime/python/worker")),
      environment, profile: resources.workerProfile, assertHostCurrent() {}});
    // The private original owner has a resume method. The diagnostic receives
    // only these captured methods and never exposes or calls that capability.
    const facade = Object.freeze({prepare: owner.prepare.bind(owner), assertCurrent: owner.assertCurrent.bind(owner),
      retireOriginal: owner.retireOriginal.bind(owner)});
    observation = await observePausedController(facade);
  } catch (error) {
    let retired = false; try {retired = await owner?.retireOriginal() === true;} catch { /* Unknown remains retained. */ }
    observation = {stage: "preparation", suspendedObserved: false, originalRetirementConfirmed: retired, errorKind: kind(error)};
  }
  if (observation.originalRetirementConfirmed && root && identity) {
    try {
      const current = await plainDirectory(root); need(current.dev === identity.dev && current.ino === identity.ino && path.dirname(root) === boundary);
      await rmdir(root); freshRootRemoved = true; // Empty, original fresh root only. Never recursive deletion.
    } catch {observation = {...observation, stage: observation.errorKind === null ? "cleanup" : observation.stage, errorKind: observation.errorKind ?? "Error"};}
  }
  const passed = observation.stage === "complete" && freshRootRemoved;
  const result = await records.finish({schema_version: "native-controller-ack-observation-v1", ...observation,
    status: passed ? "passed" : "failed", freshRootRemoved, applicationResumed: false, modelLoaded: false});
  process.stdout.write(JSON.stringify(result) + "\n"); if (!passed) process.exitCode = 1;
}
if (require.main === module) void main().catch(() => {
  process.stderr.write('{"status":"unconfirmed","code":"native-controller-ack.unqualified","applicationResumed":false,"modelLoaded":false}\n');
  process.exitCode = 1;
});
