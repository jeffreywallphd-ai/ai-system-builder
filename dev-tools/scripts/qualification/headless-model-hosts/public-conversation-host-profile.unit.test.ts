import assert from "node:assert/strict";
import {link, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test, {type TestContext} from "node:test";
import {pathToFileURL} from "node:url";
import type {CreatePythonRuntimePortOptions} from "../../../../modules/adapters/runtime/python";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {createOrganizationId} from "../../../../modules/contracts/organization";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {composeManagedAgentReads} from "../../../../modules/hosts/server/composition/composeManagedAgentReads";
import {boundedPublicTextRuntimeOptions, preparePublicTextHostObservation, prepareCorrectedPublicTextHostObservation, prepareSavedLineagePublicTextHostObservation,
  requirePublicTextTrial, PUBLIC_TEXT_NATIVE_PROFILE,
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

async function closedOriginalHistory(t: TestContext) {
  const f = await fixture(t);
  const desktopEntry = "e51f8685b61c212d7d505812cf1d2815c44fe1132088ea26ef8e108e5d98f521";
  const managedEntry = "158db8bfd2f3608778d2b44176af1804cde95d35fa35ca9343dd94909fd2f187";
  const desktop = await preparePublicTextHostObservation(f.root, "Desktop", desktopEntry);
  await desktop.write({...passed(), entrySha256: desktopEntry, status: "failed", stage: "saved-result",
    statusObservations: 191, responseCharacters: 0, exactSavedResponse: false, runtimeTaskStatus: null, errorKind: "AssertionError"});
  const managed = await preparePublicTextHostObservation(f.root, "Managed", managedEntry);
  await managed.write({...passed("Managed"), entrySha256: managedEntry, status: "failed", stage: "pair",
    statusObservations: 0, runtimeStarts: 0, responseCharacters: 0, exactSavedResponse: false, runtimeTaskStatus: null, errorKind: "AssertionError"});
  return {...f, correction: path.join(f.root, ".local-codex/headless-public-text-correction-feature")};
}

test("each actual config fixes its host and trial without enabling execution or inheriting the other trial", async () => {
  for (const [name, mode, trial] of [
    ["desktop", "Desktop", "initial"], ["managed", "Managed", "initial"],
    ["desktop-correction", "Desktop", "correction"], ["managed-correction", "Managed", "correction"],
    ["desktop-lineage", "Desktop", "saved-lineage"],
  ] as const) {
    const url = pathToFileURL(path.resolve("dev-tools/scripts/qualification/headless-model-hosts/public-conversation-" + name + ".vitest.mts"));
    const config = (await import(url.href)).default;
    assert.equal(config.test.env.ASB_RUN_PUBLIC_TEXT_HOSTS, undefined);
    const configured = {ASB_RUN_PUBLIC_TEXT_HOSTS: "1", ASB_PUBLIC_TEXT_TRIAL: trial === "initial" ? "correction" : "initial",
      ASB_PUBLIC_TEXT_HOST: mode === "Desktop" ? "Managed" : "Desktop", ...config.test.env};
    assert.equal(requirePublicTextHostMode(configured), mode); assert.equal(requirePublicTextTrial(configured), trial);
    assert.equal(config.test.maxWorkers, 1); assert.equal(config.test.fileParallelism, false);
    assert.equal(config.test.testTimeout, 300_000);
  }
  for (const value of [undefined, "", "unknown", "0", "1"]) assert.throws(() => requirePublicTextTrial({ASB_RUN_PUBLIC_TEXT_HOSTS: "1", ASB_PUBLIC_TEXT_TRIAL: value}));
  assert.throws(() => requirePublicTextTrial({ASB_PUBLIC_TEXT_TRIAL: "correction"}));
});

async function closedCorrectionHistory(t: TestContext) {
  const f = await closedOriginalHistory(t);
  const desktopEntry = "2c45d6630c6bc783ae3ececfb3dae215e0336b07aba59abae7a7a9cef462ef76";
  const managedEntry = "1ab664ec6d5c9b5c8426bcf3d05bc6f44b618dec38a9f01dc11577fd8692c9dc";
  const desktop = await prepareCorrectedPublicTextHostObservation(f.root, "Desktop", desktopEntry);
  await desktop.write({...passed(), entrySha256: desktopEntry, status: "failed", stage: "saved-result",
    statusObservations: 66, responseCharacters: 0, exactSavedResponse: false, errorKind: "AssertionError"});
  const managed = await prepareCorrectedPublicTextHostObservation(f.root, "Managed", managedEntry);
  await managed.write({...passed("Managed"), entrySha256: managedEntry, statusObservations: 90, responseCharacters: 2047});
  return f;
}

test("one Desktop saved-lineage ticket preserves all eight historical audit bytes and never repeats Managed", async t => {
  const f = await closedCorrectionHistory(t), names = ["desktop.consumed.json", "desktop.json", "managed.consumed.json", "managed.json"];
  const readHistory = () => Promise.all([f.directory, f.correction].flatMap(directory => names.map(name => readFile(path.join(directory, name)))));
  const before = await readHistory();
  await assert.rejects(prepareSavedLineagePublicTextHostObservation(f.root, "Managed", entrySha256));
  const ticket = await prepareSavedLineagePublicTextHostObservation(f.root, "Desktop", entrySha256);
  await assert.rejects(prepareSavedLineagePublicTextHostObservation(f.root, "Desktop", entrySha256));
  await ticket.write(passed());
  await assert.rejects(ticket.write(passed()));
  await assert.rejects(prepareSavedLineagePublicTextHostObservation(f.root, "Desktop", entrySha256));
  assert.deepEqual(await readHistory(), before);
});

test("saved-lineage admission and outcome refuse missing, changed, extra, linked or aliased corrected audit evidence", async t => {
  const missing = await closedOriginalHistory(t);
  await assert.rejects(prepareSavedLineagePublicTextHostObservation(missing.root, "Desktop", entrySha256));
  for (const phase of ["admission", "outcome"] as const) for (const kind of ["changed", "unclosed", "extra", "linked", "noncanonical"] as const) {
    const f = await closedCorrectionHistory(t), file = path.join(f.correction, "managed.json");
    const ticket = phase === "outcome" ? await prepareSavedLineagePublicTextHostObservation(f.root, "Desktop", entrySha256) : undefined;
    if (kind === "changed" || kind === "unclosed") {
      const value = JSON.parse(await readFile(file, "utf8"));
      if (kind === "unclosed") {value.status = "failed"; value.managedContainerStopped = false;}
      else value.statusObservations++;
      await writeFile(file, JSON.stringify(value) + "\n");
    } else if (kind === "extra") await writeFile(path.join(f.correction, "unknown.json"), "{}\n", {flag: "wx"});
    else if (kind === "linked") await link(file, path.join(f.root, "linked.json"));
    else await writeFile(file, (await readFile(file, "utf8")).trimEnd() + " \n");
    if (ticket) await assert.rejects(ticket.write(passed()));
    else await assert.rejects(prepareSavedLineagePublicTextHostObservation(f.root, "Desktop", entrySha256));
    assert.ok((await readFile(file)).length > 0);
  }
  const g = await closedOriginalHistory(t), target = path.join(g.root, "alias-target"); await mkdir(target);
  await symlink(target, g.correction, "junction");
  await assert.rejects(prepareSavedLineagePublicTextHostObservation(g.root, "Desktop", entrySha256));
});

test("one correction per host retains the exact old failures and requires positive corrected-peer closure", async t => {
  const f = await closedOriginalHistory(t), names = ["desktop.consumed.json", "desktop.json", "managed.consumed.json", "managed.json"];
  const before = await Promise.all(names.map(name => readFile(path.join(f.directory, name))));
  const desktop = await prepareCorrectedPublicTextHostObservation(f.root, "Desktop", entrySha256);
  await assert.rejects(prepareCorrectedPublicTextHostObservation(f.root, "Managed", entrySha256));
  await desktop.write(passed());
  await assert.rejects(desktop.write(passed()));
  await assert.rejects(prepareCorrectedPublicTextHostObservation(f.root, "Desktop", entrySha256));
  await assert.rejects(preparePublicTextHostObservation(f.root, "Desktop", entrySha256));
  const managed = await prepareCorrectedPublicTextHostObservation(f.root, "Managed", entrySha256); await managed.write(passed("Managed"));
  await assert.rejects(prepareCorrectedPublicTextHostObservation(f.root, "Managed", entrySha256));
  assert.deepEqual(await Promise.all(names.map(name => readFile(path.join(f.directory, name)))), before);
});

test("correction admission refuses missing, changed, uncertain, extra or linked original audit evidence", async t => {
  const missing = await fixture(t);
  await assert.rejects(prepareCorrectedPublicTextHostObservation(missing.root, "Desktop", entrySha256));
  await assert.rejects(lstat(path.join(missing.root, ".local-codex/headless-public-text-correction-feature")), {code: "ENOENT"});
  for (const name of ["desktop.consumed.json", "desktop.json", "managed.consumed.json", "managed.json"]) {
    const f = await closedOriginalHistory(t), file = path.join(f.directory, name);
    const value = JSON.parse((await readFile(file)).toString());
    if (name.endsWith("consumed.json")) value.entrySha256 = "b".repeat(64);
    else if (name === "managed.json") value.managedContainerStopped = false;
    else value.originalHostShutdownConfirmed = false;
    await writeFile(file, JSON.stringify(value) + "\n");
    await assert.rejects(prepareCorrectedPublicTextHostObservation(f.root, "Desktop", entrySha256));
    await assert.rejects(lstat(f.correction), {code: "ENOENT"});
  }
  const extra = await closedOriginalHistory(t); await writeFile(path.join(extra.directory, "extra.json"), "{}\n", {flag: "wx"});
  await assert.rejects(prepareCorrectedPublicTextHostObservation(extra.root, "Desktop", entrySha256));
  const linked = await closedOriginalHistory(t); await link(path.join(linked.directory, "desktop.json"), path.join(linked.root, "linked.json"));
  await assert.rejects(prepareCorrectedPublicTextHostObservation(linked.root, "Desktop", entrySha256));
});

test("correction outcome refuses changed original history or an aliased correction namespace", async t => {
  const f = await closedOriginalHistory(t), ticket = await prepareCorrectedPublicTextHostObservation(f.root, "Desktop", entrySha256);
  await writeFile(path.join(f.directory, "desktop.json"), "{}\n");
  await assert.rejects(ticket.write(passed()));
  const g = await closedOriginalHistory(t), target = path.join(g.root, "target"); await mkdir(target);
  await symlink(target, g.correction, "junction");
  await assert.rejects(prepareCorrectedPublicTextHostObservation(g.root, "Desktop", entrySha256));
  await assert.rejects(lstat(path.join(target, "desktop.consumed.json")), {code: "ENOENT"});
});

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
  const laterFailure = {...passed(), status: "failed" as const, stage: "saved-attempt" as const, errorKind: "AssertionError" as const};
  assert.equal(readPublicTextHostOutcome(laterFailure).exactSavedResponse, true);
  assert.equal(readPublicTextHostOutcome(laterFailure).status, "failed", "A positive text comparison does not pass later failed associations.");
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
