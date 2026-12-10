import {AsyncLocalStorage} from "node:async_hooks";
import {isDeepStrictEqual} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {captureOriginalModelData, originalModelMethod, observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import type { SystemDeploymentRuntimePort, SystemDeploymentRuntimeOperation } from "../../../application/ports/system-deployment";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type { SystemDeploymentReleaseBindingResolution } from "../../../application/services/system-deployment";
import type { AssetImplementationDeploymentProfile } from "../../../contracts/asset-implementation";
import {
  SYSTEM_RUNTIME_PROFILE_IDS,
  normalizeSystemDeploymentRuntimeIdentity,
  type SystemDeployment,
  type SystemDeploymentDiagnostic,
  type SystemDeploymentHealth,
  type SystemDeploymentRuntimeKind,
  type SystemRuntimeProfileId,
} from "../../../contracts/system-deployment";

const TRUSTED_RUNTIME_PROFILES = new Set<SystemRuntimeProfileId>([
  SYSTEM_RUNTIME_PROFILE_IDS.securedDataEntry,
  SYSTEM_RUNTIME_PROFILE_IDS.controlledChatbot,
  SYSTEM_RUNTIME_PROFILE_IDS.securedDataReview,
]);

export interface CreateTrustedSystemDeploymentRuntimeAdapterOptions {
  readonly deploymentProfiles: readonly AssetImplementationDeploymentProfile[];
  readonly now?: () => string;
  readonly verifyReferenceRelease?: (
    deployment: SystemDeployment,
  ) => Promise<boolean>;
  readonly resolveReleaseBindings?: (
    deployment: SystemDeployment,
  ) => Promise<SystemDeploymentReleaseBindingResolution>;
  readonly classifyRuntime?: (
    deployment: SystemDeployment,
  ) => SystemDeploymentRuntimeKind;
}

export function createTrustedSystemDeploymentRuntimeAdapter(
  options: CreateTrustedSystemDeploymentRuntimeAdapterOptions,
): SystemDeploymentRuntimePort {
  const invocationOptions = new AsyncLocalStorage<CreateTrustedSystemDeploymentRuntimeAdapterOptions>();
  const configured = () => invocationOptions.getStore() ?? options;
  const now = options.now ?? (() => new Date().toISOString());
  const supportsProfile = (profile: AssetImplementationDeploymentProfile) =>
    configured().deploymentProfiles.includes(profile) && profile !== "thin-client";
  const ready = (
    diagnostics: readonly SystemDeploymentDiagnostic[] = [],
  ): SystemDeploymentHealth => ({
    status: diagnostics.some((item) => item.severity === "error")
      ? "not-ready"
      : "ready",
    checkedAt: now(),
    diagnostics,
  });

  const runtime: SystemDeploymentRuntimePort = {
    supportsRuntimeProfile: (profileId) =>
      TRUSTED_RUNTIME_PROFILES.has(profileId),
    async inspect(deployment) {
      const diagnostics: SystemDeploymentDiagnostic[] = [];
      let runtimeProfileId: SystemRuntimeProfileId | undefined;
      try {
        runtimeProfileId =
          normalizeSystemDeploymentRuntimeIdentity(deployment).runtimeProfileId;
      } catch {
        // The public diagnostic remains intentionally non-sensitive.
      }
      if (!runtimeProfileId || !TRUSTED_RUNTIME_PROFILES.has(runtimeProfileId))
        diagnostics.push(
          error(
            "deployment.runtime.unavailable",
            "Only product-compiled reference runtimes are available.",
          ),
        );
      if (!supportsProfile(deployment.deploymentProfile))
        diagnostics.push(
          error(
            "deployment.profile.unavailable",
            "This host does not own the selected deployment profile.",
          ),
        );
      if (deployment.compatibility.sandboxRequired)
        diagnostics.push(
          error(
            "deployment.sandbox-unavailable",
            "Imported or authored execution requires a separately qualified sandbox adapter.",
          ),
        );
      return {
        ready: diagnostics.length === 0,
        diagnostics,
      };
    },
    async activate(deployment) {
      const settings = configured();
      let runtimeProfileId: SystemRuntimeProfileId | undefined;
      try {
        runtimeProfileId =
          normalizeSystemDeploymentRuntimeIdentity(deployment).runtimeProfileId;
      } catch {
        // Fail closed below.
      }
      if (
        !runtimeProfileId ||
        !TRUSTED_RUNTIME_PROFILES.has(runtimeProfileId) ||
        !supportsProfile(deployment.deploymentProfile) ||
        deployment.compatibility.sandboxRequired
      )
        return ready([
          error(
            "deployment.runtime.unavailable",
            "The deployment runtime is unavailable on this host.",
          ),
        ]);
      if (
        settings.verifyReferenceRelease &&
        !(await settings.verifyReferenceRelease(deployment))
      )
        return ready([
          error(
            "deployment.runtime.release-invalid",
            "The release-bound reference runtime could not verify its manifest.",
          ),
        ]);
      if (
        runtimeProfileId === SYSTEM_RUNTIME_PROFILE_IDS.controlledChatbot &&
        !settings.resolveReleaseBindings
      )
        return ready([
          error(
            "deployment.runtime.binding-authority-unavailable",
            "The release-bound runtime configuration is unavailable.",
          ),
        ]);
      if (settings.resolveReleaseBindings) {
        try {
          const bindings = await settings.resolveReleaseBindings(deployment);
          if (bindings.status !== "ready")
            return ready([
              error(
                `deployment.runtime.${bindings.code}`,
                bindings.message,
              ),
            ]);
        } catch {
          return ready([
            error(
              "deployment.runtime.binding-unavailable",
              "The release-bound runtime configuration is unavailable.",
            ),
          ]);
        }
      }
      return ready([
        {
          severity: "info",
          code: "deployment.runtime.ready",
          message: "The release-bound trusted runtime is ready.",
        },
      ]);
    },
    async deactivate() {},
    async health(deployment) {
      return this.activate(deployment);
    },
    async start(deployment) {
      const settings = configured();
      const health = await this.activate(deployment);
      if (health.status !== "ready")
        return { status: "failed", diagnostics: health.diagnostics };
      const runtimeProfileId =
        normalizeSystemDeploymentRuntimeIdentity(deployment).runtimeProfileId;
      const runtimeKind = settings.classifyRuntime?.(deployment) ?? "visual";
      let bindings: SystemDeploymentReleaseBindingResolution | undefined;
      if (settings.resolveReleaseBindings) {
        try {
          bindings = await settings.resolveReleaseBindings(deployment);
        } catch {
          return {
            status: "failed",
            diagnostics: [
              error(
                "deployment.runtime.binding-unavailable",
                "The release-bound runtime configuration is unavailable.",
              ),
            ],
          };
        }
      }
      if (bindings?.status === "denied")
        return {
          status: "failed",
          diagnostics: [
            error(`deployment.runtime.${bindings.code}`, bindings.message),
          ],
        };
      return {
        status: "running",
        runtimeKind,
        ...(runtimeKind === "visual"
          ? {
              launchDescriptor: {
                schemaVersion: "1.0" as const,
                kind: "trusted-declarative" as const,
                releaseId: deployment.releaseId,
                releaseDigest: deployment.releaseDigest,
                runtimeProfileId,
                ...(bindings?.status === "ready"
                  ? {
                      runtimeResourceBindings: bindings.resourceBindings,
                      runtimeInteractionBindings: bindings.interactionBindings,
                    }
                  : {}),
              },
            }
          : {}),
        diagnostics: [
          {
            severity: "info",
            code: "deployment.runtime.session-running",
            message:
              "The trusted release-bound runtime session is running.",
          },
        ],
      };
    },
    async cancel() {},
  };
  const operations: readonly SystemDeploymentRuntimeOperation[] = ["inspect", "activate", "deactivate", "health", "start", "cancel"];
  const methods = operations.map(key => ({key, method: originalModelMethod(runtime, key)}));
  const unavailable = () => new Error("Original reference runtime ownership is unavailable.");
  const optionKeys = ["deploymentProfiles", "now", "verifyReferenceRelease", "resolveReleaseBindings", "classifyRuntime"];
  Object.defineProperty(runtime, "prepareOriginalSystemRuntimeInvocation", {value:
    function prepare<Operation extends SystemDeploymentRuntimeOperation>(operation: Operation,
      ...rawArgs: Parameters<SystemDeploymentRuntimePort[Operation]>):
      HeadlessAutomationInvocation<Awaited<ReturnType<SystemDeploymentRuntimePort[Operation]>>> | undefined {
      try {
        if (!operations.includes(operation)) return;
        const fields = readStrictPassiveRecord(options, optionKeys), profiles = captureOriginalModelData(fields.deploymentProfiles);
        const entries = Object.entries(fields);
        let args: Parameters<SystemDeploymentRuntimePort[Operation]> | undefined = captureOriginalModelData(rawArgs);
        const method = methods.find(value => value.key === operation)?.method;
        if (!method || Object.getOwnPropertyDescriptor(runtime, "prepareOriginalSystemRuntimeInvocation")?.value !== prepare) return;
        const current = () => {
          const fields = readStrictPassiveRecord(options, optionKeys);
          return Object.keys(fields).length === entries.length && entries.every(([key,value]) => fields[key] === value) &&
            isDeepStrictEqual(captureOriginalModelData(fields.deploymentProfiles), profiles) &&
            methods.every(value => originalModelMethod(runtime, value.key, unavailable) === value.method) &&
            Object.getOwnPropertyDescriptor(runtime, "prepareOriginalSystemRuntimeInvocation")?.value === prepare;
        };
        if (!current()) return;
        let used = false, closed = false, knownExit = false, unused = false, fault = false, confirmed = false;
        const native = async <T>(pending: unknown): Promise<T> => {
          const observed = observeOriginalModelPromise(pending, value => captureOriginalModelData(value), () => {throw unavailable();});
          if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
            if (observed) observeOriginalModelPromise(observed, () => undefined, () => undefined);
            fault = true; throw unavailable();
          }
          return await observed as T;
        };
        const wrap = (key: "verifyReferenceRelease" | "resolveReleaseBindings") => {
          const original = originalModelMethod(options, key, unavailable);
          if (!original) return;
          return async (...args: unknown[]) => {
            try {
              if (!current()) throw unavailable();
              const result = await native<unknown>(Reflect.apply(original, options, args));
              if (!current() || key === "verifyReferenceRelease" && typeof result !== "boolean") throw unavailable();
              return result;
            } catch {fault = true; throw unavailable();}
          };
        };
        const classify = originalModelMethod(options, "classifyRuntime", unavailable);
        const selected: CreateTrustedSystemDeploymentRuntimeAdapterOptions = Object.freeze({...fields, deploymentProfiles: profiles,
          ...(fields.verifyReferenceRelease ? {verifyReferenceRelease: wrap("verifyReferenceRelease")} : {}),
          ...(fields.resolveReleaseBindings ? {resolveReleaseBindings: wrap("resolveReleaseBindings")} : {}),
          ...(classify ? {classifyRuntime(deployment: SystemDeployment) {
            if (!current()) {fault = true; throw unavailable();}
            const result: unknown = Reflect.apply(classify, options, [deployment]);
            if (result !== "visual" && result !== "service" || !current()) {
              observeOriginalModelPromise(result, () => undefined, () => undefined); fault = true; throw unavailable();
            }
            return result;
          }} : {})}) as CreateTrustedSystemDeploymentRuntimeAdapterOptions;
        return Object.freeze({async invoke(): Promise<Awaited<ReturnType<SystemDeploymentRuntimePort[Operation]>>> {
          if (used) throw unavailable(); used = true;
          try {
            if (!current()) {unused = true; throw unavailable();}
            const pending = invocationOptions.run(selected, () => Reflect.apply(method, runtime, args!));
            const result = await native<Awaited<ReturnType<SystemDeploymentRuntimePort[Operation]>>>(pending);
            knownExit = true;
            if (!current()) {fault = true; throw unavailable();}
            return result;
          } catch {fault = !unused; throw unavailable();}
          finally {closed = true; args = undefined;}
        }, async isSettled() {
          if (confirmed) return true;
          if (used && closed && !fault && (unused || knownExit)) confirmed = true;
          return confirmed;
        }});
      } catch {return;}
    }});
  return runtime;
}

const error = (code: string, message: string): SystemDeploymentDiagnostic => ({
  severity: "error",
  code,
  message,
});
