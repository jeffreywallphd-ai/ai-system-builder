import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {DatabaseSync} from "node:sqlite";
import test, {type TestContext} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  readManagedBrowserPlanApprovalValue} from "../../../../contracts/headless";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore, type StructuredDocumentWriteOptions} from "../../shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../sqlite/sqlite-database";
import {createStructuredHeadlessPlanReviewRepository, createStructuredHeadlessStoredPlanReviewRepository,
  readStructuredApprovedPlan, readStructuredHeadlessPlanModelPermission, type ImageImportReviewOptions} from "../createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStep} from "../createStructuredHeadlessPlanStepOperationStore";
import {validateHeadlessPlanSavedSources} from "../../../../hosts/shared/composition/headlessPlanReview";

const hash = (raw: unknown) => createHash("sha256").update(JSON.stringify(raw)).digest("hex");
async function fixture(t: TestContext, storage: "Core" | "SQLite" = "Core") {
  let database: DatabaseSync | undefined;
  if (storage === "SQLite") {database = new DatabaseSync(":memory:"); migrateLocalSqliteDatabase(database); t.after(() => database!.close());}
  const platform = database ? createSqliteStructuredDocumentStore(database) : createInMemoryStructuredDocumentStore();
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const scope = {organizationId: createOrganizationId("org.image-import"), workspaceId: createWorkspaceId("workspace.image-import"),
    principalId: "principal.synthetic", registeredClientId: randomUUID()};
  const image = (index: number) => ({index, mediaType: "image/png", width: 64, height: 128, byteLength: 1234, sha256: "a".repeat(64)});
  const first = {operation: "models.import-images", idempotencyKey: randomUUID(), name: "Product images", taskId: randomUUID(),
    reviewDigest: "sha256:" + "b".repeat(64), images: [image(0)]};
  const proposal = {hostIncarnationId: host, workspaceId: scope.workspaceId, steps: [first, {...first, idempotencyKey: randomUUID(), images: [image(1)]}]};
  const caps = {allowLocalFileSave: false, allowModelImageImport: true};
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, caps); assert.ok(parsed.ok);
  const target = {hostIncarnationId: host, scope, fingerprint: hash(parsed.preview)}, partition = platform.forOrganization(scope.organizationId);
  await partition.writeDocument("image-import-test-policy", scope.workspaceId, {allowed: true});
  await partition.writeDocument("image-import-test-reviews", first.taskId, {reviewDigest: first.reviewDigest, images: [image(0), image(1)]});
  const state = {current: true, now: 1000, validations: 0, source: true as true | false | "stale", onValidate() {}, onNow() {}};
  const now = () => {state.onNow(); return state.now;};
  const current = () => state.current;
  const policy: Parameters<typeof createStructuredHeadlessPlanReviewRepository>[1] = async (owner, actual) => {
    assert.equal(owner.organizationId, undefined);
    const record = await owner.forOrganization(scope.organizationId).readDocument<{allowed: boolean}>("image-import-test-policy", scope.workspaceId);
    return record?.value.allowed === true && isDeepStrictEqual(actual.scope, scope) && actual.hostIncarnationId === host;
  };
  const validate: NonNullable<ImageImportReviewOptions["validate"]> = async (owner, actual, requests, transaction) => {
    state.validations++; assert.equal(owner.organizationId, scope.organizationId); assert.equal(transaction?.organizationId, undefined);
    assert.deepEqual(actual, target); state.onValidate();
    if (state.source !== true) return state.source;
    for (const request of requests) {
      assert.equal(request.operation, "models.import-images");
      if (request.operation !== "models.import-images") return false;
      const source = await owner.readDocument<{reviewDigest: string; images: unknown[]}>("image-import-test-reviews", request.input.taskId);
      if (!source || source.value.reviewDigest !== request.input.reviewDigest || request.input.images.some(image =>
        !isDeepStrictEqual(source.value.images[image.index], image))) return "stale";
    }
    return true;
  };
  const imports: ImageImportReviewOptions = {allowNew: true, allowStored: true, validate};
  const args: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [platform, policy, now]; args[27] = imports;
  const reviews = createStructuredHeadlessPlanReviewRepository(...args), query = {target, isCurrent: current};
  const decide = (mode: "whole-plan" | "each-change", channel: "app-popup" | "authenticated-chat", step = 1, revision = 1) =>
    new HeadlessBuildPlanReviewUseCase(reviews, now).decide({fingerprint: target.fingerprint, expectedRevision: revision,
      decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step}}, host, scope,
      {organizationId: scope.organizationId, principalId: scope.principalId, channel, isCurrent: current, canDecide: async () => true});
  return {platform, partition, host, scope, proposal, parsed, target, caps, state, now, current, policy, imports, args, reviews, query, decide};
}

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} private import permission facts require only the separate complete import source owner`, async t => {
    const f = await fixture(t, storage); assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
    const facts = (images?: ImageImportReviewOptions, imports?: ImageImportReviewOptions) =>
      readStructuredHeadlessPlanModelPermission(f.partition, f.target, false, false, false, false, false, false, false, images, imports);
    assert.equal(await facts(), undefined);
    assert.equal(await facts(f.imports), undefined, "generation support cannot enable import");
    const before = f.state.validations;
    assert.deepEqual(await facts(undefined, f.imports), {requiresModelRead: false, requiresArtifactWrite: true,
      requiresArtifactRead: true, requiresImageImport: true});
    assert.equal(f.state.validations, before);
    assert.equal(await readStructuredApprovedPlan(f.partition, f.target, 1, 1), undefined);
    for (const incomplete of [{allowStored: true}, {allowNew: true, validate: f.imports.validate}, Object.create(f.imports)])
      assert.equal(await facts(undefined, incomplete as ImageImportReviewOptions), undefined);
    const imports = {...f.imports}, partition = {...f.partition,
      async readDocument<T>(...args: Parameters<typeof f.partition.readDocument<T>>) {
        const row = await f.partition.readDocument<T>(...args); imports.validate = async () => true; return row;
      }};
    assert.equal(await readStructuredHeadlessPlanModelPermission(partition, f.target,
      false, false, false, false, false, false, false, undefined, imports), undefined);
  });

  for (const channel of ["app-popup", "authenticated-chat"] as const) for (const mode of ["whole-plan", "each-change"] as const) {
    test(`${storage} exact image import uses original ${channel}/${mode} approval without execution`, async t => {
      const f = await fixture(t, storage), proposed = await f.reviews.propose({...f.query, proposal: f.proposal}); assert.ok(proposed.ok, JSON.stringify(proposed));
      assert.equal(f.state.validations, 1);
      const selection = {workspaceId: f.scope.workspaceId, registeredClientId: f.scope.registeredClientId, fingerprint: f.target.fingerprint};
      const packet = {selection, viewId: randomUUID(), preview: proposed.snapshot.preview, state: {...proposed.snapshot.state, fingerprint: f.target.fingerprint}};
      assert.ok(readDesktopPlanApprovalView(packet, selection, f.caps));
      assert.ok(readManagedBrowserPlanApprovalValue({operation: "open", selection,
        document: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}}, packet, f.caps));
      const first = await f.decide(mode, channel); assert.ok(first.ok, JSON.stringify(first));
      assert.equal(first.state.lastChannel, channel); assert.equal(first.state.approvedSteps, mode === "whole-plan" ? 2 : 1);
      if (mode === "each-change") {const second = await f.decide(mode, channel, 2, 2); assert.ok(second.ok); assert.equal(second.state.approvedSteps, 2);}
      const revision = mode === "whole-plan" ? 2 : 3;
      const saved = await readStructuredApprovedPlan(f.partition, f.target, revision, 1); assert.ok(saved); assert.deepEqual(saved.requests, f.parsed.requests);
      assert.equal(await prepareStructuredHeadlessPlanStep(f.platform, {...f.query, approvalRevision: revision, step: 1}, async () => true, () => f.state.now), undefined);
      assert.equal(await readStructuredHeadlessPlanModelPermission(f.partition, f.target), undefined);
      assert.deepEqual(await f.decide(mode, channel), {ok: false, code: "stale"});
      const baseline = createStructuredHeadlessPlanReviewRepository(f.platform, f.policy, () => f.state.now);
      assert.deepEqual(await baseline.read(f.query), {ok: false, code: "forbidden"});
      const storedArgs: Parameters<typeof createStructuredHeadlessStoredPlanReviewRepository> = [f.platform, f.policy, () => f.state.now]; storedArgs[16] = f.imports;
      const stored = createStructuredHeadlessStoredPlanReviewRepository(...storedArgs); assert.ok((await stored.read(f.query)).ok); assert.equal("propose" in stored, false);
    });
  }

  test(`${storage} stale original image review refuses grants and duplicate proposal but allows safe revocation`, async t => {
    const f = await fixture(t, storage); assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
    f.state.source = "stale";
    assert.deepEqual(await f.decide("whole-plan", "app-popup"), {ok: false, code: "stale"});
    assert.deepEqual(await f.reviews.propose({...f.query, proposal: f.proposal}), {ok: false, code: "stale"});
    f.state.source = true; assert.ok((await f.decide("whole-plan", "authenticated-chat")).ok); f.state.source = false;
    const revoked = await new HeadlessBuildPlanReviewUseCase(f.reviews, () => f.state.now).decide({fingerprint: f.target.fingerprint, expectedRevision: 2,
      decision: {kind: "revoke"}}, f.host, f.scope, {organizationId: f.scope.organizationId, principalId: f.scope.principalId,
        channel: "app-popup", isCurrent: f.current, canDecide: async () => true});
    assert.ok(revoked.ok); assert.equal(revoked.state.status, "revoked");
    assert.equal(await readStructuredApprovedPlan(f.partition, f.target, 3, 1), undefined);
  });

  test(`${storage} missing and generation-only source owners cannot approve image import`, async t => {
    const f = await fixture(t, storage);
    for (const imports of [undefined, {allowNew: true, allowStored: true}, {...f.imports, allowNew: false}]) {
      const args = [...f.args] as typeof f.args; args[27] = imports;
      if (!imports) args[26] = f.imports;
      assert.deepEqual(await createStructuredHeadlessPlanReviewRepository(...args).propose({...f.query, proposal: f.proposal}), {ok: false, code: "invalid"});
    }
    assert.equal(f.state.validations, 0);
  });

  test(`${storage} permission, caller, review and captured configuration changes prevent a grant`, async t => {
    const f = await fixture(t, storage);
    f.state.onValidate = () => {f.state.current = false;};
    assert.deepEqual(await f.reviews.propose({...f.query, proposal: f.proposal}), {ok: false, code: "forbidden"});
    f.state.current = true; f.state.onValidate = () => {(f.imports as any).validate = async () => true;};
    assert.deepEqual(await f.reviews.propose({...f.query, proposal: f.proposal}), {ok: false, code: "forbidden"});
    const clean = await fixture(t, storage); assert.ok((await clean.reviews.propose({...clean.query, proposal: clean.proposal})).ok);
    await clean.partition.writeDocument("image-import-test-policy", clean.scope.workspaceId, {allowed: false});
    assert.deepEqual(await clean.decide("whole-plan", "app-popup"), {ok: false, code: "forbidden"});
    await clean.partition.writeDocument("image-import-test-policy", clean.scope.workspaceId, {allowed: true});
    const foreign = {...clean.target, scope: {...clean.scope, registeredClientId: randomUUID()}};
    assert.deepEqual(await clean.reviews.read({target: foreign, isCurrent: clean.current}), {ok: false, code: "forbidden"});
  });

  test(`${storage} actual precommit source withdrawal rolls back a private approval write`, async t => {
    const f = await fixture(t, storage);
    const original: NonNullable<StructuredDocumentStore["runInOwnedTransaction"]> = f.platform.runInOwnedTransaction!.bind(f.platform);
    let privateWrite = false;
    const platform = {...f.platform, runInOwnedTransaction: async <T>(visit: (owner: StructuredDocumentStore) => Promise<T>, fence: () => void) => original<T>(async owner => {
      const scoped = owner.forOrganization(f.scope.organizationId);
      const write: StructuredDocumentStore["writeDocument"] = scoped.writeDocument.bind(scoped);
      scoped.writeDocument = async <V>(namespace: string, key: string, value: V, options?: StructuredDocumentWriteOptions) => {
        const result = await write<V>(namespace, key, value, options);
        if (namespace === "headless/system-builder/plan-reviews") {
          privateWrite = !!await scoped.readDocument(namespace, key); (f.imports as any).allowNew = false;
        }
        return result;
      };
      const wrapped = {...owner, forOrganization: (id: typeof f.scope.organizationId) => id === f.scope.organizationId ? scoped : owner.forOrganization(id)};
      return visit(wrapped);
    }, fence)};
    const args = [...f.args] as typeof f.args; args[0] = platform;
    const result = await createStructuredHeadlessPlanReviewRepository(...args).propose({...f.query, proposal: f.proposal});
    assert.deepEqual(result, {ok: false, code: "forbidden"}); assert.equal(privateWrite, true);
    const key = hash([...Object.values(f.scope), f.host, f.target.fingerprint]);
    assert.equal(await f.partition.readDocument("headless/system-builder/plan-reviews", key), undefined);
  });

  test(`${storage} real review metadata changes deny advancing grants and input mutation cannot rewrite the captured selection`, async t => {
    const f = await fixture(t, storage); f.state.onValidate = () => {f.proposal.steps[0].images[0].sha256 = "d".repeat(64);};
    const proposed = await f.reviews.propose({...f.query, proposal: f.proposal}); assert.ok(proposed.ok);
    assert.deepEqual(proposed.snapshot.preview, f.parsed.preview);
    const taskId = f.proposal.steps[0].taskId;
    const original = (await f.partition.readDocument<any>("image-import-test-reviews", taskId))!;
    original.value.images[0].sha256 = "c".repeat(64);
    await f.partition.writeDocument("image-import-test-reviews", taskId, original.value, {expectedRevision: original.revision});
    f.state.onValidate = () => {};
    assert.deepEqual(await f.decide("whole-plan", "authenticated-chat"), {ok: false, code: "stale"});
    assert.equal(await readStructuredApprovedPlan(f.partition, f.target, 1, 1), undefined);
  });
}

test("import source validation refuses active options, unsafe Promise contracts and stale expiry", async t => {
  const f = await fixture(t); let hooks = 0;
  const active = Object.defineProperty({allowNew: true, allowStored: true}, "validate", {enumerable: true, get() {hooks++; return f.imports.validate;}});
  const args = [...f.args] as typeof f.args; args[27] = active;
  assert.deepEqual(await createStructuredHeadlessPlanReviewRepository(...args).propose({...f.query, proposal: f.proposal}), {ok: false, code: "invalid"});
  args[27] = {...f.imports, validate: (() => ({then() {hooks++;}})) as any};
  assert.deepEqual(await createStructuredHeadlessPlanReviewRepository(...args).propose({...f.query, proposal: f.proposal}), {ok: false, code: "forbidden"});
  assert.equal(hooks, 0);
  assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok); f.state.now += 16 * 60 * 1000;
  assert.deepEqual(await f.decide("whole-plan", "app-popup"), {ok: false, code: "expired"});
});

test("shared source admission requires the distinct import validator and fresh currentness", async t => {
  const f = await fixture(t), input: Parameters<typeof validateHeadlessPlanSavedSources> = [f.partition, f.scope.workspaceId, f.parsed.requests, f.current];
  input[15] = async () => true;
  assert.equal(await validateHeadlessPlanSavedSources(...input), false);
  input[16] = async () => true; assert.equal(await validateHeadlessPlanSavedSources(...input), true);
  input[16] = async () => "stale"; assert.equal(await validateHeadlessPlanSavedSources(...input), "stale");
  input[16] = async () => {f.state.current = false; return true;}; assert.equal(await validateHeadlessPlanSavedSources(...input), false);
});

for (const storage of ["Core", "SQLite"] as const) for (const boundary of ["precommit", "postawait"] as const)
for (const withdrawal of ["caller", "configuration"] as const) {
  test(`${storage} final clock ${boundary}/${withdrawal} cannot commit or publish stale import approval`, async t => {
    const f = await fixture(t, storage); assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
    let phase = "idle", fired = false;
    const original: NonNullable<StructuredDocumentStore["runInOwnedTransaction"]> = f.platform.runInOwnedTransaction!.bind(f.platform);
    const documents: StructuredDocumentStore = {...f.platform, async runInOwnedTransaction<T>(visit: (owner: StructuredDocumentStore) => Promise<T>, fence: () => void) {
      const result = await original<T>(visit, () => {phase = "precommit"; try {fence();} finally {phase = "idle";}});
      phase = "postawait"; return result;
    }};
    f.state.onNow = () => {
      if (phase !== boundary || fired) return;
      fired = true;
      if (withdrawal === "caller") f.state.current = false;
      else (f.imports as any).validate = async () => true;
    };
    const args = [...f.args] as typeof f.args; args[0] = documents;
    // Exercise the original metadata boundary directly. The ordinary app's
    // additional caller checks must not hide a stale repository result.
    const result = await createStructuredHeadlessPlanReviewRepository(...args).decide({...f.query, update: previous => ({ok: true,
      state: {...previous, revision: previous.revision + 1, approvedSteps: previous.stepCount,
        status: "approved", mode: "whole-plan", lastChannel: "app-popup"}})});
    assert.equal(fired, true); assert.deepEqual(result, {ok: false, code: "forbidden"});
    const rows = await f.partition.listDocuments<{state: {status: string}}>("headless/system-builder/plan-reviews"); assert.equal(rows.length, 1);
    assert.equal(rows[0].revision, boundary === "precommit" ? 1 : 2);
    assert.equal(rows[0].value.state.status, boundary === "precommit" ? "pending" : "approved");
    // Withdrawal after a confirmed commit withholds publication; it cannot
    // undo the existing authorized grant or turn it into rollback evidence.
  });
}
