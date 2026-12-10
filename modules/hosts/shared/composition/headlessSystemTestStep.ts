import {isDeepStrictEqual, types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {StructuredDocumentPublicationUnavailableError} from "../../../adapters/persistence/shared";
import {captureStructuredHeadlessSystemBuildStepQuery} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import {captureSystemTestTaskScope} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemTestTaskStore";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessPlanStepRequest, readHeadlessPlanStepResult, readHeadlessSystemTestTaskRequest, readHeadlessSystemTestCancellationRequest,
  readHeadlessSystemTestTaskValue,
  type HeadlessPlanStepRequest, type HeadlessPlanStepResult, type HeadlessSystemTestTaskValue as Task} from "../../../contracts/headless";
import {composeHeadlessSystemTestExecution} from "./headlessSystemTestExecution";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

import {invokeOriginalSystemTask, type OriginalSystemTaskCapture, type RetainOriginalSystemTask} from "./originalSystemTaskInvocation";

const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unconfirmed = {ok: false, code: "headless.operation-unconfirmed"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
type Publish = (publish: () => boolean) => Promise<boolean>;
// Storage-backed grant checks must use the supplied original view during
// publication, rather than starting an ambient or nested transaction.
export type SystemTestDisclosurePermission = (owner?: StructuredDocumentStore) => Promise<boolean>;
export type SystemTestTaskReply = {readonly result: {readonly ok: true; readonly value: Task} | typeof forbidden | typeof unconfirmed | typeof unavailable;
  readonly publishIfCurrent?: Publish;
  readonly publishCurrentTask?: (publish: (result: {readonly ok: true; readonly value: Task}) => boolean) => Promise<boolean>};
export type SystemTestStepReply = {readonly kind: "other"} | {readonly result: HeadlessPlanStepResult; readonly publishIfCurrent?: Publish};
type ExecutionOptions = Parameters<typeof composeHeadlessSystemTestExecution>[0];

/** Shared response boundary only. Actual Roots/transports must opt in and bind
 * their original business policies and channel grants. One execution owner keeps
 * accepted custody across separate requests; no recorded intent is adopted. */
export function composeHeadlessSystemTestSteps(options: ExecutionOptions & {readonly publication: "serialized-owner" | "stable-reads"; readonly retainOriginalInvocation?: RetainOriginalSystemTask}) {
  if (types.isProxy(options)) throw Error("System-test publication is unavailable.");
  const raw = readStrictPassiveRecord(options, ["documents", "rootDirectory", "hostIncarnationId", "authorize", "validate", "authorizeTask", "getBuild", "now", "publication", "retainOriginalInvocation"]);
  const documents = raw.documents as StructuredDocumentStore,
    transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    stable = capture<NonNullable<StructuredDocumentStore["publishWithStableReads"]>>(documents, "publishWithStableReads"),
    authorize = capture<ExecutionOptions["authorize"]>(options, "authorize"), validate = capture<ExecutionOptions["validate"]>(options, "validate"),
    authorizeTask = capture<ExecutionOptions["authorizeTask"]>(options, "authorizeTask"), getBuild = capture<ExecutionOptions["getBuild"]>(options, "getBuild"),
    configuredClock = capture<NonNullable<ExecutionOptions["now"]>>(options, "now");
  if (!transaction || !authorize || !validate || !authorizeTask || !getBuild || documents.organizationId !== undefined ||
      raw.now !== undefined && !configuredClock || raw.publication !== "serialized-owner" && raw.publication !== "stable-reads" ||
      raw.publication === "stable-reads" && !stable) throw Error("Original System-test publication ownership is unavailable.");
  const retain = capture<RetainOriginalSystemTask>(options, "retainOriginalInvocation");
  if (raw.retainOriginalInvocation !== undefined && !retain) throw Error("Original System registration is unavailable.");
  const host = raw.hostIncarnationId as ExecutionOptions["hostIncarnationId"], clock = configuredClock ?? Date.now, publication = raw.publication;
  const execution = composeHeadlessSystemTestExecution({documents, rootDirectory: raw.rootDirectory as string, hostIncarnationId: host,
    authorize, validate, authorizeTask, getBuild, ...(configuredClock ? {now: configuredClock} : {})});
  let closed = false;
  function lifetime(check: () => boolean, canUse: SystemTestDisclosurePermission) {
    let live = true, deadline: number | undefined;
    const current = () => {
      if (!live || closed || !isHeadlessReadCurrent(check)) return live = false;
      if (deadline !== undefined) {
        try {const now: unknown = clock(); if (types.isPromise(now)) void Promise.prototype.then.call(now, undefined, () => {});
          if (!Number.isSafeInteger(now) || (now as number) < 1 || (now as number) >= deadline) return live = false;
        } catch {return live = false;}
      }
      return true;
    };
    return {current, observe(value: number) {deadline = deadline === undefined ? value : Math.min(value, deadline);},
      async allowed(owner?: StructuredDocumentStore) {
        try {if (!current() || typeof canUse !== "function" || types.isProxy(canUse) || await canUse(owner) !== true || !current()) return live = false;
          return true;
        } catch {return live = false;}
      }};
  }
  function publisher(life: ReturnType<typeof lifetime>, allowed: (owner: StructuredDocumentStore) => Promise<boolean>, taskRead = false): Publish {
    return async publish => {
      try {
        if (typeof publish !== "function" || types.isProxy(publish) || !await life.allowed()) return false;
        const send = () => life.current() && isHeadlessReadCurrent(publish);
        const checked = async (owner: StructuredDocumentStore) => await allowed(owner) && await life.allowed(owner) && life.current();
        return publication === "stable-reads" ? await stable!(checked, send) :
          await transaction!(async owner => await checked(owner) && send(), () => {});
      } catch (error) {
        if (taskRead && publication === "stable-reads" && !types.isProxy(error) && error instanceof StructuredDocumentPublicationUnavailableError) throw error;
        return false;
      }
    };
  }
  async function task(rawRequest: unknown, incomingScope: unknown, check: () => boolean, canUse: SystemTestDisclosurePermission, action: "read" | "cancel"): Promise<SystemTestTaskReply> {
    const life = lifetime(check, canUse); let mutationAttempted = false;
    try {
      const scope = captureSystemTestTaskScope(incomingScope), parsed = action === "read" ? readHeadlessSystemTestTaskRequest(copy(rawRequest), host) :
        readHeadlessSystemTestCancellationRequest(copy(rawRequest), host);
      if (!parsed.ok || parsed.request.input.workspaceId !== scope.workspaceId || !await life.allowed()) return {result: forbidden};
      const query = parsed.request.operation === "systems.test-task" ? parsed.request : {version: parsed.request.version,
        operation: "systems.test-task" as const, input: {hostIncarnationId: host, workspaceId: scope.workspaceId,
          selection: {kind: "task" as const, taskId: parsed.request.input.taskId}}};
      mutationAttempted = action === "cancel";
      const observed = action === "read" ? await execution.readTask(parsed.request, scope, life.current) : await execution.cancelTask(parsed.request, scope, life.current);
      if (!observed || !await life.allowed()) return {result: mutationAttempted ? unconfirmed : forbidden};
      const value = readHeadlessSystemTestTaskValue(copy(observed), query);
      if (!value) return {result: mutationAttempted ? unconfirmed : unavailable};
      freeze(value); const result = {ok: true as const, value}; freeze(result);
      return {result, ...(action === "read" ? {async publishCurrentTask(publish: (result: {readonly ok: true; readonly value: Task}) => boolean) {
        if (typeof publish !== "function" || types.isProxy(publish)) return false;
        let selected: {readonly ok: true; readonly value: Task} | undefined;
        // Progress can legitimately advance after the initial observation. The
        // transport must consume this explicit value, captured under the same
        // original owner that protects its synchronous send.
        return publisher(life, async owner => {
          const actual = await execution.readTaskOwned(owner, query, scope, life.current);
          const current = actual && readHeadlessSystemTestTaskValue(copy(actual), query);
          if (!current) return false;
          selected = {ok: true, value: current}; freeze(selected); return true;
        }, true)(() => Boolean(selected && isHeadlessReadCurrent(() => publish(selected!))));
      }} : {}), publishIfCurrent: publisher(life, async owner => {
        const actual = await execution.readTaskOwned(owner, query, scope, life.current, action);
        return Boolean(actual && isDeepStrictEqual(actual, value) && life.current());
      })};
    } catch {return {result: mutationAttempted ? unconfirmed : unavailable};}
  }
  async function run(request: HeadlessPlanStepRequest, incoming: unknown, check: () => boolean, canUse: SystemTestDisclosurePermission, onSelected?: () => void, originalCapture?: OriginalSystemTaskCapture): Promise<SystemTestStepReply> {
      const life = lifetime(check, canUse);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(incoming), parsed = readHeadlessPlanStepRequest(copy(request), host);
        if (!parsed.ok || !isDeepStrictEqual(parsed.request.input, {hostIncarnationId: query.target.hostIncarnationId,
          workspaceId: query.target.scope.workspaceId, fingerprint: query.target.fingerprint, approvalRevision: query.approvalRevision, step: query.step})) return {result: forbidden};
        if (parsed.request.transient) return {kind: "other"};
        if (!await life.allowed()) return {result: forbidden};
        const outcome = await execution.runApproved(query, life.current, onSelected, originalCapture);
        if (!life.current()) return {result: forbidden};
        if (outcome.kind === "other") return {kind: "other"};
        if (outcome.kind === "denied") return {result: forbidden};
        if (outcome.kind === "unconfirmed") return {result: unconfirmed};
        if (outcome.kind === "busy" || outcome.kind === "capacity") return {result: unavailable};
        if (!("reference" in outcome)) return {result: unconfirmed};
        const taskId = outcome.reference.taskId, accepted = await transaction!(owner => execution.readRecorded(owner, query, taskId, life.current),
          () => {if (!life.current()) throw Error("System-test response ended.");});
        if (!accepted) return {result: unconfirmed}; life.observe(accepted.expiresAt);
        const result = readHeadlessPlanStepResult({ok: true, value: {kind: outcome.kind === "started" ? "started" : "replayed", operation: "systems.test-build",
          fingerprint: query.target.fingerprint, approvalRevision: query.approvalRevision, step: query.step, expiresAt: accepted.expiresAt,
          reference: {workspaceId: query.target.scope.workspaceId, taskId}}}, parsed.request.input, {allowLocalFileSave: false, allowSystemTests: true});
        if (!result.ok || !await life.allowed()) return {result: life.current() ? unconfirmed : forbidden}; freeze(result);
        return {result, publishIfCurrent: publisher(life, async owner => {
          const actual = await execution.readRecorded(owner, query, taskId, life.current);
          return Boolean(actual && actual.expiresAt === accepted.expiresAt && isDeepStrictEqual(actual.effect, accepted.effect) && life.current());
        })};
      } catch {return {result: life.current() ? unconfirmed : forbidden};}
    }
  return Object.freeze({
    async run(request: HeadlessPlanStepRequest, incoming: unknown, check: () => boolean,
      canUse: SystemTestDisclosurePermission, onSelected?: () => void): Promise<SystemTestStepReply> {
      try {return await invokeOriginalSystemTask(retain, {isCurrent: () => !closed,
        invoke: capture => run(request, incoming, check, canUse, onSelected, capture)});}
      catch {return {result: unconfirmed};}
    },
    readTaskOwned: execution.readTaskOwned,
    readTask: (request: unknown, scope: unknown, current: () => boolean, canUse: SystemTestDisclosurePermission) => execution.runTaskControl(request, scope, () => task(request, scope, current, canUse, "read")),
    cancelTask: (request: unknown, scope: unknown, current: () => boolean, canUse: SystemTestDisclosurePermission) => execution.runTaskControl(request, scope, () => task(request, scope, current, canUse, "cancel")),
    closeAdmission() {closed = true; execution.closeAdmission();},
    waitForIdle: execution.waitForIdle,
  });
}
