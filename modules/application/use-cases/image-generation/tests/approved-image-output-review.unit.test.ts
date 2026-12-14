import {test} from "node:test";
import assert from "node:assert/strict";
import {prepareOriginalApprovedImageOutputReview} from "../prepare-approved-image-output-review";
import {TaskType} from "../../../../contracts/runtime";
import type {GeneratedImageOutputInspectionResult, GeneratedImageOutputInspectionTarget, GeneratedImageOutputReadAuthority} from "../../../ports/image/approved-generated-image-output-read.port";

function fixture(count = 1) {
  const image: GeneratedImageOutputInspectionResult = {mediaType: "image/png", width: 64, height: 64, byteLength: 120, sha256: "a".repeat(64),
    verification: {format: "png-structure-and-scanlines", localBytes: "sha256-current-local", taskLineage: "owner-required", nativeCustody: "not-checked"}};
  const state = {current: true, source: true, allowed: true, policies: 0, reads: 0, prepares: 0, inspections: 0,
    closed: true, result: image as unknown, row: {requestId: "image.original", workspaceId: "workspace.image", taskType: TaskType.IMAGE_GENERATION, status: "succeeded",
      concurrencyClass: "gpu-exclusive", data: {outputs: Array.from({length: count}, (_, i) => ({type: "image", engine: "comfyui", fileName: `image-${i}.png`, workspaceId: "workspace.image", promptId: "private.native"}))}} as unknown,
    onPolicy: async () => {}, onRead: async () => {}, onInspect: async () => {}, selections: [] as GeneratedImageOutputInspectionTarget[]};
  const source = {assertCurrent() {if (!state.source) throw Error("source changed");}, async assertOwned() {},
    async read() {state.reads++; await state.onRead(); return state.row;},
    prepareInspection(target: Readonly<GeneratedImageOutputInspectionTarget>, authority: GeneratedImageOutputReadAuthority) {
      state.prepares++; state.selections.push(target); let invoked = false;
      return Object.freeze({async invoke() {if (invoked) throw Error(); invoked = true; state.inspections++;
        await authority.authorizeRead(); authority.assertCurrent(); await state.onInspect(); return state.result as GeneratedImageOutputInspectionResult;},
        async isSettled() {return invoked && state.closed;}});
    }};
  const admission = {isCurrent: () => state.current, async authorize() {state.policies++; await state.onPolicy(); return state.allowed;}};
  const options = {requestId: "image.original", workspaceId: "workspace.image", width: 64, height: 64, count, admission, source};
  return {state, source, admission, options, prepare: () => prepareOriginalApprovedImageOutputReview(options)};
}
test("original output review is inert, one-use and binds exact safe facts to original private selections", async () => {
  const f = fixture(), read = f.prepare(); assert.ok(read);
  assert.equal(f.state.reads + f.state.prepares + f.state.policies, 0); assert.equal(await read.isSettled(), false);
  const result = await read.invoke(); assert.equal(result.requestId, "image.original"); assert.equal(result.workspaceId, "workspace.image");
  assert.deepEqual(result.images, [{source: {fileName: "image-0.png", subfolder: "", width: 64, height: 64}, image: f.state.result}]);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.images) && Object.isFrozen(result.images[0].image.verification));
  assert.equal(await read.isSettled(), true); await assert.rejects(read.invoke()); assert.equal(f.state.inspections, 1);
  assert.equal(JSON.stringify(result).includes("private.native"), false);
});
test("original output review requires current original authority before native output or file entry", async () => {
  for (const change of ["current", "source", "policy", "owned", "source-method", "policy-method"] as const) {
    const f = fixture(), read = f.prepare(); assert.ok(read); let foreign = 0;
    if (change === "current") f.state.current = false;
    if (change === "source") f.state.source = false;
    if (change === "policy") f.state.allowed = false;
    if (change === "owned") f.source.assertOwned = async () => {throw Error("private permission");};
    if (change === "source-method") f.source.read = async () => {foreign++; return f.state.row;};
    if (change === "policy-method") f.admission.authorize = async () => {foreign++; return true;};
    await assert.rejects(read.invoke()); assert.equal(f.state.reads + f.state.inspections + foreign, 0, change);
    assert.equal(await read.isSettled(), true);
  }
});
test("original output review checks actual source after the last business-current callback", async () => {
  const f = fixture(); let checks = 0, foreign = 0;
  f.admission.isCurrent = () => {if (++checks === 1) f.source.read = async () => {foreign++; return f.state.row;}; return true;};
  const read = f.prepare(); assert.ok(read); await assert.rejects(read.invoke()); assert.equal(foreign + f.state.reads, 0);
});
test("original output review retains its native wait through withdrawal without publishing facts", async () => {
  const f = fixture(); let release!: () => void, entered!: () => void;
  const started = new Promise<void>(resolve => {entered = resolve;});
  f.state.onRead = () => {entered(); return new Promise<void>(resolve => {release = resolve;});};
  const read = f.prepare(); assert.ok(read); const pending = assert.rejects(read.invoke()); await started;
  f.state.current = false; assert.equal(await read.isSettled(), false); release(); await pending;
  assert.equal(await read.isSettled(), true); assert.equal(f.state.prepares, 0);
});
test("original output review rejects foreign, malformed, unsafe and duplicate native selections before file entry", async () => {
  for (const kind of ["request", "workspace", "task", "status", "adopted", "count", "engine", "file", "folder", "inline", "nested-proxy", "accessor"] as const) {
    const f = fixture(), row = structuredClone(f.state.row) as any; let hooks = 0;
    if (kind === "request") row.requestId = "foreign";
    if (kind === "workspace") row.workspaceId = "workspace.foreign";
    if (kind === "task") row.taskType = TaskType.MODEL_TRAINING;
    if (kind === "status") row.status = "running";
    if (kind === "adopted") row.recordType = "persisted";
    if (kind === "count") row.data.outputs.push({...row.data.outputs[0]});
    if (kind === "engine") row.data.outputs[0].engine = "foreign";
    if (kind === "file") row.data.outputs[0].fileName = "../foreign.png";
    if (kind === "folder") row.data.outputs[0].subfolder = "foreign/../other";
    if (kind === "inline") row.data.outputs[0].contentBase64 = "private";
    if (kind === "nested-proxy") row.data.outputs[0] = new Proxy({}, {getPrototypeOf() {hooks++; throw Error();}});
    if (kind === "accessor") Object.defineProperty(row.data, "outputs", {enumerable: true, get() {hooks++; throw Error();}});
    f.state.row = row; const read = f.prepare(); assert.ok(read); await assert.rejects(read.invoke(), /original generated image review is unavailable/);
    assert.equal(f.state.prepares, 0, kind); assert.equal(hooks, 0, kind); assert.equal(await read.isSettled(), true);
  }
  const f = fixture(2); (f.state.row as any).data.outputs[1].fileName = "image-0.png";
  const read = f.prepare(); assert.ok(read); await assert.rejects(read.invoke()); assert.equal(f.state.prepares, 0);
});
test("original output review observes only strict original Promise returns without caller hooks", async () => {
  for (const kind of ["thenable", "constructor", "species", "then", "proxy"] as const) {
    const f = fixture(), promise = Promise.resolve(f.state.row); let hooks = 0, raw: unknown = promise;
    if (kind === "thenable") raw = {get then() {hooks++; return () => {};}};
    if (kind === "constructor") Object.defineProperty(promise, "constructor", {get() {hooks++; return Promise;}});
    if (kind === "species") Object.defineProperty(promise, "constructor", {value: {get [Symbol.species]() {hooks++; return Promise;}}});
    if (kind === "then") Object.defineProperty(promise, "then", {get() {hooks++; return Promise.prototype.then;}});
    if (kind === "proxy") raw = new Proxy(promise, {getPrototypeOf() {hooks++; return Promise.prototype;}});
    f.source.read = (() => raw) as typeof f.source.read;
    const read = f.prepare(); assert.ok(read); await assert.rejects(read.invoke());
    assert.equal(hooks, 0, kind); assert.equal(await read.isSettled(), false, kind); assert.equal(f.state.prepares, 0);
  }
});
test("original output review refuses malformed image facts after known original child closure", async () => {
  for (const patch of [{sha256: "invalid"}, {byteLength: 0}, {width: 65}, {mediaType: "text/plain"},
    {verification: {format: "png-structure-and-scanlines", localBytes: "sha256-current-local", taskLineage: "owner-required", nativeCustody: "checked"}}]) {
    const f = fixture(); f.state.result = {...f.state.result as object, ...patch};
    const read = f.prepare(); assert.ok(read); await assert.rejects(read.invoke());
    assert.equal(f.state.inspections, 1); assert.equal(await read.isSettled(), true);
  }
});
test("original output review cannot retire unsettled file IO; a later original witness can prove only closure", async () => {
  const f = fixture(); f.state.closed = false; const read = f.prepare(); assert.ok(read);
  await assert.rejects(read.invoke()); assert.equal(await read.isSettled(), false);
  f.state.closed = true; assert.equal(await read.isSettled(), true); assert.equal(f.state.prepares, 1);
});
test("original output review serially inspects the bounded output set and refuses changed runtime selections", async () => {
  const f = fixture(8), read = f.prepare(); assert.ok(read); const result = await read.invoke();
  assert.equal(result.images.length, 8); assert.equal(f.state.inspections, 8);
  assert.deepEqual(f.state.selections.map(x => x.fileName), Array.from({length: 8}, (_, i) => `image-${i}.png`));
  const g = fixture(); g.state.onInspect = async () => {(g.state.row as any).data.outputs[0].fileName = "substitute.png";};
  const denied = g.prepare(); assert.ok(denied); await assert.rejects(denied.invoke()); assert.equal(await denied.isSettled(), true);
});
test("a declined inert inspection closes the unused review without child IO or native completion credit", async () => {
  const f = fixture(); let declined = 0;
  f.source.prepareInspection = (() => {declined++; return undefined;}) as unknown as typeof f.source.prepareInspection;
  const read = f.prepare(); assert.ok(read); await assert.rejects(read.invoke());
  assert.equal(declined, 1); assert.equal(f.state.prepares, 0); assert.equal(f.state.inspections, 0);
  assert.equal(await read.isSettled(), true);
  await assert.rejects(read.invoke()); assert.equal(declined, 1);
});
test("a later declined inert inspection preserves the closed first child's own witness", async () => {
  const f = fixture(2), original = f.source.prepareInspection; let attempts = 0;
  f.source.prepareInspection = ((target, authority) => {
    if (++attempts === 2) return undefined;
    return original(target, authority);
  }) as typeof original;
  const read = f.prepare(); assert.ok(read); await assert.rejects(read.invoke());
  assert.equal(attempts, 2); assert.equal(f.state.prepares, 1); assert.equal(f.state.inspections, 1);
  assert.equal(await read.isSettled(), true);
});
test("malformed or asynchronous preparation remains unknown rather than an inert refusal", async () => {
  for (const value of [null, false, {}, Promise.resolve(undefined), {then() {assert.fail('no thenable hook');}}]) {
    const f = fixture(); f.source.prepareInspection = (() => value) as unknown as typeof f.source.prepareInspection;
    const read = f.prepare(); assert.ok(read); await assert.rejects(read.invoke());
    assert.equal(await read.isSettled(), false); assert.equal(f.state.inspections, 0);
  }
});
