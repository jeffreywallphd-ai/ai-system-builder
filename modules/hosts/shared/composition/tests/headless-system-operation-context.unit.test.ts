import assert from "node:assert/strict";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildDigest} from "../../../../contracts/system-build";
import {normalizeSystemDeploymentId, normalizeSystemDeploymentRunId,
  type SystemDeployment, type SystemDeploymentRun, type SystemDeploymentCapabilityPolicy} from "../../../../contracts/system-deployment";
import {composeHeadlessSystemOperationContext, HeadlessSystemOperationContextError,
  HEADLESS_SYSTEM_OPERATION_CONTEXT_ROWS, type HeadlessSystemOperationContextPorts,
  type HeadlessSystemOperationContextTarget} from "../headlessSystemOperationContext";

const organizationId = createOrganizationId("organization.operation-context"), workspaceId = createWorkspaceId("workspace.operation-context"),
  releaseId = normalizeSystemReleaseId("release.current"), previousReleaseId = normalizeSystemReleaseId("release.previous");
const policy: SystemDeploymentCapabilityPolicy = {allowedCapabilities: [], allowedSecretReferences: [], egress: {mode: "deny-all", allowedOrigins: []},
  quotas: {maximumRunSeconds: 60, maximumMemoryMiB: 256, maximumOutputBytes: 1024, maximumConcurrentRuns: 1}};
function deployment(id = "deployment.current", release = releaseId, status: SystemDeployment["status"] = "active"): SystemDeployment {
  return {deploymentId: normalizeSystemDeploymentId(id), organizationId, workspaceId, releaseId: release,
    releaseDigest: normalizeSystemBuildDigest("sha256:" + "a".repeat(64)), runtimeInstanceId: "runtime.instance" as SystemDeployment["runtimeInstanceId"],
    hostTargetId: "local-desktop", deploymentProfile: "local-desktop", status, revision: 0,
    policy: structuredClone(policy), health: {status: "ready", checkedAt: "2026-12-04T00:00:00Z", diagnostics: []},
    installedAt: "2026-12-04T00:00:00Z", installedBy: "synthetic", updatedAt: "2026-12-04T00:00:00Z", compatibility: {} as SystemDeployment["compatibility"]};
}
function run(id: string, owner = deployment(), status: SystemDeploymentRun["status"] = "running"): SystemDeploymentRun {
  return {runId: normalizeSystemDeploymentRunId(id), deploymentId: owner.deploymentId, organizationId, workspaceId, releaseId: owner.releaseId,
    status, revision: 0, cancellationRequested: false, requestedCapabilities: [], requestedSecretReferences: [], requestedEgressOrigins: [], diagnostics: [],
    createdAt: "2026-12-04T00:00:00Z", requestedBy: "synthetic"};
}
function fixture(action: HeadlessSystemOperationContextTarget["action"] = "start") {
  const state = {live: true, calls: [] as string[], current: action === "install" ? undefined : deployment() as SystemDeployment | undefined,
    previous: undefined as SystemDeployment | undefined, candidates: [] as readonly SystemDeployment[], runs: [] as readonly SystemDeploymentRun[],
    priorRuns: [] as readonly SystemDeploymentRun[], hook: undefined as ((method: string) => void | Promise<void>) | undefined};
  const target: HeadlessSystemOperationContextTarget = {workspaceId, releaseId, action, hostTargetId: "local-desktop", deploymentProfile: "local-desktop", installationPolicy: structuredClone(policy)};
  const note = async (name: string) => {state.calls.push(name); await state.hook?.(name);};
  const ports: HeadlessSystemOperationContextPorts = {
    async readCurrentDeployment(org, workspace, release, host) {
      assert.equal(org, organizationId); assert.equal(workspace, workspaceId); assert.equal(release, releaseId); assert.equal(host, target.hostTargetId);
      await note("current"); return state.current;
    }, async readDeployment(org, workspace, id) {
      assert.equal(org, organizationId); assert.equal(workspace, workspaceId); assert.equal(id, state.current?.previousDeploymentId);
      await note("previous"); return state.previous;
    }, async listDeployments(org, workspace) {
      assert.equal(org, organizationId); assert.equal(workspace, workspaceId); await note("list"); return state.candidates;
    }, async listRuns(org, workspace, id) {
      assert.equal(org, organizationId); assert.equal(workspace, workspaceId); await note("runs");
      return id === state.current?.deploymentId ? state.runs : state.priorRuns;
    },
  };
  const reader = composeHeadlessSystemOperationContext({organizationId, deployments: ports});
  return {state, target, ports, reader, read: () => reader.read(target, async () => state.live)};
}
const fails = (code: HeadlessSystemOperationContextError["code"]) => (error: unknown) =>
  error instanceof HeadlessSystemOperationContextError && error.code === code && !/PRIVATE/.test(error.message);

test("current context preserves zero revisions and binds the exact original first active run", async () => {
  const f = fixture("stop"); f.state.runs = [run("run.done", f.state.current, "succeeded"), run("run.queued", f.state.current, "queued"), run("run.running")];
  const first = await f.read(); assert.equal(first.activeRun?.runId, "run.queued"); assert.equal(first.activeRun.revision, 0);
  assert.equal(first.current?.revision, 0); assert.deepEqual(first.effectivePolicy, policy); assert.ok(Object.isFrozen(first));
  f.state.runs = [run("run.replacement", f.state.current, "queued"), run("run.running")];
  const second = await f.read(); assert.notDeepEqual(first, second); assert.equal(second.activeRun?.revision, 0);
  f.state.runs = []; await assert.rejects(f.read(), fails("headless.stale"));
});

test("Install selects the original first active matching profile and never skips an unsupported foreign host", async () => {
  const f = fixture("install"), prior = deployment("deployment.previous", previousReleaseId);
  f.state.candidates = [{...deployment("deployment.other", previousReleaseId), deploymentProfile: "campus-server"},
    deployment("deployment.inactive", previousReleaseId, "inactive"), prior, deployment("deployment.later", previousReleaseId)];
  f.state.priorRuns = [run("run.z", prior), run("run.a", prior, "queued"), run("run.ended", prior, "cancelled")];
  const value = await f.read(); assert.equal(value.current, null); assert.equal(value.previous?.deploymentId, prior.deploymentId);
  assert.equal(value.affectedReleaseId, previousReleaseId); assert.deepEqual(value.previousActiveRuns.map(run => run.runId), ["run.a", "run.z"]);
  assert.deepEqual(f.state.calls, ["current", "list", "runs"]);
  f.state.candidates = [{...prior, hostTargetId: "different-host"}, prior];
  await assert.rejects(f.read(), fails("headless.source-not-ready"));
});

test("Activate binds the exact stored prior pointer while preserving missing and inactive original no-effects cases", async () => {
  const f = fixture("activate"); f.state.current = {...f.state.current!, previousDeploymentId: normalizeSystemDeploymentId("deployment.previous")};
  assert.equal((await f.read()).previous, null);
  f.state.previous = deployment("deployment.previous", previousReleaseId, "inactive");
  const inactive = await f.read(); assert.equal(inactive.previous?.status, "inactive"); assert.equal(inactive.affectedReleaseId, null);
  f.state.previous = {...f.state.previous, status: "active"}; f.state.priorRuns = [run("run.previous", f.state.previous)];
  const active = await f.read(); assert.equal(active.affectedReleaseId, previousReleaseId); assert.equal(active.previousActiveRuns.length, 1);
  f.state.previous = {...f.state.previous, deploymentId: normalizeSystemDeploymentId("deployment.foreign")};
  await assert.rejects(f.read(), fails("headless.source-not-ready"));
});

test("original legacy host fallback stays lazy and selected private fields are never traversed", async () => {
  const legacy = fixture(); delete (legacy.state.current as any).hostTargetId; assert.equal((await legacy.read()).current?.hostTargetId, "local-desktop");
  const explicit = fixture(); let traps = 0;
  Object.defineProperty(explicit.state.current, "launchDescriptor", {enumerable: true, get() {traps++; throw Error("PRIVATE descriptor");}});
  assert.equal((await explicit.read()).current?.hostTargetId, "local-desktop"); assert.equal(traps, 0);
  Object.defineProperty(explicit.state.current, "deploymentProfile", {enumerable: true, get() {traps++; throw Error("PRIVATE profile");}});
  await assert.rejects(explicit.read(), fails("headless.unavailable")); assert.equal(traps, 0);
  const active = fixture(); Object.defineProperty(active.state.current, "policy", {enumerable: true, get() {traps++; return policy;}});
  await assert.rejects(active.read(), fails("headless.unavailable")); assert.equal(traps, 0);
});

test("foreign current/run/previous scope and invalid original metadata deny", async () => {
  for (const key of ["organizationId", "workspaceId", "releaseId", "hostTargetId"]) {
    const f = fixture(); (f.state.current as any)[key] = "foreign";
    await assert.rejects(f.read(), fails("headless.source-not-ready"));
  }
  for (const key of ["organizationId", "workspaceId", "releaseId", "deploymentId"]) {
    const f = fixture("stop"), bad = run("run.foreign"); (bad as any)[key] = "foreign"; f.state.runs = [bad];
    await assert.rejects(f.read(), fails("headless.source-not-ready"));
  }
  const negative = fixture(); (negative.state.current as any).revision = -1;
  await assert.rejects(negative.read(), fails("headless.unavailable"));
  const duplicate = fixture("stop"); duplicate.state.runs = [run("run.same"), run("run.same")];
  await assert.rejects(duplicate.read(), fails("headless.unavailable"));
});

test("bounded collections, sparse and Proxy payloads deny before active reflection", async () => {
  const many = fixture("install"); many.state.candidates = Array(HEADLESS_SYSTEM_OPERATION_CONTEXT_ROWS + 1).fill(deployment());
  await assert.rejects(many.read(), fails("headless.unavailable"));
  const sparse = fixture("stop"); sparse.state.runs = Array(1);
  await assert.rejects(sparse.read(), fails("headless.unavailable"));
  let traps = 0; const proxy = fixture(); proxy.state.current = new Proxy(deployment(), {getOwnPropertyDescriptor() {traps++; throw Error("PRIVATE proxy");}});
  await assert.rejects(proxy.read(), fails("headless.unavailable")); assert.equal(traps, 0);
  // The trusted async port's Promise resolution reads `then` before our reader
  // receives its value. All subsequent active reflection must stay untouched.
  const rows = fixture("stop"); rows.state.runs = new Proxy([run("run.1")], {get(_target, key) {
    if (key === "then") return undefined; traps++; throw Error("PRIVATE array proxy");
  }});
  await assert.rejects(rows.read(), fails("headless.unavailable")); assert.equal(traps, 0);
});

test("lost authority across original awaits denies and captured ports cannot be swapped", async () => {
  const f = fixture(); f.state.hook = () => {f.state.live = false;};
  await assert.rejects(f.read(), fails("headless.forbidden")); assert.deepEqual(f.state.calls, ["current"]);
  const capture = fixture(); let substituted = 0;
  (capture.ports as any).readCurrentDeployment = async () => {substituted++; throw Error("PRIVATE replacement");};
  assert.ok((await capture.read()).current); assert.equal(substituted, 0);
  const error = fixture(); error.state.hook = () => {throw Error("PRIVATE backend failure");};
  await assert.rejects(error.read(), fails("headless.unavailable"));
});

test("missing or active configuration stays unavailable with no query calls", async () => {
  const f = fixture(); let traps = 0;
  const ports = {...f.ports}; Object.defineProperty(ports, "listRuns", {enumerable: true, get() {traps++; return f.ports.listRuns;}});
  await assert.rejects(composeHeadlessSystemOperationContext({organizationId, deployments: ports}).read(f.target, async () => true), fails("headless.unavailable"));
  const invalid = composeHeadlessSystemOperationContext({organizationId, deployments: {} as any});
  await assert.rejects(invalid.read(f.target, async () => true), fails("headless.unavailable"));
  assert.equal(traps, 0); assert.deepEqual(f.state.calls, []);
});
