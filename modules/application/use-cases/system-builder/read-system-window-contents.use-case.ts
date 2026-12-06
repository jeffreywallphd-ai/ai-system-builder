import {isDeepStrictEqual, types} from "node:util";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {readSystemBuilderModelBinding, SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID, isSystemBuilderStatus,
  isSystemBuilderCompositionType, type SystemBuilderRecord, type SystemBuilderRevision} from "../../../contracts/system-builder";
import {captureUiPresentationLeaseBinding, readUiPresentationIntent, readHeadlessSystemResourceReference,
  type HeadlessSystemResourceReference} from "../../../contracts/headless";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import {SYSTEM_WINDOW_CONTENTS_MAX_BYTES, type SystemWindowContents, type SystemWindowContentsReadAuthority,
  type SystemWindowContentsReadPort, type SystemWindowResourceAccessPort, type SystemWindowTarget} from "../../ports/system-builder/system-window-contents-read.port";
import {capturePrivateAssetViewData as copy, capturePrivateAssetViewMethod as original,
  freezePrivateAssetViewData as freeze} from "../../services/asset/private-asset-view-data";
import {copyHeadlessAssetPlanningData as copyTarget} from "../asset/headless-asset-planning-data";

function fail(): never {throw new Error("The saved System view is unavailable.");}
function pending(value: unknown): Promise<unknown> {
  if (types.isProxy(value) || !types.isPromise(value)) fail(); return value;
}
function immediate(value: unknown): boolean {
  if (types.isPromise(value)) void Promise.prototype.then.call(value, () => undefined, () => undefined);
  return value === true;
}
function dense(value: unknown): asserts value is unknown[] {
  if (!Array.isArray(value) || Reflect.ownKeys(value).length !== value.length + 1) fail();
}
function records(rawRecord: unknown, rawRevision: unknown, target: SystemWindowTarget, workspaceId: string, requireCurrent: boolean) {
  readStrictPassiveRecord(rawRecord, ["systemId", "targetWorkspaceId", "name", "description", "status", "revision", "currentRevisionId",
    "composition", "sourceCompositionPlanId", "systemDefinitionRef", "createdAt", "updatedAt", "createdBy", "updatedBy", "archivedAt"]);
  readStrictPassiveRecord(rawRevision, ["revisionId", "systemId", "targetWorkspaceId", "revisionNumber", "description", "composition",
    "instances", "bindings", "structure", "placements", "validationIssues", "createdAt", "createdBy"]);
  const record = rawRecord as SystemBuilderRecord, revision = rawRevision as SystemBuilderRevision;
  if (record.systemId !== target.systemId || record.targetWorkspaceId !== workspaceId ||
      typeof record.currentRevisionId !== "string" || requireCurrent && record.currentRevisionId !== target.revisionId ||
      !isSystemBuilderStatus(record.status) || record.status === "archived" || record.archivedAt !== undefined ||
      !Number.isSafeInteger(record.revision) || record.revision < 1 || typeof record.name !== "string" ||
      revision.systemId !== target.systemId || revision.targetWorkspaceId !== workspaceId || revision.revisionId !== target.revisionId ||
      !Number.isSafeInteger(revision.revisionNumber) || revision.revisionNumber < 1 || !revision.composition ||
      !isSystemBuilderCompositionType(revision.composition.compositionType) || requireCurrent && !isDeepStrictEqual(record.composition, revision.composition)) fail();
  for (const items of [revision.instances, revision.bindings, revision.validationIssues]) dense(items);
  if (revision.placements !== undefined) dense(revision.placements);
  const ids = new Set<string>();
  for (const item of revision.instances) {
    if (!item || typeof item.instanceId !== "string" || ids.has(item.instanceId)) fail();
    const reference = item.definitionRef;
    if (!reference) fail();
    readHeadlessSystemResourceReference({instanceId: item.instanceId, kind: "asset-reference",
      reference: {kind: reference.kind, id: reference.id, ...(reference.version === undefined ? {} : {version: reference.version})}});
    ids.add(item.instanceId);
  }
  if (target.action === "select-component" && !ids.has(target.instanceId)) fail();
  return {record, revision};
}
function resources(revision: SystemBuilderRevision): readonly HeadlessSystemResourceReference[] {
  const result: HeadlessSystemResourceReference[] = [];
  for (const item of revision.instances) {
    const rawBinding = item.selectedConfiguration?.[SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID];
    if (rawBinding !== undefined) {
      const binding = readSystemBuilderModelBinding(rawBinding); if (!binding) fail();
      result.push(readHeadlessSystemResourceReference({instanceId: item.instanceId, kind: "model-record", modelRecordId: binding.modelRecordId}));
    }
    if (item.resourceRefs !== undefined) {
      dense(item.resourceRefs);
      for (const ref of item.resourceRefs) result.push(readHeadlessSystemResourceReference({instanceId: item.instanceId,
        kind: "asset-reference", reference: {kind: ref.kind, id: ref.id, ...(ref.version === undefined ? {} : {version: ref.version})}}));
    }
  }
  freeze(result); return result;
}

/** Complete original saved data stays private. Delivery proof and native
 * rendering remain separate owners; this reader has no effects capability. */
export class ReadSystemWindowContentsUseCase {
  constructor(private readonly d: {readonly organizationId: OrganizationId; readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly readers: SystemWindowContentsReadPort; readonly resourceAccess?: SystemWindowResourceAccessPort;
    /** Trusted private evidence composition only; never read from the request. */
    readonly allowHistoricalRevision?: boolean}) {}

  async execute(raw: unknown, authority: SystemWindowContentsReadAuthority): Promise<SystemWindowContents | undefined> {
    try {
      if (types.isProxy(this.d) || types.isProxy(authority)) return;
      const d = readStrictPassiveRecord(this.d, ["organizationId", "workspaceAccess", "readers", "resourceAccess", "allowHistoricalRevision"]);
      if (d.allowHistoricalRevision !== undefined && typeof d.allowHistoricalRevision !== "boolean") return;
      const given = readStrictPassiveRecord(authority, ["target", "isCurrent", "context", "stillAllowed"]);
      if (!isOrganizationId(d.organizationId) || types.isProxy(given.context)) return;
      const actor = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      if (actor.organizationId !== d.organizationId || typeof actor.principalId !== "string" || !actor.principalId ||
          actor.principalId !== actor.principalId.trim() || actor.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId) ||
          [actor.requestId, actor.correlationId].some(value => value !== undefined && typeof value !== "string")) return;
      const selected = readUiPresentationIntent(copyTarget(raw));
      if (!selected || selected.action !== "open-system" && selected.action !== "select-component" && selected.action !== "show-validation") return;
      const target: SystemWindowTarget = selected; freeze(target);
      const access = original(d.workspaceAccess, "authorize"), readRecord = original(d.readers, "readRecord"), readRevision = original(d.readers, "readRevision");
      const fence = original(authority, "isCurrent"), policy = original(authority, "stillAllowed");
      const resourceAccess = d.resourceAccess === undefined ? undefined : original(d.resourceAccess, "authorize");
      const same = () => {
        if (types.isProxy(this.d) || types.isProxy(authority) || types.isProxy(given.context)) return false;
        const deps = readStrictPassiveRecord(this.d, ["organizationId", "workspaceAccess", "readers", "resourceAccess", "allowHistoricalRevision"]);
        const next = readStrictPassiveRecord(authority, ["target", "isCurrent", "context", "stillAllowed"]);
        const who = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        return Object.keys(d).every(key => deps[key] === d[key]) && Object.keys(deps).length === Object.keys(d).length &&
          next.target === given.target && next.context === given.context && next.isCurrent === given.isCurrent && next.stillAllowed === given.stillAllowed &&
          isDeepStrictEqual(actor, who) && access.same() && readRecord.same() && readRevision.same() && fence.same() && policy.same() &&
          (!resourceAccess || resourceAccess.same());
      };
      const binding = captureUiPresentationLeaseBinding(given.target as never, () => same() && immediate(fence.call()) && same());
      if (!binding || binding.target.workspaceId !== actor.workspaceId) return;
      const workspaceId = binding.target.workspaceId;
      let live = true;
      const current = () => {try {return live = live && same() && binding.isCurrent();} catch {return live = false;}};
      const permitted = async () => {
        if (!current()) return false;
        const value = policy.call();
        if (types.isProxy(value) || value !== true && value !== false && !types.isPromise(value)) return live = false;
        return live = await value === true && current();
      };
      const allowed = async () => {
        if (!await permitted()) return false;
        const value = await pending(access.call(workspaceId, "system-window.contents.read", "asset:read"));
        return value === undefined && current() && await permitted() && current();
      };
      const read = async (method: ReturnType<typeof original>, ...args: unknown[]) => {
        if (!await allowed() || !current()) fail();
        const value = copy(await pending(method.call(...args)));
        if (!await allowed()) fail(); return value;
      };
      const readSource = async () => {
        // Both exact selectors are already captured. Each original point read
        // keeps its own admissions; failure waits for its admitted sibling.
        const pair = await Promise.allSettled([read(readRecord, workspaceId, target.systemId),
          read(readRevision, workspaceId, target.systemId, target.revisionId)]);
        if (pair[0].status !== "fulfilled" || pair[1].status !== "fulfilled" || !current()) fail();
        return records(pair[0].value, pair[1].value, target, workspaceId, d.allowHistoricalRevision !== true);
      };
      const first = await readSource();
      const selectedResources = resources(first.revision);
      const resourcesAllowed = async () => {
        for (const resource of selectedResources) {
          if (!resourceAccess || !await allowed()) return false;
          if (await pending(resourceAccess.call(workspaceId, resource)) !== undefined || !await allowed()) return false;
        }
        return true;
      };
      if (!await resourcesAllowed()) return;
      const last = await readSource();
      if (!isDeepStrictEqual(first, last)) return;
      const result: SystemWindowContents = {workspaceId, target, effects: "none", executionReadiness: "not-checked", ...first};
      if (new TextEncoder().encode(JSON.stringify(result)).byteLength > SYSTEM_WINDOW_CONTENTS_MAX_BYTES) return;
      if (!await resourcesAllowed() || !await allowed() || !current()) return;
      freeze(result); return result;
    } catch {return undefined;}
  }
}
