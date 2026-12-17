import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import type {AssistantCredentialOwner} from "../../shared/composition/composeAssistantCredentialOwner";
import {composeHeadlessHostAutomation} from "../../shared/composition/composeHeadlessHostAutomation";
import {composeServerHost, type ComposeServerHostOptions, type ServerHostComposition} from "./composeServerHost";

type ApplicationOptions = Omit<ComposeServerHostOptions, "headlessHostAutomation" | "ordinaryModelAutomationAdmission">;
const unavailable = () => new Error("Managed assistant host configuration is unavailable.");

/** Trusted server bootstrap. Request identity and protected keys remain owned
 * by the original Root. No key, provider or runtime work occurs here. */
export function composeManagedApplicationHost(options: ApplicationOptions): ServerHostComposition {
  if (!options || types.isProxy(options) || "headlessHostAutomation" in options || "ordinaryModelAutomationAdmission" in options)
    throw unavailable();
  const persistence = options.persistence;
  if (persistence && types.isProxy(persistence)) throw unavailable();
  const documents = persistence?.documents, organizationDocuments = persistence?.organizationDocuments;
  if (documents && types.isProxy(documents) || organizationDocuments && types.isProxy(organizationDocuments)) throw unavailable();
  const partition = organizationDocuments && Object.getOwnPropertyDescriptor(organizationDocuments, "organizationId");
  // The organization facade resolves its identity inside each HTTP request.
  // Reading it at startup cannot establish a tenant identity.
  if (process.platform !== "win32" || !documents || documents.organizationId !== undefined || !documents.runInOwnedTransaction ||
      !organizationDocuments || organizationDocuments === documents || partition && "value" in partition && partition.value !== undefined ||
      !options.organizationContextProvider || !options.organizationAuthorizer ||
      !options.originalModelDownloads || !options.managedSavedState || !options.managedHeadlessAgent ||
      options.ordinaryImageGenerationAdmission !== undefined || options.ordinaryDatasetPreparationAdmission !== undefined)
    return composeServerHost(options);
  const hostIncarnationId = randomUUID();
  if (!isHeadlessHostIncarnationId(hostIncarnationId)) throw unavailable();
  let root: ServerHostComposition | undefined;
  const deniedCredentials = Object.freeze<AssistantCredentialOwner>({
    async getSecret() {return undefined;}, async hasSecret() {return false;},
    async setSecret() {throw unavailable();}, async clearSecret() {throw unavailable();},
    async captureAssistantCredential() {return undefined;},
  });
  const assembly = composeHeadlessHostAutomation(Object.freeze({
    host: Object.freeze({documents, hostIncarnationId,
      isHostCurrent: () => root !== undefined, isAdmissionReady: () => root !== undefined}),
    catalog: Object.freeze({managed: true, enablePlanReview: true, enableModelTaskControl: true, enableImageActions: true,
      enableAppSettingsReadiness: true,
      enableManagedWorkspaceActions: options.managedHeadlessAgent.browserObservationAuthorizer !== undefined &&
        originalModelMethod(documents, "publishWithStableReads") !== undefined,
      enableAuthoring: false, enableConversation: false, enableManagedConsent: false, enableManagedDelivery: false,
      enablePresentation: false, guides: undefined,
      async forward() {return {ok: false as const, code: "headless.forbidden" as const};}}),
    assistant: Object.freeze({credentials: deniedCredentials, now: undefined, fetch: undefined, containsProtectedContent: () => false,
      async policy() {return false;}, async requestReview() {throw unavailable();}}),
  }));
  const configured = Object.freeze<ComposeServerHostOptions>({...options,
    ordinaryModelAutomationAdmission: undefined,
    headlessHostAutomation: Object.freeze({assembly, registeredClientId: randomUUID()})});
  root = composeServerHost(configured);
  return root;
}
