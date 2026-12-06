import type {ApplicationSettingDefinition} from "./application-settings";

export const ASSISTANT_PROVIDERS = ["openai", "anthropic", "gemini"] as const;
export type AssistantProvider = typeof ASSISTANT_PROVIDERS[number];
export interface AssistantModelSelection {provider: AssistantProvider; modelId: string;}

export const ASSISTANT_PROVIDER_KEY_SETTINGS = {
  openai: "assistant.openai.apiKey", anthropic: "assistant.anthropic.apiKey", gemini: "assistant.gemini.apiKey",
} as const;
export const ASSISTANT_DEFAULT_MODEL_SETTING = "assistant.defaultModel";
export const ASSISTANT_PROVIDER_LABELS: Readonly<Record<AssistantProvider, string>> = {
  openai: "OpenAI", anthropic: "Anthropic", gemini: "Google Gemini",
};

/** A single selection, not independent preferences that can select the wrong key. */
export function normalizeAssistantModelSelection(value: unknown): AssistantModelSelection | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(fields).length !== 2 || !fields.provider || !fields.modelId) return;
  const provider: unknown = fields.provider.value, modelId: unknown = fields.modelId.value;
  if (typeof provider !== "string" || !(ASSISTANT_PROVIDERS as readonly string[]).includes(provider)
    || typeof modelId !== "string" || modelId.length < 1 || modelId.length > 200
    || !/^[A-Za-z0-9]/.test(modelId) || /[^A-Za-z0-9._:/-]/.test(modelId)) return;
  return {provider: provider as AssistantProvider, modelId};
}

export function assistantProviderForSetting(key: string): AssistantProvider | undefined {
  if (typeof key !== "string") return;
  return ASSISTANT_PROVIDERS.find(provider => ASSISTANT_PROVIDER_KEY_SETTINGS[provider] === key.trim());
}

// Hosts install these only when their protected key composition is connected.
// No default provider/model, capability, credential use or transfer is implied.
export const ASSISTANT_SETTING_DEFINITIONS: readonly ApplicationSettingDefinition[] = [
  ...ASSISTANT_PROVIDERS.map(provider => ({key: ASSISTANT_PROVIDER_KEY_SETTINGS[provider], category: "assistant" as const,
    label: `${ASSISTANT_PROVIDER_LABELS[provider]} API key`, valueKind: "secret" as const, sensitive: true,
    scope: "application" as const, description: "Save, replace or remove this provider's key. Saved keys are never displayed."})),
  {key: ASSISTANT_DEFAULT_MODEL_SETTING, category: "assistant", label: "Default assistant model", valueKind: "object",
    scope: "application", description: "Choose the API provider and its exact model ID. Saving a setting sends no provider request."},
];
