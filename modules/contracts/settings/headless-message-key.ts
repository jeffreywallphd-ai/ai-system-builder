import type { ApplicationSettingDefinition } from "./application-settings";

export const HEADLESS_MESSAGE_KEY_SETTING = "runtime.headless.messageReplayKey" as const;

/** Added by Managed hosts only. This is not a frontier-provider API credential. */
export const HEADLESS_MESSAGE_KEY_DEFINITION: ApplicationSettingDefinition = {
  key: HEADLESS_MESSAGE_KEY_SETTING,
  category: "runtime",
  label: "Chat message replay key",
  description: "The server creates a private key to prevent a retried chat message from running twice.",
  instructions: "An owner or administrator can replace it with a custom key of 32 to 256 printable characters. Keep the key private and separate from API keys. Replacing it can prevent older messages from being retried. Clearing it turns off automated chat until a new key is saved. Earlier message records are kept.",
  valueKind: "secret",
  sensitive: true,
  scope: "application",
};
