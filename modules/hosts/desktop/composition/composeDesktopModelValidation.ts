import type {LocalIdentityProfile} from "../../../contracts/organization";
import {isOrganizationId} from "../../../contracts/organization";
import type {ModelValidationPolicyContext} from "../../../application/ports/model";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {RuntimeTaskRegistryPort} from "../../../application/ports/runtime";
import type {OwnedTaskReconcilerService} from "../../../application/services/runtime/owned-task-reconciler.service";
import type {OriginalModelValidationOptions} from "../../../application/use-cases/model/original-model-validation";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import type {DocumentMutationPolicyReader, StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {composeDesktopWorkspaceAuthorization} from "./composeDesktopWorkspaceAuthorization";

export interface DesktopModelValidationConfiguration {
  readonly identity: LocalIdentityProfile;
  readonly platform: StructuredDocumentStore;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
}
const unavailable = () => new Error("Desktop model validation access is unavailable.");

/** Reuse repository validation without supplying mutation, listing or transaction authority. */
function readonlyStore(reader: DocumentMutationPolicyReader): StructuredDocumentStore {
  const deny = async (): Promise<never> => {throw unavailable();};
  return Object.freeze({organizationId: reader.organizationId,
    readDocument: reader.readDocument.bind(reader),
    forOrganization(id) {return readonlyStore(reader.forOrganization(id));},
    listDocuments: deny, listNamespaces: deny, writeDocument: deny, deleteDocument: deny, runInTransaction: deny,
  } satisfies StructuredDocumentStore);
}

export function composeDesktopModelValidation(input: {
  readonly configuration: DesktopModelValidationConfiguration;
  readonly documents?: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly taskReconciler: OwnedTaskReconcilerService;
  readonly resolveTasks: () => Promise<RuntimeTaskRegistryPort>;
}) {
  const {configuration, documents, rootDirectory, taskReconciler, resolveTasks} = input;
  const identity = configuration.identity, organizationId = identity.organizationId, principalId = identity.principalId;
  const platform = configuration.platform;
  if (!isOrganizationId(organizationId) || typeof principalId !== "string" || !principalId.trim() ||
      platform.organizationId !== undefined || !platform.runInOwnedTransaction || documents?.organizationId !== organizationId)
    throw unavailable();
  const current = () => {
    taskReconciler.assertAccepting();
    if (configuration.identity !== identity || identity.organizationId !== organizationId || identity.principalId !== principalId ||
        configuration.platform !== platform || documents.organizationId !== organizationId) throw unavailable();
  };
  const originalWorkspaces = configuration.workspaces, originalAuthorization = configuration.authorization;
  const readWorkspace = originalWorkspaces.readWorkspace.bind(originalWorkspaces);
  const authorize = originalAuthorization.authorizeWorkspaceOperation.bind(originalAuthorization);
  const policyContext = (reader: DocumentMutationPolicyReader): ModelValidationPolicyContext => {
    current(); if (reader.organizationId !== undefined) throw unavailable();
    const root = readonlyStore(reader), selected = root.forOrganization(organizationId);
    return {workspaces: createLocalWorkspaceRepository({rootDirectory, documents: selected}),
      authorization: composeDesktopWorkspaceAuthorization({documents: root, localIdentity: identity})};
  };
  const originalValidation: OriginalModelValidationOptions = {
    taskReconciler, resolveTasks,
    async prepareAdmission(request) {
      current(); const workspaceId = request.workspaceId;
      return Object.freeze({assertCurrent: current, async assertAllowed(context?: ModelValidationPolicyContext) {
        current();
        const workspace = await (context ? context.workspaces.readWorkspace(workspaceId) : readWorkspace(workspaceId));
        current();
        if (!workspace || workspace.workspaceId !== workspaceId || workspace.organizationId !== organizationId || workspace.status !== "active") throw unavailable();
        const command = {workspace, operation: "model.validation", requiredScopes: ["model:read", "model:write"] as const};
        if (context) await context.authorization.authorizeWorkspaceOperation(command); else await authorize(command);
        current();
      }});
    },
  };
  return {originalValidation, validationPolicyContext: policyContext,
    validationPlatform: Object.freeze({documents: platform, organizationId})};
}
