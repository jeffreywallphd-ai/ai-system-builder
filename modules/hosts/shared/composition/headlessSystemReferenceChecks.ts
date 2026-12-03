import {createHash, randomUUID} from "node:crypto";
import {types, isDeepStrictEqual} from "node:util";
import {createEphemeralSystemDataTestAllocation, captureEphemeralSystemDataTestLimits, type EphemeralSystemDataTestLimits}
  from "../../../adapters/persistence/system-data/createEphemeralSystemDataTestAllocation";
import {parseSystemDataManifest} from "../../../application/services/system-data";
import {ReleaseBoundSystemDataUseCases} from "../../../application/use-cases/system-data";
import {captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {normalizeSystemReleaseId} from "../../../contracts/system-build";
import type {SystemDataFieldDefinition, SystemDataPrincipal, SystemDataValue, SystemDataValues} from "../../../contracts/system-data";
import {isWorkspaceId} from "../../../contracts/workspace";

type CaseId = "data-round-trip" | "authentication-denial" | "authorization-denial" | "unknown-field-denial" |
  "required-field-denial" | "stale-update-denial" | "protected-field-mask" | "audit-evidence";
type Case = {readonly id: CaseId; readonly outcome: "passed" | "failed" | "not-applicable"};
type Status = "completed" | "failed" | "unavailable" | "cancelled" | "busy";
export interface SystemReferenceCheckReport {
  readonly scope: "trusted-reference-data-only";
  readonly status: Status;
  readonly sourceDigest?: string;
  readonly cases: readonly Case[];
  readonly counts: {readonly passed: number; readonly failed: number; readonly notApplicable: number};
  readonly allocation: {readonly created: boolean; readonly disposed: boolean; readonly records: number;
    readonly auditEntries: number; readonly storedBytes: number; readonly limitDenials: number};
}
function sample(field: SystemDataFieldDefinition): SystemDataValue | undefined {
  if (field.type === "number") {
    const low = field.minimum ?? Math.min(0, field.maximum ?? 0), high = field.maximum ?? Math.max(0, low);
    return low <= high ? Math.max(low, Math.min(0, high)) : undefined;
  }
  const text = field.type === "enum" ? field.enumValues?.find(value => field.maximumLength === undefined || value.length <= field.maximumLength)
    : field.type === "date" ? "2026-01-01" : field.type === "relationship" ? "ref" : "test";
  if (text === undefined) return;
  if (field.type === "text" || field.type === "relationship") return text.slice(0, field.maximumLength ?? text.length);
  return field.maximumLength === undefined || text.length <= field.maximumLength ? text : undefined;
}
function replacement(field: SystemDataFieldDefinition, value: SystemDataValue): SystemDataValue | undefined {
  if (field.type === "number" && typeof value === "number") return [value + 1, value - 1, field.minimum, field.maximum, 0]
    .find(candidate => candidate !== undefined && Number.isFinite(candidate) && candidate !== value &&
      (field.minimum === undefined || candidate >= field.minimum) && (field.maximum === undefined || candidate <= field.maximum));
  const candidates = field.type === "enum" ? field.enumValues ?? [] : field.type === "date" ? ["2026-01-02"] : ["x", "y"];
  return candidates.find(candidate => candidate !== value && candidate !== "" && (field.maximumLength === undefined || candidate.length <= field.maximumLength));
}

/** Private fixed shipped application checks, not arbitrary source execution or
 * an OS sandbox. No public Root is enabled here. The caller proves the actual
 * build/facets/approval and supplies independent accepted-backend custody. */
export function composeHeadlessSystemReferenceChecks(options: {readonly limits: EphemeralSystemDataTestLimits;
  readonly maxDurationMs: number; readonly now?: () => number}) {
  if (types.isProxy(options)) throw Error("Reference checks are unavailable.");
  const raw = readStrictPassiveRecord(options, ["limits", "maxDurationMs", "now"]), limits = captureEphemeralSystemDataTestLimits(raw.limits),
    configuredClock = capture<() => number>(options, "now");
  if (!Number.isSafeInteger(raw.maxDurationMs) || (raw.maxDurationMs as number) < 1 || (raw.maxDurationMs as number) > 30_000 ||
      raw.now !== undefined && !configuredClock) throw Error("Reference check limits are unavailable.");
  const clock = configuredClock ?? Date.now, duration = raw.maxDurationMs as number; let active = false;
  return Object.freeze({async run(incoming: unknown, isCurrent: () => boolean, onProgress?: (completedCases: number) => Promise<void>): Promise<SystemReferenceCheckReport> {
    const cases: Case[] = []; let status: Status = "unavailable", digest: string | undefined,
      allocation: ReturnType<typeof createEphemeralSystemDataTestAllocation> | undefined;
    const report = () => {
      const usage = allocation?.state();
      const value: SystemReferenceCheckReport = {scope: "trusted-reference-data-only", status, ...(digest ? {sourceDigest: digest} : {}), cases,
        counts: {passed: cases.filter(item => item.outcome === "passed").length, failed: cases.filter(item => item.outcome === "failed").length,
          notApplicable: cases.filter(item => item.outcome === "not-applicable").length},
        allocation: {created: Boolean(allocation), disposed: usage?.disposed ?? true, records: usage?.records ?? 0,
          auditEntries: usage?.auditEntries ?? 0, storedBytes: usage?.storedBytes ?? 0, limitDenials: usage?.limitDenials ?? 0}};
      freeze(value); return value;
    };
    if (active) {status = "busy"; return report();}
    const notify = capture<NonNullable<typeof onProgress>>({onProgress}, "onProgress");
    if (onProgress !== undefined && !notify) return report();
    let live = true, start: number | undefined, previous = 0;
    const current = () => {
      try {
        if (!live || typeof isCurrent !== "function" || types.isProxy(isCurrent)) return live = false;
        const allowed: unknown = isCurrent(); if (types.isPromise(allowed)) void Promise.prototype.then.call(allowed, undefined, () => {});
        const time: unknown = clock(); if (types.isPromise(time)) void Promise.prototype.then.call(time, undefined, () => {});
        if (allowed !== true || !Number.isSafeInteger(time) || (time as number) < previous) return live = false;
        previous = time as number; start ??= previous;
        return live = previous - start < duration;
      } catch {return live = false;}
    };
    active = true;
    try {
      if (!current()) {status = "cancelled"; return report();}
      if (types.isProxy(incoming)) return report();
      const query = readStrictPassiveRecord(incoming, ["workspaceId", "entityType", "serializedManifest"]);
      if (!isWorkspaceId(query.workspaceId) || typeof query.entityType !== "string" || !/^[A-Za-z][A-Za-z0-9._:-]{0,79}$/.test(query.entityType) ||
          query.entityType.includes("..") || typeof query.serializedManifest !== "string" ||
          new TextEncoder().encode(query.serializedManifest).byteLength > 256 * 1024) return report();
      if (!current()) {status = "cancelled"; return report();}
      const workspaceId = query.workspaceId, entityType = query.entityType, serialized = query.serializedManifest,
        sourceId = normalizeSystemReleaseId("system-test." + randomUUID());
      digest = "sha256:" + createHash("sha256").update(serialized).digest("hex");
      const definition = parseSystemDataManifest(workspaceId, sourceId, entityType, serialized);
      if (!current()) {status = "cancelled"; return report();}
      if (!definition || definition.descriptor.fields.length > 64) return report();
      const roles = [...new Set([...Object.values(definition.rolesByAction).flat(), ...definition.unmaskRoles, "owner"])];
      if (roles.length > 64 || roles.some(role => role.length > 160)) return report();
      const values: Record<string, SystemDataValue> = {};
      for (const field of definition.descriptor.fields) {
        const value = sample(field);
        if (value === undefined || value === "") {cases.push({id: "data-round-trip", outcome: "failed"}); status = "failed"; return report();}
        values[field.name] = value;
      }
      freeze(definition); freeze(values);
      allocation = createEphemeralSystemDataTestAllocation({workspaceId, sourceId, entityType, limits, isCurrent: current});
      const runtime = new ReleaseBoundSystemDataUseCases({repository: allocation.repository,
        definitions: {async resolve(workspace, source, entity) {
          return current() && workspace === workspaceId && source === sourceId && entity === entityType ? definition : undefined;
        }}, generateAuditId: () => "audit." + randomUUID(), now: () => new Date(previous).toISOString()});
      const principal: SystemDataPrincipal = Object.freeze({actorId: "reference-test-actor", roles: Object.freeze(roles), authenticated: true}),
        context = {workspaceId, releaseId: sourceId, entityType, principal}, recordId = "reference-test-record";
      const visible = (data: SystemDataValues) => Object.fromEntries(definition.descriptor.fields.filter(field =>
        !field.protected || definition.unmaskRoles.some(role => principal.roles.includes(role))).map(field => [field.name, data[field.name]]));
      const updatedValues = {...values};
      for (const field of definition.descriptor.fields) {
        const changed = replacement(field, values[field.name]);
        if (changed !== undefined) {updatedValues[field.name] = changed; break;}
      }
      freeze(updatedValues);
      async function check(id: CaseId, action: () => Promise<boolean | undefined>) {
        if (!current()) throw Error("Reference checks ended.");
        const outcome = await action(); if (!current()) throw Error("Reference checks ended.");
        cases.push({id, outcome: outcome === undefined ? "not-applicable" : outcome ? "passed" : "failed"});
        if (notify) await notify(cases.length);
        if (!current()) throw Error("Reference checks ended.");
      }
      await check("data-round-trip", async () => {
        const created = await runtime.create({...context, recordId, values});
        if (!created.ok || created.value.revision !== 1) return false;
        const stored = await allocation!.repository.readRecord(workspaceId, sourceId, entityType, recordId);
        if (!stored || !isDeepStrictEqual(stored.values, values)) return false;
        const read = await runtime.read({...context, recordId}); if (!read.ok || !isDeepStrictEqual(read.value.values, visible(values))) return false;
        const updated = await runtime.update({...context, recordId, expectedRevision: 1, values: updatedValues});
        if (!updated.ok || updated.value.revision !== 2 || !isDeepStrictEqual(updated.value.values, visible(updatedValues))) return false;
        const saved = await allocation!.repository.readRecord(workspaceId, sourceId, entityType, recordId);
        if (!saved || saved.revision !== 2 || !isDeepStrictEqual(saved.values, updatedValues)) return false;
        const list = await runtime.list({...context, limit: 1, offset: 0});
        return list.ok && list.value.total === 1 && list.value.items.length === 1 && list.value.items[0].recordId === recordId &&
          isDeepStrictEqual(list.value.items[0].values, visible(updatedValues));
      });
      await check("authentication-denial", async () => {
        const result = await runtime.create({...context, principal: {...principal, authenticated: false}, recordId: "forbidden-auth", values});
        return !result.ok && result.error.code === "system-data.forbidden";
      });
      await check("authorization-denial", async () => {
        const result = await runtime.create({...context, principal: {...principal, roles: []}, recordId: "forbidden-role", values});
        return !result.ok && result.error.code === "system-data.forbidden";
      });
      await check("unknown-field-denial", async () => {
        let extra = "referenceUnexpected"; while (Object.prototype.hasOwnProperty.call(values, extra)) extra += "X";
        const result = await runtime.create({...context, recordId: "invalid-extra", values: {...values, [extra]: "test"}});
        return !result.ok && result.error.code === "system-data.field-unknown";
      });
      await check("required-field-denial", async () => {
        const field = definition.descriptor.fields.find(item => item.required); if (!field) return;
        const invalid: Record<string, SystemDataValue> = {...values}; delete invalid[field.name];
        const result = await runtime.create({...context, recordId: "invalid-required", values: invalid});
        return !result.ok && result.error.code === "system-data.field-required";
      });
      await check("stale-update-denial", async () => {
        const result = await runtime.update({...context, recordId, expectedRevision: 1, values});
        const after = await runtime.read({...context, recordId});
        return !result.ok && result.error.code === "system-data.conflict" && after.ok && after.value.revision === 2 &&
          isDeepStrictEqual(after.value.values, visible(updatedValues));
      });
      await check("protected-field-mask", async () => {
        const fields = definition.descriptor.fields.filter(field => field.protected), role = definition.rolesByAction.read.find(value => !definition.unmaskRoles.includes(value));
        if (!fields.length || !role) return;
        const result = await runtime.read({...context, recordId, principal: {...principal, roles: [role]}});
        return result.ok && fields.every(field => !Object.prototype.hasOwnProperty.call(result.value.values, field.name));
      });
      await check("audit-evidence", async () => {
        const audit = await runtime.listAudit({...context, limit: 100});
        return audit.ok && audit.value.some(item => item.outcome === "allowed") && audit.value.some(item => item.outcome === "denied") &&
          audit.value.some(item => item.outcome === "validation-failed") && audit.value.some(item => item.outcome === "conflict") &&
          audit.value.every(item => !Object.prototype.hasOwnProperty.call(item, "values"));
      });
      status = cases.some(item => item.outcome === "failed") || allocation.state().limitDenials ? "failed" : "completed";
    } catch {status = current() ? allocation ? "failed" : "unavailable" : "cancelled";}
    finally {allocation?.dispose(); active = false;}
    return report();
  }});
}
