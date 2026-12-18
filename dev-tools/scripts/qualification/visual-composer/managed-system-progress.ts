import fs from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
import {performance} from "node:perf_hooks";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";

export const MANAGED_SYSTEM_SOFT_STOP_MS = 720_000;
export const MANAGED_ASSET_ASSISTANT_SOFT_STOP_MS = 1_080_000;
export const MANAGED_SYSTEM_PROGRESS_BYTES = 32 * 1024;
const FLAGS = ["fixed_data_tests_and_report_cleanup", "original_and_revised_release_sources_preserved",
  "original_data_retained_through_uninstall_and_reinstall", "unsupported_rollback_refused",
  "model_published_and_backend_lifecycle_qualified_without_inference", "window_revocation_preserved_independent_backend_work",
  "browser_closed", "sdk_clients_closed", "original_host_closed", "fresh_database_stopped"] as const;
const fail = () => new Error("Managed System progress is unavailable.");
export interface ManagedSystemProgressFrame {
  schema_version: "managed-system-progress-v1"; source_revision: string; sequence: number; elapsed_ms: number;
  dispatch_stopped: boolean; phases: {stage: string; elapsed_ms: number}[];
  step_response_times_ms: number[]; evidence: Record<string, boolean>; checksum_sha256: string;
}

/** Detect torn writes, including valid JSON assembled from two frames. This is
 * a diagnostic checksum, not authentication or a completion receipt. */
export function decodeManagedSystemProgress(data: string): ManagedSystemProgressFrame | undefined {
  try {
    if (typeof data !== "string" || Buffer.byteLength(data) > MANAGED_SYSTEM_PROGRESS_BYTES) return;
    const row = readStrictPassiveRecord(JSON.parse(data), ["schema_version", "source_revision", "sequence", "elapsed_ms",
      "dispatch_stopped", "phases", "step_response_times_ms", "evidence", "checksum_sha256"]);
    const integer = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
    if (row.schema_version !== "managed-system-progress-v1" || typeof row.source_revision !== "string" ||
        !/^source\.[a-f0-9]{64}$/.test(row.source_revision) || !integer(row.sequence) || row.sequence < 1 ||
        !integer(row.elapsed_ms) || typeof row.dispatch_stopped !== "boolean" || !Array.isArray(row.phases) ||
        row.phases.length < 1 || row.phases.length > 64 || !Array.isArray(row.step_response_times_ms) ||
        row.step_response_times_ms.length > 64 || typeof row.checksum_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.checksum_sha256)) return;
    let previous = 0;
    const phases = row.phases.map(value => {
      const phase = readStrictPassiveRecord(value, ["stage", "elapsed_ms"]);
      if (typeof phase.stage !== "string" || !/^[a-z][a-z0-9.-]{0,79}$/.test(phase.stage) || !integer(phase.elapsed_ms) ||
          phase.elapsed_ms < previous || phase.elapsed_ms > (row.elapsed_ms as number)) throw fail();
      previous = phase.elapsed_ms; return {stage: phase.stage, elapsed_ms: phase.elapsed_ms};
    });
    if (previous !== row.elapsed_ms || row.step_response_times_ms.some(value => !integer(value) || value > 900_000)) return;
    const rawFlags = readStrictPassiveRecord(row.evidence, FLAGS), evidence: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(rawFlags)) {if (typeof value !== "boolean") return; evidence[key] = value;}
    const {checksum_sha256, ...payload} = row;
    if (createHash("sha256").update(JSON.stringify(payload)).digest("hex") !== checksum_sha256) return;
    return {schema_version: "managed-system-progress-v1", source_revision: row.source_revision, sequence: row.sequence,
      elapsed_ms: row.elapsed_ms, dispatch_stopped: row.dispatch_stopped, phases,
      step_response_times_ms: row.step_response_times_ms as number[], evidence, checksum_sha256};
  } catch {return undefined;}
}

export class ManagedSystemProgressBudgetError extends Error {
  readonly code = "qualification.system-time-budget";
  constructor() {super("The System test reserved its remaining time for cleanup."); this.name = "ManagedSystemProgressBudgetError";}
}

function directory(value: string) {
  const stat = fs.lstatSync(value);
  if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(value) !== value) throw fail();
}

/** Private fixed-case evidence, never an application log or permission grant.
 * Alternating fsynced slots preserve the preceding frame if a write is killed. */
export function createManagedSystemProgress(root: string, profile: string, source: string,
  started: number, clock: () => number = () => performance.now(), budget: "standard" | "asset-assistant" = "standard") {
  if (budget !== "standard" && budget !== "asset-assistant") throw fail();
  const dispatchLimit = budget === "asset-assistant" ? MANAGED_ASSET_ASSISTANT_SOFT_STOP_MS : MANAGED_SYSTEM_SOFT_STOP_MS;
  const files: {fd: number; name: string; dev: number; ino: number}[] = [];
  let closed = false, stopped = false, sequence = 0, previousElapsed = 0;
  const phases: {stage: string; elapsed_ms: number}[] = [];
  let times: number[] = [], flags: Record<string, boolean> = {};
  const elapsed = () => {
    try {
      const now: unknown = clock();
      if (types.isPromise(now)) void Promise.prototype.then.call(now, undefined, () => {});
      if (typeof now !== "number" || !Number.isFinite(now) || now < started) throw fail();
      const value = Math.round(now - started);
      if (!Number.isSafeInteger(value) || value < previousElapsed) throw fail();
      previousElapsed = value; return value;
    } catch {throw fail();}
  };
  try {
    if (typeof root !== "string" || typeof profile !== "string" || typeof source !== "string" ||
        !/^source\.[a-f0-9]{64}$/.test(source) || !Number.isFinite(started) || started < 0 ||
        typeof clock !== "function" || types.isProxy(clock) || path.resolve(root) !== root) throw fail();
    const base = path.join(root, "artifacts", "qualification", "visual-composer", "d");
    if (!/^managed-[a-f0-9]{32}$/.test(path.relative(base, profile)) || path.resolve(profile) !== profile) throw fail();
    directory(root); let current = root;
    for (const part of path.relative(root, profile).split(path.sep)) {current = path.join(current, part); directory(current);}
    elapsed();
    for (const slot of [0, 1]) {
      const name = path.join(profile, `managed-system-progress-${slot}.json`), fd = fs.openSync(name, "wx+", 0o600);
      const owned = {fd, name, dev: -1, ino: -1}; files.push(owned);
      const stat = fs.fstatSync(fd); owned.dev = stat.dev; owned.ino = stat.ino;
      if (!stat.isFile() || stat.nlink !== 1) throw fail();
    }
  } catch {
    for (const file of files) {try {fs.closeSync(file.fd);} catch { /* Preserve the creation failure. */ }}
    throw fail();
  }
  function write(stage: string, value: number) {
    if (closed || typeof stage !== "string" || !/^[a-z][a-z0-9.-]{0,79}$/.test(stage)) throw fail();
    if (phases.length === 64) phases.shift();
    phases.push({stage, elapsed_ms: value});
    const next = sequence + 1;
    if (!Number.isSafeInteger(next)) throw fail();
    const payload = {schema_version: "managed-system-progress-v1", source_revision: source,
      sequence: next, elapsed_ms: value, dispatch_stopped: stopped, phases, step_response_times_ms: times, evidence: flags};
    const checksum = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    const data = Buffer.from(JSON.stringify({...payload, checksum_sha256: checksum}) + "\n");
    if (data.length > MANAGED_SYSTEM_PROGRESS_BYTES) throw fail();
    const file = files[sequence % 2]!;
    try {
      const named = fs.lstatSync(file.name), opened = fs.fstatSync(file.fd);
      if (!named.isFile() || named.isSymbolicLink() || named.nlink !== 1 || opened.nlink !== 1 ||
          named.dev !== file.dev || named.ino !== file.ino || opened.dev !== file.dev || opened.ino !== file.ino) throw fail();
      let offset = 0;
      while (offset < data.length) {
        const written = fs.writeSync(file.fd, data, offset, data.length - offset, offset);
        if (written < 1) throw fail(); offset += written;
      }
      fs.ftruncateSync(file.fd, data.length); fs.fsyncSync(file.fd); sequence = next;
    } catch {throw fail();}
  }
  return {
    record(stage: string, rawTimes: readonly number[], rawFlags: Readonly<Record<string, boolean>>) {
      if (closed || types.isProxy(rawTimes) || !Array.isArray(rawTimes) || types.isProxy(rawFlags) ||
          !rawFlags || typeof rawFlags !== "object") throw fail();
      const copied: number[] = [];
      for (let index = Math.max(0, rawTimes.length - 64); index < rawTimes.length; index++) {
        const field = Object.getOwnPropertyDescriptor(rawTimes, String(index));
        if (!field || !("value" in field) || !Number.isSafeInteger(field.value) || field.value < 0 || field.value > 900_000) throw fail();
        copied.push(field.value);
      }
      const observed: Record<string, boolean> = {};
      for (const key of FLAGS) {
        const field = Object.getOwnPropertyDescriptor(rawFlags, key);
        if (!field) continue;
        if (!("value" in field) || typeof field.value !== "boolean") throw fail();
        observed[key] = field.value;
      }
      times = copied; flags = observed; write(stage, elapsed());
    },
    beforeDispatch() {
      if (closed) throw fail();
      if (stopped) throw new ManagedSystemProgressBudgetError();
      const value = elapsed();
      if (value >= dispatchLimit) {
        stopped = true; write("budget-soft-stop", value); throw new ManagedSystemProgressBudgetError();
      }
      return dispatchLimit - value;
    },
    close() {
      if (closed) return; closed = true; let failed = false;
      for (const file of files) {try {fs.closeSync(file.fd);} catch {failed = true;}}
      if (failed) throw fail();
    },
  };
}
