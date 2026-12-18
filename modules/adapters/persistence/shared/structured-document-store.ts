import type { OrganizationId } from "../../../contracts/organization";

export interface StructuredDocument<T = unknown> {
  readonly namespace: string;
  readonly key: string;
  readonly value: T;
  readonly revision: number;
  readonly updatedAt: string;
}

export const MAX_STRUCTURED_DOCUMENT_READ_KEYS = 32;

export interface StructuredDocumentWriteOptions {
  /** Revision 0 means insert only when the document is still absent. */
  readonly expectedRevision?: number;
  readonly updatedAt?: string;
}

/**
 * Adapter-internal persistence seam used to preserve application repository
 * contracts while deployment hosts select SQLite or PostgreSQL.
 *
 * This is intentionally not an application port. Domain/application code must
 * continue to depend on the typed repository ports for each record family.
 */
export interface StructuredDocumentStore {
  /** Undefined identifies the unassigned platform/legacy partition. */
  readonly organizationId?: OrganizationId;
  /** Returns a store whose operations are isolated to exactly one organization. */
  forOrganization(organizationId: OrganizationId): StructuredDocumentStore;
  readDocument<T>(namespace: string, key: string): Promise<StructuredDocument<T> | undefined>;
  /** Optional bounded exact-key lookup, ordered like the request. Authority-bearing transaction views omit it. */
  readDocumentsByKeys?<T>(namespace: string, keys: readonly string[]): Promise<readonly (StructuredDocument<T> | undefined)[]>;
  listNamespaces(): Promise<readonly string[]>;
  listDocuments<T>(namespace: string): Promise<readonly StructuredDocument<T>[]>;
  writeDocument<T>(
    namespace: string,
    key: string,
    value: T,
    options?: StructuredDocumentWriteOptions,
  ): Promise<StructuredDocument<T>>;
  deleteDocument(namespace: string, key: string, expectedRevision?: number): Promise<boolean>;
  runInTransaction<T>(work: (transaction: StructuredDocumentStore) => Promise<T>): Promise<T>;
  /**
   * Optional root-owned transaction with a synchronous check immediately before
   * commit. Transaction views must omit it. Never reports a callback error as
   * confirmed when rollback itself was not confirmed.
   * A Serializable implementation can retry the complete callback and check.
   * Keep each attempt's state local and use only the supplied transaction for
   * database access. Await every operation and defer external effects until commit.
   */
  runInOwnedTransaction?<T>(work: (transaction: StructuredDocumentStore) => Promise<T>, beforeCommit: () => void): Promise<T>;
  /**
   * Publish an already committed result while exact records used for its
   * authorization remain locked against modification. The supplied view
   * supports point reads only. Neither the checks nor the synchronous send
   * are retried. The caller must handle an uncertain cleanup after sending.
   */
  publishWithStableReads?(check: (reader: StructuredDocumentStore) => Promise<boolean>, publish: () => boolean): Promise<boolean>;
}

export class StructuredDocumentConflictError extends Error {
  public constructor(namespace: string, key: string, expectedRevision: number) {
    super(`Structured document revision conflict for ${namespace}/${key}; expected revision ${expectedRevision}.`);
    this.name = "StructuredDocumentConflictError";
  }
}

export function isStructuredDocumentConflict(error: unknown): error is StructuredDocumentConflictError {
  return error instanceof StructuredDocumentConflictError;
}

/** A stable point read conflicted before publication and rollback was confirmed.
 * This is not permission to retry the check/send or an uncertain mutation. */
export class StructuredDocumentPublicationUnavailableError extends Error {
  public constructor() {
    super("Structured document publication is temporarily unavailable.");
    this.name = "StructuredDocumentPublicationUnavailableError";
  }
}

export function cloneStructuredJson<T>(value: T): T {
  if (value === undefined) {
    throw new TypeError("Structured document values must be JSON-compatible and cannot be undefined.");
  }
  return JSON.parse(JSON.stringify(value)) as T;
}
