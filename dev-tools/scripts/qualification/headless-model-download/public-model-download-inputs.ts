/** Controlled test selection. This is not a supplier or runtime admission API. */
import assert from "node:assert/strict";
import path from "node:path";
import {readPinnedPublicModelHostInputs} from "../headless-model-hosts/public-model-host-inputs";
import {GENERATED_TINY_MODEL_INPUT_FILES} from "../headless-training/bounded-training-feature-profile";

export type ControlledDownloadInputProfile = "synthetic" | "generated-tiny";
export const CONTROLLED_DOWNLOAD_INPUT_SETTING = "AISB_MODEL_SOURCE_FIXTURE_PINNED_INPUT";
type PinnedReader = typeof readPinnedPublicModelHostInputs;

/** The optional reader is an inert-test seam. Both fixed entries use the default
 * original pin verifier; no app request or command line can supply a reader. */
export async function readControlledDownloadInputs(profile: ControlledDownloadInputProfile, environment: NodeJS.ProcessEnv,
  readPinned: PinnedReader = readPinnedPublicModelHostInputs) {
  assert.ok(profile === "synthetic" || profile === "generated-tiny", "Unknown controlled download input profile.");
  if (profile === "synthetic") {
    return {profile, python: environment.ASB_HEADLESS_MODEL_DOWNLOAD_TEST_PYTHON, fixtureInput: undefined,
      contents: {"config.json": Buffer.from('{"model_type":"synthetic"}'), "tokenizer.json": Buffer.from('{"version":1}'),
        "model.safetensors": Buffer.from("synthetic; not model weights")} as Readonly<Record<string, Buffer>>};
  }
  const selected = await readPinned(environment);
  assert.ok(path.isAbsolute(selected.python) && path.isAbsolute(selected.model.directory), "Pinned local input selection is required.");
  assert.deepEqual([...selected.model.files.keys()].sort(), Object.keys(GENERATED_TINY_MODEL_INPUT_FILES).sort());
  const contents = Object.freeze(Object.fromEntries([...selected.model.files].map(([name, bytes]) => [name, Buffer.from(bytes)])));
  assert.equal(Object.values(contents).reduce((sum, bytes) => sum + bytes.length, 0), selected.model.totalBytes);
  return {profile, python: selected.python, fixtureInput: selected.model.directory, contents};
}

/** Explicit-only test entry. This grants no provider, ML execution or retry authority. */
export function requireValidTinyDownloadExecution(environment: NodeJS.ProcessEnv, argv: readonly string[]) {
  assert.equal(argv.length, 2, "The fixed valid-file download test accepts no arguments.");
  assert.equal(environment.ASB_RUN_CONTROLLED_VALID_MODEL_DOWNLOAD, "1", "Select the explicit controlled valid-file test.");
}
