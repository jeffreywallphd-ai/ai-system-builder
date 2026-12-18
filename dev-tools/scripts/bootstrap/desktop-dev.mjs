import { execFile, spawn, spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { devNull } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  DesktopPrerequisiteFailure,
  prepareDesktopPython,
  requireCheckoutDirectory,
  withDesktopSetupLock,
} from "./desktop-python.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SETUP_OWNER_MODE = "--desktop-prerequisites-only";
const SETUP_FAILED = "Desktop prerequisite setup could not finish. Check the checkout and repository access, then retry.";
const NODE_REQUIRED = "Desktop development requires Node 24 and npm.";
const FORGE = "node_modules/@electron-forge/cli/dist/electron-forge.js";
const INSTALL_TIMEOUT = 6 * 60_000;
const PYTHON_PACKAGE_INSTALL_TIMEOUT = 8 * 60_000;
const NATIVE_TOOLCHAIN_PROBE = "await import('vite'); const { transformSync } = await import('esbuild'); transformSync('');";
const ELECTRON_EXECUTABLES = {
  win32: "electron.exe",
  linux: "electron",
  darwin: "Electron.app/Contents/MacOS/Electron",
};
const readJson = file => JSON.parse(readFileSync(file, "utf8"));

function filePresent(file) {
  return lstatSync(file, { throwIfNoEntry: false })?.isFile() === true;
}

export function lockedDesktopPackagesPresent(root) {
  const lock = readJson(path.join(root, "package-lock.json")).packages;
  const declared = readJson(path.join(root, "package.json"));
  const required = Object.keys({ ...declared.dependencies, ...declared.devDependencies });
  if (required.some(name => !lock[`node_modules/${name}`])) return false;

  const directory = realpathSync(root);
  for (const [resource, locked] of Object.entries(lock)) {
    if (!resource.startsWith("node_modules/") && !resource.includes("/node_modules/")) continue;
    const manifest = path.join(directory, resource, "package.json");
    if (!filePresent(manifest)) {
      if (locked.optional) continue;
      return false;
    }
    const expected = locked.link ? lock[locked.resolved]?.version : locked.version;
    const target = locked.link ? path.join(directory, locked.resolved, "package.json") : manifest;
    try {
      if (typeof expected !== "string" || realpathSync(manifest) !== target || readJson(manifest).version !== expected) return false;
    } catch (error) {
      if (error instanceof SyntaxError || error?.code === "ENOENT") return false;
      throw error;
    }
  }
  return true;
}

function runSetup(root, env, args, timeout = INSTALL_TIMEOUT, runCommand = spawnSync) {
  const result = runCommand(process.execPath, args, {
    cwd: root, env, stdio: "ignore", timeout, windowsHide: true,
  });
  return result.status === 0 && !result.error;
}

export function desktopNativeToolchainPresent(root, env) {
  // npm classifies the platform-specific bindings as optional dependencies.
  return runSetup(root, env, ["--input-type=module", "--eval", NATIVE_TOOLCHAIN_PROBE], 15_000);
}

function ensureNpmDependencies(root, env, installers, report) {
  requireCheckoutDirectory(path.join(root, "node_modules"));
  const ready = () => lockedDesktopPackagesPresent(root) && filePresent(path.join(root, FORGE)) && desktopNativeToolchainPresent(root, env);
  if (ready()) return;
  const cli = env.npm_execpath;
  if (!cli || !path.isAbsolute(cli) || path.basename(cli) !== "npm-cli.js" || !filePresent(cli)) {
    throw new DesktopPrerequisiteFailure("Run npm run dev:desktop from the checkout with Node 24 and npm.");
  }
  report("Installing the locked npm dependencies.");
  if (!runSetup(root, env, [cli, "ci", "--include=dev", "--include=optional", "--ignore-scripts", "--no-audit", "--no-fund"], INSTALL_TIMEOUT, installers.spawnSync) || !ready()) {
    throw new DesktopPrerequisiteFailure("The locked npm dependencies could not be prepared. Check npm registry access and retry.");
  }
}

export function desktopSetupEnvironment(env) {
  const setup = {};
  for (const [key, value] of Object.entries(env)) {
    // Use Electron's official distribution and its bundled checksums.
    if (/^(?:npm_config_)?electron_/iu.test(key) || /^(?:force_no_cache|npm_config_arch|npm_config_platform)$/iu.test(key)) continue;
    if (/^ESBUILD_BINARY_PATH$/iu.test(key)) continue;
    if (/^(?:PYTHONHOME|PYTHONPATH|PYTHONUSERBASE|__PYVENV_LAUNCHER__)$/iu.test(key)) continue;
    setup[key] = value;
  }
  return setup;
}

export function pythonPackageSetupEnvironment(env) {
  const setup = Object.fromEntries(Object.entries(env).filter(([key]) =>
    !/^PIP_/iu.test(key) || /^PIP_NO_INDEX$/iu.test(key)));
  return {
    ...setup,
    PIP_CONFIG_FILE: process.platform === "win32" ? "nul" : devNull,
    PIP_NO_INPUT: "1",
    PIP_DISABLE_PIP_VERSION_CHECK: "1",
  };
}

export function desktopElectronPresent(directory, platform) {
  const executable = ELECTRON_EXECUTABLES[platform];
  if (!executable) return false;
  const actualPath = path.join(directory, "path.txt");
  const actualVersion = path.join(directory, "dist", "version");
  return filePresent(actualPath) && filePresent(actualVersion) &&
    readFileSync(actualPath, "utf8") === executable &&
    readFileSync(actualVersion, "utf8").trim().replace(/^v/u, "") === readJson(path.join(directory, "package.json")).version &&
    filePresent(path.join(directory, "dist", executable));
}

function ensureElectron(root, env, installers, report) {
  if (!ELECTRON_EXECUTABLES[process.platform]) {
    throw new DesktopPrerequisiteFailure("This platform has no approved Desktop Electron distribution.");
  }
  const directory = path.join(root, "node_modules", "electron");
  requireCheckoutDirectory(directory);
  requireCheckoutDirectory(path.join(directory, "dist"));
  const pointer = lstatSync(path.join(directory, "path.txt"), { throwIfNoEntry: false });
  if (pointer && !pointer.isFile()) {
    throw new DesktopPrerequisiteFailure("Electron setup requires its path record to be a normal checkout file.");
  }
  if (desktopElectronPresent(directory, process.platform)) return;
  report("Installing the approved Electron binary.");
  if (!runSetup(root, env, [path.join(directory, "install.js")], INSTALL_TIMEOUT, installers.spawnSync) || !desktopElectronPresent(directory, process.platform)) {
    throw new DesktopPrerequisiteFailure("The approved Electron binary could not be prepared. Check download access and retry.");
  }
}

function requireDesktopNode() {
  if (Number(process.versions.node.split(".")[0]) !== 24) throw new DesktopPrerequisiteFailure(NODE_REQUIRED);
}

// The Python adapters already expose their original exec/spawn seams. Only
// mutating pip installs use the durable fence. Readiness checks retain their
// original subprocess behavior.
function isPipInstall(args) {
  const moduleFlag = args.indexOf("-m");
  return moduleFlag !== -1 && args[moduleFlag + 1] === "pip" && args[moduleFlag + 2] === "install";
}

async function prepareDevelopment(root, originalEnv, report) {
  requireDesktopNode();
  const env = desktopSetupEnvironment(originalEnv);
  return withDesktopSetupLock(root, async (home, installers) => {
    ensureNpmDependencies(root, env, installers, report);
    ensureElectron(root, env, installers, report);

    const { require: requireTypeScript } = await import("tsx/cjs/api");
    const { desktopPythonWorkerEntryPresent, resolveDesktopPythonRuntimeLaunch } =
      requireTypeScript("../../../modules/hosts/desktop/composition/desktopPythonRuntimeInstallation.ts", import.meta.url);
    const { desktopPythonProbeEnvironment, shouldPreparePythonRuntimeWorkerDependencies } =
      requireTypeScript("../../../modules/hosts/desktop/composition/desktopPythonRuntimeHelpers.ts", import.meta.url);
    const { checkPythonRuntimeInstallation, ensurePythonRuntimeContextDependencies, ensurePythonRuntimeWorkerDependencies } =
      requireTypeScript("../../../modules/adapters/runtime/python/index.ts", import.meta.url);
    const pythonEnv = desktopPythonProbeEnvironment(env);
    const launch = resolveDesktopPythonRuntimeLaunch(pythonEnv);
    if (!desktopPythonWorkerEntryPresent(launch) || !filePresent(path.join(launch.cwd, "requirements.txt"))) {
      throw new DesktopPrerequisiteFailure("The Python worker files are missing. Restore the checkout and retry.");
    }
    report("Checking the required Python worker installation.");
    const command = await prepareDesktopPython({ home, launch, env: pythonPackageSetupEnvironment(pythonEnv), installers, report }, {
      check: checkPythonRuntimeInstallation,
      async prepare(options) {
        const setup = { ...options, installTimeoutMs: PYTHON_PACKAGE_INSTALL_TIMEOUT };
        await ensurePythonRuntimeContextDependencies({ ...setup,
          execFileImplementation: (command, args, options, callback) =>
            (isPipInstall(args) ? installers.execFile : execFile)(command, args, options, callback),
        });
        ensurePythonRuntimeWorkerDependencies({ ...setup,
          spawnSyncImplementation: (command, args, options) =>
            (isPipInstall(args) ? installers.spawnSync : spawnSync)(command, args, options),
        });
      },
      isPythonCommand: shouldPreparePythonRuntimeWorkerDependencies,
    });
    return { command, cwd: launch.cwd };
  });
}

// The foreground launcher owns Forge. Its setup worker owns prerequisite
// writes independently so a disappearing console cannot expose a second setup.
export function spawnDesktopSetupOwner(modulePath, root, env) {
  return spawn(process.execPath, ["--disable-warning=ExperimentalWarning", modulePath, SETUP_OWNER_MODE], {
    cwd: root, env, detached: true, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
}

function boundedSetupText(text, limit) {
  return typeof text === "string" && text.length > 0 && text.length <= limit && !/[\x00-\x1f\x7f]/u.test(text);
}

export function awaitDesktopSetupOwner(child, report) {
  return new Promise((resolve, reject) => {
    let result;
    let failure;
    let invalid = false;
    child.on("message", message => {
      if (!message || typeof message !== "object" || Array.isArray(message) || result || failure) {
        invalid = true;
        return;
      }
      const fields = Object.keys(message).length;
      if (message.type === "progress" && fields === 2 && boundedSetupText(message.text, 160)) {
        report(message.text);
      } else if (message.type === "failure" && fields === 2 && boundedSetupText(message.text, 512)) {
        failure = message.text;
      } else if (message.type === "prepared" && fields === 3 && boundedSetupText(message.command, 32_767) &&
          boundedSetupText(message.cwd, 32_767) && path.isAbsolute(message.cwd)) {
        result = { command: message.command, cwd: message.cwd };
      } else {
        invalid = true;
      }
    });
    child.once("error", () => reject(new DesktopPrerequisiteFailure(SETUP_FAILED)));
    child.once("close", code => {
      if (code === 0 && result && !invalid) resolve(result);
      else reject(new DesktopPrerequisiteFailure(invalid ? SETUP_FAILED : failure ?? SETUP_FAILED));
    });
  });
}

export function sendSetupOwnerMessage(message, final = false) {
  if (!process.connected) return;
  try {
    process.send(message, () => { if (final && process.connected) process.disconnect(); });
  } catch {
    // The foreground launcher can disappear while this original owner is
    // installing. A closed status channel must never release its setup lock.
  }
}

function safeSetupFailure(error) {
  return error instanceof DesktopPrerequisiteFailure ? error.message : SETUP_FAILED;
}

async function main() {
  requireDesktopNode();
  const child = spawnDesktopSetupOwner(fileURLToPath(import.meta.url), ROOT, process.env);
  const { command, cwd } = await awaitDesktopSetupOwner(child, text => console.log(text));
  const { require: requireTypeScript } = await import("tsx/cjs/api");
  const { desktopPythonProbeEnvironment } =
    requireTypeScript("../../../modules/hosts/desktop/composition/desktopPythonRuntimeHelpers.ts", import.meta.url);
  const env = desktopPythonProbeEnvironment(desktopSetupEnvironment(process.env));
  const forge = spawn(process.execPath, [path.join(ROOT, FORGE), "start", ...process.argv.slice(2)], {
    cwd: ROOT, env: { ...env, PYTHON_RUNTIME_COMMAND: command, PYTHON_RUNTIME_WORKER_DIR: cwd }, stdio: "inherit",
  });
  forge.once("error", () => {
    console.error("Desktop could not start Electron Forge.");
    process.exitCode = 1;
  });
  forge.once("exit", code => { process.exitCode = code ?? 1; });
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] === SETUP_OWNER_MODE) {
    if (process.argv.length !== 3 || !process.connected || typeof process.send !== "function") {
      console.error(SETUP_FAILED);
      process.exitCode = 1;
    } else {
      prepareDevelopment(ROOT, process.env, text => sendSetupOwnerMessage({ type: "progress", text }))
        .then(result => sendSetupOwnerMessage({ type: "prepared", ...result }, true))
        .catch(error => {
          process.exitCode = 1;
          sendSetupOwnerMessage({ type: "failure", text: safeSetupFailure(error) }, true);
        });
    }
  } else {
    main().catch(error => {
      console.error(safeSetupFailure(error));
      process.exitCode = 1;
    });
  }
}
