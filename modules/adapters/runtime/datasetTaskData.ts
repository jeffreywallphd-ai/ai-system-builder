/** Fixed Dataset-only passive bounds; no execution, permission or completion authority. */
import {types} from "node:util";
import {isAbsolute} from "node:path";
import {readStrictPassiveRecord} from "../../contracts/shared";
import {DATASET_PREPARATION_OUTPUT_SHAPE_MAX_BYTES} from "../../contracts/runtime";

export const DATASET_TASK_DATA_BYTES = 256 * 1024;
const fail = () => new Error("The original background operation could not be confirmed.");

/** Dataset-only passive capture. Its wire budget includes JSON escaping/syntax. */
export function captureDatasetTaskData<T>(input: T): T {
  let nodes = 0, bytes = 0;
  const ancestors = new Set<object>();
  const maximumNodes = 4096;
  const charge = (count: number) => {if ((bytes += count) > DATASET_TASK_DATA_BYTES) throw fail();};
  const visit = (value: unknown, depth: number): unknown => {
    if (++nodes > maximumNodes || depth > 12) throw fail();
    if (value === undefined) {charge(4); return value;}
    if (value === null || typeof value === "boolean") {charge(value === null ? 4 : value ? 4 : 5); return value;}
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw fail();
      charge(Buffer.byteLength(JSON.stringify(value), "utf8")); return value;
    }
    if (typeof value === "string") {
      if (Buffer.byteLength(value, "utf8") > DATASET_PREPARATION_OUTPUT_SHAPE_MAX_BYTES) throw fail();
      charge(Buffer.byteLength(JSON.stringify(value), "utf8")); return value;
    }
    if (!value || typeof value !== "object" || types.isProxy(value) || ancestors.has(value)) throw fail();
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw fail();
    const keys = Reflect.ownKeys(value); ancestors.add(value);
    try {
      if (array) {
        if (value.length > 1024 || keys.length !== value.length + 1) throw fail();
        charge(2 + Math.max(0, value.length - 1));
        const out: unknown[] = [];
        for (let at = 0; at < value.length; at++) {
          const property = Object.getOwnPropertyDescriptor(value, String(at));
          if (!property || !("value" in property) || !property.enumerable) throw fail();
          out.push(visit(property.value, depth + 1));
        }
        return Object.freeze(out);
      }
      if (keys.length > 128) throw fail();
      charge(2 + Math.max(0, keys.length - 1));
      const out: Record<string, unknown> = {};
      for (const key of keys) {
        if (typeof key !== "string" || key.length > 80 || ["__proto__", "constructor", "prototype"].includes(key)) throw fail();
        const property = Object.getOwnPropertyDescriptor(value, key);
        if (!property || !("value" in property) || !property.enumerable) throw fail();
        charge(Buffer.byteLength(JSON.stringify(key), "utf8") + 1);
        out[key] = visit(property.value, depth + 1);
      }
      return Object.freeze(out);
    } finally {ancestors.delete(value);}
  };
  return visit(input, 0) as T;
}


/** The existing staged Dataset DTO only; no serialized permission or proof. */
export function captureDatasetPreparationPayload(raw: unknown): Readonly<Record<string, unknown>> {
  const value = readStrictPassiveRecord(captureDatasetTaskData(raw),
    ["workspaceId", "sourceInputs", "preparation", "recipe", "split", "output", "quality", "advanced", "runtime"]);
  const record = (entry: unknown) => !!entry && typeof entry === "object" && !Array.isArray(entry);
  if (typeof value.workspaceId !== "string" || !value.workspaceId.trim() || value.workspaceId.length > 128 ||
      !Array.isArray(value.sourceInputs) || !value.sourceInputs.length || !record(value.recipe) ||
      !record(value.split) || !record(value.output) || !record(value.runtime) ||
      [value.preparation, value.quality, value.advanced].some(entry => entry != null && !record(entry))) throw fail();
  for (const rawSource of value.sourceInputs) {
    const source = readStrictPassiveRecord(rawSource, ["artifactId", "localPath", "mediaType", "originalName", "metadata"]);
    if (typeof source.artifactId !== "string" || !source.artifactId.trim() ||
        typeof source.localPath !== "string" || !isAbsolute(source.localPath) || /[\u0000-\u001f\u007f]/.test(source.localPath)) throw fail();
  }
  readStrictPassiveRecord(value.recipe, ["task", "normalization", "chunking", "generation"]);
  readStrictPassiveRecord(value.split, ["trainRatio", "validationRatio", "testRatio", "seed", "shuffle"]);
  const output = readStrictPassiveRecord(value.output, ["format", "naming", "destinations"]);
  if (!["jsonl", "json", "csv", "parquet"].includes(output.format as string)) throw fail();
  const runtime = readStrictPassiveRecord(value.runtime, ["runtimeWorkingDirectory", "structuredOutput", "ocrSources"]);
  if (typeof runtime.runtimeWorkingDirectory !== "string" || !isAbsolute(runtime.runtimeWorkingDirectory) ||
      /[\u0000-\u001f\u007f]/.test(runtime.runtimeWorkingDirectory)) throw fail();
  return Object.freeze(value);
}
