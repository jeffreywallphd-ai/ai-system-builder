import {join} from "node:path";
import type {ApplicationSecretsPort, ApplicationSettingsPort} from "../../../application/ports/settings";
import type {OrganizationRequestContextProviderPort} from "../../../application/ports/organization";
import {ManageOrganizationAssistantSettingsService, ManageOrganizationProviderCredentialService,
  createProviderCredentialApplicationSecretsAdapter, type AuthorizeOperationService} from "../../../application/services/security";
import {createProtectedOrganizationAssistantCredentialStore} from "../../../adapters/security/credentials";
import {createStructuredOrganizationAssistantPreferencesAdapter} from "../../../adapters/persistence/settings";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {ASSISTANT_PROVIDERS, normalizeApplicationSettingKey} from "../../../contracts/settings";
import {composeAssistantCredentialOwner} from "../../shared/composition/composeAssistantCredentialOwner";
import {isOrganizationId} from "../../../contracts/organization";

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
  const contextOwner = options.organizationContext;
  const preferences = createStructuredOrganizationAssistantPreferencesAdapter(options.documents, options.now);
  const credentials = new ManageOrganizationProviderCredentialService({organizationContext: contextOwner,
    authorizer: options.authorizer, credentials: createProtectedOrganizationAssistantCredentialStore(join(options.rootDirectory, "secrets", "assistant-credentials")),
    now: options.now});
  const protectedSecrets = createProviderCredentialApplicationSecretsAdapter(credentials, {providers: ASSISTANT_PROVIDERS});
  const {legacySecrets} = options;
  const legacy: ApplicationSecretsPort = Object.freeze({setSecret: legacySecrets.setSecret.bind(legacySecrets), getSecret: legacySecrets.getSecret.bind(legacySecrets),
    clearSecret: legacySecrets.clearSecret.bind(legacySecrets), hasSecret: legacySecrets.hasSecret.bind(legacySecrets)});
  const selected = (key: string) => normalizeApplicationSettingKey(key).startsWith("assistant.") ? protectedSecrets : legacy;
  const contextMethod = contextOwner.getCurrentOrganizationContext;
  const originalContext = contextMethod.bind(contextOwner);
  const secrets = composeAssistantCredentialOwner({
    async setSecret(key, value) {await selected(key).setSecret(key, value);},
    async getSecret(key) {return selected(key).getSecret(key);},
    async hasSecret(key) {return selected(key).hasSecret(key);},
    async clearSecret(key) {await selected(key).clearSecret(key);},
  }, {currentScope: () => {
    if (options.organizationContext !== contextOwner || contextOwner.getCurrentOrganizationContext !== contextMethod) return;
    const current = originalContext();
    if (options.organizationContext !== contextOwner || contextOwner.getCurrentOrganizationContext !== contextMethod) return;
    return current && isOrganizationId(current.organizationId) ? current.organizationId : undefined;
  }});
  const settings = new ManageOrganizationAssistantSettingsService({legacy: options.legacySettings, preferences,
    organizationContext: contextOwner, authorizer: options.authorizer});
  return {settings, secrets};
}
