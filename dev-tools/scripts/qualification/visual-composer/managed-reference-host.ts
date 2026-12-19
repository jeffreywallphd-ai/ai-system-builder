import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID, X509Certificate } from "node:crypto";
import { execFileSync, fork, spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, realpath, lstat, readdir, writeFile } from "node:fs/promises";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import pg from "pg";
import { createLocalCaTlsCertificateProvider } from "../../../../modules/adapters/security/tls/createLocalCaTlsCertificateProvider";
import { createFilesystemTlsCertificateStore } from "../../../../modules/adapters/security/tls/createFilesystemTlsCertificateStore";
import { openPostgresDatabase, resolvePostgresPoolConfig } from "../../../../modules/adapters/persistence/postgres";
import { createStructuredOrganizationRepositories, provisionOrganizationMembership } from "../../../../modules/adapters/persistence/organization";
import { createInternalPrincipalId } from "../../../../modules/adapters/security/oidc/createOidcBearerTokenVerifierAdapter";
import { createOrganizationId } from "../../../../modules/contracts/organization";
import { readAssetSystemSourceIdentity, assertAssetSystemSourceIdentity } from "../asset-system-source-identity.mjs";
import { stopVisualComposerOwnedProcess } from "./visual-composer-owned-process.mjs";
import { seedReferenceBrowseFixture } from "./reference-browse-fixture";
import { createWorkspaceId } from "../../../../modules/contracts/workspace";
import { createLocalWorkspaceRepository } from "../../../../modules/adapters/persistence/workspace";
import { createLocalModelRegistryAdapter } from "../../../../modules/adapters/persistence/model";
import { CONTEXT_FIXTURE_MODEL, CONTEXT_FIXTURE_MODEL_RECORD, installManagedContextFixtureModel,
  verifyManagedContextFixtureModel } from "./headless-context-fixture";
import { assertIsolatedPostgresInspection, assertOwnedWorkerObservation, assertOwnedDatasetWorkerIdentity, closeOwnedManagedServer } from "./managed-reference-lifecycle.mjs";
import {createManagedReferenceHttpFailure} from "./managed-reference-http-error";
import {readManagedSystemReadObservation, type ManagedSystemReadObservation} from "./managed-system-read-observation";
import {readManagedAssistantObservation, type ManagedAssistantObservationStage} from "./managed-assistant-workflow-profile";
import {trackManagedTrainingController} from "./managed-training-portfolio-controller";
import {ownFreshTrainingDirectory} from "./owned-training-profile-directory";
import {takeManagedTrainingAdmission, type startAdmittedTrainingPortfolio} from "../headless-model-hosts/training-portfolio-admission.mjs";
import {installManagedPretrainedSystemInput, type ManagedPretrainedShutdownProof} from "./managed-pretrained-system-fixture";
import {PRETRAINED_SYSTEM_MODEL_ID, PRETRAINED_SYSTEM_MODEL_RECORD} from "./headless-pretrained-system-fixture";
import {readManagedAssistantFixtureSelection} from "./managed-assistant-workflow-profile";
import type {AssistantWorkflowLoopbackSelection} from "./assistant-workflow-protocol";
import {managedImageWorkflowEnabled,prepareManagedImageInputs,managedImageRuntimeEnvironment,type ManagedImageProfile} from "./headless-managed-image-profile";
import {allocateManagedImageRun,managedImageFailureFacts} from "./managed-image-host-lifecycle";

const IMAGE = "postgres@sha256:9a8afca54e7861fd90fab5fdf4c42477a6b1cb7d293595148e674e0a3181de15";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

/** Cooperative build-freshness check for the exact provided-data entry/mapper.
 * This is not a native filesystem fence or a complete package inventory. */
export async function assertCurrentProvidedDatasetWorker(root: string) {
  return assertCurrentPackagedWorkerFiles(root, ["main.py", "tasks/prepare_training_dataset.py"]);
}

export async function assertCurrentContextWorker(root: string) {
  return assertCurrentPackagedWorkerFiles(root, ["main.py", "models.py", "tasks/context_generation.py",
    "tasks/context_artifact_operation.py", "tasks/local_text_generation.py"]);
}

async function assertCurrentPackagedWorkerFiles(root: string, names: readonly string[]) {
  assert.equal(await realpath(root), root);
  for (const name of names) {
    const source = path.join(root, "modules/adapters/runtime/python/worker", name);
    const packaged = path.join(root, "out/ai-system-builder-win32-x64/resources/worker", name);
    const read = async (file: string) => {
      const before = await lstat(file);
      assert.ok(before.isFile() && !before.isSymbolicLink() && before.nlink === 1 && before.size > 0 && before.size <= 1024 * 1024);
      assert.equal(await realpath(file), file);
      const bytes = await readFile(file), after = await lstat(file);
      assert.equal(bytes.length, before.size);
      assert.deepEqual([after.dev, after.ino, after.size, after.mtimeMs], [before.dev, before.ino, before.size, before.mtimeMs]);
      return createHash("sha256").update(bytes).digest("hex");
    };
      assert.equal(await read(packaged), await read(source), "Rebuild the packaged worker before qualification.");
  }
}

export async function ownedInput(root: string, relative: string, pattern: RegExp) {
  assert.match(relative, pattern);
  const target = path.resolve(root, relative);
  for (let current = target; current !== root; current = path.dirname(current)) {
    assert.notEqual(path.dirname(current), current);
    const stat = await lstat(current);
    assert.ok(!stat.isSymbolicLink());
    assert.equal(await realpath(current), current);
  }
  assert.ok((await lstat(target)).isFile());
  assert.ok((await lstat(target)).size <= 64 * 1024);
  return target;
}

async function unusedPort() {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
  const address = server.address(); assert.ok(address && typeof address !== "string");
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  assert.ok(address.port >= 1024);
  return address.port;
}

async function interruptOwnedDeliveryProcess(child: ChildProcess, allowExited = false) {
  if (allowExited && (child.exitCode !== null || child.signalCode !== null)) return;
  assert.ok(child.pid && child.exitCode === null && child.signalCode === null);
  // Only saved-state HTTP is exercised on these server processes. The fixture
  // never dispatches model or runtime work that could start a descendant.
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("The delivery worker did not exit after interruption.")), 5_000);
    function finish(error?: Error) {
      clearTimeout(timer);
      child.removeListener("exit", onExit);
      child.removeListener("error", onError);
      if (error) reject(error);
      else resolve();
    }
    const onExit = (_code: number | null, signal: NodeJS.Signals | null) =>
      finish(signal === "SIGKILL" ? undefined : new Error("The owned worker was not interrupted."));
    const onError = () => finish(new Error("The owned worker could not be interrupted."));
    child.once("exit", onExit);
    child.once("error", onError);
    if (!child.kill("SIGKILL")) onError();
  });
}

/** Fresh local fixture credential only. The fixed System journey is bounded at
 * 900 seconds; ordinary fixture credentials retain their original600 seconds.
 * No existing credential, production policy or response deadline is extended. */
export async function issueManagedReferenceAccessToken(input: {
  readonly clientId: string; readonly keyId: string; readonly issuer: string; readonly subject: string;
  readonly privateKey: Parameters<SignJWT["sign"]>[0]; readonly systemWorkflow?: boolean; readonly now?: () => number;
}) {
  assert.ok(input.systemWorkflow === undefined || input.systemWorkflow === false || input.systemWorkflow === true);
  const milliseconds = (input.now ?? Date.now)();
  assert.ok(Number.isSafeInteger(milliseconds) && milliseconds >= 1000);
  const issuedAt = Math.floor(milliseconds / 1000), lifetime = input.systemWorkflow === true ? 1200 : 600,
    expiresAt = issuedAt + lifetime;
  assert.ok(Number.isSafeInteger(expiresAt));
  const token = await new SignJWT({client_id: input.clientId}).setProtectedHeader({alg: "RS256", kid: input.keyId, typ: "at+jwt"})
    .setIssuer(input.issuer).setSubject(input.subject).setAudience("aisb-controlled-qualification")
    .setIssuedAt(issuedAt).setExpirationTime(expiresAt).sign(input.privateKey);
  return {token, timing: Object.freeze({issued_at_unix_seconds: issuedAt, expires_at_unix_seconds: expiresAt, lifetime_seconds: lifetime})};
}

/** Private test opt-in. The normal host and Context/provided-data fixtures keep
 * their original configuration and never acquire this installed input. */
export function managedPretrainedSystemEnabled(options: {readonly headlessPretrainedSystem?: boolean;
  readonly headlessSystemWorkflow?: boolean; readonly headlessContext?: boolean; readonly headlessProvidedDatasets?: boolean}) {
  assert.ok(options.headlessPretrainedSystem === undefined || typeof options.headlessPretrainedSystem === "boolean");
  if (options.headlessPretrainedSystem === true)
    assert.ok(options.headlessSystemWorkflow === true && !options.headlessContext && !options.headlessProvidedDatasets);
  return options.headlessPretrainedSystem === true;
}

export function managedReferenceRequestTimeout(coldCatalog: boolean, relative: string, method: string, authenticated: boolean) {
  return coldCatalog && authenticated && method === "GET" && relative.startsWith("/api/asset-implementations/releases?") ? 30_000 : 10_000;
}

export async function startManagedReferenceHost(databaseReference: string,
  options: { readonly headlessDelivery?: boolean; readonly headlessAgent?: boolean; readonly headlessBrowser?: boolean;
    readonly headlessPlanReview?: boolean;
    readonly headlessAssetWorkflow?: boolean;
    readonly headlessSystemWorkflow?: boolean;
    readonly headlessSystemPortfolio?: boolean;
    readonly headlessPretrainedSystem?: boolean;
    readonly headlessProvidedDatasets?: boolean;
    readonly headlessContext?: boolean;
    readonly headlessImageWorkflow?: boolean;
    readonly headlessTrainingPortfolio?: Awaited<ReturnType<typeof startAdmittedTrainingPortfolio>>;
    readonly headlessAssistantWorkflow?: AssistantWorkflowLoopbackSelection;
    readonly headlessBrowserPresentation?: boolean; readonly headlessMembershipLoss?: boolean; readonly headlessRollback?: boolean } = {}) {
  const imageWorkflow=managedImageWorkflowEnabled(options);
  const pretrainedSystem = managedPretrainedSystemEnabled(options);
  const trainingAdmission = options.headlessTrainingPortfolio && takeManagedTrainingAdmission(options.headlessTrainingPortfolio);
  const trainingPortfolio = trainingAdmission !== undefined;
  assert.ok(!trainingPortfolio || (options.headlessAgent === true && options.headlessBrowser === true &&
    options.headlessPlanReview === true && options.headlessBrowserPresentation === true && options.headlessMembershipLoss === true &&
    !imageWorkflow && !pretrainedSystem && !options.headlessAssistantWorkflow && !options.headlessAssetWorkflow &&
    !options.headlessSystemWorkflow && !options.headlessDelivery && !options.headlessContext && !options.headlessProvidedDatasets &&
    !options.headlessSystemPortfolio && !options.headlessRollback), "The fixed training fixture needs its own Managed browser and approval owner.");
  const trainingController = trainingPortfolio ? trackManagedTrainingController() : undefined;
  assert.ok(!imageWorkflow||options.headlessMembershipLoss===true,"The image fixture requires current membership withdrawal.");
  const assistantFixture = options.headlessAssistantWorkflow === undefined ? undefined
    : readManagedAssistantFixtureSelection(options.headlessAssistantWorkflow);
  assert.ok(!assistantFixture || options.headlessAgent && options.headlessBrowser && options.headlessPlanReview &&
    options.headlessSystemWorkflow && !options.headlessDelivery && !options.headlessProvidedDatasets && !options.headlessContext);
  const systemPortfolio = options.headlessSystemPortfolio === true;
  assert.ok(options.headlessSystemPortfolio === undefined || typeof options.headlessSystemPortfolio === "boolean");
  assert.ok(!systemPortfolio || options.headlessSystemWorkflow && options.headlessMembershipLoss && !pretrainedSystem && !assistantFixture);
  assert.ok(!options.headlessBrowser || options.headlessAgent && !options.headlessDelivery);
  assert.ok(!options.headlessPlanReview || options.headlessAgent && !options.headlessDelivery);
  assert.ok(!options.headlessProvidedDatasets || options.headlessPlanReview && options.headlessBrowser);
  assert.ok(!options.headlessContext || options.headlessProvidedDatasets && options.headlessPlanReview && options.headlessBrowser);
  assert.ok(!options.headlessBrowserPresentation || options.headlessBrowser);
  assert.ok(!options.headlessMembershipLoss || options.headlessBrowserPresentation);
  assert.ok(!options.headlessAssetWorkflow || options.headlessPlanReview && options.headlessBrowserPresentation && !options.headlessRollback && !options.headlessProvidedDatasets);
  assert.ok(!options.headlessSystemWorkflow || options.headlessAssetWorkflow && !options.headlessProvidedDatasets && !options.headlessContext);
  assert.ok(!options.headlessRollback || options.headlessBrowserPresentation &&
    process.env.MANAGED_HEADLESS_BROWSER_ROLLBACK === "1");
  const root = path.resolve(process.cwd());
  if (trainingPortfolio) assert.equal(options.headlessTrainingPortfolio?.root, root);
  const id = randomUUID().replaceAll("-", "");
  const runRoot = path.join(root, "artifacts/qualification/visual-composer/d", `managed-${id}`);
  const imageRun=imageWorkflow?await allocateManagedImageRun(root,id):undefined;
  if(imageRun)assert.equal(imageRun.runRoot,runRoot);else await mkdir(runRoot, {recursive: false});
  const trainingDirectory = trainingController ? ownFreshTrainingDirectory(runRoot) : undefined;
  const sourceRevision = await readAssetSystemSourceIdentity(root);
  if (trainingAdmission) assert.equal(sourceRevision, trainingAdmission.source_revision);
  const privatePath = await ownedInput(root, databaseReference, /^\.local-codex\/managed-reference\/[a-f0-9]{16}\/private-state\.json$/);
  const fixture = JSON.parse(await readFile(privatePath, "utf8"));
  assert.match(fixture.container, /^[a-f0-9]{64}$/);
  assert.match(fixture.id, /^[a-f0-9]{16}$/);
  assert.equal(fixture.name, `aisb-qualification-${fixture.id}`);
  assert.equal(fixture.image, IMAGE);
  const inspection = JSON.parse(execFileSync("docker", ["inspect", fixture.container], {encoding: "utf8", windowsHide: true, timeout: 10_000}))[0];
  assertIsolatedPostgresInspection(inspection,fixture,IMAGE);
  const adminEnv = await readFile(await ownedInput(root, path.relative(root, path.join(path.dirname(privatePath), "postgres.env")).replaceAll("\\", "/"), /^\.local-codex\/managed-reference\/[a-f0-9]{16}\/postgres\.env$/), "utf8");
  const password = /^POSTGRES_PASSWORD=([a-f0-9]{64})$/m.exec(adminEnv)?.[1]; assert.ok(password);
  const database = `aisb_q_${id}`;
  const role = `aisb_q_runtime_${id}`;
  const runtimePassword = randomBytes(32).toString("hex");
  const adminUrl = `postgresql://postgres:${password}@127.0.0.1:${fixture.port}/qualification_admin`;
  const admin = new pg.Pool({connectionString: adminUrl, max: 1, connectionTimeoutMillis: 5000, statement_timeout: 30000});
  const children: ChildProcess[] = [];
  let deliveryServer: ChildProcess | undefined;
  let issuer: https.Server | undefined;
  let stopped = false;
  let admitted = false;
  let restartOperation: Promise<void> | undefined;
  let restartFailed = false;
  let assetsRestarts = 0;
  let headlessRestarts = 0;
  let imageProfile:ManagedImageProfile|undefined;
  let closeImageHost:(()=>Promise<unknown>)|undefined;
  let contextModel: Awaited<ReturnType<typeof installManagedContextFixtureModel>> | undefined;
  let contextSeedReserved = false;
  let pretrainedModel: Awaited<ReturnType<typeof installManagedPretrainedSystemInput>> | undefined;
  let pretrainedStagingStarted = false, pretrainedSeedReserved = false;
  let retirePretrainedModel: ((proof: ManagedPretrainedShutdownProof) => Promise<void>) | undefined;
  const workerScenario = process.env.PYTHON_RUNTIME_QUALIFICATION_SCENARIO ?? "immediate";
  const checks: Record<string, unknown> = {};
  const systemReadObservations: ManagedSystemReadObservation[] = [];
  const report = {schema_version: "managed-reference-host-v1", run_id: id, source_revision: sourceRevision, profile: "windows-i5-14600kf-16g-rtx4060-reference", deployment: "controlled-campus-server-oidc-postgres", tls_verification: true, database_image: IMAGE, database_container_digest: digest(fixture.container), checks, status: "starting"};
  async function persist() {await writeFile(path.join(runRoot, "managed-host-evidence.json"), JSON.stringify(report, null, 2) + "\n");}
  async function stop() {
    if (stopped) return; stopped = true;
    const cleanupStarted = performance.now();
    const errors: unknown[] = [];
    await restartOperation?.catch(error => {errors.push(error);});
    try {
      const server = children[0];
      if (admitted) {
        if(imageWorkflow){assert.ok(closeImageHost);await closeImageHost();checks.image_original_server_native_exit=true;checks.image_original_worker_native_exit=true;checks.image_native_observers_closed=true;}
        else await closeOwnedManagedServer(server);
        checks.graceful_shutdown = true;
        checks.graceful_exit = true;
      }
      if (deliveryServer?.connected && deliveryServer.exitCode === null && deliveryServer.signalCode === null) {
        await closeOwnedManagedServer(deliveryServer);
        checks.delivery_worker_graceful_exit = true;
      }
    } catch(error) {errors.push(error); checks.graceful_shutdown_failed = true;
      const facts=managedImageFailureFacts(error);if(facts)checks.image_failed_shutdown_facts=facts;
    } finally {
      const ownedProcesses = [...children].reverse();
      if (deliveryServer) ownedProcesses.unshift(deliveryServer);
      for (const child of ownedProcesses) {
        try {
          if (options.headlessDelivery) {
            if (child.pid) await interruptOwnedDeliveryProcess(child, true);
          } else await stopVisualComposerOwnedProcess(child);
        } catch(error) {errors.push(error);}
      }
      try {
        const cache=path.join(runRoot,"runtime/controlled-model-cache");
        const files=await readdir(cache).catch(error=>{if(error.code==="ENOENT")return [];throw error;});
        const identities=files.filter(name=>/^qualification-worker-identity-[0-9]+\.json$/.test(name));
        assertOwnedWorkerObservation(options.headlessProvidedDatasets ? "headless-provided-data" : workerScenario,identities.length);
        for(const name of identities) {
          const target=path.join(cache,name);const stat=await lstat(target);
          assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=1024);assert.equal(await realpath(target),target);
          const identity=JSON.parse(await readFile(target,"utf8"));
          checks.dataset_worker_parent_matches_server = identity.parentPid === children[0]?.pid;
          if (options.headlessProvidedDatasets) {
            assertOwnedDatasetWorkerIdentity(identity, children[0]?.pid);
            checks.dataset_worker_verified_host_chain = true;
          } else assert.equal(identity.parentPid,children[0]?.pid);
          assert.equal(name,`qualification-worker-identity-${identity.pid}.json`);
          assert.ok(Number.isInteger(identity.pid)&&identity.pid>0);
          let alive=true;try {process.kill(identity.pid,0);} catch(error) {if((error as NodeJS.ErrnoException).code!=="ESRCH")throw error;alive=false;}
          checks.dataset_worker_exists_after_shutdown = alive;
          assert.equal(alive,false,"Owned worker must physically exit after host shutdown.");
        }
        checks.physical_workers_observed=identities.length;checks.physical_workers_alive_after_shutdown=0;
        checks.owned_worker_cleanup_milliseconds=performance.now()-cleanupStarted;
      } catch(error) {errors.push(error);}
      try {if (issuer?.listening) {issuer.closeAllConnections(); await new Promise<void>((resolve, reject) => issuer!.close(error => error ? reject(error) : resolve()));}} catch(error) {errors.push(error);}
      try {await admin.end();} catch(error) {errors.push(error);}
      try {await assertAssetSystemSourceIdentity(root, sourceRevision);} catch(error) {errors.push(error);}
      if (pretrainedStagingStarted) {
        try {
          assert.ok(retirePretrainedModel);
          await retirePretrainedModel({ownedHostPid: children[0]!.pid!, gracefulExit: checks.graceful_exit === true,
            cleanupErrors: errors.length, observedWorkers: checks.physical_workers_observed as number,
            workersAlive: checks.physical_workers_alive_after_shutdown as number});
          checks.pretrained_owned_copies_retired = true;
        } catch(error) {errors.push(error); checks.pretrained_owned_copies_retired = false;}
      }
      checks.cleanup_error_count = errors.length;
      report.status = errors.length || restartFailed ? "failed" : admitted ? "completed" : report.status;
      try {await persist();} catch(error) {errors.push(error);}
    }
    if(errors.length) throw new Error("Managed qualification cleanup or source integrity failed.");
  }
  try {
    // Identifiers/password are generated finite hex, never request text. This
    // disposable database is separate from the fixture's original database.
    await admin.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${runtimePassword}'`);
    await admin.query(`CREATE DATABASE ${database} OWNER postgres`);
    await admin.query(`REVOKE CONNECT ON DATABASE ${database} FROM PUBLIC`);
    await admin.query(`GRANT CONNECT ON DATABASE ${database} TO ${role}`);
    const adminDatabaseUrl = adminUrl.replace(/\/qualification_admin$/, `/${database}`);
    const migration = await openPostgresDatabase({config: resolvePostgresPoolConfig({DATABASE_URL: adminDatabaseUrl, POSTGRES_SSL_MODE: "disable"})});
    let issuerPort: number, serverPort: number, frontendPort: number, workerPort: number;
    try {
      issuerPort = await unusedPort(); serverPort = await unusedPort(); frontendPort = await unusedPort(); workerPort = await unusedPort();
      assert.equal(new Set([issuerPort, serverPort, frontendPort, workerPort]).size, 4);
    } catch(error) {await migration.close(); throw error;}
    const issuerOrigin = `https://127.0.0.1:${issuerPort}`;
    const organizationId = createOrganizationId(`qualification.${id}`);
    const subject = "synthetic-reference-owner";
    try {
      await provisionOrganizationMembership({documents: migration.documents, organizationId, organizationDisplayName: "Managed reference fixture", principalId: createInternalPrincipalId({issuer: issuerOrigin, subject}), role: "operator"});
      const foreignOrganization = createOrganizationId(`foreign.${id}`);
      await createLocalWorkspaceRepository({rootDirectory: path.join(runRoot,"storage"), documents: migration.documents.forOrganization(foreignOrganization)}).saveWorkspace({workspaceId: createWorkspaceId(`workspace.foreign.${id}`), organizationId: foreignOrganization, displayName: "Foreign synthetic workspace", status: "active", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()});
    } finally {await migration.close();}
    const setup = new pg.Pool({connectionString: adminDatabaseUrl, max: 1});
    try {
      await setup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
      await setup.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
      await setup.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role}`);
    } finally {await setup.end();}
    const runtimeUrl = `postgresql://${role}:${runtimePassword}@127.0.0.1:${fixture.port}/${database}`;
    const runtime = new pg.Pool({connectionString: runtimeUrl, max: 1});
    try {
      const flags = (await runtime.query("SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname=current_user")).rows[0];
      assert.ok(Object.values(flags).every(value => value === false));
      const table = (await runtime.query("SELECT c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner)=current_user AS owns_table FROM pg_class c WHERE c.oid='organization_documents'::regclass")).rows[0];
      assert.deepEqual(table, {relrowsecurity: true, relforcerowsecurity: true, owns_table: false});
      const rows = await runtime.query("SELECT COUNT(*)::int AS count FROM organization_documents");
      assert.equal(rows.rows[0].count, 0);
      checks.runtime_role = {...flags, ...table, unbound_organization_rows: 0};
    } finally {await runtime.end();}
    const material = await createLocalCaTlsCertificateProvider(createFilesystemTlsCertificateStore()).resolveCertificateMaterial({httpsEnabled: true, httpsRequired: true, mode: "auto-local-ca", certificateDirectory: path.join(runRoot, "tls"), hosts: ["127.0.0.1", "localhost"], now: new Date()});
    assert.ok(material);
    const {privateKey, publicKey} = await generateKeyPair("RS256");
    const jwk = {...await exportJWK(publicKey), kid: id, alg: "RS256", use: "sig"};
    issuer = https.createServer({cert: material.certPem, key: material.keyPem}, (request, response) => {
      if (request.method !== "GET" || request.url !== "/jwks") {response.writeHead(404).end(); return;}
      response.writeHead(200, {"content-type": "application/json"}); response.end(JSON.stringify({keys: [jwk]}));
    });
    await new Promise<void>((resolve, reject) => {issuer!.once("error", reject); issuer!.listen(issuerPort, "127.0.0.1", resolve);});
    const token = await new SignJWT({roles: ["ignored-untrusted-token-role"]}).setProtectedHeader({alg: "RS256", kid: id}).setIssuer(issuerOrigin).setSubject(subject).setAudience("aisb-controlled-qualification").setIssuedAt().setExpirationTime("2h").sign(privateKey);
    const agentClient = "controlled-headless-agent";
    const browserClient = "controlled-headless-browser";
    const planClient = "controlled-headless-plan";
    async function accessToken(clientId: string) {
      const credential = await issueManagedReferenceAccessToken({clientId, keyId: id, issuer: issuerOrigin, subject,
        privateKey, systemWorkflow: options.headlessSystemWorkflow});
      if (clientId === planClient) checks.plan_review_credential = credential.timing;
      return credential.token;
    }
    function ordinaryClientToken(claims: {client_id: string} | {azp: string}) {
      return new SignJWT(claims).setProtectedHeader({alg: "RS256", kid: id, typ: "JWT"})
        .setIssuer(issuerOrigin).setSubject(subject).setAudience("aisb-controlled-qualification").setIssuedAt().setExpirationTime("10m").sign(privateKey);
    }
    const nonmemberToken = await new SignJWT({roles: ["operator"]}).setProtectedHeader({alg: "RS256", kid: id}).setIssuer(issuerOrigin).setSubject("synthetic-nonmember").setAudience("aisb-controlled-qualification").setIssuedAt().setExpirationTime("2h").sign(privateKey);
    const ca = path.join(runRoot, "tls/local-dev-ca.pem");
    const runtimeRoot = path.join(runRoot, "runtime");
    const base: NodeJS.ProcessEnv = {...process.env, NODE_EXTRA_CA_CERTS: ca};
    for (const key of ["HF_TOKEN", "HUGGING_FACE_TOKEN", "HUGGINGFACE_HUB_TOKEN", "NODE_TLS_REJECT_UNAUTHORIZED",
      "AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_PRESENTATION", "AI_SYSTEM_BUILDER_MANAGED_HEADLESS_PLAN_REVIEW_CLIENT_ID",
      "MANAGED_REFERENCE_IMAGE_WORKFLOW","MANAGED_REFERENCE_IMAGE_RUN_ID","MANAGED_REFERENCE_IMAGE_SOURCE",
      "MANAGED_REFERENCE_SYSTEM_WORKFLOW", "MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL", "MANAGED_REFERENCE_SYSTEM_PORTFOLIO"]) delete base[key];
    const environment = {...base, NODE_ENV: "test", DEPLOYMENT_SHAPE: "campus-server", DATABASE_URL: runtimeUrl, POSTGRES_SSL_MODE: "disable", PORT: String(serverPort), SERVER_STORAGE_ROOT: path.join(runRoot, "storage"), SERVER_RUNTIME_ROOT: runtimeRoot,
      AI_SYSTEM_BUILDER_SECURITY_MODE: "oidc-bearer", AI_SYSTEM_BUILDER_HTTPS_ENABLED: "true", AI_SYSTEM_BUILDER_TLS_CERT_MODE: "manual", AI_SYSTEM_BUILDER_TLS_CERT_PATH: material.certificatePath!, AI_SYSTEM_BUILDER_TLS_KEY_PATH: material.keyPath!, AI_SYSTEM_BUILDER_OIDC_ISSUER: issuerOrigin, AI_SYSTEM_BUILDER_OIDC_AUDIENCE: "aisb-controlled-qualification", AI_SYSTEM_BUILDER_OIDC_JWKS_URI: `${issuerOrigin}/jwks`, AI_SYSTEM_BUILDER_OIDC_ALGORITHMS: "RS256", AI_SYSTEM_BUILDER_TENANT_PLACEMENT_MODE: "dedicated", AI_SYSTEM_BUILDER_DEDICATED_ORGANIZATION_ID: organizationId,
      PYTHON_RUNTIME_HOST: "127.0.0.1", PYTHON_RUNTIME_PORT: String(workerPort), PYTHON_RUNTIME_BASE_URL: `http://127.0.0.1:${workerPort}`, PYTHON_RUNTIME_COMMAND: process.execPath, PYTHON_RUNTIME_ARGS: "dev-tools/scripts/qualification/visual-composer/controlled-conversation-runtime-worker.mjs", PYTHON_RUNTIME_WORKER_DIR: root, PYTHON_RUNTIME_STARTUP_TIMEOUT_MS: "15000", HF_HUB_CACHE: path.join(runtimeRoot, "controlled-model-cache")};
    if (options.headlessSystemWorkflow) Object.assign(environment, {
      MANAGED_REFERENCE_SYSTEM_WORKFLOW: "1", MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL: adminUrl,
    });
    if (systemPortfolio) Object.assign(environment, {MANAGED_REFERENCE_SYSTEM_PORTFOLIO: "1"});
    Object.assign(environment, {MANAGED_REFERENCE_ASSISTANT_WORKFLOW: assistantFixture ? "1" : "0",
      MANAGED_REFERENCE_TRAINING_PORTFOLIO: trainingPortfolio ? "1" : undefined,
      MANAGED_REFERENCE_CONTEXT_PORTFOLIO: options.headlessContext ? "1" : undefined});
    if (options.headlessProvidedDatasets) {
      await assertCurrentProvidedDatasetWorker(root);
      checks.provided_dataset_entry_and_mapper_match_current_source = true;
      const python = process.env.PYTHON?.trim();
      assert.ok(python && path.isAbsolute(python) && /[\\/]python(?:\.exe)?$/i.test(python));
      const worker = path.join(root, "out/ai-system-builder-win32-x64/resources/worker");
      assert.equal(await realpath(worker), worker);
      await mkdir(runtimeRoot, {recursive: false});
      await mkdir(environment.HF_HUB_CACHE, {recursive: false});
      Object.assign(environment, {PYTHON_RUNTIME_COMMAND: python,
        PYTHON_RUNTIME_ARGS: "-u ../../../../dev-tools/scripts/qualification/visual-composer/headless-dataset-runtime-worker.py",
        PYTHON_RUNTIME_WORKER_DIR: worker, MANAGED_REFERENCE_PROVIDED_DATASETS: "1", AISB_HEADLESS_DATASET_QUALIFICATION: "1",
        HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_DATASETS_OFFLINE: "1", PIP_NO_INDEX: "1"});
      checks.production_dataset_worker_with_normal_dependency_preparation = true;
    }
    if (options.headlessContext) {
      await assertCurrentContextWorker(root);
      contextModel = await installManagedContextFixtureModel(root, runRoot, process.env.VISUAL_COMPOSER_CONTEXT_MODEL_ACQUISITION);
      // Configure the ordinary installed-model reader to the same fresh cache as
      // the worker. Do not widen production roots or inherit a user's model home.
      Object.assign(environment, {HF_HOME: environment.HF_HUB_CACHE, TRANSFORMERS_CACHE: environment.HF_HUB_CACHE});
      checks.current_context_worker_and_pinned_installed_model = true;
    }
    if (pretrainedSystem) {
      await mkdir(runtimeRoot, {recursive: false});
      await mkdir(environment.HF_HUB_CACHE, {recursive: false});
      pretrainedStagingStarted = true;
      pretrainedModel = await installManagedPretrainedSystemInput(root, runRoot, process.env);
      Object.assign(environment, {HF_HOME: environment.HF_HUB_CACHE, TRANSFORMERS_CACHE: environment.HF_HUB_CACHE});
      checks.pinned_pretrained_system_input_verified = true;
    }
    if (options.headlessDelivery || options.headlessAgent) Object.assign(environment, {AI_SYSTEM_BUILDER_MANAGED_SAVED_STATE: "1"});
    if (options.headlessAgent) Object.assign(environment, {
      AI_SYSTEM_BUILDER_MANAGED_HEADLESS_AGENT_CLIENT_ID: agentClient,
      AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_CLIENT_ID: browserClient,
    });
    if (options.headlessPlanReview)
      Object.assign(environment, {AI_SYSTEM_BUILDER_MANAGED_HEADLESS_PLAN_REVIEW_CLIENT_ID:planClient});
    if (options.headlessBrowser) Object.assign(environment, {
      AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_ORIGIN: `https://127.0.0.1:${serverPort}`,
      MANAGED_REFERENCE_SERVE_BUILT_BROWSER: "1",
    });
    if (options.headlessBrowserPresentation) Object.assign(environment, {AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_PRESENTATION: "1"});
    type TrainingFixture = Awaited<ReturnType<typeof import("./managed-training-portfolio-inputs").seedManagedTrainingPortfolioInputs>>;
    let trainingFixture: Pick<TrainingFixture, "workspaceId" | "modelRecordId" | "dataset"> | undefined;
    if (trainingPortfolio) {
      assert.equal(process.platform, "win32");
      await assertCurrentPackagedWorkerFiles(root, ["main.py", "native/windows_original_worker_launch.py", "tasks/train_model.py"]);
      const seed = await openPostgresDatabase({config: resolvePostgresPoolConfig({DATABASE_URL: runtimeUrl, POSTGRES_SSL_MODE: "disable"}), migrate: false});
      try {
        const {seedManagedTrainingPortfolioInputs} = await import("./managed-training-portfolio-inputs");
        const identity = {organizationId, principalId: createInternalPrincipalId({issuer: issuerOrigin, subject})};
        const selected = await seedManagedTrainingPortfolioInputs({root, runId: id, sourceRevision, originalDocuments: seed.documents,
          identity, port: workerPort, environment: process.env});
        assert.equal(selected.runtimeRoot, runtimeRoot);
        const workerRoot = path.join(root, "out", "ai-system-builder-win32-x64", "resources", "worker");
        const {offline, python, workspaceId, modelRecordId, dataset} = selected;
        for (const key of ["ASB_HEADLESS_TRAINING_TEST_PYTHON", "ASB_HEADLESS_TRAINING_TEST_INPUT", "ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION"])
          delete offline[key];
        Object.assign(environment, offline, {PYTHON_RUNTIME_COMMAND: python, PYTHON_RUNTIME_ARGS: "main.py",
          PYTHON_RUNTIME_WORKER_DIR: workerRoot, PYTHON_RUNTIME_STARTUP_TIMEOUT_MS: undefined});
        trainingFixture = {workspaceId, modelRecordId, dataset};
      } finally {await seed.close();}
      checks.training_current_inputs_registered = true;
    }
    if(imageWorkflow){
      await mkdir(environment.SERVER_STORAGE_ROOT,{recursive:true});
      const seed=await openPostgresDatabase({config:resolvePostgresPoolConfig({DATABASE_URL:runtimeUrl,POSTGRES_SSL_MODE:"disable"}),migrate:false});
      try{imageProfile=await prepareManagedImageInputs(root,id,sourceRevision,seed.documents.forOrganization(organizationId));}
      finally{await seed.close();}
      assert.equal(imageProfile.runRoot,runRoot);
      Object.assign(environment,managedImageRuntimeEnvironment(root,id,sourceRevision,imageProfile.declaration));
      checks.image_current_inputs_registered=true;
    }
    // The system authoring cases alone do not create the artifact directory.
    // Both rollback successors must pass the ordinary server readiness check.
    if (options.headlessRollback) await mkdir(environment.SERVER_STORAGE_ROOT, {recursive:false});
    async function launchServer(env: typeof environment = environment, delivery = false) {
      assert.ok(!assistantFixture || !delivery, "The assistant fixture owns one original server.");
      const launchOptions = {execArgv: ["--import", "tsx"], env, silent: true, windowsHide: true};
      const child = fork(path.join(root, "dev-tools/scripts/qualification/visual-composer/managed-reference-server-entry.ts"), [], launchOptions);
      if (delivery) deliveryServer = child;
      else children[0] = child;
      const datasetObservations = new Set(["readiness-ready", "readiness-denied", "owner-accepted", "owner-unconfirmed", "owner-threw"]);
      let observationCount = 0;
      const assistantObservations: {stage: ManagedAssistantObservationStage; elapsed_ms: number}[] = [];
      const started = performance.now();
      const observeAssistant = (stage: ManagedAssistantObservationStage) => {
        const elapsed = Math.round(performance.now() - started);
        if (!assistantFixture || delivery || child !== children[0] || assistantObservations.length >= 32 || elapsed < 0 || elapsed > 900_000) return;
        assistantObservations.push({stage, elapsed_ms: elapsed});
        checks.assistant_observations = assistantObservations;
      };
      const observeTerminal = (stage: "close_acknowledged" | "disconnected" | "exit_zero" | "exit_other") => {
        const elapsed = Math.round(performance.now() - started);
        const key = "assistant_" + stage + "_elapsed_ms";
        if (assistantFixture && !delivery && child === children[0] && !Object.hasOwn(checks, key) && elapsed >= 0 && elapsed <= 900_000)
          checks[key] = elapsed;
      };
      if (assistantFixture && !delivery) {
        child.once("disconnect", () => observeTerminal("disconnected"));
        child.once("exit", code => observeTerminal(code === 0 ? "exit_zero" : "exit_other"));
      }
      child.on("message", message => {
        if (assistantFixture && !delivery) {
          const stage = readManagedAssistantObservation(message);
          if (stage) observeAssistant(stage);
          if (message && typeof message === "object" && Object.keys(message).length === 1 &&
              "type" in message && message.type === "closed") observeTerminal("close_acknowledged");
        }
        trainingController?.receive(message);
        if (systemPortfolio && child === children[0] && message && typeof message === "object" &&
            "type" in message && message.type === "system-portfolio-egress-final") {
          checks.system_portfolio_no_provider_requests = checks.system_portfolio_no_provider_requests === undefined &&
            Object.keys(message).length === 2 && "noProviderRequests" in message && message.noProviderRequests === true;
        }
        if (options.headlessContext && child === children[0] && message && typeof message === "object" &&
            "type" in message && message.type === "context-portfolio-egress-final") {
          checks.context_portfolio_no_provider_requests = checks.context_portfolio_no_provider_requests === undefined &&
            Object.keys(message).length === 2 && "noProviderRequests" in message && message.noProviderRequests === true;
        }
        if (options.headlessSystemWorkflow) {
          const value = readManagedSystemReadObservation(message);
          if (value) {
            if (systemReadObservations.length >= 64) systemReadObservations.shift();
            systemReadObservations.push(value); checks.system_read_observations = systemReadObservations;
            return;
          }
        }
        if (!options.headlessProvidedDatasets || observationCount >= 8 || !message || typeof message !== "object") return;
        const value = message as {type?: unknown; stage?: unknown};
        if (value.type === "headless-dataset-observation" && typeof value.stage === "string" && datasetObservations.has(value.stage)) {
          observationCount++; checks["dataset_observed_" + value.stage.replaceAll("-", "_")] = true;
        }
      });
      let log = "";
      for (const output of [child.stdout, child.stderr]) output?.on("data", bytes => {if (log.length < 64000) log += String(bytes).slice(0, 64000-log.length);});
      await new Promise<void>((resolve, reject) => {
        let assistantSelectionSent = false, assistantInstalled = false;
        const timer = setTimeout(() => finish(new Error("Managed reference startup timed out.")), 60000);
        function finish(error?: Error) {
          clearTimeout(timer);
          child.removeListener("exit", onExit);
          child.removeListener("error", onError);
          child.removeListener("message", onMessage);
          if (error) reject(error);
          else resolve();
        }
        const onExit = () => finish(new Error("Managed reference exited before readiness."));
        const onError = () => finish(new Error("Managed reference startup communication failed."));
        const onMessage = (message: unknown) => {
          const kind = (message as {type?: string})?.type;
          if (kind === "assistant-workflow-awaiting") {
            if (!assistantFixture || assistantSelectionSent) {finish(new Error("The private assistant bootstrap is unavailable.")); return;}
            assistantSelectionSent = true;
            child.send({type: "assistant-workflow-selection", selection: assistantFixture}, error => {
              if (error) finish(new Error("The private assistant bootstrap could not be sent."));
            });
          }
          if (kind === "assistant-workflow-installed") {
            if (!assistantFixture || !assistantSelectionSent || assistantInstalled) {finish(new Error("The private assistant bootstrap is unavailable.")); return;}
            assistantInstalled = true;
          }
          if (kind === "ready") {
            if (assistantFixture && !assistantInstalled) finish(new Error("The private assistant transport was not installed."));
            else {if (assistantFixture) checks.original_assistant_loopback_installed_before_host = true; finish();}
          }
          if (kind === "failed") finish(new Error("Managed reference rejected startup."));
        };
        child.once("exit", onExit);
        child.once("error", onError);
        child.on("message", onMessage);
      }).catch(async error => {
        if (!options.headlessDelivery && !options.headlessAgent)
          await writeFile(path.join(runRoot, "private-server-diagnostic.log"), log);
        throw error;
      });
      if (!delivery) admitted = true;
      return child;
    }
    await launchServer();
    if(imageRun)closeImageHost=imageRun.bindOriginalHost(children[0]!,sourceRevision,()=>closeOwnedManagedServer(children[0]!));
    if (pretrainedModel) retirePretrainedModel = pretrainedModel.bindOriginalHost(children[0]!.pid!);
    const serverOrigin = `https://127.0.0.1:${serverPort}`;
    const caPem = await readFile(ca);
    async function request(relative: string, options: {token?: string; method?: string; body?: unknown; organizationId?: string} = {}, origin = serverOrigin) {
      assert.ok(relative.startsWith("/api/") || relative === "/health" || relative === "/health/ready");
      // These two explicit fixtures wait for cold built-ins through the original
      // authenticated route. The caller uses the existing database statement budget.
      const method = options.method ?? "GET";
      const timeout = managedReferenceRequestTimeout(Boolean(assistantFixture) || systemPortfolio, relative, method, Boolean(options.token));
      return new Promise<{status: number; body: any}>((resolve, reject) => {
        const req = https.request(new URL(relative, origin), {ca: caPem, method, headers: {"content-type": "application/json", ...(options.token ? {authorization: `Bearer ${options.token}`} : {}), ...(options.organizationId ? {"x-organization-id": options.organizationId} : {})}, timeout}, response => {
          let text = ""; response.on("data", bytes => {text += String(bytes); if (text.length > 2*1024*1024) req.destroy(createManagedReferenceHttpFailure("qualification.managed-response-bound"));});
          response.on("end", () => {try {resolve({status: response.statusCode!, body: JSON.parse(text)});} catch {reject(createManagedReferenceHttpFailure("qualification.managed-response-json"));}});
        });
        req.on("error", reject); req.on("timeout", () => req.destroy(createManagedReferenceHttpFailure("qualification.managed-http-timeout")));
        req.end(options.body === undefined ? undefined : JSON.stringify(options.body));
      });
    }
    function restartOwnedServer(env: typeof environment, recordSuccess: () => void) {
      assert.equal(imageWorkflow,false,"The image fixture owns one original server lifetime.");
      assert.equal(pretrainedSystem, false, "The input-only Model fixture is bound to one original host.");
      assert.equal(systemPortfolio, false, "The Asset portfolio is bound to one original host.");
      assert.ok(!trainingController, "The training fixture owns one original server lifetime.");
      assert.ok(workerScenario === "immediate" && admitted && !stopped && !restartOperation && !restartFailed,
        "A managed restart requires a ready, owned persistence fixture.");
      restartOperation = (async () => {
        const prior = children[0]!;
        await closeOwnedManagedServer(prior);
        admitted = false;
        if (options.headlessRollback) checks.headless_restart_step = "prior-exited";
        const cache = await readdir(environment.HF_HUB_CACHE).catch(error => {
          if (error.code === "ENOENT") return [];
          throw error;
        });
        assert.ok(!cache.some(name => /^qualification-worker-identity-[0-9]+\.json$/.test(name)),
          "A managed restart must not leave a model worker to retire.");
        assert.ok(!stopped, "A managed restart cannot continue during cleanup.");
        if (options.headlessRollback) checks.headless_restart_step = "starting-successor";
        const successor = await launchServer(env);
        assert.ok(successor.pid && successor.pid !== prior.pid, "A managed restart requires a new process.");
        if (options.headlessRollback) checks.headless_restart_step = "successor-listening";
        const health = await request("/health/ready");
        if (options.headlessRollback) {
          checks.headless_restart_readiness_status = health.status;
          checks.headless_restart_persistence_ready = health.body?.checks?.persistence?.status === "ready";
          checks.headless_restart_storage_ready = health.body?.checks?.artifactStorage?.status === "ready";
        }
        assert.equal(health.status, 200);
        recordSuccess();
      })().catch(error => {
        restartFailed = true;
        throw error;
      }).finally(() => {
        restartOperation = undefined;
      });
      return restartOperation;
    }
    function restartAssetsServer() {
      assert.ok(process.env.VISUAL_COMPOSER_MANAGED_ASSETS_RESTART === "1" &&
        !options.headlessRollback && assetsRestarts < 4,
        "Managed Assets restart requires the explicit bounded fixture.");
      return restartOwnedServer(environment, () => {checks.assets_graceful_restarts = ++assetsRestarts;});
    }
    let assetClientRevocationUsed = false;
    const revokeSyntheticAssetPlanClient = options.headlessAssetWorkflow&&!imageWorkflow ? () => {
      assert.ok(!assetClientRevocationUsed, "The isolated Asset client withdrawal is one-use.");
      assetClientRevocationUsed = true;
      const successorEnvironment = {...environment, AI_SYSTEM_BUILDER_MANAGED_HEADLESS_PLAN_REVIEW_CLIENT_ID: undefined};
      return restartOwnedServer(successorEnvironment,
        () => {checks.synthetic_asset_plan_client_revoked = true;});
    } : undefined;
    const restartHeadlessServer = options.headlessRollback ? (enable: boolean) => {
      assert.equal(headlessRestarts, enable ? 1 : 0);
      const env = enable ? environment : {
        ...environment,
        AI_SYSTEM_BUILDER_MANAGED_SAVED_STATE: undefined,
        AI_SYSTEM_BUILDER_MANAGED_HEADLESS_AGENT_CLIENT_ID: undefined,
        AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_CLIENT_ID: undefined,
        AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_ORIGIN: undefined,
        AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_PRESENTATION: undefined,
        MANAGED_REFERENCE_SERVE_BUILT_BROWSER: "0",
      };
      return restartOwnedServer(env, () => {checks.headless_graceful_restarts = ++headlessRestarts;});
    } : undefined;
    for (const [name, credentials, expected] of [["missing_token", {}, 401], ["invalid_token", {token: "invalid"}, 401], ["nonmember", {token: nonmemberToken}, 403], ["foreign_organization", {token, organizationId: "qualification.foreign"}, 403]] as const) {
      const response = await request("/api/workspaces", credentials); assert.equal(response.status, expected); checks[name] = response.status;
    }
    assert.equal((await request("/api/workspaces", {token})).status, 200);
    const unsupported = await request("/api/qualification-unsupported", {token}); assert.ok([403,404].includes(unsupported.status)); checks.unsupported_route = unsupported.status;
    const positive = await request("/api/workspaces", {token, method: "POST", body: {command: {displayName: "Managed authority positive control"}, selectAfterCreate: false}});
    assert.equal(positive.status,201);
    const positiveSummary = await request(`/api/workspaces/summary?workspaceId=${positive.body.value.workspace.workspaceId}&page=home`,{token});
    assert.equal(positiveSummary.status,200); assert.equal(positiveSummary.body.ok,true); checks.authorized_summary = 200;
    const foreignSummary = await request(`/api/workspaces/summary?workspaceId=workspace.foreign.${id}&page=home`,{token});
    assert.equal(foreignSummary.status,503); assert.equal(foreignSummary.body.ok,false);
    assert.equal(foreignSummary.body.error.message,"Workspace summary is unavailable.");
    assert.ok(!JSON.stringify(foreignSummary.body).includes("Foreign synthetic workspace")); checks.existing_foreign_workspace = 503;
    let fixtureWorkspaceId: string | undefined;
    if (process.env.MANAGED_REFERENCE_LARGE_FIXTURE === "1") {
      const createdWorkspace = await request("/api/workspaces", {token, method: "POST", body: {command: {displayName: "Managed reference performance"}, selectAfterCreate: true}});
      assert.equal(createdWorkspace.status, 201);
      fixtureWorkspaceId = createdWorkspace.body.value.workspace.workspaceId;
      const seedDatabase = await openPostgresDatabase({config: resolvePostgresPoolConfig({DATABASE_URL: runtimeUrl, POSTGRES_SSL_MODE: "disable"}), migrate: false});
      try {
        checks.fixture = await seedReferenceBrowseFixture({documents: seedDatabase.documents.forOrganization(organizationId), definitionDocuments: seedDatabase.documents, rootDirectory: environment.SERVER_STORAGE_ROOT, workspaceId: createWorkspaceId(fixtureWorkspaceId!)});
      } finally {await seedDatabase.close();}
    }
    let secondaryStarts = 0;
    let startingSecondary = false;
    async function startDeliveryWorker() {
      assert.ok(options.headlessDelivery && admitted && !stopped && !deliveryServer && !startingSecondary && secondaryStarts < 2,
        "Saved-state qualification owns at most two successive delivery workers.");
      startingSecondary = true;
      try {
        const attempt = ++secondaryStarts;
        const port = await unusedPort(), runtimePort = await unusedPort();
        assert.equal(new Set([port, runtimePort, serverPort, issuerPort, workerPort, frontendPort]).size, 6);
        assert.ok(!stopped, "Saved-state qualification cannot start a worker during cleanup.");
        const secondaryRuntime = path.join(runRoot, `delivery-${attempt}`, "runtime");
        const secondaryStorage = path.join(runRoot, `delivery-${attempt}`, "storage");
        await mkdir(secondaryStorage, {recursive: true});
        await mkdir(secondaryRuntime, {recursive: true});
        const secondary = await launchServer({...environment, PORT: String(port), SERVER_RUNTIME_ROOT: secondaryRuntime,
          SERVER_STORAGE_ROOT: secondaryStorage,
          PYTHON_RUNTIME_PORT: String(runtimePort), PYTHON_RUNTIME_BASE_URL: `http://127.0.0.1:${runtimePort}`,
          HF_HUB_CACHE: path.join(secondaryRuntime, "controlled-model-cache")}, true);
        const origin = `https://127.0.0.1:${port}`;
        assert.notEqual(secondary.pid, children[0]?.pid);
        const health = await request("/health/ready", {}, origin);
        checks.delivery_worker_readiness = health.status;
        if (health.status !== 200) {
          checks.delivery_worker_persistence_ready = health.body?.checks?.persistence?.status === "ready";
          checks.delivery_worker_storage_ready = health.body?.checks?.artifactStorage?.status === "ready";
          throw new Error("The delivery worker must pass readiness.");
        }
        return {origin, pid: secondary.pid!, async interrupt() {
          assert.ok(deliveryServer === secondary && secondary.connected && secondary.exitCode === null && secondary.signalCode === null);
          await interruptOwnedDeliveryProcess(secondary);
          checks.delivery_worker_signal_confirmed = secondary.signalCode === "SIGKILL";
          deliveryServer = undefined;
        }};
      } finally { startingSecondary = false; }
    }
    const seedContextModel = options.headlessContext ? async (rawWorkspaceId: string) => {
      const input = contextModel;
      assert.ok(input && admitted && !stopped && !contextSeedReserved, "A Context input can be seeded once in the active owned fixture.");
      contextSeedReserved = true;
      const workspaceId = createWorkspaceId(rawWorkspaceId);
      const verified = await verifyManagedContextFixtureModel(root, runRoot, input.directory);
      assert.ok(admitted && !stopped);
      const store = await openPostgresDatabase({config: resolvePostgresPoolConfig({DATABASE_URL: runtimeUrl, POSTGRES_SSL_MODE: "disable"}), migrate: false});
      try {
        const documents = store.documents.forOrganization(organizationId);
        const workspace = await createLocalWorkspaceRepository({rootDirectory: environment.SERVER_STORAGE_ROOT, documents}).readWorkspace(workspaceId);
        assert.ok(workspace?.organizationId === organizationId && workspace.status === "active" && admitted && !stopped);
        const registry = createLocalModelRegistryAdapter({filePath: path.join(environment.SERVER_STORAGE_ROOT, "model-registry/models.json"),
          rootDirectory: environment.SERVER_STORAGE_ROOT, documents, discovery: {enabled: false}});
        assert.ok(!await registry.getModelRecord(workspaceId, CONTEXT_FIXTURE_MODEL_RECORD));
        // Known installed input only: no task, approval, generated result or vector is seeded.
        await registry.registerDownloadedModel({workspaceId, modelRecordId: CONTEXT_FIXTURE_MODEL_RECORD,
          displayName: "Qualification MiniLM", source: "local", provider: "huggingface", artifactForm: "full-model",
          modelId: CONTEXT_FIXTURE_MODEL, localPath: input.directory, serializationFormat: "safetensors",
          sizeBytes: verified.bytes, taskTags: ["embeddings"]});
        checks.context_installed_model_seeded_once = true;
      } finally { await store.close(); }
    } : undefined;
    const seedPretrainedSystemModel = pretrainedSystem ? async (rawWorkspaceId: string) => {
      const input = pretrainedModel;
      assert.ok(input && admitted && !stopped && !pretrainedSeedReserved);
      pretrainedSeedReserved = true;
      const workspaceId = createWorkspaceId(rawWorkspaceId);
      await input.verify(); assert.ok(admitted && !stopped);
      const store = await openPostgresDatabase({config: resolvePostgresPoolConfig({DATABASE_URL: runtimeUrl, POSTGRES_SSL_MODE: "disable"}), migrate: false});
      try {
        const documents = store.documents.forOrganization(organizationId);
        const workspace = await createLocalWorkspaceRepository({rootDirectory: environment.SERVER_STORAGE_ROOT, documents}).readWorkspace(workspaceId);
        assert.ok(workspace?.organizationId === organizationId && workspace.status === "active" && admitted && !stopped);
        const registry = createLocalModelRegistryAdapter({filePath: path.join(environment.SERVER_STORAGE_ROOT, "model-registry/models.json"),
          rootDirectory: environment.SERVER_STORAGE_ROOT, documents, discovery: {enabled: false}});
        assert.ok(!await registry.getModelRecord(workspaceId, PRETRAINED_SYSTEM_MODEL_RECORD));
        assert.ok(admitted && !stopped);
        // Original installed input only. No approval, task, build, release or result is seeded.
        const registered = await registry.registerDownloadedModel({workspaceId, modelRecordId: PRETRAINED_SYSTEM_MODEL_RECORD,
          modelId: PRETRAINED_SYSTEM_MODEL_ID, displayName: "Pinned pretrained Qwen 0.5B test input", provider: "huggingface",
          source: "local", localPath: input.directory, artifactForm: "full-model", inferenceMode: "chat",
          serializationFormat: "safetensors", sizeBytes: input.bytes, taskTags: ["text-generation"]});
        assert.equal(registered.model.modelRecordId, PRETRAINED_SYSTEM_MODEL_RECORD);
        await input.verify(); assert.ok(admitted && !stopped);
        checks.pretrained_installed_model_seeded_once = true;
      } finally {await store.close();}
    } : undefined;
    const common = {runRoot, sourceRevision, token, serverOrigin, request, organizationId, fixtureWorkspaceId, workerCacheRoot: environment.HF_HUB_CACHE!,
      ownedHostPid: children[0]!.pid!, restartAssetsServer, stop, report,
      ...(trainingFixture && trainingController && trainingDirectory ? {
        trainingFixture, readTrainingController: trainingController.read,
        retireTrainingProfile(proof: {browserClosed: true; clientClosed: true; originalServerExited: true; databaseStopped: true}) {
          assert.ok(stopped && admitted && children.length === 1 && children[0]!.exitCode === 0 && children[0]!.signalCode === null &&
            checks.graceful_exit === true && checks.cleanup_error_count === 0 && report.status === "completed" &&
            trainingController.read() === "closed" && proof.browserClosed === true && proof.clientClosed === true &&
            proof.originalServerExited === true && proof.databaseStopped === true);
          trainingDirectory.remove();
        },
      } : {}),
      ...(imageProfile&&imageRun?{imageFixture:imageProfile.fixture,retireImageProfile:(publishEvidence:()=>Promise<void>)=>imageRun.retire(publishEvidence)}:{}),
      ...(options.headlessContext ? {seedContextModel} : {}),
      ...(pretrainedSystem ? {seedPretrainedSystemModel} : {})};
    const delivery = {startDeliveryWorker, caPem, workspaceId: String(positive.body.value.workspace.workspaceId)};
    const setSyntheticMembershipSuspended = options.headlessMembershipLoss ? async (suspend: boolean) => {
      assert.ok(admitted && !stopped, "The isolated managed fixture must still be active.");
      const access = {organizationId, principalId:createInternalPrincipalId({issuer:issuerOrigin, subject})};
      const store = await openPostgresDatabase({config:resolvePostgresPoolConfig({
        DATABASE_URL:adminDatabaseUrl, POSTGRES_SSL_MODE:"disable",
      }), migrate:false});
      try {
        const {memberships} = createStructuredOrganizationRepositories(store.documents);
        const current = await memberships.readMembership(access);
        assert.ok(current?.role === "operator" && current.status === (suspend ? "active" : "suspended"));
        const status = suspend ? "suspended" : "active";
        await memberships.saveMembership({...current, status, updatedAt:new Date().toISOString()});
        assert.equal((await memberships.readMembership(access))?.status, status);
        checks[suspend ? "synthetic_membership_suspended" : "synthetic_membership_restored"] = true;
      } finally {
        await store.close();
      }
    } : undefined;
    const agent = options.headlessAgent ? {
      workspaceId: delivery.workspaceId, caFile: ca, access: await accessToken(agentClient), browser: await accessToken(browserClient),
      planReview: options.headlessPlanReview ? await accessToken(planClient) : undefined,
      ordinaryPlanCredentials: options.headlessPlanReview ? await Promise.all([
        ordinaryClientToken({client_id:planClient}), ordinaryClientToken({azp:planClient}),
      ]) : undefined,
      setSyntheticMembershipSuspended, restartHeadlessServer,
      revokeSyntheticAssetPlanClient,
    } : undefined;
    if (options.headlessBrowser) {
      const spki = new X509Certificate(material.certPem).publicKey.export({type: "spki", format: "der"});
      const browserPin = createHash("sha256").update(spki).digest("base64");
      report.status = "ready";
      await persist();
      return {...common, delivery, agent, frontendOrigin: serverOrigin, browserPin};
    }
    if (options.headlessDelivery || options.headlessAgent) {
      report.status = "ready"; await persist();
      return {...common, delivery, agent, frontendOrigin: ""};
    }
    const frontendConfig = path.join(root, "dev-tools/scripts/qualification/visual-composer/qualification-thin-vite.config.mjs");
    const frontend = spawn(process.execPath, [
      "--preserve-symlinks", "--preserve-symlinks-main", path.join(root, "node_modules/vite/bin/vite.js"),
      "--configLoader", "runner", "--config", frontendConfig,
      "--host", "127.0.0.1", "--port", String(frontendPort), "--strictPort",
    ], {
      cwd: path.join(root, "apps/thin-client"),
      env: {...base, NODE_ENV: "development",
        VISUAL_COMPOSER_QUALIFICATION_RUN_ID: `managed-${id}`,
        VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION: sourceRevision,
        AI_SYSTEM_BUILDER_THIN_CLIENT_API_PROXY_TARGET: serverOrigin},
      stdio: "ignore", windowsHide: true,
    });
    children.push(frontend);
    const frontendOrigin = `http://127.0.0.1:${frontendPort}`;
    let ready = false;
    for (let attempt=0; attempt<120; attempt++) {try {if ((await fetch(frontendOrigin)).ok) {ready=true;break;}} catch {} await new Promise(resolve=>setTimeout(resolve,250));}
    assert.ok(ready, "Managed frontend must become ready.");
    report.status = "ready"; await persist();
    return {...common, frontendOrigin, delivery: undefined, agent: undefined};
  } catch (error) {report.status = "failed"; await stop().catch(()=>{}); throw error;}
}
