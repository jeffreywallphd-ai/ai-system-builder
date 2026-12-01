import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessAssetDraftReadRequest} from "../../../../contracts/headless";
import type {WorkspaceAssetAccessPort} from "../../../ports/asset/workspace-asset-access.port";
import {ReadHeadlessAssetDraftInputsUseCase} from "../headless-asset-draft-inputs.use-case";
import {draftFixture, host, workspaceId, organizationId, exact} from "./headless-asset-draft-fixture";
import {PrepareHeadlessAssetDraftTransitionUseCase} from "../headless-asset-draft-transition.use-case";
async function fixture() {
  const f = await draftFixture();
  const workspaceAccess: WorkspaceAssetAccessPort = f.workspaceAccess;
  const dependencies = {organizationId, workspaceAccess, studio: f.studio, customizations: f.customizations, targets: f.targets, prepareChange: f.compiler};
  const owner = new ReadHeadlessAssetDraftInputsUseCase(dependencies);
  const request = (selection: unknown) => ({version, operation: "assets.draft-inputs", input: {hostIncarnationId: host, workspaceId, selection}});
  return {...f, dependencies, owner, request, intent: f.request};
}

test("all four public transition preparations reuse original lifecycle/source without effects or private data", async () => {
  for (const kind of ["review-studio", "review-derived", "publish-studio", "publish-derived"] as const) {
    const f = await fixture(), studio = kind.endsWith("studio"), publishing = kind.startsWith("publish");
    if (publishing) {
      if (studio) assert.ok((await f.studioOwner.review({workspaceId, draftId: "studio.existing" as never, actorId: "synthetic-author", expectedRevision: 1})).ok);
      else assert.equal((await f.derivedOwner.review({workspaceId, customizationId: "customization.existing" as never, actorId: "synthetic-author", expectedRevision: 1})).kind, "success");
    }
    const owner = new ReadHeadlessAssetDraftInputsUseCase({...f.dependencies, prepareTransition: new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, definitions: f.definitions})});
    const request = {version, operation: "assets.prepare-draft-transition", input: {hostIncarnationId: host, workspaceId, idempotencyKey: "2bf65111-160a-4ab6-93f2-d7f4c8c83277",
      change: studio ? {kind, draftId: "studio.existing", expectedRevision: publishing ? 2 : 1} : {kind, customizationId: "customization.existing", expectedRevision: publishing ? 2 : 1}}};
    const before = JSON.stringify([await f.studio.read(workspaceId, "studio.existing" as never), await f.customizations.read(workspaceId, "customization.existing" as never)]);
    const bytes = structuredClone([...f.bytes.values.entries()]);
    const result = await owner.execute(request, f.authority); assert.ok(result.ok && result.operation === "assets.prepare-draft-transition", JSON.stringify(result));
    assert.equal(result.value.reviewValidation, "not-checked"); assert.equal(result.value.approval, "required"); assert.equal(result.value.effects, "none");
    assert.doesNotMatch(JSON.stringify(result), /Private|sourceArtifact|sourceOverlay|sourceSnapshot|semanticDefinition|semanticPatch|materializedBy|createdBy|trustLevel/);
    assert.equal(JSON.stringify([await f.studio.read(workspaceId, "studio.existing" as never), await f.customizations.read(workspaceId, "customization.existing" as never)]), before);
    assert.deepEqual([...f.bytes.values.entries()], bytes);
    f.state.allowed = false; assert.deepEqual(await owner.execute(request, f.authority), {ok: false, code: "headless.forbidden"});
  }
});
test("original Studio/derived/base metadata and preparation remain finite, private and without writes", async () => {
  const f = await fixture(), original = [...f.bytes.values].map(([key, bytes]) => [key, Buffer.from(bytes).toString("hex")]);
  for (const selection of [{kind: "studio-drafts"}, {kind: "derived-drafts"}, {kind: "bases"}, {kind: "studio-draft", draftId: "studio.existing"},
    {kind: "derived-draft", customizationId: "customization.existing"}]) {
    const result = await f.owner.execute(f.request(selection), f.authority); assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.value.effects, "none"); assert.equal(result.value.executionReadiness, "not-checked");
    assert.doesNotMatch(JSON.stringify(result), /Private|semanticDefinition|semanticPatch|sourceArtifact|sourceSnapshot|sourceOverlay|createdBy|trustLevel|content/);
  }
  for (const change of f.changes) {
    const result = await f.owner.execute({...f.intent(change), operation: "assets.prepare-draft-change"}, f.authority);
    assert.ok(result.ok, JSON.stringify(result)); assert.equal(result.operation, "assets.prepare-draft-change");
    assert.ok(result.operation === "assets.prepare-draft-change"); assert.equal(result.value.approval, "required");
    assert.equal(result.value.proposal.operation, "assets.change-draft");
  }
  assert.deepEqual([...f.bytes.values].map(([key, bytes]) => [key, Buffer.from(bytes).toString("hex")]), original);
  assert.equal((await f.studio.read(workspaceId, "studio.existing" as never))?.revision, 1);
});
test("pagination binds original decimal cursor to exact reader, host, workspace, selector and limit", async () => {
  const f = await fixture(), record = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(record);
  await f.studio.create({...record, draftId: "studio.second" as never, definitionRef: exact("asset.second"), implementationDraftId: "implementation.studio.second" as never});
  const first = await f.owner.execute(f.request({kind: "studio-drafts", limit: 1}), f.authority);
  assert.ok(first.ok && first.operation === "assets.draft-inputs" && first.value.kind === "studio-drafts" && first.value.nextCursor);
  const cursor = first.value.nextCursor;
  const second = await f.owner.execute(f.request({kind: "studio-drafts", limit: 1, cursor}), f.authority);
  assert.ok(second.ok && second.operation === "assets.draft-inputs" && second.value.kind === "studio-drafts");
  assert.notDeepEqual(first.value.drafts, second.value.drafts);
  for (const selection of [{kind: "derived-drafts", limit: 1, cursor}, {kind: "studio-drafts", limit: 2, cursor}, {kind: "studio-drafts", limit: 1, cursor: "1"}])
    assert.deepEqual(await f.owner.execute(f.request(selection), f.authority), {ok: false, code: "headless.unavailable"});
  f.authority.clientId = "8ac88ae0-4392-435d-866f-9d37d0864173";
  assert.deepEqual(await f.owner.execute(f.request({kind: "studio-drafts", limit: 1, cursor}), f.authority), {ok: false, code: "headless.unavailable"});
});
test("authority withdrawal or original reader data drift never publishes a late reply", async () => {
  for (const fault of ["policy", "actor", "workspace", "client", "host", "current"]) {
    const f = await fixture(), read = f.studio.read.bind(f.studio);
    f.studio.read = async (...args) => {const value = await read(...args);
      if (fault === "policy") f.state.allowed = false;
      if (fault === "actor") f.authority.context.principalId = "other-actor";
      if (fault === "workspace") f.authority.context.workspaceId = createWorkspaceId("workspace.other");
      if (fault === "client") f.authority.clientId = "8ac88ae0-4392-435d-866f-9d37d0864173";
      if (fault === "host") f.authority.hostIncarnationId = "8ac88ae0-4392-435d-866f-9d37d0864173" as typeof host;
      if (fault === "current") f.state.current = false; return value;
    };
    assert.deepEqual(await f.owner.execute(f.request({kind: "studio-draft", draftId: "studio.existing"}), f.authority), {ok: false, code: "headless.forbidden"}, fault);
  }
});
test("list needs only original Asset read, but preparation independently requires write", async () => {
  const f = await fixture(); let writes = 0;
  f.dependencies.workspaceAccess = {async authorize(_workspace, _operation, scope) {if (scope === "asset:write") {writes++; throw new Error("Denied");}}};
  assert.ok((await f.owner.execute(f.request({kind: "studio-drafts"}), f.authority)).ok);
  assert.equal(writes, 0);
  const raw = f.intent(f.changes[0]);
  assert.deepEqual(await f.owner.execute({...raw, operation: "assets.prepare-draft-change"}, f.authority), {ok: false, code: "headless.forbidden"}); assert.equal(writes, 1);
});
test("active local input is refused before reads, and captured original methods survive continuation replacement", async () => {
  const f = await fixture(); let traps = 0;
  const raw = f.request({kind: "studio-drafts"}), active = new Proxy(raw, {ownKeys() {traps++; throw new Error("Never");}});
  assert.deepEqual(await f.owner.execute(active, f.authority), {ok: false, code: "headless.invalid-request"}); assert.equal(traps, 0);
  f.authority.stillAllowed = async () => {f.studio.list = async () => assert.fail("Replacement reader must not run"); return true;};
  assert.ok((await f.owner.execute(raw, f.authority)).ok);
});
test("missing drafts and malformed/foreign original replies retain finite failure without source disclosure", async () => {
  const f = await fixture();
  assert.deepEqual(await f.owner.execute(f.request({kind: "studio-draft", draftId: "studio.missing"}), f.authority), {ok: false, code: "headless.not-found"});
  const record = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(record);
  f.studio.list = async () => ({records: [{...record, workspaceId: createWorkspaceId("workspace.other")}]});
  assert.deepEqual(await f.owner.execute(f.request({kind: "studio-drafts"}), f.authority), {ok: false, code: "headless.unavailable"});
});
