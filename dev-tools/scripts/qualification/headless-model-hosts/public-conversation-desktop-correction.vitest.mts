/** Explicit finite post-fix verification. No ordinary discovery or retry loop. */
import {defineConfig} from "vitest/config";

export default defineConfig({test: {
  include: ["dev-tools/scripts/qualification/headless-model-hosts/public-conversation-hosts.feature.ts"],
  environment: "node", pool: "forks", maxWorkers: 1, fileParallelism: false,
  testTimeout: 300_000, hookTimeout: 30_000, env: {ASB_PUBLIC_TEXT_HOST: "Desktop", ASB_PUBLIC_TEXT_TRIAL: "correction"},
}});
