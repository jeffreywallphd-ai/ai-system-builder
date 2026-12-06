import {join} from "node:path";
import type {ApplicationSecretsPort, ApplicationSettingsPort} from "../../../application/ports/settings";
import type {OrganizationRequestContextProviderPort} from "../../../application/ports/organization";
import {ManageOrganizationAssistantSettingsService, ManageOrganizationProviderCredentialService,
  createProviderCredentialApplicationSecretsAdapter, type AuthorizeOperationService} from "../../../application/services/security";
import {createProtectedOrganizationAssistantCredentialStore} from "../../../adapters/security/credentials";
import {createStructuredOrganizationAssistantPreferencesAdapter} from "../../../adapters/persistence/settings";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {ASSISTANT_PROVIDERS, normalizeApplicationSettingKey} from "../../../contracts/settings";

/** No global fallback; called only with the host's explicit Managed authority. */
export function composeManagedAssistantSettings(options: {
  readonly legacySettings: ApplicationSettingsPort;
  readonly legacySecrets: ApplicationSecretsPort;
  readonly organizationContext: OrganizationRequestContextProviderPort;
  readonly authorizer: Pick<AuthorizeOperationService, "execute">;
  readonly documents: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly now?: () => string;
}) {
  const preferences = createStructuredOrganizationAssistantPreferencesAdapter(options.documents, options.now);
  const credentials = new ManageOrganizationProviderCredentialService({organizationContext: options.organizationContext,
    authorizer: options.authorizer, credentials: createProtectedOrganizationAssistantCredentialStore(join(options.rootDirectory, "secrets", "assistant-credentials")),
    now: options.now});
  const protectedSecrets = createProviderCredentialApplicationSecretsAdapter(credentials, {providers: ASSISTANT_PROVIDERS});
  const {legacySecrets} = options;
  const legacy: ApplicationSecretsPort = Object.freeze({setSecret: legacySecrets.setSecret.bind(legacySecrets), getSecret: legacySecrets.getSecret.bind(legacySecrets),
    clearSecret: legacySecrets.clearSecret.bind(legacySecrets), hasSecret: legacySecrets.hasSecret.bind(legacySecrets)});
  const selected = (key: string) => normalizeApplicationSettingKey(key).startsWith("assistant.") ? protectedSecrets : legacy;
  const secrets: ApplicationSecretsPort = {
    async setSecret(key, value) {await selected(key).setSecret(key, value);},
    async getSecret(key) {return selected(key).getSecret(key);},
    async hasSecret(key) {return selected(key).hasSecret(key);},
    async clearSecret(key) {await selected(key).clearSecret(key);},
  };
  const settings = new ManageOrganizationAssistantSettingsService({legacy: options.legacySettings, preferences,
    organizationContext: options.organizationContext, authorizer: options.authorizer});
  return {settings, secrets};
}
