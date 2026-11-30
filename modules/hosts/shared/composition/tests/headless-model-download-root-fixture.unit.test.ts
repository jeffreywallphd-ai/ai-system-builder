import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {controlledModelDownloadTree} from "./headless-model-download-root-fixture";

test("the controlled provider preserves original three-file defaults and order", () => {
  const files = controlledModelDownloadTree();
  assert.deepEqual(files.map(file => file.path), ["config.json", "tokenizer.json", "model.safetensors"]);
  assert.ok(files.every(file => file.size === 10 && file.oid === "b".repeat(40)));
  assert.deepEqual(files[2]!.lfs, {oid: "c".repeat(64), size: 10, pointerSize: 120});
});

test("every supplied supplemental model file is listed with its exact byte integrity", () => {
  const names = ["config.json", "tokenizer.json", "model.safetensors", "tokenizer_config.json", "generation_config.json", "special_tokens_map.json"];
  const contents = Object.fromEntries(names.map(name => [name, Buffer.from("inert content for " + name)]));
  const files = controlledModelDownloadTree(contents);
  assert.equal(files.length, 6);
  assert.deepEqual(files.map(file => file.path), ["config.json", "tokenizer.json", "model.safetensors",
    "generation_config.json", "special_tokens_map.json", "tokenizer_config.json"]);
  for (const file of files) {
    const bytes = contents[file.path]!;
    assert.equal(file.size, bytes.length);
    assert.equal(file.oid, createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"));
    if (file.path.endsWith("safetensors")) assert.equal(file.lfs!.oid, createHash("sha256").update(bytes).digest("hex"));
    else assert.equal(file.lfs, undefined);
  }
});
