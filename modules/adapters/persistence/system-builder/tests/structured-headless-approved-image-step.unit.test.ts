import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {parseHeadlessBuildPlanProposal, isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import type {HeadlessPlanReviewTarget} from "../../../../application/ports/system-builder/headless-build-plan-review.port";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {createStructuredHeadlessPlanReviewRepository} from "../createStructuredHeadlessPlanReviewRepository";
import {createStructuredApprovedImageStep} from "../headlessApprovedImageStep";
import {createStructuredHeadlessImageTaskStore} from "../createStructuredHeadlessImageTaskStore";

async function fixture(mode: "whole-plan" | "each-change" = "whole-plan") {
  const documents = createInMemoryStructuredDocumentStore(), host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const scope = {organizationId: createOrganizationId("organization.image-step"), workspaceId: createWorkspaceId("workspace.image-step"),
    principalId: "principal.image-step", registeredClientId: randomUUID()};
  const first = {operation: "models.generate-image", idempotencyKey: randomUUID(), name: "First synthetic image",
    model: {modelRecordId: "model.image-step", updatedAt: "2026-12-14T00:00:00.000Z"}, promptDigest: "sha256:" + "a".repeat(64),
    settings: {width: 64, height: 64, steps: 1, cfg: 1, seed: 0, numImages: 1}, checkpointReference: {
      workspaceId: scope.workspaceId, modelRecordId: "model.image-step", updatedAt: "2026-12-14T00:00:00.000Z",
      fileName: "synthetic.safetensors", byteLength: 1000, sha256: "b".repeat(64)}};
  const proposal = {hostIncarnationId: host, workspaceId: scope.workspaceId,
    steps: [first, {...first, name: "Second synthetic image", idempotencyKey: randomUUID()}]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowModelImageGeneration: true}); assert.ok(parsed.ok);
  const target = {hostIncarnationId: host, scope, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")};
  const state = {current: true, allowed: true, source: true, now: 1000, prepares: 0, clocks: 0, revokeAt: Infinity,
    transform: ((value: unknown) => value) as (value: unknown) => unknown};
  const current = () => state.current;
  const args: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [documents,
    async (owner, actual) => owner.organizationId === undefined && state.allowed && isDeepStrictEqual(actual, target), () => state.now];
  args[26] = {allowNew: true, allowStored: true, async validate() {return state.source;}};
  const reviews = createStructuredHeadlessPlanReviewRepository(...args), review = new HeadlessBuildPlanReviewUseCase(reviews, () => state.now);
  const proposed = await reviews.propose({target, proposal, isCurrent: current}); assert.ok(proposed.ok);
  const decide = (revision: number, step = 1) => review.decide({fingerprint: target.fingerprint, expectedRevision: revision,
    decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step}}, host, scope,
    {organizationId: scope.organizationId, principalId: scope.principalId, channel: "authenticated-chat", isCurrent: current, canDecide: async () => state.allowed});
  const options = {documents, rootDirectory: "/controlled/image-metadata", now() {if (++state.clocks === state.revokeAt) state.current = false; return state.now;},
    async authorize(owner: StructuredDocumentStore, actual: HeadlessPlanReviewTarget) {
      assert.equal(this, options); assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
      return state.allowed && isDeepStrictEqual(actual, target);
    }, async prepare(owner: StructuredDocumentStore, request: Extract<typeof parsed.requests[number], {operation: "models.generate-image"}>) {
      assert.equal(this, options); assert.equal(owner.organizationId, undefined); state.prepares++;
      return state.source ? state.transform(request) as typeof request : undefined;
    }};
  const stepOwner = createStructuredApprovedImageStep(options);
  const tasks = createStructuredHeadlessImageTaskStore({documents, now: () => state.now,
    async authorize(owner, effect) {return (await stepOwner.authorize(owner, effect, current)).ok;},
    prepare: (owner, effect, check) => stepOwner.prepare(owner, effect, check)});
  return {documents, target, state, current, decide, stepOwner, tasks, options, parsed,
    query: (approvalRevision: number, step = 1) => ({target, approvalRevision, step})};
}

for (const mode of ["whole-plan", "each-change"] as const) {
  test(`original ${mode} image decision and original accepted predecessor govern each next issue`, async () => {
    const f = await fixture(mode);
    assert.deepEqual(await f.stepOwner.read(f.query(1), f.current), {kind: "denied"});
    const firstApproval = await f.decide(1); assert.ok(firstApproval.ok);
    const selected = await f.stepOwner.read(f.query(2), f.current); assert.equal(selected.kind, "image"); if (selected.kind !== "image") return;
    assert.equal(selected.state.kind, "none"); assert.deepEqual(selected.effect.request, f.parsed.requests[0]);
    const issued = await f.tasks.begin(selected.effect, f.current); assert.equal(issued.kind, "new"); if (issued.kind !== "new") return;
    assert.deepEqual(await f.stepOwner.read(f.query(2, 2), f.current), {kind: "denied"});
    assert.equal(await issued.accept("image.native.first"), true);
    let revision = 2;
    if (mode === "each-change") {const second = await f.decide(2, 2); assert.ok(second.ok); revision = 3;}
    const next = await f.stepOwner.read(f.query(revision, 2), f.current); assert.equal(next.kind, "image"); if (next.kind !== "image") return;
    assert.equal(next.state.kind, "none"); assert.deepEqual(next.effect.request, f.parsed.requests[1]);
    const secondIssue = await f.tasks.begin(next.effect, f.current); assert.equal(secondIssue.kind, "new");
    if (revision !== selected.effect.approvalRevision) assert.equal((await f.tasks.begin(selected.effect, f.current)).kind, "denied");
    assert.equal((await f.tasks.begin({...selected.effect, approvalRevision: revision}, f.current)).kind, "accepted");
    assert.equal((await f.documents.forOrganization(f.target.scope.organizationId).listDocuments("headless/images/plan-tasks")).length, 2);
  });
}

test("image selection refuses stale revision, scope, private metadata, permission and deadline", async () => {
  for (const change of ["revision", "scope", "source", "permission", "expiry", "current"] as const) {
    const f = await fixture(); assert.ok((await f.decide(1)).ok);
    const query = f.query(change === "revision" ? 1 : 2);
    if (change === "scope") query.target = {...query.target, scope: {...query.target.scope, principalId: "principal.foreign"}};
    if (change === "source") f.state.source = false;
    if (change === "permission") f.state.allowed = false;
    if (change === "expiry") f.state.now += 24 * 60 * 60 * 1000;
    if (change === "current") f.state.current = false;
    assert.deepEqual(await f.stepOwner.read(query, f.current), {kind: "denied"}, change);
    assert.equal((await f.documents.forOrganization(f.target.scope.organizationId).listDocuments("headless/images/plan-tasks")).length, 0);
  }
});

test("replacing the original image metadata callback never calls the replacement or issues an image", async () => {
  const f = await fixture(); assert.ok((await f.decide(1)).ok); let foreign = 0;
  const original = f.options.prepare;
  f.options.prepare = async (...args) => {foreign++; return original(...args);};
  assert.deepEqual(await f.stepOwner.read(f.query(2), f.current), {kind: "denied"}); assert.equal(foreign, 0);
});

test("final supplied-clock withdrawal withholds the original image step selection", async () => {
  async function run(revokeAt = Infinity) {
    const f = await fixture(); assert.ok((await f.decide(1)).ok); f.state.revokeAt = revokeAt;
    const result = await f.stepOwner.read(f.query(2), f.current);
    return {kind: result.kind, clocks: f.state.clocks, revoked: !f.state.current};
  }
  const baseline = await run(); assert.equal(baseline.kind, "image"); assert.ok(baseline.clocks > 0);
  const withdrawn = await run(baseline.clocks); assert.equal(withdrawn.revoked, true); assert.equal(withdrawn.kind, "denied");
});

test("original image metadata fulfillment rejects top and nested active data without reflection hooks", async () => {
  for (const kind of ["top-proxy", "nested-proxy", "accessor"] as const) {
    const f = await fixture(); assert.ok((await f.decide(1)).ok); let hooks = 0;
    const traps = {getPrototypeOf() {hooks++; throw Error("No proxy reflection");}, ownKeys() {hooks++; throw Error("No proxy reflection");},
      getOwnPropertyDescriptor() {hooks++; throw Error("No proxy reflection");}};
    f.state.transform = request => {
      const row = structuredClone(request) as Extract<typeof f.parsed.requests[number], {operation: "models.generate-image"}>;
      if (kind === "top-proxy") return new Proxy(row, traps);
      if (kind === "nested-proxy") return {...row, input: {...row.input, model: new Proxy(row.input.model, traps)}};
      Object.defineProperty(row.input, "model", {enumerable: true, get() {hooks++; throw Error("No accessor");}}); return row;
    };
    assert.deepEqual(await f.stepOwner.read(f.query(2), f.current), {kind: "denied"}, kind);
    assert.equal(hooks, 0, kind);
    assert.equal((await f.documents.forOrganization(f.target.scope.organizationId).listDocuments("headless/images/plan-tasks")).length, 0);
  }
});
