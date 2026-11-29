import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve, sep} from "node:path";
import {createBoundedLocalTrainingStartupProfile, type OriginalBoundedLocalTrainingConfiguration} from "../../../../adapters/runtime/python";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {composeBoundedLocalHeadlessTrainingConfiguration, type BoundedLocalHeadlessTrainingConfigurationOptions} from "../composeBoundedLocalHeadlessTrainingConfiguration";
import {createOriginalTrainingPort} from "../../../../adapters/runtime/python/client/approvedTrainingTaskSession";
import type {ApprovedLocalTrainingDefinition} from "../../../../application/ports/model";

const sha = (bytes: Uint8Array) => "sha256:" + createHash("sha256").update(bytes).digest("hex");
function configured(root = resolve("synthetic-uncreated-training-configuration")) {
  let captured: OriginalBoundedLocalTrainingConfiguration | undefined, calls = 0;
  const port = Object.freeze({createSession() {return assert.fail("Configuration starts no session.");}});
  const options: BoundedLocalHeadlessTrainingConfigurationOptions = {
    foundation: {createBoundedLocalTrainingPort(value) {assert.equal(this, options.foundation); calls++; captured = value; return port;}},
    startupProfile: createBoundedLocalTrainingStartupProfile({profileId: "bounded-local-synthetic-composition", maximumDurationSeconds: 30,
      stagingRoot: join(root, "staging"), maximumModelBytes: 8192, maximumOutputBytes: 8192, minimumFreeBytes: 1024}),
    model: {allowedSourceRoots: [join(root, "models")], maximumFiles: 8, maximumFileBytes: 4096, bufferBytes: 4096},
    output: {rootDirectory: join(root, "results"), maximumFiles: 8, maximumFileBytes: 4096},
  };
  return {options, port, get captured() {assert.ok(captured); return captured;}, get calls() {return calls;}};
}
async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(await realpath(tmpdir()), "local-training-config-")));
  const identity = await lstat(root, {bigint: true});
  for (const name of ["models", "staging", "results"]) await mkdir(join(root, name));
  t.after(async () => {const current = await lstat(root, {bigint: true});
    assert.equal(current.ino, identity.ino); assert.equal(current.dev, identity.dev); assert.equal(await realpath(root), root);
    // Tests run only awaited synthetic file operations, with no model or worker.
    await rm(root, {recursive: true});});
  return Object.assign(configured(root), {root});
}
const context = () => ({requestId: randomUUID(), organizationId: createOrganizationId("org.training-config"),
  principalId: "synthetic-actor", workspaceId: createWorkspaceId("workspace.training-config")});

test("real composer output crosses original session prepare before an inert channel sentinel", async t => {
  const f = await fixture(t), actor = context(); let captures = 0;
  const definition: ApprovedLocalTrainingDefinition = {requestId: actor.requestId, workspaceId: actor.workspaceId,
    owner: {organizationId: actor.organizationId, principalId: actor.principalId, clientId: randomUUID(), hostIncarnationId: randomUUID()},
    request: {workspaceId: actor.workspaceId, trainingTask: "llm-instruction", baseModel: {modelRecordId: "base"},
      datasets: [{artifactId: "input-0", splitRole: "train"}], method: "lora", commonParameters: {},
      output: {outputModelName: "inert", destination: {local: {enabled: false}}}},
    modelUpdatedAt: "2026-11-28T00:00:00Z", dataset: {datasetId: "dataset", versionId: "v1", versionDigest: sha(Buffer.from("data")), recipeDigest: sha(Buffer.from("{}"))},
    proposalDigest: sha(Buffer.from("plan")), inputs: [{artifactId: "input-0", role: "train", mediaType: "application/jsonl", digest: sha(Buffer.from("row")), sizeBytes: 3}], recipeSizeBytes: 2};
  const configuration = composeBoundedLocalHeadlessTrainingConfiguration({...f.options,
    foundation: {createBoundedLocalTrainingPort(value) {
      return createOriginalTrainingPort({storageProfile: "bounded-local-v1", reserve: () => () => {},
        createOutputStorage: value.createOutputStorage,
        localOutputLimits: {maximumTotalBytes: value.startupProfile.maximumOutputBytes, maximumDurationMs: 30_000},
        async captureChannel() {captures++; throw Error("Inert channel sentinel; no worker is started.");}});
    }}});
  const session = configuration.approvedLocalTraining.createSession(definition, {isCurrent: () => true, stillAllowed: async () => true},
    {async read() {assert.fail("The inert sentinel must not read a model.");}});
  assert.ok(session); assert.equal(await session.prepare(), "unconfirmed", "The inert channel sentinel deliberately withholds startup.");
  assert.equal(captures, 1, "Actual result setup must pass the strict retained-file decoder before channel capture.");
  assert.deepEqual(await readdir(join(f.root, "results")), [], "Preparing capabilities creates no model output or result files.");
});

test("host configuration is passive, finite and immutable, with no startup or global settings changes", () => {
  const f = configured(), before = {TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR};
  const value = composeBoundedLocalHeadlessTrainingConfiguration(f.options); assert.equal(f.calls, 1);
  assert.equal(value.approvedLocalTraining, f.port); assert.equal(value.stagingRoot, f.options.startupProfile.stagingRoot);
  const selected = f.captured;
  assert.ok(Object.isFrozen(value) && Object.isFrozen(selected) && Object.isFrozen(selected.observation.allowedRootDirectories));
  assert.equal(selected.observation.maximumTotalBytes, 8192); assert.equal(selected.observation.maximumDurationMs, 30_000);
  (f.options.model.allowedSourceRoots as string[])[0] = resolve("changed-root");
  (f.options.model as {maximumFileBytes: number}).maximumFileBytes = 1;
  assert.notEqual(selected.observation.allowedRootDirectories[0], resolve("changed-root"));
  assert.deepEqual({TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR}, before);
});

test("actual Model copy uses the captured source roots, bytes and original cleanup authority", async t => {
  const f = await fixture(t); composeBoundedLocalHeadlessTrainingConfiguration(f.options); const selected = f.captured;
  const sourceDirectory = join(f.root, "models", "base"); await mkdir(sourceDirectory);
  const values = new Map([["config.json", Buffer.from("{}")], ["tokenizer.json", Buffer.from("{}")], ["model.safetensors", Buffer.from([1, 2, 3])]]);
  for (const [name, bytes] of values) await writeFile(join(sourceDirectory, name), bytes);
  const actor = context(); let cleanupChecks = 0;
  const input: Parameters<typeof selected.createModelCopy>[0] = {definition: {} as never,
    source: {modelRecordId: "base", modelUpdatedAt: "2026-11-28T00:00:00Z", logicalPath: sourceDirectory,
      files: [...values].map(([name, bytes]) => ({name, sizeBytes: bytes.length, sha256: sha(bytes)}))},
    context: actor, control: {assertCurrent() {}, async assertAllowed() {}, async assertCleanupAllowed() {cleanupChecks++;}}};
  (f.options.model.allowedSourceRoots as string[])[0] = resolve("changed-root");
  const copy = selected.createModelCopy(input); await copy.prepare(actor); const copied = await copy.modelDirectory(actor);
  assert.equal(copied.startsWith(join(f.root, "staging") + sep), true);
  for (const [name, bytes] of values) assert.deepEqual(await readFile(join(copied, name)), bytes);
  assert.equal(copy.inspect().sourceHandlesOpen, 0); assert.equal(copy.inspect().destinationIoClosed, true);
  copy.fence(); assert.equal(await copy.discard(actor), true); assert.ok(cleanupChecks > 0);
  assert.deepEqual(await readdir(join(f.root, "staging")), []);
  for (const [name, bytes] of values) assert.deepEqual(await readFile(join(sourceDirectory, name)), bytes);
});

test("actual result publication retains exact scope, captured controls and fresh verified files", async t => {
  const f = await fixture(t); composeBoundedLocalHeadlessTrainingConfiguration(f.options); const actor = context();
  let allowed = true, checks = 0;
  const original = {definition: {requestId: actor.requestId, workspaceId: actor.workspaceId,
    owner: {organizationId: actor.organizationId, principalId: actor.principalId}} as never,
    assertCurrent() {assert.equal(this, original); assert.equal(allowed, true);},
    async assertAllowed() {assert.equal(this, original); checks++; assert.equal(allowed, true);}};
  const output = f.captured.createOutputStorage!(original), another = f.captured.createOutputStorage!(original);
  assert.deepEqual(Object.keys(output.retainedFiles!).sort(), ["inspectVerification", "verifyFinalizedFiles"]);
  assert.ok(Object.isFrozen(output.retainedFiles));
  assert.notEqual(output.publicationId, another.publicationId); assert.deepEqual(output.context, actor);
  assert.equal(output.maximumTotalBytes, 8192); assert.equal(output.maximumDurationMs, 30_000);
  original.assertCurrent = () => assert.fail("Original control must be captured.");
  original.assertAllowed = async () => assert.fail("Original control must be captured.");
  const bytes = Buffer.from("{}"), files = [{fileIndex: 0, groupIndex: 0, name: "config.json", role: "candidate" as const,
    mediaType: "application/json" as const, expectedSizeBytes: bytes.length, expectedSha256: sha(bytes)}];
  const retirement = output.storage.captureIoRetirement!({publicationId: output.publicationId}, actor);
  await output.storage.preparePublication!({publicationId: output.publicationId, totalBytes: bytes.length, files}, actor);
  assert.ok((await output.storage.publishResultFile({fileIndex: 0, mediaType: "application/json", expectedSizeBytes: bytes.length,
    expectedSha256: sha(bytes), content: (async function* () {yield bytes;})()}, actor)).ok);
  retirement.fencePublication(); assert.equal(retirement.inspect().phase, "closed");
  const verified = await output.retainedFiles!.verifyFinalizedFiles(actor, {assertCurrent() {assert.equal(allowed, true);}, async assertAllowed() {}});
  assert.equal(verified.totalBytes, bytes.length); assert.equal(verified.files[0].name, "config.json");
  assert.equal(output.retainedFiles!.inspectVerification().openFiles, 0); assert.ok(checks > 0);
  allowed = false;
  await assert.rejects(() => output.retainedFiles!.verifyFinalizedFiles({...actor, principalId: "other"}, {assertCurrent() {}, async assertAllowed() {}}));
});

for (const [name, change] of [
  ["missing fields", (f: ReturnType<typeof configured>) => {delete (f.options as any).model;}],
  ["tampered fingerprint", (f: ReturnType<typeof configured>) => {(f.options as any).startupProfile = {...f.options.startupProfile, profileFingerprint: "sha256:" + "0".repeat(64)};}],
  ["unbounded files", (f: ReturnType<typeof configured>) => {(f.options.model as any).maximumFiles = 257;}],
  ["oversized Model file", (f: ReturnType<typeof configured>) => {(f.options.model as any).maximumFileBytes = 8193;}],
  ["oversized output file", (f: ReturnType<typeof configured>) => {(f.options.output as any).maximumFileBytes = 8193;}],
  ["relative source", (f: ReturnType<typeof configured>) => {(f.options.model.allowedSourceRoots as string[])[0] = "relative";}],
  ["relative destination", (f: ReturnType<typeof configured>) => {(f.options.output as any).rootDirectory = "relative";}],
  ["active Model limit", (f: ReturnType<typeof configured>) => {Object.defineProperty(f.options.model, "maximumFiles", {get() {assert.fail("Getter must not run.");}});} ],
  ["active source root", (f: ReturnType<typeof configured>) => {Object.defineProperty(f.options.model.allowedSourceRoots, "0", {get() {assert.fail("Getter must not run.");}});} ],
  ["active foundation", (f: ReturnType<typeof configured>) => {Object.defineProperty(f.options.foundation, "createBoundedLocalTrainingPort", {get() {assert.fail("Getter must not run.");}});} ],
] as const) test("configuration refuses " + name + " before runtime composition", () => {
  const f = configured(); change(f); assert.throws(() => composeBoundedLocalHeadlessTrainingConfiguration(f.options)); assert.equal(f.calls, 0);
});

test("top-level getters and proxies cannot supply configuration", () => {
  const f = configured(); let hooks = 0;
  Object.defineProperty(f.options, "model", {get() {hooks++; throw Error("Untrusted getter.");}});
  assert.throws(() => composeBoundedLocalHeadlessTrainingConfiguration(f.options));
  assert.throws(() => composeBoundedLocalHeadlessTrainingConfiguration(new Proxy({}, {get() {hooks++;}}) as never));
  assert.equal(hooks, 0); assert.equal(f.calls, 0);
});
