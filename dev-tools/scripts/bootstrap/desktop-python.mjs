import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, createWriteStream, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const artifact = Object.freeze(JSON.parse(readFileSync(new URL("./desktop-python-artifact.json", import.meta.url), "utf8")));
const PREPARED_PYTHON = /^worker-[a-z0-9]{6}$/iu;
const SETUP_TIMEOUT = 6 * 60_000;

export class DesktopPrerequisiteFailure extends Error {}

export function requireCheckoutDirectory(directory) {
  try {
    mkdirSync(directory);
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
  }
  if (!lstatSync(directory).isDirectory()) {
    throw new DesktopPrerequisiteFailure("Desktop setup requires a normal checkout-owned directory.");
  }
}

const SETUP_LOCK_CONTENDED = "Another Desktop setup is running or finishing in the background. Wait for it to finish, then retry.";
const SETUP_LOCK_LEGACY = "An older Desktop setup lock is present. Confirm there are no setup or installer processes, remove only the empty setup.lock directory, then retry.";
const SETUP_LOCK_UNCONFIRMED = "An earlier Desktop setup ended during an installer. Confirm the setup and its installers have stopped before clearing the setup.installing marker and retrying.";
const SETUP_LOCK_UNAVAILABLE = "The checkout's Desktop setup lock could not be verified. Use a writable local checkout that supports file locking.";
const SETUP_LOCK_RUNTIME_UNAVAILABLE = "Desktop setup requires the built-in SQLite module from Node 24. Check the Node installation and retry.";

function requireSetupLockPaths(lock) {
  const main = lstatSync(lock, { throwIfNoEntry: false });
  if (main?.isDirectory()) throw new DesktopPrerequisiteFailure(SETUP_LOCK_LEGACY);
  if (main && (!main.isFile() || main.nlink !== 1 || main.size !== 0)) {
    throw new DesktopPrerequisiteFailure(SETUP_LOCK_UNAVAILABLE);
  }
  // This is an empty, lock-only SQLite handle. Existing shared or rollback
  // sidecars are foreign inputs, so refuse before SQLite can recover them.
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    if (lstatSync(`${lock}${suffix}`, { throwIfNoEntry: false })) throw new DesktopPrerequisiteFailure(SETUP_LOCK_UNAVAILABLE);
  }
}

function setupInstallers(marker) {
  let active;
  function begin() {
    if (active) throw new DesktopPrerequisiteFailure(SETUP_LOCK_UNCONFIRMED);
    // The native lock serializes marker creation and removal. Flush the
    // exact newly created marker before letting the external installer enter.
    const file = openSync(marker, "wx", 0o600);
    try {
      active = fstatSync(file, { bigint: true });
      if (!active.isFile() || active.ino <= 0n || active.nlink !== 1n || active.size !== 0n) {
        throw new DesktopPrerequisiteFailure(SETUP_LOCK_UNAVAILABLE);
      }
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
  }
  function finish() {
    const current = lstatSync(marker, { bigint: true, throwIfNoEntry: false });
    if (!active || !current?.isFile() || current.dev !== active.dev || current.ino !== active.ino ||
        current.nlink !== 1n || current.size !== 0n) {
      throw new DesktopPrerequisiteFailure(SETUP_LOCK_UNCONFIRMED);
    }
    unlinkSync(marker);
    active = undefined;
  }
  return Object.freeze({
    isUnconfirmed() { return active !== undefined; },
    spawnSync(command, args, options) {
      begin();
      const child = spawnSync(command, args, { ...options, killSignal: "SIGKILL" });
      if ((!child.error && Number.isInteger(child.status) && child.signal === null) ||
          (child.pid === 0 && child.error?.code === "ENOENT")) finish();
      return child;
    },
    execFile(command, args, options, callback) {
      begin();
      return execFile(command, args, { ...options, killSignal: "SIGKILL" }, (error, stdout, stderr) => {
        try {
          if (!error || (Number.isInteger(error.code) && !error.killed && !error.signal) || error.code === "ENOENT") finish();
        } catch (fenceError) {
          callback(fenceError, stdout, stderr);
          return;
        }
        callback(error, stdout, stderr);
      });
    },
  });
}

export async function withDesktopSetupLock(root, prepare) {
  const local = path.join(root, ".local-codex");
  requireCheckoutDirectory(local);
  const home = path.join(local, "desktop-prerequisites");
  requireCheckoutDirectory(home);
  const lock = path.join(home, "setup.lock");
  const marker = path.join(home, "setup.installing");
  // Import only after the launcher verifies the required Node version.
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    throw new DesktopPrerequisiteFailure(SETUP_LOCK_RUNTIME_UNAVAILABLE);
  }
  let database;
  try {
    try {
      requireSetupLockPaths(lock);
      database = new DatabaseSync(lock, { timeout: 0 });
      // MEMORY mode avoids a file journal even when the process exits during
      // a transaction. No schema, pages, or other SQLite state are written.
      const { journal_mode: journalMode } = database.prepare("PRAGMA journal_mode = MEMORY").get();
      if (journalMode !== "memory") throw new DesktopPrerequisiteFailure(SETUP_LOCK_UNAVAILABLE);
      database.exec("BEGIN EXCLUSIVE");
      requireSetupLockPaths(lock);
      if (lstatSync(marker, { throwIfNoEntry: false })) throw new DesktopPrerequisiteFailure(SETUP_LOCK_UNCONFIRMED);
    } catch (error) {
      if (error instanceof DesktopPrerequisiteFailure) throw error;
      // SQLite's SQLITE_BUSY result means another connection holds the lock.
      throw new DesktopPrerequisiteFailure(error?.errcode === 5 ? SETUP_LOCK_CONTENDED : SETUP_LOCK_UNAVAILABLE);
    }
    const installers = setupInstallers(marker);
    try {
      return await prepare(home, installers);
    } finally {
      if (installers.isUnconfirmed()) throw new DesktopPrerequisiteFailure(SETUP_LOCK_UNCONFIRMED);
    }
  } finally {
    database?.close();
  }
}

export async function downloadVerifiedPythonArchive(specification, destination, request = fetch) {
  const response = await request(specification.url, { redirect: "error", signal: AbortSignal.timeout(90_000) });
  if (!response.ok || !response.body) throw new DesktopPrerequisiteFailure("The approved Python archive could not be downloaded.");
  const hash = createHash("sha512");
  let bytes = 0;
  const verify = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > specification.bytes) {
        callback(new DesktopPrerequisiteFailure("The Python archive exceeded its approved size."));
        return;
      }
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), verify, createWriteStream(destination, { flags: "wx" }));
  if (bytes !== specification.bytes || hash.digest("hex") !== specification.sha512) {
    throw new DesktopPrerequisiteFailure("The Python archive did not match its approved checksum.");
  }
}

export function windowsPythonArtifact(platform = process.platform, arch = process.arch) {
  return platform === artifact.platform && arch === artifact.arch ? artifact : undefined;
}

function run(command, args, options, runCommand = spawnSync) {
  const result = runCommand(command, args, { ...options, stdio: "ignore", timeout: SETUP_TIMEOUT, windowsHide: true });
  return result.status === 0 && !result.error;
}

function portableBinariesMatch(directory, specification) {
  return lstatSync(directory, { throwIfNoEntry: false })?.isDirectory() &&
    Object.entries(specification.binaries).every(([name, expected]) => {
      const file = path.join(directory, name);
      const facts = lstatSync(file, { throwIfNoEntry: false });
      return facts?.isFile() && facts.size <= specification.bytes &&
        createHash("sha256").update(readFileSync(file)).digest("hex") === expected;
    });
}

async function installPortablePython({ home, env, platform, arch, installers, report }) {
  const specification = windowsPythonArtifact(platform, arch);
  if (!specification) {
    throw new DesktopPrerequisiteFailure("Install a compatible Python 3.10–3.14 interpreter with venv and pip, then retry. Automatic Python setup is available for Windows x64.");
  }
  const base = path.join(home, `cpython-${specification.version}-win-x64`);
  const interpreter = path.join(base, "python.exe");
  if (lstatSync(base, { throwIfNoEntry: false })) {
    if (!portableBinariesMatch(base, specification) ||
        !run(interpreter, ["-I", "-B", "-c", `import sys; raise SystemExit(sys.version_info[:3] != (${specification.version.replaceAll(".", ",")}))`], { env })) {
      throw new DesktopPrerequisiteFailure("The checkout-local Python installation is incomplete. Remove the incomplete owned installation and retry.");
    }
    return interpreter;
  }

  const stage = mkdtempSync(path.join(home, "python-download-"));
  try {
    report("Installing the approved portable Python runtime.");
    const archive = path.join(stage, "python.nupkg");
    await downloadVerifiedPythonArchive(specification, archive);
    const tar = path.join(env.SystemRoot ?? env.SYSTEMROOT ?? "C:\\Windows", "System32", "tar.exe");
    if (!run(tar, ["-xf", archive, "-C", stage, "tools"], { env }, installers?.spawnSync)) {
      throw new DesktopPrerequisiteFailure("Windows could not extract the verified Python package.");
    }
    const tools = path.join(stage, "tools");
    const candidate = path.join(tools, "python.exe");
    if (!portableBinariesMatch(tools, specification) ||
        !run(candidate, ["-I", "-B", "-m", "pip", "--version"], { env })) {
      throw new DesktopPrerequisiteFailure("The verified Python package did not provide a usable interpreter and pip.");
    }
    renameSync(tools, base);
    return interpreter;
  } finally {
    // A timed-out extractor can still own descendants writing this stage.
    if (!installers?.isUnconfirmed()) rmSync(stage, { recursive: true, force: true });
  }
}

function workerExecutable(directory, platform) {
  return platform === "win32" ? path.join(directory, "Scripts", "python.exe") : path.join(directory, "bin", "python");
}

function readActiveWorker(home, platform, configuredSource) {
  const pointer = path.join(home, "active-worker");
  const facts = lstatSync(pointer, { throwIfNoEntry: false });
  if (!facts) return undefined;
  if (!facts.isFile() || facts.size > 32) throw new DesktopPrerequisiteFailure("The Desktop Python setup record is invalid.");
  const name = readFileSync(pointer, "utf8").trim();
  if (!PREPARED_PYTHON.test(name)) throw new DesktopPrerequisiteFailure("The Desktop Python setup record is invalid.");
  const directory = path.join(home, name);
  const owned = lstatSync(directory, { throwIfNoEntry: false });
  if (!owned?.isDirectory()) return undefined;
  if (configuredSource) {
    const source = path.join(directory, "configured-python");
    const sourceRecord = lstatSync(source, { throwIfNoEntry: false });
    if (!sourceRecord?.isFile() || sourceRecord.size !== 64 ||
        readFileSync(source, "utf8") !== configuredSource) return undefined;
  }
  const executable = workerExecutable(directory, platform);
  return lstatSync(path.dirname(executable), { throwIfNoEntry: false })?.isDirectory() &&
    lstatSync(executable, { throwIfNoEntry: false })?.isFile() ? executable : undefined;
}

export async function prepareDesktopPython({ home, launch, env, platform = process.platform, arch = process.arch,
  installers, report = console.log }, runtime) {
  const { command, cwd } = launch;
  const check = command => runtime.check({ command, cwd, env });
  const configured = Boolean(env.PYTHON_RUNTIME_COMMAND?.trim());
  const searchPath = Object.entries(env).find(([name]) => /^path$/iu.test(name))?.[1];
  const source = path.isAbsolute(command) ? command : [command, cwd, searchPath];
  const configuredSource = configured ? createHash("sha256").update(JSON.stringify(source)).digest("hex") : undefined;
  const installed = runtime.isPythonCommand(command) ? check(command) : "unsupported";
  if (installed === "ready") return command;
  if (!configured || installed === "incomplete") {
    const existing = readActiveWorker(home, platform, configuredSource);
    if (existing && check(existing) === "ready") return existing;
  }

  let base = command;
  if (installed === "unsupported" || installed === "missing") {
    if (configured) {
      throw new DesktopPrerequisiteFailure("The configured Python command is missing or unsupported. Choose a supported interpreter or remove the override, then retry.");
    }
    base = await installPortablePython({ home, env, platform, arch, installers, report });
  }
  const directory = mkdtempSync(path.join(home, "worker-"));
  const executable = workerExecutable(directory, platform);
  const pointer = path.join(home, path.basename(directory) + ".active");
  let verified = false;
  try {
    report("Preparing the Python worker packages in the checkout.");
    if (!run(base, ["-I", "-B", "-m", "venv", "--copies", directory], { cwd, env }, installers?.spawnSync)) {
      throw new DesktopPrerequisiteFailure("Python could not create the checkout-local worker environment. Make sure the selected interpreter includes venv and pip.");
    }
    try {
      await runtime.prepare({ command: executable, cwd, env });
    } catch {
      throw new DesktopPrerequisiteFailure("Python could not install the required worker packages. Check package repository access and retry.");
    }
    if (check(executable) !== "ready") throw new DesktopPrerequisiteFailure("The required Python worker dependencies could not be verified.");
    if (configuredSource) writeFileSync(path.join(directory, "configured-python"), configuredSource, { flag: "wx" });
    writeFileSync(pointer, path.basename(directory) + "\n", { flag: "wx" });
    renameSync(pointer, path.join(home, "active-worker"));
    verified = true;
    return executable;
  } finally {
    // Leave the exact provisional output when a subprocess cannot prove it stopped.
    if (!installers?.isUnconfirmed()) {
      rmSync(pointer, { force: true });
      if (!verified) rmSync(directory, { recursive: true, force: true });
    }
  }
}
