import {createHash} from "node:crypto";
import {types, isDeepStrictEqual} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredSystemBuildRepository} from "../../../adapters/persistence/system-build";
import {createStructuredApprovedSystemTestStep, type ApprovedSystemTestPolicy, type ApprovedSystemTestValidation} from "../../../adapters/persistence/system-builder/headlessApprovedSystemTestStep";
import {captureStructuredHeadlessSystemBuildStepQuery} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import {captureSystemTestTaskScope, inspectStructuredSystemTestTask, readStructuredOwnedSystemTestTask, readStructuredSystemTestTaskByPlan,
  updateStructuredSystemTestTask, type SystemTestTaskEffect, type RecordedSystemTestTask} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemTestTaskStore";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {SystemBuildArtifactPort} from "../../../application/ports/system-build";
import {canonicalizeSystemBuildValue} from "../../../application/services/system-build";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy, freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {HEADLESS_SYSTEM_TEST_PROFILE as profile, HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE as mediaType, isHeadlessHostIncarnationId,
  readHeadlessSystemTestTaskRequest, readHeadlessSystemTestCancellationRequest, readHeadlessSystemTestTaskValue, readHeadlessSystemTestReport,
  readHeadlessSystemLifecycleIdentity, type HeadlessHostIncarnationId, type HeadlessSystemTestTaskValue as Task, type HeadlessSystemTestTaskRequest} from "../../../contracts/headless";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {normalizeSystemBuildArtifactId, normalizeSystemBuildDigest, type SystemBuildArtifactDescriptor} from "../../../contracts/system-build";
import type {ComposeSystemBuildOptions} from "./composeSystemBuild";
import {captureHeadlessSystemBuildExecutionOptions} from "./headlessSystemBuildExecution";
import {composeHeadlessSystemReferenceBuild} from "./headlessSystemReferenceBuild";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import type {OriginalSystemTaskCapture} from "./originalSystemTaskInvocation";

type Reference = {readonly workspaceId: string; readonly taskId: string};
export type SystemTestExecutionReply = {readonly kind: "started" | "replayed"; readonly reference: Reference} | {readonly kind: "unconfirmed"; readonly reference?: Reference} |
  {readonly kind: "other" | "denied" | "capacity" | "busy"};
export type SystemTestTaskPolicy = (owner: StructuredDocumentStore, scope: HeadlessOperationScope, action: "read" | "cancel") => Promise<boolean>;
export type ResolveSystemTestBuild = (effect: SystemTestTaskEffect, isCurrent: () => boolean) => Promise<ComposeSystemBuildOptions | undefined>;
type Lease = {effect: SystemTestTaskEffect; taskId: string; runner: ReturnType<typeof composeHeadlessSystemReferenceBuild>;
  put: SystemBuildArtifactPort["putImmutable"]; read: SystemBuildArtifactPort["readVerified"];
  cancelled: boolean; progressFailed: boolean; completedCases: number; originalCapture?: OriginalSystemTaskCapture};
const sha = (bytes: Uint8Array) => "sha256:" + createHash("sha256").update(bytes).digest("hex");
const nativeArray = Object.getPrototypeOf(Uint8Array.prototype), nativeLength = Object.getOwnPropertyDescriptor(nativeArray, "byteLength")!.get!,
  nativeBuffer = Object.getOwnPropertyDescriptor(nativeArray, "buffer")!.get!;
const unavailable = () => Error("The owned System test is unavailable.");
const pending = (task: Task) => task.state === "queued" || task.state === "running";
/** Private original approval-to-fixed-test owner. No Root, transport or tool is
 * activated here. Recorded intent, actual local custody and authorized outward
 * publication are separate. It never initializes a feature or runs a model. */
export function composeHeadlessSystemTestExecution(options: {
  readonly documents: StructuredDocumentStore; readonly rootDirectory: string; readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly authorize: ApprovedSystemTestPolicy; readonly validate: ApprovedSystemTestValidation; readonly authorizeTask: SystemTestTaskPolicy;
  readonly getBuild: ResolveSystemTestBuild; readonly now?: () => number;
}) {
  if (types.isProxy(options)) throw unavailable();
  const raw = readStrictPassiveRecord(options, ["documents", "rootDirectory", "hostIncarnationId", "authorize", "validate", "authorizeTask", "getBuild", "now"]),
    documents = raw.documents as StructuredDocumentStore, authorizeTask = capture<SystemTestTaskPolicy>(options, "authorizeTask"),
    getBuild = capture<ResolveSystemTestBuild>(options, "getBuild"), configuredClock = capture<() => number>(options, "now"),
    authorize = capture<ApprovedSystemTestPolicy>(options, "authorize"), validate = capture<ApprovedSystemTestValidation>(options, "validate");
  const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction");
  if (!transaction || !authorizeTask || !getBuild || !authorize || !validate || !isHeadlessHostIncarnationId(raw.hostIncarnationId) || raw.now !== undefined && !configuredClock) throw unavailable();
  const transact = transaction, resolveBuild = getBuild, taskPolicy = authorizeTask;
  const host = raw.hostIncarnationId, now = configuredClock ?? Date.now,
    owner = createStructuredApprovedSystemTestStep({documents, rootDirectory: raw.rootDirectory as string, authorize, validate, now});
  const jobs = new Map<string, Lease>(), active = new Set<Promise<unknown>>();
  let closed = false, occupied = false;
  function time() {const value: unknown = now(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    if (!Number.isSafeInteger(value) || (value as number) < 1) throw unavailable(); return value as number;}
  function lifetime(check: () => boolean, admission = false) {
    let live = true;
    return () => live = live && (!admission || !closed) && isHeadlessReadCurrent(check);
  }
  async function mutate(lease: Lease, patch: (record: RecordedSystemTestTask) => unknown) {
    return transact(async original => {
      const partition = original.forOrganization(lease.effect.target.scope.organizationId), found = await inspectStructuredSystemTestTask(partition, lease.effect);
      if (found.kind !== "recorded" || found.record.task.taskId !== lease.taskId) throw unavailable();
      const result = await updateStructuredSystemTestTask(partition, lease.effect, lease.taskId, found.record.revision, patch(found.record), time());
      if (!result) throw unavailable(); if (result.task.cancellationRequested) lease.cancelled = true; return result;
    }, () => {});
  }
  async function saveReport(lease: Lease, report: NonNullable<Task["report"]>) {
    const content = new TextEncoder().encode(canonicalizeSystemBuildValue({schemaVersion: "aisb-system-test-evidence-v1", taskId: lease.taskId,
      fingerprint: lease.effect.target.fingerprint, approvalRevision: lease.effect.approvalRevision, step: lease.effect.step,
      source: report.sourceDigest, profileId: profile.id, report}));
    if (content.byteLength > profile.limits.maxReportBytes) throw unavailable();
    const expected = sha(content), descriptor = readStrictPassiveRecord(copy(await lease.put({workspaceId: lease.effect.target.scope.workspaceId,
      kind: "evidence", mediaType, content, expectedDigest: normalizeSystemBuildDigest(expected)})), ["artifactId", "kind", "digest", "mediaType", "sizeBytes"]);
    const artifactId = normalizeSystemBuildArtifactId(readHeadlessSystemLifecycleIdentity(descriptor.artifactId));
    if (artifactId !== descriptor.artifactId || descriptor.kind !== "evidence" || descriptor.digest !== expected || descriptor.mediaType !== mediaType || descriptor.sizeBytes !== content.byteLength) throw unavailable();
    const evidence: SystemBuildArtifactDescriptor = {artifactId, kind: "evidence", digest: normalizeSystemBuildDigest(expected), mediaType, sizeBytes: content.byteLength};
    const bytes: unknown = await lease.read(lease.effect.target.scope.workspaceId, evidence);
    if (types.isProxy(bytes) || !types.isUint8Array(bytes) || types.isSharedArrayBuffer(nativeBuffer.call(bytes)) ||
        nativeLength.call(bytes) !== content.byteLength || sha(bytes) !== expected) throw unavailable();
    return Object.freeze(evidence);
  }
  async function run(lease: Lease) {
    let report: Task["report"] = null, evidence: Task["evidence"] = null, diagnostic: Task["diagnostic"] = null,
      state: Task["state"] = "failed", cleanup: Task["cleanup"] = "not-allocated", entered = false, settled = false, saving = false;
    const current = () => !lease.cancelled && !lease.progressFailed;
    try {
      const initial = await mutate(lease, () => ({state: "running", progress: {phase: "checking-source", completedCases: 0, totalCases: 8}}));
      if (!initial.task.cancellationRequested) {
        await mutate(lease, () => ({cleanup: "pending"})); entered = true; cleanup = "pending";
        const result = await lease.runner.run(initial.task.source, current, async (phase, completedCases) => {
          lease.completedCases = completedCases;
          try {await mutate(lease, () => ({progress: {phase, completedCases, totalCases: 8}}));}
          catch {lease.progressFailed = true; throw unavailable();}
        });
        settled = true;
        const observed = result.kind === "checked" ? result.report : "observedReport" in result ? result.observedReport : undefined;
        if (observed) {report = readHeadlessSystemTestReport(copy(observed), initial.task.source) ?? null; if (!report) throw unavailable();}
        cleanup = report ? "confirmed" : result.kind === "unavailable" && (result.stage === "reference-checks" || result.stage === "build-recheck" || result.stage === "implementation-after") && !lease.progressFailed ? "pending" : "confirmed";
        if (result.kind === "checked") {
          if (!isDeepStrictEqual(result.target, initial.task.source) || !report) throw unavailable();
          state = report.status === "completed" ? "succeeded" : report.status === "unavailable" ? "unavailable" : "failed";
          diagnostic = report.status === "cancelled" ? "deadline" : report.status === "busy" ? "reference-checks" : null;
          if (current()) {
            saving = true;
            await mutate(lease, () => ({progress: {phase: "saving-evidence", completedCases: report!.cases.length, totalCases: 8}}));
            if (current()) evidence = await saveReport(lease, report);
          }
        } else {state = report && report.status !== "unavailable" ? "failed" : "unavailable";
          diagnostic = result.kind === "unavailable" ? result.stage : "ownership";}
      }
    } catch {diagnostic = lease.progressFailed ? "ownership" : saving ? "evidence" : "ownership"; state = "failed";}
    if (entered && !settled || cleanup === "pending") {lease.originalCapture?.uncertain(); state = "unconfirmed"; report = null; evidence = null; diagnostic = "cleanup"; cleanup = "pending";}
    try {
      await mutate(lease, record => {
        let finalState: Task["state"] = state, finalDiagnostic = diagnostic;
        const cancelled = record.task.cancellationRequested || lease.cancelled;
        if (finalState !== "unconfirmed" && cancelled) {
          finalState = report?.status === "completed" ? "failed" : "cancelled";
          finalDiagnostic = report?.status === "completed" ? "ownership" : finalDiagnostic;
        }
        if (finalState === "succeeded" && (!evidence || !report || report.status !== "completed")) {finalState = "failed"; finalDiagnostic = "evidence";}
        if (lease.progressFailed && finalState !== "unconfirmed") {finalState = "failed"; finalDiagnostic = "ownership";}
        return {state: finalState, cancellationRequested: cancelled, cleanup, report, evidence, diagnostic: finalDiagnostic,
          progress: {phase: "finished", completedCases: report?.cases.length ?? lease.completedCases, totalCases: 8}};
      });
    } catch {/* Preserve uncertain persistence; historical reads cannot adopt it. */}
  }
  async function dispatch(rawQuery: unknown, check: () => boolean, onSelected?: () => void, originalCapture?: OriginalSystemTaskCapture): Promise<SystemTestExecutionReply> {
    const current = lifetime(check, true); let held = false, committed: RecordedSystemTestTask | undefined;
    try {
      if (!current() || onSelected !== undefined && (typeof onSelected !== "function" || types.isProxy(onSelected))) return {kind: "denied"};
      const query = captureStructuredHeadlessSystemBuildStepQuery(rawQuery); if (query.target.hostIncarnationId !== host) return {kind: "denied"};
      const selected = await owner.read(query, current); if (selected.kind === "denied" || selected.kind === "other") return {kind: selected.kind};
      // The Root can add its operation-specific synchronous fence only after
      // original selection; ordinary sibling requests retain their own gates.
      const notified: unknown = onSelected?.();
      if (types.isPromise(notified)) {void Promise.prototype.then.call(notified, undefined, () => {}); return {kind: "denied"};}
      if (!current()) return {kind: "denied"};
      if (selected.state.kind === "recorded") {
        const record = selected.state.record, job = jobs.get(record.task.taskId), known = !pending(record.task) ||
          Boolean(job && isDeepStrictEqual(job.effect, record.effect));
        return {kind: known ? "replayed" : "unconfirmed", reference: {workspaceId: record.effect.target.scope.workspaceId, taskId: record.task.taskId}};
      }
      if (!current()) return {kind: "denied"}; if (occupied) return {kind: "busy"}; occupied = true; held = true;
      const original = await resolveBuild(selected.effect, current); if (!original || !current()) return {kind: "denied"};
      const build = captureHeadlessSystemBuildExecutionOptions(original);
      if (build.documents.organizationId !== selected.effect.target.scope.organizationId) return {kind: "denied"};
      const put = capture<SystemBuildArtifactPort["putImmutable"]>(build.artifacts, "putImmutable"),
        read = capture<SystemBuildArtifactPort["readVerified"]>(build.artifacts, "readVerified"); if (!put || !read) return {kind: "denied"};
      const runner = composeHeadlessSystemReferenceBuild({repository: createStructuredSystemBuildRepository(build.documents), artifacts: {readVerified: read},
        resolver: build.resolver, limits: {maxRecords: profile.limits.maxRecords, maxAuditEntries: profile.limits.maxAuditEntries,
          maxStoredBytes: profile.limits.maxStoredBytes}, maxDurationMs: profile.limits.maxDurationMs});
      const intent = await owner.record(query, current);
      if (intent.kind !== "new") {
        const job = intent.kind === "recorded" ? jobs.get(intent.record.task.taskId) : undefined;
        if (intent.kind === "recorded") return {kind: !pending(intent.record.task) || Boolean(job && isDeepStrictEqual(job.effect, intent.record.effect)) ? "replayed" : "unconfirmed",
          reference: {workspaceId: intent.effect.target.scope.workspaceId, taskId: intent.record.task.taskId}};
        if (intent.kind === "unconfirmed") return {kind: "unconfirmed"};
        return {kind: intent.kind === "capacity" ? "capacity" : "denied"};
      }
      committed = intent.record;
      const lease: Lease = {effect: intent.record.effect, taskId: intent.record.task.taskId, runner, put, read,
        cancelled: false, progressFailed: false, completedCases: 0, originalCapture};
      jobs.set(lease.taskId, lease); held = false;
      const job = run(lease).finally(() => {jobs.delete(lease.taskId); occupied = false; active.delete(job);}); active.add(job);
      if (originalCapture && !originalCapture.track(job)) originalCapture.uncertain();
      return {kind: "started", reference: {workspaceId: lease.effect.target.scope.workspaceId, taskId: lease.taskId}};
    } catch {return committed ? {kind: "unconfirmed", reference: {workspaceId: committed.effect.target.scope.workspaceId, taskId: committed.task.taskId}} : {kind: "denied"};}
    finally {if (held) occupied = false;}
  }
  function project(record: RecordedSystemTestTask, request: HeadlessSystemTestTaskRequest) {
    const job = jobs.get(record.task.taskId), known = Boolean(job && isDeepStrictEqual(job.effect, record.effect)),
      value = {...record.task, hostIncarnationId: host};
    const projected = pending(record.task) && !known ? {...value, state: "unconfirmed", diagnostic: "ownership", report: null, evidence: null,
      progress: {...value.progress, phase: "finished"}} : value;
    return readHeadlessSystemTestTaskValue(projected, request);
  }
  async function readTaskOwned(original: StructuredDocumentStore, rawRequest: unknown, incomingScope: unknown,
    check: () => boolean, action: "read" | "cancel" = "read") {
    const current = lifetime(check);
    try {
      if (types.isProxy(original)) return;
      const request = readHeadlessSystemTestTaskRequest(copy(rawRequest), host), scope = captureSystemTestTaskScope(incomingScope),
        forOrganization = capture<StructuredDocumentStore["forOrganization"]>(original, "forOrganization");
      if (original.organizationId !== undefined || original.runInOwnedTransaction !== undefined || !forOrganization ||
          action !== "read" && action !== "cancel" || !request.ok || request.request.input.workspaceId !== scope.workspaceId || !current() ||
          await taskPolicy(original, scope, action) !== true || !current()) return;
      const partition = forOrganization(scope.organizationId); if (partition.organizationId !== scope.organizationId) return;
      const selection = request.request.input.selection;
      const record = selection.kind === "task" ? await readStructuredOwnedSystemTestTask(partition, scope, selection.taskId) :
        await readStructuredSystemTestTaskByPlan(partition, {scope, hostIncarnationId: host, fingerprint: selection.fingerprint}, selection.step);
      return record && await taskPolicy(original, scope, action) === true && current() ? project(record, request.request) : undefined;
    } catch {return undefined;}
  }
  async function readTask(rawRequest: unknown, incomingScope: unknown, check: () => boolean) {
      const current = lifetime(check);
      try {
        const request = readHeadlessSystemTestTaskRequest(copy(rawRequest), host), scope = captureSystemTestTaskScope(incomingScope);
        if (!request.ok || request.request.input.workspaceId !== scope.workspaceId || !current()) return;
        const result = await transact(original => readTaskOwned(original, request.request, scope, current), () => {if (!current()) throw unavailable();});
        return current() ? result : undefined;
      } catch {return undefined;}
    }
  async function cancelTask(rawRequest: unknown, incomingScope: unknown, check: () => boolean) {
      const current = lifetime(check);
      try {
        const request = readHeadlessSystemTestCancellationRequest(copy(rawRequest), host), scope = captureSystemTestTaskScope(incomingScope);
        if (!request.ok || request.request.input.workspaceId !== scope.workspaceId || !current()) return;
        const input = request.request.input, query: HeadlessSystemTestTaskRequest = {version: request.request.version, operation: "systems.test-task",
          input: {hostIncarnationId: host, workspaceId: scope.workspaceId, selection: {kind: "task", taskId: input.taskId}}};
        const result = await transact(async original => {
          const forOrganization = capture<StructuredDocumentStore["forOrganization"]>(original, "forOrganization");
          if (!forOrganization || await taskPolicy(original, scope, "cancel") !== true || !current()) return;
          const partition = forOrganization(scope.organizationId), record = await readStructuredOwnedSystemTestTask(partition, scope, input.taskId);
          if (!record || record.task.fingerprint !== input.fingerprint || record.task.approvalRevision !== input.approvalRevision || record.task.step !== input.step) return;
          const lease = jobs.get(input.taskId);
          if (!pending(record.task) || !lease || !isDeepStrictEqual(lease.effect, record.effect)) {
            return await taskPolicy(original, scope, "cancel") === true && current() ? {record} : undefined;
          }
          const changed = await updateStructuredSystemTestTask(partition, record.effect, input.taskId, record.revision, {cancellationRequested: true}, time());
          if (!changed || await taskPolicy(original, scope, "cancel") !== true || !current()) throw unavailable();
          return {record: changed, lease};
        }, () => {if (!current()) throw unavailable();});
        if (result?.lease) result.lease.cancelled = true;
        return result && current() ? project(result.record, query) : undefined;
      } catch {return undefined;}
    }
  // Capture only an actual live in-memory owner. This holds a control frame;
  // it grants no read/Cancel permission and never adopts a saved task.
  function runTaskControl<T>(rawRequest: unknown, incomingScope: unknown, operation: () => Promise<T>): Promise<T> {
    let selected: OriginalSystemTaskCapture | undefined;
    try {
      const raw = copy(rawRequest), scope = captureSystemTestTaskScope(incomingScope),
        read = readHeadlessSystemTestTaskRequest(raw, host), cancel = readHeadlessSystemTestCancellationRequest(raw, host);
      for (const lease of jobs.values()) {
        if (!isDeepStrictEqual(lease.effect.target.scope, scope)) continue;
        const matchesRead = read.ok && read.request.input.workspaceId === scope.workspaceId &&
          (read.request.input.selection.kind === "task" ? read.request.input.selection.taskId === lease.taskId :
            read.request.input.selection.fingerprint === lease.effect.target.fingerprint && read.request.input.selection.step === lease.effect.step);
        const matchesCancel = cancel.ok && cancel.request.input.workspaceId === scope.workspaceId &&
          cancel.request.input.taskId === lease.taskId && cancel.request.input.fingerprint === lease.effect.target.fingerprint &&
          cancel.request.input.approvalRevision === lease.effect.approvalRevision && cancel.request.input.step === lease.effect.step;
        if (matchesRead || matchesCancel) {selected = lease.originalCapture; break;}
      }
    } catch { /* Existing operation owns malformed-input denial. No historical lookup. */ }
    // Attach before entering even the original permission/disclosure continuation.
    const control = Promise.resolve().then(operation);
    if (selected) {
      if (!selected.track(control)) selected.uncertain();
      active.add(control); void control.then(() => {active.delete(control);}, () => {active.delete(control);});
    }
    return control;
  }
  return Object.freeze({
    runApproved(rawQuery: unknown, check: () => boolean, onSelected?: () => void, originalCapture?: OriginalSystemTaskCapture) {
      const request = dispatch(rawQuery, check, onSelected, originalCapture); active.add(request); void request.finally(() => active.delete(request)); return request;
    },
    closeAdmission() {closed = true;},
    async waitForIdle() {while (active.size) await Promise.allSettled([...active]);},
    readTask: (request: unknown, scope: unknown, check: () => boolean) =>
      runTaskControl(request, scope, () => readTask(request, scope, check)),
    cancelTask: (request: unknown, scope: unknown, check: () => boolean) =>
      runTaskControl(request, scope, () => cancelTask(request, scope, check)),
    runTaskControl,
    readRecorded: owner.readRecorded,
    // Trusted callers must supply their actual owned/stable view. This reads
    // original facts and current action policy without starting a transaction.
    readTaskOwned: (owner: StructuredDocumentStore, request: unknown, scope: unknown,
      check: () => boolean, action: "read" | "cancel" = "read") =>
      runTaskControl(request, scope, () => readTaskOwned(owner, request, scope, check, action)),
  });
}
