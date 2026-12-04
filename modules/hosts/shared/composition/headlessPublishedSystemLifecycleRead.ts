import {isDeepStrictEqual, types} from "node:util";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import type {WorkspaceId} from "../../../contracts/workspace";
import {isSystemBuilderStatus} from "../../../contracts/system-builder";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {SYSTEM_PUBLISHED_LIFECYCLE_SCHEMA_VERSION} from "../../../contracts/system-deployment";
import {HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES, HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT,
  isDesktopHeadlessClientId, readHeadlessSystemResourceReference,
  readHeadlessSystemLifecycleInputs, headlessSystemBuildResourceKey,
  readHeadlessPublishedSystemLifecycleRequest, readHeadlessPublishedSystemLifecycle,
  type HeadlessPublishedSystemLifecycleReadScope, type HeadlessPublishedSystemLifecycleReply,
  type HeadlessPublishedSystemLifecycleFailure, type HeadlessSystemResourceReference,
  type HeadlessSystemLifecycleInputsRequest, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import type {SystemBuilderRepositoryPort} from "../../../application/ports/system-builder";
import type {ReadHeadlessSystemLifecycleInputsUseCase, HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import type {ReadSystemPublishedLifecycleUseCase} from "../../../application/use-cases/system-deployment";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";

type Observer = (workspaceId: WorkspaceId, resource: HeadlessSystemResourceReference) => Promise<void>;
type InputReader = {readonly execute: (...args: Parameters<ReadHeadlessSystemLifecycleInputsUseCase["execute"]>) => ReturnType<ReadHeadlessSystemLifecycleInputsUseCase["execute"]>};
type LifecycleReader = {readonly execute: (...args: Parameters<ReadSystemPublishedLifecycleUseCase["execute"]>) => ReturnType<ReadSystemPublishedLifecycleUseCase["execute"]>};
export interface HeadlessPublishedSystemLifecycleReadOptions {
  readonly organizationId: OrganizationId;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly lifecycleAccess: {authorize(workspaceId: WorkspaceId, scopes: readonly HeadlessPublishedSystemLifecycleReadScope[]): Promise<boolean>};
  readonly resourceAccess: {authorize: Observer};
  /** Original readonly repository in the same concrete owner as the lifecycle reader. */
  readonly systems: Pick<SystemBuilderRepositoryPort, "readRecord">;
  /** Already configured original readonly owners. Neither factory may initialize runtime/catalog/storage state. */
  readonly getInputs: (observe: Observer) => InputReader;
  readonly getLifecycle: () => LifecycleReader;
}
const forbidden: HeadlessPublishedSystemLifecycleFailure = {ok: false, code: "headless.forbidden"};
const unavailable: HeadlessPublishedSystemLifecycleFailure = {ok: false, code: "headless.unavailable"};
class Failure extends Error {
  constructor(readonly code: HeadlessPublishedSystemLifecycleFailure["code"]) {super("Published System status is unavailable.");}
}
function fail(code: HeadlessPublishedSystemLifecycleFailure["code"] = "headless.unavailable"): never {throw new Failure(code);}
function discard(value: unknown) {if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});}
function row(raw: unknown, keys: readonly string[], required: readonly string[] = keys) {
  if (types.isProxy(raw)) fail();
  const value = readStrictPassiveRecord(raw, keys);
  if (required.some(key => !Object.prototype.hasOwnProperty.call(value, key))) fail();
  return value;
}
function payload(raw: unknown) {
  const value = row(raw, ["ok", "value", "error", "code"], ["ok"]);
  if (value.ok !== true) fail(value.code === "headless.forbidden" ? "headless.forbidden" : "headless.source-not-ready");
  row(value, ["ok", "value"]); return value.value;
}

/** Private response adapter only. Command services, public routes and window/runtime ports are absent.
 * The eventual concrete transport must still publish under its original current channel/owned-view fence. */
export function composeHeadlessPublishedSystemLifecycleRead(options: HeadlessPublishedSystemLifecycleReadOptions) {
  let configured: {
    organizationId: OrganizationId; access: WorkspaceAssetAccessPort["authorize"];
    authorize: HeadlessPublishedSystemLifecycleReadOptions["lifecycleAccess"]["authorize"];
    resource: Observer; inputs: HeadlessPublishedSystemLifecycleReadOptions["getInputs"];
    lifecycle: HeadlessPublishedSystemLifecycleReadOptions["getLifecycle"];
    readSystem: SystemBuilderRepositoryPort["readRecord"];
  } | undefined;
  try {
    const value = row(options, ["organizationId", "workspaceAccess", "lifecycleAccess", "resourceAccess", "systems", "getInputs", "getLifecycle"]);
    const access = capture<WorkspaceAssetAccessPort["authorize"]>(value.workspaceAccess, "authorize"),
      authorize = capture<HeadlessPublishedSystemLifecycleReadOptions["lifecycleAccess"]["authorize"]>(value.lifecycleAccess, "authorize"),
      resource = capture<Observer>(value.resourceAccess, "authorize"), inputs = capture<HeadlessPublishedSystemLifecycleReadOptions["getInputs"]>(options, "getInputs"),
      lifecycle = capture<HeadlessPublishedSystemLifecycleReadOptions["getLifecycle"]>(options, "getLifecycle"),
      readSystem = capture<SystemBuilderRepositoryPort["readRecord"]>(value.systems, "readRecord");
    if (isOrganizationId(value.organizationId) && access && authorize && resource && inputs && lifecycle && readSystem)
      configured = {organizationId: value.organizationId, access, authorize, resource, inputs, lifecycle, readSystem};
  } catch { /* Incomplete or active configuration remains unavailable, without a fallback. */ }
  return Object.freeze({async execute(raw: unknown, authority: HeadlessSystemLifecycleAuthority): Promise<HeadlessPublishedSystemLifecycleReply> {
    let open = true, live = true, current = () => false;
    try {
      const d = configured; if (!d) return unavailable;
      const caller = row(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), context = caller.context,
        actor = row(context, ["organizationId", "principalId", "workspaceId"]);
      if (actor.organizationId !== d.organizationId || !isDesktopHeadlessClientId(caller.clientId)) return forbidden;
      if (typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() ||
          actor.principalId.length > 160 || /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId)) return forbidden;
      const principalId = actor.principalId;
      const parsed = readHeadlessPublishedSystemLifecycleRequest(copy(raw), caller.hostIncarnationId as HeadlessHostIncarnationId);
      if (!parsed.ok) return parsed;
      const request = parsed.request; freeze(request); const {workspaceId, releaseId} = request.input;
      if (actor.workspaceId !== workspaceId) return forbidden;
      const fence = capture<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"),
        policy = capture<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed");
      if (!fence || !policy) return unavailable;
      const same = () => {
        const actual = row(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]),
          who = row(context, ["organizationId", "principalId", "workspaceId"]);
        return actual.context === context && actual.hostIncarnationId === caller.hostIncarnationId && actual.clientId === caller.clientId &&
          actual.isCurrent === caller.isCurrent && actual.stillAllowed === caller.stillAllowed && who.organizationId === d.organizationId &&
          who.principalId === principalId && who.workspaceId === workspaceId;
      };
      current = () => {try {if (!live || !open || !same()) return live = false;
        const value: unknown = fence(); discard(value); return live = value === true && same();} catch {return live = false;}};
      const required = new Set<HeadlessPublishedSystemLifecycleReadScope>(HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES.filter(scope => scope !== "model:read"));
      const scopes = () => Object.freeze(HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES.filter(scope => required.has(scope)));
      const allowed = async () => {
        try {
          if (!current() || await policy() !== true || !current()) return live = false;
          await d.access(workspaceId, "headless.systems.read-lifecycle", "asset:read");
          return live = current() && await d.authorize(workspaceId, scopes()) === true && current() && await policy() === true && current();
        } catch {return live = false;}
      };
      if (!await allowed()) return forbidden;
      const observed = new Map<string, HeadlessSystemResourceReference>(), seen = new Map<string, HeadlessSystemResourceReference>();
      let pending = 0, resourceFailure = false;
      const observe: Observer = (workspace, rawResource) => {
        pending++;
        const task = (async () => {try {
          if (workspace !== workspaceId || !current()) fail("headless.forbidden");
          const resource = readHeadlessSystemResourceReference(copy(rawResource)), key = headlessSystemBuildResourceKey(resource); freeze(resource);
          if (pending > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT ||
              (!seen.has(key) && seen.size >= HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) ||
              seen.has(key) && !isDeepStrictEqual(seen.get(key), resource)) fail("headless.forbidden");
          seen.set(key, resource);
          if (resource.kind === "model-record") required.add("model:read");
          if (!await allowed()) fail("headless.forbidden");
          await d.resource(workspaceId, resource); if (!await allowed()) fail("headless.forbidden");
          observed.set(key, resource);
        } catch {resourceFailure = true; live = false; fail("headless.forbidden");} finally {pending--;}})();
        void task.catch(() => {}); return task;
      };
      const inputOwner = d.inputs(observe); discard(inputOwner);
      const readInputs = capture<ReadHeadlessSystemLifecycleInputsUseCase["execute"]>(inputOwner, "execute");
      if (!readInputs) return unavailable;
      if (!await allowed()) return forbidden;
      const child: HeadlessSystemLifecycleAuthority = {hostIncarnationId: request.input.hostIncarnationId, clientId: caller.clientId as string,
        context: {organizationId: d.organizationId, principalId, workspaceId}, isCurrent: current, stillAllowed: allowed}; freeze(child);
      const selected: HeadlessSystemLifecycleInputsRequest = {version: request.version, operation: "systems.lifecycle-inputs",
        input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId, selection: {kind: "release", releaseId}}}; freeze(selected);
      const read = async () => {
        if (!await allowed()) fail("headless.forbidden");
        const result = await readInputs(selected, child); if (!current()) fail("headless.forbidden");
        const value = readHeadlessSystemLifecycleInputs(copy(payload(result)), selected); freeze(value);
        if (value.kind !== "release" || value.releaseId !== releaseId || value.workspaceId !== workspaceId) fail();
        if (resourceFailure || pending) fail("headless.forbidden");
        if (!await allowed() || resourceFailure || pending || value.resources.some(resource =>
          !isDeepStrictEqual(observed.get(headlessSystemBuildResourceKey(resource)), resource))) fail("headless.forbidden");
        return value;
      };
      const before = await read();
      const activeSource = async () => {
        if (!await allowed()) fail("headless.forbidden");
        const source: unknown = await d.readSystem(workspaceId, before.systemId);
        if (!await allowed()) fail("headless.forbidden");
        if (!source || typeof source !== "object" || types.isProxy(source) || Array.isArray(source)) fail("headless.source-not-ready");
        // Select only original identity and activity scalars. Composition may be
        // large/private and a release need not be the latest draft revision.
        const field = (name: string): unknown => {
          const descriptor = Object.getOwnPropertyDescriptor(source, name);
          if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) fail("headless.source-not-ready");
          return descriptor.value;
        };
        const status = field("status");
        if (field("targetWorkspaceId") !== workspaceId || field("systemId") !== before.systemId ||
            !isSystemBuilderStatus(status) || status === "archived") fail("headless.source-not-ready");
      };
      await activeSource();
      const lifecycleOwner = d.lifecycle(); discard(lifecycleOwner);
      const readLifecycle = capture<ReadSystemPublishedLifecycleUseCase["execute"]>(lifecycleOwner, "execute");
      if (!readLifecycle) return unavailable;
      if (!await allowed()) return forbidden;
      const originalQuery = {organizationId: d.organizationId, workspaceId, actorId: principalId, releaseId}; freeze(originalQuery);
      const original = await readLifecycle(originalQuery); if (!await allowed()) return forbidden;
      const value = row(payload(original), ["schemaVersion", "releaseId", "state", "revision", "eligibleActions", "health", "runtimeKind", "launchDescriptor", "diagnostics"],
        ["schemaVersion", "releaseId", "state", "revision", "eligibleActions", "health", "diagnostics"]);
      if (value.schemaVersion !== SYSTEM_PUBLISHED_LIFECYCLE_SCHEMA_VERSION || value.releaseId !== releaseId) return unavailable;
      const result = readHeadlessPublishedSystemLifecycle(copy({workspaceId, releaseId, systemId: before.systemId, revisionId: before.revisionId,
        effects: "none", executionReadiness: "not-checked", operationalAuthority: "not-granted", state: value.state, revision: value.revision,
        eligibleActions: value.eligibleActions, health: value.health, ...(value.runtimeKind === undefined ? {} : {runtimeKind: value.runtimeKind})}), request);
      const after = await read(); if (!isDeepStrictEqual(before, after)) fail("headless.source-not-ready");
      for (const resource of observed.values()) {await d.resource(workspaceId, resource); if (!await allowed()) return forbidden;}
      await activeSource();
      if (!await allowed() || resourceFailure || pending) return forbidden;
      const reply = {ok: true, operation: request.operation, value: result} as const; freeze(reply); return reply;
    } catch (error) {return !current() ? forbidden : error instanceof Failure ? {ok: false, code: error.code} : unavailable;}
    finally {open = false;}
  }});
}
