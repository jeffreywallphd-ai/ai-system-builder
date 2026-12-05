/** Input-only fixture for the approved existing Qwen weights. No model is loaded. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {constants, createReadStream, lstatSync, realpathSync, readdirSync, type Stats} from "node:fs";
import {copyFile, mkdir, rm, statfs, writeFile} from "node:fs/promises";
import path from "node:path";
import {types} from "node:util";
import {inspectTrainingInputs} from "./training-host-fixture";
import {TRAINING_PYTHON_RELATIVE} from "./training-host-launch-plan.mjs";

export const PRETRAINED_SYSTEM_MODEL_RECORD = "model_qualification_pretrained_system";
export const PRETRAINED_SYSTEM_MODEL_ID = "Qwen/Qwen2.5-0.5B-Instruct";
export const PRETRAINED_SYSTEM_ACQUISITION_KEY = "VISUAL_COMPOSER_PRETRAINED_SYSTEM_MODEL_ACQUISITION";
/** Diagnostics only: original bounded stdout events, never raw logs or a pass. */
export function readPretrainedRuntimeDiagnostics(reply: unknown) {
  const own = (value: unknown, key: string): unknown => {
    if (!value || typeof value !== "object" || types.isProxy(value)) return undefined;
    const field = Object.getOwnPropertyDescriptor(value, key);
    return field && "value" in field ? field.value : undefined;
  };
  const value = own(reply, "value"), logs = own(value, "logs"), supervisor = own(value, "supervisorStatus");
  const classes = ["GenerationInsufficientResourcesError", "GenerationModelDownloadIncompleteError", "GenerationModelLoadError",
    "GenerationRuntimeDependencyError", "GenerationModelDownloadInvalidError", "MemoryError", "RuntimeError", "OSError",
    "ValueError", "ImportError", "ModuleNotFoundError", "HFValidationError", "LocalEntryNotFoundError", "OfflineModeIsEnabled", "TypeError"];
  const codes = ["task_failed", "generation_insufficient_resources", "model_download_interrupted", "model_download_invalid_snapshot", "model_download_revision_mismatch"];
  const events: {error_code: string; error_class: string; stage: string; task_type: "conversation-text-generation" | "unknown"}[] = [];
  let observedLogs = 0;
  const length = own(logs, "length");
  if (Array.isArray(logs) && !types.isProxy(logs) && typeof length === "number" && length <= 200) {
    for (let index = 0; index < length; index++) {
      const message = own(own(logs, String(index)), "message");
      if (typeof message !== "string" || message.length > 8192) continue;
      const prefix = ["Python runtime stdout: ", "Python runtime stderr: "].find(value => message.startsWith(value));
      if (!prefix) continue;
      observedLogs++;
      for (const line of message.slice(prefix.length).split(/\r?\n/).slice(0, 8)) {
        // Original supervisor redaction drops taskType. Never invent task
        // attribution from a summary, even in this fresh single-turn fixture.
        const summary = /^(stdout|stderr):runtime\.task\.failed(?::([A-Za-z][A-Za-z0-9_.-]{0,63}))?(?::stage=(normalization|chunking|generation|split))?(?::code=([a-z][a-z0-9_]{0,95}))?$/.exec(line);
        let code: unknown, kind: unknown, stage: unknown;
        let taskType: "conversation-text-generation" | "unknown" = "unknown";
        if (summary) {
          if (prefix !== `Python runtime ${summary[1]}: `) continue;
          [, , kind, stage, code] = summary;
        } else {
          let event: unknown; try {event = JSON.parse(line);} catch {continue;}
          if (own(event, "event") !== "runtime.task.failed" || own(event, "taskType") !== "conversation-text-generation") continue;
          code = own(event, "errorCode"); kind = own(event, "diagnosticClass"); stage = own(event, "stage");
          taskType = "conversation-text-generation";
        }
        const safe = {error_code: typeof code === "string" && codes.includes(code) ? code : "other",
          error_class: typeof kind === "string" && classes.includes(kind) ? kind : "other",
          stage: typeof stage === "string" && ["normalization", "chunking", "generation", "split"].includes(stage) ? stage : "unknown",
          task_type: taskType};
        if (events.length < 8 && !events.some(old => JSON.stringify(old) === JSON.stringify(safe))) events.push(safe);
      }
    }
  }
  const available = own(own(value, "generationCapacity"), "availableSystemMemoryBytes");
  return {schema_version: "desktop-model-runtime-diagnostic-v1", status_read_ok: own(reply, "ok") === true,
    healthy: own(value, "healthy") === true,
    supervisor_status: typeof supervisor === "string" && ["stopped", "starting", "ready", "failed"].includes(supervisor) ? supervisor : "unknown",
    observed_log_entries: observedLogs, failures: events,
    available_memory_bytes: typeof available === "number" && Number.isSafeInteger(available) && available >= 0 && available <= 1024 ** 5 ? available : null};
}
export const PRETRAINED_SYSTEM_REVISION = "7ae557604adf67be50417f59c2c2f167def9a775";
// Same already-approved files as the original input inspector. No fetch or
// caller-selected supplier/pins enter the installed-host entry.
export const PRETRAINED_SYSTEM_FILES = Object.freeze({
  "config.json": [659, "18e18afcaccafade98daf13a54092927904649e1dd4eba8299ab717d5d94ff45"],
  "generation_config.json": [242, "e558847a8b4402616f1273797b015104dc266fe4b520056fca88823ba8f8ebe6"],
  "tokenizer_config.json": [7305, "5b5d4f65d0acd3b2d56a35b56d374a36cbc1c8fa5cf3b3febbbfabf22f359583"],
  "tokenizer.json": [7031645, "c0382117ea329cdf097041132f6d735924b697924d6f6fc3945713e96ce87539"],
  "vocab.json": [2776833, "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910"],
  "merges.txt": [1671839, "599bab54075088774b1733fde865d5bd747cbcc7a547c5bc12610e874e26f5e3"],
  "LICENSE": [11343, "832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e"],
  "model.safetensors": [988097824, "fdf756fa7fcbe7404d5c60e26bff1a0c8b8aa1f72ced49e7dd0210fe288fb7fe"],
} satisfies Record<string, readonly [number, string]>);
for (const entry of Object.values(PRETRAINED_SYSTEM_FILES)) Object.freeze(entry);

export function pretrainedSystemSnapshot(profile: string) {
  return path.join(profile, "unused-model-cache/models--Qwen--Qwen2.5-0.5B-Instruct/snapshots", PRETRAINED_SYSTEM_REVISION);
}

/** Ordinary Python file IO must not depend on machine-wide long-path settings. */
export function requirePretrainedSystemPythonPaths(profile: string) {
  const snapshot = pretrainedSystemSnapshot(profile);
  assert.ok(snapshot.length <= 247 && Object.keys(PRETRAINED_SYSTEM_FILES).every(name => path.join(snapshot, name).length <= 259),
    "The fixed pretrained System fixture needs a shorter checkout path.");
}

const sameIdentity = (a: Stats, b: Stats) =>
  a.dev === b.dev && a.ino === b.ino;
function physicalDirectory(directory: string) {
  const value = lstatSync(directory);
  assert.ok(value.isDirectory() && !value.isSymbolicLink() && realpathSync(directory) === directory);
  return value;
}
async function verifiedFile(file: string, bytes: number, sha: string) {
  const before = lstatSync(file);
  assert.ok(before.isFile() && !before.isSymbolicLink() && before.nlink === 1 && before.size === bytes && realpathSync(file) === file);
  const hash = createHash("sha256"); let observed = 0;
  for await (const block of createReadStream(file, {highWaterMark: 1024 ** 2})) {
    observed += block.length; assert.ok(observed <= bytes); hash.update(block);
  }
  const after = lstatSync(file);
  assert.ok(sameIdentity(before, after) && before.mtimeMs === after.mtimeMs && after.nlink === 1 && after.size === bytes);
  assert.equal(observed, bytes); assert.equal(hash.digest("hex"), sha); return after;
}

type CacheApp = {process(): {pid?: number}; evaluate<R>(fn: (electron: {app: {getPath(name: "userData"): string}}) => R): Promise<R>};
type Shutdown = {status: string; mainPid?: number; launchedPid?: number; mainExitCode?: number; willQuitAcknowledged: boolean;
  physicalWorkersObserved: number; physicalWorkersNativeObserved: number; physicalWorkersPidAbsenceObserved: number;
  physicalWorkersAlive: number | null; failures: number};

/** Lower-level file-operation seam for synthetic unit files only. It supplies
 * no model qualification. The real entry below always selects fixed pins and
 * the original source inspector, never environment-selected files or hashes. */
export async function stageVerifiedPretrainedCache(root: string, profile: string, run: unknown, source: string,
  files: Readonly<Record<string, readonly [number, string]>>, reverifySource: () => void) {
  requirePretrainedSystemProfile(root, profile, run);
  const names = Object.keys(files).sort(); assert.deepEqual(names, Object.keys(PRETRAINED_SYSTEM_FILES).sort());
  let total = 0;
  for (const [bytes, hash] of Object.values(files)) {
    assert.ok(Number.isSafeInteger(bytes) && bytes > 0 && /^[a-f0-9]{64}$/.test(hash)); total += bytes;
    assert.ok(total <= 1024 ** 3);
  }
  const relativeSource = path.relative(root, source);
  assert.ok(path.isAbsolute(source) && relativeSource && !relativeSource.startsWith("..") && !path.isAbsolute(relativeSource));
  let current = root;
  for (const part of path.relative(root, source).split(path.sep)) {current = path.join(current, part); physicalDirectory(current);}
  reverifySource();
  const capacity = await statfs(root, {bigint: true});
  assert.ok(capacity.bavail * capacity.bsize >= BigInt(total + 128 * 1024 ** 2));
  const cache = path.join(profile, "unused-model-cache"), snapshot = pretrainedSystemSnapshot(profile);
  const repository = path.dirname(path.dirname(snapshot)), refs = path.join(repository, "refs"), snapshots = path.dirname(snapshot);
  const directories = [root, profile, cache];
  const identities = new Map(directories.map(directory => [directory, physicalDirectory(directory)]));
  for (const directory of [repository, refs, snapshots, snapshot]) {
    await mkdir(directory); identities.set(directory, physicalDirectory(directory));
  }
  const copied = new Map<string, Stats>();
  for (const name of names) {
    const [bytes, sha] = files[name]!;
    await verifiedFile(path.join(source, name), bytes, sha);
    const destination = path.join(snapshot, name);
    await copyFile(path.join(source, name), destination, constants.COPYFILE_EXCL);
    copied.set(destination, await verifiedFile(destination, bytes, sha));
  }
  const main = path.join(refs, "main"), mainHash = createHash("sha256").update(PRETRAINED_SYSTEM_REVISION).digest("hex");
  await writeFile(main, PRETRAINED_SYSTEM_REVISION, {flag: "wx"}); copied.set(main, await verifiedFile(main, 40, mainHash));
  reverifySource();
  const verify = async () => {
    requirePretrainedSystemProfile(root, profile, run);
    for (const [directory, identity] of identities) assert.ok(sameIdentity(identity, physicalDirectory(directory)));
    for (const [directory, expected] of [[repository, ["refs", "snapshots"]], [refs, ["main"]],
      [snapshots, [PRETRAINED_SYSTEM_REVISION]], [snapshot, names]] as const)
      assert.deepEqual(readdirSync(directory).sort(), [...expected].sort());
    for (const name of names) {
      const file = path.join(snapshot, name), [bytes, sha] = files[name]!;
      assert.ok(sameIdentity(copied.get(file)!, await verifiedFile(file, bytes, sha)));
    }
    assert.ok(sameIdentity(copied.get(main)!, await verifiedFile(main, 40, mainHash)));
    reverifySource();
  };
  await verify(); let bound = false;
  return {snapshot, verify, async bindOriginalApp(app: CacheApp) {
    assert.equal(bound, false); bound = true;
    const launcher = app.process().pid;
    const identity = await app.evaluate(({app}) => ({pid: process.pid, parentPid: process.ppid, profile: app.getPath("userData")}));
    assert.equal(identity.profile, profile);
    assert.ok(Number.isInteger(launcher) && Number(launcher) > 0 && (identity.pid === launcher || identity.parentPid === launcher));
    let attempted = false;
    return async (proof: Shutdown) => {
      assert.equal(attempted, false); attempted = true;
      assert.equal(proof.status, "passed"); assert.equal(proof.mainPid, identity.pid); assert.equal(proof.launchedPid, launcher);
      assert.equal(proof.mainExitCode, 0); assert.equal(proof.willQuitAcknowledged, true); assert.equal(proof.failures, 0);
      assert.ok(Number.isInteger(proof.physicalWorkersObserved) && proof.physicalWorkersObserved >= 1 && proof.physicalWorkersObserved <= 4);
      assert.equal(proof.physicalWorkersNativeObserved, proof.physicalWorkersObserved);
      assert.equal(proof.physicalWorkersPidAbsenceObserved, 0); assert.equal(proof.physicalWorkersAlive, 0);
      await verify();
      // Only this exact new, verified input tree is owned. Other cache entries,
      // borrowed weights, audits and retained profiles are never adopted.
      assert.equal(path.dirname(repository), cache);
      assert.ok(repository.startsWith(root + path.sep));
      await rm(repository, {recursive: true}); assert.equal(lstatSync(repository, {throwIfNoEntry: false}), undefined);
    };
  }};
}

export async function installPretrainedSystemCache(root: string, profile: string, environment: NodeJS.ProcessEnv) {
  requirePretrainedSystemPythonPaths(profile);
  const input = inspectPretrainedSystemInput(environment);
  return stageVerifiedPretrainedCache(root, profile, environment.VISUAL_COMPOSER_QUALIFICATION_RUN_ID,
    path.join(root, input.modelRelativeDirectory), PRETRAINED_SYSTEM_FILES, () => {inspectPretrainedSystemInput(environment);});
}

export function pretrainedSystemAcquisition(environment: unknown): string {
  assert.ok(environment && typeof environment === "object" && !types.isProxy(environment) && !Array.isArray(environment));
  const selected = Object.getOwnPropertyDescriptor(environment, PRETRAINED_SYSTEM_ACQUISITION_KEY);
  assert.ok(selected && "value" in selected && typeof selected.value === "string");
  assert.match(selected.value, /^\.local-codex\/model-qualification\/qwen-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/acquisition\.json$/);
  return selected.value;
}

/** The shipped entry always uses the original pinned, streaming input inspector.
 * The injectable reader is a unit seam, not a product or CLI input. */
export function inspectPretrainedSystemInput(environment: NodeJS.ProcessEnv,
  inspect = inspectTrainingInputs) {
  const acquisition = pretrainedSystemAcquisition(environment);
  const original = pretrainedSystemProcessEnvironment(environment);
  const value = inspect({...original, VISUAL_COMPOSER_TRAINING_MODEL_ACQUISITION: acquisition});
  assert.equal(value.profile, "approved-qwen05"); assert.equal(value.provider, "huggingface");
  assert.equal(value.modelId, PRETRAINED_SYSTEM_MODEL_ID);
  assert.equal(value.modelRelativeDirectory, path.posix.dirname(acquisition));
  return Object.freeze({...value});
}

/** Minimal environment for read-only prerequisite probes; no provider keys. */
export function pretrainedSystemProcessEnvironment(environment: NodeJS.ProcessEnv) {
  assert.ok(environment && typeof environment === "object" && !types.isProxy(environment) && !Array.isArray(environment));
  const original: NodeJS.ProcessEnv = {};
  const allowed = new Set(["SYSTEMROOT", "WINDIR", "PATH", "PATHEXT", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "PROGRAMDATA", "TEMP", "TMP",
    "CUDA_VISIBLE_DEVICES", "HIP_VISIBLE_DEVICES", "OMP_NUM_THREADS", "MKL_NUM_THREADS"]);
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(environment))) {
    if (!allowed.has(key.toUpperCase())) continue;
    assert.ok("value" in descriptor && typeof descriptor.value === "string" && descriptor.value.length <= 32768);
    original[key] = descriptor.value;
  }
  return original;
}

export function requirePretrainedSystemProfile(root: string, profile: string, runId: unknown) {
  assert.equal(realpathSync(root), root); assert.ok(lstatSync(root).isDirectory());
  assert.ok(typeof runId === "string" && /^[a-z0-9-]{20,80}$/.test(runId));
  const prefix = path.join(root, "artifacts/qualification/visual-composer/d");
  const key = createHash("sha256").update(runId).digest("hex").slice(0, 16);
  assert.equal(profile, path.join(prefix, key, "desktop/p"));
  let current = root;
  for (const segment of path.relative(root, profile).split(path.sep)) {
    current = path.join(current, segment); const value = lstatSync(current);
    assert.ok(value.isDirectory() && !value.isSymbolicLink() && realpathSync(current) === current);
  }
  return profile;
}

/** The input seed is a separate Node process. Bind it to the exact launcher run
 * explicitly; the app's minimal OS environment intentionally omits host flags. */
export function pretrainedSystemSeedEnvironment(runtime: NodeJS.ProcessEnv, runId: unknown, workspaceId: string): Readonly<NodeJS.ProcessEnv> {
  assert.ok(typeof runId === "string" && /^[a-z0-9-]{20,80}$/.test(runId));
  assert.ok(typeof workspaceId === "string" && workspaceId.length > 0 && workspaceId.length <= 200);
  return Object.freeze({...runtime, ELECTRON_RUN_AS_NODE: "1", AISB_QUALIFICATION_WORKSPACE: workspaceId,
    VISUAL_COMPOSER_QUALIFICATION_RUN_ID: runId});
}

/** Reuse the original offline worker wrapper and its launch-bound owner record.
 * There is no provider substitution, inference mock, installation or training. */
export function pretrainedSystemRuntimeEnvironment(root: string, environment: NodeJS.ProcessEnv) {
  assert.ok(path.isAbsolute(root) && path.resolve(root) === root && path.parse(root).root !== root && !/^[\\/]{2}|[\x00-\x1f]/.test(root));
  const acquisition = pretrainedSystemAcquisition(environment);
  const worker = path.join(root, "out/ai-system-builder-win32-x64/resources/worker");
  const wrapper = path.join(root, "dev-tools/scripts/qualification/visual-composer/headless-dataset-runtime-worker.py");
  const relative = path.relative(worker, wrapper).split(path.sep).join("/");
  assert.ok(relative && !path.isAbsolute(relative) && !/[\s"'\x00-\x1f:]/.test(relative));
  assert.equal(path.resolve(worker, relative), wrapper);
  return Object.freeze({NODE_ENV: "test", PYTHON_RUNTIME_COMMAND: path.join(root, TRAINING_PYTHON_RELATIVE),
    PYTHON_RUNTIME_ARGS: `-u ${relative}`, PYTHON_RUNTIME_WORKER_DIR: worker,
    // Restore the original real-worker cold-start budget, replacing the
    // metadata-only Node fixture's shorter setting in the merged environment.
    PYTHON_RUNTIME_STARTUP_TIMEOUT_MS: "60000",
    PYTHON_RUNTIME_QUALIFICATION_SCENARIO: "headless-provided-data",
    AISB_HEADLESS_DATASET_QUALIFICATION: "1", AISB_HEADLESS_SYSTEM_QUALIFICATION: "1",
    HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_DATASETS_OFFLINE: "1", PIP_NO_INDEX: "1",
    PIP_DISABLE_PIP_VERSION_CHECK: "1", PIP_CONFIG_FILE: "NUL",
    OMP_NUM_THREADS: "1", MKL_NUM_THREADS: "1", [PRETRAINED_SYSTEM_ACQUISITION_KEY]: acquisition});
}
