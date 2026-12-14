import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {imageImportFixture, instrumentImageImportStore} from "../../../../hosts/shared/composition/tests/headless-image-output-import.fixture";
import {createStructuredApprovedImageImportStep, captureApprovedImageImportEffect, type ApprovedImageImportEffect} from "../headlessApprovedImageImportStep";
import {hasStructuredHeadlessPriorStepReceipts} from "../createStructuredHeadlessPlanStepOperationStore";
import {readStructuredApprovedPlan} from "../createStructuredHeadlessPlanReviewRepository";

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} original import metadata selects the exact separately approved step and readonly witness`, async t => {
    const f = await imageImportFixture(t, storage), options = {documents: f.f.documents, rootDirectory: f.directory, now: () => f.f.state.time,
      authorize: f.options.authorize, async prepare(_owner: unknown, request: ApprovedImageImportEffect["request"]) {return request;}, async readImportOutcome() {return false;}};
    const owner = createStructuredApprovedImageImportStep(options), selected = await owner.read(f.query, () => f.f.state.current);
    assert.equal(selected.kind, "import"); if (selected.kind !== "import") return;
    assert.equal(selected.effect.request.input.taskId, f.reviewed.taskId); assert.deepEqual(selected.effect.request.input.images, f.reviewed.images);
    assert.deepEqual(captureApprovedImageImportEffect(selected.effect), selected.effect);
    const allowed = await f.f.documents.runInOwnedTransaction!(async transaction => {
      assert.equal((await owner.inspect(transaction, selected.effect, () => true)).ok, true);
      return owner.authorize(transaction, selected.effect, () => true);
    }, () => {}); assert.equal(allowed.ok, true);
    assert.equal((await owner.authorize(f.f.documents, selected.effect, () => true)).ok, false, "cannot upgrade a platform root into an attempt view");
    const saved = await readStructuredApprovedPlan(f.f.scoped, f.query.target, 2, 1); assert.ok(saved);
    assert.equal(await hasStructuredHeadlessPriorStepReceipts(f.f.scoped, f.query.target, saved, 1, 2, () => f.f.state.time, () => true), false,
      "older generic owners still have no import-outcome capability");
    assert.deepEqual(await f.records(), {catalog: [], bindings: [], assets: {}});
    assert.deepEqual(await readFile(join(f.output, "synthetic-0.png")), f.bytes[0]);
  });

  test(`${storage} stale scope revision source expiry and revoked import metadata are denied`, async t => {
    const f = await imageImportFixture(t, storage), state = {source: true};
    const options = {documents: f.f.documents, rootDirectory: f.directory, now: () => f.f.state.time, authorize: f.options.authorize,
      async prepare(_owner: unknown, request: ApprovedImageImportEffect["request"]) {return state.source ? request : undefined;}, async readImportOutcome() {return false;}};
    const owner = createStructuredApprovedImageImportStep(options);
    for (const query of [{...f.query, approvalRevision: 1}, {...f.query, target: {...f.query.target, hostIncarnationId: randomUUID()}},
      {...f.query, target: {...f.query.target, scope: {...f.query.target.scope, registeredClientId: randomUUID()}}}]) assert.equal((await owner.read(query, () => true)).kind, "denied");
    state.source = false; assert.equal((await owner.read(f.query, () => true)).kind, "denied"); state.source = true;
    const selected = await owner.read(f.query, () => true); assert.equal(selected.kind, "import"); if (selected.kind !== "import") return;
    f.f.state.time = selected.expiresAt; assert.equal((await owner.read(f.query, () => true)).kind, "denied"); f.f.state.time = 1000;
    assert.ok((await f.decide({kind: "revoke"}, 2)).ok); assert.equal((await owner.read(f.query, () => true)).kind, "denied");
  });

  test(`${storage} final clock and original precommit withdrawal withhold import metadata`, async t => {
    const f = await imageImportFixture(t, storage); let clockWithdraws = false;
    const options = {documents: instrumentImageImportStore(f.f.documents, {beforeCommit() {if (clockWithdraws) f.f.state.current = false;}}),
      rootDirectory: f.directory, now: () => f.f.state.time, authorize: f.options.authorize,
      async prepare(_owner: unknown, request: ApprovedImageImportEffect["request"]) {return request;}, async readImportOutcome() {return false;}};
    const owner = createStructuredApprovedImageImportStep(options); clockWithdraws = true;
    assert.equal((await owner.read(f.query, () => f.f.state.current)).kind, "denied"); f.f.state.current = true; clockWithdraws = false;
    const clockOptions = {...options, now() {f.f.state.current = false; return 1000;}};
    assert.equal((await createStructuredApprovedImageImportStep(clockOptions).read(f.query, () => f.f.state.current)).kind, "denied");
    f.f.state.current = true; const original = options.prepare; options.prepare = async (_owner, request) => request;
    assert.equal((await owner.read(f.query, () => true)).kind, "denied"); options.prepare = original;
    assert.deepEqual(await f.records(), {catalog: [], bindings: [], assets: {}});
  });
}

test("image import metadata rejects active or malformed effects before supplied callbacks", () => {
  let calls = 0;
  for (const raw of [null, {}, {get target() {calls++; return {};}}]) assert.throws(() => captureApprovedImageImportEffect(raw));
  assert.equal(calls, 0);
});
