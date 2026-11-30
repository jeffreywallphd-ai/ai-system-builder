import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessAssetDraftTransition} from "../../../../contracts/headless";
import {PrepareHeadlessAssetDraftTransitionUseCase} from "../headless-asset-draft-transition.use-case";
import {draftFixture, host, workspaceId, key} from "./headless-asset-draft-fixture";

const change = (kind: HeadlessAssetDraftTransition["kind"], expectedRevision = 1): HeadlessAssetDraftTransition =>
  kind === "review-studio" || kind === "publish-studio" ? {kind, draftId: "studio.existing", expectedRevision}
    : {kind, customizationId: "customization.existing", expectedRevision};
const request = (kind: HeadlessAssetDraftTransition["kind"], expectedRevision = 1) => ({version, operation: "assets.transition-draft",
  input: {hostIncarnationId: host, workspaceId, idempotencyKey: key, change: change(kind, expectedRevision)}});
async function records(f: Awaited<ReturnType<typeof draftFixture>>) {
  const result = [];
  for (const ns of await f.documents.listNamespaces()) result.push([ns, await f.documents.listDocuments(ns)]);
  return structuredClone(result);
}
async function reviewed(f: Awaited<ReturnType<typeof draftFixture>>, studio: boolean) {
  if (studio) {
    const result = await f.studioOwner.review({workspaceId, draftId: "studio.existing" as never, expectedRevision: 1, actorId: "synthetic-author"});
    assert.ok(result.ok, JSON.stringify(result)); return result.value.revision;
  }
  const result = await f.derivedOwner.review({workspaceId, customizationId: "customization.existing" as never, expectedRevision: 1, actorId: "synthetic-author"});
  assert.equal(result.kind, "success", JSON.stringify(result)); assert.ok(result.kind === "success"); return result.value.revision;
}
test("all four preparations use real original lifecycle records without writes or private disclosure", async () => {
  for (const kind of ["review-studio", "review-derived", "publish-studio", "publish-derived"] as const) {
    const f = await draftFixture(), revision = kind.startsWith("publish") ? await reviewed(f, kind.endsWith("studio")) : 1;
    const before = await records(f), bytes = structuredClone([...f.bytes.values.entries()]);
    const compiler = new PrepareHeadlessAssetDraftTransitionUseCase(f.dependencies), raw = request(kind, revision);
    const result = await compiler.execute(raw, f.authority); assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.prepared.effects, "none"); assert.equal(result.prepared.approval, "required");
    assert.equal(result.prepared.reviewValidation, "not-checked"); assert.equal(result.prepared.executionReadiness, "not-checked");
    assert.deepEqual(result.prepared.requiredScopes, ["workspace:read", "asset:read", "asset:write"]);
    assert.equal(result.prepared.target.revision, revision);
    assert.doesNotMatch(JSON.stringify(result), /Private|semanticDefinition|semanticPatch|sourceArtifact|sourceOverlay|materializedBy|createdBy/);
    const repeat = await compiler.execute({...raw, input: {...raw.input, sourceFingerprint: result.prepared.sourceFingerprint}}, f.authority);
    assert.ok(repeat.ok); assert.equal(repeat.prepared.sourceFingerprint, result.prepared.sourceFingerprint);
    assert.deepEqual(await records(f), before); assert.deepEqual([...f.bytes.values.entries()], bytes);
  }
});
test("publication needs an original reviewed record and exact revision", async () => {
  for (const kind of ["publish-studio", "publish-derived"] as const) {
    const f = await draftFixture(), compiler = new PrepareHeadlessAssetDraftTransitionUseCase(f.dependencies);
    assert.deepEqual(await compiler.execute(request(kind), f.authority), {ok: false, code: "headless.stale"});
    const revision = await reviewed(f, kind.endsWith("studio"));
    assert.deepEqual(await compiler.execute(request(kind), f.authority), {ok: false, code: "headless.stale"});
    assert.ok((await compiler.execute(request(kind, revision), f.authority)).ok);
  }
});
test("review and publication bind different actions over the same reviewed record", async () => {
  const f = await draftFixture(), revision = await reviewed(f, true), compiler = new PrepareHeadlessAssetDraftTransitionUseCase(f.dependencies);
  const a = await compiler.execute(request("review-studio", revision), f.authority), b = await compiler.execute(request("publish-studio", revision), f.authority);
  assert.ok(a.ok && b.ok); assert.notEqual(a.prepared.sourceFingerprint, b.prepared.sourceFingerprint);
  assert.deepEqual(await compiler.execute({...request("publish-studio", revision), input: {...request("publish-studio", revision).input,
    sourceFingerprint: a.prepared.sourceFingerprint}}, f.authority), {ok: false, code: "headless.stale"});
});
test("active input and ended actor/workspace policy refuse before source queries", async () => {
  const f = await draftFixture(), compiler = new PrepareHeadlessAssetDraftTransitionUseCase(f.dependencies);
  let traps = 0;
  const active = new Proxy({}, {get() {traps++; throw new Error("Active input");}, ownKeys() {traps++; throw new Error("Active input");}});
  assert.equal((await compiler.execute(active, f.authority)).ok, false); assert.equal(traps, 0); assert.equal(f.state.reads, 0);
  assert.equal((await compiler.execute(request("review-studio"), {...f.authority, context: {...f.authority.context, workspaceId: "workspace.foreign" as never}})).ok, false);
  assert.equal(f.state.reads, 0);
  f.state.allowed = false; assert.equal((await compiler.execute(request("review-studio"), f.authority)).ok, false); assert.equal(f.state.reads, 0);
});
test("same-revision semantic drift and late permission withdrawal refuse", async () => {
  const f = await draftFixture(); let reads = 0;
  const original = f.dependencies.studio.read.bind(f.dependencies.studio);
  const compiler = new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, studio: {async read(...args: Parameters<typeof original>) {
    const value = await original(...args); reads++;
    return reads > 1 && value ? {...value, semanticDefinition: {...value.semanticDefinition, description: "Changed at the same revision"}} : value;
  }}});
  assert.deepEqual(await compiler.execute(request("review-studio"), f.authority), {ok: false, code: "headless.stale"});
  const g = await draftFixture(); let calls = 0;
  g.state.hook = async kind => {if (kind === "studio" && ++calls > 1) g.state.current = false;};
  assert.deepEqual(await new PrepareHeadlessAssetDraftTransitionUseCase(g.dependencies).execute(request("review-studio"), g.authority), {ok: false, code: "headless.forbidden"});
});
test("capture original metadata methods before policy waits", async () => {
  const f = await draftFixture(); let resume!: () => void, entered!: () => void;
  const waiting = new Promise<void>(resolve => {resume = resolve;}), ready = new Promise<void>(resolve => {entered = resolve;});
  let held = false;
  f.state.hook = async kind => {if (kind === "policy" && !held) {held = true; entered(); await waiting;}};
  const result = new PrepareHeadlessAssetDraftTransitionUseCase(f.dependencies).execute(request("review-studio"), f.authority);
  await ready; f.dependencies.studio.read = async () => assert.fail("A replaced reader must not be used."); resume();
  assert.ok((await result).ok);
});
test("missing, foreign and active stored drafts remain unavailable without evaluating getters", async () => {
  const f = await draftFixture(); assert.ok(f.createdStudio.ok);
  const missing = new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, studio: {async read() {return undefined;}}});
  assert.deepEqual(await missing.execute(request("review-studio"), f.authority), {ok: false, code: "headless.not-found"});
  const original = f.createdStudio.value;
  const foreign = new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, studio: {async read() {return {...original, workspaceId: "workspace.foreign" as never};}}});
  assert.equal((await foreign.execute(request("review-studio"), f.authority)).ok, false);
  let evaluated = 0;
  const active = new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, studio: {async read() {
    return {...original, get semanticDefinition(): never {evaluated++; throw new Error("PRIVATE SOURCE");}};
  }}});
  const denied = await active.execute(request("review-studio"), f.authority);
  assert.equal(denied.ok, false); assert.equal(evaluated, 0); assert.doesNotMatch(JSON.stringify(denied), /PRIVATE SOURCE|workspace.foreign/);
});
test("revoked or changed pinned derived bases refuse and unselected resource fields stay passive", async () => {
  const f = await draftFixture(), original = f.dependencies.targets.read.bind(f.dependencies.targets);
  for (const kind of ["revoked", "changed"] as const) {
    const compiler = new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, targets: {async read(...args: Parameters<typeof original>) {
      const target = await original(...args); assert.ok(target?.baseSourceArtifact);
      return kind === "revoked" ? {...target, eligibility: {eligible: false as const, code: "implementation-revoked" as never, message: "PRIVATE BASE DETAILS"}}
        : {...target, baseSourceArtifact: {...target.baseSourceArtifact, digest: `sha256:${"f".repeat(64)}` as never}};
    }}});
    const result = await compiler.execute(request("review-derived"), f.authority);
    assert.deepEqual(result, {ok: false, code: "headless.stale"}); assert.doesNotMatch(JSON.stringify(result), /PRIVATE BASE DETAILS/);
  }
  let evaluated = 0;
  const compiler = new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, targets: {async read(...args: Parameters<typeof original>) {
    const target = await original(...args); assert.ok(target);
    return {...target, get backingResources(): never {evaluated++; throw new Error("Unselected private resources");}};
  }}});
  assert.ok((await compiler.execute(request("review-derived"), f.authority)).ok); assert.equal(evaluated, 0);
});
test("already published original records cannot authorize a fresh review or publication", async () => {
  const f = await draftFixture(), revision = await reviewed(f, true);
  const published = await f.studioOwner.publish({workspaceId, draftId: "studio.existing" as never, expectedRevision: revision, actorId: "synthetic-author"});
  assert.ok(published.ok, JSON.stringify(published));
  const compiler = new PrepareHeadlessAssetDraftTransitionUseCase(f.dependencies);
  for (const kind of ["review-studio", "publish-studio"] as const)
    assert.deepEqual(await compiler.execute(request(kind, published.value.revision), f.authority), {ok: false, code: "headless.stale"});
});
test("publication preparation binds existing definition content even when its identity stays the same", async () => {
  const f = await draftFixture(), revision = await reviewed(f, true); assert.equal(f.createdDerived.kind, "success");
  assert.ok(f.createdDerived.kind === "success");
  const base = await f.definitions.getDefinition(f.createdDerived.value.base.definitionRef); assert.ok(base);
  let reads = 0;
  const compiler = new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, definitions: {async getDefinition(ref) {
    assert.ok(ref.version); reads++;
    return {...base, definitionId: ref.id, version: ref.version, description: reads === 1 ? "Original private definition" : "Changed private definition"};
  }}});
  assert.deepEqual(await compiler.execute(request("publish-studio", revision), f.authority), {ok: false, code: "headless.stale"});
  assert.equal(reads, 2);
});
test("publication preparation binds the exact original review snapshot", async () => {
  const f = await draftFixture(), revision = await reviewed(f, true), original = f.dependencies.studio.read.bind(f.dependencies.studio);
  let reads = 0;
  const compiler = new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, studio: {async read(...args: Parameters<typeof original>) {
    const value = await original(...args); assert.ok(value?.review); reads++;
    return reads === 1 ? value : {...value, review: {...value.review, sourceSnapshotId: "source-snapshot.changed" as never}};
  }}});
  assert.deepEqual(await compiler.execute(request("publish-studio", revision), f.authority), {ok: false, code: "headless.stale"});
});
