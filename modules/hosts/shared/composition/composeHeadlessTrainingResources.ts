import {statfs} from "node:fs/promises";
import {totalmem} from "node:os";
import path from "node:path";
import {types} from "node:util";
import type {ApplicationSettingsPort} from "../../../application/ports/settings";
import type {createPythonRuntimeAdapterFoundation} from "../../../adapters/runtime/python";
import {HEADLESS_TRAINING_RESOURCE_SETTING_KEYS} from "../../../contracts/settings";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {captureHeadlessTrainingMethod, copyHeadlessTrainingPlanInput} from "./headlessTrainingPlanInputs";
import {resolveHeadlessTrainingResourcePolicy, type HeadlessTrainingResourcePolicy} from "./resolveHeadlessTrainingResourcePolicy";

export type HeadlessTrainingWorkerProfile = NonNullable<Parameters<typeof createPythonRuntimeAdapterFoundation>[0]["supervisor"]["boundedLocalWorkerResourceProfile"]>;
export interface HeadlessTrainingResources {
  readonly policy: HeadlessTrainingResourcePolicy;
  readonly workerProfile: HeadlessTrainingWorkerProfile;
}

async function observeResources(rootDirectory: string) {
  const constrained = process.constrainedMemory();
  const totalMemoryBytes = constrained > 0 ? Math.min(totalmem(), constrained) : totalmem();
  const disk = await statfs(rootDirectory, {bigint: true});
  const bytes = disk.bavail * disk.bsize;
  if (bytes < 0n || bytes > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("Unavailable resource observation.");
  return {totalMemoryBytes, availableDiskBytes: Number(bytes)};
}

/** One host-lifetime snapshot. Reads only four non-secret settings and resource
 * counters; it creates no directory, worker, model, approval or task. A failed
 * original observation remains unavailable until a new app lifetime. */
export function composeHeadlessTrainingResources(options: {
  readonly settings: Pick<ApplicationSettingsPort, "readValues">;
  readonly rootDirectory: string;
  readonly observe?: () => Promise<{readonly totalMemoryBytes: number; readonly availableDiskBytes: number}>;
}): () => Promise<HeadlessTrainingResources | undefined> {
  let initialize: (() => Promise<HeadlessTrainingResources | undefined>) | undefined;
  try {
    if (!options || types.isProxy(options)) throw Error();
    const row = readStrictPassiveRecord(options, ["settings", "rootDirectory", "observe"]);
    const readValues = captureHeadlessTrainingMethod<ApplicationSettingsPort["readValues"]>(row.settings, "readValues");
    const rootDirectory = row.rootDirectory;
    if (!readValues || typeof rootDirectory !== "string" || !path.isAbsolute(rootDirectory) ||
        path.resolve(rootDirectory) !== rootDirectory || path.parse(rootDirectory).root === rootDirectory ||
        /^[\\/]{2}|[\x00-\x1f\x7f]/.test(rootDirectory)) throw Error();
    const observe = row.observe === undefined ? () => observeResources(rootDirectory)
      : captureHeadlessTrainingMethod<NonNullable<typeof options.observe>>(options, "observe");
    if (!observe) throw Error();
    initialize = async () => {
      // Snapshot each reply as it settles, before the other operation can wait.
      const [settings, resources] = await Promise.all([
        Promise.resolve().then(() => readValues({keys: [...HEADLESS_TRAINING_RESOURCE_SETTING_KEYS]})).then(copyHeadlessTrainingPlanInput),
        Promise.resolve().then(observe).then(copyHeadlessTrainingPlanInput),
      ]);
      const resolved = resolveHeadlessTrainingResourcePolicy({settings, resources});
      if (resolved.kind !== "ready") return;
      const policy = resolved.policy;
      const workerProfile: HeadlessTrainingWorkerProfile = Object.freeze({schema: "windows-original-worker-job-v1",
        profileId: "headless-training-" + policy.policyDigest.slice(7, 39), processMemoryBytes: policy.memoryBytes,
        jobMemoryBytes: policy.memoryBytes, maximumActiveProcesses: 4,
        // This is a complete original-controller acknowledgement deadline,
        // including cold Python/Windows setup, not a polling interval. Keep it
        // within the native validator's existing five-second ceiling.
        maximumDurationMs: policy.maximumDurationSeconds * 1000, observationMs: 5_000});
      return Object.freeze({policy, workerProfile});
    };
  } catch { /* Invalid trusted configuration grants no training capability. */ }
  let pending: Promise<HeadlessTrainingResources | undefined> | undefined;
  return () => pending ??= Promise.resolve().then(() => initialize?.()).catch(() => undefined);
}
