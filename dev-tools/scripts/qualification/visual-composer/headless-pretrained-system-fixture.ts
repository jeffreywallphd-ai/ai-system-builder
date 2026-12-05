/** Input-only fixture for the approved existing Qwen weights. No model is loaded. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {lstatSync, realpathSync} from "node:fs";
import path from "node:path";
import {types} from "node:util";
import {inspectTrainingInputs} from "./training-host-fixture";
import {TRAINING_PYTHON_RELATIVE} from "./training-host-launch-plan.mjs";

export const PRETRAINED_SYSTEM_MODEL_RECORD = "model_qualification_pretrained_system";
export const PRETRAINED_SYSTEM_MODEL_ID = "Qwen/Qwen2.5-0.5B-Instruct";
export const PRETRAINED_SYSTEM_ACQUISITION_KEY = "VISUAL_COMPOSER_PRETRAINED_SYSTEM_MODEL_ACQUISITION";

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
  assert.equal(profile, path.join(prefix, key, "desktop/headless-model-reveal"));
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
