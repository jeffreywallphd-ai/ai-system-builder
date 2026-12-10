import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest} from "../../../../contracts/frontier-assistant";
import type {HeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {InAppAssistantPreparedSource, InAppAssistantSourceFactory} from "../../../../application/ports/frontier-assistant";
import {composeInAppAssistantDocuments} from "../composeInAppAssistantDocuments";

test("one original Root source identity cannot be adopted by another actor's document owner", async t => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("shared-app-documents"),
    organizationId = createOrganizationId("shared-app-documents"), sourceIdentities = new WeakSet<object>();
  let stops = 0;
  const source: InAppAssistantPreparedSource = {selection: {provider: "openai", modelId: "synthetic/model"},
    async submit() {return {kind: "message", text: "Synthetic public reply."};}, async observeOriginalSettlement() {return true;},
    stop() {stops++;}, isPublicText: () => true, async decide() {return {kind: "not-dispatched"};}};
  const factory: InAppAssistantSourceFactory = {async prepare() {return {kind: "prepared", source};}};
  const create = (principalId: string) => composeInAppAssistantDocuments({hostIncarnationId, sourceIdentities,
    identity: {organizationId, principalId}, factory, isOpen: () => true,
    workspaces: {async readWorkspace(id) {return {workspaceId: id, organizationId, displayName: "Synthetic workspace", status: "active",
      createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z"};}},
    authorization: {async authorizeWorkspaceOperation() {}}});
  const first = create("actor-one"), second = create("actor-two"); t.after(() => {first.port.close(); second.port.close();});
  const document = () => ({key: {}, isCurrent: () => true, canDecide: () => true});
  const one = await first.resolveCaller(document(), workspaceId), two = await second.resolveCaller(document(), workspaceId);
  assert.ok(one); assert.ok(two);
  const open = () => createFrontierAssistantRequest({version, kind: "open", workspaceId}, randomUUID());
  const original = await first.port.execute(open(), one); assert.ok(original.ok);
  assert.equal((await second.port.execute(open(), two)).ok, false); assert.equal(stops, 0);
  assert.equal((await second.port.execute(createFrontierAssistantRequest({version, kind: "read", workspaceId,
    sessionId: original.value.sessionId}, randomUUID()), two)).ok, false);
});

test("a private Root source-identity collection requires actual WeakSet storage", () => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, organizationId = createOrganizationId("shared-doc-refusal");
  let hooks = 0;
  const sourceIdentities = new Proxy(new WeakSet<object>(), {get() {hooks++; throw new Error("Do not inspect active lookalikes.");}});
  assert.throws(() => composeInAppAssistantDocuments({hostIncarnationId, sourceIdentities, identity: {organizationId, principalId: "actor"},
    factory: {async prepare() {assert.fail("No source preparation.");}}, workspaces: {async readWorkspace() {return undefined;}},
    authorization: {async authorizeWorkspaceOperation() {}}, isOpen: () => true}));
  assert.equal(hooks, 0);
});
