import {types} from "node:util";
import type {PersistedSystemDataRecord, SystemDataRepositoryPort} from "../../../application/ports/system-data";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy}
  from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {SystemDataAuditEntry} from "../../../contracts/system-data";
import {normalizeSystemReleaseId} from "../../../contracts/system-build";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";

export interface EphemeralSystemDataTestLimits {
  readonly maxRecords: number;
  readonly maxAuditEntries: number;
  /** Serialized stored data only. This is not a process-RAM or sandbox claim. */
  readonly maxStoredBytes: number;
}
const hard = {maxRecords: 64, maxAuditEntries: 512, maxStoredBytes: 4 * 1024 * 1024} as const;
const invalid = () => Error("System test data is unavailable.");
const safeId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(value) && !value.includes("..");
const date = (value: unknown) => typeof value === "string" && value.length <= 40 && Number.isFinite(Date.parse(value));

export function captureEphemeralSystemDataTestLimits(input: unknown): EphemeralSystemDataTestLimits {
  const limits = readStrictPassiveRecord(copy(input), Object.keys(hard));
  for (const key of Object.keys(hard) as (keyof typeof hard)[])
    if (!Number.isSafeInteger(limits[key]) || (limits[key] as number) < 1 || (limits[key] as number) > hard[key]) throw invalid();
  return Object.freeze(limits as unknown as EphemeralSystemDataTestLimits);
}

/** Fresh test-owned memory only. No caller repository, filesystem, production
 * release record or runtime port can enter. The source alias is a private data
 * namespace key, never a registered/approved release or permission. */
export function createEphemeralSystemDataTestAllocation(options: {readonly workspaceId: WorkspaceId;
  readonly sourceId: string; readonly entityType: string; readonly limits: EphemeralSystemDataTestLimits;
  readonly isCurrent: () => boolean}) {
  if (types.isProxy(options)) throw invalid();
  const raw = readStrictPassiveRecord(options, ["workspaceId", "sourceId", "entityType", "limits", "isCurrent"]);
  const check = capture<() => boolean>(options, "isCurrent"), limits = captureEphemeralSystemDataTestLimits(raw.limits);
  if (!isWorkspaceId(raw.workspaceId) || typeof raw.sourceId !== "string" ||
      !/^system-test\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw.sourceId) ||
      typeof raw.entityType !== "string" || !/^[A-Za-z][A-Za-z0-9._:-]{0,79}$/.test(raw.entityType) || raw.entityType.includes("..") || !check)
    throw invalid();
  const captured = limits, workspaceId = raw.workspaceId,
    sourceId = normalizeSystemReleaseId(raw.sourceId), entityType = raw.entityType;
  const records = new Map<string, {value: PersistedSystemDataRecord; bytes: number}>(),
    audits = new Map<string, {value: SystemDataAuditEntry; bytes: number}>();
  let live = true, disposed = false, storedBytes = 0, limitDenials = 0;
  function current() {
    try {
      if (!live || disposed) return false;
      const value: unknown = check!();
      if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return live = value === true;
    } catch {return live = false;}
  }
  function guard() {if (!current()) throw invalid();}
  function scope(workspace: unknown, source: unknown, entity: unknown) {
    guard(); if (workspace !== workspaceId || source !== sourceId || entity !== entityType) throw invalid();
  }
  function payload<T>(value: T) {
    // Actual synthetic record values are not descriptive control-plane metadata.
    // Keep their original field names while rejecting active/non-JSON input.
    let nodes = 0, charged = 0; const ancestors = new Set<object>();
    function charge(text: string) {
      if ((charged += new TextEncoder().encode(text).byteLength) > 64 * 1024) {limitDenials++; throw invalid();}
    }
    function visit(item: unknown, depth: number): unknown {
      if (++nodes > 1024 || depth > 4 || types.isProxy(item)) throw invalid();
      if (item === null || typeof item === "boolean" || typeof item === "number" && Number.isFinite(item)) return item;
      if (typeof item === "string" && item.length <= 10000) {charge(item); return item;}
      if (!item || typeof item !== "object" || ancestors.has(item)) throw invalid();
      const array = Array.isArray(item), prototype = Object.getPrototypeOf(item), keys = Reflect.ownKeys(item);
      if (array ? prototype !== Array.prototype || (item as unknown[]).length > 128 || keys.length !== (item as unknown[]).length + 1 :
          prototype !== Object.prototype && prototype !== null || keys.length > 128) throw invalid();
      ancestors.add(item);
      try {
        const result: Record<string, unknown> | unknown[] = array ? [] : {};
        for (const key of keys) {
          if (array && key === "length") continue;
          const descriptor = Object.getOwnPropertyDescriptor(item, key);
          if (typeof key !== "string" || key.length > 160 || !descriptor || !("value" in descriptor) || !descriptor.enumerable ||
              array && !/^(?:0|[1-9][0-9]*)$/.test(key)) throw invalid();
          charge(key);
          Object.defineProperty(result, key, {value: visit(descriptor.value, depth + 1), enumerable: true, writable: true, configurable: true});
        }
        if (array && (result as unknown[]).length !== (item as unknown[]).length) throw invalid();
        return result;
      } finally {ancestors.delete(item);}
    }
    const detached = visit(value, 0) as T, bytes = new TextEncoder().encode(JSON.stringify(detached)).byteLength;
    if (bytes > 64 * 1024) {limitDenials++; throw invalid();}
    return {value: detached, bytes};
  }
  function audit(value: SystemDataAuditEntry) {
    const data = payload(value), row = readStrictPassiveRecord(data.value, ["auditId", "targetWorkspaceId", "releaseId", "entityType", "action", "outcome", "actorId", "recordId", "changedFields", "occurredAt"]);
    scope(row.targetWorkspaceId, row.releaseId, row.entityType);
    if (!safeId(row.auditId) || !safeId(row.actorId) || row.recordId !== undefined && !safeId(row.recordId) ||
        !["create", "read", "update", "list", "audit"].includes(row.action as string) ||
        !["allowed", "denied", "validation-failed", "conflict"].includes(row.outcome as string) || !date(row.occurredAt) ||
        !Array.isArray(row.changedFields) || row.changedFields.length > 128 || !row.changedFields.every(safeId)) throw invalid();
    return data;
  }
  function record(value: PersistedSystemDataRecord) {
    const data = payload(value), row = readStrictPassiveRecord(data.value, ["recordId", "targetWorkspaceId", "releaseId", "entityType", "revision", "values", "createdAt", "createdBy", "updatedAt", "updatedBy", "creationSource"]);
    scope(row.targetWorkspaceId, row.releaseId, row.entityType);
    if (!safeId(row.recordId) || !safeId(row.createdBy) || !safeId(row.updatedBy) || !Number.isSafeInteger(row.revision) || (row.revision as number) < 1 ||
        !date(row.createdAt) || !date(row.updatedAt) || row.creationSource !== undefined && row.creationSource !== "published-form-v1") throw invalid();
    const values = readStrictPassiveRecord(row.values, Object.keys((row.values ?? {}) as object));
    if (Object.keys(values).length > 128 || Object.entries(values).some(([key, item]) => !safeId(key) ||
        !(item === null || typeof item === "boolean" || typeof item === "number" && Number.isFinite(item) || typeof item === "string" && item.length <= 10000))) throw invalid();
    return data;
  }
  function capacity(bytes: number, recordCount: number, auditCount: number) {
    if (bytes > captured.maxStoredBytes || recordCount > captured.maxRecords || auditCount > captured.maxAuditEntries) {
      limitDenials++; throw invalid();
    }
  }
  const repository = Object.freeze<SystemDataRepositoryPort>({
    async createRecordWithAudit(incoming, incomingAudit) {
      guard(); const next = record(incoming), event = audit(incomingAudit), key = next.value.recordId;
      if (records.has(key) || audits.has(event.value.auditId) || next.value.revision !== 1 || event.value.recordId !== key ||
          event.value.action !== "create" || event.value.outcome !== "allowed" || event.value.actorId !== next.value.createdBy) throw invalid();
      capacity(storedBytes + next.bytes + event.bytes, records.size + 1, audits.size + 1); guard();
      records.set(key, next); audits.set(event.value.auditId, event); storedBytes += next.bytes + event.bytes;
      return structuredClone(next.value);
    },
    async updateRecordWithAudit(incoming, incomingAudit, expectedRevision) {
      guard(); const next = record(incoming), event = audit(incomingAudit), previous = records.get(next.value.recordId);
      if (!previous || previous.value.revision !== expectedRevision || next.value.revision !== expectedRevision + 1 || audits.has(event.value.auditId) ||
          next.value.createdBy !== previous.value.createdBy || next.value.createdAt !== previous.value.createdAt ||
          next.value.creationSource !== previous.value.creationSource || event.value.recordId !== next.value.recordId ||
          event.value.action !== "update" || event.value.outcome !== "allowed" || event.value.actorId !== next.value.updatedBy) throw invalid();
      const bytes = storedBytes - previous.bytes + next.bytes + event.bytes; capacity(bytes, records.size, audits.size + 1); guard();
      records.set(next.value.recordId, next); audits.set(event.value.auditId, event); storedBytes = bytes;
      return structuredClone(next.value);
    },
    async readRecord(workspace, source, entity, id) {scope(workspace, source, entity); if (!safeId(id)) throw invalid(); return structuredClone(records.get(id)?.value);},
    async listRecords(workspace, source, entity) {scope(workspace, source, entity); return [...records.values()].map(row => structuredClone(row.value));},
    async appendAudit(incoming) {
      guard(); const event = audit(incoming); if (audits.has(event.value.auditId)) throw invalid();
      capacity(storedBytes + event.bytes, records.size, audits.size + 1); guard(); audits.set(event.value.auditId, event); storedBytes += event.bytes;
    },
    async listAudit(workspace, source, entity, limit) {
      scope(workspace, source, entity); if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw invalid();
      return [...audits.values()].slice(-limit).map(row => structuredClone(row.value));
    },
  });
  guard();
  return Object.freeze({repository, workspaceId, sourceId, entityType, limits: captured,
    state() {return Object.freeze({disposed, records: records.size, auditEntries: audits.size, storedBytes, limitDenials});},
    dispose() {disposed = true; live = false; records.clear(); audits.clear(); storedBytes = 0;},
  });
}
