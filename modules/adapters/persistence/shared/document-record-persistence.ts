import { open, readFile, rename, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import * as path from "node:path";
import { setTimeout } from "node:timers/promises";
import {types} from "node:util";
import {isOrganizationId} from "../../../contracts/organization";

import {
  StructuredDocumentConflictError,
  cloneStructuredJson,
  type StructuredDocument,
  type StructuredDocumentStore,
} from "./structured-document-store";

export interface DocumentRecordPersistenceOptions {
  readonly rootDirectory: string;
  readonly documents?: StructuredDocumentStore;
}

export interface ReadDocumentRecordResult<T> {
  readonly found: boolean;
  readonly value: T;
}

export interface DocumentRecordMutation<T, TResult> {
  readonly value: T;
  readonly result: TResult;
}

export interface MutateDocumentRecordOptions {
  readonly maximumAttempts?: number;
  /** Original internal authority only; never parsed from a document or client DTO. */
  readonly authority?: DocumentMutationAuthority;
  /** Host-private record partition within an original platform-owned transaction. */
  readonly documentOrganizationId?: NonNullable<StructuredDocumentStore["organizationId"]>;
}

export interface DocumentMutationAuthority {
  assertCurrent(): void;
  assertAllowed(reader?: DocumentMutationPolicyReader): Promise<void>;
}

/** Attempt-local point reads only. It never exposes transaction or write authority. */
export interface DocumentMutationPolicyReader {
  readonly organizationId?: StructuredDocumentStore["organizationId"];
  readDocument<T>(namespace: string, key: string): Promise<StructuredDocument<T> | undefined>;
  forOrganization(organizationId: NonNullable<StructuredDocumentStore["organizationId"]>): DocumentMutationPolicyReader;
}

function policyReader(owner: StructuredDocumentStore, current: () => void) {
  let active = true;
  const pending = new Set<Promise<unknown>>();
  const unavailable = () => new Error("Original policy reader is unavailable.");
  const check = () => {if (!active) throw unavailable(); current();};
  const wrap = (store: StructuredDocumentStore): DocumentMutationPolicyReader => {
    if (!store || typeof store !== "object" || types.isProxy(store)) throw unavailable();
    const read = Object.getOwnPropertyDescriptor(store, "readDocument"), partition = Object.getOwnPropertyDescriptor(store, "forOrganization");
    const organization = Object.getOwnPropertyDescriptor(store, "organizationId");
    if (!read || !("value" in read) || typeof read.value !== "function" || types.isProxy(read.value) ||
        !partition || !("value" in partition) || typeof partition.value !== "function" || types.isProxy(partition.value) ||
        organization && !("value" in organization)) throw unavailable();
    const same = () => {
      check();
      const latestRead = Object.getOwnPropertyDescriptor(store, "readDocument"), latestPartition = Object.getOwnPropertyDescriptor(store, "forOrganization");
      if (!latestRead || !("value" in latestRead) || latestRead.value !== read.value || !latestPartition ||
          !("value" in latestPartition) || latestPartition.value !== partition.value) throw unavailable();
    };
    return Object.freeze({organizationId: organization?.value,
      readDocument<T>(namespace: string, key: string) {
        same();
        const operation = Promise.resolve().then(async () => {
          same(); const value = await Reflect.apply(read.value, store, [namespace, key]); same();
          return value === undefined ? undefined : cloneStructuredJson(value);
        });
        pending.add(operation);
        // A discarded caller promise must not escape as an unhandled rejection.
        void operation.then(() => pending.delete(operation), () => pending.delete(operation));
        return operation as Promise<StructuredDocument<T> | undefined>;
      },
      forOrganization(organizationId: NonNullable<StructuredDocumentStore["organizationId"]>) {
        same(); if (!isOrganizationId(organizationId)) throw unavailable();
        const selected = Reflect.apply(partition.value as StructuredDocumentStore["forOrganization"], store, [organizationId]); same(); return wrap(selected);
      }});
  };
  return {reader: wrap(owner), async close() {
    const unfinished = [...pending]; active = false;
    if (unfinished.length) {await Promise.allSettled(unfinished); throw unavailable();}
  }};
}

function captureAuthority(raw: DocumentMutationAuthority) {
  const unavailable = () => new Error("Original document mutation authority is unavailable.");
  if (!raw || types.isProxy(raw) || ![Object.prototype, null].includes(Object.getPrototypeOf(raw))) throw unavailable();
  const keys = Reflect.ownKeys(raw);
  if (keys.length !== 2 || keys.some(key => key !== "assertCurrent" && key !== "assertAllowed")) throw unavailable();
  const selected = (key: keyof DocumentMutationAuthority) => {
    const property = Object.getOwnPropertyDescriptor(raw, key);
    if (!property || !("value" in property) || !property.enumerable || typeof property.value !== "function" || types.isProxy(property.value)) throw unavailable();
    return property.value as Function;
  };
  const check = selected("assertCurrent"), allow = selected("assertAllowed");
  const current = () => {
    if (selected("assertCurrent") !== check || selected("assertAllowed") !== allow) throw unavailable();
    const result = Reflect.apply(check, raw, []);
    if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
    if (result !== undefined) throw unavailable();
  };
  return {current, async allowed(reader?: DocumentMutationPolicyReader) {
    current(); const result = await Reflect.apply(allow, raw, [reader]); current();
    if (result !== undefined) throw unavailable();
  }};
}

const fileMutationQueues = new Map<string, Promise<void>>();

export async function readDocumentRecord<T>(
  options: DocumentRecordPersistenceOptions,
  relativeFilePath: string,
  fallback: T,
): Promise<ReadDocumentRecordResult<T>> {
  const identity = resolveDocumentIdentity(relativeFilePath);
  if (options.documents) {
    const document = await options.documents.readDocument<T>(
      identity.namespace,
      identity.key,
    );
    return document
      ? { found: true, value: cloneStructuredJson(document.value) }
      : { found: false, value: cloneDocumentFallback(fallback) };
  }

  try {
    const source = await readFile(
      path.join(options.rootDirectory, relativeFilePath),
      "utf8",
    );
    return { found: true, value: JSON.parse(source) as T };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { found: false, value: cloneDocumentFallback(fallback) };
    }
    throw error;
  }
}

function cloneDocumentFallback<T>(fallback: T): T {
  return fallback === undefined ? fallback : cloneStructuredJson(fallback);
}

async function publishDocument(temporary: string, target: string, beforePublish?: () => void): Promise<void> {
  for (const delay of [25, 50, 100]) {
    beforePublish?.();
    try {
      await rename(temporary, target);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (process.platform !== "win32" || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw error;
      await setTimeout(delay);
    }
  }
  beforePublish?.();
  await rename(temporary, target);
}

export async function writeDocumentRecord<T>(
  options: DocumentRecordPersistenceOptions,
  relativeFilePath: string,
  value: T,
  beforePublish?: () => void,
): Promise<void> {
  const safeValue = cloneStructuredJson(value);
  const identity = resolveDocumentIdentity(relativeFilePath);
  if (options.documents) {
    if (beforePublish) throw new Error("Fenced document writes require an original owned transaction.");
    await options.documents.writeDocument(
      identity.namespace,
      identity.key,
      safeValue,
    );
    return;
  }

  const target = path.join(options.rootDirectory, relativeFilePath);
  const temporaryPath = `${target}.${process.pid}.${randomUUID()}.tmp`;
  beforePublish?.();
  const temporary = await open(temporaryPath, "wx");
  try {
    try {
      await temporary.writeFile(`${JSON.stringify(safeValue, null, 2)}\n`, "utf8");
    } finally {
      await temporary.close();
    }
    await publishDocument(temporaryPath, target, beforePublish);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

/**
 * Recomputes a pure whole-document mutation after optimistic conflicts. The
 * callback must not perform I/O or other side effects because it may run more
 * than once. JSON compatibility mode serializes mutations within one process;
 * managed and SQLite database stores use revision compare-and-swap.
 */
export async function mutateDocumentRecord<T, TResult>(
  options: DocumentRecordPersistenceOptions,
  relativeFilePath: string,
  fallback: T,
  mutation: (current: T) => DocumentRecordMutation<T, TResult>,
  mutateOptions: MutateDocumentRecordOptions = {},
): Promise<TResult> {
  const maximumAttempts = mutateOptions.maximumAttempts ?? 64;
  const authority = mutateOptions.authority === undefined ? undefined : captureAuthority(mutateOptions.authority);
  const documentOrganizationId = mutateOptions.documentOrganizationId;
  if (documentOrganizationId !== undefined && (!isOrganizationId(documentOrganizationId) || !authority ||
      !options.documents || options.documents.organizationId !== undefined))
    throw new Error("Original platform record partition is unavailable.");
  if (
    !Number.isInteger(maximumAttempts) ||
    maximumAttempts < 1 ||
    maximumAttempts > 100
  ) {
    throw new RangeError(
      "maximumAttempts must be an integer from 1 through 100.",
    );
  }

  if (!options.documents) {
    const target = path.resolve(options.rootDirectory, relativeFilePath);
    const previous = fileMutationQueues.get(target) ?? Promise.resolve();
    let result!: TResult;
    const operation = previous.then(async () => {
      const current = await readDocumentRecord(
        options,
        relativeFilePath,
        fallback,
      );
      if (authority) {await authority.allowed(); authority.current();}
      const next = mutation(cloneStructuredJson(current.value));
      authority?.current();
      result = next.result;
      await writeDocumentRecord(options, relativeFilePath, next.value, authority?.current);
    });
    const settled = operation.then(
      () => undefined,
      () => undefined,
    );
    fileMutationQueues.set(target, settled);
    try {
      await operation;
      return result;
    } finally {
      if (fileMutationQueues.get(target) === settled) {
        fileMutationQueues.delete(target);
      }
    }
  }

  if (authority) {
    const documents = options.documents;
    if (types.isProxy(documents)) throw new Error("Fenced document mutation is unavailable.");
    const property = Object.getOwnPropertyDescriptor(documents, "runInOwnedTransaction");
    if (!property || !("value" in property) || typeof property.value !== "function" || types.isProxy(property.value))
      throw new Error("Fenced document mutation requires an original owned transaction.");
    const owned = property.value as NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>;
    const current = () => {
      authority.current();
      const latest = Object.getOwnPropertyDescriptor(documents, "runInOwnedTransaction");
      if (!latest || !("value" in latest) || latest.value !== owned) throw new Error("Original document transaction is unavailable.");
    };
    current();
    return Reflect.apply(owned, documents, [async (transaction: StructuredDocumentStore) => {
      current();
      const recordStore = documentOrganizationId === undefined ? transaction : transaction.forOrganization(documentOrganizationId);
      if (documentOrganizationId !== undefined && recordStore.organizationId !== documentOrganizationId)
        throw new Error("Original record partition is unavailable.");
      const selected = {...options, documents: recordStore};
      const record = await readDocumentRecord(selected, relativeFilePath, fallback);
      const policy = policyReader(transaction, current);
      try {await authority.allowed(policy.reader);}
      finally {await policy.close();}
      current();
      const next = mutation(cloneStructuredJson(record.value)); current();
      await writeDocumentRecord(selected, relativeFilePath, next.value);
      // The original transaction invokes this again at its actual commit boundary.
      current(); return next.result;
    }, current]);
  }

  const identity = resolveDocumentIdentity(relativeFilePath);
  let lastConflict: StructuredDocumentConflictError | undefined;
  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    const current = await options.documents.readDocument<T>(
      identity.namespace,
      identity.key,
    );
    const next = mutation(cloneStructuredJson(current?.value ?? fallback));
    try {
      await options.documents.writeDocument(
        identity.namespace,
        identity.key,
        next.value,
        {
          expectedRevision: current?.revision ?? 0,
        },
      );
      return next.result;
    } catch (error) {
      if (!(error instanceof StructuredDocumentConflictError)) throw error;
      lastConflict = error;
    }
  }
  throw (
    lastConflict ??
    new StructuredDocumentConflictError(identity.namespace, identity.key, 0)
  );
}

export function resolveDocumentIdentity(relativeFilePath: string): {
  namespace: string;
  key: string;
} {
  const normalized = relativeFilePath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.includes("../") || normalized === "..") {
    throw new Error(
      `Structured document path is invalid: ${relativeFilePath}.`,
    );
  }
  const separator = normalized.lastIndexOf("/");
  return separator < 0
    ? { namespace: "root", key: normalized }
    : {
        namespace: normalized.slice(0, separator),
        key: normalized.slice(separator + 1),
      };
}
