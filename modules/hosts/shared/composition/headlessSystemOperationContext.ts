import {types} from "node:util";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildDigest, type SystemReleaseId} from "../../../contracts/system-build";
import {normalizeAssetImplementationDeploymentProfile, type AssetImplementationDeploymentProfile} from "../../../contracts/asset-implementation";
import {normalizeSystemDeploymentId, normalizeSystemDeploymentRunId, normalizeSystemDeploymentHostTargetId,
  resolveSystemDeploymentHostTargetId, type SystemDeploymentCapabilityPolicy, type SystemPublishedLifecycleAction} from "../../../contracts/system-deployment";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_SYSTEM_OPERATION_ACTIONS, readHeadlessSystemOperationLimits} from "../../../contracts/headless/headless-system-operation";
import type {SystemDeploymentRepositoryPort} from "../../../application/ports/system-deployment";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";

/** Bound returned collections before item inspection, matching original Headless metadata lists. */
export const HEADLESS_SYSTEM_OPERATION_CONTEXT_ROWS = 128;
export type HeadlessSystemOperationContextPorts = Pick<SystemDeploymentRepositoryPort,
  "readCurrentDeployment" | "readDeployment" | "listDeployments" | "listRuns">;
export interface HeadlessSystemOperationContextTarget {
  readonly workspaceId: WorkspaceId; readonly releaseId: SystemReleaseId;
  readonly action: SystemPublishedLifecycleAction; readonly hostTargetId: string;
  readonly deploymentProfile: AssetImplementationDeploymentProfile;
  readonly installationPolicy: SystemDeploymentCapabilityPolicy;
}
export class HeadlessSystemOperationContextError extends Error {
  constructor(readonly code: "headless.forbidden" | "headless.stale" | "headless.source-not-ready" | "headless.unavailable") {
    super("Published System operation context is unavailable.");
  }
}
function fail(code: HeadlessSystemOperationContextError["code"] = "headless.unavailable"): never {
  throw new HeadlessSystemOperationContextError(code);
}
function label(raw: unknown): string {
  if (typeof raw !== "string" || !raw || raw !== raw.trim() || raw.length > 200 ||
      /[\u0000-\u001f\u007f]/.test(raw) || hasKnownPassiveCredential(raw)) fail(); return raw;
}
function identity<T extends string>(raw: unknown, normalize: (raw: string) => T): T {
  const value = label(raw), result = normalize(value); if (result !== value) fail(); return result;
}
function record(raw: unknown) {
  if (!raw || typeof raw !== "object" || types.isProxy(raw) || Array.isArray(raw)) fail();
  return (name: string, optional = false): unknown => {
    const descriptor = Object.getOwnPropertyDescriptor(raw, name);
    if (!descriptor && optional) return undefined;
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) fail(); return descriptor.value;
  };
}
function revision(raw: unknown): number {
  if (!Number.isSafeInteger(raw) || (raw as number) < 0) fail(); return raw as number;
}
function rows(raw: unknown): unknown[] {
  if (types.isProxy(raw) || !Array.isArray(raw) || raw.length > HEADLESS_SYSTEM_OPERATION_CONTEXT_ROWS) fail();
  const result = [];
  for (let i = 0; i < raw.length; i++) {
    const item = Object.getOwnPropertyDescriptor(raw, String(i));
    if (!item || !("value" in item) || !item.enumerable) fail(); result.push(item.value);
  }
  return result;
}
/** Private complete policy snapshot. No original policy body is a wire value. */
export function readHeadlessOriginalSystemOperationPolicy(raw: unknown): SystemDeploymentCapabilityPolicy {
  const value = readStrictPassiveRecord(copy(raw), ["allowedCapabilities", "allowedSecretReferences", "egress", "quotas"]),
    egress = readStrictPassiveRecord(value.egress, ["mode", "allowedOrigins"]);
  if (egress.mode !== "deny-all" && egress.mode !== "allowlist") fail();
  const labels = (raw: unknown) => {if (!Array.isArray(raw) || raw.length > 64) fail(); return raw.map(label);};
  const result: SystemDeploymentCapabilityPolicy = {allowedCapabilities: labels(value.allowedCapabilities),
    allowedSecretReferences: labels(value.allowedSecretReferences), egress: {mode: egress.mode, allowedOrigins: labels(egress.allowedOrigins)},
    quotas: readHeadlessSystemOperationLimits(value.quotas)};
  freeze(result); return result;
}
const deploymentStates = ["installed", "activating", "active", "degraded", "inactive", "uninstalling", "uninstalled", "rolling-back", "failed", "revoked"];
const runStates = ["queued", "running", "stopping", "succeeded", "failed", "cancelled"];
const activeRunStates = ["queued", "running", "stopping"];

/** Original readonly context only. Callers must use the actual owner and retain
 * their separate publication/effect fence. This component accepts no command. */
export function composeHeadlessSystemOperationContext(options: {
  readonly organizationId: OrganizationId; readonly deployments: HeadlessSystemOperationContextPorts;
}) {
  let d: {organizationId: OrganizationId; current: HeadlessSystemOperationContextPorts["readCurrentDeployment"];
    read: HeadlessSystemOperationContextPorts["readDeployment"]; list: HeadlessSystemOperationContextPorts["listDeployments"];
    runs: HeadlessSystemOperationContextPorts["listRuns"]} | undefined;
  try {
    if (types.isProxy(options)) fail();
    const value = readStrictPassiveRecord(options, ["organizationId", "deployments"]),
      current = capture<HeadlessSystemOperationContextPorts["readCurrentDeployment"]>(value.deployments, "readCurrentDeployment"),
      read = capture<HeadlessSystemOperationContextPorts["readDeployment"]>(value.deployments, "readDeployment"),
      list = capture<HeadlessSystemOperationContextPorts["listDeployments"]>(value.deployments, "listDeployments"),
      runs = capture<HeadlessSystemOperationContextPorts["listRuns"]>(value.deployments, "listRuns");
    if (isOrganizationId(value.organizationId) && current && read && list && runs) d = {organizationId: value.organizationId, current, read, list, runs};
  } catch { /* No partial or ambient fallback. */ }
  return Object.freeze({async read(raw: HeadlessSystemOperationContextTarget, canUse: () => Promise<boolean>) {
    let open = true, live = true;
    try {
      const owner = d; if (!owner || typeof canUse !== "function" || types.isProxy(canUse)) fail();
      const target = readStrictPassiveRecord(copy(raw), ["workspaceId", "releaseId", "action", "hostTargetId", "deploymentProfile", "installationPolicy"]);
      if (!isWorkspaceId(target.workspaceId) || typeof target.action !== "string" ||
          !(HEADLESS_SYSTEM_OPERATION_ACTIONS as readonly string[]).includes(target.action)) fail();
      const workspaceId = target.workspaceId, releaseId = identity(target.releaseId, normalizeSystemReleaseId),
        hostTargetId = identity(target.hostTargetId, normalizeSystemDeploymentHostTargetId),
        profile = identity(target.deploymentProfile, normalizeAssetImplementationDeploymentProfile),
        installationPolicy = readHeadlessOriginalSystemOperationPolicy(target.installationPolicy);
      const allowed = async () => {try {return live = live && open && await canUse() === true && live && open;} catch {return live = false;}};
      const query = async <T>(run: () => Promise<T>) => {
        if (!await allowed()) fail("headless.forbidden");
        const value = await run(); if (!await allowed()) fail("headless.forbidden"); return value;
      };
      const scope = (field: ReturnType<typeof record>) => {
        if (field("organizationId") !== owner.organizationId || field("workspaceId") !== workspaceId) fail("headless.source-not-ready");
      };
      const deployment = (raw: unknown) => {
        const field = record(raw); scope(field);
        const explicitHost = field("hostTargetId", true), deploymentProfile = identity(field("deploymentProfile"), normalizeAssetImplementationDeploymentProfile),
          originalTarget = resolveSystemDeploymentHostTargetId({hostTargetId: explicitHost as string | undefined,
            deploymentProfile}), status = field("status");
        if (originalTarget !== hostTargetId || typeof status !== "string" || !deploymentStates.includes(status)) fail("headless.source-not-ready");
        const previous = field("previousDeploymentId", true), instance = field("runtimeInstanceId", true), runtimeProfile = field("runtimeProfileId", true),
          legacyRuntime = field("referenceRuntimeKind", true);
        return {organizationId: owner.organizationId, workspaceId, releaseId: identity(field("releaseId"), normalizeSystemReleaseId),
          releaseDigest: identity(field("releaseDigest"), normalizeSystemBuildDigest),
          deploymentId: identity(field("deploymentId"), normalizeSystemDeploymentId), hostTargetId: originalTarget,
          deploymentProfile, status, revision: revision(field("revision")),
          ...(previous === undefined ? {} : {previousDeploymentId: identity(previous, normalizeSystemDeploymentId)}),
          ...(instance === undefined ? {} : {runtimeInstanceId: label(instance)}), ...(runtimeProfile === undefined ? {} : {runtimeProfileId: label(runtimeProfile)}),
          ...(legacyRuntime === undefined ? {} : {referenceRuntimeKind: label(legacyRuntime)}), policy: readHeadlessOriginalSystemOperationPolicy(field("policy"))};
      };
      type Deployment = ReturnType<typeof deployment>;
      const runs = async (selected: Deployment) => {
        const raw = await query(() => owner.runs(owner.organizationId, workspaceId, selected.deploymentId)), parsed = rows(raw).map(raw => {
          const field = record(raw); scope(field);
          if (field("deploymentId") !== selected.deploymentId || field("releaseId") !== selected.releaseId) fail("headless.source-not-ready");
          const status = field("status"), cancellationRequested = field("cancellationRequested");
          if (typeof status !== "string" || !runStates.includes(status) || typeof cancellationRequested !== "boolean") fail();
          return {runId: identity(field("runId"), normalizeSystemDeploymentRunId), deploymentId: selected.deploymentId,
            releaseId: selected.releaseId, revision: revision(field("revision")), status, cancellationRequested};
        });
        if (new Set(parsed.map(run => run.runId)).size !== parsed.length) fail();
        return parsed.filter(run => activeRunStates.includes(run.status));
      };
      const rawCurrent = await query(() => owner.current(owner.organizationId, workspaceId, releaseId, hostTargetId));
      if (target.action === "install" ? rawCurrent !== undefined : rawCurrent === undefined) fail("headless.stale");
      const current = rawCurrent === undefined ? null : deployment(rawCurrent);
      if (current && current.releaseId !== releaseId) fail("headless.source-not-ready");
      const activeRuns = current ? await runs(current) : [], activeRun = activeRuns[0] ?? null;
      if (target.action === "stop" && !activeRun) fail("headless.stale");
      // Exact original selection: Install scans by profile/status before target
      // qualification; do not silently select another host's next candidate.
      let previous: Deployment | null = null;
      if (target.action === "install") {
        const candidates = rows(await query(() => owner.list(owner.organizationId, workspaceId)));
        for (const raw of candidates) {
          const field = record(raw); scope(field);
          if (field("deploymentProfile") === profile && field("status") === "active") {previous = deployment(raw); break;}
        }
      } else if (target.action === "activate" && current?.previousDeploymentId) {
        const raw = await query(() => owner.read(owner.organizationId, workspaceId, current.previousDeploymentId!));
        if (raw !== undefined) {
          previous = deployment(raw);
          if (previous.deploymentId !== current.previousDeploymentId) fail("headless.source-not-ready");
        }
      }
      const affected = previous?.status === "active" ? previous : null,
        previousActiveRuns = affected ? (await runs(affected)).sort((a, b) => a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0) : [];
      const value = {current, activeRun, previous, previousActiveRuns,
        affectedReleaseId: affected?.releaseId ?? null, effectivePolicy: current?.policy ?? installationPolicy};
      if (!await allowed()) fail("headless.forbidden"); freeze(value); return value;
    } catch (error) {
      throw error instanceof HeadlessSystemOperationContextError ? error : new HeadlessSystemOperationContextError("headless.unavailable");
    } finally {open = false;}
  }});
}
