import assert from "node:assert/strict";
import path from "node:path";
import test, {type TestContext} from "node:test";
import * as fs from "node:fs";
import mutableFs from "node:fs";
import os from "node:os";
import {createManagedSystemProgress, decodeManagedSystemProgress, MANAGED_ASSET_ASSISTANT_SOFT_STOP_MS, MANAGED_SYSTEM_PROGRESS_BYTES, MANAGED_SYSTEM_SOFT_STOP_MS,
  ManagedSystemProgressBudgetError} from "../visual-composer/managed-system-progress";
import {createAssistantAssetObservation} from "../visual-composer/headless-system-workflow-journey";
import {generateKeyPair, jwtVerify} from "jose";
import {issueManagedReferenceAccessToken} from "../visual-composer/managed-reference-host";
import {createOidcBearerTokenVerifierAdapter} from "../../../../modules/adapters/security/oidc/createOidcBearerTokenVerifierAdapter";
import {createOidcBearerConfig} from "../../../../modules/contracts/security";
import {resolveManagedHeadlessClientPolicy} from "../../../../modules/hosts/server/security/resolveManagedHeadlessClientPolicy";
import {readManagedSystemQualificationConfiguration, takeManagedSystemQualificationConfiguration} from "../visual-composer/managed-system-runtime-configuration";
import {assertManagedSystemWindowRenewal, ManagedSystemWindowRenewalError,
  normalSystemReadiness, normalSystemDataStatus, measureManagedSystemStep} from "../visual-composer/managed-headless-system-workflow";
import {createManagedReferenceHttpFailure, readManagedReferenceHttpFailure} from "../visual-composer/managed-reference-http-error";
import {managedFormOperatorPolicyEdits, observeSystemState} from "../visual-composer/headless-system-workflow-journey";
import {createManagedSystemContextDiagnostics, ManagedSystemContextShapeError} from "../visual-composer/managed-system-context-observation";
import {isHeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {AssetWorkflowDiagnosticError} from "../visual-composer/headless-asset-workflow-journey";
import {SystemBuilderReferenceTemplateRegistry} from "../../../../modules/application/services/system-builder";
import {parseSystemDataManifest} from "../../../../modules/application/services/system-data/system-data-manifest-parser.service";
import {ReleaseBoundSystemDataUseCases} from "../../../../modules/application/use-cases/system-data";
import {createStructuredSystemDataRepository} from "../../../../modules/adapters/persistence/system-data";
import {createInMemoryStructuredDocumentStore} from "../../../../modules/adapters/persistence/shared";
import {createStructuredOrganizationRepositories} from "../../../../modules/adapters/persistence/organization";
import {createManagedSystemDataPrincipal} from "../../../../modules/hosts/shared/composition/composeSystemData";
import {registerSystemDataApiRoutes, type SystemDataExpressPort} from "../../../../modules/adapters/transport/api-express/system-data/registerSystemDataApiRoutes";
import {setExpressAuthContext} from "../../../../modules/adapters/transport/api-express/security/expressAuthContext";
import {createOrganizationId} from "../../../../modules/contracts/organization";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {normalizeSystemReleaseId} from "../../../../modules/contracts/system-build";

const identity = "a".repeat(32), secret = "b".repeat(64);

test("actual signed fixture credentials cover only the fixed System job and still retire at exact expiry", async () => {
  const {privateKey, publicKey} = await generateKeyPair("RS256"), issuer = "https://issuer.example.invalid",
    clientId = "controlled-plan", subject = "synthetic-subject", milliseconds = 1_800_000_000_123;
  for (const systemWorkflow of [undefined, false, true]) {
    const credential = await issueManagedReferenceAccessToken({clientId, keyId: "synthetic-key", issuer, subject,
      privateKey, systemWorkflow, now: () => milliseconds});
    const {payload, protectedHeader} = await jwtVerify(credential.token, publicKey, {issuer,
      audience: "aisb-controlled-qualification", currentDate: new Date(milliseconds)});
    const expected = systemWorkflow === true ? 1200 : 600;
    assert.equal(protectedHeader.typ, "at+jwt"); assert.equal(payload.client_id, clientId);
    assert.equal(payload.exp! - payload.iat!, expected);
    assert.deepEqual(credential.timing, {issued_at_unix_seconds: payload.iat, expires_at_unix_seconds: payload.exp, lifetime_seconds: expected});
    assert.equal("token" in credential.timing, false);
    if (systemWorkflow === true) assert.ok(expected > 900);
    const config = createOidcBearerConfig({issuer, jwksUri: issuer + "/keys", audience: "aisb-controlled-qualification", algorithms: ["RS256"]});
    const verifier = createOidcBearerTokenVerifierAdapter({config, jwtVerifier: {async verify() {
      return {iss: issuer, sub: subject, exp: payload.exp!, accessTokenClientId: payload.client_id as string, signedClientIds: [clientId]};
    }}});
    const auth = await verifier.verifyToken({token: credential.token, now: new Date(milliseconds)});
    let clock = milliseconds;
    const policy = resolveManagedHeadlessClientPolicy({oidcIssuer: issuer, now: () => clock, env: {
      AI_SYSTEM_BUILDER_MANAGED_HEADLESS_AGENT_CLIENT_ID: "controlled-agent",
      AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_CLIENT_ID: "controlled-browser",
      AI_SYSTEM_BUILDER_MANAGED_HEADLESS_PLAN_REVIEW_CLIENT_ID: clientId,
    }})!;
    const organizationId = createOrganizationId("organization.synthetic-expiry"), request = {purpose: "plan-review" as const,
      auth, organization: {organizationId, principalId: auth.principal.principalId}, organizationHeader: organizationId};
    const registered = policy.identify(request); assert.ok(registered); assert.equal(registered.isCurrent(), true);
    clock = payload.exp! * 1000 - 1; assert.equal(registered.isCurrent(), true);
    clock++; assert.equal(registered.isCurrent(), false); assert.equal(policy.identify(request), undefined);
    clock -= 1000; assert.equal(registered.isCurrent(), false, "A clock rollback cannot restore retired authority.");
    await assert.rejects(jwtVerify(credential.token, publicKey, {issuer, audience: "aisb-controlled-qualification",
      currentDate: new Date(payload.exp! * 1000)}));
  }
});

test("fixture credential clocks and the System opt-in cannot accept coerced values", async () => {
  const {privateKey} = await generateKeyPair("RS256");
  const input = {clientId: "controlled-plan", keyId: "synthetic-key", issuer: "https://issuer.example.invalid", subject: "synthetic", privateKey};
  let traps = 0; const active = new Proxy({}, {get() {traps++; throw Error("PRIVATE");}});
  for (const systemWorkflow of ["1", 1, active]) await assert.rejects(issueManagedReferenceAccessToken({...input, systemWorkflow: systemWorkflow as never}));
  for (const value of [0, -1, NaN, Infinity, 1000.5, Number.MAX_SAFE_INTEGER + 1])
    await assert.rejects(issueManagedReferenceAccessToken({...input, now: () => value}));
  assert.equal(traps, 0);
});

test("step timing retains a slow domain reply and records only numeric elapsed time", async () => {
  const times: number[] = []; let reads = 0;
  const reply = {ok: false, code: "headless.operation-unconfirmed", get privatePayload() {reads++; throw Error("PRIVATE");}};
  const clocks = [10, 75_035.4];
  assert.equal(await measureManagedSystemStep(async () => reply, times, () => clocks.shift()!), reply);
  assert.deepEqual(times, [75_025]); assert.equal(reads, 0);
  assert.equal(JSON.stringify(times), "[75025]");
});
test("step timing preserves a thrown failure and captures its short response time", async () => {
  const times: number[] = [], failure = new Error("PRIVATE"); const clocks = [100, 112.6];
  await assert.rejects(measureManagedSystemStep(async () => {throw failure;}, times, () => clocks.shift()!), error => error === failure);
  assert.deepEqual(times, [13]); assert.doesNotMatch(JSON.stringify(times), /PRIVATE/);
  assert.equal(await measureManagedSystemStep(async () => true, times, () => 200), true);
  assert.deepEqual(times, [13, 0]);
});
test("a full timing tail preserves later dispatch, response and error while retaining at most64 numbers", async () => {
  const times = Array.from({length: 64}, (_, index) => index); let calls = 0;
  const reply = {ok: false, code: "headless.operation-unconfirmed"}, clocks = [100, 75_100];
  assert.equal(await measureManagedSystemStep(async () => {calls++; return reply;}, times, () => clocks.shift()!), reply);
  assert.deepEqual(times, [...Array.from({length: 63}, (_, index) => index + 1), 75_000]);
  const failure = new Error("PRIVATE"), failedClock = [100, 113];
  await assert.rejects(measureManagedSystemStep(async () => {calls++; throw failure;}, times, () => failedClock.shift()!), error => error === failure);
  assert.equal(calls, 2); assert.equal(times.length, 64); assert.equal(times[0], 2); assert.deepEqual(times.slice(-2), [75_000, 13]);
});
test("invalid clocks cannot dispatch a new step or publish false elapsed evidence", async () => {
  let calls = 0; const run = async () => {calls++; return true;};
  for (const value of [NaN, Infinity, -1, Number.MAX_SAFE_INTEGER + 1]) {
    const times: number[] = []; await assert.rejects(measureManagedSystemStep(run, times, () => value));
    assert.deepEqual(times, []);
  }
  assert.equal(calls, 0);
  for (const end of [99, 900_101, NaN]) {
    const clocks = [100, end], times: number[] = [];
    await assert.rejects(measureManagedSystemStep(run, times, () => clocks.shift()!)); assert.deepEqual(times, []);
  }
  const times: number[] = [], clocks = [100, 900_100];
  assert.equal(await measureManagedSystemStep(run, times, () => clocks.shift()!), true); assert.deepEqual(times, [900_000]);
});

test("actual Form template denies the stored operator until exact synthetic create/read policies change", async () => {
  const organizationId = createOrganizationId("organization.synthetic-policy"), principalId = "principal.synthetic-policy",
    workspaceId = createWorkspaceId("workspace.synthetic-policy"), releaseId = normalizeSystemReleaseId("release.synthetic-policy"),
    timestamp = "2026-12-05T00:00:00.000Z", documents = createInMemoryStructuredDocumentStore(),
    memberships = createStructuredOrganizationRepositories(documents).memberships;
  const storeRole = (role: "operator" | "owner") => memberships.saveMembership({organizationId, principalId, role,
    status: "active", createdAt: timestamp, updatedAt: timestamp});
  await storeRole("operator");
  const template = new SystemBuilderReferenceTemplateRegistry().materialize("reference.secured-data-entry@1.0.0", {
    systemId: "system.synthetic-policy", name: "Synthetic service request", actorId: principalId, timestamp}); assert.ok(template);
  const before = JSON.stringify(template); let manifest = template, creates = 0, audits = 0;
  const repository = createStructuredSystemDataRepository(documents.forOrganization(organizationId));
  const runtime = new ReleaseBoundSystemDataUseCases({repository: {...repository, async createRecordWithAudit(...args) {
    creates++; return repository.createRecordWithAudit(...args);
  }}, definitions: {async resolve(workspace: typeof workspaceId, release: typeof releaseId, entity: string) {
    return workspace === workspaceId && release === releaseId && entity === "service-request" ?
      parseSystemDataManifest(workspaceId, releaseId, entity, JSON.stringify(manifest)) : undefined;
  }}, generateAuditId: () => `audit-${++audits}`, now: () => timestamp});
  const routes = new Map<string, Parameters<SystemDataExpressPort["get"]>[1]>();
  registerSystemDataApiRoutes({app: {get: (name, handler) => {routes.set(name, handler);}, post: (name, handler) => {routes.set(name, handler);}},
    runtime, readManagedPrincipal: createManagedSystemDataPrincipal({getCurrentOrganizationContext: () => ({organizationId, principalId})}, memberships)});
  const target = {workspaceId, releaseId, entityType: "service-request", recordId: "record.owner"},
    values = {title: "Synthetic request", amount: 125, status: "submitted", dueDate: "2026-12-05", confidentialNotes: "Synthetic protected note"};
  async function request(path: string, recordId = target.recordId) {
    const input = {body: {...target, recordId, values, expectedRevision: 1}, query: {...target, recordId}};
    setExpressAuthContext(input as never, {authenticated: true, authMethod: "oidc-bearer",
      principal: {principalId, kind: "user", roles: ["owner"], scopes: ["asset:read", "asset:write"]}});
    let status = 0, body: unknown;
    type Response = {status(value: number): Response; json(value: unknown): void};
    const response: Response = {status(value) {status = value; return response;}, json(value) {body = value;}};
    const handler = routes.get(path); assert.ok(handler); await handler(input, response);
    return {status, body: body as {ok: boolean; value: {values: Record<string, unknown>}}};
  }
  assert.equal((await request("/api/systems/data/records/create")).status, 403); assert.equal(creates, 0,
    "Token owner claims cannot bypass the default released policy and stored operator membership.");
  await storeRole("owner"); const owner = await request("/api/systems/data/records/create");
  assert.equal(owner.status, 200); assert.equal(owner.body.value.values.confidentialNotes, values.confidentialNotes);
  await storeRole("operator"); assert.equal((await request("/api/systems/data/record")).status, 403);
  const edits = managedFormOperatorPolicyEdits(template.instances);
  manifest = {...template, instances: template.instances.map(instance => {
    const edit = edits.find(value => value.instanceId === instance.instanceId);
    return edit ? {...instance, selectedConfiguration: {...instance.selectedConfiguration, ...edit.values}} : instance;
  })};
  assert.equal(JSON.stringify(template), before, "The production template is unchanged.");
  const original = parseSystemDataManifest(workspaceId, releaseId, "service-request", before),
    revised = parseSystemDataManifest(workspaceId, releaseId, "service-request", JSON.stringify(manifest)); assert.ok(original && revised);
  for (const action of ["create", "read"] as const) assert.deepEqual(revised.rolesByAction[action], [...original.rolesByAction[action], "operator"]);
  for (const action of ["update", "list"] as const) assert.deepEqual(revised.rolesByAction[action], original.rolesByAction[action]);
  assert.deepEqual(revised.unmaskRoles, original.unmaskRoles); assert.deepEqual(revised.descriptor.fields, original.descriptor.fields);
  assert.equal((await request("/api/systems/data/records/create", "record.operator")).status, 200);
  const operator = await request("/api/systems/data/record"); assert.equal(operator.status, 200);
  assert.equal(operator.body.value.values.confidentialNotes, undefined);
  assert.equal((await request("/api/systems/data/records/update")).status, 403);
  assert.equal((await request("/api/systems/data/records")).status, 403); assert.equal(creates, 2);
});

test("normal data diagnostics contain only bounded numeric status and a boolean", () => {
  assert.deepEqual(normalSystemDataStatus(403, false), {status: 403, ok: false});
  assert.deepEqual(normalSystemDataStatus(200, true), {status: 200, ok: true});
  let traps = 0; const active = new Proxy({}, {getPrototypeOf() {traps++; throw Error("PRIVATE");}});
  for (const value of [active, "PRIVATE", 99, 600, 200.5, NaN]) assert.throws(() => normalSystemDataStatus(value, false));
  assert.throws(() => normalSystemDataStatus(200, "PRIVATE")); assert.equal(traps, 0);
});
function valid(): NodeJS.ProcessEnv {return {
  NODE_ENV: "test", MANAGED_REFERENCE_SYSTEM_WORKFLOW: "1", POSTGRES_SSL_MODE: "disable",
  MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL: `postgresql://postgres:${secret}@127.0.0.1:15432/qualification_admin`,
  DATABASE_URL: `postgresql://aisb_q_runtime_${identity}:${secret}@127.0.0.1:15432/aisb_q_${identity}`,
  SERVER_RUNTIME_ROOT: path.resolve("artifacts/qualification/visual-composer/d", `managed-${identity}`, "runtime"),
};}

test("ordinary Managed fixtures have no provisioning override", () => {
  assert.equal(readManagedSystemQualificationConfiguration({}), undefined);
  assert.equal(readManagedSystemQualificationConfiguration({NODE_ENV: "production", DATABASE_URL: "private"}), undefined);
});

test("the exact test instance separates original application and provisioner identities without side effects", () => {
  const env = valid(), before = {...env}, result = readManagedSystemQualificationConfiguration(env);
  assert.ok(result); assert.deepEqual(env, before);
  assert.equal(result.provisioningUrl, env.MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL);
  assert.equal(result.credentialRoot, path.join(env.SERVER_RUNTIME_ROOT!, "system-runtime-secrets"));
  assert.notEqual(new URL(env.DATABASE_URL!).username, new URL(result.provisioningUrl).username);
});

test("production, ambiguous opt-ins, other fixture modes and malformed credentials fail with fixed redacted errors", () => {
  const cases: NodeJS.ProcessEnv[] = [
    {NODE_ENV: "production"}, {MANAGED_REFERENCE_SYSTEM_WORKFLOW: undefined}, {MANAGED_REFERENCE_SYSTEM_WORKFLOW: "0"},
    {MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL: undefined}, {MANAGED_REFERENCE_PROVIDED_DATASETS: "1"},
    {MANAGED_REFERENCE_PROVIDED_DATASETS: "0"}, {POSTGRES_SSL_MODE: "prefer"},
    {MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL: "private-invalid-url"},
    {DATABASE_URL: "private-invalid-url"}, {SERVER_RUNTIME_ROOT: path.resolve("runtime")},
    {SERVER_RUNTIME_ROOT: path.join("relative", `managed-${identity}`, "runtime")},
  ];
  for (const change of cases) assert.throws(() => readManagedSystemQualificationConfiguration({...valid(), ...change}),
    {message: "The isolated Managed System fixture configuration is invalid."});
});

test("provisioning cannot target another server, database, role, app identity or decorated URL", () => {
  const env = valid();
  for (const field of ["MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL", "DATABASE_URL"] as const) {
    const alterations = [
      (url: URL) => {url.hostname = "example.invalid";}, (url: URL) => {url.port = "15433";},
      (url: URL) => {url.protocol = "redis:";}, (url: URL) => {url.pathname = "/another";},
      (url: URL) => {url.username = "unrelated";}, (url: URL) => {url.password = "private-invalid";},
      (url: URL) => {url.search = "?private=true";}, (url: URL) => {url.hash = "#private";},
    ];
    for (const alter of alterations) {
      const url = new URL(env[field]!); alter(url);
      assert.notEqual(url.href, env[field], "A negative test must actually change the input URL.");
      assert.throws(() => readManagedSystemQualificationConfiguration({...env, [field]: url.href}),
        {message: "The isolated Managed System fixture configuration is invalid."});
    }
  }
  assert.throws(() => readManagedSystemQualificationConfiguration({...env,
    SERVER_RUNTIME_ROOT: path.resolve("artifacts/qualification/visual-composer/d", `managed-${"c".repeat(32)}`, "runtime")}),
  {message: "The isolated Managed System fixture configuration is invalid."});
});

test("Root capture removes the private provisioner before host/preparer/worker environment copies", () => {
  const env = valid(); env.UNRELATED_SYNTHETIC_SETTING = "preserved";
  const expected = readManagedSystemQualificationConfiguration(env);
  const configuration = takeManagedSystemQualificationConfiguration(env);
  assert.deepEqual(configuration, expected);
  assert.ok(configuration?.provisioningUrl.includes(secret));
  for (const copy of [env, {...env}, {...env, PYTHON_RUNTIME_COMMAND: "synthetic-worker"}]) {
    assert.equal("MANAGED_REFERENCE_SYSTEM_WORKFLOW" in copy, false);
    assert.equal("MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL" in copy, false);
    assert.equal(copy.DATABASE_URL, valid().DATABASE_URL);
    assert.equal(copy.UNRELATED_SYNTHETIC_SETTING, "preserved");
  }
  assert.equal(takeManagedSystemQualificationConfiguration(env), undefined, "Captured authority is not inherited or silently recaptured.");
});

function normalReadinessFixture() {return {
  systemId: "system.synthetic", systemRevisionId: "revision.synthetic", systemName: "Synthetic private name",
  revisionNumber: 2, targetLabel: "Synthetic private host", status: "ready",
  checks: ["saved", "active", "current", "valid", "implementations"].map(id =>
    ({id, status: "passed", label: "Synthetic private label", message: "Synthetic private diagnostic"})),
};}
const readinessTarget = {systemId: "system.synthetic", revisionId: "revision.synthetic"};
test("normal readiness diagnostic retains only five finite checks, never private source or text", () => {
  const raw = normalReadinessFixture(), facts = normalSystemReadiness(raw, readinessTarget);
  assert.deepEqual(facts, {ready: true, checks: raw.checks.map(({id, status}) => ({id, status}))});
  const serialized = JSON.stringify(facts);
  for (const excluded of [raw.systemId, raw.systemRevisionId, raw.systemName, raw.targetLabel,
    raw.checks[0]!.label, raw.checks[0]!.message]) assert.equal(serialized.includes(excluded), false);
  raw.status = "blocked"; raw.checks[4]!.status = "blocked";
  assert.equal(normalSystemReadiness(raw, readinessTarget).ready, false);
});
test("foreign, contradictory, unknown and active readiness values never become diagnostic success", () => {
  for (const alter of [
    (v: ReturnType<typeof normalReadinessFixture>) => {v.systemId = "system.foreign";},
    (v: ReturnType<typeof normalReadinessFixture>) => {v.systemRevisionId = "revision.foreign";},
    (v: ReturnType<typeof normalReadinessFixture>) => {v.checks[0]!.id = "private-unknown";},
    (v: ReturnType<typeof normalReadinessFixture>) => {v.checks[0]!.id = "active";},
    (v: ReturnType<typeof normalReadinessFixture>) => {v.checks[0]!.status = "blocked";},
    (v: ReturnType<typeof normalReadinessFixture>) => {v.status = "blocked";},
    (v: ReturnType<typeof normalReadinessFixture>) => {v.checks.pop();},
    (v: ReturnType<typeof normalReadinessFixture>) => {Object.assign(v, {privateExtra: "Synthetic private value"});},
  ]) {const value = normalReadinessFixture(); alter(value); assert.throws(() => normalSystemReadiness(value, readinessTarget));}
  let traps = 0;
  assert.throws(() => normalSystemReadiness(new Proxy({}, {ownKeys() {traps++; return [];}}), readinessTarget));
  assert.throws(() => normalSystemReadiness({get systemId() {traps++; return "system.synthetic";}}, readinessTarget));
  assert.equal(traps, 0);
});

function progressFixture(t: TestContext, initialize = true, budget?: Parameters<typeof createManagedSystemProgress>[5]) {
  const parent = fs.realpathSync(os.tmpdir()), root = fs.realpathSync(fs.mkdtempSync(path.join(parent, "managed-progress-")));
  const profile = path.join(root, "artifacts/qualification/visual-composer/d/managed-" + "a".repeat(32));
  fs.mkdirSync(profile, {recursive: true});
  let progress: ReturnType<typeof createManagedSystemProgress> | undefined;
  t.after(() => {progress?.close(); assert.ok(root.startsWith(parent + path.sep + "managed-progress-")); fs.rmSync(root, {recursive: true});});
  let now = 0;
  const create = () => createManagedSystemProgress(root, profile, "source." + "a".repeat(64), 0, () => now, budget);
  progress = initialize ? create() : undefined;
  const slots = [0, 1].map(slot => path.join(profile, `managed-system-progress-${slot}.json`));
  const frames = () => slots.flatMap(file => {try {const frame = decodeManagedSystemProgress(fs.readFileSync(file, "utf8")); return frame ? [frame] : [];} catch {return [];}});
  return {root, profile, create, progress, slots, frames, setNow(value: number) {now = value;}};
}

test("Managed progress keeps bounded detached tails and a previous durable slot", t => {
  const f = progressFixture(t), times = Array.from({length: 100}, (_, index) => index);
  const flags = {fixed_data_tests_and_report_cleanup: true}; let privateReads = 0;
  Object.defineProperty(flags, "privatePayload", {get() {privateReads++; throw Error("PRIVATE");}});
  for (let index = 0; index < 256; index++) {
    flags.fixed_data_tests_and_report_cleanup = index === 255;
    f.setNow(index); f.progress!.record(`phase-${index}`, times, flags);
  }
  times[99] = 999; flags.fixed_data_tests_and_report_cleanup = false;
  const frames = f.frames().sort((a, b) => b.sequence - a.sequence), last = frames[0];
  assert.equal(last.sequence, 256); assert.equal(last.phases.length, 64);
  assert.deepEqual(last.phases.at(-1), {stage: "phase-255", elapsed_ms: 255});
  assert.deepEqual(last.step_response_times_ms, Array.from({length: 64}, (_, index) => index + 36));
  assert.deepEqual(last.evidence, {fixed_data_tests_and_report_cleanup: true}); assert.equal(privateReads, 0);
  for (const slot of f.slots) {assert.ok(fs.statSync(slot).size <= MANAGED_SYSTEM_PROGRESS_BYTES); assert.ok(!fs.readFileSync(slot, "utf8").includes("PRIVATE"));}
  f.progress!.close();
  const newest = f.slots.find(file => JSON.parse(fs.readFileSync(file, "utf8")).sequence === 256)!;
  fs.writeFileSync(newest, JSON.stringify({...last, evidence: frames[1]!.evidence}));
  assert.equal(decodeManagedSystemProgress(fs.readFileSync(newest, "utf8")), undefined, "A newer prefix with an older valid Boolean suffix must fail its complete-frame checksum.");
  assert.equal(Math.max(...f.frames().map(frame => frame.sequence)), 255);
  fs.writeFileSync(newest, "{");
  assert.equal(Math.max(...f.frames().map(frame => frame.sequence)), 255, "An interrupted latest slot leaves the preceding complete frame.");
});

test("Managed soft stop refuses a new dispatch without interrupting work or preventing cleanup", t => {
  const f = progressFixture(t);
  f.setNow(MANAGED_SYSTEM_SOFT_STOP_MS - 1); f.progress!.beforeDispatch();
  f.setNow(MANAGED_SYSTEM_SOFT_STOP_MS);
  assert.throws(() => f.progress!.beforeDispatch(), ManagedSystemProgressBudgetError);
  assert.equal(f.frames().at(-1)!.dispatch_stopped, true);
  f.setNow(0); assert.throws(() => f.progress!.beforeDispatch(), ManagedSystemProgressBudgetError);
  f.setNow(MANAGED_SYSTEM_SOFT_STOP_MS + 1); f.progress!.record("cleanup", [], {original_host_closed: true});
  f.progress!.close(); f.progress!.close(); assert.throws(() => f.progress!.beforeDispatch(), /progress is unavailable/);
});

test("the explicit Managed Asset assistant budget permits more time and still retires cleanly", t => {
  const fixture = progressFixture(t, true, "asset-assistant");
  fixture.setNow(MANAGED_SYSTEM_SOFT_STOP_MS);
  assert.equal(fixture.progress!.beforeDispatch(), MANAGED_ASSET_ASSISTANT_SOFT_STOP_MS - MANAGED_SYSTEM_SOFT_STOP_MS);
  fixture.setNow(MANAGED_ASSET_ASSISTANT_SOFT_STOP_MS - 1);
  assert.equal(fixture.progress!.beforeDispatch(), 1);
  fixture.setNow(MANAGED_ASSET_ASSISTANT_SOFT_STOP_MS);
  assert.throws(() => fixture.progress!.beforeDispatch(), ManagedSystemProgressBudgetError);
  fixture.setNow(MANAGED_ASSET_ASSISTANT_SOFT_STOP_MS + 1);
  fixture.progress!.record("cleanup", [], {original_host_closed: true});
  assert.equal(fixture.frames().at(-1)!.evidence.original_host_closed, true);
});

test("only the matching explicit Asset assistant uses the revised time target", async () => {
  for (const [host, revised, duration, expected] of [
    ["managed", "managed", 900_000, true], ["managed", "managed", 900_001, false],
    ["desktop", "desktop", 900_000, true], ["desktop", "desktop", 900_001, false],
    ["managed", undefined, 420_001, false], ["desktop", undefined, 360_001, false],
    ["desktop", "managed", 360_001, false], ["managed", "desktop", 420_001, false],
  ] as const) {
    let now = 0;
    const observation = createAssistantAssetObservation(host, () => now, revised);
    await observation.countCall(async () => ({ok: true}))("aisb_host_describe");
    now = duration;
    assert.equal(observation.finish(result => assert.equal(result.elapsedMs, duration)), expected);
  }
});

test("Managed progress refuses existing files, foreign profiles and active diagnostic fields", t => {
  const occupied = progressFixture(t, false);
  fs.writeFileSync(occupied.slots[0]!, "retained", {flag: "wx"});
  assert.throws(occupied.create, /progress is unavailable/); assert.equal(fs.readFileSync(occupied.slots[0]!, "utf8"), "retained");
  assert.throws(() => createManagedSystemProgress(occupied.root, path.dirname(occupied.profile), "source." + "a".repeat(64), 0, () => 0));
  const f = progressFixture(t); let traps = 0;
  const active = new Proxy([], {get() {traps++; throw Error("PRIVATE");}});
  assert.throws(() => f.progress!.record("safe", active, {}));
  const times: number[] = []; Object.defineProperty(times, "0", {get() {traps++; throw Error("PRIVATE");}});
  assert.throws(() => f.progress!.record("safe", times, {}));
  const flags = Object.defineProperty({}, "original_host_closed", {get() {traps++; throw Error("PRIVATE");}});
  assert.throws(() => f.progress!.record("safe", [], flags)); assert.equal(traps, 0);
  for (const stage of ["bad/path", "bad\\path", "x".repeat(81)]) assert.throws(() => f.progress!.record(stage, [], {}), /progress is unavailable/);
  for (const value of [-1, NaN, 900001]) assert.throws(() => f.progress!.record("safe", [value], {}));
});

test("Managed progress stops on a changed output identity and a backward clock", t => {
  const f = progressFixture(t); f.progress!.record("ready", [], {});
  fs.renameSync(f.slots[1]!, path.join(f.profile, "retained-progress.json")); fs.writeFileSync(f.slots[1]!, "foreign", {flag: "wx"});
  assert.throws(() => f.progress!.record("changed", [], {}), /progress is unavailable/);
  assert.equal(fs.readFileSync(f.slots[1]!, "utf8"), "foreign"); f.progress!.close();
  const clock = progressFixture(t); clock.setNow(100); clock.progress!.beforeDispatch(); clock.setNow(99);
  assert.throws(() => clock.progress!.beforeDispatch(), /progress is unavailable/);
});

test("Managed progress closes a newly acquired descriptor if its first observation fails", t => {
  const f = progressFixture(t, false), original = mutableFs.fstatSync; let descriptor = -1;
  const replaced = t.mock.method(mutableFs, "fstatSync", (fd: number) => {descriptor = fd; throw Error("Synthetic observation failure");});
  try {assert.throws(f.create, /progress is unavailable/);} finally {replaced.mock.restore();}
  assert.ok(descriptor >= 0); assert.throws(() => original(descriptor), {code: "EBADF"});
  assert.equal(fs.readFileSync(f.slots[0]!, "utf8"), "", "Owned bytes remain preserved after creation failure.");
});


test("Managed request diagnostics preserve original fixed errors and classify by identity only", () => {
  const cases = {
    "qualification.managed-http-timeout": "Managed request timed out.",
    "qualification.managed-response-bound": "Managed response exceeds bound.",
    "qualification.managed-response-json": "Managed response is not JSON.",
  } as const;
  for (const [code, message] of Object.entries(cases)) {
    const error = createManagedReferenceHttpFailure(code as keyof typeof cases);
    assert.equal(Object.getPrototypeOf(error), Error.prototype);
    assert.equal(error.message, message); assert.equal(readManagedReferenceHttpFailure(error), code);
    assert.equal(readManagedReferenceHttpFailure(error), code);
    assert.equal(readManagedReferenceHttpFailure(new Error(message)), undefined);
    assert.equal(readManagedReferenceHttpFailure(new Error("Wrapper", {cause: error})), undefined);
    assert.equal(readManagedReferenceHttpFailure(new Proxy(error, {})), undefined);
  }
});

test("Managed request classification executes no getters, coercion or Proxy traps", () => {
  let traps = 0; const active = () => {traps++; throw Error("PRIVATE");};
  const fake = Object.create(Error.prototype, {message: {get: active}, code: {get: active}, stack: {get: active}});
  const proxy = new Proxy({}, {get: active, ownKeys: active, getPrototypeOf: active});
  for (const value of [fake, proxy, null, undefined, "PRIVATE", 1, [], () => {}])
    assert.equal(readManagedReferenceHttpFailure(value), undefined);
  assert.throws(() => createManagedReferenceHttpFailure(proxy as never), /diagnostic code is unavailable/);
  assert.throws(() => createManagedReferenceHttpFailure("__proto__" as never), /diagnostic code is unavailable/);
  assert.equal(traps, 0);
});


const renewalHost = "10000000-0000-4000-8000-000000000000";
assert.ok(isHeadlessHostIncarnationId(renewalHost));
const renewalAttempt = {
  hostIncarnationId: renewalHost,
  workspaceId: createWorkspaceId("workspace.renewal"),
  windowId: "10000000-0000-4000-8000-000000000001",
  uiIncarnationId: "10000000-0000-4000-8000-000000000002",
  requestId: "10000000-0000-4000-8000-000000000003",
  attemptId: "10000000-0000-4000-8000-000000000004",
} as const;
const renewalTarget = {...renewalAttempt, leaseId: "10000000-0000-4000-8000-000000000005", generation: 1};
const renewalRequest = {target: renewalAttempt, status: "active", expiresAt: 1,
  agentSessionId: "10000000-0000-4000-8000-000000000006", taskId: "10000000-0000-4000-8000-000000000007"};
const exactRenewal = {ok: true, value: {kind: "request", request: renewalRequest, lease: renewalTarget}};

test("saved view renewals require the same active lease and preserve an exact denial", () => {
  assert.doesNotThrow(() => assertManagedSystemWindowRenewal(exactRenewal, renewalTarget));
  for (const code of ["headless.unavailable", "headless.forbidden", "headless.operation-capacity", "headless.operation-unconfirmed"] as const) {
    assert.throws(() => assertManagedSystemWindowRenewal({ok: false, code}, renewalTarget), error =>
      error instanceof AssetWorkflowDiagnosticError && error.code === code && error.receivedOk === false &&
      error.denialShapeValid === true);
  }
  for (const [reply, code] of [
    [{ok: true, value: {kind: "ended"}}, "qualification.window-renewal-ended"],
    [{ok: true, value: {kind: "request", request: renewalRequest}}, "qualification.window-renewal-missing-lease"],
    [{...exactRenewal, value: {...exactRenewal.value, lease: {...renewalTarget, generation: 2}}}, "qualification.window-renewal-target-mismatch"],
    [{ok: false, code: "headless.unavailable", unexpected: true}, "qualification.window-renewal-shape"],
    [{ok: true, value: {kind: "context"}}, "qualification.window-renewal-shape"],
  ] as const) {
    assert.throws(() => assertManagedSystemWindowRenewal(reply, renewalTarget), error =>
      error instanceof ManagedSystemWindowRenewalError && error.code === code);
  }
});

test("saved view renewal diagnostics do not invoke active input or expose private fields", () => {
  let traps = 0;
  const active = () => {traps++; throw Error("PRIVATE");};
  const proxy = new Proxy({}, {get: active, ownKeys: active, getPrototypeOf: active});
  for (const invalid of [proxy, Object.defineProperty({}, "ok", {get: active}), {...exactRenewal, privatePayload: "PRIVATE"}]) {
    assert.throws(() => assertManagedSystemWindowRenewal(invalid, renewalTarget), error =>
      error instanceof ManagedSystemWindowRenewalError && error.code === "qualification.window-renewal-shape" &&
      !JSON.stringify(error).includes("PRIVATE") && !error.message.includes("PRIVATE"));
  }
  assert.equal(traps, 0);
});

const observedBuildIntent = {action: "show-system-evidence", evidenceTarget: {systemId: "system.saved",
  revisionId: "revision.saved", kind: "build", buildId: "build.saved", expectedBuildRevision: 1}};
const exactObservedBuild = {ok: true, value: {kind: "context", context: {view: "system-evidence", ready: true,
  dirtyNavigationBlocked: false, selection: observedBuildIntent}}};

test("saved view context requires the exact full evidence intent and records no resource identity", () => {
  const diagnostics = createManagedSystemContextDiagnostics();
  assert.equal(diagnostics.read(exactObservedBuild, observedBuildIntent, 4), true);
  assert.deepEqual(diagnostics.snapshot(), [{view_index: 4, result: "context", view: "system-evidence", ready: true,
    dirty: false, selection_action: "show-system-evidence", evidence_kind: "build", view_matches: true, selection_matches: true, exact: true}]);
  const stale = {...exactObservedBuild, value: {...exactObservedBuild.value, context: {...exactObservedBuild.value.context,
    selection: {...observedBuildIntent, evidenceTarget: {...observedBuildIntent.evidenceTarget, buildId: "build.other"}}}}};
  assert.equal(diagnostics.read(stale, observedBuildIntent, 4), undefined);
  assert.equal(diagnostics.snapshot().at(-1)?.result, "context");
  assert.ok(!JSON.stringify(diagnostics.snapshot()).includes("system.saved"));
  assert.ok(!JSON.stringify(diagnostics.snapshot()).includes("build.other"));
});

test("saved view context propagates permission and host denials before any observation wait", async () => {
  for (const code of ["headless.forbidden", "headless.host-changed", "headless.operation-capacity"] as const) {
    const diagnostics = createManagedSystemContextDiagnostics(); let reads = 0;
    await assert.rejects(observeSystemState(async () => {reads++; return diagnostics.read({ok: false, code}, observedBuildIntent, 4);},
      async () => assert.fail("A real denial must never become passive waiting.")),
      error => error instanceof AssetWorkflowDiagnosticError);
    assert.equal(reads, 1); assert.deepEqual(diagnostics.snapshot(), [{view_index: 4, result: "denied", code}]);
  }
});

test("saved view context waits only for explicit passive unavailability or valid not-yet-exact contexts", () => {
  const diagnostics = createManagedSystemContextDiagnostics();
  assert.equal(diagnostics.read({ok: false, code: "headless.unavailable"}, observedBuildIntent, 4), undefined);
  assert.equal(diagnostics.read({ok: true, value: {kind: "context"}}, observedBuildIntent, 4), undefined);
  for (let index = 0; index < 100; index++) assert.equal(diagnostics.read({ok: true, value: {kind: "context",
    context: {view: "other", ready: false, dirtyNavigationBlocked: false}}}, observedBuildIntent, 4), undefined);
  assert.equal(diagnostics.snapshot().length, 32);
  const snapshot = diagnostics.snapshot(); snapshot.length = 0;
  assert.equal(diagnostics.snapshot().length, 32);
  assert.equal(diagnostics.read(exactObservedBuild, observedBuildIntent, 4), true);
  assert.equal(diagnostics.snapshot().length, 32);
});

test("saved view context rejects malformed, extra and active values without exposing or invoking them", () => {
  let traps = 0; const active = () => {traps++; throw Error("PRIVATE");};
  const proxy = new Proxy({}, {get: active, ownKeys: active, getPrototypeOf: active});
  for (const invalid of [proxy, Object.defineProperty({}, "ok", {get: active}), {ok: false, code: "unknown"},
    {...exactObservedBuild, privatePayload: "PRIVATE"}, {ok: true, value: {kind: "windows", windows: []}}]) {
    const diagnostics = createManagedSystemContextDiagnostics();
    assert.throws(() => diagnostics.read(invalid, observedBuildIntent, 4), ManagedSystemContextShapeError);
    assert.deepEqual(diagnostics.snapshot(), [{view_index: 4, result: "malformed"}]);
  }
  const diagnostics = createManagedSystemContextDiagnostics();
  assert.throws(() => diagnostics.read(exactObservedBuild, proxy, 4), ManagedSystemContextShapeError);
  assert.throws(() => diagnostics.read(exactObservedBuild, observedBuildIntent, NaN), ManagedSystemContextShapeError);
  assert.equal(traps, 0); assert.ok(!JSON.stringify(diagnostics.snapshot()).includes("PRIVATE"));
});
