import {isDeepStrictEqual, types} from "node:util";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {normalizeAssetImplementationDeploymentProfile} from "../../../contracts/asset-implementation";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_SYSTEM_OPERATION_SCOPES, HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT,
  readHeadlessSystemOperationPreparationRequest, readHeadlessPreparedSystemOperation, readHeadlessSystemOperationLimits,
  readHeadlessPublishedSystemLifecycleReply, readHeadlessSystemLifecycleInputs, readHeadlessSystemResourceReference,
  headlessSystemBuildResourceKey, headlessSystemOperationEffects, isDesktopHeadlessClientId,
  type HeadlessSystemOperationScope, type HeadlessSystemLifecycleInputsRequest,
  type HeadlessSystemResourceReference, type HeadlessPreparedSystemOperation} from "../../../contracts/headless";
import type {WorkspaceId} from "../../../contracts/workspace";
import {resolveSystemDeploymentHostTargetId} from "../../../contracts/system-deployment";
import type {SystemDeploymentRepositoryPort} from "../../../application/ports/system-deployment";
import type {SystemPublishedLifecycleHostPolicy} from "../../../application/use-cases/system-deployment/system-published-lifecycle.use-cases";
import type {HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import {canonicalizeSystemBuildValue} from "../../../application/services/system-build";
import {createSha256SystemBuildHasher} from "../../../adapters/storage/system-build";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import type {HeadlessPublishedSystemLifecycleReadOptions, composeHeadlessPublishedSystemLifecycleRead} from "./headlessPublishedSystemLifecycleRead";

type FailureCode = "headless.invalid-request" | "headless.host-changed" | "headless.forbidden" | "headless.source-not-ready" | "headless.stale" | "headless.unavailable";
type Reply = {readonly ok: true; readonly value: HeadlessPreparedSystemOperation} | {readonly ok: false; readonly code: FailureCode};
export interface HeadlessSystemOperationPreparationOptions {
  readonly organizationId: OrganizationId;
  readonly status: Pick<ReturnType<typeof composeHeadlessPublishedSystemLifecycleRead>, "execute">;
  readonly getInputs: HeadlessPublishedSystemLifecycleReadOptions["getInputs"];
  readonly resourceAccess: HeadlessPublishedSystemLifecycleReadOptions["resourceAccess"];
  readonly deployments: Pick<SystemDeploymentRepositoryPort, "readCurrentDeployment">;
  readonly authorize: (workspaceId: WorkspaceId, scopes: readonly HeadlessSystemOperationScope[]) => Promise<boolean>;
  /** Current original host metadata only. No runtime bootstrap or effect is allowed. */
  readonly getHostPolicy: () => SystemPublishedLifecycleHostPolicy;
}
class Failure extends Error {constructor(readonly code: FailureCode) {super("System operation proposal is unavailable.");}}
function fail(code: FailureCode = "headless.unavailable"): never {throw new Failure(code);}
function row(raw: unknown, keys: readonly string[], required = keys) {
  if (types.isProxy(raw)) fail(); const value = readStrictPassiveRecord(raw, keys);
  if (required.some(key => !Object.prototype.hasOwnProperty.call(value, key))) fail(); return value;
}
function label(raw: unknown): string {
  if (typeof raw !== "string" || !raw || raw !== raw.trim() || raw.length > 200 || /[\u0000-\u001f\u007f]/.test(raw) || hasKnownPassiveCredential(raw)) fail(); return raw;
}
function labels(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length > 64) fail(); return raw.map(label);
}
function operationPolicy(raw: unknown) {
  const value = row(copy(raw), ["allowedCapabilities", "allowedSecretReferences", "egress", "quotas"]),
    egress = row(value.egress, ["mode", "allowedOrigins"]);
  if (egress.mode !== "deny-all" && egress.mode !== "allowlist") fail();
  const result = {allowedCapabilities: labels(value.allowedCapabilities), allowedSecretReferences: labels(value.allowedSecretReferences),
    egress: {mode: egress.mode, allowedOrigins: labels(egress.allowedOrigins)}, quotas: readHeadlessSystemOperationLimits(value.quotas)};
  freeze(result); return result;
}
function hostPolicy(raw: unknown) {
  const value = row(copy(raw), ["hostTargetId", "deploymentProfile", "hostApiVersion", "runtimeAbiVersion", "hostCapabilities", "sandboxQualified", "installationPolicy"],
    ["hostTargetId", "deploymentProfile", "hostApiVersion", "hostCapabilities", "sandboxQualified", "installationPolicy"]);
  const profile = label(value.deploymentProfile);
  if (normalizeAssetImplementationDeploymentProfile(profile) !== profile || typeof value.sandboxQualified !== "boolean") fail();
  const result = {hostTargetId: label(value.hostTargetId), deploymentProfile: profile, hostApiVersion: label(value.hostApiVersion),
    ...(value.runtimeAbiVersion === undefined ? {} : {runtimeAbiVersion: label(value.runtimeAbiVersion)}),
    hostCapabilities: labels(value.hostCapabilities), sandboxQualified: value.sandboxQualified,
    installationPolicy: operationPolicy(value.installationPolicy)};
  freeze(result); return result;
}
/** Private no-effects proposal. No approval ledger, invoke port, worker or window is accepted. */
export function composeHeadlessSystemOperationPreparation(options: HeadlessSystemOperationPreparationOptions) {
  let configured: {organizationId: OrganizationId; status: HeadlessSystemOperationPreparationOptions["status"]["execute"];
    inputs: HeadlessSystemOperationPreparationOptions["getInputs"]; resource: HeadlessSystemOperationPreparationOptions["resourceAccess"]["authorize"];
    authorize: HeadlessSystemOperationPreparationOptions["authorize"]; policy: HeadlessSystemOperationPreparationOptions["getHostPolicy"];
    deployment: SystemDeploymentRepositoryPort["readCurrentDeployment"]} | undefined;
  try {
    const value = row(options, ["organizationId", "status", "getInputs", "resourceAccess", "deployments", "authorize", "getHostPolicy"]),
      status = capture<HeadlessSystemOperationPreparationOptions["status"]["execute"]>(value.status, "execute"),
      inputs = capture<HeadlessSystemOperationPreparationOptions["getInputs"]>(options, "getInputs"),
      resource = capture<HeadlessSystemOperationPreparationOptions["resourceAccess"]["authorize"]>(value.resourceAccess, "authorize"),
      authorize = capture<HeadlessSystemOperationPreparationOptions["authorize"]>(options, "authorize"),
      policy = capture<HeadlessSystemOperationPreparationOptions["getHostPolicy"]>(options, "getHostPolicy"),
      deployment = capture<SystemDeploymentRepositoryPort["readCurrentDeployment"]>(value.deployments, "readCurrentDeployment");
    if (isOrganizationId(value.organizationId) && status && inputs && resource && authorize && policy && deployment)
      configured = {organizationId: value.organizationId, status, inputs, resource, authorize, policy, deployment};
  } catch { /* Missing or active trusted configuration stays unavailable. */ }
  const hasher = createSha256SystemBuildHasher();
  const digest = (value: unknown) => hasher.digest(canonicalizeSystemBuildValue(value)).slice(7);
  return Object.freeze({async execute(raw: unknown, authority: HeadlessSystemLifecycleAuthority): Promise<Reply> {
    let open = true, live = true, current = () => false;
    try {
      const d = configured; if (!d) return {ok: false, code: "headless.unavailable"};
      const caller = row(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), context = caller.context,
        who = row(context, ["organizationId", "principalId", "workspaceId"]);
      if (who.organizationId !== d.organizationId || !isDesktopHeadlessClientId(caller.clientId)) fail("headless.forbidden");
      label(who.principalId);
      const parsed = readHeadlessSystemOperationPreparationRequest(copy(raw), caller.hostIncarnationId as HeadlessSystemLifecycleAuthority["hostIncarnationId"]);
      if (!parsed.ok) return parsed;
      const request = parsed.request; freeze(request); const {workspaceId, releaseId} = request.input;
      if (who.workspaceId !== workspaceId) fail("headless.forbidden");
      const fence = capture<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"),
        policy = capture<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed");
      if (!fence || !policy) fail();
      const same = () => {
        const actual = row(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]),
          actor = row(context, ["organizationId", "principalId", "workspaceId"]);
        return actual.context === context && actual.hostIncarnationId === caller.hostIncarnationId && actual.clientId === caller.clientId &&
          actual.isCurrent === caller.isCurrent && actual.stillAllowed === caller.stillAllowed &&
          actor.organizationId === who.organizationId && actor.principalId === who.principalId && actor.workspaceId === workspaceId;
      };
      current = () => {try {return live = live && open && same() && isHeadlessReadCurrent(fence) && same();} catch {return live = false;}};
      const required = new Set<HeadlessSystemOperationScope>(HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read"));
      const scopes = () => Object.freeze(HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => required.has(scope)));
      const allowed = async () => {try {return live = current() && await policy() === true && current() &&
        await d.authorize(workspaceId, scopes()) === true && current() && await policy() === true && current();} catch {return live = false;}};
      if (!await allowed()) fail("headless.forbidden");
      const child: HeadlessSystemLifecycleAuthority = {hostIncarnationId: request.input.hostIncarnationId, clientId: caller.clientId as string,
        context: {organizationId: d.organizationId, workspaceId, principalId: who.principalId as string}, isCurrent: current, stillAllowed: allowed}; freeze(child);
      const observed = new Map<string, HeadlessSystemResourceReference>(), seen = new Set<string>(); let pending = 0, resourceFailure = false;
      const owner = d.inputs((workspace, rawResource) => {
        pending++;
        const task = (async () => {try {
          if (workspace !== workspaceId || !current()) fail("headless.forbidden");
          const resource = readHeadlessSystemResourceReference(copy(rawResource)), key = headlessSystemBuildResourceKey(resource); freeze(resource);
          if (pending > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT || !seen.has(key) && seen.size >= HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail("headless.forbidden");
          seen.add(key); if (resource.kind === "model-record") required.add("model:read");
          if (!await allowed()) fail("headless.forbidden"); await d.resource(workspaceId, resource);
          if (!await allowed()) fail("headless.forbidden"); observed.set(key, resource);
        } catch {resourceFailure = true; live = false; fail("headless.forbidden");} finally {pending--;}})();
        void task.catch(() => {}); return task;
      });
      if (types.isPromise(owner)) void Promise.prototype.then.call(owner, undefined, () => {});
      const readInputs = capture<ReturnType<HeadlessSystemOperationPreparationOptions["getInputs"]>["execute"]>(owner, "execute"); if (!readInputs) fail();
      const selected: HeadlessSystemLifecycleInputsRequest = {version: request.version, operation: "systems.lifecycle-inputs",
        input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId, selection: {kind: "release", releaseId}}}; freeze(selected);
      const readSource = async () => {
        if (!await allowed()) fail("headless.forbidden");
        const response = await readInputs(selected, child); if (!await allowed()) fail("headless.forbidden");
        const envelope = row(copy(response), ["ok", "value", "code"], ["ok"]);
        if (envelope.ok !== true) fail(envelope.code === "headless.forbidden" ? "headless.forbidden" : "headless.source-not-ready");
        row(envelope, ["ok", "value"]); const value = readHeadlessSystemLifecycleInputs(envelope.value, selected); freeze(value);
        if (value.kind !== "release") fail();
        if (resourceFailure || pending || value.resources.some(resource => !isDeepStrictEqual(observed.get(headlessSystemBuildResourceKey(resource)), resource))) fail("headless.forbidden");
        return value;
      };
      const readStatus = async () => {
        if (!await allowed()) fail("headless.forbidden");
        const target = {version: request.version, operation: "systems.read-lifecycle", input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId, releaseId}} as const; freeze(target);
        const result = readHeadlessPublishedSystemLifecycleReply(copy(await d.status(target, child)), target);
        if (!await allowed()) fail("headless.forbidden");
        if (!result.ok) fail(result.code);
        if (result.value.revision !== request.input.expectedRevision || !result.value.eligibleActions.includes(request.input.action)) fail("headless.stale");
        return result.value;
      };
      const readPolicy = async () => {
        if (!await allowed()) fail("headless.forbidden");
        const rawPolicy = d.policy(); if (types.isPromise(rawPolicy)) {void Promise.prototype.then.call(rawPolicy, undefined, () => {}); fail();}
        const value = hostPolicy(rawPolicy); if (!await allowed()) fail("headless.forbidden"); return value;
      };
      const readOperationPolicy = async (host: ReturnType<typeof hostPolicy>) => {
        if (!await allowed()) fail("headless.forbidden");
        const source: unknown = await d.deployment(d.organizationId, workspaceId, releaseId, host.hostTargetId);
        if (!await allowed()) fail("headless.forbidden");
        if (request.input.action === "install") {
          if (source !== undefined) fail("headless.stale");
          return {binding: {kind: "not-installed", organizationId: d.organizationId, workspaceId, releaseId, hostTargetId: host.hostTargetId},
            policy: host.installationPolicy};
        }
        if (!source) fail("headless.stale");
        if (typeof source !== "object" || types.isProxy(source) || Array.isArray(source)) fail();
        // Select only original scoped identity, freshness and persisted policy.
        // Never copy private runtime descriptors, diagnostics or storage data.
        const field = (name: string, optional = false): unknown => {
          const descriptor = Object.getOwnPropertyDescriptor(source, name);
          if (!descriptor && optional) return undefined;
          if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) fail(); return descriptor.value;
        };
        const hostTargetId = field("hostTargetId", true), originalTarget = resolveSystemDeploymentHostTargetId({
          hostTargetId: hostTargetId as string | undefined,
          deploymentProfile: (hostTargetId == null ? field("deploymentProfile") : undefined) as SystemPublishedLifecycleHostPolicy["deploymentProfile"],
        });
        if (field("organizationId") !== d.organizationId || field("workspaceId") !== workspaceId ||
            field("releaseId") !== releaseId || originalTarget !== host.hostTargetId) fail("headless.source-not-ready");
        const revision = field("revision"); if (!Number.isSafeInteger(revision) || (revision as number) < 0) fail();
        return {binding: {kind: "installed", organizationId: d.organizationId, workspaceId, releaseId, hostTargetId: host.hostTargetId,
          deploymentId: label(field("deploymentId")), revision}, policy: operationPolicy(field("policy"))};
      };
      const beforePolicy = await readPolicy(), before = await readSource(), status = await readStatus();
      if (status.systemId !== before.systemId || status.revisionId !== before.revisionId) fail("headless.source-not-ready");
      const effective = await readOperationPolicy(beforePolicy), after = await readSource(), afterStatus = await readStatus(), afterPolicy = await readPolicy(),
        afterEffective = await readOperationPolicy(afterPolicy);
      if (!isDeepStrictEqual(before, after) || !isDeepStrictEqual(status, afterStatus) || !isDeepStrictEqual(beforePolicy, afterPolicy) ||
          !isDeepStrictEqual(effective, afterEffective)) fail("headless.stale");
      for (const resource of observed.values()) {await d.resource(workspaceId, resource); if (!await allowed()) fail("headless.forbidden");}
      const limits = effective.policy.quotas, hostPolicyDigest = digest(beforePolicy), operationPolicyDigest = digest(effective),
        intent = {...request.input, lifecycle: status, lockDigest: before.lockDigest, releaseDigest: before.releaseDigest,
          hostPolicyDigest, operationPolicyDigest, resources: before.resources, limits},
        preparationDigest = digest(intent);
      const value = readHeadlessPreparedSystemOperation({workspaceId, effects: "none", approval: "required", artifactIntegrity: "not-checked", executionReadiness: "not-checked",
        requiredScopes: scopes(), summary: headlessSystemOperationEffects(request.input.action),
        proposal: {sourceFingerprint: `sha256:${preparationDigest}`, request: {version: request.version, operation: "systems.invoke-lifecycle", input: {...intent, preparationDigest}}}}, request);
      if (!await allowed() || resourceFailure || pending) fail("headless.forbidden"); freeze(value); return {ok: true, value};
    } catch (error) {return {ok: false, code: !current() ? "headless.forbidden" : error instanceof Failure ? error.code : "headless.unavailable"};}
    finally {open = false;}
  }});
}
