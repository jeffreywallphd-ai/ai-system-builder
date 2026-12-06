import {types} from "node:util";
import type {OrganizationId} from "../../../contracts/organization";
import type {StructuredDocument} from "../shared";

const MAX_ENTRIES = 64, MAX_CHARGED_BYTES = 2 * 1024 * 1024;

/** Private queue-local optimization, never a permission-decision cache. */
export function postgresDocumentCacheKey(organizationId: OrganizationId | undefined, namespace: string, key: string) {
  if (typeof namespace !== "string" || typeof key !== "string" || namespace.length > 512 || key.length > 512) return undefined;
  return JSON.stringify([organizationId ?? null, namespace, key]);
}

function detached(document: StructuredDocument): {document: StructuredDocument; charge: number} | undefined {
  let charge = 0, nodes = 0;
  const seen = new Set<object>();
  const skip = () => {throw new Error("Not memoizable.");};
  const add = (amount: number) => {charge += amount; if (charge > MAX_CHARGED_BYTES) skip();};
  const copy = (value: unknown, depth: number): unknown => {
    if (++nodes > 1024 || depth > 8) skip(); add(64);
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number") {if (!Number.isFinite(value)) skip(); return value;}
    if (typeof value === "string") {
      if (value.length > 16 * 1024) skip(); add(Buffer.byteLength(value) * 2); return value;
    }
    if (!value || typeof value !== "object" || types.isProxy(value) || seen.has(value)) return skip();
    seen.add(value);
    const prototype = Object.getPrototypeOf(value);
    if (Array.isArray(value)) {
      if (prototype !== Array.prototype || value.length > 128 || Reflect.ownKeys(value).length !== value.length + 1) skip();
      const result: unknown[] = [];
      for (let index = 0; index < value.length; index++) {
        const field = Object.getOwnPropertyDescriptor(value, String(index));
        if (!field || !("value" in field) || !field.enumerable) skip();
        result.push(copy(field!.value, depth + 1));
      }
      return result;
    }
    if (prototype !== Object.prototype && prototype !== null) skip();
    const keys = Reflect.ownKeys(value); if (keys.length > 64) skip();
    const result = Object.create(prototype) as Record<string, unknown>;
    for (const key of keys) {
      if (typeof key !== "string" || key.length > 512) skip();
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (!field || !("value" in field) || !field.enumerable) skip();
      add(Buffer.byteLength(key as string) * 2);
      Object.defineProperty(result, key, {value: copy(field!.value, depth + 1), enumerable: true, writable: true, configurable: true});
    }
    return result;
  };
  try {
    if (!document || typeof document !== "object" || types.isProxy(document)) return undefined;
    const fields = Object.getOwnPropertyDescriptors(document), expected = ["namespace", "key", "value", "revision", "updatedAt"];
    if (Reflect.ownKeys(document).length !== expected.length || expected.some(key => !fields[key] || !("value" in fields[key]!))) return undefined;
    const revision = fields.revision?.value;
    if (typeof fields.namespace!.value !== "string" || typeof fields.key!.value !== "string" ||
        typeof fields.updatedAt!.value !== "string" || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) return undefined;
    return {document: copy(document, 0) as StructuredDocument, charge};
  } catch {return undefined;}
}

export function createPostgresTransactionDocumentCache() {
  const rows = new Map<string, {document: StructuredDocument; charge: number}>();
  let enabled = true, used = 0;
  const invalidate = (key: string) => {
    const previous = rows.get(key);
    if (previous) {rows.delete(key); used -= previous.charge;}
  };
  return {
    get(key: string): StructuredDocument | undefined {
      if (!enabled) return undefined;
      const previous = rows.get(key); if (!previous) return undefined;
      const result = detached(previous.document);
      if (!result) {invalidate(key); return undefined;}
      rows.delete(key); rows.set(key, previous); return result.document;
    },
    remember(key: string, document: StructuredDocument) {
      if (!enabled) return;
      invalidate(key);
      if (typeof key !== "string" || key.length > 4096) return;
      const snapshot = detached(document); if (!snapshot) return;
      const charge = snapshot.charge + Buffer.byteLength(key) * 2 + 64;
      if (charge > MAX_CHARGED_BYTES) return;
      while (rows.size && (rows.size >= MAX_ENTRIES || used + charge > MAX_CHARGED_BYTES)) invalidate(rows.keys().next().value!);
      rows.set(key, {document: snapshot.document, charge}); used += charge;
    },
    invalidate,
    disable() {enabled = false; rows.clear(); used = 0;},
  };
}
