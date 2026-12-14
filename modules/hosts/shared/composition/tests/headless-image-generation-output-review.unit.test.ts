import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {mkdtemp, writeFile, readFile, realpath, lstat, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {crc32, deflateSync} from "node:zlib";
import {imageExecutionFixture, imageApplicationFixture} from "./headless-image-generation-execution.fixture";
import {composeApprovedImageGenerationExecution} from "../headlessImageGenerationExecution";
import {composeApprovedImageOutputReview} from "../headlessImageGenerationOutputReview";
import {createOriginalGeneratedImageOutputReader} from "../../../../adapters/storage/filesystem/artifact-store/createOriginalGeneratedImageOutputReader";
import type {GeneratedImageOutputInspectionPort} from "../../../../application/ports/image/approved-generated-image-output-read.port";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";

function png(fill = 0) {
  const chunk = (name: string, bytes: Buffer) => {
    const header = Buffer.alloc(8), checksum = Buffer.alloc(4); header.writeUInt32BE(bytes.length); header.write(name, 4);
    checksum.writeUInt32BE(crc32(bytes, crc32(header.subarray(4)))); return Buffer.concat([header, bytes, checksum]);
  };
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.from("00000040000000400802000000", "hex")),
    chunk("IDAT", deflateSync(Buffer.alloc(193 * 64, fill))), chunk("IEND", Buffer.alloc(0))]);
}
async function fixture(t: TestContext, storage: "Core" | "SQLite" = "Core") {
  const f = await imageExecutionFixture(t, storage), retained: HeadlessAutomationInvocation<unknown>[] = [];
  const boundary = await realpath(tmpdir()), output = await realpath(await mkdtemp(join(boundary, "task-image-review-"))), identity = await lstat(output, {bigint: true});
  t.after(async () => {
    const current = await lstat(output, {bigint: true}); assert.equal(dirname(output), boundary); assert.equal(await realpath(output), output);
    assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    await rm(output, {recursive: true});
  });
  const bytes = png(); await writeFile(join(output, "synthetic.png"), bytes);
  const originalReader = createOriginalGeneratedImageOutputReader({comfyUiOutputRoot: output});
  const state = {prepares: 0, allowed: true, retains: true, policyCalls: 0, onPolicy: async () => {}, onPrepare: () => {}};
  const inspector: GeneratedImageOutputInspectionPort = {prepareInspection(target, authority) {
    assert.ok(retained.length >= 2, "original review must be retained before any file preparation");
    state.prepares++; state.onPrepare(); return originalReader.prepareInspection(target, authority);
  }};
  const app = imageApplicationFixture(f, inspector);
  const originals = {retainOriginalInvocation(invocation: HeadlessAutomationInvocation<unknown>) {
    if (!state.retains) return false; retained.push(invocation); return true;
  }};
  const execution = composeApprovedImageGenerationExecution({documents: f.documents, rootDirectory: "/controlled/image-review", now: () => f.state.time, originals,
    async authorize(owner, target) {assert.equal(owner.organizationId, undefined); return f.state.allowed && JSON.stringify(target.scope) === JSON.stringify(f.effect.target.scope);},
    async prepare(_owner, request) {return f.state.source ? request : undefined;}, async getRuntime() {return {generation: app.generation, admission: app.admission};}});
  const started = await execution.runApproved({target: f.effect.target, approvalRevision: f.effect.approvalRevision, step: f.effect.step}, {prompt: f.prompt}, () => f.state.current);
  assert.equal(started.kind, "started"); if (started.kind !== "started") throw Error("fixture did not start");
  app.native.terminal = true;
  const options = {documents: f.documents, hostIncarnationId: f.effect.target.hostIncarnationId, readRetainedTask: execution.readRetainedTask,
    generation: app.generation, originals, async authorize(owner: Parameters<typeof f.options.authorize>[0], scope: typeof f.effect.target.scope) {
      assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined); state.policyCalls++;
      await state.onPolicy(); return state.allowed && f.state.allowed && JSON.stringify(scope) === JSON.stringify(f.effect.target.scope);
    }};
  const review = composeApprovedImageOutputReview(options), query = {hostIncarnationId: f.effect.target.hostIncarnationId, workspaceId: f.effect.target.scope.workspaceId, taskId: started.taskId};
  return {f, app, state, options, review, execution, query, started, retained, inspector, output, bytes};
}

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} original image review joins actual accepted task, application and PNG bytes without import`, async t => {
    const f = await fixture(t, storage), result = await f.review.run(f.query, f.f.effect.target.scope, () => f.f.state.current);
    assert.equal(result.kind, "reviewed"); if (result.kind !== "reviewed") return;
    assert.equal(result.images.length, 1); assert.equal(result.images[0].sha256, createHash("sha256").update(f.bytes).digest("hex"));
    assert.equal(result.images[0].byteLength, f.bytes.length); assert.equal(result.images[0].width, 64); assert.equal(result.replayed, false);
    assert.equal(f.retained.length, 2); assert.equal(await f.retained[1].isSettled(), true); assert.equal(f.app.native.submissions, 1);
    for (const privateValue of [f.output, "synthetic.png", "synthetic.prompt", "synthetic.safetensors", f.f.prompt]) assert.equal(JSON.stringify(result).includes(privateValue), false);
    const held = f.review.readRetainedReview(result.taskId, result.reviewDigest); assert.ok(held);
    assert.equal(held.task.original, f.execution.readRetainedTask(result.taskId)?.original);
    assert.equal(held.images[0].source.fileName, "synthetic.png"); assert.equal(held.images[0].image.sha256, result.images[0].sha256);
    const replay = await f.review.run(f.query, f.f.effect.target.scope, () => true);
    assert.equal(replay.kind, "reviewed"); if (replay.kind === "reviewed") {assert.equal(replay.reviewDigest, result.reviewDigest); assert.equal(replay.replayed, true);}
    assert.equal(f.app.native.submissions, 1); assert.deepEqual(await readFile(join(f.output, "synthetic.png")), f.bytes);
    assert.equal(await f.app.authority.allowsAutomaticFinalization(f.started.nativeRequestId, f.f.effect.target.scope.workspaceId), false);
    await f.review.waitForOperations();
  });
}
test("image review refuses foreign actor, organization, client, workspace and host before file preparation", async t => {
  const f = await fixture(t);
  for (const scope of [{...f.f.effect.target.scope, principalId: "foreign"}, {...f.f.effect.target.scope, organizationId: "organization.foreign"},
    {...f.f.effect.target.scope, registeredClientId: randomUUID()}, {...f.f.effect.target.scope, workspaceId: "workspace.foreign"}]) {
    assert.equal((await f.review.run(f.query, scope, () => true)).kind, "denied");
  }
  assert.equal((await f.review.run({...f.query, hostIncarnationId: randomUUID()}, f.f.effect.target.scope, () => true)).kind, "denied");
  assert.equal(f.state.prepares, 0); assert.equal(f.app.native.submissions, 1);
});
test("image review checks actual accepted native lineage instead of trusting the retained task label", async t => {
  const f = await fixture(t), task = f.execution.readRetainedTask(f.query.taskId)!;
  for (const [patch, expected] of [[{nativeRequestId: "image.foreign"}, "denied"],
    [{effect: {...task.effect, request: {...task.effect.request, input: {...task.effect.request.input, settings: {...task.effect.request.input.settings, seed: 2}}}}}, "unconfirmed"]] as const) {
    const modified = Object.freeze({...task, ...patch});
    const review = composeApprovedImageOutputReview({...f.options, readRetainedTask: () => modified});
    assert.equal((await review.run(f.query, f.f.effect.target.scope, () => true)).kind, expected);
  }
  assert.equal(f.state.prepares, 0);
});
test("image review preserves the existing accepted-task reapproval compatibility", async t => {
  const f = await fixture(t), task = f.execution.readRetainedTask(f.query.taskId)!;
  const reapproved = Object.freeze({...task, effect: {...task.effect, approvalRevision: task.effect.approvalRevision + 1}});
  const review = composeApprovedImageOutputReview({...f.options, readRetainedTask: () => reapproved});
  assert.equal((await review.run(f.query, f.f.effect.target.scope, () => true)).kind, "reviewed");
  assert.equal(f.app.native.submissions, 1);
});
test("image review cannot reconstruct the original application binding from cloned or missing capabilities", async t => {
  const f = await fixture(t), task = f.execution.readRetainedTask(f.query.taskId)!;
  for (const selected of [undefined, Object.freeze({...task, original: Object.freeze({...task.original})})]) {
    const review = composeApprovedImageOutputReview({...f.options, readRetainedTask: () => selected});
    assert.equal((await review.run(f.query, f.f.effect.target.scope, () => true)).kind, "unconfirmed");
  }
  const other = imageApplicationFixture(f.f, f.inspector);
  const review = composeApprovedImageOutputReview({...f.options, generation: other.generation});
  assert.equal((await review.run(f.query, f.f.effect.target.scope, () => true)).kind, "unconfirmed");
  assert.equal(f.state.prepares, 0);
});
test("image review refuses current permission loss, registration refusal and replaced reader before actual file IO", async t => {
  const f = await fixture(t); f.state.allowed = false;
  assert.equal((await f.review.run(f.query, f.f.effect.target.scope, () => true)).kind, "denied");
  f.state.allowed = true; f.state.retains = false;
  assert.equal((await f.review.run(f.query, f.f.effect.target.scope, () => true)).kind, "unconfirmed"); assert.equal(f.state.prepares, 0);
  f.state.retains = true; let foreign = 0;
  f.inspector.prepareInspection = () => {foreign++; throw Error("must not use foreign reader");};
  assert.equal((await f.review.run(f.query, f.f.effect.target.scope, () => true)).kind, "unconfirmed"); assert.equal(foreign + f.state.prepares, 0);
});
test("image review rejects active or unsafe input without invoking traps or reading files", async t => {
  const f = await fixture(t); let traps = 0;
  const proxy = new Proxy(f.query, {getPrototypeOf() {traps++; throw Error();}});
  const getter = Object.defineProperty({...f.query}, "taskId", {enumerable: true, get() {traps++; throw Error();}});
  for (const input of [proxy, getter, {...f.query, taskId: "not-a-task"}, {...f.query, fileName: "arbitrary.png"}]) {
    assert.notEqual((await f.review.run(input, f.f.effect.target.scope, () => true)).kind, "reviewed");
  }
  assert.equal(traps, 0); assert.equal(f.state.prepares, 0);
});
test("image review remains unavailable until the original task actually reports succeeded output", async t => {
  const f = await fixture(t); f.app.native.terminal = false;
  assert.equal((await f.review.run(f.query, f.f.effect.target.scope, () => true)).kind, "unconfirmed"); assert.equal(f.state.prepares, 0);
  assert.equal(await f.retained[0].isSettled(), false); f.app.native.terminal = true;
  assert.equal((await f.review.run(f.query, f.f.effect.target.scope, () => true)).kind, "reviewed"); assert.equal(f.app.native.submissions, 1);
});
test("image review detects corrupted actual PNG data and can read a later repaired file without a new generation", async t => {
  const f = await fixture(t); await writeFile(join(f.output, "synthetic.png"), Buffer.alloc(100));
  assert.equal((await f.review.run(f.query, f.f.effect.target.scope, () => true)).kind, "unconfirmed");
  assert.equal(await f.retained[1].isSettled(), true); await writeFile(join(f.output, "synthetic.png"), f.bytes);
  assert.equal((await f.review.run(f.query, f.f.effect.target.scope, () => true)).kind, "reviewed"); assert.equal(f.app.native.submissions, 1);
});
test("image review serializes concurrent queries and preserves the first original operation", async t => {
  const f = await fixture(t); let entered!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => {entered = resolve;}); let first = true;
  f.state.onPolicy = async () => {if (first) {first = false; entered(); await new Promise<void>(resolve => {release = resolve;});}};
  const pending = f.review.run(f.query, f.f.effect.target.scope, () => true); await started;
  assert.equal((await f.review.run(f.query, f.f.effect.target.scope, () => true)).kind, "busy");
  release(); assert.equal((await pending).kind, "reviewed"); assert.equal(f.state.prepares, 1);
});
test("image review withdraws disclosure and admission without deleting or importing the output", async t => {
  const f = await fixture(t); f.state.onPrepare = () => {f.f.state.current = false;};
  assert.notEqual((await f.review.run(f.query, f.f.effect.target.scope, () => f.f.state.current)).kind, "reviewed");
  assert.equal(await f.retained[1].isSettled(), true); assert.deepEqual(await readFile(join(f.output, "synthetic.png")), f.bytes);
  f.review.closeAdmission(); assert.equal((await f.review.run(f.query, f.f.effect.target.scope, () => true)).kind, "denied");
});
test("image review replaces stale byte reviews and cannot return their private source reference", async t => {
  const f = await fixture(t), before = await f.review.run(f.query, f.f.effect.target.scope, () => true);
  assert.equal(before.kind, "reviewed"); if (before.kind !== "reviewed") return;
  const changed = png(1); await writeFile(join(f.output, "synthetic.png"), changed);
  const after = await f.review.run(f.query, f.f.effect.target.scope, () => true);
  assert.equal(after.kind, "reviewed"); if (after.kind !== "reviewed") return;
  assert.notEqual(after.reviewDigest, before.reviewDigest); assert.equal(after.replayed, false);
  assert.equal(after.images[0].sha256, createHash("sha256").update(changed).digest("hex"));
  assert.equal(f.review.readRetainedReview(before.taskId, before.reviewDigest), undefined);
  assert.ok(f.review.readRetainedReview(after.taskId, after.reviewDigest)); assert.equal(f.app.native.submissions, 1);
});
test("image review refuses an alternate factory and retains only its original application entry", async t => {
  const f = await fixture(t); let foreign = 0;
  assert.throws(() => composeApprovedImageOutputReview({...f.options, generation: {prepareApprovedImageOutputReview() {foreign++; return undefined;}}}));
  assert.equal(foreign, 0);
});
