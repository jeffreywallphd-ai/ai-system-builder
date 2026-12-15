import { randomUUID } from "node:crypto";
import { writeContainedFile, deleteContainedFile } from "../../../adapters/filesystem-security";
import { execFile as nodeExecFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { requireManagedComfyUiInstall, resolveComfyUiAutoInstall } from "../../shared/resolveComfyUiAutoInstall";
import type { LoggingPort } from "../../../application/ports/logging";
import type { ApplicationSettingsPort } from "../../../application/ports/settings";
import type { RuntimeInstallerPort } from "../../../application/ports/runtime-installer";
import type {RuntimeImageTaskAdmission} from "../../../application/ports/runtime";
import {originalModelMethod, originalModelServiceMethod, observeOriginalModelPromise, captureOriginalModelData} from "../../../application/use-cases/model/original-model-task-support";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {
  createComfyUiHttpClient,
  createComfyUiImageGenerationRuntimeAdapter,
  createComfyUiRuntimeSupervisor,
} from "../../../adapters/runtime/comfyui";
import { createComfyUiRuntimeInstaller } from "../../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller";
import { createGitRuntimeInstallerAdapter } from "../../../adapters/runtime/installer/git/createGitRuntimeInstallerAdapter";
import {
  IMAGE_GENERATION_GPU_TYPE_SETTING_KEY,
  RUNTIME_TORCH_CUDA_WHEEL_INDEX_URL_SETTING_KEY,
} from "../../../contracts/settings";
import {
  detectNvidiaGpu,
  readComfyUiEnvOverride,
  resolveComfyUiInstallRoot,
  resolveComfyUiLaunchPythonExecutable,
  resolveComfyUiPythonEnvironmentMode,
  resolveComfyUiRuntimeDeviceMode,
  type ComfyUiRuntimeDeviceMode,
} from "./composeDesktopComfyUiHelpers";
import {types} from "node:util";

const execFile = promisify(nodeExecFile);
const COMFYUI_INSTALL_COMMAND_TIMEOUT_MS_DEFAULT = 30 * 60 * 1000;

function extensionForImageReference(
  mediaType: string | undefined,
  artifactId: string,
): string {
  const media = mediaType?.trim().toLowerCase();
  if (media === "image/jpeg" || media === "image/jpg") return ".jpg";
  if (media === "image/webp") return ".webp";
  if (media === "image/png") return ".png";
  const match = artifactId.match(/\.(png|jpe?g|webp)$/i);
  return match ? `.${match[1].toLowerCase().replace("jpeg", "jpg")}` : ".png";
}

export interface ComposeDesktopComfyUiImageRuntimeFeatureOptions {
  runtimeRootDirectory?: string;
  loggingPort: LoggingPort;
  applicationSettings: ApplicationSettingsPort;
  readRuntimeSettingString: (key: string) => Promise<string | undefined>;
  getArtifacts: () => Promise<any>;
  /** Original Root lifecycle guard, captured before adapter construction. */
  assertAccepting?: () => void;
}

/** Trusted composition dependencies only; never request/Settings data. Default
 * construction keeps the original engine, installer and GPU probe. */
export interface DesktopComfyUiImageRuntimeFactories {
  createSupervisor?: typeof createComfyUiRuntimeSupervisor;
  createInstaller?: (mode?: ComfyUiRuntimeDeviceMode) => Promise<RuntimeInstallerPort>;
  detectGpu?: typeof detectNvidiaGpu;
}

export function composeDesktopComfyUiImageRuntimeFeature(
  options: ComposeDesktopComfyUiImageRuntimeFeatureOptions,
  factories: DesktopComfyUiImageRuntimeFactories = {},
): any {
  const unavailable = () => new Error("Desktop image startup is unavailable.");
  const suppliedSupervisor = originalModelMethod(factories, "createSupervisor", unavailable),
    suppliedInstaller = originalModelMethod(factories, "createInstaller", unavailable),
    suppliedGpu = originalModelMethod(factories, "detectGpu", unavailable),
    hostAccepting = originalModelMethod(options, "assertAccepting", unavailable);
  const createSupervisor = suppliedSupervisor ?? createComfyUiRuntimeSupervisor;
  const detectGpu = suppliedGpu ?? (() => detectNvidiaGpu());
  const comfyUiAutoInstall = resolveComfyUiAutoInstall(process.env);
  const installRoot = resolveComfyUiInstallRoot(
    process.env,
    options.runtimeRootDirectory,
  );
  const comfyUiBasePythonCommand =
    process.env.COMFYUI_PYTHON_COMMAND ??
    process.env.PYTHON_RUNTIME_COMMAND ??
    (process.platform === "win32" ? "python" : "python3");
  const comfyUiPythonEnvironmentMode = resolveComfyUiPythonEnvironmentMode(
    process.env,
  );
  const comfyUiSkipPythonSetup = process.env.COMFYUI_SKIP_PYTHON_SETUP === "1";
  const comfyUiPythonCommand = resolveComfyUiLaunchPythonExecutable({
    installRoot,
    basePythonCommand: comfyUiBasePythonCommand,
    pythonEnvironmentMode: comfyUiPythonEnvironmentMode,
    skipPythonSetup: comfyUiSkipPythonSetup,
  });
  const configuredComfyUiInstallCommandTimeoutMs = Number(
    process.env.COMFYUI_INSTALL_COMMAND_TIMEOUT_MS,
  );
  const comfyUiInstallCommandTimeoutMs =
    Number.isFinite(configuredComfyUiInstallCommandTimeoutMs) &&
    configuredComfyUiInstallCommandTimeoutMs > 0
      ? configuredComfyUiInstallCommandTimeoutMs
      : COMFYUI_INSTALL_COMMAND_TIMEOUT_MS_DEFAULT;
  const createDefaultComfyUiInstaller = async (
    runtimeDeviceMode?: ComfyUiRuntimeDeviceMode,
  ) =>
    createComfyUiRuntimeInstaller({
      gitInstaller: createGitRuntimeInstallerAdapter(),
      pythonCommand: comfyUiBasePythonCommand,
      execFile: (file, args = []) =>
        execFile(file, [...args], {
          timeout: comfyUiInstallCommandTimeoutMs,
          windowsHide: true,
        }),
      pythonEnvironmentMode: comfyUiPythonEnvironmentMode,
      runtimeDeviceMode,
      skipPythonSetup: comfyUiSkipPythonSetup,
      directMlTorchVersion: process.env.COMFYUI_DIRECTML_TORCH_VERSION,
      directMlTorchVisionVersion:
        process.env.COMFYUI_DIRECTML_TORCHVISION_VERSION,
      directMlPackageName: process.env.COMFYUI_DIRECTML_PACKAGE,
      logging: options.loggingPort,
    });
  const createConfiguredComfyUiInstaller = suppliedInstaller ?? createDefaultComfyUiInstaller;
  const comfyUiInstaller = {
    async ensureInstalled(request) {
      return (await createConfiguredComfyUiInstaller()).ensureInstalled(
        request,
      );
    },
    async getInstallStatus(request) {
      return (await createConfiguredComfyUiInstaller()).getInstallStatus(
        request,
      );
    },
    async repairInstall(request) {
      const installer = await createConfiguredComfyUiInstaller();
      return (
        installer.repairInstall?.(request) ??
        installer.ensureInstalled({ ...request, allowUpdate: false })
      );
    },
  } satisfies RuntimeInstallerPort;
  let comfyUiSupervisor:
    ReturnType<typeof createComfyUiRuntimeSupervisor> | undefined;
  let activeRuntimeDeviceMode: ComfyUiRuntimeDeviceMode | undefined;
  const supervisorKeys = ["start", "startWithoutInstalling", "stop", "getStatus", "getHealth", "isRunning", "getRecentRuntimeOutput", "getRuntimeDeviceMode"] as const;
  let supervisorMethods: Record<string, Function | undefined> | undefined, supervisorPrototype: object | null;
  const sameSupervisor = (original: NonNullable<typeof comfyUiSupervisor>) => {
    if (comfyUiSupervisor !== original || types.isProxy(original) || Object.getPrototypeOf(original) !== supervisorPrototype || !supervisorMethods ||
        supervisorKeys.some(key => originalModelMethod(original, key, unavailable) !== supervisorMethods![key])) throw unavailable();
  };
  let generation = 0, startupUnconfirmed = false;
  let startFlight: Promise<void> | undefined, stopFlight: Promise<void> | undefined;
  let startAdmission: RuntimeImageTaskAdmission | undefined, startInstalledOnly = false;
  const settings = options.applicationSettings, logging = options.loggingPort;
  const readValues = originalModelServiceMethod(settings, "readValues", unavailable),
    readSetting = originalModelMethod(options, "readRuntimeSettingString", unavailable),
    log = originalModelServiceMethod(logging, "log", unavailable);
  if (!readSetting) throw unavailable();
  const structure = () => {
    if (options.applicationSettings !== settings || options.loggingPort !== logging ||
        originalModelServiceMethod(settings, "readValues", unavailable) !== readValues ||
        originalModelServiceMethod(logging, "log", unavailable) !== log ||
        originalModelMethod(options, "readRuntimeSettingString", unavailable) !== readSetting ||
        originalModelMethod(options, "assertAccepting", unavailable) !== hostAccepting ||
        originalModelMethod(factories, "createSupervisor", unavailable) !== suppliedSupervisor ||
        originalModelMethod(factories, "createInstaller", unavailable) !== suppliedInstaller ||
        originalModelMethod(factories, "detectGpu", unavailable) !== suppliedGpu) throw unavailable();
  };
  const observed = async <T>(operation: () => unknown): Promise<{value: T}> => {
    let raw: unknown;
    try {raw = operation();} catch {startupUnconfirmed = true; throw unavailable();}
    const pending = observeOriginalModelPromise(raw, value => ({ok: true, value}), error => ({ok: false, error}));
    if (!pending || Object.getOwnPropertyDescriptor(raw, "then")) {
      startupUnconfirmed = true;
      if (pending) void Promise.prototype.then.call(pending, undefined, () => {});
      throw unavailable();
    }
    const result = await pending as {ok: boolean; value?: T; error?: unknown};
    if (!result.ok) throw result.error;
    return {value: result.value as T};
  };
  const completed = async (operation: () => unknown) => {
    if ((await observed(operation)).value !== undefined) {startupUnconfirmed = true; throw unavailable();}
  };
  const start = (installedOnly: boolean, supplied?: RuntimeImageTaskAdmission): Promise<void> => {
    if (startupUnconfirmed || stopFlight || installedOnly && (!hostAccepting || !supplied)) return Promise.reject(unavailable());
    if (startFlight) return installedOnly === startInstalledOnly && supplied === startAdmission ? startFlight : Promise.reject(unavailable());
    const selectedGeneration = generation;
    let controls: Record<string, unknown> | undefined;
    if (installedOnly) {
      try {
        if (types.isProxy(supplied)) throw unavailable();
        controls = readStrictPassiveRecord(supplied, ["assertCurrent", "assertAllowed"]);
        if (Object.keys(controls).length !== 2 || Object.values(controls).some(value => typeof value !== "function" || types.isProxy(value))) throw unavailable();
      } catch {return Promise.reject(unavailable());}
    }
    const current = () => {
      structure();
      if (startupUnconfirmed || stopFlight || selectedGeneration !== generation) throw unavailable();
      if (hostAccepting) {
        const value: unknown = Reflect.apply(hostAccepting, options, []);
        if (value !== undefined) {startupUnconfirmed = true; observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();}
      }
      if (controls) {
        const latest = readStrictPassiveRecord(supplied, ["assertCurrent", "assertAllowed"]);
        if (latest.assertCurrent !== controls.assertCurrent || latest.assertAllowed !== controls.assertAllowed) throw unavailable();
        const value: unknown = Reflect.apply(controls.assertCurrent as Function, supplied, []);
        if (value !== undefined) {startupUnconfirmed = true; observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();}
      }
      structure();
      if (startupUnconfirmed || stopFlight || selectedGeneration !== generation) throw unavailable();
    };
    const allowed = async () => {
      current();
      if (controls) await completed(() => Reflect.apply(controls!.assertAllowed as Function, supplied, []));
      current();
    };
    const combined: RuntimeImageTaskAdmission = Object.freeze({assertCurrent: current, assertAllowed: allowed});
    const run = async () => {
      await allowed(); current();
      const values = captureOriginalModelData((await observed(() => Reflect.apply(readValues, settings, [{keys: [IMAGE_GENERATION_GPU_TYPE_SETTING_KEY]}]))).value, unavailable);
      current();
      if (!Array.isArray(values) || values.length > 1) throw unavailable();
      const persistedValue = (values as Awaited<ReturnType<ApplicationSettingsPort["readValues"]>>)[0]?.value;
      const persistedGpuType = typeof persistedValue === "string" ? persistedValue : undefined;
      const cudaTorchWheelIndexUrl = (await observed<string | undefined>(() => Reflect.apply(readSetting, options, [RUNTIME_TORCH_CUDA_WHEEL_INDEX_URL_SETTING_KEY]))).value;
      current();
      if (cudaTorchWheelIndexUrl !== undefined && typeof cudaTorchWheelIndexUrl !== "string") throw unavailable();
      const envOverride = readComfyUiEnvOverride(process.env);
      const hasNvidiaGpu = detectGpu(); current();
      if (hasNvidiaGpu !== undefined && typeof hasNvidiaGpu !== "boolean") {
        startupUnconfirmed = true; observeOriginalModelPromise(hasNvidiaGpu, () => undefined, () => undefined); throw unavailable();
      }
      const resolvedRuntimeDeviceMode = resolveComfyUiRuntimeDeviceMode({env: process.env, hasNvidiaGpu, gpuType: persistedGpuType, cudaTorchWheelIndexUrl});
      const installSourceRef = process.env.COMFYUI_INSTALL_REF;
      let configuredInstaller: RuntimeInstallerPort | undefined;
      if (!installedOnly && !comfyUiAutoInstall) {
        configuredInstaller = (await observed<RuntimeInstallerPort>(() => createConfiguredComfyUiInstaller(resolvedRuntimeDeviceMode))).value;
        current(); await requireManagedComfyUiInstall(configuredInstaller, installRoot, installSourceRef); current();
      }
      const modeChanged = activeRuntimeDeviceMode !== undefined && activeRuntimeDeviceMode !== resolvedRuntimeDeviceMode;
      if (modeChanged && comfyUiSupervisor) {
        const previous = comfyUiSupervisor; sameSupervisor(previous);
        const stop = supervisorMethods!.stop!;
        await allowed(); current(); await completed(() => Reflect.apply(stop, previous, [])); current();
        sameSupervisor(previous);
        // The preceding start frame is closed (starts are joined), and this
        // exact original supervisor has confirmed its owned Stop completion.
        comfyUiSupervisor = undefined; supervisorMethods = undefined;
      }
      if (!comfyUiSupervisor) {
        const installer = configuredInstaller ?? (await observed<RuntimeInstallerPort>(() => createConfiguredComfyUiInstaller(resolvedRuntimeDeviceMode))).value;
        await allowed(); current();
        let created: ReturnType<typeof createSupervisor>;
        try {created = createSupervisor({workingDirectory: installRoot, pythonExecutable: comfyUiPythonCommand, installer, installRoot,
          runtimeDeviceMode: resolvedRuntimeDeviceMode, autoInstall: comfyUiAutoInstall, installSourceRef, logging: options.loggingPort});}
        catch {startupUnconfirmed = true; throw unavailable();}
        if (!created || types.isProxy(created) || types.isPromise(created) || ![Object.prototype, null].includes(Object.getPrototypeOf(created))) {
          startupUnconfirmed = true; observeOriginalModelPromise(created, () => undefined, () => undefined); throw unavailable();
        }
        let methods: Record<string, Function | undefined>;
        try {methods = Object.fromEntries(supervisorKeys.map(key => [key, originalModelMethod(created, key, unavailable)]));}
        catch {startupUnconfirmed = true; throw unavailable();}
        if (supervisorKeys.some(key => key !== "startWithoutInstalling" && !methods[key])) {startupUnconfirmed = true; throw unavailable();}
        comfyUiSupervisor = created; supervisorMethods = methods; supervisorPrototype = Object.getPrototypeOf(created);
        activeRuntimeDeviceMode = resolvedRuntimeDeviceMode; current();
      }
      const original = comfyUiSupervisor;
      sameSupervisor(original);
      const method = supervisorMethods![installedOnly ? "startWithoutInstalling" : "start"];
      if (!method) throw unavailable();
      const logged: unknown = Reflect.apply(log, logging, [{level: "info", message: "Resolved ComfyUI runtime mode before start.",
        timestamp: new Date().toISOString(), verbosity: "normal", event: "runtime.comfyui.mode.resolution",
        component: "desktop-host-composition", subsystem: "runtime", data: {persistedGpuType, cudaTorchWheelIndexConfigured: Boolean(cudaTorchWheelIndexUrl),
          envOverride, envOverrideWon: Boolean(envOverride), runtimeDeviceMode: resolvedRuntimeDeviceMode, processReuse: modeChanged ? "restarted_mode_changed" : "reused_or_started"}}]);
      // The logging port explicitly permits synchronous void. That special
      // callback acknowledgement is no native/IO/Stop closure witness.
      if (logged !== undefined) await completed(() => logged);
      await allowed(); current();
      sameSupervisor(original);
      await completed(() => Reflect.apply(method, original, installedOnly ? [combined] : [])); current();
    };
    // Publish ownership before supplied settings/policy/factory code can reenter.
    const operation = Promise.resolve().then(run); startFlight = operation; startInstalledOnly = installedOnly; startAdmission = supplied;
    void operation.then(() => {if (startFlight === operation) {startFlight = undefined; startAdmission = undefined;}},
      () => {if (startFlight === operation) {startFlight = undefined; startAdmission = undefined;}});
    return operation;
  };
  const comfyUiSupervisorPort = {
    stop(): Promise<void> {
      if (stopFlight) return stopFlight;
      generation++;
      const previousStart = startFlight, original = comfyUiSupervisor;
      const stop = supervisorMethods?.stop;
      const operation = Promise.resolve().then(async () => {
        if (original) {
          if (!stop) {startupUnconfirmed = true; throw unavailable();}
          await completed(() => Reflect.apply(stop, original, []));
          try {sameSupervisor(original);} catch {startupUnconfirmed = true; throw unavailable();}
        }
        if (previousStart) await Promise.allSettled([previousStart]);
        // A Stop acknowledgement cannot replace missing original startup/IO
        // proof or authorize downstream task retirement.
        if (startupUnconfirmed) throw unavailable();
      });
      stopFlight = operation;
      void operation.then(() => {if (stopFlight === operation) stopFlight = undefined;}, () => {if (stopFlight === operation) stopFlight = undefined;});
      return operation;
    },
    getLifecycleState() {
      if (startupUnconfirmed || stopFlight) return "unhealthy";
      if (!comfyUiSupervisor) return "uninitialized";
      try {
        sameSupervisor(comfyUiSupervisor);
        const value: unknown = Reflect.apply(supervisorMethods!.getStatus!, comfyUiSupervisor, []);
        if (typeof value !== "string" || !["stopped", "starting", "ready", "unhealthy"].includes(value)) {
          startupUnconfirmed = true; observeOriginalModelPromise(value, () => undefined, () => undefined); return "unhealthy";
        }
        return value;
      }
      catch {return "unhealthy";}
    },
    start: () => start(false),
    ...(hostAccepting ? {startWithoutInstalling: (admission: RuntimeImageTaskAdmission) => start(true, admission)} : {}),
    getRecentRuntimeOutput() {
      if (!comfyUiSupervisor) return [];
      try {sameSupervisor(comfyUiSupervisor); return Reflect.apply(supervisorMethods!.getRecentRuntimeOutput!, comfyUiSupervisor, []);}
      catch {return [];}
    },
    getRuntimeDeviceMode() {
      return activeRuntimeDeviceMode ?? "cpu";
    },
  };
  const imageRuntimeTaskRegistry = createComfyUiImageGenerationRuntimeAdapter({
    client: createComfyUiHttpClient({
      baseUrl: process.env.COMFYUI_BASE_URL?.trim() || "http://127.0.0.1:8188",
    }),
    supervisor: comfyUiSupervisorPort,
    prepareLatentReferenceImage: async ({ artifactId, workspaceId }) => {
      const artifacts = await options.getArtifacts();
      const result = await artifacts.storage.retrieveArtifact({
        key: artifactId,
        maximumBytes: 16 * 1024 * 1024,
      }, { workspaceId });
      if (!result.ok)
        throw new Error(
          `Unable to read latent reference image artifact '${artifactId}': ${result.error.message}`,
        );
      const content =
        result.value.content instanceof Uint8Array
          ? result.value.content
          : new Uint8Array(result.value.content as ArrayBufferLike);
      const imageName = `ai-system-builder-latent-${randomUUID()}${extensionForImageReference(result.value.descriptor.mediaType, artifactId)}`;
      const inputDirectory = join(installRoot, "input");
      await writeContainedFile({ rootDirectory: inputDirectory, key: imageName, content, overwrite: false });
      return { imageName, cleanup: async () => { await deleteContainedFile({ rootDirectory: inputDirectory, key: imageName }); } };

    },
    mapperOptions: {
      defaultCheckpoint: process.env.COMFYUI_DEFAULT_CHECKPOINT,
    },
  });
  return {
    installRoot,
    installer: comfyUiInstaller,
    supervisorPort: comfyUiSupervisorPort,
    imageRuntimeTaskRegistry,
  };
}
