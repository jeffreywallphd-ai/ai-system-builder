import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {GENERATED_TINY_MODEL_INPUT_FILES} from "../headless-training/bounded-training-feature-profile";
import {CONTROLLED_DOWNLOAD_INPUT_SETTING, readControlledDownloadInputs, requireValidTinyDownloadExecution} from "./public-model-download-inputs";

test("the default synthetic profile preserves three original byte values without reading model inputs", async () => {
  let reads = 0;
  const input = await readControlledDownloadInputs("synthetic", {ASB_HEADLESS_MODEL_DOWNLOAD_TEST_PYTHON: "inert-existing-python"},
    async () => {reads++; throw Error("No pinned input read for the default profile.");});
  assert.equal(reads, 0); assert.equal(input.python, "inert-existing-python"); assert.equal(input.fixtureInput, undefined);
  assert.deepEqual(Object.keys(input.contents), ["config.json", "tokenizer.json", "model.safetensors"]);
  assert.equal(input.contents["config.json"]!.toString(), '{"model_type":"synthetic"}');
  assert.equal(input.contents["tokenizer.json"]!.toString(), '{"version":1}');
  assert.equal(input.contents["model.safetensors"]!.toString(), "synthetic; not model weights");
  input.contents["config.json"]!.fill(0);
  assert.equal((await readControlledDownloadInputs("synthetic", {})).contents["config.json"]!.toString(), '{"model_type":"synthetic"}');
});

test("valid input uses the original verifier result and captures a separate six-file byte dictionary", async () => {
  const environment = {ASB_HEADLESS_TRAINING_TEST_INPUT: "caller-spelling", ASB_HEADLESS_MODEL_DOWNLOAD_TEST_PYTHON: "unused-legacy-python"};
  const directory = path.resolve("inert-verified-input"), python = path.resolve("inert-verified-python");
  const files = new Map(Object.keys(GENERATED_TINY_MODEL_INPUT_FILES).map(name => [name, Buffer.from("inert-" + name)]));
  const totalBytes = [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0);
  let reads = 0;
  const input = await readControlledDownloadInputs("generated-tiny", environment, async supplied => {
    reads++; assert.equal(supplied, environment); return {python, model: {directory, files, totalBytes}};
  });
  assert.equal(reads, 1); assert.equal(input.python, python); assert.equal(input.fixtureInput, directory);
  assert.deepEqual(Object.keys(input.contents).sort(), Object.keys(GENERATED_TINY_MODEL_INPUT_FILES).sort());
  assert.equal(Object.isFrozen(input.contents), true);
  const first = [...files.keys()][0]!; const captured = Buffer.from(input.contents[first]!);
  files.get(first)!.fill(0); assert.deepEqual(input.contents[first], captured);
  assert.deepEqual(environment, {ASB_HEADLESS_TRAINING_TEST_INPUT: "caller-spelling", ASB_HEADLESS_MODEL_DOWNLOAD_TEST_PYTHON: "unused-legacy-python"});
});

test("invalid or failed valid selection does not fall back to synthetic input", async () => {
  let reads = 0;
  const reader = async () => {reads++; throw Error("Controlled pin refusal.");};
  await assert.rejects(() => readControlledDownloadInputs("other" as never, {}, reader)); assert.equal(reads, 0);
  await assert.rejects(() => readControlledDownloadInputs("generated-tiny", {}, reader), /Controlled pin refusal/); assert.equal(reads, 1);
  const partial = async () => ({python: path.resolve("inert-python"), model: {directory: path.resolve("inert-input"),
    files: new Map([["config.json", Buffer.from("inert")]]), totalBytes: 5}});
  await assert.rejects(() => readControlledDownloadInputs("generated-tiny", {}, partial));
});

test("the explicit entry refuses missing flags and extra arguments without an effect", () => {
  assert.throws(() => requireValidTinyDownloadExecution({}, ["node", "fixed-entry"]));
  assert.throws(() => requireValidTinyDownloadExecution({ASB_RUN_CONTROLLED_VALID_MODEL_DOWNLOAD: "1"}, ["node", "fixed-entry", "extra"]));
  requireValidTinyDownloadExecution({ASB_RUN_CONTROLLED_VALID_MODEL_DOWNLOAD: "1"}, ["node", "fixed-entry"]);
});

test("the Node and Python fixed input settings agree", async () => {
  const source = await readFile(path.resolve(__dirname, "../../../../modules/adapters/runtime/python/worker/tests/model_source_valid_tiny_fixture.py"), "utf8");
  assert.equal(/^INPUT_SETTING = "([A-Z_]+)"$/m.exec(source)?.[1], CONTROLLED_DOWNLOAD_INPUT_SETTING);
});
