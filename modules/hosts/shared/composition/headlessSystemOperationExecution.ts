import {types, isDeepStrictEqual} from "node:util";
import {createStructuredSystemDeploymentRepository, createStructuredSystemRuntimeInstanceRepository} from "../../../adapters/persistence/system-deployment";
import {createStructuredSystemBuildRepository} from "../../../adapters/persistence/system-build";
import {createStructuredSystemBuilderRepository} from "../../../adapters/persistence/system-builder";
import {createStructuredHeadlessSystemOperationAttemptStore, type HeadlessSystemOperationEffect} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemOperationAttemptStore";
import {captureStructuredHeadlessSystemBuildStepQuery} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import type {SystemBuildArtifactPort} from "../../../application/ports/system-build";
import type {SystemDeploymentRuntimeOperation} from "../../../application/ports/system-deployment";
import {captureOriginalSystemRuntime, type OriginalSystemTaskCapture} from "./originalSystemTaskInvocation";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import type {SystemDeploymentRuntimePort, SystemDeploymentRevocationPort, SystemRuntimeDatabaseLifecyclePort} from "../../../application/ports/system-deployment";
import {SystemDeploymentCompatibilityService, SystemDeploymentPolicyService, type SystemDeploymentReleaseBindingResolution} from "../../../application/services/system-deployment";
import {ActivateSystemDeploymentUseCase, CancelSystemDeploymentRunUseCase, DeactivateSystemDeploymentUseCase, InstallSystemDeploymentUseCase,
  StartSystemDeploymentRunUseCase, UninstallSystemDeploymentUseCase, SystemRuntimeInstanceLifecycleService,
  InvokeSystemPublishedLifecycleUseCase, ReadSystemPublishedLifecycleUseCase} from "../../../application/use-cases/system-deployment";
import type {SystemPublishedLifecycleHostPolicy} from "../../../application/use-cases/system-deployment/system-published-lifecycle.use-cases";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {normalizeSystemRuntimeInstanceId, type SystemDeployment} from "../../../contracts/system-deployment";
import {isSystemBuilderStatus} from "../../../contracts/system-builder";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT, headlessSystemBuildResourceKey,
  readHeadlessSystemLifecycleInputs, readHeadlessSystemResourceReference, readHeadlessSystemOperationPlanRequest, readHeadlessSystemOperationReference,
  type HeadlessSystemOperationReference, type HeadlessSystemLifecycleInputsRequest, type HeadlessSystemResourceReference} from "../../../contracts/headless";
import type {HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import type {HeadlessSystemOperationPreparationOptions} from "./headlessSystemOperationPreparation";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {composeHeadlessSystemOperationContext, readHeadlessOriginalSystemOperationPolicy} from "./headlessSystemOperationContext";
import {createHeadlessSystemOperationCustody, readHeadlessOriginalSystemOperationResult, systemOperationDigest,
  type SystemOperationOutcome} from "./headlessSystemOperationCustody";

type Attempts = Parameters<typeof createStructuredHeadlessSystemOperationAttemptStore>[0];
type Outcome = {readonly kind: "completed" | "replayed"; readonly outcome: SystemOperationOutcome; readonly reference: HeadlessSystemOperationReference}
  | {readonly kind: "denied" | "capacity" | "busy" | "not-started" | "unconfirmed"};
export interface HeadlessSystemOperationExecutionOptions {
  readonly documents: Attempts["documents"];
  readonly authorize: Attempts["authorize"];
  readonly prepare: Attempts["prepare"];
  readonly resourceAccess: {authorize(owner: Attempts["documents"], effect: HeadlessSystemOperationEffect,
    workspaceId: HeadlessSystemOperationEffect["target"]["scope"]["workspaceId"], resource: HeadlessSystemResourceReference): Promise<void>};
  /** Original metadata-only source owner; never a runtime initializer. */
  readonly getInputs: (owner: Attempts["documents"], effect: HeadlessSystemOperationEffect,
    observe: Parameters<HeadlessSystemOperationPreparationOptions["getInputs"]>[0]) => ReturnType<HeadlessSystemOperationPreparationOptions["getInputs"]>;
  readonly getHostPolicy: () => SystemPublishedLifecycleHostPolicy;
  readonly artifacts: Pick<SystemBuildArtifactPort, "readVerified">;
  readonly runtime: SystemDeploymentRuntimePort;
  readonly databases: Pick<SystemRuntimeDatabaseLifecyclePort, "provision" | "open" | "migrate" | "close" | "retain">;
  readonly revocations: SystemDeploymentRevocationPort;
  readonly resolveReleaseBindings?: (deployment: SystemDeployment) => Promise<SystemDeploymentReleaseBindingResolution>;
}
function fail(): never {throw Error("Approved System operation is unavailable.");}
function method<T extends (...args: any[]) => any>(owner: unknown, name: string): T {
  const value = capture<T>(owner, name); if (!value) fail(); return value;
}
function host(raw: unknown): SystemPublishedLifecycleHostPolicy {
  const value = readStrictPassiveRecord(copy(raw), ["hostTargetId", "deploymentProfile", "hostApiVersion", "runtimeAbiVersion", "hostCapabilities", "sandboxQualified", "installationPolicy"]);
  if (typeof value.hostTargetId !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}$/.test(value.hostTargetId) ||
      typeof value.deploymentProfile !== "string" || typeof value.hostApiVersion !== "string" || typeof value.sandboxQualified !== "boolean" ||
      !Array.isArray(value.hostCapabilities)) fail();
  const result = {...value, installationPolicy: readHeadlessOriginalSystemOperationPolicy(value.installationPolicy)} as unknown as SystemPublishedLifecycleHostPolicy;
  freeze(result); return result;
}
function effect(raw: unknown): HeadlessSystemOperationEffect {
  const value = readStrictPassiveRecord(copy(raw), ["target", "approvalRevision", "step", "request"]),
    query = captureStructuredHeadlessSystemBuildStepQuery({target: value.target, approvalRevision: value.approvalRevision, step: value.step}),
    request = readHeadlessSystemOperationPlanRequest(value.request, query.target.hostIncarnationId);
  if (!request.ok || query.step !== 1 || request.request.input.workspaceId !== query.target.scope.workspaceId) fail();
  const result = {...query, request: request.request}; freeze(result); return result;
}

/** Private execution only. Instantiate the actual original lifecycle facade and
 * use cases; no caller-supplied command/result implementation is accepted.
 * Original ports remain host-owned. Public Root/tool and window access stay off. */
export function composeHeadlessSystemOperationExecution(options: HeadlessSystemOperationExecutionOptions) {
  if (types.isProxy(options)) fail();
  const value = readStrictPassiveRecord(options, ["documents", "authorize", "prepare", "resourceAccess", "getInputs", "getHostPolicy", "artifacts", "runtime", "databases", "revocations", "resolveReleaseBindings"]),
    documents = value.documents as Attempts["documents"], transaction = method<NonNullable<Attempts["documents"]["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    policy = method<Attempts["authorize"]>(options, "authorize"), prepare = method<Attempts["prepare"]>(options, "prepare"),
    authorizeResource = method<HeadlessSystemOperationExecutionOptions["resourceAccess"]["authorize"]>(value.resourceAccess, "authorize"),
    getPolicy = method<HeadlessSystemOperationExecutionOptions["getHostPolicy"]>(options, "getHostPolicy"),
    getInputs = method<HeadlessSystemOperationExecutionOptions["getInputs"]>(options, "getInputs"),
    readVerified = method<SystemBuildArtifactPort["readVerified"]>(value.artifacts, "readVerified"),
    revocations = method<SystemDeploymentRevocationPort["listRevokedImplementationReleaseIds"]>(value.revocations, "listRevokedImplementationReleaseIds"),
    bindings = value.resolveReleaseBindings === undefined ? undefined : method<NonNullable<HeadlessSystemOperationExecutionOptions["resolveReleaseBindings"]>>(options, "resolveReleaseBindings");
  const runtime = captureOriginalSystemRuntime(value.runtime);
  const database = Object.fromEntries(["provision", "open", "migrate", "close", "retain"].map(name => [name, method(value.databases, name)])) as unknown as HeadlessSystemOperationExecutionOptions["databases"];
  if (documents.organizationId !== undefined) fail();
  const authorize: Attempts["authorize"] = async (owner, e) => {
    try {
      if (await policy(owner, e) !== true) return false;
      const seen = new Set<string>();
      for (const raw of [...e.request.input.resources, ...(e.request.input.relatedRelease?.resources ?? [])]) {
        const resource = readHeadlessSystemResourceReference(copy(raw)), key = systemOperationDigest(resource); freeze(resource);
        if (seen.has(key)) continue; seen.add(key);
        await authorizeResource(owner, e, e.target.scope.workspaceId, resource);
        if (await policy(owner, e) !== true) return false;
      }
      return await policy(owner, e) === true;
    } catch {return false;}
  };
  const attempts = createStructuredHeadlessSystemOperationAttemptStore({documents, authorize, prepare,
    async readOriginalResult(owner, actual, id, current) {const original = await readHeadlessOriginalSystemOperationResult(owner, actual, id); return current() ? original?.witness : undefined;}});
  const jobs = new Set<Promise<Outcome>>();
  return Object.freeze({async waitForIdle() {await Promise.allSettled([...jobs]);},
    async runApproved(raw: unknown, check: () => boolean, originalCapture?: OriginalSystemTaskCapture): Promise<Outcome> {
      let live = true, admissionStarted = false;
      const current = () => {try {
        if (!live || typeof check !== "function" || types.isProxy(check)) return live = false;
        const result: unknown = check(); if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
        return live = result === true;
      } catch {return live = false;}};
      const run = async (): Promise<Outcome> => {
        try {
          const e = effect(raw); if (!current()) return {kind: "denied"};
          const permittedNow = await transaction(async owner => current() && await authorize(owner, e) === true && current(),
            () => {if (!current()) fail();});
          if (!permittedNow) return {kind: "denied"};
          admissionStarted = true;
          const admitted = await attempts.begin(e, current); if (!current()) return {kind: "denied"};
          if (admitted.kind === "replayed") {
            const original = await transaction(async owner => {
              if (!current() || !await authorize(owner, e)) fail();
              const result = await readHeadlessOriginalSystemOperationResult(owner, e);
              if (!current() || !await authorize(owner, e)) fail(); return result;
            }, () => {if (!current()) fail();});
            return original && current() ? {kind: "replayed", outcome: original.outcome, reference: original.witness.reference} : {kind: "denied"};
          }
          if (admitted.kind !== "new") return {kind: admitted.kind};
          const issued = await admitted.issue();
          if (!issued || !issued.isCurrent()) return await admitted.cancelBeforeIssue() ? {kind: "not-started"} : {kind: "unconfirmed"};
          const policy = host(getPolicy()), input = e.request.input, scope = e.target.scope;
          if (systemOperationDigest(policy) !== input.hostPolicyDigest) return {kind: "unconfirmed"};
          const permitted = async (owner: Attempts["documents"]) => current() &&
            systemOperationDigest(host(getPolicy())) === input.hostPolicyDigest && await authorize(owner, e) === true && current();
          const allowed = async (owner: Attempts["documents"]) => {
            let open = true, pending = 0, invalid = false;
            const observed = new Map<string, HeadlessSystemResourceReference>(), resources = [...input.resources, ...(input.relatedRelease?.resources ?? [])];
            const active = () => open && !invalid && current();
            const policy = async () => active() && await permitted(owner) && active();
            try {
              if (!await policy()) return false;
              const reader = getInputs(owner, e, (workspaceId, raw) => {
                pending++;
                const task = (async () => {
                try {
                  const resource = readHeadlessSystemResourceReference(copy(raw)), key = headlessSystemBuildResourceKey(resource);
                  if (workspaceId !== scope.workspaceId || pending > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT ||
                      !resources.some(expected => isDeepStrictEqual(resource, expected)) || !await policy()) fail();
                  freeze(resource); await authorizeResource(owner, e, workspaceId, resource);
                  if (!await policy()) fail(); observed.set(key, resource);
                } catch {invalid = true; fail();} finally {pending--;}
                })(); void task.catch(() => {}); return task;
              });
              if (types.isPromise(reader)) {void Promise.prototype.then.call(reader, undefined, () => {}); fail();}
              const execute = method<ReturnType<HeadlessSystemOperationExecutionOptions["getInputs"]>["execute"]>(reader, "execute"),
                authority: HeadlessSystemLifecycleAuthority = {hostIncarnationId: e.target.hostIncarnationId, clientId: scope.registeredClientId,
                  context: {organizationId: scope.organizationId, workspaceId: scope.workspaceId, principalId: scope.principalId}, isCurrent: active, stillAllowed: policy};
              freeze(authority);
              for (const selected of [input, ...(input.relatedRelease ? [input.relatedRelease] : [])]) {
                const systemId = "lifecycle" in selected ? selected.lifecycle.systemId : selected.systemId,
                  revisionId = "lifecycle" in selected ? selected.lifecycle.revisionId : selected.revisionId;
                const activeSource = async () => {
                  const partition = owner.forOrganization(scope.organizationId),
                    record = await createStructuredSystemBuilderRepository(partition).readRecord(scope.workspaceId, systemId),
                    release = await createStructuredSystemBuildRepository(partition).readRelease(scope.workspaceId, selected.releaseId);
                  if (!record || record.systemId !== systemId || record.targetWorkspaceId !== scope.workspaceId || !isSystemBuilderStatus(record.status) || record.status === "archived" ||
                      !release || release.targetWorkspaceId !== scope.workspaceId || release.systemId !== systemId || release.systemRevisionId !== revisionId ||
                      release.lockDigest !== selected.lockDigest || release.releaseDigest !== selected.releaseDigest) fail();
                };
                await activeSource();
                const query: HeadlessSystemLifecycleInputsRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.lifecycle-inputs",
                  input: {hostIncarnationId: e.target.hostIncarnationId, workspaceId: scope.workspaceId, selection: {kind: "release", releaseId: selected.releaseId}}}; freeze(query);
                const reply = readStrictPassiveRecord(copy(await execute(query, authority)), ["ok", "value", "code"]);
                if (reply.ok !== true || !await policy() || pending) fail();
                readStrictPassiveRecord(reply, ["ok", "value"]);
                const source = readHeadlessSystemLifecycleInputs(reply.value, query);
                if (source.kind !== "release" || source.releaseDigest !== selected.releaseDigest || source.lockDigest !== selected.lockDigest ||
                    source.systemId !== ("lifecycle" in selected ? selected.lifecycle.systemId : selected.systemId) ||
                    source.revisionId !== ("lifecycle" in selected ? selected.lifecycle.revisionId : selected.revisionId) ||
                    !isDeepStrictEqual(source.resources, selected.resources) ||
                    source.resources.some(resource => !isDeepStrictEqual(observed.get(headlessSystemBuildResourceKey(resource)), resource))) fail();
                await activeSource();
              }
              return await policy();
            } catch {return false;} finally {open = false;}
          };
          const context = await transaction(async owner => {
            if (!await allowed(owner)) fail();
            const context = await composeHeadlessSystemOperationContext({organizationId: scope.organizationId,
              deployments: createStructuredSystemDeploymentRepository(owner.forOrganization(scope.organizationId))})
              .read({workspaceId: scope.workspaceId, releaseId: input.releaseId, action: input.action, hostTargetId: policy.hostTargetId,
                deploymentProfile: policy.deploymentProfile, installationPolicy: policy.installationPolicy}, () => allowed(owner));
            if (systemOperationDigest(context) !== input.operationContextDigest || !await allowed(owner)) fail(); return context;
          }, () => {if (!current()) fail();});
          const deploymentId = `headless.operation.${issued.attemptId}`, runId = `headless.run.${issued.attemptId}`,
            instanceId = normalizeSystemRuntimeInstanceId(`headless.runtime.${issued.attemptId}`),
            deployments = new Set([deploymentId, context.current?.deploymentId, context.affectedReleaseId ? context.previous?.deploymentId : undefined].filter(Boolean)),
            instances = new Set([instanceId, context.current?.runtimeInstanceId, context.affectedReleaseId ? context.previous?.runtimeInstanceId : undefined].filter(Boolean)),
            runs = new Set([runId, context.activeRun?.runId].filter(Boolean));
          const custody = await createHeadlessSystemOperationCustody({documents, effect: e, attemptId: issued.attemptId, hostTargetId: policy.hostTargetId,
            authorize: allowed, isCurrent: current, mayWrite(namespace, key, raw) {
              const row = raw as {organizationId?: unknown; workspaceId?: unknown; deploymentId?: string; runtimeInstanceId?: string; runId?: string; auditId?: string; releaseId?: string; hostTargetId?: string};
              if (!row || row.organizationId !== scope.organizationId || row.workspaceId !== scope.workspaceId) return false;
              const prefix = `${scope.organizationId}/${scope.workspaceId}/`;
              switch (namespace) {
                case "system-deployment/deployments": return deployments.has(row.deploymentId) && key === prefix + row.deploymentId;
                case "system-deployment/current-deployments": return row.releaseId === input.releaseId && row.hostTargetId === policy.hostTargetId &&
                  deployments.has(row.deploymentId) && key === `${prefix}${input.releaseId}/${policy.hostTargetId}`;
                case "system-deployment/runs": return deployments.has(row.deploymentId) && typeof row.runId === "string" && runs.has(row.runId) && key === prefix + row.runId;
                case "system-runtime-instance/instances": return instances.has(row.runtimeInstanceId) && key === prefix + row.runtimeInstanceId;
                case "system-runtime-instance/by-deployment": return deployments.has(row.deploymentId) && instances.has(row.runtimeInstanceId) && key === prefix + row.deploymentId;
                case "system-deployment/audit": return deployments.has(row.deploymentId) && typeof row.auditId === "string" && row.auditId.startsWith(`operation.${issued.attemptId}.`);
                default: return false;
              }
            }});
          const repository = createStructuredSystemDeploymentRepository(custody.metadata), runtimeInstanceRepository = createStructuredSystemRuntimeInstanceRepository(custody.metadata);
          // Recheck the exact approved pre-state after the logical lease is held.
          const after = await composeHeadlessSystemOperationContext({organizationId: scope.organizationId, deployments: repository})
            .read({workspaceId: scope.workspaceId, releaseId: input.releaseId, action: input.action, hostTargetId: policy.hostTargetId,
              deploymentProfile: policy.deploymentProfile, installationPolicy: policy.installationPolicy}, async () => current());
          if (systemOperationDigest(after) !== input.operationContextDigest) return {kind: "unconfirmed"};
          const scoped = documents.forOrganization(scope.organizationId), originalBuilds = createStructuredSystemBuildRepository(scoped),
            originalSystems = createStructuredSystemBuilderRepository(scoped);
          const builds = {...originalBuilds, readRelease: (...args: Parameters<typeof originalBuilds.readRelease>) => custody.read(async owner => {
            const release = await createStructuredSystemBuildRepository(owner.forOrganization(scope.organizationId)).readRelease(...args),
              selected = args[1] === input.releaseId ? input : input.relatedRelease?.releaseId === args[1] ? input.relatedRelease : undefined;
            if (args[0] !== scope.workspaceId || !selected || !release || release.releaseDigest !== selected.releaseDigest || release.lockDigest !== selected.lockDigest) fail(); return release;
          })};
          const systems = {...originalSystems, readRecord: (...args: Parameters<typeof originalSystems.readRecord>) => custody.read(owner =>
            createStructuredSystemBuilderRepository(owner.forOrganization(scope.organizationId)).readRecord(...args))};
          const originalRuntime = async <K extends SystemDeploymentRuntimeOperation>(operation: K,
            ...args: Parameters<SystemDeploymentRuntimePort[K]>): Promise<Awaited<ReturnType<SystemDeploymentRuntimePort[K]>>> => {
            if (!originalCapture) return Reflect.apply(runtime[operation], runtime, args);
            const invocation = runtime.prepareOriginalSystemRuntimeInvocation?.(operation, ...args);
            if (!invocation || !originalCapture.retain(invocation)) {originalCapture.uncertain(); fail();}
            try {
              const invoke = originalModelMethod(invocation, "invoke"); if (!invoke) fail();
              const pending: unknown = Reflect.apply(invoke, invocation, []);
              if (Object.getOwnPropertyDescriptor(pending, "then")) fail();
              const observed = observeOriginalHeadlessPromise(pending,
                value => ({ok: true as const, value: copy(value)}), () => ({ok: false as const}));
              if (!observed) fail();
              const result = await observed as {ok: true; value: Awaited<ReturnType<SystemDeploymentRuntimePort[K]>>} | {ok: false};
              if (!result.ok) fail(); return result.value;
            } catch {originalCapture.uncertain(); fail();}
          };
          const guardedRuntime: SystemDeploymentRuntimePort = {
            inspect: value => custody.effect("runtime.inspect", () => originalRuntime("inspect", value)),
            activate: value => custody.effect("runtime.activate", () => originalRuntime("activate", value)),
            deactivate: value => custody.effect("runtime.deactivate", () => originalRuntime("deactivate", value)),
            health: value => custody.effect("runtime.health", () => originalRuntime("health", value)),
            start: (deployment, run) => custody.effect("runtime.start", () => originalRuntime("start", deployment, run)),
            cancel: (deployment, run) => custody.effect("runtime.cancel", () => originalRuntime("cancel", deployment, run)),
            supportsRuntimeProfile: value => {
              const answer: unknown = runtime.supportsRuntimeProfile(value);
              if (types.isPromise(answer)) void Promise.prototype.then.call(answer, undefined, () => {});
              if (typeof answer !== "boolean") fail(); return answer;
            },
          };
          const databases: SystemRuntimeDatabaseLifecyclePort = {
            provision: value => custody.effect("database.provision", () => database.provision(value)),
            open: value => custody.effect("database.open", () => database.open(value)),
            migrate: value => custody.effect("database.migrate", () => database.migrate(value)),
            close: value => custody.effect("database.close", () => database.close(value)),
            retain: value => custody.effect("database.retain", () => database.retain(value)),
            async createBackup() {fail();}, async restoreBackup() {fail();}, async deleteRetained() {fail();},
          };
          let audit = 0;
          const runtimeInstances = new SystemRuntimeInstanceLifecycleService({repository: runtimeInstanceRepository, databases}),
            dependencies = {repository, builds, artifacts: {async putImmutable(): Promise<never> {fail();}, async readVerified<T>(...args: Parameters<SystemBuildArtifactPort["readVerified"]>) {
              return custody.effect("artifacts.readVerified", () => readVerified<T>(...args));
            }}, runtime: guardedRuntime, runtimeInstances, runtimeInstanceRepository,
              revocations: {listRevokedImplementationReleaseIds: (...args: Parameters<typeof revocations>) => custody.effect("revocations.list", () => revocations(...args))},
              compatibility: new SystemDeploymentCompatibilityService(guardedRuntime), policy: new SystemDeploymentPolicyService(), platformPolicy: policy.installationPolicy,
              generateAuditId: () => {if (++audit > 16) fail(); return `operation.${issued.attemptId}.${audit}`;}, generateRuntimeInstanceId: () => instanceId};
          const original = {repository, runtimeInstances: runtimeInstanceRepository, builds, systems, host: policy,
            install: new InstallSystemDeploymentUseCase(dependencies), activate: new ActivateSystemDeploymentUseCase(dependencies),
            deactivate: new DeactivateSystemDeploymentUseCase(dependencies), uninstall: new UninstallSystemDeploymentUseCase(dependencies),
            start: new StartSystemDeploymentRunUseCase(dependencies), stop: new CancelSystemDeploymentRunUseCase(dependencies),
            ...(bindings ? {resolveReleaseBindings: (deployment: SystemDeployment) => custody.effect("runtime.bindings", () => bindings(deployment))} : {}),
            generateDeploymentId: () => deploymentId, generateRunId: () => runId};
          const command = {organizationId: scope.organizationId, workspaceId: scope.workspaceId, actorId: scope.principalId,
            releaseId: input.releaseId, action: input.action, expectedRevision: input.expectedRevision};
          if (!issued.isCurrent()) return {kind: "unconfirmed"};
          const result = await new InvokeSystemPublishedLifecycleUseCase(original).execute(command), outcome = result.ok ? "succeeded" as const : "failed" as const,
            observed = result.ok ? result : await new ReadSystemPublishedLifecycleUseCase(original).execute(command);
          if (!observed.ok || !current()) return {kind: "unconfirmed"};
          const projection = observed.value, reference = readHeadlessSystemOperationReference({workspaceId: scope.workspaceId, releaseId: input.releaseId,
            action: input.action, operationContextDigest: input.operationContextDigest, observation: "at-operation-completion", windowAuthority: "not-granted",
            lifecycle: {...input.lifecycle, state: projection.state, revision: projection.revision, eligibleActions: projection.eligibleActions,
              health: projection.health, ...(projection.runtimeKind ? {runtimeKind: projection.runtimeKind} : {})}}, e.request);
          const proof = await custody.complete(reference, outcome), recorded = await issued.record(proof);
          return recorded && current() ? {kind: "completed", outcome, reference: recorded} : {kind: "unconfirmed"};
        } catch {return {kind: admissionStarted && live && current() ? "unconfirmed" : "denied"};}
      };
      const job = run(); jobs.add(job); try {return await job;} finally {jobs.delete(job);}
    },
  });
}
