import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import fs, {mkdtemp, mkdir, writeFile, readFile, readdir, rename, link, symlink, rm, lstat, realpath} from "node:fs/promises";
import {syncBuiltinESMExports} from "node:module";
import {tmpdir} from "node:os";
import path from "node:path";
import {crc32, deflateSync} from "node:zlib";
import {createOriginalGeneratedImageBytePublisher as create} from "../createOriginalGeneratedImageBytePublisher";
import type {GeneratedImageBytePublicationAuthority, GeneratedImageBytePublicationTarget} from "../../../../../application/ports/image/generated-image-byte-publication.port";

const originals = {open: fs.open, link: fs.link, unlink: fs.unlink};
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred() {let resolve!: () => void; const promise = new Promise<void>(r => {resolve = r;}); return {promise, resolve};}
function replace(object: object, key: string, value: unknown) {Object.defineProperty(object, key, {value, writable: true, configurable: true, enumerable: true});}
function png(large = false) {
  const width = large ? 256 : 64, height = large ? 128 : 64, rows = Buffer.alloc((1 + width * 3) * height);
  let seed = 17;
  if (large) for (let i = 0; i < rows.length; i++) {seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; rows[i] = i % (1 + width * 3) ? seed >>> 24 : 0;}
  const chunk = (name: string, bytes: Buffer) => {
    const prefix = Buffer.alloc(8), tail = Buffer.alloc(4); prefix.writeUInt32BE(bytes.length); prefix.write(name, 4);
    tail.writeUInt32BE(crc32(bytes, crc32(prefix.subarray(4)))); return Buffer.concat([prefix, bytes, tail]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return {width, height, bytes: Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))])};
}
async function fixture(t: {after(fn: () => Promise<void>): void}, large = false) {
  const parent = await realpath(tmpdir()), root = await realpath(await mkdtemp(path.join(parent, "original-image-copy-")));
  const identity = await lstat(root, {bigint: true}), output = path.join(root, "output"), storage = path.join(root, "storage");
  await mkdir(output); await mkdir(storage); const image = png(large), source = path.join(output, "image.png"); await writeFile(source, image.bytes);
  t.after(async () => {
    Object.assign(fs, originals); syncBuiltinESMExports();
    const now = await lstat(root, {bigint: true}); assert.equal(now.dev, identity.dev); assert.equal(now.ino, identity.ino);
    assert.ok(now.isDirectory() && !now.isSymbolicLink()); assert.equal(await realpath(root), root); assert.equal(path.dirname(root), parent);
    await rm(root, {recursive: true});
  });
  const target: GeneratedImageBytePublicationTarget = {source: {fileName: "image.png", subfolder: "", width: image.width, height: image.height},
    organizationId: "org-a", workspaceId: "ws-a", publicationId: "a".repeat(32), byteLength: image.bytes.length,
    sha256: createHash("sha256").update(image.bytes).digest("hex")};
  const authority = {target, authorizeRead: async () => {}, authorizeWrite: async () => {}, assertCurrent() {}} satisfies GeneratedImageBytePublicationAuthority;
  const options = {comfyUiOutputRoot: output, artifactStorageRoot: storage, organizationId: "org-a", workspaceId: "ws-a",
    organizationScopedStorage: false, maximumGeneratedImageBytes: 1024 * 1024};
  const logicalKey = `workspaces/ws-a/artifacts/images/generated/${target.publicationId}`;
  return {root, output, storage, source, bytes: image.bytes, target, authority, options, logicalKey,
    destination: path.join(storage, logicalKey)};
}
const prepare = (f: Awaited<ReturnType<typeof fixture>>) => create(f.options).preparePublication(f.target, f.authority)!;
const refuses = async (operation: {invoke(): Promise<unknown>}) => assert.rejects(operation.invoke(), /^Error: The reviewed image copy could not be confirmed\.$/);

test("reviewed image copy is inert, exact, detached and preserves its original source", async t => {
  const f = await fixture(t, true); let reads = 0, writes = 0;
  f.authority.authorizeRead = async () => {reads++;}; f.authority.authorizeWrite = async () => {writes++;};
  const operation = prepare(f); assert.equal(await operation.isSettled(), false); assert.equal(reads + writes, 0);
  assert.deepEqual(await readdir(f.storage), []); assert.ok(f.bytes.length > 64 * 1024);
  const result = await operation.invoke(); assert.equal(await operation.isSettled(), true);
  assert.deepEqual(result, {organizationId: "org-a", workspaceId: "ws-a", publicationId: f.target.publicationId,
    storageKey: f.logicalKey, mediaType: "image/png", byteLength: f.bytes.length, sha256: f.target.sha256});
  assert.ok(Object.isFrozen(result)); assert.equal(JSON.stringify(result).includes(f.root), false);
  assert.deepEqual(await readFile(f.destination), f.bytes); assert.deepEqual(await readFile(f.source), f.bytes);
  assert.ok(reads >= 3 && writes >= 3); assert.deepEqual(await readdir(path.dirname(f.destination)), [f.target.publicationId]);
  await refuses(operation); assert.deepEqual(await readFile(f.destination), f.bytes);
});
test("reviewed image copy follows existing organization storage layout without disclosing its physical key", async t => {
  const f = await fixture(t); f.options.organizationScopedStorage = true;
  const result = await prepare(f).invoke(); assert.equal(result.storageKey, f.logicalKey);
  assert.deepEqual(await readFile(path.join(f.storage, "organizations/org-a", f.logicalKey)), f.bytes);
  await assert.rejects(readFile(f.destination));
});
test("reviewed image copy supports a plain contained output subfolder", async t => {
  const f = await fixture(t); await mkdir(path.join(f.output, "group")); await rename(f.source, path.join(f.output, "group/image.png"));
  (f.target.source as {subfolder: string}).subfolder = "group";
  await prepare(f).invoke(); assert.deepEqual(await readFile(f.destination), f.bytes);
});
test("malformed or foreign reviewed image selections cause no callback or destination effect", async t => {
  const f = await fixture(t), publisher = create(f.options); let calls = 0;
  f.authority.assertCurrent = () => {calls++;};
  for (const patch of [{organizationId: "other"}, {workspaceId: "other"}, {publicationId: "../x"}, {sha256: "invalid"},
    {byteLength: 56}, {byteLength: Infinity}, {byteLength: 2 * 1024 * 1024}, {extra: true}]) {
    const target = {...f.target, ...patch}; assert.equal(publisher.preparePublication(target, {...f.authority, target}), undefined);
  }
  for (const patch of [{fileName: "../x.png"}, {fileName: "image.png:stream"}, {fileName: "CON.png"}, {fileName: "x.jpg"},
    {subfolder: "../x"}, {subfolder: "a\\b"}, {subfolder: "/x"}, {subfolder: "a//b"}, {width: 63}, {height: Infinity}, {extra: true}]) {
    const target = {...f.target, source: {...f.target.source, ...patch}};
    assert.equal(publisher.preparePublication(target, {...f.authority, target}), undefined);
  }
  assert.equal(calls, 0); assert.deepEqual(await readdir(f.storage), []);
});
test("selection, policy and configuration accessors and proxies are refused without executing hooks", async t => {
  const f = await fixture(t), publisher = create(f.options); let hooks = 0;
  const getter = () => {hooks++; throw Error("private-synthetic");};
  for (const value of [new Proxy(f.target, {getPrototypeOf: getter}), Object.defineProperty({...f.target}, "sha256", {get: getter, enumerable: true})])
    assert.equal(publisher.preparePublication(value, {...f.authority, target: value}), undefined);
  assert.equal(publisher.preparePublication(f.target, Object.defineProperty({...f.authority}, "authorizeWrite", {get: getter, enumerable: true})), undefined);
  assert.throws(() => create(Object.defineProperty({...f.options}, "comfyUiOutputRoot", {get: getter, enumerable: true})));
  assert.equal(hooks, 0); assert.deepEqual(await readdir(f.storage), []);
});
test("invalid root, scope and byte configurations are refused before IO", async t => {
  const f = await fixture(t);
  for (const patch of [{comfyUiOutputRoot: "relative"}, {artifactStorageRoot: "relative"}, {comfyUiOutputRoot: path.parse(f.root).root},
    {organizationId: "../org"}, {workspaceId: "../ws"}, {organizationScopedStorage: undefined},
    {maximumGeneratedImageBytes: 0}, {maximumGeneratedImageBytes: Infinity}, {maximumGeneratedImageBytes: 512 * 1024 * 1024 + 1}, {extra: true}])
    assert.throws(() => create({...f.options, ...patch} as typeof f.options));
  assert.deepEqual(await readdir(f.storage), []);
});
test("configuration mutation during permission wait cannot redirect a reviewed copy", async t => {
  const f = await fixture(t), gate = deferred(), entered = deferred();
  f.authority.authorizeRead = async () => {entered.resolve(); await gate.promise;};
  const operation = prepare(f), pending = refuses(operation);
  try {await entered.promise; assert.equal(await operation.isSettled(), false); f.options.artifactStorageRoot = f.output; gate.resolve(); await pending;}
  finally {gate.resolve(); await pending;}
  assert.equal(await operation.isSettled(), true); assert.deepEqual(await readdir(f.storage), []);
});
test("source guards run after currentness callbacks and refuse mutated prepared targets", async t => {
  const f = await fixture(t); f.authority.assertCurrent = () => {f.options.artifactStorageRoot = f.output;};
  const operation = prepare(f); await refuses(operation); assert.equal(await operation.isSettled(), true);
  const g = await fixture(t), other = prepare(g); (g.target.source as {fileName: string}).fileName = "different.png";
  await refuses(other); assert.equal(await other.isSettled(), true); assert.deepEqual(await readdir(g.storage), []);
});
test("read and write denial retain safe diagnostics and create no destination", async t => {
  for (const name of ["authorizeRead", "authorizeWrite"] as const) {
    const f = await fixture(t); f.authority[name] = async () => {throw Error(`private-synthetic-${f.root}`);};
    const operation = prepare(f); await refuses(operation); assert.equal(await operation.isSettled(), true);
    assert.deepEqual(await readdir(f.storage), []); assert.deepEqual(await readFile(f.source), f.bytes);
  }
});
test("concurrent or repeated entry never retires the original active copy or starts another", async t => {
  const f = await fixture(t), gate = deferred(), entered = deferred(); let count = 0;
  f.authority.authorizeRead = async () => {if (++count === 1) {entered.resolve(); await gate.promise;}};
  const publisher = create(f.options), first = publisher.preparePublication(f.target, f.authority)!, second = publisher.preparePublication(f.target, f.authority)!;
  const pending = first.invoke();
  try {
    await entered.promise; await refuses(second); assert.equal(await second.isSettled(), true); assert.equal(await first.isSettled(), false);
    await refuses(first); gate.resolve(); await pending; assert.equal(await first.isSettled(), true);
  } finally {gate.resolve(); await pending.catch(() => {});}
  assert.deepEqual(await readFile(f.destination), f.bytes);
});
test("exclusive publication preserves an existing image and the original source", async t => {
  const f = await fixture(t); await mkdir(path.dirname(f.destination), {recursive: true}); await writeFile(f.destination, "existing-synthetic");
  const operation = prepare(f); await refuses(operation); assert.equal(await operation.isSettled(), true);
  assert.equal(await readFile(f.destination, "utf8"), "existing-synthetic"); assert.deepEqual(await readFile(f.source), f.bytes);
});
test("a reviewed digest mismatch never publishes a final image", async t => {
  const f = await fixture(t); (f.target as {sha256: string}).sha256 = "0".repeat(64);
  const operation = prepare(f); await refuses(operation); assert.equal(await operation.isSettled(), true);
  await assert.rejects(readFile(f.destination)); assert.deepEqual(await readFile(f.source), f.bytes);
  assert.deepEqual(await readdir(path.dirname(f.destination)), []);
});
test("source replacement during permission admission is refused before destination creation", async t => {
  const f = await fixture(t); let count = 0;
  f.authority.authorizeRead = async () => {if (++count === 2) {await rename(f.source, path.join(f.output, "earlier.png")); await writeFile(f.source, f.bytes);}};
  const operation = prepare(f); await refuses(operation); assert.equal(await operation.isSettled(), true);
  assert.deepEqual(await readdir(f.storage), []); assert.deepEqual(await readFile(path.join(f.output, "earlier.png")), f.bytes);
});
test("changed bytes during a multi-chunk read cannot pass reviewed EOF verification", async t => {
  const f = await fixture(t, true); let changed = false;
  replace(fs, "open", async (...args: Parameters<typeof fs.open>) => {
    const handle = await originals.open(...args);
    if (String(args[0]) === f.source) {
      const read = handle.read.bind(handle);
      replace(handle, "read", async (...input: any[]) => {
        const result = await (read as any)(...input);
        if (!changed) {changed = true; const bytes = Buffer.from(f.bytes); bytes[bytes.length - 20] ^= 1; await writeFile(f.source, bytes);}
        return result;
      });
    } return handle;
  }); syncBuiltinESMExports();
  const operation = prepare(f); await refuses(operation); assert.ok(changed); assert.equal(await operation.isSettled(), true);
  await assert.rejects(readFile(f.destination));
});
test("withdrawal during an original source read closes known IO and refuses publication", async t => {
  const f = await fixture(t); let active = true;
  f.authority.assertCurrent = () => {if (!active) throw Error("private-synthetic-revocation");};
  replace(fs, "open", async (...args: Parameters<typeof fs.open>) => {
    const handle = await originals.open(...args);
    if (String(args[0]) === f.source) {const read = handle.read.bind(handle); replace(handle, "read", async (...input: any[]) => {const result = await (read as any)(...input); active = false; return result;});}
    return handle;
  }); syncBuiltinESMExports();
  const operation = prepare(f); await refuses(operation); assert.equal(await operation.isSettled(), true); await assert.rejects(readFile(f.destination));
});
test("withdrawal after an issued publication retains the exact unregistered copy", async t => {
  const f = await fixture(t); let active = true;
  f.authority.assertCurrent = () => {if (!active) throw Error("private-synthetic-revocation");};
  replace(fs, "link", async (...args: Parameters<typeof fs.link>) => {await originals.link(...args); active = false;}); syncBuiltinESMExports();
  const operation = prepare(f); await refuses(operation); assert.equal(await operation.isSettled(), true);
  assert.deepEqual(await readFile(f.destination), f.bytes); assert.deepEqual(await readFile(f.source), f.bytes);
});
test("a lost temporary-unlink acknowledgement never compensates a published image", async t => {
  const f = await fixture(t); let dropped = false;
  replace(fs, "unlink", async (...args: Parameters<typeof fs.unlink>) => {
    await originals.unlink(...args); if (!dropped && String(args[0]).endsWith(".stream.tmp")) {dropped = true; throw Error("private-synthetic-lost-ack");}
  }); syncBuiltinESMExports();
  const operation = prepare(f); await refuses(operation); assert.ok(dropped); assert.equal(await operation.isSettled(), true);
  assert.deepEqual(await readFile(f.destination), f.bytes); assert.deepEqual(await readFile(f.source), f.bytes);
});
for (const phase of ["source", "destination"] as const) test(`the original ${phase} close must finish before copy settlement and final publication`, async t => {
  const f = await fixture(t), gate = deferred(), entered = deferred();
  replace(fs, "open", async (...args: Parameters<typeof fs.open>) => {
    const handle = await originals.open(...args), source = String(args[0]) === f.source;
    if (source === (phase === "source")) {const close = handle.close.bind(handle); replace(handle, "close", async () => {entered.resolve(); await gate.promise; await close();});}
    return handle;
  }); syncBuiltinESMExports();
  const operation = prepare(f), pending = operation.invoke();
  try {await entered.promise; assert.equal(await operation.isSettled(), false); await assert.rejects(readFile(f.destination)); gate.resolve(); await pending;}
  finally {gate.resolve(); await pending.catch(() => {});}
  assert.equal(await operation.isSettled(), true); assert.deepEqual(await readFile(f.destination), f.bytes);
});
for (const phase of ["source", "destination"] as const) test(`a false fulfilled ${phase} close stays held after fixture-only cleanup`, async t => {
  const f = await fixture(t); let cleanup: (() => Promise<void>) | undefined;
  replace(fs, "open", async (...args: Parameters<typeof fs.open>) => {
    const handle = await originals.open(...args), source = String(args[0]) === f.source;
    if (source === (phase === "source")) {cleanup = handle.close.bind(handle); replace(handle, "close", async () => {});}
    return handle;
  }); syncBuiltinESMExports();
  const operation = prepare(f);
  try {
    await refuses(operation); assert.equal(await operation.isSettled(), false); await assert.rejects(readFile(f.destination));
    await cleanup!(); cleanup = undefined; assert.equal(await operation.isSettled(), false);
  } finally {await cleanup?.();}
});
test("unknown original permission returns stay held without invoking then hooks", async t => {
  const f = await fixture(t); let hooks = 0, reject!: (reason: Error) => void;
  const original = new Promise<void>((_, fail) => {reject = fail;});
  Object.defineProperty(original, "then", {get() {hooks++; throw Error("private-synthetic-hook");}});
  f.authority.authorizeWrite = () => original;
  const operation = prepare(f); await refuses(operation); assert.equal(await operation.isSettled(), false);
  reject(Error("private-synthetic-late-rejection")); await tick(); assert.equal(hooks, 0);
  assert.equal(await operation.isSettled(), false); assert.deepEqual(await readdir(f.storage), []);
});
test("unknown original open returns are not awaited as foreign thenables", async t => {
  const f = await fixture(t); let hooks = 0;
  replace(fs, "open", (...args: Parameters<typeof fs.open>) => String(args[0]) === f.source ?
    Object.defineProperty({}, "then", {get() {hooks++; throw Error("private-synthetic-hook");}}) : originals.open(...args));
  syncBuiltinESMExports(); const operation = prepare(f); await refuses(operation);
  assert.equal(hooks, 0); assert.equal(await operation.isSettled(), false); assert.deepEqual(await readdir(f.storage), []);
});
test("permission fulfillment stays boxed instead of assimilating a new then hook", async t => {
  const f = await fixture(t); let hooks = 0;
  const value = {}, original = Promise.resolve(value);
  Object.defineProperty(value, "then", {get() {hooks++; throw Error("private-synthetic-hook");}});
  f.authority.authorizeWrite = () => original as unknown as Promise<void>;
  const operation = prepare(f); await refuses(operation);
  assert.equal(hooks, 0); assert.equal(await operation.isSettled(), true); assert.deepEqual(await readdir(f.storage), []);
});
test("an unsupported promise constructor is held without calling its getter", async t => {
  const f = await fixture(t); let hooks = 0; const original = Promise.resolve();
  Object.defineProperty(original, "constructor", {get() {hooks++; throw Error("private-synthetic-hook");}});
  f.authority.authorizeRead = () => original;
  const operation = prepare(f); await refuses(operation);
  assert.equal(hooks, 0); assert.equal(await operation.isSettled(), false); assert.deepEqual(await readdir(f.storage), []);
});
test("original source methods are captured before a reader can replace their properties", async t => {
  const f = await fixture(t, true); let hooks = 0;
  replace(fs, "open", async (...args: Parameters<typeof fs.open>) => {
    const handle = await originals.open(...args);
    if (String(args[0]) === f.source) {
      const read = handle.read.bind(handle);
      replace(handle, "read", async (...input: any[]) => {
        const result = await (read as any)(...input);
        for (const key of ["read", "stat", "close"]) replace(handle, key, () => {hooks++; throw Error("private-synthetic-substitute");});
        return result;
      });
    } return handle;
  }); syncBuiltinESMExports(); const operation = prepare(f);
  await operation.invoke(); assert.equal(hooks, 0); assert.equal(await operation.isSettled(), true);
  assert.deepEqual(await readFile(f.destination), f.bytes);
});
test("linked sources and aliased roots cannot supply byte-copy authority", async t => {
  const f = await fixture(t); await link(f.source, path.join(f.output, "hard-link.png"));
  const operation = prepare(f); await refuses(operation); assert.equal(await operation.isSettled(), true); assert.deepEqual(await readdir(f.storage), []);
  for (const root of ["source", "destination"] as const) {
    const g = await fixture(t), alias = path.join(g.root, "alias");
    await symlink(root === "source" ? g.output : g.storage, alias, process.platform === "win32" ? "junction" : "dir");
    if (root === "source") g.options.comfyUiOutputRoot = alias; else g.options.artifactStorageRoot = alias;
    const denied = prepare(g); await refuses(denied); assert.equal(await denied.isSettled(), true); assert.deepEqual(await readdir(g.storage), []);
  }
});
