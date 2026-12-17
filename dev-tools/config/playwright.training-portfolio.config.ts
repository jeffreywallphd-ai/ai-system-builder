import {randomUUID} from "node:crypto";
import path from "node:path";
import {defineConfig} from "@playwright/test";

const root = path.resolve(__dirname, "../..");
const profile = path.join(root, "dev-tools/scripts/qualification/visual-composer");
export default defineConfig({
  build: {external: ["**/*.mjs"]},
  globalSetup: path.join(profile, "training-portfolio-global-setup.mjs"),
  testDir: path.join(profile, "e2e"),
  testMatch: "packaged-desktop-headless-training.e2e.spec.ts",
  outputDir: path.join(root, "artifacts/qualification/visual-composer/training-playwright", randomUUID()),
  preserveOutput: "never",
  fullyParallel: false, workers: 1, retries: 0, timeout: 690_000,
  expect: {timeout: 8_000},
  use: {actionTimeout: 8_000, navigationTimeout: 15_000, screenshot: "off", trace: "off", video: "off"},
  reporter: [["list"], [path.join(profile, "sanitized-qualification-reporter.mjs")]],
  projects: [{name: "packaged-desktop"}],
});
