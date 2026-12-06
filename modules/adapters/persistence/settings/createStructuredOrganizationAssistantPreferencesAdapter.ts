import {createOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {normalizeAssistantModelSelection, type AssistantModelSelection} from "../../../contracts/settings";
import type {OrganizationAssistantPreferencesPort} from "../../../application/ports/settings";
import type {StructuredDocumentStore} from "../shared";

const NAMESPACE = "assistant-preferences", KEY = "default-model";
const unavailable = () => new Error("Organization assistant preferences are unavailable.");
function selection(value: unknown): AssistantModelSelection {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join() !== "selection,version" || (value as {version?: unknown}).version !== 1) throw unavailable();
  const result = normalizeAssistantModelSelection((value as {selection?: unknown}).selection);
  if (!result) throw unavailable();
  return result;
}

/** Existing partition and owned transaction, not a new storage boundary. */
export function createStructuredOrganizationAssistantPreferencesAdapter(documents: StructuredDocumentStore,
  now: () => string = () => new Date().toISOString()): OrganizationAssistantPreferencesPort {
  const transact = documents.runInOwnedTransaction?.bind(documents);
  if (!transact || documents.organizationId !== undefined) throw unavailable();
  function partition(store: StructuredDocumentStore, organizationId: OrganizationId) {
    if (createOrganizationId(organizationId) !== organizationId) throw unavailable();
    const result = store.forOrganization(organizationId);
    if (result.organizationId !== organizationId) throw unavailable();
    return result;
  }
  return {
    async readDefault(organizationId) {
      const record = await partition(documents, organizationId).readDocument<unknown>(NAMESPACE, KEY);
      return record ? {selection: selection(record.value), updatedAt: record.updatedAt} : {};
    },
    async writeDefault(request) {
      const organizationId = createOrganizationId(request.organizationId);
      if (organizationId !== request.organizationId || typeof request.assertCurrent !== "function") throw unavailable();
      const value = request.selection === undefined ? undefined : normalizeAssistantModelSelection(request.selection);
      if (request.selection !== undefined && !value) throw unavailable();
      const assertCurrent = request.assertCurrent;
      assertCurrent();
      return transact(async transaction => {
        assertCurrent();
        const store = partition(transaction, organizationId), record = await store.readDocument<unknown>(NAMESPACE, KEY);
        assertCurrent();
        if (record) selection(record.value);
        if (value) {
          const written = await store.writeDocument(NAMESPACE, KEY, {version: 1, selection: value}, {expectedRevision: record?.revision ?? 0});
          assertCurrent();
          return {selection: value, updatedAt: written.updatedAt};
        }
        if (record) await store.deleteDocument(NAMESPACE, KEY, record.revision);
        assertCurrent();
        return {updatedAt: now()};
      }, assertCurrent);
    },
  };
}
