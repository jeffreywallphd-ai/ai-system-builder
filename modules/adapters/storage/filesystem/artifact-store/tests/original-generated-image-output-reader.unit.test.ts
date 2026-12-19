import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {syncBuiltinESMExports} from "node:module";
import {mkdtemp, mkdir, writeFile, readFile, rename, link, symlink, rm, lstat} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import filesystem from "node:fs/promises";
import {crc32, deflateSync} from "node:zlib";
import {createOriginalGeneratedImageOutputReader} from "../createOriginalGeneratedImageOutputReader";
import type {GeneratedImageOutputInspectionTarget, GeneratedImageOutputReadAuthority} from "../../../../../application/ports/image/approved-generated-image-output-read.port";

function pngFixture() {
  const chunk = (type: string, data: Buffer) => {
    const prefix = Buffer.alloc(8), suffix = Buffer.alloc(4);
    prefix.writeUInt32BE(data.length); prefix.write(type, 4);
    suffix.writeUInt32BE(crc32(data, crc32(prefix.subarray(4)))); return Buffer.concat([prefix, data, suffix]);
  };
  const header = Buffer.from("00000040000000400802000000", "hex");
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.alloc(193 * 64))), chunk("IEND", Buffer.alloc(0))]);
}

async function fixture(t: {after(fn: () => Promise<void>): void}) {
  const root = await mkdtemp(path.join(tmpdir(), "original-image-read-"));
  t.after(async () => {await rm(root, {recursive: true, force: true});});
  const output = path.join(root, "output"); await mkdir(output);
  const bytes = pngFixture(); await writeFile(path.join(output, "image.png"), bytes);
  const target: GeneratedImageOutputInspectionTarget = {fileName: "image.png", subfolder: "", width: 64, height: 64};
  const authority = {target, authorizeRead: async () => {}, assertCurrent() {}} satisfies GeneratedImageOutputReadAuthority;
  const options = {comfyUiOutputRoot: output, maximumGeneratedImageBytes: 1024 * 1024};
  return {root, output, bytes, target, authority, options};
}
test("original image inspection is inert, one-use, read-only, exact and detached", async t => {
  const f = await fixture(t); let allowed = 0, current = 0;
  f.authority.authorizeRead = async () => {allowed++;};
  f.authority.assertCurrent = () => {current++;};
  const reader = createOriginalGeneratedImageOutputReader(f.options);
  const read = reader.prepareInspection(f.target, f.authority)!;
  assert.equal(allowed, 0); assert.equal(current, 0); assert.equal(await read.isSettled(), false);
  const facts = await read.invoke(); assert.equal(await read.isSettled(), true);
  assert.equal(facts.sha256, createHash("sha256").update(f.bytes).digest("hex"));
  assert.equal(facts.byteLength, f.bytes.length); assert.equal(facts.width, 64); assert.equal(facts.height, 64);
  assert.equal(facts.verification.nativeCustody, "not-checked"); assert.equal(facts.verification.taskLineage, "owner-required");
  assert.ok(Object.isFrozen(facts) && Object.isFrozen(facts.verification));
  assert.equal(JSON.stringify(facts).includes(f.output), false); assert.ok(allowed >= 3);
  await assert.rejects(read.invoke(), /generated image file is unavailable/);
  assert.deepEqual(await readFile(path.join(f.output, "image.png")), f.bytes);
});
test("original image inspection supports a contained subfolder and refuses trailing file bytes", async t => {
  const f = await fixture(t); await mkdir(path.join(f.output, "group"));
  await writeFile(path.join(f.output, "group", "image.png"), f.bytes);
  const target = {...f.target, subfolder: "group"};
  const reader = createOriginalGeneratedImageOutputReader(f.options);
  assert.equal((await reader.prepareInspection(target, {...f.authority, target})!.invoke()).byteLength, f.bytes.length);
  await writeFile(path.join(f.output, "image.png"), Buffer.concat([f.bytes, Buffer.from("tail")]));
  const read = reader.prepareInspection(f.target, f.authority)!;
  await assert.rejects(read.invoke()); assert.equal(await read.isSettled(), true);
});
test("original image inspection rejects unsafe file/folder/dimension data without property hooks", async t => {
  const f = await fixture(t), reader = createOriginalGeneratedImageOutputReader(f.options); let hooks = 0;
  for (const patch of [{fileName: "../image.png"}, {fileName: "image.png:stream"}, {fileName: "CON.png"},
    {fileName: "image.jpg"}, {subfolder: "../outside"}, {subfolder: "x\\y"}, {subfolder: "/x"},
    {subfolder: "x//y"}, {width: 63}, {height: Infinity}, {extra: true}]) {
    const target = {...f.target, ...patch}; assert.equal(reader.prepareInspection(target, {...f.authority, target}), undefined);
  }
  for (const value of [new Proxy(f.target, {getPrototypeOf() {hooks++; throw Error();}}),
    Object.defineProperty({...f.target}, "fileName", {get() {hooks++; return "image.png";}, enumerable: true})]) {
    assert.equal(reader.prepareInspection(value, {...f.authority, target: value}), undefined);
  }
  assert.equal(hooks, 0);
  assert.equal(reader.prepareInspection(f.target, {...f.authority, target: {...f.target, width: 65}}), undefined);
});
test("original image inspection captures callbacks and configuration before permission awaits", async t => {
  const f = await fixture(t); let release!: () => void;
  const gate = new Promise<void>(resolve => {release = resolve;});
  f.authority.authorizeRead = () => gate;
  const reader = createOriginalGeneratedImageOutputReader(f.options), read = reader.prepareInspection(f.target, f.authority)!;
  const outcome = assert.rejects(read.invoke()); await new Promise(resolve => setImmediate(resolve));
  assert.equal(await read.isSettled(), false);
  f.options.comfyUiOutputRoot = f.root; release(); await outcome;
  assert.equal(await read.isSettled(), true);
  const g = await fixture(t); const other = createOriginalGeneratedImageOutputReader(g.options);
  const original = other.prepareInspection(g.target, g.authority)!;
  g.authority.assertCurrent = () => {throw Error("private denial detail");};
  await assert.rejects(original.invoke(), /^Error: The generated image file is unavailable\.$/);
});
test("original image inspection checks source again after business currentness callbacks", async t => {
  const f = await fixture(t); f.authority.assertCurrent = () => {f.options.comfyUiOutputRoot = f.root;};
  const read = createOriginalGeneratedImageOutputReader(f.options).prepareInspection(f.target, f.authority)!;
  await assert.rejects(read.invoke()); assert.equal(await read.isSettled(), true);
});
test("original image inspection refuses concurrent entry without clearing the active read", async t => {
  const f = await fixture(t); let release!: () => void;
  const gate = new Promise<void>(resolve => {release = resolve;}); let calls = 0;
  f.authority.authorizeRead = async () => {if (++calls === 1) await gate;};
  const reader = createOriginalGeneratedImageOutputReader(f.options);
  const first = reader.prepareInspection(f.target, f.authority)!, second = reader.prepareInspection(f.target, f.authority)!;
  const pending = first.invoke(); await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(second.invoke()); assert.equal(await second.isSettled(), true); assert.equal(await first.isSettled(), false);
  const third = reader.prepareInspection(f.target, f.authority)!; await assert.rejects(third.invoke());
  release(); await pending; assert.equal(await first.isSettled(), true);
});
test("original image inspection rejects changed bytes after its authorization wait", async t => {
  const f = await fixture(t); let calls = 0;
  f.authority.authorizeRead = async () => {
    if (++calls === 3) {const changed = Buffer.from(f.bytes); changed[changed.length - 1] ^= 1; await writeFile(path.join(f.output, "image.png"), changed);}
  };
  const read = createOriginalGeneratedImageOutputReader(f.options).prepareInspection(f.target, f.authority)!;
  await assert.rejects(read.invoke()); assert.equal(await read.isSettled(), true);
});
test("original image inspection rejects source replacement during authorization", async t => {
  const f = await fixture(t); let calls = 0;
  f.authority.authorizeRead = async () => {
    if (++calls === 3) {
      await rename(path.join(f.output, "image.png"), path.join(f.output, "earlier.png"));
      await writeFile(path.join(f.output, "image.png"), f.bytes);
    }
  };
  const read = createOriginalGeneratedImageOutputReader(f.options).prepareInspection(f.target, f.authority)!;
  await assert.rejects(read.invoke()); assert.equal(await read.isSettled(), true);
  assert.ok((await lstat(path.join(f.output, "earlier.png"))).isFile());
});
test("original image inspection refuses links, foreign directory aliases and configured byte excess", async t => {
  const f = await fixture(t);
  await link(path.join(f.output, "image.png"), path.join(f.root, "linked.png"));
  const read = createOriginalGeneratedImageOutputReader(f.options).prepareInspection(f.target, f.authority)!;
  await assert.rejects(read.invoke()); assert.equal(await read.isSettled(), true);
  const g = await fixture(t); const alias = path.join(g.root, "alias");
  await symlink(g.output, alias, process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(createOriginalGeneratedImageOutputReader({...g.options, comfyUiOutputRoot: alias}).prepareInspection(g.target, g.authority)!.invoke());
  await assert.rejects(createOriginalGeneratedImageOutputReader({...g.options, maximumGeneratedImageBytes: g.bytes.length - 1}).prepareInspection(g.target, g.authority)!.invoke());
});
test("original image inspection refuses malformed bytes and withdrawal, with no private failure disclosure", async t => {
  const f = await fixture(t); await writeFile(path.join(f.output, "image.png"), Buffer.alloc(100));
  const reader = createOriginalGeneratedImageOutputReader(f.options), read = reader.prepareInspection(f.target, f.authority)!;
  await assert.rejects(read.invoke(), /^Error: The generated image file is unavailable\.$/); assert.equal(await read.isSettled(), true);
  const g = await fixture(t); let calls = 0;
  g.authority.authorizeRead = async () => {if (++calls === 3) throw Error(g.output);};
  const denied = createOriginalGeneratedImageOutputReader(g.options).prepareInspection(g.target, g.authority)!;
  await assert.rejects(denied.invoke(), /^Error: The generated image file is unavailable\.$/); assert.equal(await denied.isSettled(), true);
});
test("original image inspection retains a failed original close and never retries or claims settlement", async t => {
  const f = await fixture(t), originalOpen = filesystem.open;
  let opened = 0, closeCalls = 0, cleanup: (() => Promise<void>) | undefined;
  const patch = t.mock.method(filesystem, "open", async (...args: Parameters<typeof originalOpen>) => {
    const handle = await Reflect.apply(originalOpen, filesystem, args); opened++;
    cleanup = handle.close.bind(handle);
    handle.close = async () => {closeCalls++; throw Error("private native close detail");};
    return handle;
  });
  syncBuiltinESMExports();
  try {
    const reader = createOriginalGeneratedImageOutputReader(f.options);
    const read = reader.prepareInspection(f.target, f.authority)!;
    await assert.rejects(read.invoke(), /^Error: The generated image file is unavailable\.$/);
    assert.equal(opened, 1); assert.equal(closeCalls, 1); assert.equal(await read.isSettled(), false);
    const next = reader.prepareInspection(f.target, f.authority)!;
    await assert.rejects(next.invoke()); assert.equal(opened, 1); assert.equal(await read.isSettled(), false);
  } finally {patch.mock.restore(); syncBuiltinESMExports(); await cleanup?.();}
});
test("original image inspection denies permission and invalid callback results before original file entry", async t => {
  const f = await fixture(t); let opens = 0, hooks = 0;
  const patch = t.mock.method(filesystem, "open", async () => {opens++; throw Error("must not open");});
  syncBuiltinESMExports();
  try {
    for (const [authorizeRead, closed] of [[async () => {throw Error("private permission denial");}, true],
      [(() => ({get then() {hooks++; return () => {};}})) as unknown as () => Promise<void>, false],
      [(async () => 42) as unknown as () => Promise<void>, true]] as const) {
      const reader = createOriginalGeneratedImageOutputReader(f.options);
      const read = reader.prepareInspection(f.target, {...f.authority, authorizeRead})!;
      await assert.rejects(read.invoke(), /^Error: The generated image file is unavailable\.$/);
      assert.equal(await read.isSettled(), closed);
    }
    assert.equal(opens, 0); assert.equal(hooks, 0);
  } finally {patch.mock.restore(); syncBuiltinESMExports();}
});
test("original image inspection requires finite configured limits and refuses accessor configuration", () => {
  for (const maximumGeneratedImageBytes of [0, -1, 1.5, NaN, Infinity, 512 * 1024 * 1024 + 1]) {
    assert.throws(() => createOriginalGeneratedImageOutputReader({comfyUiOutputRoot: path.resolve("output"), maximumGeneratedImageBytes}));
  }
  let hooks = 0;
  assert.throws(() => createOriginalGeneratedImageOutputReader(Object.defineProperty({}, "comfyUiOutputRoot", {
    get() {hooks++; return path.resolve("output");}, enumerable: true,
  }) as {comfyUiOutputRoot: string}));
  assert.equal(hooks, 0);
});
test("original image inspection rechecks permission before metadata IO after an original stat wait", async t => {
  const f = await fixture(t), originalOpen = filesystem.open, originalLstat = filesystem.lstat;
  let live = true, stats = 0, unauthorizedReads = 0;
  f.authority.assertCurrent = () => {if (!live) throw Error("read permission withdrawn");};
  const opened = t.mock.method(filesystem, "open", async (...args: Parameters<typeof originalOpen>) => {
    const handle = await Reflect.apply(originalOpen, filesystem, args), originalStat = handle.stat.bind(handle);
    handle.stat = (async (...args: Parameters<typeof originalStat>) => {
      const result = await Reflect.apply(originalStat, handle, args);
      if (++stats === 2) live = false;
      return result;
    }) as typeof handle.stat;
    return handle;
  });
  const observed = t.mock.method(filesystem, "lstat", (...args: Parameters<typeof originalLstat>) => {
    if (!live) unauthorizedReads++;
    return Reflect.apply(originalLstat, filesystem, args);
  });
  syncBuiltinESMExports();
  try {
    const read = createOriginalGeneratedImageOutputReader(f.options).prepareInspection(f.target, f.authority)!;
    await assert.rejects(read.invoke()); assert.equal(stats, 2); assert.equal(unauthorizedReads, 0);
    assert.equal(await read.isSettled(), true);
  } finally {opened.mock.restore(); observed.mock.restore(); syncBuiltinESMExports();}
});
test("original image inspection refuses constructor, species, own-then and Proxy Promise hooks without executing them", async t => {
  const f = await fixture(t); let hooks = 0, opens = 0;
  const patch = t.mock.method(filesystem, "open", async () => {opens++; throw Error("must not open");});
  syncBuiltinESMExports();
  const returns: unknown[] = [];
  const constructor = Promise.resolve();
  Object.defineProperty(constructor, "constructor", {get() {hooks++; return Promise;}}); returns.push(constructor);
  const species = Promise.resolve();
  Object.defineProperty(species, "constructor", {value: {get [Symbol.species]() {hooks++; return Promise;}}}); returns.push(species);
  const then = Promise.resolve();
  Object.defineProperty(then, "then", {get() {hooks++; return Promise.prototype.then;}}); returns.push(then);
  returns.push(new Proxy(Promise.resolve(), {getPrototypeOf() {hooks++; return Promise.prototype;}}));
  try {
    for (const value of returns) {
      const reader = createOriginalGeneratedImageOutputReader(f.options);
      const read = reader.prepareInspection(f.target, {...f.authority, authorizeRead: (() => value) as () => Promise<void>})!;
      await assert.rejects(read.invoke()); assert.equal(await read.isSettled(), false);
      await assert.rejects(reader.prepareInspection(f.target, f.authority)!.invoke());
      assert.equal(await read.isSettled(), false);
    }
    assert.equal(opens, 0); assert.equal(hooks, 0);
  } finally {patch.mock.restore(); syncBuiltinESMExports();}
});
test("original image inspection boxes fulfilled authority values before void validation", async t => {
  const f = await fixture(t); let hooks = 0;
  const value = {}, fulfilled = Promise.resolve(value);
  // The source Promise has already fulfilled. A later-active then getter must
  // not run when this consumer receives the value and denies its nonvoid shape.
  Object.defineProperty(value, "then", {get() {hooks++; return () => {};}});
  const read = createOriginalGeneratedImageOutputReader(f.options).prepareInspection(f.target,
    {...f.authority, authorizeRead: (() => fulfilled) as unknown as () => Promise<void>})!;
  await assert.rejects(read.invoke()); assert.equal(await read.isSettled(), true); assert.equal(hooks, 0);
});
test("original image inspection safely rejects invalid asynchronous current callbacks", async t => {
  const f = await fixture(t); let hooks = 0, permissions = 0;
  const unsafe = Promise.resolve(); Object.defineProperty(unsafe, "constructor", {get() {hooks++; return Promise;}});
  for (const result of [unsafe, Promise.reject(Error("private invalid current rejection"))]) {
    const authority = {...f.authority, authorizeRead: async () => {permissions++;}, assertCurrent: (() => result) as unknown as () => void};
    const read = createOriginalGeneratedImageOutputReader(f.options).prepareInspection(f.target, authority)!;
    await assert.rejects(read.invoke()); assert.equal(await read.isSettled(), false);
  }
  await new Promise(resolve => setImmediate(resolve)); assert.equal(hooks, 0); assert.equal(permissions, 0);
});
test("original image inspection keeps an original permission wait retained until its actual return", async t => {
  const f = await fixture(t); let live = true, release!: () => void;
  const original = new Promise<void>(resolve => {release = resolve;});
  const authority = {...f.authority, authorizeRead: () => original, assertCurrent() {if (!live) throw Error("withdrawn");}};
  const read = createOriginalGeneratedImageOutputReader(f.options).prepareInspection(f.target, authority)!;
  const pending = assert.rejects(read.invoke()); await new Promise(resolve => setImmediate(resolve)); live = false;
  assert.equal(await read.isSettled(), false); await new Promise(resolve => setImmediate(resolve));
  assert.equal(await read.isSettled(), false); release(); await pending; assert.equal(await read.isSettled(), true);
});
test("original image inspection requires void close and a closed original descriptor on success and failure", async t => {
  for (const invalidImage of [false, true]) for (const mode of ["nonvoid", "still-open"] as const) {
    await t.test(`${invalidImage ? "failed image" : "valid image"}: ${mode}`, async t => {
      const f = await fixture(t); if (invalidImage) await writeFile(path.join(f.output, "image.png"), Buffer.alloc(100));
      const originalOpen = filesystem.open; let opens = 0, closes = 0;
      let cleanup: (() => Promise<void>) | undefined, descriptor: Awaited<ReturnType<typeof originalOpen>> | undefined;
      const patch = t.mock.method(filesystem, "open", async (...args: Parameters<typeof originalOpen>) => {
        const handle = await Reflect.apply(originalOpen, filesystem, args); opens++; descriptor = handle; cleanup = handle.close.bind(handle);
        handle.close = (async () => {closes++; if (mode === "nonvoid") {await cleanup!(); return 42;}}) as unknown as typeof handle.close;
        return handle;
      });
      syncBuiltinESMExports();
      try {
        const reader = createOriginalGeneratedImageOutputReader(f.options), read = reader.prepareInspection(f.target, f.authority)!;
        await assert.rejects(read.invoke(), /^Error: The generated image file is unavailable\.$/);
        assert.equal(opens, 1); assert.equal(closes, 1); assert.equal(await read.isSettled(), false);
        assert.equal(descriptor!.fd === -1, mode === "nonvoid");
        await assert.rejects(reader.prepareInspection(f.target, f.authority)!.invoke());
        assert.equal(opens, 1); assert.equal(closes, 1);
        if (descriptor!.fd !== -1) await cleanup!();
        assert.equal(await read.isSettled(), false, "fixture cleanup supplies no original production acknowledgement");
      } finally {patch.mock.restore(); syncBuiltinESMExports(); if (descriptor && descriptor.fd !== -1) await cleanup?.();}
    });
  }
});
