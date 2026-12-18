import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";
import { createHash } from "node:crypto";
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { awaitDesktopSetupOwner, desktopElectronPresent, desktopNativeToolchainPresent, desktopSetupEnvironment, lockedDesktopPackagesPresent, pythonPackageSetupEnvironment } from "./desktop-dev.mjs";
import { downloadVerifiedPythonArchive, prepareDesktopPython, windowsPythonArtifact, withDesktopSetupLock } from "./desktop-python.mjs";

async function withCheckout(check) {
  const root = mkdtempSync(path.join(os.tmpdir(), "asb-desktop-setup-"));
  try {
    return await check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("verification requires the locked npm versions and the matching Electron distribution", () => withCheckout(root => {
  const pkg = { dependencies: { electron: "42.11.18" } };
  const lock = { packages: {
    "node_modules/electron": { version: "42.11.18" },
    "node_modules/electron/node_modules/@electron/get": { version: "5.1.0" },
    "node_modules/other-host": { version: "1.0.0", optional: true, os: [`!${process.platform}`] },
    "node_modules/current-host": { version: "1.0.0", optional: true, cpu: [process.arch] },
    "node_modules/optional-feature": { version: "1.0.0", optional: true },
  } };
  writeFileSync(path.join(root, "package.json"), JSON.stringify(pkg));
  writeFileSync(path.join(root, "package-lock.json"), JSON.stringify(lock));

  assert.equal(lockedDesktopPackagesPresent(root), false);

  const electron = path.join(root, "node_modules", "electron");
  const dist = path.join(electron, "dist");
  mkdirSync(dist, { recursive: true });
  writeFileSync(path.join(electron, "package.json"), JSON.stringify({ version: "42.11.18" }));
  assert.equal(lockedDesktopPackagesPresent(root), false);
  const transitive = path.join(electron, "node_modules", "@electron", "get");
  mkdirSync(transitive, { recursive: true });
  writeFileSync(path.join(transitive, "package.json"), "invalid json");
  assert.equal(lockedDesktopPackagesPresent(root), false);
  writeFileSync(path.join(transitive, "package.json"), JSON.stringify({ version: "5.1.0" }));
  assert.equal(lockedDesktopPackagesPresent(root), true);
  const binary = path.join(root, "node_modules", "current-host");
  mkdirSync(binary);
  writeFileSync(path.join(binary, "package.json"), JSON.stringify({ version: "2.0.0" }));
  assert.equal(lockedDesktopPackagesPresent(root), false);
  writeFileSync(path.join(binary, "package.json"), JSON.stringify({ version: "1.0.0" }));
  assert.equal(lockedDesktopPackagesPresent(root), true);
  writeFileSync(path.join(transitive, "package.json"), JSON.stringify({ version: "4.0.0" }));
  assert.equal(lockedDesktopPackagesPresent(root), false);
  writeFileSync(path.join(transitive, "package.json"), JSON.stringify({ version: "5.1.0" }));
  assert.equal(desktopElectronPresent(electron, "win32"), false);
  writeFileSync(path.join(electron, "path.txt"), "../unowned.exe");
  writeFileSync(path.join(dist, "version"), "v42.11.18");
  writeFileSync(path.join(dist, "electron.exe"), "synthetic");
  assert.equal(desktopElectronPresent(electron, "win32"), false);
  writeFileSync(path.join(electron, "path.txt"), "electron.exe");
  assert.equal(desktopElectronPresent(electron, "win32"), true);
  writeFileSync(path.join(electron, "package.json"), JSON.stringify({ version: "42.11.17" }));
  assert.equal(lockedDesktopPackagesPresent(root), false);
  assert.equal(desktopElectronPresent(electron, "win32"), false);
}));

test("requires Vite and esbuild to load their native dependencies before Forge", () => withCheckout(root => {
  const vite = path.join(root, "node_modules", "vite");
  const esbuild = path.join(root, "node_modules", "esbuild");
  for (const directory of [vite, esbuild]) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, "package.json"), '{"exports":"./index.mjs"}');
  }
  writeFileSync(path.join(vite, "index.mjs"), "import './native.mjs';");
  writeFileSync(path.join(esbuild, "index.mjs"), "export function transformSync() {}");
  assert.equal(desktopNativeToolchainPresent(root, process.env), false);
  writeFileSync(path.join(vite, "native.mjs"), "export {};");
  assert.equal(desktopNativeToolchainPresent(root, process.env), true);
}));

test("setup cannot inherit mirrored installers, alternatives to bundled checksums, or extra pip requirements", () => {
  const common = {
    Electron_MIRROR: "private", npm_config_electron_use_remote_checksums: "1",
    ELECTRON_OVERRIDE_DIST_PATH: "foreign", npm_config_arch: "foreign", Esbuild_Binary_Path: "foreign", Path: "path", PYTHONPATH: "foreign",
  };
  assert.deepEqual(desktopSetupEnvironment(common), { Path: "path" });
  assert.deepEqual(pythonPackageSetupEnvironment({
    Path: "path", PIP_REQUIREMENT: "foreign", pip_index_url: "foreign",
    PIP_CONFIG_FILE: "foreign", PIP_TRUSTED_HOST: "foreign", PIP_NO_INDEX: "1",
  }), {
    Path: "path", PIP_NO_INDEX: "1", PIP_CONFIG_FILE: process.platform === "win32" ? "nul" : os.devNull,
    PIP_NO_INPUT: "1", PIP_DISABLE_PIP_VERSION_CHECK: "1",
  });
});

test("allowlisted platform acquisition verifies both the exact byte length and digest", () => withCheckout(async root => {
  const approved = windowsPythonArtifact("win32", "x64");
  assert.equal(approved.supplier, "Python Software Foundation");
  assert.equal(approved.version, "3.14.10");
  assert.match(approved.sha512, /^[0-9a-f]{128}$/u);
  assert.equal(windowsPythonArtifact("win32", "arm64"), undefined);
  assert.equal(windowsPythonArtifact("linux", "x64"), undefined);

  const body = "synthetic archive body";
  const specification = { url: approved.url, bytes: Buffer.byteLength(body), sha512: createHash("sha512").update(body).digest("hex") };
  const response = content => async (url, options) => {
    assert.equal(url, approved.url);
    assert.equal(options.redirect, "error");
    assert.ok(options.signal);
    return new Response(content);
  };
  await downloadVerifiedPythonArchive(specification, path.join(root, "verified"), response(body));
  assert.equal(readFileSync(path.join(root, "verified"), "utf8"), body);
  await assert.rejects(() => downloadVerifiedPythonArchive(specification, path.join(root, "checksum"), response(body.toUpperCase())), /approved checksum/);
  await assert.rejects(() => downloadVerifiedPythonArchive(specification, path.join(root, "length"), response(body + "extra")), /approved size/);
  await assert.rejects(() => downloadVerifiedPythonArchive(specification, path.join(root, "interrupted"), async () => { throw new Error("synthetic transport interruption"); }), /synthetic transport interruption/);
  assert.equal(existsSync(path.join(root, "interrupted")), false);
}));

test("a setup error retires only the active lock and allows another invocation to retry", () => withCheckout(async root => {
  const entered = Promise.withResolvers();
  const stop = Promise.withResolvers();
  const first = withDesktopSetupLock(root, () => { entered.resolve(); return stop.promise; });
  await entered.promise;
  await assert.rejects(() => withDesktopSetupLock(root, () => { assert.fail("second setup must not run"); }), /Another Desktop setup is running/);
  stop.reject(new Error("synthetic interruption"));
  await assert.rejects(first, /synthetic interruption/);
  await withDesktopSetupLock(root, home => {
    assert.ok(existsSync(path.join(home, "setup.lock")));
  });
}));

const setupModule = new URL("./desktop-python.mjs", import.meta.url).href;
const launcherModule = new URL("./desktop-dev.mjs", import.meta.url).href;
const setupRoot = root => path.join(root, ".local-codex", "desktop-prerequisites");

function runFixture(root, script) {
  return spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "--eval", script], {
    cwd: root, stdio: "ignore", timeout: 8_000, windowsHide: true,
  });
}

async function waitForFile(file) {
  const deadline = Date.now() + 8_000;
  while (!existsSync(file) && Date.now() < deadline) await pause(25);
  assert.ok(existsSync(file), "the bounded owned fixture did not reach its checkpoint");
}

async function waitForOwnerExit(file) {
  const pid = Number(readFileSync(file, "utf8"));
  assert.ok(Number.isSafeInteger(pid) && pid > 0);
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === "ESRCH") return;
      throw error;
    }
    await pause(25);
  }
  assert.fail("the exact synthetic setup owner still holds its process resources");
}

const installerSource = `
  const fs = require("node:fs");
  fs.writeFileSync("installer-active", "active", { flag: "wx" });
  const deadline = Date.now() + 7_000;
  const timer = setInterval(() => {
    if (fs.existsSync("release-installer")) {
      clearInterval(timer);
      fs.writeFileSync("installer-finished", "finished", { flag: "wx" });
    } else if (Date.now() >= deadline) process.exit(74);
  }, 15);
`;

function ownedSetupSource() {
  return `
    import { writeFileSync } from "node:fs";
    import { withDesktopSetupLock } from ${JSON.stringify(setupModule)};
    import { sendSetupOwnerMessage } from ${JSON.stringify(launcherModule)};
    await withDesktopSetupLock(process.cwd(), (_home, installers) => new Promise((resolve, reject) => {
      installers.execFile(process.execPath, ["-e", ${JSON.stringify(installerSource)}],
        { cwd: process.cwd(), timeout: 8_000, windowsHide: true }, error => error ? reject(error) : resolve());
    }));
    sendSetupOwnerMessage({ type: "progress", text: "Synthetic installer completed." });
    writeFileSync("owner-finished", "finished", { flag: "wx" });
    sendSetupOwnerMessage({ type: "prepared", command: process.execPath, cwd: process.cwd() }, true);
  `;
}

test("a terminated foreground launcher leaves its installer exclusive and the next launch recovers after completion", { timeout: 20_000 }, () => withCheckout(async root => {
  const owner = path.join(root, "setup-owner.mjs");
  writeFileSync(owner, ownedSetupSource(), { flag: "wx" });
  const front = runFixture(root, `
    import { existsSync, writeFileSync } from "node:fs";
    import { setTimeout as pause } from "node:timers/promises";
    import { spawnDesktopSetupOwner } from ${JSON.stringify(launcherModule)};
    const child = spawnDesktopSetupOwner(${JSON.stringify(owner)}, process.cwd(), process.env);
    if (!child.pid) process.exit(75);
    writeFileSync("owner-pid", String(child.pid), { flag: "wx" });
    let exited = false;
    child.once("exit", () => { exited = true; });
    const deadline = Date.now() + 7_000;
    while (!existsSync("installer-active") && !exited && Date.now() < deadline) await pause(15);
    process.exit(exited || !existsSync("installer-active") ? 73 : 27);
  `);
  assert.equal(front.error, undefined);
  assert.equal(front.status, 27);
  try {
    await assert.rejects(withDesktopSetupLock(root, () => assert.fail("another installer must not enter")), /Another Desktop setup is running/);
  } finally {
    // Release only this test's explicitly owned fixture and let it exit before cleanup.
    writeFileSync(path.join(root, "release-installer"), "release", { flag: "wx" });
    await waitForFile(path.join(root, "owner-finished"));
    await waitForOwnerExit(path.join(root, "owner-pid"));
  }
  assert.ok(existsSync(path.join(root, "installer-finished")));
  assert.equal(await withDesktopSetupLock(root, () => "recovered"), "recovered");
}));

test("an existing lock file still excludes other processes before installer dispatch", () => withCheckout(async root => {
  await withDesktopSetupLock(root, () => true);
  await withDesktopSetupLock(root, () => {
    const child = runFixture(root, `
      import { withDesktopSetupLock } from ${JSON.stringify(setupModule)};
      try {
        await withDesktopSetupLock(process.cwd(), () => process.exit(76));
      } catch (error) {
        process.exit(error.message.startsWith("Another Desktop setup is running") ? 30 : 77);
      }
    `);
    assert.equal(child.error, undefined);
    assert.equal(child.status, 30);
  });
}));

test("an abrupt original owner exit outside installer dispatch releases its native lock", () => withCheckout(async root => {
  const child = runFixture(root, `
    import { withDesktopSetupLock } from ${JSON.stringify(setupModule)};
    await withDesktopSetupLock(process.cwd(), () => process.exit(28));
  `);
  assert.equal(child.error, undefined);
  assert.equal(child.status, 28);
  assert.deepEqual(readdirSync(setupRoot(root)), ["setup.lock"]);
  assert.equal(await withDesktopSetupLock(root, () => true), true);
}));

test("losing the original installer owner before its completion receipt preserves the write fence", () => withCheckout(async root => {
  const installer = 'require("node:fs").writeFileSync("installer-finished", "finished", { flag: "wx" });';
  const child = runFixture(root, `
    import { existsSync } from "node:fs";
    import { withDesktopSetupLock } from ${JSON.stringify(setupModule)};
    await withDesktopSetupLock(process.cwd(), (_home, installers) => {
      installers.execFile(process.execPath, ["-e", ${JSON.stringify(installer)}],
        { cwd: process.cwd(), timeout: 5_000, windowsHide: true }, () => process.exit(73));
      // Observe the child finish its synthetic write while the owner's completion
      // callback is still queued. This owner exits without recording that receipt.
      const wait = new Int32Array(new SharedArrayBuffer(4));
      const deadline = Date.now() + 5_000;
      while (!existsSync("installer-finished") && Date.now() < deadline) Atomics.wait(wait, 0, 0, 15);
      process.exit(existsSync("installer-finished") ? 29 : 74);
    });
  `);
  assert.equal(child.error, undefined);
  assert.equal(child.status, 29);
  assert.equal(readFileSync(path.join(root, "installer-finished"), "utf8"), "finished");
  await assert.rejects(withDesktopSetupLock(root, () => assert.fail("only the original owner may clear its fence")), /ended during an installer/);
}));

test("an installer timeout records uncertainty and refuses another dispatch", () => withCheckout(async root => {
  await assert.rejects(withDesktopSetupLock(root, (_home, installers) => {
    const result = installers.spawnSync(process.execPath, ["-e", "setTimeout(() => {}, 4000)"],
      { cwd: root, stdio: "ignore", timeout: 40, windowsHide: true });
    assert.equal(result.error.code, "ETIMEDOUT");
    assert.equal(installers.isUnconfirmed(), true);
    assert.throws(() => installers.spawnSync(process.execPath, ["-e", "process.exit(75)"], {}), /ended during an installer/);
  }), /ended during an installer/);
  await assert.rejects(withDesktopSetupLock(root, () => assert.fail("a new owner must preserve uncertainty")), /ended during an installer/);
}));

test("retains an unpublished Python worker if its installer was interrupted", () => withCheckout(async home => {
  const launch = { command: "python", cwd: home };
  const settings = { home, launch, env: {}, platform: process.platform, report() {} };
  const runtime = { check: () => "incomplete", isPythonCommand: () => true, prepare: () => assert.fail("worker must not publish") };
  let ownedWorker;
  const installers = {
    isUnconfirmed: () => true,
    spawnSync(_command, args) {
      ownedWorker = args.at(-1);
      writeFileSync(path.join(ownedWorker, "in-progress"), "owned test content", { flag: "wx" });
      return { status: null, error: { code: "ETIMEDOUT" } };
    },
  };
  await assert.rejects(prepareDesktopPython({ ...settings, installers }, runtime), /could not create/);
  assert.equal(readFileSync(path.join(ownedWorker, "in-progress"), "utf8"), "owned test content");
  assert.equal(existsSync(path.join(home, "active-worker")), false);
}));

test("a normal installer failure records its exit and allows a retry", () => withCheckout(async root => {
  await assert.rejects(withDesktopSetupLock(root, (_home, installers) => {
    const child = installers.spawnSync(process.execPath, ["-e", "process.exit(4)"],
      { cwd: root, stdio: "ignore", timeout: 5_000, windowsHide: true });
    assert.equal(child.status, 4);
    assert.equal(child.signal, null);
    throw new Error("Synthetic installer failure");
  }), /Synthetic installer failure/);
  assert.equal(await withDesktopSetupLock(root, () => true), true);
}));

test("a legacy setup lock is left untouched when it has no provable owner", () => withCheckout(async root => {
  const lock = path.join(setupRoot(root), "setup.lock");
  mkdirSync(lock, { recursive: true });
  const before = lstatSync(lock);
  await assert.rejects(withDesktopSetupLock(root, () => assert.fail("legacy lock must not be adopted")), /older Desktop setup lock/);
  assert.equal(lstatSync(lock).mtimeMs, before.mtimeMs);
  assert.deepEqual(readdirSync(lock), []);
}));

test("refuses unrelated lock records and accepts only a single bounded successful owner handoff", () => withCheckout(async root => {
  const lock = path.join(setupRoot(root), "setup.lock");
  mkdirSync(setupRoot(root), { recursive: true });
  writeFileSync(lock, "unrelated record", { flag: "wx" });
  await assert.rejects(withDesktopSetupLock(root, () => assert.fail("unrecognized lock must not be adopted")), /lock could not be verified/);
  assert.equal(readFileSync(lock, "utf8"), "unrelated record");
  const ready = { type: "prepared", command: process.execPath, cwd: root };
  for (const [events, code, accepted] of [[[ready], 0, true], [[ready], 1, false], [[ready, ready], 0, false],
    [[{ ...ready, cwd: "relative" }], 0, false], [[{ ...ready, env: {} }], 0, false]]) {
    const child = new EventEmitter();
    const handoff = awaitDesktopSetupOwner(child, () => assert.fail("no progress record"));
    for (const event of events) child.emit("message", event);
    child.emit("close", code);
    if (accepted) assert.deepEqual(await handoff, { command: ready.command, cwd: root });
    else await assert.rejects(handoff, /setup could not finish/);
  }
}));

test("foreign SQLite state and a journal beside an empty lock are refused without changes", () => withCheckout(async root => {
  const { DatabaseSync } = await import("node:sqlite");
  mkdirSync(setupRoot(root), { recursive: true });
  const lock = path.join(setupRoot(root), "setup.lock");
  const journal = `${lock}-journal`;
  const database = new DatabaseSync(lock);
  database.exec("CREATE TABLE unrelated (value INTEGER)");
  database.close();
  writeFileSync(journal, "foreign journal", { flag: "wx" });
  const before = readFileSync(lock);
  await assert.rejects(withDesktopSetupLock(root, () => assert.fail("foreign SQLite must not open")), /lock could not be verified/);
  assert.deepEqual(readFileSync(lock), before);
  assert.equal(readFileSync(journal, "utf8"), "foreign journal");

  writeFileSync(lock, "");
  await assert.rejects(withDesktopSetupLock(root, () => assert.fail("existing sidecar must prevent SQLite open")), /lock could not be verified/);
  assert.equal(lstatSync(lock).size, 0);
  assert.equal(readFileSync(journal, "utf8"), "foreign journal");
}));

test("a hard-linked setup lock leaves both file names untouched", () => withCheckout(async root => {
  mkdirSync(setupRoot(root), { recursive: true });
  const alias = path.join(root, "aliased-setup-lock");
  const lock = path.join(setupRoot(root), "setup.lock");
  writeFileSync(alias, "", { flag: "wx" });
  linkSync(alias, lock);
  const original = lstatSync(alias, { bigint: true });
  await assert.rejects(withDesktopSetupLock(root, () => assert.fail("an aliased native file must not enter setup")), /lock could not be verified/);
  for (const file of [alias, lock]) {
    const entry = lstatSync(file, { bigint: true });
    assert.equal(entry.ino, original.ino);
    assert.equal(entry.nlink, 2n);
    assert.equal(entry.size, 0n);
  }
}));

test("does not write setup contents through a redirected checkout-private directory", () => withCheckout(async root => {
  const { symlinkSync } = await import("node:fs");
  const foreign = path.join(root, "foreign");
  mkdirSync(foreign);
  symlinkSync(foreign, path.join(root, ".local-codex"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(() => withDesktopSetupLock(root, () => { assert.fail("redirected setup must not run"); }), /normal checkout-owned directory/);
  assert.equal(existsSync(path.join(foreign, "desktop-prerequisites")), false);
}));

test("uses an already verified installation and refuses a foreign or unapproved replacement", () => withCheckout(async home => {
  const launch = { command: "python", cwd: home };
  const settings = { home, launch, env: {}, platform: "win32", arch: "x64" };
  const runtime = { check: () => "ready", isPythonCommand: () => true, prepare: () => assert.fail("no install for a verified runtime") };
  assert.equal(await prepareDesktopPython(settings, runtime), "python");

  const missing = { ...runtime, check: () => "missing" };
  await assert.rejects(() => prepareDesktopPython({ ...settings, platform: "linux" }, missing), /Install a compatible Python/);
  await assert.rejects(() => prepareDesktopPython({ ...settings, env: { PYTHON_RUNTIME_COMMAND: "python" } }, missing), /configured Python command/);
  mkdirSync(path.join(home, "cpython-3.14.10-win-x64"));
  writeFileSync(path.join(home, "cpython-3.14.10-win-x64", "python.exe"), "synthetic foreign executable");
  await assert.rejects(() => prepareDesktopPython(settings, missing), /checkout-local Python installation is incomplete/);
}));

test("the next launch verifies the published worker again and does not accept traversal in its record", () => withCheckout(async home => {
  const worker = path.join(home, "worker-ABC123", "Scripts");
  mkdirSync(worker, { recursive: true });
  const executable = path.join(worker, "python.exe");
  writeFileSync(executable, "synthetic published interpreter");
  writeFileSync(path.join(home, "active-worker"), "worker-ABC123\n");
  const settings = { home, launch: { cwd: home, command: "python" }, env: {}, platform: "win32", arch: "x64" };
  const runtime = {
    check: ({ command }) => command === executable ? "ready" : "missing",
    isPythonCommand: () => true,
    prepare: () => assert.fail("no installer for a verified runtime"),
  };
  assert.equal(await prepareDesktopPython(settings, runtime), executable);
  assert.equal(await prepareDesktopPython(settings, runtime), executable);
  const configuredSource = createHash("sha256").update(JSON.stringify(["python", home, undefined])).digest("hex");
  writeFileSync(path.join(worker, "..", "configured-python"), configuredSource);
  const explicit = { ...settings, env: { PYTHON_RUNTIME_COMMAND: "python" } };
  assert.equal(await prepareDesktopPython(explicit, { ...runtime, check: ({ command }) => command === executable ? "ready" : "incomplete" }), executable);
  await assert.rejects(() => prepareDesktopPython(explicit, runtime), /configured Python command/);
  writeFileSync(path.join(home, "active-worker"), "../outside\n");
  await assert.rejects(() => prepareDesktopPython(settings, runtime), /setup record is invalid/);
}));
