import type { OrganizationRequestContextProviderPort } from "../../../application/ports/organization";
import type { HeadlessMessageKeyStorePort } from "../../../application/ports/security";
import type { ApplicationSecretsPort } from "../../../application/ports/settings";
import { AuthorizeApplicationSettingMutationService } from "../../../application/services/security";
import type { AuthorizeOperationService } from "../../../application/services/security";
import { HEADLESS_MESSAGE_KEY_SETTING } from "../../../contracts/settings";

/** Compose with Managed-only definitions; no key value is exposed to readers. */
export function composeManagedMessageKeySettings(dependencies: {
  readonly organizationContext: OrganizationRequestContextProviderPort;
  readonly authorizer: Pick<AuthorizeOperationService, "execute">;
  readonly keys: HeadlessMessageKeyStorePort;
  readonly providerSecrets: ApplicationSecretsPort;
}): ApplicationSecretsPort {
  const { organizationContext, authorizer, keys, providerSecrets } = dependencies;
  const fallback = {
    setSecret: providerSecrets.setSecret.bind(providerSecrets),
    getSecret: providerSecrets.getSecret.bind(providerSecrets),
    clearSecret: providerSecrets.clearSecret.bind(providerSecrets),
    hasSecret: providerSecrets.hasSecret.bind(providerSecrets),
  };
  const operations = {
    getOrCreate: keys.getOrCreate.bind(keys), replace: keys.replace.bind(keys), disable: keys.disable.bind(keys),
  };
  const readContext = organizationContext.getCurrentOrganizationContext.bind(organizationContext);
  const authorize = new AuthorizeApplicationSettingMutationService({ organizationContext: {
    getCurrentOrganizationContext: readContext,
  }, authorizer: { execute: authorizer.execute.bind(authorizer) } });
  const denied = () => new Error("Chat message key settings are unavailable for this request.");
  function owner() {
    const original = readContext();
    if (!original) throw denied();
    const expected = Object.freeze({ ...original });
    const current = () => {
      const next = readContext();
      return next?.organizationId === expected.organizationId && next.principalId === expected.principalId &&
        next.requestId === expected.requestId && next.correlationId === expected.correlationId;
    };
    return { expected, current };
  }
  return {
    async setSecret(key, value) {
      if (key !== HEADLESS_MESSAGE_KEY_SETTING) return fallback.setSecret(key, value);
      const { expected, current } = owner();
      await authorize.authorizeSettingMutation({ key, operation: "update" });
      if (!current()) throw denied();
      if (!/^[!-~]{32,256}$/.test(value)) throw new Error("Use 32 to 256 printable characters for the chat message replay key.");
      await operations.replace(expected.organizationId, value);
      if (!current()) throw denied();
    },
    async getSecret(key) {
      if (key !== HEADLESS_MESSAGE_KEY_SETTING) return fallback.getSecret(key);
      throw new Error("Chat message replay keys cannot be read through Settings.");
    },
    async clearSecret(key) {
      if (key !== HEADLESS_MESSAGE_KEY_SETTING) return fallback.clearSecret(key);
      const { expected, current } = owner();
      await authorize.authorizeSettingMutation({ key, operation: "clear" });
      if (!current()) throw denied();
      await operations.disable(expected.organizationId);
      if (!current()) throw denied();
    },
    async hasSecret(key) {
      if (key !== HEADLESS_MESSAGE_KEY_SETTING) return fallback.hasSecret(key);
      const { expected, current } = owner();
      const lease = await operations.getOrCreate(expected.organizationId);
      if (!current()) throw denied();
      return lease !== undefined && await lease.isCurrent() && current();
    },
  };
}
