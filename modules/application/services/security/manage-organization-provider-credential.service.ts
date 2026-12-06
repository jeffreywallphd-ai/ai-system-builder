import { assistantProviderForSetting, type ApplicationSettingKey } from "../../../contracts/settings";
import {
  createSecurityApplicationError,
  PROVIDER_CREDENTIAL_PROVIDERS,
  type AuthContext,
  type ProviderCredentialProvider,
  type ProviderCredentialStatus,
  type SecurityScope,
} from "../../../contracts/security";
import type { ApplicationSecretsPort } from "../../ports/settings";
import type { OrganizationRequestContextProviderPort } from "../../ports/organization";
import type { ProviderCredentialStorePort } from "../../ports/security";
import type { AuthorizeOperationService } from "./authorize-operation.service";

const HUGGING_FACE_SETTING_KEY = "huggingface.token";

export class ManageOrganizationProviderCredentialService {
  public constructor(private readonly dependencies: {
    readonly organizationContext: OrganizationRequestContextProviderPort;
    readonly authorizer: Pick<AuthorizeOperationService, "execute">;
    readonly credentials: ProviderCredentialStorePort;
    readonly now?: () => string;
  }) {}

  public async getStatus(
    provider: ProviderCredentialProvider,
  ): Promise<ProviderCredentialStatus> {
    const context = await this.authorize(provider, "provider-credential:read", "read");
    context.assertCurrent();
    const record = await this.dependencies.credentials.readProviderCredential({
      organizationId: context.organizationId,
      provider,
    });
    context.assertCurrent();
    assertRecordOwner(record, context.organizationId, provider);
    return record ? {
      configured: true,
      maskedToken: maskSecret(record.secret, provider),
    } : { configured: false };
  }

  public async setCredential(
    provider: ProviderCredentialProvider,
    secret: string,
  ): Promise<ProviderCredentialStatus> {
    const normalized = normalizeSecret(secret, provider);
    const context = await this.authorize(provider, "provider-credential:write", "write");
    context.assertCurrent();
    await this.dependencies.credentials.writeProviderCredential({
      organizationId: context.organizationId,
      provider,
      secret: normalized,
      updatedAt: this.dependencies.now?.() ?? new Date().toISOString(),
    });
    context.assertCurrent();
    return { configured: true, maskedToken: maskSecret(normalized, provider) };
  }

  public async clearCredential(
    provider: ProviderCredentialProvider,
  ): Promise<ProviderCredentialStatus> {
    const context = await this.authorize(provider, "provider-credential:write", "delete");
    context.assertCurrent();
    await this.dependencies.credentials.deleteProviderCredential({
      organizationId: context.organizationId,
      provider,
    });
    context.assertCurrent();
    return { configured: false };
  }

  /** Internal use only: the raw secret must never cross a transport boundary. */
  public async resolveCredentialForUse(
    provider: ProviderCredentialProvider,
  ): Promise<string | undefined> {
    const context = await this.authorize(provider, "provider-credential:use", "use");
    context.assertCurrent();
    const record = await this.dependencies.credentials.readProviderCredential({
        organizationId: context.organizationId,
        provider,
      });
    context.assertCurrent();
    assertRecordOwner(record, context.organizationId, provider);
    return record?.secret;
  }

  private async authorize(
    provider: ProviderCredentialProvider,
    requiredScope: SecurityScope,
    action: string,
  ) {
    if (!PROVIDER_CREDENTIAL_PROVIDERS.includes(provider)) {
      throw createSecurityApplicationError("security.forbidden", "Unsupported provider credential.");
    }
    const original = this.dependencies.organizationContext.getCurrentOrganizationContext();
    if (!original) {
      throw createSecurityApplicationError(
        "security.forbidden",
        "Managed provider credential context is required.",
      );
    }
    const current = Object.freeze({ ...original });
    const assertCurrent = () => {
      const next = this.dependencies.organizationContext.getCurrentOrganizationContext();
      if (!next || next.organizationId !== current.organizationId || next.principalId !== current.principalId
        || next.requestId !== current.requestId || next.correlationId !== current.correlationId) {
        throw createSecurityApplicationError("security.forbidden", "Provider credential request is no longer current.");
      }
    };
    await this.dependencies.authorizer.execute({
      authContext: authContextFor(current.principalId),
      organizationId: current.organizationId,
      requestId: current.requestId,
      correlationId: current.correlationId,
      operation: `provider-credential.${provider}.${action}`,
      requiredScopes: [requiredScope],
      resource: {
        kind: "provider-credential",
        id: provider,
        organizationId: current.organizationId,
        requiresOrganizationOwnership: true,
      },
    });
    assertCurrent();
    return { ...current, assertCurrent };
  }
}

export function createProviderCredentialApplicationSecretsAdapter(
  credentials: Pick<
    ManageOrganizationProviderCredentialService,
    "getStatus" | "setCredential" | "clearCredential" | "resolveCredentialForUse"
  >,
  options: {readonly providers: readonly ProviderCredentialProvider[]} = {providers: ["huggingface"]},
): ApplicationSecretsPort {
  const providers = Object.freeze([...options.providers]);
  if (providers.length < 1 || providers.length > PROVIDER_CREDENTIAL_PROVIDERS.length
    || new Set(providers).size !== providers.length || providers.some(provider => !PROVIDER_CREDENTIAL_PROVIDERS.includes(provider))) {
    throw new Error("Unsupported managed credential provider configuration.");
  }
  const selected = (key: ApplicationSettingKey) => {
    const provider = providerForSetting(key);
    if (!providers.includes(provider)) throw new Error("Unsupported managed secret setting.");
    return provider;
  };
  return {
    async setSecret(key, value) {
      await credentials.setCredential(selected(key), value);
    },
    async getSecret(key) {
      return credentials.resolveCredentialForUse(selected(key));
    },
    async clearSecret(key) {
      await credentials.clearCredential(selected(key));
    },
    async hasSecret(key) {
      return (await credentials.getStatus(selected(key))).configured;
    },
  };
}

function providerForSetting(key: ApplicationSettingKey): ProviderCredentialProvider {
  if (key === HUGGING_FACE_SETTING_KEY) return "huggingface";
  const provider = assistantProviderForSetting(key);
  if (provider) return provider;
  throw new Error("Unsupported managed secret setting.");
}

function normalizeSecret(value: string, provider: ProviderCredentialProvider): string {
  if (typeof value !== "string" || !PROVIDER_CREDENTIAL_PROVIDERS.includes(provider)) {
    throw new Error("Provider credential must be a supported non-empty string.");
  }
  if (provider !== "huggingface") {
    if (value.length < 1 || value.length > 2048 || /[^!-~]/.test(value) || value === "********") {
      throw new Error("Enter a complete provider API key without spaces or control characters.");
    }
    return value;
  }
  const normalized = value.trim();
  if (!normalized) {
    throw new Error(`${provider} credential must be a non-empty string.`);
  }
  return normalized;
}

function maskSecret(value: string, provider: ProviderCredentialProvider): string {
  if (provider !== "huggingface") return "********";
  const normalized = value.trim();
  return normalized.length <= 4 ? "****" : `****${normalized.slice(-4)}`;
}

function assertRecordOwner(record: {organizationId: string; provider: ProviderCredentialProvider} | undefined,
  organizationId: string, provider: ProviderCredentialProvider): void {
  if (record && (record.organizationId !== organizationId || record.provider !== provider)) {
    throw createSecurityApplicationError("security.forbidden", "Provider credential storage is unavailable.");
  }
}

function authContextFor(principalId: string): AuthContext {
  return {
    authenticated: true,
    authMethod: "external",
    principal: {
      principalId,
      kind: "user",
      roles: [],
      scopes: [],
    },
  };
}

