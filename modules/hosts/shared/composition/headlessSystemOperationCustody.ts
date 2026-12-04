import {createHash} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import {canonicalizeSystemBuildValue} from "../../../application/services/system-build";
import {copyHeadlessAssetPlanningData as copy, freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import type {StructuredDocument, StructuredDocumentStore, StructuredDocumentWriteOptions} from "../../../adapters/persistence/shared";
import {readStructuredSystemDeploymentAuditEntry} from "../../../adapters/persistence/system-deployment/createStructuredSystemDeploymentRepository";
import type {HeadlessSystemOperationEffect, HeadlessSystemOperationWitness} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemOperationAttemptStore";
import {readHeadlessSystemOperationReference, type HeadlessSystemOperationReference} from "../../../contracts/headless";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_SYSTEM_OPERATION_CONTEXT_ROWS} from "./headlessSystemOperationContext";

const COLLECTIONS = ["system-deployment/deployments", "system-deployment/current-deployments", "system-deployment/runs",
  "system-runtime-instance/instances", "system-runtime-instance/by-deployment"] as const;
const AUDIT = "system-deployment/audit", RESULTS = "headless/system-operations/original-results",
  LEASES = "headless/system-operations/logical-host-workspaces";
const EFFECTS = new Set(["runtime.inspect", "runtime.activate", "runtime.deactivate", "runtime.health", "runtime.start", "runtime.cancel", "runtime.bindings",
  "database.provision", "database.open", "database.migrate", "database.close", "database.retain", "artifacts.readVerified", "revocations.list"]);
type CallCounts = {name: string; started: number; returned: number; threw: number};
type Rows = Map<string, StructuredDocument>;
type Snapshot = Map<string, Rows>;
export type SystemOperationOutcome = "succeeded" | "failed";
export const systemOperationDigest = (raw: unknown) => createHash("sha256").update(canonicalizeSystemBuildValue(raw)).digest("hex");
function fail(): never {throw Error("Original System operation custody is unavailable.");}
const resultKey = (e: HeadlessSystemOperationEffect) => `${e.target.scope.workspaceId}/${e.request.input.idempotencyKey}`;
const effectDigest = (e: HeadlessSystemOperationEffect) => systemOperationDigest(e);
const checked = <T>(value: T): T => {const result = copy(value) as T; freeze(result); return result;};

/** Reads historical evidence only, after the original current authorization.
 * It cannot adopt an interrupted command or manufacture its completion. */
export async function readHeadlessOriginalSystemOperationResult(owner: StructuredDocumentStore, e: HeadlessSystemOperationEffect, attemptId?: string) {
  const partition = owner.forOrganization(e.target.scope.organizationId), found = await partition.readDocument(RESULTS, resultKey(e));
  if (!found) return;
  const value = readStrictPassiveRecord(copy(found.value), ["version", "effectDigest", "attemptId", "outcome", "reference", "audits", "calls"]);
  if (found.namespace !== RESULTS || found.key !== resultKey(e) || found.revision !== 1 || value.version !== 1 ||
      value.effectDigest !== effectDigest(e) || typeof value.attemptId !== "string" || attemptId !== undefined && value.attemptId !== attemptId ||
      value.outcome !== "succeeded" && value.outcome !== "failed" || !Array.isArray(value.audits) || value.audits.length > 16 ||
      !Array.isArray(value.calls) || value.calls.length > EFFECTS.size) fail();
  const names = new Set();
  for (const raw of value.calls) {
    const counts = readStrictPassiveRecord(raw, ["name", "started", "returned", "threw"]);
    if (typeof counts.name !== "string" || !EFFECTS.has(counts.name) || names.has(counts.name) ||
        ![counts.started, counts.returned, counts.threw].every(n => Number.isSafeInteger(n) && (n as number) >= 0) ||
        (counts.started as number) < 1 || (counts.started as number) !== (counts.returned as number) + (counts.threw as number)) fail();
    names.add(counts.name);
  }
  const reference = readHeadlessSystemOperationReference(value.reference, e.request);
  for (const raw of value.audits) {
    const audit = readStrictPassiveRecord(raw, ["reference", "digest"]), original = await readStructuredSystemDeploymentAuditEntry(partition, audit.reference);
    if (!original || typeof audit.digest !== "string" || systemOperationDigest(original) !== audit.digest) fail();
  }
  if (value.outcome === "succeeded" && value.audits.length === 0) fail();
  const witness: HeadlessSystemOperationWitness = {reference, recordDigest: systemOperationDigest(value)};
  return checked({witness, outcome: value.outcome as SystemOperationOutcome});
}

/** Private original metadata/effect fence. Metadata callbacks may retry; every
 * runtime/database invocation is made only after that callback has committed.
 * A lost commit acknowledgement closes the session without adopting new state. */
export async function createHeadlessSystemOperationCustody(options: {
  readonly documents: StructuredDocumentStore;
  readonly effect: HeadlessSystemOperationEffect;
  readonly attemptId: string;
  readonly hostTargetId: string;
  readonly authorize: (owner: StructuredDocumentStore) => Promise<boolean>;
  readonly isCurrent: () => boolean;
  readonly mayWrite: (namespace: string, key: string, value: unknown) => boolean;
}) {
  const {documents, effect: e, attemptId, hostTargetId} = options, scope = e.target.scope,
    prefix = `${scope.organizationId}/${scope.workspaceId}/`, leaseKey = `${scope.workspaceId}/${hostTargetId}`,
    leaseIdentity = {version: 1, attemptId, effectDigest: effectDigest(e)};
  let live = true, busy = false, finished = false;
  const current = () => {try {return live = live && options.isCurrent() === true;} catch {return live = false;}};
  const transaction = documents.runInOwnedTransaction?.bind(documents);
  if (!transaction || documents.organizationId !== undefined || !current()) fail();
  const allowed = async (owner: StructuredDocumentStore) => {
    if (owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined || !current() || await options.authorize(owner) !== true || !current()) fail();
  };
  async function collections(partition: StructuredDocumentStore): Promise<Snapshot> {
    const result: Snapshot = new Map();
    for (const namespace of COLLECTIONS) {
      const raw = await partition.listDocuments(namespace);
      if (types.isProxy(raw) || !Array.isArray(raw)) fail();
      const rows: Rows = new Map();
      for (const incoming of raw) {
        if (types.isProxy(incoming)) fail();
        const header = readStrictPassiveRecord(incoming, ["namespace", "key", "value", "revision", "updatedAt"]);
        if (header.namespace !== namespace || typeof header.key !== "string") fail();
        if (!header.key.startsWith(prefix)) continue;
        if (rows.size >= HEADLESS_SYSTEM_OPERATION_CONTEXT_ROWS) fail();
        const row = checked(incoming);
        if (!Number.isSafeInteger(row.revision) || row.revision <= 0) fail();
        const body = row.value as {organizationId?: unknown; workspaceId?: unknown};
        if (!body || body.organizationId !== scope.organizationId || body.workspaceId !== scope.workspaceId || rows.has(row.key)) fail();
        rows.set(row.key, row);
      }
      result.set(namespace, rows);
    }
    return result;
  }
  let expected = await transaction(async owner => {
    await allowed(owner); const partition = owner.forOrganization(scope.organizationId), prior = await partition.readDocument(LEASES, leaseKey);
    if (prior) {
      const value = readStrictPassiveRecord(copy(prior.value), ["version", "attemptId", "effectDigest", "phase", "resultKey", "recordDigest"]);
      if (value.version !== 1 || value.phase !== "completed" || typeof value.attemptId !== "string" || typeof value.effectDigest !== "string" ||
          typeof value.resultKey !== "string" || !value.resultKey.startsWith(scope.workspaceId + "/") || typeof value.recordDigest !== "string") fail();
      const completion = await partition.readDocument(RESULTS, value.resultKey);
      if (!completion || completion.namespace !== RESULTS || completion.key !== value.resultKey || completion.revision !== 1 ||
          systemOperationDigest(copy(completion.value)) !== value.recordDigest) fail();
      const body = readStrictPassiveRecord(copy(completion.value), ["version", "attemptId", "effectDigest", "outcome", "reference", "audits", "calls"]);
      if (body.version !== 1 || body.attemptId !== value.attemptId || body.effectDigest !== value.effectDigest ||
          body.outcome !== "succeeded" && body.outcome !== "failed") fail();
    }
    if (await partition.readDocument(RESULTS, resultKey(e))) fail();
    const snapshot = await collections(partition);
    await partition.writeDocument(LEASES, leaseKey, {...leaseIdentity, phase: "issued"}, {expectedRevision: prior?.revision ?? 0});
    await allowed(owner); return snapshot;
  }, () => {if (!current()) fail();});
  let audits: Rows = new Map();
  const calls = new Map<string, CallCounts>();
  async function owned<T>(visit: (partition: StructuredDocumentStore, owner: StructuredDocumentStore) => Promise<T>): Promise<T> {
    if (!current() || busy || finished) fail(); busy = true;
    try {
      const committed = await transaction!(async owner => {
        await allowed(owner); const partition = owner.forOrganization(scope.organizationId), lease = await partition.readDocument(LEASES, leaseKey);
        if (!lease || !isDeepStrictEqual(copy(lease.value), {...leaseIdentity, phase: "issued"}) ||
            !isDeepStrictEqual(await collections(partition), expected)) fail();
        for (const [key, audit] of audits) if (!isDeepStrictEqual(await partition.readDocument(AUDIT, key), audit)) fail();
        // Retry-local state; no command or external IO belongs in visit.
        const shadow = new Map([...expected].map(([namespace, rows]) => [namespace, new Map(rows)])), nextAudits = new Map(audits);
        let open = true;
        const check = () => {if (!open || !current()) fail();};
        const rows = (namespace: string) => {check(); const rows = shadow.get(namespace); if (!rows) fail(); return rows;};
        const view: StructuredDocumentStore = {
          organizationId: scope.organizationId,
          forOrganization(id) {check(); if (id !== scope.organizationId) fail(); return view;},
          async listNamespaces() {fail();},
          async readDocument<T>(namespace: string, key: string) {
            check(); if (!key.startsWith(prefix)) fail();
            const row = namespace === AUDIT ? nextAudits.get(key) : rows(namespace).get(key); return row as StructuredDocument<T> | undefined;
          },
          async listDocuments<T>(namespace: string) {return [...rows(namespace).values()] as StructuredDocument<T>[];},
          async writeDocument<T>(namespace: string, key: string, input: T, write?: StructuredDocumentWriteOptions) {
            check(); const value = checked(input);
            if (!key.startsWith(prefix) || !options.mayWrite(namespace, key, value)) fail();
            const collection = namespace === AUDIT ? nextAudits : rows(namespace);
            if (namespace === AUDIT && (collection.has(key) || write?.expectedRevision !== 0 || await partition.readDocument(namespace, key))) fail();
            const saved = checked(await partition.writeDocument(namespace, key, value, write)); check(); collection.set(key, saved); return saved;
          },
          async deleteDocument(namespace, key, revision) {
            check(); if (namespace !== "system-deployment/current-deployments" || !key.startsWith(prefix) ||
                !options.mayWrite(namespace, key, rows(namespace).get(key)?.value)) fail();
            const deleted = await partition.deleteDocument(namespace, key, revision); check(); if (deleted) rows(namespace).delete(key); return deleted;
          },
          async runInTransaction(work) {check(); return work(view);},
        };
        try {const value = await visit(view, owner); check(); await allowed(owner); return {value, shadow, nextAudits};}
        finally {open = false;}
      }, () => {if (!current()) fail();});
      expected = committed.shadow; audits = committed.nextAudits; return committed.value;
    } catch {live = false; throw Error("Original System operation custody is unavailable.");}
    finally {busy = false;}
  }
  const metadata: StructuredDocumentStore = {
    organizationId: scope.organizationId,
    forOrganization(id) {if (!current() || id !== scope.organizationId) fail(); return metadata;},
    async listNamespaces() {fail();},
    readDocument: (namespace, key) => owned(view => view.readDocument(namespace, key)),
    listDocuments: namespace => owned(view => view.listDocuments(namespace)),
    writeDocument: (namespace, key, value, write) => owned(view => view.writeDocument(namespace, key, value, write)),
    deleteDocument: (namespace, key, revision) => owned(view => view.deleteDocument(namespace, key, revision)),
    runInTransaction: work => owned(view => work(view)),
  };
  return Object.freeze({metadata,
    read<T>(visit: (owner: StructuredDocumentStore) => Promise<T>) {return owned((_view, owner) => visit(owner));},
    async effect<T>(name: string, run: () => Promise<T>): Promise<T> {
      if (!EFFECTS.has(name)) fail();
      await owned(async () => undefined); if (!current() || busy || finished) fail();
      const entry = calls.get(name) ?? {name, started: 0, returned: 0, threw: 0};
      if (!Number.isSafeInteger(entry.started + 1)) fail(); entry.started++; calls.set(name, entry);
      // Deliberately outside the owned transaction, so retries cannot repeat it.
      let value: T;
      try {value = await run(); entry.returned++;}
      catch {
        entry.threw++;
        // A mutation can succeed before its reply is lost. Catch-written status
        // is not independent proof that it never happened; preserve the lease.
        if (!new Set(["runtime.inspect", "runtime.health", "runtime.bindings", "artifacts.readVerified", "revocations.list"]).has(name)) live = false;
        throw Error("Original System operation effect did not complete.");
      }
      await owned(async () => undefined); return value;
    },
    async complete(reference: HeadlessSystemOperationReference, outcome: SystemOperationOutcome) {
      const exact = readHeadlessSystemOperationReference(reference, e.request);
      const result = await owned(async (_view, owner) => {
        const partition = owner.forOrganization(scope.organizationId), originals = [];
        if (audits.size > 16 || outcome === "succeeded" && audits.size === 0) fail();
        for (const row of audits.values()) {
          const value = readStrictPassiveRecord(copy(row.value), ["organizationId", "workspaceId", "deploymentId", "auditId", "occurredAt", "action", "outcome", "actorId", "reasonCode", "runId"]),
            original = await readStructuredSystemDeploymentAuditEntry(partition, {organizationId: value.organizationId, workspaceId: value.workspaceId,
              deploymentId: value.deploymentId, auditId: value.auditId, occurredAt: value.occurredAt});
          if (!original) fail(); originals.push({reference: {organizationId: original.organizationId, workspaceId: original.workspaceId,
            deploymentId: original.deploymentId, auditId: original.auditId, occurredAt: original.occurredAt}, digest: systemOperationDigest(original)});
        }
        const body = checked({...leaseIdentity, outcome, reference: exact, audits: originals, calls: [...calls.values()]});
        await partition.writeDocument(RESULTS, resultKey(e), body, {expectedRevision: 0});
        const lease = await partition.readDocument(LEASES, leaseKey); if (!lease) fail();
        await partition.writeDocument(LEASES, leaseKey, {...leaseIdentity, phase: "completed", resultKey: resultKey(e), recordDigest: systemOperationDigest(body)}, {expectedRevision: lease.revision});
        return {reference: exact, recordDigest: systemOperationDigest(body)};
      }); finished = true; return checked(result);
    },
  });
}
