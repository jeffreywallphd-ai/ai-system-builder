import {isDeepStrictEqual, types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredApprovedSystemOperationStep, type ApprovedSystemOperationPolicy,
  type ApprovedSystemOperationPreparation} from "../../../adapters/persistence/system-builder/headlessApprovedSystemOperationStep";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessSystemResourceReference} from "../../../contracts/headless";
import type {HeadlessSystemOperationEffect} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemOperationAttemptStore";
import {composeHeadlessSystemOperationExecution, type HeadlessSystemOperationExecutionOptions} from "./headlessSystemOperationExecution";
import {readHeadlessOriginalSystemOperationResult, systemOperationDigest} from "./headlessSystemOperationCustody";

import {captureOriginalSystemRuntime, type OriginalSystemTaskCapture} from "./originalSystemTaskInvocation";

type Native = Omit<HeadlessSystemOperationExecutionOptions, "documents" | "authorize" | "prepare">;
type Outcome = Awaited<ReturnType<ReturnType<typeof composeHeadlessSystemOperationExecution>["runApproved"]>>;
function fail(): never {throw Error("Approved System operation owner is unavailable.");}
function method<T extends (...args: any[]) => any>(owner: unknown, key: string): T {const value = capture<T>(owner, key); if (!value) fail(); return value;}
function ports(raw: unknown): Native {
  if (types.isProxy(raw)) fail();
  const value = readStrictPassiveRecord(raw, ["getInputs", "getHostPolicy", "resourceAccess", "artifacts", "runtime", "databases", "revocations", "resolveReleaseBindings"]);
  const runtime = captureOriginalSystemRuntime(value.runtime),
    databases = Object.fromEntries(["provision", "open", "migrate", "close", "retain"].map(name => [name, method(value.databases, name)])) as unknown as Native["databases"];
  return Object.freeze({getInputs: method<Native["getInputs"]>(raw, "getInputs"), getHostPolicy: method<Native["getHostPolicy"]>(raw, "getHostPolicy"),
    resourceAccess: Object.freeze({authorize: method<Native["resourceAccess"]["authorize"]>(value.resourceAccess, "authorize")}),
    artifacts: Object.freeze({readVerified: method<Native["artifacts"]["readVerified"]>(value.artifacts, "readVerified")}), runtime: Object.freeze(runtime), databases: Object.freeze(databases),
    revocations: Object.freeze({listRevokedImplementationReleaseIds: method<Native["revocations"]["listRevokedImplementationReleaseIds"]>(value.revocations, "listRevokedImplementationReleaseIds")}),
    ...(value.resolveReleaseBindings === undefined ? {} : {resolveReleaseBindings: method<NonNullable<Native["resolveReleaseBindings"]>>(raw, "resolveReleaseBindings")})});
}

/** Private original approval-to-execution bridge. Approval reads never invoke a
 * native factory. Actual execution uses only the stored exact selected request.
 * This does not register a public tool or borrow headed window authority. */
export function composeApprovedHeadlessSystemOperations(options: {
  readonly documents: StructuredDocumentStore; readonly authorize: ApprovedSystemOperationPolicy;
  readonly prepare: ApprovedSystemOperationPreparation; readonly execution: Native; readonly now?: () => number;
  readonly publication: "serialized-owner" | "stable-reads";
  readonly canDisclose: (owner: StructuredDocumentStore, effect: HeadlessSystemOperationEffect) => Promise<boolean>;
}) {
  if (types.isProxy(options)) fail();
  const value = readStrictPassiveRecord(options, ["documents", "authorize", "prepare", "execution", "now", "publication", "canDisclose"]), documents = value.documents as StructuredDocumentStore,
    policy = method<ApprovedSystemOperationPolicy>(options, "authorize"), prepare = method<ApprovedSystemOperationPreparation>(options, "prepare"),
    configuredClock = value.now === undefined ? undefined : method<() => number>(options, "now"), native = ports(value.execution),
    disclose = method<NonNullable<typeof options.canDisclose>>(options, "canDisclose"),
    transaction = method<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    stable = capture<NonNullable<StructuredDocumentStore["publishWithStableReads"]>>(documents, "publishWithStableReads");
  if (documents.organizationId !== undefined || value.publication !== "serialized-owner" && value.publication !== "stable-reads" ||
      value.publication === "stable-reads" && !stable) fail();
  const publication = value.publication;
  const steps = createStructuredApprovedSystemOperationStep({documents, authorize: policy, prepare, ...(configuredClock ? {now: configuredClock} : {})}),
    clock = configuredClock ?? Date.now, jobs = new Set<Promise<unknown>>();
  let open = true;
  function time() {const value: unknown = clock(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) fail(); return value;}
  return Object.freeze({closeAdmission() {open = false;}, async waitForIdle() {await Promise.allSettled([...jobs]);},
    async run(raw: unknown, isCurrent: () => boolean, originalCapture?: OriginalSystemTaskCapture): Promise<{readonly result: Outcome; readonly expiresAt?: number; readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>}> {
      let live = true, deadline: number | undefined;
      const current = () => {try {
        if (!open || !live || typeof isCurrent !== "function" || types.isProxy(isCurrent)) return live = false;
        const answer: unknown = isCurrent(); if (types.isPromise(answer)) void Promise.prototype.then.call(answer, undefined, () => {});
        return live = answer === true && (deadline === undefined || time() < deadline);
      } catch {return live = false;}};
      const task = async () => {
        try {
          if (!current()) return {result: {kind: "denied"} as const};
          const selected = await steps.read(raw, current); if (!selected || !current()) return {result: {kind: "denied"} as const};
          deadline = selected.expiresAt; if (!current()) return {result: {kind: "denied"} as const};
          const effect = selected.effect;
          const backend = composeHeadlessSystemOperationExecution({...native, documents,
            authorize: (owner, actual) => steps.authorize(owner, actual, current),
            prepare: (owner, actual, issued) => steps.prepare(owner, actual, () => current() && issued())});
          const result = await backend.runApproved(effect, current, originalCapture); await backend.waitForIdle();
          if (!current()) return {result: {kind: "denied"} as const};
          if (result.kind !== "completed" && result.kind !== "replayed") return {result};
          const exact = copy(result) as typeof result; freeze(exact);
          const proof = async (owner: StructuredDocumentStore) => {
            if (!current()) return false;
            const accepted = await steps.readAccepted(owner, effect, current); if (!accepted || !current()) return false;
            const seen = new Set<string>();
            for (const raw of [...effect.request.input.resources, ...(effect.request.input.relatedRelease?.resources ?? [])]) {
              const resource = readHeadlessSystemResourceReference(copy(raw)), key = systemOperationDigest(resource); freeze(resource);
              if (seen.has(key)) continue; seen.add(key);
              await native.resourceAccess.authorize(owner, effect, effect.target.scope.workspaceId, resource);
              if (!current() || await policy(owner, effect.target, effect.request) !== true || !current()) return false;
            }
            const original = await readHeadlessOriginalSystemOperationResult(owner, effect, accepted.state.attemptId);
            const intact = Boolean(original && current() && original.outcome === exact.outcome &&
              isDeepStrictEqual(original.witness, accepted.state.witness) && isDeepStrictEqual(original.witness.reference, exact.reference) &&
              await policy(owner, effect.target, effect.request) === true && current());
            // This is the last awaited owner check before synchronous send.
            return intact && await disclose(owner, effect) === true && current();
          };
          if (!await transaction(proof, () => {if (!current()) fail();}) || !current()) return {result: {kind: "denied"} as const};
          let attempted = false, sent = false;
          return {result: exact, expiresAt: selected.expiresAt, async publishIfCurrent(publish: () => boolean) {
            if (attempted || sent || !current() || typeof publish !== "function" || types.isProxy(publish)) return false;
            attempted = true; let entered = false;
            const send = () => {
              if (sent || !current()) return false; sent = true;
              const answer: unknown = publish(); if (types.isPromise(answer)) void Promise.prototype.then.call(answer, undefined, () => {});
              return answer === true;
            };
            const delivery = (async () => {try {
              if (publication === "stable-reads") return await stable!(proof, send);
              // Explicit trusted Core/SQLite mode, matching existing publishers.
              // Its owned lock serializes this read/send. Reject a retry before
              // repeating either proof or send; execution never runs here.
              return await transaction(async owner => {
                if (entered) fail(); entered = true;
                return await proof(owner) && current() ? send() : false;
              }, () => {if (!current()) fail();});
            } catch {return false;}})();
            jobs.add(delivery); try {return await delivery;} finally {jobs.delete(delivery);}
          }};
        } catch {return {result: {kind: "denied"} as const};}
      };
      const job = task(); jobs.add(job); try {return await job;} finally {jobs.delete(job);}
    },
  });
}
