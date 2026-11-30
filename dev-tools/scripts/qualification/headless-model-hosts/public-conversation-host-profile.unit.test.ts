import assert from "node:assert/strict";
import {link, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test, {type TestContext} from "node:test";
import type {CreatePythonRuntimePortOptions} from "../../../../modules/adapters/runtime/python";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {createOrganizationId} from "../../../../modules/contracts/organization";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {composeManagedAgentReads} from "../../../../modules/hosts/server/composition/composeManagedAgentReads";
import {boundedPublicTextRuntimeOptions, preparePublicTextHostObservation, PUBLIC_TEXT_NATIVE_PROFILE,
  readPublicTextHostOutcome, requirePublicTextHostMode, publicTextTaskPathId, readPublicTextWorkerStatus, readPublicTextHostDescription,
  type PublicTextHostMode, type PublicTextHostOutcome} from "./public-conversation-host-profile";

const entrySha256 = "a".repeat(64);
function passed(mode: PublicTextHostMode = "Desktop"): PublicTextHostOutcome {
  return {schema: "public-text-host-outcome-v1", mode, entrySha256, status: "passed", stage: "complete",
    statusObservations: 2, runtimeStarts: 1, responseCharacters: 4, exactSavedResponse: true, originalHostShutdownConfirmed: true,
    freshRootRemoved: true, managedDatabaseRemoved: mode === "Managed" ? true : null,
    managedContainerStopped: mode === "Managed" ? true : null, publicCode: null, runtimeTaskStatus: "succeeded",
    runtimeFailureCode: null, runtimeFailureClass: null, errorKind: null, modelQualityTested: false};
}
async function fixture(t: TestContext) {
  const parent = await realpath(tmpdir()), root = await realpath(await mkdtemp(path.join(parent, "public-text-ledger-")));
  const original = await lstat(root, {bigint: true}); await mkdir(path.join(root, ".local-codex"));
  t.after(async () => {
    const current = await lstat(root, {bigint: true});
    assert.ok(current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, original.dev); assert.equal(current.ino, original.ino);
    assert.equal(await realpath(root), root); assert.equal(path.dirname(root), parent);
    await rm(root, {recursive: true});
  });
  return {root, directory: path.join(root, ".local-codex/headless-public-text-host-feature")};
}

test("only the exact explicit flag and two fixed host modes select a feature", () => {
  for (const mode of ["Desktop", "Managed"] as const)
    assert.equal(requirePublicTextHostMode({ASB_RUN_PUBLIC_TEXT_HOSTS: "1", ASB_PUBLIC_TEXT_HOST: mode}), mode);
  for (const env of [{}, {ASB_RUN_PUBLIC_TEXT_HOSTS: "true", ASB_PUBLIC_TEXT_HOST: "Desktop"},
    {ASB_RUN_PUBLIC_TEXT_HOSTS: "1", ASB_PUBLIC_TEXT_HOST: "desktop"}, {ASB_RUN_PUBLIC_TEXT_HOSTS: "1", ASB_PUBLIC_TEXT_HOST: "other"}])
    assert.throws(() => requirePublicTextHostMode(env));
});

test("status observations recognize the original prefixed conversation task identifier", () => {
  const id = "conversation-text-generation-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  assert.equal(publicTextTaskPathId("/tasks/" + id), id);
  for (const name of ["/tasks/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "/tasks/model-download-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "/tasks/" + id + "/cancel", "/tasks/" + id + "?extra=1", "/other/" + id])
    assert.equal(publicTextTaskPathId(name), undefined);
});

test("original generic flat worker statuses preserve their exact text task identity", () => {
  const requestId = "conversation-text-generation-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const base = {requestId, taskType: "conversation-text-generation", status: "running", progress: null, data: null,
    error: null, startedAt: "synthetic", updatedAt: "synthetic", completedAt: null, metadata: {runtimeId: "python-sidecar"}};
  for (const status of ["queued", "running", "cancelled"]) assert.equal(readPublicTextWorkerStatus({...base, status}, requestId).status, status);
  const succeeded = readPublicTextWorkerStatus({...base, status: "succeeded", data: {assistantResponseText: "Synthetic exact reply."}}, requestId);
  assert.deepEqual(succeeded.data, {assistantResponseText: "Synthetic exact reply."});
  assert.ok(Object.isFrozen(succeeded) && Object.isFrozen(succeeded.data));
  const failed = readPublicTextWorkerStatus({...base, status: "failed", error: {code: "task_failed", message: "Synthetic failure",
    details: {diagnosticClass: "RuntimeError"}}}, requestId);
  assert.equal(failed.status, "failed"); assert.equal(failed.error?.code, "task_failed");
  for (const value of [{record: base}, {...base, requestId: "another"}, {...base, taskType: "train-model"},
    {...base, status: "unknown"}, {...base, status: "unsupported"}, {...base, progress: []}, {...base, secret: "never-diagnostic"},
    {...base, status: "succeeded"}, {...base, status: "succeeded", data: {assistantResponseText: ""}},
    {...base, status: "succeeded", data: {assistantResponseText: "x".repeat(8_001)}},
    {...base, status: "succeeded", data: {assistantResponseText: "Synthetic", unexpected: true}}])
    assert.throws(() => readPublicTextWorkerStatus(value, requestId), /^Error: The fixed public text qualification is unavailable\.$/);
  assert.throws(() => readPublicTextWorkerStatus(base, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"));
  let reads = 0;
  const active = Object.defineProperty({...base}, "requestId", {enumerable: true, get() {reads++; return requestId;}});
  assert.throws(() => readPublicTextWorkerStatus(active, requestId)); assert.equal(reads, 0);
});

test("original Managed discovery stays identity-only while scoped Desktop discovery includes its workspace", async () => {
  const hostIncarnationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" as HeadlessHostIncarnationId;
  const workspaceId = createWorkspaceId("public-text-fixture-workspace");
  const identity = {organizationId: createOrganizationId("public-text-fixture-org"), principalId: "public-text-fixture-principal",
    registeredClientId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", purpose: "agent" as const};
  let openings = 0;
  const unused = async (): Promise<never> => {openings++; throw Error("Discovery must not open workspace or runtime work.");};
  const original = composeManagedAgentReads({hostIncarnationId, contexts: {getCurrentOrganizationContext: () => identity},
    workspaces: {readWorkspace: unused}, authorization: {authorizeWorkspaceOperation: unused},
    systems: {read: {execute: unused}, listTemplates: {execute: unused}},
    getWorkflowMetadata: unused, readWorkflowRole: unused, getConversationStatus: unused});
  const described = await original({version: HEADLESS_CONTRACT_VERSION, operation: "host.describe", input: {}}, identity, () => true);
  assert.ok(described.ok && described.operation === "host.describe");
  assert.deepEqual(described.value.workspaces, []); assert.equal(openings, 0);
  assert.equal(readPublicTextHostDescription(described, "Managed", workspaceId), hostIncarnationId);
  assert.throws(() => readPublicTextHostDescription(described, "Desktop", workspaceId));
  const scoped = {...described, value: {...described.value, workspaces: [workspaceId]}};
  assert.equal(readPublicTextHostDescription(scoped, "Desktop", workspaceId), hostIncarnationId);
  assert.throws(() => readPublicTextHostDescription(scoped, "Managed", workspaceId));
  for (const change of [{version: "wrong"}, {hostIncarnationId: "wrong"}, {workspaces: ["foreign"]},
    {operations: ["host.describe"]}, {operations: [...described.value.operations, "conversation.send-approved-turn"]},
    {operations: [...described.value.operations, "host.describe"]}, {secret: "never-public"}])
    assert.throws(() => readPublicTextHostDescription({...described, value: {...described.value, ...change}}, "Managed", workspaceId));
  assert.throws(() => readPublicTextHostDescription({...described, operation: "workflows.prepare"}, "Managed", workspaceId));
  assert.throws(() => readPublicTextHostDescription({ok: false, code: "headless.forbidden"}, "Managed", workspaceId));
  assert.throws(() => readPublicTextHostDescription(described, "Other" as PublicTextHostMode, workspaceId));
  assert.equal(openings, 0);
});

test("trusted native configuration retains every original option except the mutually exclusive profile", () => {
  const verify = async () => true, prepare = async () => {}, env = {SYNTHETIC: "fixture"};
  const original: CreatePythonRuntimePortOptions = {client: {baseUrl: "http://127.0.0.1:1"},
    supervisor: {command: "unused", args: ["main.py"], env, verifyRuntimeEnvironment: verify,
      prepareRuntimeEnvironment: prepare, boundedLocalWorkerResourceProfile: {...PUBLIC_TEXT_NATIVE_PROFILE, profileId: "fixture-local"}}};
  const result = boundedPublicTextRuntimeOptions(original);
  assert.equal(result.client, original.client); assert.equal(result.supervisor.env, env);
  assert.equal(result.supervisor.verifyRuntimeEnvironment, verify); assert.equal(result.supervisor.prepareRuntimeEnvironment, prepare);
  assert.equal(result.supervisor.command, original.supervisor.command); assert.equal(result.supervisor.args, original.supervisor.args);
  assert.equal(result.supervisor.boundedLocalWorkerResourceProfile, undefined);
  assert.ok(original.supervisor.boundedLocalWorkerResourceProfile); assert.equal(original.supervisor.nativeWorkerResourceProfile, undefined);
  assert.equal(result.supervisor.nativeWorkerResourceProfile, PUBLIC_TEXT_NATIVE_PROFILE);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.supervisor) && Object.isFrozen(PUBLIC_TEXT_NATIVE_PROFILE));
  assert.equal(PUBLIC_TEXT_NATIVE_PROFILE.processMemoryBytes, 2 * 1024 ** 3);
  assert.equal(PUBLIC_TEXT_NATIVE_PROFILE.jobMemoryBytes, 4 * 1024 ** 3);
  assert.throws(() => boundedPublicTextRuntimeOptions({...original, supervisor: {...original.supervisor,
    nativeWorkerResourceProfile: PUBLIC_TEXT_NATIVE_PROFILE}}));
});

test("closed outcomes require real completion facts and reject sensitive or unsupported fields", () => {
  assert.deepEqual(readPublicTextHostOutcome(passed()), passed());
  assert.deepEqual(readPublicTextHostOutcome(passed("Managed")), passed("Managed"));
  for (const change of [{extra: "private"}, {modelQualityTested: true}, {stage: "other"}, {statusObservations: 2402},
    {responseCharacters: 8001}, {exactSavedResponse: false}, {originalHostShutdownConfirmed: false}, {freshRootRemoved: false},
    {errorKind: "private raw error"}, {managedDatabaseRemoved: true}, {publicCode: "private raw error"},
    {runtimeFailureCode: "private raw error"}, {runtimeFailureClass: "private raw error"}, {runtimeTaskStatus: "other"}])
    assert.throws(() => readPublicTextHostOutcome({...passed(), ...change}));
  assert.throws(() => readPublicTextHostOutcome({...passed("Managed"), managedContainerStopped: false}));
});

test("each host consumes once, writes once and preserves the earlier host records", async t => {
  const f = await fixture(t), desktop = await preparePublicTextHostObservation(f.root, "Desktop", entrySha256);
  await desktop.write(passed());
  const original = await readFile(path.join(f.directory, "desktop.json"));
  await assert.rejects(desktop.write(passed()));
  await assert.rejects(preparePublicTextHostObservation(f.root, "Desktop", entrySha256));
  const managed = await preparePublicTextHostObservation(f.root, "Managed", entrySha256); await managed.write(passed("Managed"));
  assert.deepEqual(await readFile(path.join(f.directory, "desktop.json")), original);
  await assert.rejects(preparePublicTextHostObservation(f.root, "Managed", entrySha256));
});

test("missing or uncertain original closure prevents another host from starting", async t => {
  for (const kind of ["missing", "shutdown", "root"] as const) {
    const f = await fixture(t), desktop = await preparePublicTextHostObservation(f.root, "Desktop", entrySha256);
    if (kind !== "missing") await desktop.write({...passed(), status: "failed", stage: "shutdown", errorKind: "Error",
      ...(kind === "shutdown" ? {originalHostShutdownConfirmed: false} : {freshRootRemoved: false})});
    await assert.rejects(preparePublicTextHostObservation(f.root, "Managed", entrySha256));
  }
});

test("a failed but positively closed first host is preserved without converting failure to success", async t => {
  const f = await fixture(t), desktop = await preparePublicTextHostObservation(f.root, "Desktop", entrySha256);
  await desktop.write({...passed(), status: "failed", stage: "conversation", exactSavedResponse: false, errorKind: "Error"});
  const old = await readFile(path.join(f.directory, "desktop.json"));
  const managed = await preparePublicTextHostObservation(f.root, "Managed", entrySha256); await managed.write(passed("Managed"));
  assert.deepEqual(await readFile(path.join(f.directory, "desktop.json")), old);
  assert.equal(JSON.parse(old.toString()).status, "failed");
});

test("unknown entries, changed consumption and wrong outcome identity refuse without cleanup", async t => {
  const f = await fixture(t), desktop = await preparePublicTextHostObservation(f.root, "Desktop", entrySha256);
  await assert.rejects(desktop.write(passed("Managed")));
  const consumed = path.join(f.directory, "desktop.consumed.json");
  await writeFile(consumed, JSON.stringify({schema: "changed"}) + "\n");
  await assert.rejects(desktop.write(passed()));
  await writeFile(path.join(f.directory, "unknown.json"), "{}\n", {flag: "wx"});
  await assert.rejects(preparePublicTextHostObservation(f.root, "Managed", entrySha256));
  assert.ok((await readFile(consumed)).length > 0);
});

test("hardlinked witnesses and an aliased namespace never establish original ownership", async t => {
  const f = await fixture(t), ticket = await preparePublicTextHostObservation(f.root, "Desktop", entrySha256);
  await link(path.join(f.directory, "desktop.consumed.json"), path.join(f.root, "linked.json"));
  await assert.rejects(ticket.write(passed()));
  const g = await fixture(t), target = path.join(g.root, "target"); await mkdir(target);
  await symlink(target, g.directory, "junction");
  await assert.rejects(preparePublicTextHostObservation(g.root, "Desktop", entrySha256));
});

test("duplicate-key, noncanonical and oversized peer records cannot admit another host", async t => {
  for (const text of ['{"schema":"first","schema":"second"}\n', "{} \n", " ".repeat(4097)]) {
    const f = await fixture(t); await preparePublicTextHostObservation(f.root, "Desktop", entrySha256);
    await writeFile(path.join(f.directory, "desktop.json"), text, {flag: "wx"});
    await assert.rejects(preparePublicTextHostObservation(f.root, "Managed", entrySha256));
  }
});
