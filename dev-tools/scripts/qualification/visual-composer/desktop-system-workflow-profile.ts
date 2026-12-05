import type {Client} from "@modelcontextprotocol/client";
import {requireDesktopAssetFocusConsent, desktopAssetToolCaller} from "./desktop-asset-workflow-profile";

export const DESKTOP_SYSTEM_WORKFLOW_TITLE = "packaged Desktop qualifies original System design build test publication and saved views";
export const DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS = Object.freeze([
  "node_modules/@playwright/test/cli.js", "test", "--config=dev-tools/config/playwright.visual-composer.config.ts",
  "--project=packaged-desktop", "--workers=1", "--retries=0", "--forbid-only", `--grep=${DESKTOP_SYSTEM_WORKFLOW_TITLE}$`,
  "packaged-desktop-headless-systems.e2e.spec.ts",
]);

// Reuse the original explicit native focus preference and short-read/owned-step
// timeouts. These guards grant no app pairing, plan or window authority.
export const requireDesktopSystemFocusConsent = requireDesktopAssetFocusConsent;
export function desktopSystemToolCaller(client: Pick<Client, "callTool">) {return desktopAssetToolCaller(client);}
