import express from "express";
import {installContextPortfolioFetch} from "./context-portfolio-egress";
import path from "node:path";
import childProcesses from "node:child_process";
import {syncBuiltinESMExports} from "node:module";
import { lstat, realpath } from "node:fs/promises";
import { createServer, createServerListener } from "../../../../apps/server/src/createServer";
import { openPostgresDatabase, resolvePostgresPoolConfig } from "../../../../modules/adapters/persistence/postgres";
import { createControlledRuntimeEnvironmentPreparer } from "./controlled-runtime-preparation.mjs";
import { openManagedReferenceListener, observeHeadlessDatasetQualification } from "./managed-reference-lifecycle.mjs";
import {RuntimeCapabilityGuardService} from "../../../../modules/application/services/runtime/runtime-capability-guard.service";
import {PrepareTrainingDatasetFromArtifactsUseCase} from "../../../../modules/application/use-cases/prepare-training-dataset-from-artifacts.use-case";
import {createManagedPostgresSystemRuntimeDatabaseAdapter, createFilesystemSystemRuntimePostgresCredentialStore} from "../../../../modules/adapters/persistence/system-runtime";
import {takeManagedSystemQualificationConfiguration} from "./managed-system-runtime-configuration";
import {createManagedSystemReadObserver} from "./managed-system-read-observation";
import {ReadSystemWindowContentsUseCase} from "../../../../modules/application/use-cases/system-builder/read-system-window-contents.use-case";
import {ReadSystemWindowEvidenceContentsUseCase} from "../../../../modules/application/use-cases/system-builder/read-system-window-evidence-contents.use-case";
import {AuthorizeWorkspaceOperationService} from "../../../../modules/application/services/security/authorize-workspace-operation.service";
import {receiveManagedAssistantFixtureSelection, composeManagedAssistantQualificationFetch,
  observeManagedAssistantOperation, type ManagedAssistantObservationStage} from "./managed-assistant-workflow-profile";
import {HeadlessSystemAuthoringUseCase} from "../../../../modules/application/use-cases/system-builder/headless-system-authoring.use-case";
import {InvokeSystemPublishedLifecycleUseCase} from "../../../../modules/application/use-cases/system-deployment/system-published-lifecycle.use-cases";
import {installAssistantWorkflowLoopback, type AssistantWorkflowLoopbackGlobal} from "./assistant-workflow-protocol";
import {captureManagedImageServerProfile} from "./headless-managed-image-profile";
import {readImageHostDeclaration} from "./headless-image-host-profile";
import {createManagedImageProcessObserver} from "./managed-image-native-observation";
import {readManagedImageSnapshotRequest} from "./managed-image-host-lifecycle";
import {composeManagedTrainingQualificationFetch, observeManagedTrainingController, readManagedTrainingRuntimeSelection}
  from "./managed-training-portfolio-controller";

// Separate measured composition: real PostgreSQL, RLS, OIDC and verified TLS.
// No in-memory persistence or identity-verifier substitutions are admitted.
async function main() {
  const training = readManagedTrainingRuntimeSelection(path.resolve(process.cwd()), process.env);
  let restoreTrainingObservation: (() => void) | undefined;
  if (training) {
    const controller = path.join(training.workerRoot, "native", "windows_original_worker_launch.py");
    if (process.platform !== "win32" || !process.connected || typeof process.send !== "function")
      throw new Error("The private Managed training fixture is unavailable.");
    for (const file of [training.python, controller]) {
      const row = await lstat(file);
      if (!row.isFile() || row.isSymbolicLink() || row.nlink !== 1 || await realpath(file) !== file)
        throw new Error("The private Managed training fixture is unavailable.");
    }
    const original = childProcesses.spawn;
    const wrapped = observeManagedTrainingController(original, training, event => {process.send?.(event, () => {});});
    const previousFetch = globalThis.fetch;
    const localFetch = composeManagedTrainingQualificationFetch(process.env.AI_SYSTEM_BUILDER_OIDC_JWKS_URI,
      training.runtimeBase, previousFetch.bind(globalThis));
    childProcesses.spawn = wrapped;
    syncBuiltinESMExports();
    globalThis.fetch = localFetch;
    restoreTrainingObservation = () => {
      if (childProcesses.spawn !== wrapped || globalThis.fetch !== localFetch) throw new Error("Original training observation changed.");
      childProcesses.spawn = original;
      syncBuiltinESMExports();
      globalThis.fetch = previousFetch;
    };
  }
  let imageObservation:ReturnType<typeof createManagedImageProcessObserver>|undefined;
  let imageProfile:ReturnType<typeof captureManagedImageServerProfile>;
  let restoreImageObservation:(()=>void)|undefined;
  const imageFlag=process.env.MANAGED_REFERENCE_IMAGE_WORKFLOW;
  if(imageFlag!==undefined&&imageFlag!=="0"&&imageFlag!=="1")throw new Error("The private image fixture is unavailable.");
  if(imageFlag==="1"){
    if(process.env.NODE_ENV!=="test"||!process.connected||typeof process.send!=="function"||
      ["MANAGED_REFERENCE_ASSISTANT_WORKFLOW","MANAGED_REFERENCE_SYSTEM_WORKFLOW","MANAGED_REFERENCE_PROVIDED_DATASETS"].some(key=>process.env[key]==="1"))throw new Error("The private image fixture is unavailable.");
    const root=path.resolve(process.cwd());
    imageProfile=captureManagedImageServerProfile(root,process.env,await readImageHostDeclaration(root));
    if(!imageProfile||process.env.DEPLOYMENT_SHAPE!=="campus-server"||process.env.AI_SYSTEM_BUILDER_SECURITY_MODE!=="oidc-bearer"||
      process.env.AI_SYSTEM_BUILDER_DEDICATED_ORGANIZATION_ID!==`qualification.${imageProfile.fixture.runId}`)throw new Error("The private image fixture is unavailable.");
    imageObservation=createManagedImageProcessObserver({python:process.env.COMFYUI_PYTHON_COMMAND!,installRoot:imageProfile.comfyRoot,
      runId:imageProfile.fixture.runId,sourceRevision:imageProfile.fixture.sourceRevision});
    const original=childProcesses.spawn,wrapped=imageObservation.wrapSpawn(original);
    childProcesses.spawn=wrapped;syncBuiltinESMExports();
    restoreImageObservation=()=>{if(childProcesses.spawn!==wrapped)throw new Error("Original image observation changed.");childProcesses.spawn=original;syncBuiltinESMExports();};
  }
  const assistantFixture = process.env.MANAGED_REFERENCE_ASSISTANT_WORKFLOW === "1";
  let observeSystemPortfolioEgress: (() => boolean) | undefined;
  if (process.env.MANAGED_REFERENCE_SYSTEM_PORTFOLIO === "1") {
    if (process.env.NODE_ENV !== "test" || !process.connected || typeof process.send !== "function" ||
        process.env.MANAGED_REFERENCE_SYSTEM_WORKFLOW !== "1" || training || imageProfile || assistantFixture)
      throw new Error("The private Asset qualification parent is unavailable.");
    let unexpectedRequest = false;
    const guardedFetch = composeManagedAssistantQualificationFetch(process.env.AI_SYSTEM_BUILDER_OIDC_JWKS_URI,
      globalThis.fetch.bind(globalThis), async () => {
        unexpectedRequest = true;
        throw new Error("Asset qualification allows no provider requests.");
      });
    globalThis.fetch = guardedFetch;
    observeSystemPortfolioEgress = () => globalThis.fetch === guardedFetch && !unexpectedRequest;
  }
  let observeContextPortfolioEgress: (() => boolean) | undefined;
  if (process.env.MANAGED_REFERENCE_CONTEXT_PORTFOLIO === "1") {
    if (process.env.NODE_ENV !== "test" || !process.connected || typeof process.send !== "function" ||
        process.env.MANAGED_REFERENCE_PROVIDED_DATASETS !== "1" || process.env.MANAGED_REFERENCE_SYSTEM_WORKFLOW === "1" ||
        observeSystemPortfolioEgress || training || imageProfile || assistantFixture)
      throw new Error("The private Context qualification parent is unavailable.");
    const witness = installContextPortfolioFetch(undefined, {
      host: "managed", runtimeBase: process.env.PYTHON_RUNTIME_BASE_URL!,
      jwksAddress: process.env.AI_SYSTEM_BUILDER_OIDC_JWKS_URI!,
    });
    observeContextPortfolioEgress = witness.verify;
  }
  const reportAssistant = (stage: ManagedAssistantObservationStage) => {
    if (!assistantFixture || !process.connected) return;
    try {process.send?.({type: "assistant-workflow-observation", stage}, () => {});} catch { /* Advisory. */ }
  };
  if (assistantFixture) {
    if (process.env.NODE_ENV !== "test" || !process.connected || typeof process.send !== "function")
      throw new Error("The private assistant qualification parent is unavailable.");
    const selection = await receiveManagedAssistantFixtureSelection({
      once(event, listener) {return process.once(event, listener);},
      removeListener(event, listener) {return process.removeListener(event, listener);},
      send(message, done) {return process.send!(message, done);},
    });
    const originalFetch = globalThis.fetch.bind(globalThis);
    installAssistantWorkflowLoopback(undefined, selection);
    globalThis.fetch = composeManagedAssistantQualificationFetch(process.env.AI_SYSTEM_BUILDER_OIDC_JWKS_URI, originalFetch, globalThis.fetch);
    const authoring = HeadlessSystemAuthoringUseCase.prototype;
    authoring.execute = observeManagedAssistantOperation("edit", authoring.execute, reportAssistant);
    const lifecycle = InvokeSystemPublishedLifecycleUseCase.prototype;
    lifecycle.execute = observeManagedAssistantOperation("install", lifecycle.execute, reportAssistant);
    process.on("uncaughtExceptionMonitor", (_error, origin) => reportAssistant(origin));
    process.send({type: "assistant-workflow-installed"});
  }
  const systemConfiguration = takeManagedSystemQualificationConfiguration(process.env);
  if (systemConfiguration) {
    const observer = createManagedSystemReadObserver(value => {process.send?.(value, () => {});});
    const systems = ReadSystemWindowContentsUseCase.prototype, evidence = ReadSystemWindowEvidenceContentsUseCase.prototype;
    systems.execute = observer.read("system", systems.execute);
    evidence.execute = observer.read("evidence", evidence.execute);
    const policy = AuthorizeWorkspaceOperationService.prototype;
    policy.authorizeWorkspaceOperation = observer.policy(policy.authorizeWorkspaceOperation);
  }
  const provided = process.env.MANAGED_REFERENCE_PROVIDED_DATASETS === "1";
  if (provided) {
    const worker = path.resolve("out/ai-system-builder-win32-x64/resources/worker");
    const python = process.env.PYTHON_RUNTIME_COMMAND ?? "";
    if (process.env.NODE_ENV !== "test" || !path.isAbsolute(python) || !/[\\/]python(?:\.exe)?$/i.test(python) ||
        process.env.PYTHON_RUNTIME_ARGS !== "-u ../../../../dev-tools/scripts/qualification/visual-composer/headless-dataset-runtime-worker.py" ||
        process.env.PYTHON_RUNTIME_WORKER_DIR !== worker || await realpath(worker) !== worker ||
        ["AISB_HEADLESS_DATASET_QUALIFICATION", "HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "PIP_NO_INDEX"].some(key => process.env[key] !== "1"))
      throw new Error("The fixed offline production-dataset composition is required.");
    const report = (stage: string) => {process.send?.({type: "headless-dataset-observation", stage}, () => {});};
    const guards = RuntimeCapabilityGuardService.prototype;
    const originalGuard = guards.requireCapabilityReady;
    const observedGuard = observeHeadlessDatasetQualification(originalGuard, "readiness", report);
    guards.requireCapabilityReady = function(...args) {
      return args[0] === "dataset-preparation" ? observedGuard.apply(this, args) : originalGuard.apply(this, args);
    };
    const dataset = PrepareTrainingDatasetFromArtifactsUseCase.prototype;
    dataset.startAdmittedLocalProvidedDataset = observeHeadlessDatasetQualification(dataset.startAdmittedLocalProvidedDataset, "owner", report);
  }
  const owned = await openManagedReferenceListener({
    openDatabase:()=>openPostgresDatabase({config: resolvePostgresPoolConfig(process.env), migrate:false}),
    prepareEnvironment:()=>training
      ? async () => {throw new Error("The installed-only training fixture cannot prepare another runtime.");}
      : provided ? undefined : createControlledRuntimeEnvironmentPreparer({repoRoot:process.cwd(),runRoot:process.env.SERVER_RUNTIME_ROOT!,environment:process.env}),
    async createHost(database:Awaited<ReturnType<typeof openPostgresDatabase>>,preparer:ReturnType<typeof createControlledRuntimeEnvironmentPreparer> | undefined) {
      const serveBrowser = process.env.MANAGED_REFERENCE_SERVE_BUILT_BROWSER === "1";
      const directory = path.resolve("apps/thin-client/dist");
      if (serveBrowser) {
        const index = path.join(directory, "index.html");
        if (process.env.NODE_ENV !== "test" || !/^https:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(process.env.AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_ORIGIN ?? "") ||
            await realpath(directory) !== directory || await realpath(index) !== index || !(await lstat(index)).isFile())
          throw new Error("The managed browser test requires its exact built thin client and local test origin.");
      }
      const host = await createServer({env:process.env,postgresDatabase:database,
        ...(imageProfile ? {controlledImageEngineInstallation:Object.freeze({installRoot:imageProfile.comfyRoot})} : {}),
        ...(systemConfiguration ? {runtimeDatabases: createManagedPostgresSystemRuntimeDatabaseAdapter({
          provisioningConfig: resolvePostgresPoolConfig({DATABASE_URL: systemConfiguration.provisioningUrl, POSTGRES_SSL_MODE: "disable"}),
          credentials: createFilesystemSystemRuntimePostgresCredentialStore(systemConfiguration.credentialRoot),
          maximumOpenDatabases: 2, runtimePoolMaximum: 1,
        })} : {}),
        ...(preparer ? {pythonRuntimeEnvironmentPreparer:preparer} : {})});
      if (serveBrowser) {
        host.app.use("/assets", express.static(path.join(directory, "assets"), {dotfiles:"deny", index:false, redirect:false}));
        const browserPaths = imageProfile ? ["/", "/systems", "/artifacts"] : ["/", "/systems"];
        host.app.get(browserPaths, (_request, response) => response.sendFile("index.html", {root: directory}));
      }
      return host;
    },
    createListener:createServerListener,
  });
  process.send?.({type: "ready"});
  let closing = false;
  async function close() {
    if (closing) return; closing = true;
    reportAssistant("close-entered");
    try {await owned.close();}
    catch (error) {reportAssistant("close-threw"); throw error;}
    reportAssistant("close-returned");
    restoreTrainingObservation?.();
    restoreImageObservation?.();
    if (assistantFixture) (globalThis as AssistantWorkflowLoopbackGlobal).__aisbAssistantLoopbackQualification?.close();
    if (observeSystemPortfolioEgress) process.send?.({type: "system-portfolio-egress-final", noProviderRequests: observeSystemPortfolioEgress()});
    if (observeContextPortfolioEgress) process.send?.({type: "context-portfolio-egress-final", noProviderRequests: observeContextPortfolioEgress()});
    process.send?.({type: "closed"}, () => process.disconnect?.());
  }
  process.on("message", message => {
    if ((message as {type?: string})?.type === "shutdown") {void close();return;}
    if(!imageObservation||!imageProfile||closing)return;
    let nonce:string;
    try{nonce=readManagedImageSnapshotRequest(message,imageProfile.fixture.runId,imageProfile.fixture.sourceRevision);}catch{return;}
    try{process.send?.({type:"managed-image-native-snapshot-result",nonce,ok:true,observation:imageObservation.snapshot()},()=>{});}
    catch{process.send?.({type:"managed-image-native-snapshot-result",nonce,ok:false},()=>{});}
  });
  process.once("SIGINT", () => void close()); process.once("SIGTERM", () => void close());
}
void main().catch(() => {process.send?.({type: "failed"}); process.exitCode = 1; process.disconnect?.();});
