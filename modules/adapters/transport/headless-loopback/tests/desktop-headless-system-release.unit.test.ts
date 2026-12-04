import assert from "node:assert/strict";
import {request} from "node:https";
import test from "node:test";
import {publicSystemReleaseFixture} from "../../../../hosts/shared/composition/tests/headless-system-release-public.fixture";
import {HEADLESS_PLAN_REVIEW_PATH, HEADLESS_PLAN_STEP_PATH} from "../../../../contracts/headless";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback, createDesktopPinnedLoopbackAgent} from "../index";
const HEADLESS_READ_PATH = "/aisb-headless/v1/read";

test("pinned Desktop HTTP enforces pairing, separate release approval and revocation on original immutable publication", {timeout: 90000}, async t => {
  let registry: ReturnType<typeof createDesktopHeadlessClientAuthority> | undefined, credential = "";
  const f = await publicSystemReleaseFixture(t, "Desktop", "SQLite", true, async fixture => {
    registry = createDesktopHeadlessClientAuthority({documents: fixture.documents, identity: fixture.identity, canReadWorkspace: async () => fixture.current(), canReviewPlans: async () => fixture.current()});
    const pending = await registry.beginPairing(fixture.scope.workspaceId, fixture.current, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registry.completePairing(pending.pairingCode); assert.equal(paired.status, "paired"); credential = paired.credential; fixture.bindTestClient(paired.registeredClientId);
  }); assert.ok(registry); const r = await f.review(), planReview = {...f.desktop};
  const connector = await startDesktopHeadlessLoopback({registrations: registry, read: f.desktopRead, planReview}), agent = createDesktopPinnedLoopbackAgent(connector.endpoint, connector.fingerprint);
  function post(path: string, body: unknown, token = credential): Promise<{status: number; body: any}> {
    const data = JSON.stringify(body); return new Promise((resolve, reject) => {
      const call = request(new URL(path, connector.endpoint), {method: "POST", agent, headers: {authorization: `Bearer ${token}`, "content-type": "application/json", "content-length": Buffer.byteLength(data)}}, response => {
        let text = ""; response.setEncoding("utf8"); response.on("data", part => {text += part;}); response.on("end", () => {try {resolve({status: response.statusCode!, body: JSON.parse(text)});} catch (error) {reject(error);}});
      }); call.on("error", reject); call.end(data);
    });
  }
  try {
    assert.equal((await post(HEADLESS_READ_PATH, f.query, "x".repeat(43))).status, 403);
    assert.deepEqual((await post(HEADLESS_READ_PATH, f.query)).body, r.prepared); assert.equal(f.releaseState.artifactReads, 0);
    planReview.allowSystemReleases = false; assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, r.submitRequest)).status, 400); planReview.allowSystemReleases = true;
    assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, r.submitRequest)).status, 200);
    assert.notEqual((await post(HEADLESS_PLAN_STEP_PATH, r.step(1))).status, 200);
    assert.ok((await r.decide({kind: "approve", mode: "each-change", step: 1}, "authenticated-chat")).ok); const observed = await r.status(); assert.ok(observed.ok);
    let response = await post(HEADLESS_PLAN_STEP_PATH, r.step(observed.value.revision)); assert.equal(response.status, 200, JSON.stringify(response)); assert.equal(response.body.value.kind, "committed");
    const reference = response.body.value.reference, reads = f.releaseState.artifactReads; response = await post(HEADLESS_PLAN_STEP_PATH, r.step(observed.value.revision));
    assert.equal(response.status, 200); assert.equal(response.body.value.kind, "replayed"); assert.deepEqual(response.body.value.reference, reference); assert.equal(f.releaseState.artifactReads, reads);
    assert.equal(await registry.revokeClient(f.registeredClientId), true); assert.equal((await post(HEADLESS_PLAN_STEP_PATH, r.step(observed.value.revision))).status, 403);
  } finally {agent.destroy(); await connector.close(); await f.cleanup();}
});
