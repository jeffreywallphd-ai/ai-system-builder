import assert from "node:assert/strict";
import test from "node:test";
import {assetDraftPublicFixture, hostIncarnationId, workspaceId} from "./headless-asset-draft-public-fixture";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_ASSET_TRUST_OPERATION as operation, parseHeadlessReadRequest,
  type HeadlessReadResult} from "../../../../contracts/headless";

for (const kind of ["Desktop", "Managed"] as const) {
  async function readers(f: Awaited<ReturnType<typeof assetDraftPublicFixture>>, enabled = true,
    wrap = (value: HeadlessReadResult): HeadlessReadResult => value) {
    let ownerCalls = 0;
    const getAssetTrust = enabled ? async () => {ownerCalls++; const owner = f.getTrust(); return {async execute(...args: Parameters<typeof owner.execute>) {
      return wrap(await owner.execute(...args)) as Awaited<ReturnType<typeof owner.execute>>;
    }};} : undefined;
    const unexpected = (): never => assert.fail("Trust inspection cannot initialize system, model, provider or runtime use cases.");
    const desktop = composeDesktopHeadlessReads({hostIncarnationId, identity: f.identity, workspaceRepository: f.workspaces,
      authorization: f.authorization, getUseCases: unexpected, getAssetTrust, isOpen: f.current});
    const managed = composeManagedAgentReads({hostIncarnationId, contexts: {getCurrentOrganizationContext: () => f.state.context},
      workspaces: f.workspaces, authorization: f.authorization, getAssetTrust, systems: {read: {execute: unexpected}, listTemplates: {execute: unexpected}}});
    const grant = {...f.grant, operations: [operation, "host.describe"] as const};
    return {calls: () => ownerCalls, async read(value: unknown) {
      if (kind === "Desktop") return desktop(value, async () => f.state.grant ? grant : undefined);
      const parsed = parseHeadlessReadRequest(value, hostIncarnationId); return parsed.ok ? managed(parsed.request, f.registration, f.current) : parsed;
    }, managed, grant};
  }
  const request = (selection: unknown) => ({version, operation, input: {hostIncarnationId, workspaceId, selection}});
  test(kind + ": original trust reads expose every finite view without metadata or artifact effects", async t => {
    const f = await assetDraftPublicFixture(t, kind), queries = await f.seedTrustInputs(), r = await readers(f);
    const before = []; for (const name of await f.documents.listNamespaces()) before.push([name, await f.documents.listDocuments(name)]);
    const bytes = structuredClone([...f.seed.bytes.values]);
    const description = await r.read({version, operation: "host.describe", input: {}});
    assert.ok(description.ok && description.operation === "host.describe"); assert.ok(description.value.operations.includes(operation));
    for (const query of queries) {
      const result = await r.read(request(query)); assert.ok(result.ok && result.operation === operation, JSON.stringify(result));
      assert.equal(result.value.admission, "not-granted"); assert.equal(result.value.effects, "none"); assert.equal(result.value.executionReadiness, "not-checked");
      assert.doesNotMatch(JSON.stringify(result), /Private|private\/|createdBy|sourceArtifact|sourceOverlay|proposalArtifact|artifactId|entryKey|semanticPatch"/);
    }
    const after = []; for (const name of await f.documents.listNamespaces()) after.push([name, await f.documents.listDocuments(name)]);
    assert.deepEqual(after, before); assert.deepEqual([...f.seed.bytes.values], bytes);
  });
  test(kind + ": missing owner stays unadvertised and cannot fall back to repositories", async t => {
    const f = await assetDraftPublicFixture(t, kind), r = await readers(f, false);
    const description = await r.read({version, operation: "host.describe", input: {}});
    assert.ok(description.ok && description.operation === "host.describe"); assert.ok(!description.value.operations.includes(operation));
    assert.equal((await r.read(request({kind: "packages"}))).ok, false); assert.equal(r.calls(), 0);
  });
  test(kind + ": cross-workspace, withdrawn grants and lost live ownership deny before publication", async t => {
    for (const fault of ["workspace", "grant", "current"]) {
      const f = await assetDraftPublicFixture(t, kind), r = await readers(f, true, value => {
        if (fault === "grant") f.state.grant = false;
        if (fault === "current") f.state.live = false;
        return value;
      });
      const value = request({kind: "packages"});
      if (fault === "workspace") value.input.workspaceId = "workspace.other" as never;
      assert.equal((await r.read(value)).ok, false, fault);
      if (fault === "workspace") assert.equal(r.calls(), 0);
    }
  });
  test(kind + ": extra private data in an owner reply cannot cross the public result codec", async t => {
    const f = await assetDraftPublicFixture(t, kind), r = await readers(f, true, value => value.ok && value.operation === operation
      ? {...value, value: {...value.value, sourceCode: "Private source"}} as never : value);
    assert.deepEqual(await r.read(request({kind: "packages"})), {ok: false, code: "headless.unavailable"});
  });
  test(kind + ": active local request fields do not execute or initialize an owner", async t => {
    const f = await assetDraftPublicFixture(t, kind), r = await readers(f); let traps = 0;
    const value = request({kind: "packages"}); Object.defineProperty(value.input, "selection", {enumerable: true, get() {traps++; throw new Error("Private");}});
    if (kind === "Desktop") assert.equal((await r.read(value)).ok, false);
    else assert.equal((await r.managed(value as never, f.registration, f.current)).ok, false);
    assert.equal(traps, 0); assert.equal(r.calls(), 0);
  });
}
