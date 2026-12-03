import {types} from "node:util";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {normalizeSystemBuildDigest, normalizeSystemBuildArtifactId, normalizeSystemBuildArtifactKind} from "../../../contracts/system-build";
import {HEADLESS_SYSTEM_RELEASE_SCOPES, HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT, isDesktopHeadlessClientId,
  readHeadlessSystemReleasePreparationRequest, readHeadlessSystemReleaseComparisonRequest,
  readHeadlessPreparedSystemRelease, readHeadlessComparedSystemReleases, readHeadlessSystemLifecycleInputs,
  readHeadlessSystemTestTaskResult, readHeadlessSystemResourceReference, readHeadlessSystemLifecycleIdentity, headlessSystemBuildResourceKey,
  type HeadlessSystemReleaseScope, type HeadlessSystemResourceReference, type HeadlessSystemLifecycleInputsRequest,
  type HeadlessSystemLifecycleInputs, type HeadlessSystemReleasePreparationRequest, type HeadlessSystemReleaseComparisonRequest,
  type HeadlessSystemTestTaskRequest, type HeadlessRecordedSystemReleaseTest,
  type HeadlessHostIncarnationId} from "../../../contracts/headless";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {ReadHeadlessSystemLifecycleInputsUseCase, HeadlessSystemLifecycleAuthority} from "../system-builder/headless-system-lifecycle-inputs.use-case";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method,
  freezeHeadlessAssetPlanningData as freeze} from "../asset/headless-asset-planning-data";
import type {PrepareSystemReleaseUseCase, CompareSystemReleasesUseCase} from "./system-build-use-cases";

type Observer = (workspaceId: WorkspaceId, resource: HeadlessSystemResourceReference) => Promise<void>;
type TestReader = {execute(request: HeadlessSystemTestTaskRequest, authority: HeadlessSystemLifecycleAuthority): Promise<unknown>};
type Dependencies = {
  readonly organizationId: OrganizationId;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly releaseAccess: {authorize(workspaceId: WorkspaceId, scopes: readonly HeadlessSystemReleaseScope[]): Promise<boolean>};
  readonly resourceAccess: {authorize: Observer};
  /** Original read-only owners only; never initialize a catalog, worker or runtime. */
  readonly getInputs: (observe: Observer) => Pick<ReadHeadlessSystemLifecycleInputsUseCase, "execute">;
  readonly getPreparation: () => Pick<PrepareSystemReleaseUseCase, "execute">;
  readonly getComparison?: () => Pick<CompareSystemReleasesUseCase, "execute">;
  readonly getTestTask?: () => TestReader;
  readonly digest: (value: string) => string;
};
type Request = HeadlessSystemReleasePreparationRequest | HeadlessSystemReleaseComparisonRequest;
type Code = "headless.forbidden" | "headless.unavailable" | "headless.not-ready" | "headless.stale" | "headless.invalid-request";
type Fault = {readonly ok: false; readonly code: Code};
const forbidden: Fault = {ok: false, code: "headless.forbidden"}, unavailable: Fault = {ok: false, code: "headless.unavailable"};
class Failure extends Error {constructor(readonly code: Code) {super("System release metadata is unavailable.");}}
function fail(code: Code = "headless.unavailable"): never {throw new Failure(code);}
function record(raw: unknown, keys: readonly string[], required: readonly string[] = keys) {
  if (types.isProxy(raw)) fail(); const result = readStrictPassiveRecord(raw, keys);
  if (required.some(key => !Object.prototype.hasOwnProperty.call(result, key))) fail(); return result;
}
function discard(raw: unknown) {if (types.isPromise(raw)) void Promise.prototype.then.call(raw, undefined, () => {});}
function canonical(raw: unknown): string {
  return JSON.stringify(raw, (_key, value: unknown) => !value || typeof value !== "object" || Array.isArray(value) ? value
    : Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
}
function envelope(raw: unknown) {
  const value = record(raw, ["ok", "value", "error", "code"], ["ok"]);
  if (value.ok !== true) fail(value.code === "headless.forbidden" ? "headless.forbidden" : "headless.not-ready");
  record(value, ["ok", "value"]); return value.value;
}
const lockKeys = ["schemaVersion", "systemId", "systemRevisionId", "systemRevisionDigest", "deploymentProfile", "hostApiVersion", "runtimeAbiVersion",
  "toolchainProfile", "policyCompilerVersion", "workflowCompilerVersion", "schemaCompilerVersion", "resolvedImplementations",
  "runtimeResourceBindings", "runtimeInteractionBindings", "runtimeFormActions"];
/** Select metadata before copying. Private implementation/facet bodies never
 * enter a planning DTO or its small-copy budget. Their recorded digest is not
 * a physical-integrity proof; the actual approval must verify original inputs. */
function candidate(raw: unknown, request: HeadlessSystemReleasePreparationRequest) {
  const p = record(envelope(raw), ["effects", "approval", "artifactIntegrity", "executionReadiness", "buildRevision", "candidate"]);
  if (p.effects !== "none" || p.approval !== "required" || p.artifactIntegrity !== "not-checked" || p.executionReadiness !== "not-checked") fail();
  const c = record(p.candidate, ["releaseId", "targetWorkspaceId", "systemId", "systemRevisionId", "sourceBuildId", "lockDigest", "releaseDigest", "lock", "artifacts", "compatibility", "assurance"]);
  const t = request.input;
  if (p.buildRevision !== t.buildRevision || c.targetWorkspaceId !== t.workspaceId || c.systemId !== t.systemId || c.systemRevisionId !== t.revisionId ||
      c.sourceBuildId !== t.buildId || c.lockDigest !== t.lockDigest) fail("headless.stale");
  const lock = record(c.lock, lockKeys, ["schemaVersion", "systemId", "systemRevisionId", "systemRevisionDigest", "deploymentProfile", "hostApiVersion",
    "toolchainProfile", "policyCompilerVersion", "workflowCompilerVersion", "schemaCompilerVersion", "resolvedImplementations"]);
  if (lock.schemaVersion !== "1.0" || lock.systemId !== t.systemId || lock.systemRevisionId !== t.revisionId ||
      typeof lock.systemRevisionDigest !== "string" || normalizeSystemBuildDigest(lock.systemRevisionDigest) !== lock.systemRevisionDigest) fail();
  const artifacts = copy(c.artifacts);
  if (!Array.isArray(artifacts) || artifacts.length > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail();
  for (const rawArtifact of artifacts) {
    const artifact = record(rawArtifact, ["artifactId", "kind", "digest", "mediaType", "sizeBytes"]);
    const id = readHeadlessSystemLifecycleIdentity(artifact.artifactId);
    if (normalizeSystemBuildArtifactId(id) !== id || typeof artifact.kind !== "string" || normalizeSystemBuildArtifactKind(artifact.kind) !== artifact.kind ||
        typeof artifact.mediaType !== "string" || artifact.mediaType.length > 160 || !/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(artifact.mediaType)) fail();
    if (typeof artifact.digest !== "string" || normalizeSystemBuildDigest(artifact.digest) !== artifact.digest ||
        !Number.isSafeInteger(artifact.sizeBytes) || (artifact.sizeBytes as number) < 0) fail();
  }
  const result = copy({buildRevision: p.buildRevision, releaseId: c.releaseId, workspaceId: c.targetWorkspaceId, systemId: c.systemId,
    revisionId: c.systemRevisionId, buildId: c.sourceBuildId, lockDigest: c.lockDigest, releaseDigest: c.releaseDigest,
    revisionDigest: lock.systemRevisionDigest, artifacts, compatibility: c.compatibility, assurance: c.assurance}) as {
      buildRevision: number; releaseId: unknown; workspaceId: WorkspaceId; systemId: unknown; revisionId: unknown; buildId: unknown;
      lockDigest: unknown; releaseDigest: unknown; revisionDigest: string; artifacts: unknown[]; compatibility: unknown; assurance: unknown};
  freeze(result); return result;
}

/** Private preparation only. Actual Root publication and separate release
 * approval must still use the original current-policy, immutable-write owner. */
export class PrepareHeadlessSystemReleaseUseCase {
  constructor(private readonly dependencies: Dependencies) {}
  execute(raw: unknown, authority: HeadlessSystemLifecycleAuthority) {
    return this.run(raw, authority, readHeadlessSystemReleasePreparationRequest, async session => {
      const request = session.request, before = await session.read({kind: "build", buildId: request.input.buildId});
      if (before.kind !== "build") fail();
      if (before.buildStatus !== "succeeded" || before.cancellationRequested || !before.lockDigest) fail("headless.not-ready");
      if (before.systemId !== request.input.systemId || before.revisionId !== request.input.revisionId ||
          before.buildRevision !== request.input.buildRevision || before.lockDigest !== request.input.lockDigest) fail("headless.stale");
      const prepare = session.prepare; if (!prepare) fail();
      const query = {workspaceId: request.input.workspaceId, buildId: request.input.buildId}; freeze(query);
      const readCandidate = async () => {
        if (!await session.allowed()) fail("headless.forbidden");
        const original = await prepare(query); if (!session.current()) fail("headless.forbidden");
        const value = candidate(original, request); if (!await session.allowed()) fail("headless.forbidden"); return value;
      };
      const first = await readCandidate();
      if (first.artifacts.length !== before.outputCount + before.evidenceCount) fail("headless.stale");
      const readTest = async () => {
        if (!request.input.testTaskId) return null;
        if (!session.test) fail();
        const query: HeadlessSystemTestTaskRequest = {version: request.version, operation: "systems.test-task",
          input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId: request.input.workspaceId,
            selection: {kind: "task", taskId: request.input.testTaskId}}}; freeze(query);
        if (!await session.allowed()) fail("headless.forbidden");
        const original = await session.test(query, session.authority); if (!session.current()) fail("headless.forbidden");
        const result = readHeadlessSystemTestTaskResult(copy(original), query);
        if (!result.ok) fail(); const value = result.value; freeze(value);
        if (!await session.allowed()) fail("headless.forbidden");
        if (value.state !== "succeeded" || value.cleanup !== "confirmed" || value.cancellationRequested || !value.report || !value.evidence) fail("headless.not-ready");
        if (value.source.systemId !== request.input.systemId || value.source.revisionId !== request.input.revisionId || value.source.buildId !== request.input.buildId ||
            value.source.lockDigest !== request.input.lockDigest || value.source.manifestDigest !== before.manifestDigest) fail("headless.stale");
        return value;
      };
      const test = await readTest(), second = await readCandidate(), after = await session.read({kind: "build", buildId: request.input.buildId}), finalTest = await readTest();
      if (canonical(before) !== canonical(after) || canonical(first) !== canonical(second) || canonical(test) !== canonical(finalTest)) fail("headless.stale");
      const recordedTest: HeadlessRecordedSystemReleaseTest | null = test?.report && test.evidence ? {
        taskId: test.taskId, profileId: test.profileId, manifestDigest: test.source.manifestDigest, evidenceDigest: test.evidence.digest,
        passed: test.report.counts.passed, notApplicable: test.report.counts.notApplicable, integrity: "not-checked"} : null;
      const preparationDigest = session.hash({target: request.input, build: before, candidate: first, test, scopes: session.scopes()});
      return readHeadlessPreparedSystemRelease(copy({workspaceId: request.input.workspaceId, effects: "none", approval: "required", artifactIntegrity: "not-checked",
        executionReadiness: "not-checked", destination: {kind: "workspace-release", workspaceId: request.input.workspaceId}, compatibility: first.compatibility,
        requiredScopes: session.scopes(), summary: {outputCount: before.outputCount, evidenceCount: before.evidenceCount, resourceCount: before.resources.length, assurance: first.assurance},
        recordedTest, proposal: {sourceFingerprint: `sha256:${preparationDigest}`, request: {version: request.version, operation: "systems.approve-release",
          input: {...request.input, releaseId: first.releaseId, releaseDigest: first.releaseDigest, artifactSetDigest: `sha256:${session.hash(first.artifacts)}`,
            preparationDigest, resources: before.resources}}}}), request);
    });
  }
  compare(raw: unknown, authority: HeadlessSystemLifecycleAuthority) {
    return this.run(raw, authority, readHeadlessSystemReleaseComparisonRequest, async session => {
      const request = session.request;
      const read = async (releaseId: typeof request.input.leftReleaseId) => {
        const value = await session.read({kind: "release", releaseId}); if (value.kind !== "release") fail(); return value;
      };
      const left = await read(request.input.leftReleaseId), right = await read(request.input.rightReleaseId);
      if (!session.compare) fail();
      const query = {workspaceId: request.input.workspaceId, leftReleaseId: request.input.leftReleaseId, rightReleaseId: request.input.rightReleaseId}; freeze(query);
      if (!await session.allowed()) fail("headless.forbidden");
      const original = await session.compare(query); if (!session.current()) fail("headless.forbidden");
      const comparison = copy(envelope(original)); if (!await session.allowed()) fail("headless.forbidden");
      const finalLeft = await read(request.input.leftReleaseId), finalRight = await read(request.input.rightReleaseId);
      if (canonical(left) !== canonical(finalLeft) || canonical(right) !== canonical(finalRight)) fail("headless.stale");
      const summary = (value: typeof left) => ({releaseId: value.releaseId, systemId: value.systemId, revisionId: value.revisionId,
        lockDigest: value.lockDigest, releaseDigest: value.releaseDigest});
      return readHeadlessComparedSystemReleases(copy({workspaceId: request.input.workspaceId, effects: "none", artifactIntegrity: "not-checked",
        left: summary(left), right: summary(right), comparison}), request);
    });
  }
  private async run<P extends Request, V>(raw: unknown, authority: HeadlessSystemLifecycleAuthority,
    parse: (raw: unknown, host: HeadlessHostIncarnationId) => {ok: true; request: P} | Fault,
    body: (session: {request: P; authority: HeadlessSystemLifecycleAuthority; current: () => boolean; allowed: () => Promise<boolean>;
      read: (selection: HeadlessSystemLifecycleInputsRequest["input"]["selection"]) => Promise<HeadlessSystemLifecycleInputs>;
      hash: (value: unknown) => string; scopes: () => HeadlessSystemReleaseScope[];
      prepare: PrepareSystemReleaseUseCase["execute"] | undefined; compare: CompareSystemReleasesUseCase["execute"] | undefined;
      test: TestReader["execute"] | undefined}) => Promise<V>) {
    let live = true, open = true, current = () => false;
    try {
      const caller = record(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), context = caller.context,
        actor = record(context, ["organizationId", "principalId", "workspaceId"]), d = this.dependencies, organizationId = d.organizationId;
      if (!isOrganizationId(organizationId) || actor.organizationId !== organizationId || !isDesktopHeadlessClientId(caller.clientId) ||
          typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() || actor.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId)) return forbidden;
      const parsed = parse(copy(raw), caller.hostIncarnationId as HeadlessHostIncarnationId); if (!parsed.ok) return parsed;
      const request = parsed.request; freeze(request); const {workspaceId} = request.input;
      if (actor.workspaceId !== workspaceId) return forbidden;
      const fence = method<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"), policy = method<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed"),
        access = method<WorkspaceAssetAccessPort["authorize"]>(d.workspaceAccess, "authorize"), releaseAccess = method<Dependencies["releaseAccess"]["authorize"]>(d.releaseAccess, "authorize"),
        resourceAccess = method<Observer>(d.resourceAccess, "authorize"), getInputs = method<Dependencies["getInputs"]>(d, "getInputs"), digest = method<Dependencies["digest"]>(d, "digest"),
        getPreparation = request.operation === "systems.prepare-release" ? method<Dependencies["getPreparation"]>(d, "getPreparation") : undefined,
        getComparison = request.operation === "systems.compare-releases" ? method<NonNullable<Dependencies["getComparison"]>>(d, "getComparison") : undefined,
        getTest = request.operation === "systems.prepare-release" && request.input.testTaskId ? method<NonNullable<Dependencies["getTestTask"]>>(d, "getTestTask") : undefined;
      if (!fence || !policy || !access || !releaseAccess || !resourceAccess || !getInputs || !digest ||
          request.operation === "systems.prepare-release" && !getPreparation || request.operation === "systems.compare-releases" && !getComparison ||
          request.operation === "systems.prepare-release" && request.input.testTaskId && !getTest) return unavailable;
      const same = () => {
        const a = record(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), who = record(context, ["organizationId", "principalId", "workspaceId"]);
        return a.context === context && a.hostIncarnationId === caller.hostIncarnationId && a.clientId === caller.clientId && a.isCurrent === caller.isCurrent &&
          a.stillAllowed === caller.stillAllowed && who.organizationId === actor.organizationId && who.principalId === actor.principalId && who.workspaceId === workspaceId;
      };
      current = () => {try {if (!live || !open || !same()) return live = false; const result: unknown = fence(); discard(result); return live = result === true && same();} catch {return live = false;}};
      const required = new Set<HeadlessSystemReleaseScope>(HEADLESS_SYSTEM_RELEASE_SCOPES.filter(scope => scope !== "model:read" &&
        (request.operation === "systems.prepare-release" || !scope.endsWith(":write"))));
      const scopes = () => HEADLESS_SYSTEM_RELEASE_SCOPES.filter(scope => required.has(scope));
      const allowed = async () => {
        try {
          if (!current() || await policy() !== true || !current()) return live = false;
          await access(workspaceId, `headless.${request.operation}`, "asset:read"); if (!current()) return false;
          if (request.operation === "systems.prepare-release") {await access(workspaceId, `headless.${request.operation}`, "asset:write"); if (!current()) return false;}
          const value = scopes(); freeze(value); return live = await releaseAccess(workspaceId, value) === true && current() && await policy() === true && current();
        } catch {return live = false;}
      };
      if (!await allowed()) return forbidden;
      const observed = new Map<string, HeadlessSystemResourceReference>(), reserved = new Set<string>(); let pending = 0, resourceFailure = false;
      const observe: Observer = async (workspace, rawResource) => {
        pending++;
        try {
          if (workspace !== workspaceId || !current()) fail("headless.forbidden");
          const resource = readHeadlessSystemResourceReference(copy(rawResource));
          const key = headlessSystemBuildResourceKey(resource);
          if (!reserved.has(key) && reserved.size >= HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail(); reserved.add(key); freeze(resource);
          if (resource.kind === "model-record") required.add("model:read");
          if (!await allowed()) fail("headless.forbidden"); await resourceAccess(workspaceId, resource);
          if (!await allowed()) fail("headless.forbidden"); observed.set(key, resource);
        } catch (error) {resourceFailure = true; throw error;} finally {pending--;}
      };
      const inputOwner = getInputs(observe); discard(inputOwner);
      const inputRead = method<ReadHeadlessSystemLifecycleInputsUseCase["execute"]>(inputOwner, "execute"); if (!inputRead) return unavailable;
      const preparationOwner = getPreparation?.(), comparisonOwner = getComparison?.(), testOwner = getTest?.();
      for (const owner of [preparationOwner, comparisonOwner, testOwner]) discard(owner);
      const prepare = preparationOwner && method<PrepareSystemReleaseUseCase["execute"]>(preparationOwner, "execute"),
        compare = comparisonOwner && method<CompareSystemReleasesUseCase["execute"]>(comparisonOwner, "execute"), test = testOwner && method<TestReader["execute"]>(testOwner, "execute");
      if (getPreparation && !prepare || getComparison && !compare || getTest && !test) return unavailable;
      const child: HeadlessSystemLifecycleAuthority = {hostIncarnationId: request.input.hostIncarnationId, clientId: caller.clientId as string,
        context: {organizationId, principalId: actor.principalId, workspaceId}, isCurrent: current, stillAllowed: allowed}; freeze(child);
      const read = async (selection: HeadlessSystemLifecycleInputsRequest["input"]["selection"]) => {
        if (!await allowed()) fail("headless.forbidden");
        const query: HeadlessSystemLifecycleInputsRequest = {version: request.version, operation: "systems.lifecycle-inputs",
          input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId, selection}}; freeze(query);
        const original = await inputRead(query, child); if (!current()) fail("headless.forbidden");
        const value = readHeadlessSystemLifecycleInputs(copy(envelope(original)), query); freeze(value);
        if (!await allowed() || resourceFailure || pending || value.resources.some(resource => !observed.has(headlessSystemBuildResourceKey(resource)))) fail("headless.forbidden");
        return value;
      };
      const hash = (value: unknown) => {const output: unknown = digest(canonical(value)); discard(output); if (typeof output !== "string" || !/^[a-f0-9]{64}$/.test(output)) fail(); return output;};
      const value = await body({request, authority: child, current, allowed, read, hash, scopes, prepare, compare, test});
      for (const resource of observed.values()) {await resourceAccess(workspaceId, resource); if (!await allowed()) return forbidden;}
      freeze(value); if (!await allowed() || resourceFailure || pending) return forbidden;
      return {ok: true, value} as const;
    } catch (error) {return !current() ? forbidden : error instanceof Failure ? {ok: false, code: error.code} as Fault : unavailable;} finally {open = false;}
  }
}
