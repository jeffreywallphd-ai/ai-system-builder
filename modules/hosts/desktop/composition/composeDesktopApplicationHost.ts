import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import type {AssistantCredentialOwner} from "../../shared/composition/composeAssistantCredentialOwner";
import {composeHeadlessHostAutomation} from "../../shared/composition/composeHeadlessHostAutomation";
import {composeDesktopHost, type ComposeDesktopHostOptions, type DesktopHostComposition} from "./composeDesktopHost";

type ApplicationOptions = Omit<ComposeDesktopHostOptions, "headlessHostAutomation" | "ordinaryModelAutomationAdmission">;
const unavailable = () => new Error("Desktop assistant host configuration is unavailable.");

/** Trusted application bootstrap, not a renderer setting or test switch.
 * The Root binds its actual Settings/key owner, stored policy and forwarder.
 * The assembly's unused external-controller entry is deliberately denied. */
export function composeDesktopApplicationHost(options: ApplicationOptions): DesktopHostComposition {
  if (!options || types.isProxy(options) || "headlessHostAutomation" in options || "ordinaryModelAutomationAdmission" in options)
    throw unavailable();
  const documents = options.persistence?.documents, organizationDocuments = options.persistence?.organizationDocuments;
  const identity = options.localIdentity;
  if (!documents || types.isProxy(documents) || documents.organizationId !== undefined || !identity || types.isProxy(identity) ||
      !organizationDocuments || organizationDocuments.organizationId !== identity.organizationId) throw unavailable();
  const hostIncarnationId = randomUUID();
  if (!isHeadlessHostIncarnationId(hostIncarnationId)) throw unavailable();
  let root: DesktopHostComposition | undefined;
  const deniedCredentials = Object.freeze<AssistantCredentialOwner>({
    async getSecret() {return undefined;}, async hasSecret() {return false;},
    async setSecret() {throw unavailable();}, async clearSecret() {throw unavailable();},
    async captureAssistantCredential() {return undefined;},
  });
  const assembly = composeHeadlessHostAutomation(Object.freeze({
    host: Object.freeze({documents, hostIncarnationId,
      // Root retirement and stopAdmission retain their separate original
      // observers. This names only this live in-process bootstrap instance.
      isHostCurrent: () => root !== undefined, isAdmissionReady: () => root !== undefined}),
    catalog: Object.freeze({managed: false, enablePlanReview: true, enableModelTaskControl: true, enableImageActions: true, enableWorkspaceActions: true,
      enableAppSettingsReadiness: true,
      enableAuthoring: false, enableConversation: false, enableManagedConsent: false, enableManagedDelivery: false,
      enablePresentation: false, guides: undefined,
      async forward() {return {ok: false as const, code: "headless.forbidden" as const};}}),
    assistant: Object.freeze({credentials: deniedCredentials, now: undefined, fetch: undefined, containsProtectedContent: () => false,
      async policy() {return false;}, async requestReview() {throw unavailable();}}),
  }));
  const configured = Object.freeze<ComposeDesktopHostOptions>({...options,
    ordinaryModelAutomationAdmission: undefined,
    headlessHostAutomation: Object.freeze({assembly, registeredClientId: randomUUID()})});
  // Construction reads no provider keys and issues no tool/provider/runtime work.
  root = composeDesktopHost(configured);
  return root;
}
