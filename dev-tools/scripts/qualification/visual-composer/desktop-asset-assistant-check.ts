import path from "node:path";
import {pathToFileURL} from "node:url";
import {desktopAssetAssistantPlaywrightArguments} from "./desktop-assistant-workflow-profile";

async function main() {
  const [entry, ...args] = desktopAssetAssistantPlaywrightArguments(process.argv.slice(2), process.env);
  const executable = path.resolve(entry!);
  process.env.VISUAL_COMPOSER_DESKTOP_ASSET_ASSISTANT_TIMING = "1";
  process.argv = [process.execPath, executable, ...args];
  await import(pathToFileURL(executable).href);
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : "The fixed Desktop Asset check could not start.");
  process.exitCode = 1;
});
