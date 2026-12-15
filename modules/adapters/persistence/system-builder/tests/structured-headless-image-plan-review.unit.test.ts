import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {isDeepStrictEqual} from "node:util";
import test, {type TestContext} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  readManagedBrowserPlanApprovalValue} from "../../../../contracts/headless";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {createInMemoryStructuredDocumentStore} from "../../shared";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../sqlite";
import {createStructuredHeadlessPlanReviewRepository, createStructuredHeadlessStoredPlanReviewRepository,
  readStructuredApprovedPlan, readStructuredHeadlessPlanModelPermission, type ImageGenerationReviewOptions} from "../createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStep} from "../createStructuredHeadlessPlanStepOperationStore";
import {validateHeadlessPlanSavedSources} from "../../../../hosts/shared/composition/headlessPlanReview";

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function fixture(t: TestContext, storage: "Core" | "SQLite" = "Core") {
  let platform = createInMemoryStructuredDocumentStore();
  if (storage === "SQLite") {
    const boundary = await realpath(tmpdir()), directory = await realpath(await mkdtemp(join(boundary, "image-plan-review-")));
    const identity = await lstat(directory, {bigint: true});
    let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;
    t.after(async () => {
      await database?.close(); const current = await lstat(directory, {bigint: true});
      assert.equal(dirname(directory), boundary); assert.equal(await realpath(directory), directory);
      assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
      await rm(directory, {recursive: true});
    });
    database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory})});
    platform = database.documents;
  }
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const scope = {organizationId: createOrganizationId("org.image-plan"), workspaceId: createWorkspaceId("workspace.image-plan"),
    principalId: "principal.synthetic", registeredClientId: randomUUID()};
  const at = "2026-11-27T00:00:00.000Z";
  const first = {operation: "models.generate-image", idempotencyKey: randomUUID(), name: "Product illustration",
    model: {modelRecordId: "model.synthetic-image", updatedAt: at},
    checkpointReference: {workspaceId: scope.workspaceId, modelRecordId: "model.synthetic-image", updatedAt: at,
      fileName: "image.safetensors", byteLength: 1024, sha256: "a".repeat(64)},
    promptDigest: "sha256:" + "b".repeat(64), settings: {width: 512, height: 512, steps: 20, cfg: 7, seed: 0, numImages: 1}};
  const proposal = {hostIncarnationId: host, workspaceId: scope.workspaceId,
    steps: [first, {...first, idempotencyKey: randomUUID(), name: "Alternative illustration", promptDigest: "sha256:" + "c".repeat(64)}]};
  const caps = {allowLocalFileSave: false, allowModelImageGeneration: true};
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, caps); assert.ok(parsed.ok);
  const target = {hostIncarnationId: host, scope, fingerprint: hash(parsed.preview)};
  const state = {current: true, allowed: true, source: true as true | false | "stale", validations: 0, now: 1000,
    onValidate: () => {}};
  const current = () => state.current;
  const policy: Parameters<typeof createStructuredHeadlessPlanReviewRepository>[1] = async (owner, actual) => {
    assert.equal(owner.organizationId, undefined);
    return state.allowed && isDeepStrictEqual(actual.scope, scope) && actual.hostIncarnationId === host;
  };
  const validate: NonNullable<ImageGenerationReviewOptions["validate"]> = async (partition, actual, requests, owner) => {
    state.validations++; state.onValidate(); assert.equal(partition.organizationId, scope.organizationId);
    assert.equal(owner.organizationId, undefined); assert.deepEqual(actual.scope, scope);
    return state.source !== true ? state.source : JSON.stringify(requests) === JSON.stringify(parsed.requests) ? true : "stale";
  };
  const images: ImageGenerationReviewOptions = {allowNew: true, allowStored: true, validate};
  const args: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [platform, policy, () => state.now];
  args[26] = images;
  const reviews = createStructuredHeadlessPlanReviewRepository(...args);
  const query = {target, isCurrent: current}, partition = platform.forOrganization(scope.organizationId);
  const decide = (mode: "whole-plan" | "each-change", channel: "app-popup" | "authenticated-chat", revision: number, step = 1) =>
    new HeadlessBuildPlanReviewUseCase(reviews, () => state.now).decide({fingerprint: target.fingerprint, expectedRevision: revision,
      decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step}}, host, scope,
      {organizationId: scope.organizationId, principalId: scope.principalId, channel, isCurrent: current, canDecide: async () => state.allowed});
  return {platform, partition, host, scope, first, proposal, caps, parsed, target, query, state, policy, validate, images, args, reviews, decide};
}

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} private image permission facts require the distinct complete stored source owner`, async t => {
    const f = await fixture(t, storage); assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
    const facts = (images?: ImageGenerationReviewOptions, imports?: ImageGenerationReviewOptions,
      partition = f.partition, target = f.target) => readStructuredHeadlessPlanModelPermission(
        partition, target, false, false, false, false, false, false, false, images, imports);
    const before = f.state.validations;
    assert.equal(await facts(), undefined);
    assert.equal(await facts(undefined, f.images), undefined, "import support cannot enable generation");
    assert.deepEqual(await facts(f.images), {requiresModelRead: true, requiresArtifactWrite: false, requiresImageGeneration: true});
    assert.equal(f.state.validations, before, "permission facts must not call a source validator or perform its file work");
    assert.equal(await readStructuredApprovedPlan(f.partition, f.target, 1, 1), undefined, "facts never grant approval");
    for (const patch of [{organizationId: createOrganizationId("org.foreign")}, {workspaceId: createWorkspaceId("workspace.foreign")},
      {principalId: "principal.foreign"}, {registeredClientId: randomUUID()}])
      assert.equal(await facts(f.images, undefined, f.partition, {...f.target, scope: {...f.scope, ...patch}}), undefined);
    assert.equal(await facts(f.images, undefined, f.platform.forOrganization(createOrganizationId("org.foreign"))), undefined);
    let traps = 0;
    const active = Object.defineProperty({allowStored: true}, "validate", {enumerable: true, get() {traps++; throw Error("PRIVATE");}});
    const proxy = new Proxy({}, {getPrototypeOf() {traps++; throw Error("PRIVATE");}, ownKeys() {traps++; throw Error("PRIVATE");}});
    const callback = new Proxy(f.validate, {apply() {traps++; throw Error("PRIVATE");}});
    for (const incomplete of [{allowStored: true}, {validate: f.validate}, {allowNew: true, validate: f.validate},
      Object.create(f.images), active, proxy, {allowStored: true, validate: callback}])
      assert.equal(await facts(incomplete as ImageGenerationReviewOptions), undefined);
    assert.equal(traps, 0);
  });

  test(`${storage} an image capability changed during the original metadata read supplies no permission facts`, async t => {
    const f = await fixture(t, storage); assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
    for (const change of ["validator", "stored", "shape"] as const) {
      const images = {...f.images}; let reads = 0;
      const partition = {...f.partition, async readDocument<T>(...args: Parameters<typeof f.partition.readDocument<T>>) {
        const row = await f.partition.readDocument<T>(...args); reads++;
        if (change === "validator") images.validate = async () => true;
        else if (change === "stored") images.allowStored = false;
        else Object.defineProperty(images, "extra", {value: true, enumerable: true});
        return row;
      }};
      assert.equal(await readStructuredHeadlessPlanModelPermission(partition, f.target,
        false, false, false, false, false, false, false, images), undefined);
      assert.equal(reads, 1);
    }
  });

  test(`${storage} generation with ordinary steps keeps image facts and separate import decisions`, async t => {
    const f = await fixture(t, storage);
    const proposal = {...f.proposal, steps: [...f.proposal.steps, {operation: "models.import-images", idempotencyKey: randomUUID(),
      name: "Reviewed image", taskId: randomUUID(), reviewDigest: "sha256:" + "d".repeat(64),
      images: [{index: 0, mediaType: "image/png", width: 64, height: 64, byteLength: 1234, sha256: "e".repeat(64)}]}]};
    assert.equal(parseHeadlessBuildPlanProposal(proposal, f.host, {...f.caps, allowModelImageImport: true}).ok, false,
      "generation and import must retain separate plans");
    const ordinaryProposal = {...f.proposal, steps: [{operation: "systems.create", idempotencyKey: randomUUID(),
      name: "Support System", templateId: "reference.secured-data-review@1.0.0"}, ...f.proposal.steps]};
    const parsed = parseHeadlessBuildPlanProposal(ordinaryProposal, f.host, f.caps); assert.ok(parsed.ok);
    const target = {...f.target, fingerprint: hash(parsed.preview)};
    // Controlled metadata eligibility only. No image bytes, runtime or import.
    const images = {allowNew: true, allowStored: true, async validate() {return true as const;}},
      imports = {allowNew: true, allowStored: true, async validate() {return true as const;}};
    const args = [...f.args] as typeof f.args; args[26] = images; args[27] = imports;
    assert.ok((await createStructuredHeadlessPlanReviewRepository(...args).propose({...f.query, target, proposal: ordinaryProposal})).ok);
    const facts = (generation?: ImageGenerationReviewOptions, importing?: ImageGenerationReviewOptions) =>
      readStructuredHeadlessPlanModelPermission(f.partition, target, false, false, false, false, false, false, false, generation, importing);
    assert.equal(await facts(undefined, imports), undefined);
    assert.deepEqual(await facts(images), {requiresModelRead: true, requiresArtifactWrite: false, requiresImageGeneration: true});
  });

  test(`${storage} mixed Context and image generation preserves the original Context permission family`, async t => {
    const f = await fixture(t, storage), at = "2026-11-27T00:00:00.000Z";
    const query = {operation: "context.query", idempotencyKey: randomUUID(),
      reference: {workspaceId: f.scope.workspaceId, contextId: randomUUID(), taskId: randomUUID(), kind: "rag-database",
        artifactDigest: "sha256:" + "d".repeat(64)}, queryDigest: "sha256:" + "e".repeat(64),
      modelRecordId: "model.synthetic-embedding", modelUpdatedAt: at, maximumResults: 3, embeddingDevice: "cpu"};
    const proposal = {...f.proposal, steps: [query, ...f.proposal.steps]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, f.host, {...f.caps, allowContextQuery: true}); assert.ok(parsed.ok);
    const target = {...f.target, fingerprint: hash(parsed.preview)};
    // Controlled saved-source eligibility isolates the permission projection.
    // This is no RAG query, checkpoint observation or runtime qualification.
    const images = {allowNew: true, allowStored: true, async validate() {return true as const;}};
    const args = [...f.args] as typeof f.args; args[3] = async () => true; args[12] = true; args[26] = images;
    assert.ok((await createStructuredHeadlessPlanReviewRepository(...args).propose({...f.query, target, proposal})).ok);
    assert.deepEqual(await readStructuredHeadlessPlanModelPermission(f.partition, target,
      false, false, false, false, false, false, false, images), {requiresModelRead: true,
      requiresArtifactWrite: false, requiresImageGeneration: true, requiresContextModelRead: true});
  });
}

for (const storage of ["Core", "SQLite"] as const) for (const channel of ["app-popup", "authenticated-chat"] as const)
for (const mode of ["whole-plan", "each-change"] as const)
test(`${storage} exact image approval uses original ${channel}/${mode} records without executing`, async t => {
  const f = await fixture(t, storage), proposed = await f.reviews.propose({...f.query, proposal: f.proposal}); assert.ok(proposed.ok, JSON.stringify(proposed));
  assert.equal(f.state.validations, 1);
  const selection = {workspaceId: f.scope.workspaceId, registeredClientId: f.scope.registeredClientId, fingerprint: f.target.fingerprint};
  const packet = {selection, viewId: randomUUID(), preview: proposed.snapshot.preview,
    state: {...proposed.snapshot.state, fingerprint: f.target.fingerprint}};
  assert.ok(readDesktopPlanApprovalView(packet, selection, f.caps));
  assert.ok(readManagedBrowserPlanApprovalValue({operation: "open", selection,
    document: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}}, packet, f.caps));
  const first = await f.decide(mode, channel, 1); assert.ok(first.ok, JSON.stringify(first));
  assert.equal(first.state.approvedSteps, mode === "whole-plan" ? 2 : 1); assert.equal(first.state.lastChannel, channel);
  assert.equal(f.state.validations, 2);
  if (mode === "each-change") {
    const second = await f.decide(mode, channel, 2, 2); assert.ok(second.ok, JSON.stringify(second));
    assert.equal(second.state.approvedSteps, 2); assert.equal(second.state.status, "approved");
  }
  const revision = mode === "whole-plan" ? 2 : 3;
  const saved = await readStructuredApprovedPlan(f.partition, f.target, revision, 1); assert.ok(saved);
  assert.deepEqual(saved.requests, f.parsed.requests);
  assert.equal(await prepareStructuredHeadlessPlanStep(f.platform, {...f.query, approvalRevision: revision, step: 1}, async () => true, () => f.state.now), undefined);
  assert.equal(await readStructuredHeadlessPlanModelPermission(f.partition, f.target), undefined);
  assert.deepEqual(await f.decide(mode, channel, 1), {ok: false, code: "stale"});
  const baseline = createStructuredHeadlessPlanReviewRepository(f.platform, f.policy, () => f.state.now);
  assert.deepEqual(await baseline.read(f.query), {ok: false, code: "forbidden"});
  assert.deepEqual(await baseline.propose({...f.query, proposal: f.proposal}), {ok: false, code: "invalid"});
  const storedArgs: Parameters<typeof createStructuredHeadlessStoredPlanReviewRepository> = [f.platform, f.policy, () => f.state.now];
  storedArgs[15] = f.images;
  const stored = createStructuredHeadlessStoredPlanReviewRepository(...storedArgs);
  assert.ok((await stored.read(f.query)).ok); assert.equal("propose" in stored, false);
});

test("changed image sources prevent new or advancing grants but never prevent original safe revocation", async t => {
  const f = await fixture(t); assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
  f.state.source = "stale";
  assert.deepEqual(await f.reviews.propose({...f.query, proposal: f.proposal}), {ok: false, code: "stale"});
  assert.deepEqual(await f.decide("whole-plan", "app-popup", 1), {ok: false, code: "stale"});
  assert.equal((await f.reviews.read(f.query)).ok, true);
  f.state.source = true; assert.ok((await f.decide("whole-plan", "authenticated-chat", 1)).ok);
  f.state.source = false;
  const denied = await new HeadlessBuildPlanReviewUseCase(f.reviews, () => f.state.now).decide({fingerprint: f.target.fingerprint,
    expectedRevision: 2, decision: {kind: "revoke"}}, f.host, f.scope,
    {organizationId: f.scope.organizationId, principalId: f.scope.principalId, channel: "app-popup", isCurrent: () => true, canDecide: async () => true});
  assert.ok(denied.ok, JSON.stringify(denied)); assert.equal(denied.state.status, "revoked");
  assert.equal(await readStructuredApprovedPlan(f.partition, f.target, 3, 1), undefined);
});

test("current authority and immutable input identity remain required after source validation", async t => {
  const f = await fixture(t); f.state.onValidate = () => {f.state.current = false;};
  assert.deepEqual(await f.reviews.propose({...f.query, proposal: f.proposal}), {ok: false, code: "forbidden"});
  f.state.current = true; f.state.onValidate = () => {};
  assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
  const changed = {...f.proposal, steps: [{...f.first, settings: {...f.first.settings, steps: 21}}, f.proposal.steps[1]]};
  const parsed = parseHeadlessBuildPlanProposal(changed, f.host, f.caps); assert.ok(parsed.ok);
  assert.notEqual(hash(parsed.preview), f.target.fingerprint);
  assert.deepEqual(await f.reviews.propose({...f.query, proposal: changed}), {ok: false, code: "invalid"});
  assert.deepEqual(await f.reviews.propose({...f.query, target: {...f.target, fingerprint: hash(parsed.preview)}, proposal: changed}), {ok: false, code: "stale"});
  f.state.onValidate = () => {f.state.current = false;};
  assert.deepEqual(await f.decide("each-change", "app-popup", 1), {ok: false, code: "forbidden"});
});

test("image review options and unconfigured source validation cannot manufacture permission", async t => {
  const f = await fixture(t); let invoked = 0;
  for (const images of [{allowNew: true, allowStored: true}, Object.defineProperty({allowNew: true, allowStored: true}, "validate",
    {enumerable: true, get() {invoked++; throw Error("private configuration");}})]) {
    const args = [...f.args] as Parameters<typeof createStructuredHeadlessPlanReviewRepository>; args[26] = images;
    const reviews = createStructuredHeadlessPlanReviewRepository(...args);
    assert.deepEqual(await reviews.propose({...f.query, proposal: f.proposal}), {ok: false, code: "invalid"});
  }
  assert.equal(invoked, 0);
  assert.equal(await validateHeadlessPlanSavedSources(f.partition, f.scope.workspaceId, f.parsed.requests, () => true), false);
  const observed: unknown[] = [];
  const args = [f.partition, f.scope.workspaceId, f.parsed.requests, () => true] as Parameters<typeof validateHeadlessPlanSavedSources>;
  args[15] = async request => {observed.push(request); return true;};
  assert.equal(await validateHeadlessPlanSavedSources(...args), true); assert.deepEqual(observed, f.parsed.requests);
});

test("image review identity, authorization and expiry are independent of source eligibility", async t => {
  const f = await fixture(t); assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
  const before = f.state.validations;
  f.state.allowed = false;
  assert.deepEqual(await f.reviews.read(f.query), {ok: false, code: "forbidden"});
  assert.deepEqual(await f.decide("whole-plan", "app-popup", 1), {ok: false, code: "forbidden"});
  f.state.allowed = true;
  for (const patch of [{organizationId: createOrganizationId("org.other")}, {workspaceId: createWorkspaceId("workspace.other")},
    {principalId: "principal.other"}, {registeredClientId: randomUUID()}])
    assert.deepEqual(await f.reviews.read({...f.query, target: {...f.target, scope: {...f.scope, ...patch}}}), {ok: false, code: "forbidden"});
  const other = randomUUID(); assert.ok(isHeadlessHostIncarnationId(other));
  assert.deepEqual(await f.reviews.read({...f.query, target: {...f.target, hostIncarnationId: other}}), {ok: false, code: "forbidden"});
  assert.equal(f.state.validations, before);
  f.state.now += 15 * 60 * 1000;
  assert.deepEqual(await f.reviews.read(f.query), {ok: false, code: "expired"});
});

test("encoded exact image proposals survive controlled JSONB-style object key reordering", async t => {
  const f = await fixture(t); assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
  const key = hash([f.scope.organizationId, f.scope.workspaceId, f.scope.principalId, f.scope.registeredClientId,
    f.host, f.target.fingerprint]);
  const original = await f.partition.readDocument("headless/system-builder/plan-reviews", key); assert.ok(original);
  const reordered = (value: any): any => Array.isArray(value) ? value.map(reordered) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, reordered(child)])) : value;
  const encoded = reordered(original.value);
  assert.equal(encoded.version, 6); assert.equal(encoded.proposalEncoding, "json-v1");
  assert.equal(typeof encoded.proposalJson, "string");
  assert.doesNotMatch(encoded.proposalJson, /"prompt"|"negativePrompt"|"path"/);
  // This is fresh synthetic storage setup, not an approved decision. Keep the
  // document/state revision consistent while changing only object key order.
  encoded.state.revision = original.revision + 1;
  await f.partition.writeDocument("headless/system-builder/plan-reviews", key, encoded, {expectedRevision: original.revision});
  const result = await f.reviews.read(f.query); assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.snapshot.state.approvedSteps, 0); assert.equal(result.snapshot.state.status, "pending");
  assert.equal(hash(result.snapshot.preview), f.target.fingerprint);
  assert.equal(await readStructuredApprovedPlan(f.partition, f.target, encoded.state.revision, 1), undefined);
});
