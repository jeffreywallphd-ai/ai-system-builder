import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {readManagedSystemQualificationConfiguration, takeManagedSystemQualificationConfiguration} from "../visual-composer/managed-system-runtime-configuration";
import {normalSystemReadiness} from "../visual-composer/managed-headless-system-workflow";

const identity = "a".repeat(32), secret = "b".repeat(64);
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
