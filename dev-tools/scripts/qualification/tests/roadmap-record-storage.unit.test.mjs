import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync, writeFileSync, mkdirSync, mkdtempSync, lstatSync, realpathSync, rmSync, renameSync, symlinkSync, unlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {decodeRoadmapRecordBytes} from "../roadmap-record-storage.mjs";
import {readQualificationJson} from "../functionality-qualification-core.mjs";

const vectors = JSON.parse(readFileSync(new URL("../../../../skills/manage-implementation-roadmaps/tests/fixtures/roadmap-storage-vectors.json", import.meta.url), "utf8"));
const quote = value => JSON.stringify(value).replace(/[\u007f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const canonical = value => typeof value === "string" ? quote(value) : Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : value && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => quote(key) + ":" + canonical(value[key])).join(",") + "}" : JSON.stringify(value);
const sha = value => createHash("sha256").update(value).digest("hex");
const rehash = value => {
  value.contentSha256 = sha(canonical({nodes: value.nodes, root: value.root}));
  return Buffer.from(canonical(value));
};
const example = () => JSON.parse(vectors.cases.find(v => v.id === "scalars").encoded_ascii);

for (const vector of vectors.cases) test("protocol vector keeps legacy JS values: " + vector.id, () => {
  assert.deepEqual(decodeRoadmapRecordBytes(Buffer.from(vector.encoded_ascii)), JSON.parse(vector.logical_json));
});

test("negative zero, independent repeated values and prototype names remain data", () => {
  const scalar = decodeRoadmapRecordBytes(Buffer.from(vectors.cases[0].encoded_ascii));
  assert.ok(Object.is(scalar.values[7], -0));
  const repeated = decodeRoadmapRecordBytes(Buffer.from(vectors.cases.find(v => v.id === "independent-repeated-values").encoded_ascii));
  repeated.left.list.push(4); assert.deepEqual(repeated.right.list, [1, 2, 3]);
  const proto = decodeRoadmapRecordBytes(Buffer.from(vectors.cases.find(v => v.id === "prototype-names").encoded_ascii));
  assert.equal(Object.getPrototypeOf(proto), Object.prototype); assert.equal(({}).polluted, undefined);
  assert.equal(Object.hasOwn(proto, "__proto__"), true); assert.equal(proto.__proto__.polluted, "own data");
});

test("canonical encoding admits LF/CRLF and rejects duplicate keys, extra whitespace, invalid UTF8 and BOM", () => {
  const raw = vectors.cases[0].encoded_ascii;
  assert.deepEqual(decodeRoadmapRecordBytes(Buffer.from(raw.replace(/\n$/, "\r\n"))), JSON.parse(vectors.cases[0].logical_json));
  const duplicate = raw.replace('{"contentSha256":', '{"storageVersion":"roadmap-record-tree-v1","contentSha256":');
  for (const bad of [Buffer.from(duplicate), Buffer.from(" " + raw), Buffer.from(raw + "\n"), Buffer.from([0xff]),
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(raw)]), Buffer.alloc(1048577, 32)]) {
    assert.throws(() => decodeRoadmapRecordBytes(bad), /bounded roadmap storage/);
  }
});

test("unknown versions, incorrect hashes and forged graphs fail even after recomputing the data hash", () => {
  for (const cause of ["version", "hash", "forward", "bool-index", "extra-field", "unused", "raw-number"]) {
    const value = example(), node = value.nodes.at(-1);
    if (cause === "version") value.storageVersion = "unknown";
    else if (cause === "hash") value.contentSha256 = "0".repeat(64);
    else if (cause === "forward") node.value[0][1] = ["ref", value.nodes.length - 1];
    else if (cause === "bool-index") value.root[1] = true;
    else if (cause === "extra-field") node.extra = true;
    else if (cause === "unused") node.value = [];
    else node.value[0][1] = 1;
    assert.throws(() => decodeRoadmapRecordBytes(cause === "hash" ? Buffer.from(canonical(value)) : rehash(value)), /bounded roadmap storage/, cause);
  }
});

test("numeric token ambiguity and nonfinite values are denied", () => {
  for (const atom of [["integer", "-0"], ["integer", "01"], ["integer", "1\n"], ["integer", "1".repeat(4301)],
    ["float", "7ff0000000000000"], ["float", "7ff8000000000000"], ["float", "0000000000000000\n"]]) {
    const value = example(); value.nodes.at(-1).value[0][1] = atom;
    assert.throws(() => decodeRoadmapRecordBytes(rehash(value)), /bounded roadmap storage/);
  }
});

test("weighted expansion is denied before a second JSON parse can allocate the logical tree", () => {
  const nodes = [{kind: "array", value: []}];
  for (let i = 1; i < 20; i++) nodes.push({kind: "array", value: [["ref", i - 1], ["ref", i - 1]]});
  nodes.push({kind: "object", value: [["tree", ["ref", nodes.length - 1]]]});
  const raw = rehash({storageVersion: "roadmap-record-tree-v1", contentSha256: "", root: ["ref", nodes.length - 1], nodes});
  const parse = JSON.parse; let calls = 0;
  JSON.parse = (...args) => {calls++; return parse(...args);};
  try {assert.throws(() => decodeRoadmapRecordBytes(raw), /bounded roadmap storage/);}
  finally {JSON.parse = parse;}
  assert.equal(calls, 1);
});

test("v2 string leaves are versioned, closed, unique, backward and reachable", () => {
  const example = () => ({storageVersion: "roadmap-record-tree-v2", contentSha256: "", root: ["ref", 1],
    nodes: [{kind: "string", value: "text"}, {kind: "object", value: [["value", ["ref", 0]]]}]});
  assert.deepEqual(decodeRoadmapRecordBytes(rehash(example())), {value: "text"});
  for (const cause of ["old-version", "numeric", "nested-ref", "extra-field", "duplicate", "unused", "string-root", "forward"]) {
    const value = example();
    if (cause === "old-version") value.storageVersion = "roadmap-record-tree-v1";
    else if (cause === "numeric") value.nodes[0].value = 123;
    else if (cause === "nested-ref") value.nodes[0].value = ["ref", 0];
    else if (cause === "extra-field") value.nodes[0].other = true;
    else if (cause === "duplicate") {value.nodes.unshift({...value.nodes[0]}); value.root[1]++;}
    else if (cause === "unused") value.nodes.at(-1).value = [];
    else if (cause === "string-root") {value.nodes.pop(); value.root[1] = 0;}
    else value.nodes.at(-1).value[0][1] = ["ref", 1];
    assert.throws(() => decodeRoadmapRecordBytes(rehash(value)), /bounded roadmap storage/, cause);
  }
});

test("v2 readers accept interleaved containers and leaves without sharing decoded values", () => {
  const nodes = [{kind: "array", value: []}, {kind: "string", value: "bounded text"},
    {kind: "object", value: [["items", ["ref", 0]], ["label", ["ref", 1]]]},
    {kind: "object", value: [["left", ["ref", 2]], ["right", ["ref", 2]]]}];
  const raw = rehash({storageVersion: "roadmap-record-tree-v2", contentSha256: "", root: ["ref", 3], nodes});
  const decoded = decodeRoadmapRecordBytes(raw);
  assert.deepEqual(decoded, {left: {items: [], label: "bounded text"}, right: {items: [], label: "bounded text"}});
  decoded.left.items.push("local edit");
  assert.deepEqual(decoded.right.items, []);
  nodes.at(-1).value[0][1] = ["ref", 3];
  assert.throws(() => decodeRoadmapRecordBytes(rehash({storageVersion: "roadmap-record-tree-v2", contentSha256: "", root: ["ref", 3], nodes})), /bounded roadmap storage/);
});

test("v2 string references retain escaped expansion charges and zero leaf depth", () => {
  const nodes = [{kind: "string", value: "😀".repeat(1000)}, {kind: "array", value: Array.from({length: 1000}, () => ["ref", 0])},
    {kind: "object", value: [["items", ["ref", 1]]]}];
  const raw = rehash({storageVersion: "roadmap-record-tree-v2", contentSha256: "", root: ["ref", 2], nodes});
  const parse = JSON.parse; let calls = 0;
  JSON.parse = (...args) => {calls++; return parse(...args);};
  try {assert.throws(() => decodeRoadmapRecordBytes(raw), /bounded roadmap storage/);}
  finally {JSON.parse = parse;}
  assert.equal(calls, 1);
  for (const count of [64, 65]) {
    const nodes = [{kind: "string", value: "leaf"}];
    for (let n = 1; n < count; n++) nodes.push({kind: "array", value: [["ref", n - 1]]});
    nodes.push({kind: "object", value: [["value", ["ref", nodes.length - 1]]]});
    const raw = rehash({storageVersion: "roadmap-record-tree-v2", contentSha256: "", root: ["ref", nodes.length - 1], nodes});
    if (count === 64) assert.doesNotThrow(() => decodeRoadmapRecordBytes(raw));
    else assert.throws(() => decodeRoadmapRecordBytes(raw), /bounded roadmap storage/);
  }
});

test("qualification reader keeps the raw file digest and legacy-equivalent values", t => {
  const parent = realpathSync(tmpdir()), root = realpathSync(mkdtempSync(path.join(parent, "roadmap-record-"))), identity = lstatSync(root);
  t.after(() => {
    const current = lstatSync(root);
    assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    assert.equal(realpathSync(root), root); assert.equal(path.dirname(root), parent); rmSync(root, {recursive: true});
  });
  const relative = ".implementation-roadmaps/example/state.json", target = path.join(root, relative);
  mkdirSync(path.dirname(target), {recursive: true});
  const vector = vectors.cases.find(v => v.id === "v2-repeated-unicode-values"), encoded = Buffer.from(vector.encoded_ascii);
  writeFileSync(target, encoded);
  const observed = readQualificationJson(root, relative);
  assert.equal(observed.digest, sha(encoded)); assert.deepEqual(observed.value, JSON.parse(vector.logical_json));
  writeFileSync(target, vector.logical_json);
  const legacy = readQualificationJson(root, relative);
  assert.deepEqual(legacy.value, observed.value); assert.notEqual(legacy.digest, observed.digest);
  writeFileSync(target, " " + vector.encoded_ascii); assert.throws(() => readQualificationJson(root, relative));
});

function companionFixture() {
  const text = "Synthetic bounded source " + "x".repeat(70000);
  const nodes = [{kind: "string", value: text}, {kind: "array", value: [["ref", 0]]},
    {kind: "object", value: [["first", ["ref", 1]], ["second", ["ref", 1]]]}], root = ["ref", 2];
  const parts = new Map(), descriptors = [];
  for (const chunk of [nodes.slice(0, 1), nodes.slice(1)]) {
    const raw = Buffer.from(canonical({partVersion: "roadmap-record-nodes-v1", nodes: chunk}), "ascii"), digest = sha(raw);
    parts.set(digest, raw); descriptors.push({sha256: digest, contentBytes: raw.byteLength, nodeCount: chunk.length});
  }
  const index = {storageVersion: "roadmap-record-parts-v1", treeVersion: "roadmap-record-tree-v2",
    contentSha256: sha(canonical({nodes, root})), nodeCount: nodes.length, root, parts: descriptors};
  return {index, parts, encoded: Buffer.from(canonical(index) + "\n"), text};
}

test("companion indexes keep large byte counts, legacy values and independent aliases", () => {
  const f = companionFixture(), calls = [];
  assert.ok(f.index.parts[0].contentBytes > 65536);
  const value = decodeRoadmapRecordBytes(f.encoded, key => {calls.push(key); return f.parts.get(key);});
  assert.deepEqual(value, {first: [f.text], second: [f.text]}); assert.equal(calls.length, 2);
  value.first.push("local"); assert.deepEqual(value.second, [f.text]);
  const crlf = Buffer.from(f.encoded.toString("ascii").replace("\n", "\r\n"));
  assert.deepEqual(decodeRoadmapRecordBytes(crlf, key => f.parts.get(key)), {first: [f.text], second: [f.text]});
  assert.throws(() => decodeRoadmapRecordBytes(f.encoded));
});

test("invalid declarations and noncanonical indexes cause zero file reads", () => {
  const f = companionFixture();
  for (const reason of ["field", "version", "path", "duplicate", "bytes", "nodes", "boolean", "root", "aggregate"]) {
    const index = structuredClone(f.index); let calls = 0;
    if (reason === "field") index.path = "../outside";
    else if (reason === "version") index.treeVersion = index.storageVersion;
    else if (reason === "path") index.parts[0].sha256 = "../outside";
    else if (reason === "duplicate") index.parts.push(index.parts[0]);
    else if (reason === "bytes") index.parts[0].contentBytes = 1048577;
    else if (reason === "nodes") index.nodeCount++;
    else if (reason === "boolean") index.parts[0].nodeCount = true;
    else if (reason === "root") index.root = ["ref", index.nodeCount];
    else {
      index.parts = Array.from({length: 8}, (_, n) => ({sha256: String(n).repeat(64), contentBytes: 1048576, nodeCount: 1}));
      index.nodeCount = 8; index.root = ["ref", 7];
    }
    assert.throws(() => decodeRoadmapRecordBytes(Buffer.from(canonical(index)), () => {calls++; throw new Error("No file lookup");}), reason);
    assert.equal(calls, 0, reason);
  }
  let calls = 0;
  assert.throws(() => decodeRoadmapRecordBytes(Buffer.from(" " + f.encoded), () => {calls++; return Buffer.alloc(0);}));
  assert.equal(calls, 0);
});

test("missing, corrupted and noncanonical parts return only the fixed failure", () => {
  const f = companionFixture(), first = f.index.parts[0].sha256;
  for (const reason of ["missing", "hash", "type", "newline"]) {
    assert.throws(() => decodeRoadmapRecordBytes(f.encoded, key => {
      if (key !== first) return f.parts.get(key);
      if (reason === "missing") throw new Error("private path or source text");
      if (reason === "hash") return Buffer.from("corrupt");
      if (reason === "type") return new Uint8Array(f.parts.get(key));
      return Buffer.concat([f.parts.get(key), Buffer.from("\n")]);
    }), error => !String(error).includes("private path") && String(error).includes("bounded roadmap"), reason);
  }
  const original = f.parts.get(first).toString("ascii"), value = JSON.parse(original);
  const raw = Buffer.from('{"nodes":' + canonical(value.nodes) + ',"nodes":' + canonical(value.nodes) + ',"partVersion":"roadmap-record-nodes-v1"}');
  const index = structuredClone(f.index), replacement = sha(raw);
  index.parts[0] = {...index.parts[0], sha256: replacement, contentBytes: raw.byteLength};
  assert.throws(() => decodeRoadmapRecordBytes(Buffer.from(canonical(index)), key => key === replacement ? raw : f.parts.get(key)));
});

test("qualification reader binds fixed parts to the selected roadmap and revalidates every read", t => {
  const parent = realpathSync(tmpdir()), root = realpathSync(mkdtempSync(path.join(parent, "roadmap-parts-"))), identity = lstatSync(root);
  t.after(() => {
    const current = lstatSync(root); assert.ok(current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino); assert.equal(realpathSync(root), root);
    assert.equal(path.dirname(root), parent); rmSync(root, {recursive: true});
  });
  const f = companionFixture(), relative = ".implementation-roadmaps/example/state.json", target = path.join(root, relative),
    directory = path.join(path.dirname(target), "record-parts");
  mkdirSync(directory, {recursive: true}); writeFileSync(target, f.encoded);
  for (const [key, raw] of f.parts) writeFileSync(path.join(directory, key + ".json"), raw);
  const observed = readQualificationJson(root, relative);
  assert.deepEqual(observed.value, {first: [f.text], second: [f.text]}); assert.equal(observed.digest, sha(f.encoded));
  const first = f.index.parts[0].sha256; writeFileSync(path.join(directory, first + ".json"), "changed");
  assert.throws(() => readQualificationJson(root, relative));
  writeFileSync(path.join(directory, first + ".json"), f.parts.get(first));
  const held = directory + "-held"; renameSync(directory, held); let linked = false;
  try {
    symlinkSync(held, directory, process.platform === "win32" ? "junction" : "dir"); linked = true;
    assert.throws(() => readQualificationJson(root, relative));
  } finally {
    if (linked) unlinkSync(directory);
    renameSync(held, directory);
  }
  assert.equal(readQualificationJson(root, relative).digest, observed.digest);
});
