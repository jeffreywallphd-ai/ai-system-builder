import assert from "node:assert/strict";
import {types} from "node:util";
import type {Client} from "@modelcontextprotocol/client";
import {callAssetFeatureTool, type AssetToolCall} from "./headless-asset-workflow-journey";

export const DESKTOP_ASSET_WORKFLOW_TITLE = "packaged Desktop qualifies custom Asset authoring and exact saved views through MCP";
export const DESKTOP_ASSET_WORKFLOW_ARGUMENTS = Object.freeze([
  "node_modules/@playwright/test/cli.js", "test", "--config=dev-tools/config/playwright.visual-composer.config.ts",
  "--project=packaged-desktop", "--workers=1", "--retries=0", "--forbid-only",
  `--grep=${DESKTOP_ASSET_WORKFLOW_TITLE}$`, "packaged-desktop-headless-assets.e2e.spec.ts",
]);
export class DesktopAssetFocusRequiredError extends Error {
  constructor() {super("This Desktop test needs permission to focus its separate test window.");}
}
/** A developer preference guard only. The app's original focused-window,
 * pairing, separate plan approval and window consent checks still apply. */
export function requireDesktopAssetFocusConsent(environment: unknown): void {
  if (!environment || typeof environment !== "object" || Array.isArray(environment) || types.isProxy(environment))
    throw new DesktopAssetFocusRequiredError();
  const descriptor = Object.getOwnPropertyDescriptor(environment, "AISB_QUALIFICATION_ALLOW_ASSET_FOCUS");
  if (!descriptor || !("value" in descriptor) || descriptor.value !== "1") throw new DesktopAssetFocusRequiredError();
}
/** Preserve the existing approved-step startup ceiling. All other Asset reads
 * keep the shared driver's short timeout and strict reply/failure decoder. */
export function desktopAssetToolCaller(client: Pick<Client, "callTool">): AssetToolCall {
  const call = client.callTool.bind(client);
  return (name, input = {}) => callAssetFeatureTool({callTool: (request, options) =>
    call(request, {...options, timeout: request.name === "aisb_run_approved_build_step" ? 90_000 : 8_000})}, name, input);
}
