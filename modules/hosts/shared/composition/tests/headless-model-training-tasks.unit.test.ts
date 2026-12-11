import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";
import {createOriginalHeadlessTrainingTaskOwner, captureOriginalHeadlessTrainingTaskOwner,
  captureOriginalHeadlessTrainingTaskOwnerOption} from "../headlessModelTrainingTasks";
import {fixture} from "./headless-model-training-fixture";

for (const engine of ["Core", "SQLite"] as const) {
  test(engine + " original task book accepts and retains a settlement-capable original task without invoking it", async t => {
    const f = await fixture(t, engine), book = createOriginalHeadlessTrainingTaskOwner(), options = await f.makeOptions();
    let observations = 0; const start = await options.resolveStart();
    const {retainTask: _retain, ...runOptions} = options;
    const result = await book.runPrepared({...runOptions, resolveStart: async () => async (...args) => {
      const accepted = await start!(...args); if (accepted.kind !== "accepted") return accepted;
      const task = {...accepted.task, async isSettled() {assert.equal(this, task); observations++; return false;}};
      return {...accepted, task};
    }});
    assert.equal(result.result.ok, true); assert.equal(observations, 0);
    if (!result.result.ok) assert.fail();
    const reference = result.result.value.reference; assert.ok("taskId" in reference);
    const base = {documents: f.root, hostIncarnationId: f.host, scope: f.scope, isCurrent: () => true, authorize: async () => true};
    const request = {version: HEADLESS_CONTRACT_VERSION, operation: "models.training-task", input: {hostIncarnationId: f.host,
      workspaceId: f.scope.workspaceId, selection: {kind: "task", taskId: reference.taskId}}};
    assert.equal((await book.read({...base, request})).ok, true);
    assert.equal((await book.cancel({...base, request: {...request, operation: "models.cancel-training"}})).ok, true);
    assert.equal(observations, 0); assert.equal(f.state.starts, 1); assert.equal(f.state.cancels, 1);
  });
}

test("training task retention configuration is closed, finite and inert", () => {
  for (const maximumRetainedTasks of [0, -1, 257, 1.5, NaN, Infinity])
    assert.throws(() => createOriginalHeadlessTrainingTaskOwner({maximumRetainedTasks}));
  assert.ok(createOriginalHeadlessTrainingTaskOwner()); assert.ok(createOriginalHeadlessTrainingTaskOwner({maximumRetainedTasks: 1}));
  let reads = 0; const configuration = Object.defineProperty({}, "maximumRetainedTasks", {enumerable: true, get() {reads++; throw Error("PRIVATE");}});
  assert.throws(() => createOriginalHeadlessTrainingTaskOwner(configuration)); assert.equal(reads, 0);
  assert.throws(() => createOriginalHeadlessTrainingTaskOwner({unlimited: true} as never));
});

test("shared training book selection accepts only the factory original without invoking supplied hooks", () => {
  const original = createOriginalHeadlessTrainingTaskOwner();
  assert.ok(Object.isFrozen(original));
  assert.equal(captureOriginalHeadlessTrainingTaskOwner(original), original);
  assert.equal(captureOriginalHeadlessTrainingTaskOwnerOption({originalTrainingTaskOwner: original}), original);
  assert.equal(captureOriginalHeadlessTrainingTaskOwnerOption({}), undefined);
  let effects = 0;
  const proxy = new Proxy(original, {get() {effects++; throw Error("no access");},
    getOwnPropertyDescriptor() {effects++; throw Error("no reflection");}});
  for (const invalid of [undefined, null, {...original}, Object.create(original), proxy, Object.freeze({...original})]) {
    assert.equal(captureOriginalHeadlessTrainingTaskOwner(invalid), undefined);
    assert.throws(() => captureOriginalHeadlessTrainingTaskOwnerOption({originalTrainingTaskOwner: invalid}));
  }
  assert.throws(() => captureOriginalHeadlessTrainingTaskOwnerOption(Object.create({originalTrainingTaskOwner: original})));
  assert.throws(() => captureOriginalHeadlessTrainingTaskOwnerOption(Object.defineProperty({}, "originalTrainingTaskOwner",
    {enumerable: true, get() {effects++; return original;}})));
  assert.throws(() => captureOriginalHeadlessTrainingTaskOwnerOption(new Proxy({}, {
    getOwnPropertyDescriptor() {effects++; throw Error("no reflection");}, has() {effects++; throw Error("no lookup");}})));
  const activePrototype = new Proxy({}, {has() {effects++; return false;},
    getOwnPropertyDescriptor() {effects++; throw Error("no inherited reflection");},
    getPrototypeOf() {effects++; throw Error("no inherited traversal");}});
  assert.throws(() => captureOriginalHeadlessTrainingTaskOwnerOption(Object.create(activePrototype)));
  assert.throws(() => captureOriginalHeadlessTrainingTaskOwnerOption(Object.assign(Object.create(activePrototype),
    {originalTrainingTaskOwner: original})));
  let deep = {};
  for (let depth = 0; depth < 10; depth++) deep = Object.create(deep);
  assert.throws(() => captureOriginalHeadlessTrainingTaskOwnerOption(deep));
  assert.equal(effects, 0);
});

for (const engine of ["Core", "SQLite"] as const) {
  test(engine + " two fixed entry facades share one original retention budget and original task controls", async t => {
    const first = await fixture(t, engine), second = await fixture(t, engine);
    const original = createOriginalHeadlessTrainingTaskOwner({maximumRetainedTasks: 1});
    const ordinary = captureOriginalHeadlessTrainingTaskOwnerOption({originalTrainingTaskOwner: original})!;
    const app = captureOriginalHeadlessTrainingTaskOwnerOption({originalTrainingTaskOwner: original})!;
    assert.equal(ordinary, app);
    const {retainTask: _first, ...firstOptions} = await first.makeOptions();
    const accepted = await ordinary.runPrepared(firstOptions);
    assert.equal(accepted.result.ok, true);
    const {retainTask: _second, ...secondOptions} = await second.makeOptions();
    assert.equal((await app.runPrepared(secondOptions)).result.ok, false);
    assert.equal(first.state.starts, 1); assert.equal(second.state.starts, 0);
    if (!accepted.result.ok) assert.fail();
    const reference = accepted.result.value.reference;
    assert.ok("taskId" in reference);
    const request = {version: HEADLESS_CONTRACT_VERSION, operation: "models.training-task", input: {hostIncarnationId: first.host,
      workspaceId: first.scope.workspaceId, selection: {kind: "task", taskId: reference.taskId}}};
    const query = {documents: first.root, hostIncarnationId: first.host, scope: first.scope,
      isCurrent: () => true, authorize: async () => true, request};
    assert.equal((await app.read(query)).ok, true);
    assert.equal((await ordinary.read({...query, isCurrent: () => false})).ok, false);
    assert.equal((await app.read({...query, documents: second.root, hostIncarnationId: second.host, scope: second.scope})).ok, false);
    assert.equal((await app.cancel({...query, request: {...request, operation: "models.cancel-training"}})).ok, true);
    assert.equal(first.state.cancels, 1); assert.equal(second.state.cancels, 0);
  });
}
test("missing accepted training lineage cannot be turned into a generic task lookup or cancellation", async () => {
  const book = createOriginalHeadlessTrainingTaskOwner(), host = randomUUID();
  const scope = {organizationId: createOrganizationId("org.training-controls"), workspaceId: createWorkspaceId("workspace.training-controls"),
    principalId: "principal.synthetic", registeredClientId: randomUUID()};
  let authorizations = 0;
  const base = {documents: createInMemoryStructuredDocumentStore(), hostIncarnationId: host, scope, isCurrent: () => true,
    authorize: async () => {authorizations++; return true;}};
  const request = {version: HEADLESS_CONTRACT_VERSION, operation: "models.training-task", input: {hostIncarnationId: host,
    workspaceId: scope.workspaceId, selection: {kind: "task", taskId: randomUUID()}}};
  assert.deepEqual(await book.read({...base, request}), {ok: false, code: "headless.forbidden"});
  assert.deepEqual(await book.reviewCompletion({...base, request}), {ok: false, code: "headless.forbidden"});
  assert.deepEqual(await book.reviewCandidate({...base, request}), {ok: false, code: "headless.forbidden"});
  assert.deepEqual(await book.bindSave({...base, request}, {saveId: randomUUID(), candidateDigest: "sha256:" + "a".repeat(64), name: "Model"},
    {isCurrent: () => true, stillAllowed: async () => true, mayDiscard: async () => true}), {ok: false, code: "headless.forbidden"});
  assert.deepEqual(await book.cancel({...base, request: {...request, operation: "models.cancel-training"}}), {ok: false, code: "headless.forbidden"});
  assert.equal(authorizations, 5);
  const count = authorizations;
  assert.deepEqual(await book.read({...base, request: {...request, operation: "models.task"}}), {ok: false, code: "headless.invalid-request"});
  assert.equal(authorizations, count);
});
test("malformed original runner inputs have no effect or task authority", async () => {
  const book = createOriginalHeadlessTrainingTaskOwner();
  assert.deepEqual(await book.runPrepared({prepared: new Proxy({}, {get() {assert.fail("No proxy getter.");}})} as never),
    {result: {ok: false, code: "headless.operation-unconfirmed"}});
});

test("current candidate readers cannot be injected through task-book configuration", () => {
  let calls = 0;
  assert.throws(() => createOriginalHeadlessTrainingTaskOwner({maximumRetainedTasks: 1,
    reviewCandidate: async () => {calls++; return {kind: "not-ready"};}} as never));
  const getter = Object.defineProperty({maximumRetainedTasks: 1}, "reviewCandidate", {enumerable: true,
    get() {calls++; throw Error("must not execute");}});
  assert.throws(() => createOriginalHeadlessTrainingTaskOwner(getter)); assert.equal(calls, 0);
});
