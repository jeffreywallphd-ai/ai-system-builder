import assert from "node:assert/strict";
import {request} from "node:https";
import test from "node:test";
import {systemOperationHostFixture} from "../../../../hosts/shared/composition/tests/headless-system-operation-host.fixture";
import {HEADLESS_PLAN_REVIEW_PATH, HEADLESS_PLAN_STEP_PATH} from "../../../../contracts/headless";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback, createDesktopPinnedLoopbackAgent} from "../index";

test("pinned Desktop HTTP runs only an enabled, separately approved original action and preserves replay and revocation", {timeout: 90000}, async t => {
  let registrations: ReturnType<typeof createDesktopHeadlessClientAuthority> | undefined, credential = "";
  const f = await systemOperationHostFixture(t, "Desktop", "SQLite", true, async original => {
    registrations = createDesktopHeadlessClientAuthority({documents: original.documents, identity: original.identity,
      canReadWorkspace: async () => original.current(), canReviewPlans: async () => original.current()});
    const pending = await registrations.beginPairing(original.scope.workspaceId, original.current, "plan-review");
    assert.equal(pending.status, "ready"); const paired = await registrations.completePairing(pending.pairingCode);
    assert.equal(paired.status, "paired"); credential = paired.credential; return paired.registeredClientId;
  });
  assert.ok(registrations); const r = await f.review("install"), planReview = {...f.desktop};
  const connector = await startDesktopHeadlessLoopback({registrations, read: async () => ({ok: false, code: "headless.forbidden"}), planReview}),
    agent = createDesktopPinnedLoopbackAgent(connector.endpoint, connector.fingerprint);
  function post(path: string, body: unknown, token = credential): Promise<{status: number; body: any}> {
    const data = JSON.stringify(body); return new Promise((resolve, reject) => {
      const call = request(new URL(path, connector.endpoint), {method: "POST", agent, headers: {authorization: `Bearer ${token}`,
        "content-type": "application/json", "content-length": Buffer.byteLength(data)}}, response => {
        let text = ""; response.setEncoding("utf8"); response.on("data", part => {text += part;});
        response.on("end", () => {try {resolve({status: response.statusCode!, body: JSON.parse(text)});} catch (error) {reject(error);}});
      }); call.on("error", reject); call.end(data);
    });
  }
  try {
    assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, r.submitRequest, "x".repeat(43))).status, 403);
    planReview.allowSystemOperations = false; assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, r.submitRequest)).status, 400);
    planReview.allowSystemOperations = true;
    const bad = {...r.submitRequest, input: {...r.submitRequest.input, steps: [{...r.proposal.steps[0], action: "rollback"}]}};
    assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, bad)).status, 400);
    assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, r.submitRequest)).status, 200);
    assert.notEqual((await post(HEADLESS_PLAN_STEP_PATH, r.step(1))).status, 200); assert.deepEqual(f.operationState.calls, []);
    assert.ok((await r.decide({kind: "approve", mode: "each-change", step: 1}, "authenticated-chat")).ok);
    const observed = await r.status(); assert.ok(observed.ok); const step = r.step(observed.value.revision);
    const completed = await post(HEADLESS_PLAN_STEP_PATH, step); assert.equal(completed.status, 200, JSON.stringify(completed));
    assert.equal(completed.body.value.kind, "completed"); assert.equal(completed.body.value.operation, "systems.invoke-lifecycle");
    assert.equal(completed.body.value.outcome, "succeeded"); assert.equal(completed.body.value.reference.action, "install");
    assert.equal(completed.body.value.reference.windowAuthority, "not-granted"); const effects = [...f.operationState.calls];
    const replay = await post(HEADLESS_PLAN_STEP_PATH, step); assert.equal(replay.status, 200);
    assert.equal(replay.body.value.kind, "replayed"); assert.deepEqual(replay.body.value.reference, completed.body.value.reference);
    assert.deepEqual(f.operationState.calls, effects);
    assert.equal(await registrations.revokeClient(f.registeredClientId), true);
    assert.equal((await post(HEADLESS_PLAN_STEP_PATH, step)).status, 403); assert.deepEqual(f.operationState.calls, effects);
  } finally {agent.destroy(); await connector.close(); await f.cleanup();}
});
