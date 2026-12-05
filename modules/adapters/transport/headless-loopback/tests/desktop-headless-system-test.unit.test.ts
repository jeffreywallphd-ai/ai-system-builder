import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {request} from "node:https";
import test from "node:test";
import {publicSystemTestFixture} from "../../../../hosts/shared/composition/tests/headless-system-test-public.fixture";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_PLAN_REVIEW_PATH, HEADLESS_PLAN_STEP_PATH} from "../../../../contracts/headless";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {createDesktopPinnedLoopbackAgent, startDesktopHeadlessLoopback} from "../index";

for (const stop of [false, true]) test(`pinned Desktop HTTP runs an approved real System test and ${stop ? "stops its original task" : "returns verified evidence"}`, {timeout: 90_000}, async t => {
  const f = await publicSystemTestFixture(t, "Desktop", "Core"); f.publicState.holdManifest = true;
  const allowed = async (id: typeof f.scope.workspaceId) => id === f.scope.workspaceId && f.current();
  const registry = createDesktopHeadlessClientAuthority({documents: f.documents, identity: f.identity,
    canReadWorkspace: allowed, canReviewPlans: allowed});
  const pending = await registry.beginPairing(f.scope.workspaceId, () => true, "plan-review"); assert.equal(pending.status, "ready");
  const paired = await registry.completePairing(pending.pairingCode); assert.equal(paired.status, "paired"); f.bindTestClient(paired.registeredClientId);
  const credential = paired.credential;
  const planReview = {...f.desktop};
  const connector = await startDesktopHeadlessLoopback({registrations: registry, planReview,
    async read() {return {ok: false, code: "headless.forbidden"};}});
  const agent = createDesktopPinnedLoopbackAgent(connector.endpoint, connector.fingerprint);
  function post(path: string, body: unknown, token = credential): Promise<{status: number; body: any}> {
    const data = JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = request(new URL(path, connector.endpoint), {method: "POST", agent, headers: {"content-type": "application/json",
        "content-length": Buffer.byteLength(data), authorization: "Bearer " + token}}, res => {
        assert.equal(res.headers["cache-control"], "no-store"); let text = ""; res.setEncoding("utf8");
        res.on("data", (chunk: string) => {text += chunk;}); res.on("error", reject);
        res.on("end", () => {try {resolve({status: res.statusCode!, body: JSON.parse(text)});} catch (error) {reject(error);}});
      });
      req.setTimeout(15_000, () => req.destroy(Error("Synthetic HTTP deadline."))); req.on("error", reject); req.end(data);
    });
  }
  const submit = {version, operation: "plan.submit", input: {...f.proposal, fingerprint: f.fingerprint}};
  const step = (approvalRevision: number) => ({version, operation: "plan.run-step", input: {hostIncarnationId: f.host,
    workspaceId: f.scope.workspaceId, fingerprint: f.fingerprint, approvalRevision, step: 1}});
  try {
    assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, submit, "x".repeat(43))).status, 403);
    planReview.allowSystemTests = false; assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, submit)).status, 400); planReview.allowSystemTests = true;
    let response = await post(HEADLESS_PLAN_REVIEW_PATH, submit); assert.equal(response.status, 200, JSON.stringify(response));
    assert.notEqual((await post(HEADLESS_PLAN_STEP_PATH, step(response.body.value.revision))).status, 200); assert.equal(f.publicState.factories, 0);
    assert.ok((await f.decide({kind: "approve", mode: "each-change", step: 1}, "authenticated-chat")).ok);
    const observed = await f.status(); assert.ok(observed.ok);
    response = await post(HEADLESS_PLAN_STEP_PATH, step(observed.value.revision)); assert.equal(response.status, 200, JSON.stringify(response));
    const taskId = response.body.value.reference.taskId;
    const read = {version, operation: "systems.test-task", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, selection: {kind: "task", taskId}}};
    if (stop) {
      await f.atManifest; response = await post(HEADLESS_PLAN_STEP_PATH, read); assert.equal(response.status, 200);
      assert.equal(response.body.value.state, "running");
      const cancel = {version, operation: "systems.cancel-test", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
        fingerprint: f.fingerprint, approvalRevision: observed.value.revision, step: 1, taskId}};
      assert.notEqual((await post(HEADLESS_PLAN_STEP_PATH, {...cancel, input: {...cancel.input, taskId: randomUUID()}})).status, 200);
      response = await post(HEADLESS_PLAN_STEP_PATH, cancel); assert.equal(response.status, 200, JSON.stringify(response));
      assert.equal(response.body.value.cancellationRequested, true); assert.equal(response.body.value.cleanup, "pending"); f.releaseManifest();
    } else {
      await f.atManifest;
      const original = planReview.readSystemTestTask!;
      planReview.readSystemTestTask = async (...args) => {
        const observed = await original(...args); assert.ok(observed.result.ok);
        assert.equal(observed.result.value.state, "running");
        f.releaseManifest(); await f.waitForIdle(); return observed;
      };
      response = await post(HEADLESS_PLAN_STEP_PATH, read); assert.equal(response.status, 200,
        "Normal progress must publish the current authorized task, not become a permission denial.");
      assert.equal(response.body.value.state, "succeeded"); assert.equal(response.body.value.cleanup, "confirmed");
      assert.equal(response.body.value.report.counts.passed, 8); planReview.readSystemTestTask = original;
    }
    await f.waitForIdle(); response = await post(HEADLESS_PLAN_STEP_PATH, read); assert.equal(response.status, 200, JSON.stringify(response));
    assert.equal(response.body.value.state, stop ? "cancelled" : "succeeded"); assert.equal(response.body.value.cleanup, "confirmed");
    if (!stop) {assert.equal(response.body.value.report.counts.passed, 8); assert.ok(response.body.value.evidence);}
    const byPlan = {...read, input: {...read.input, selection: {kind: "plan-step", fingerprint: f.fingerprint, step: 1}}};
    assert.deepEqual((await post(HEADLESS_PLAN_STEP_PATH, byPlan)).body, response.body);
    assert.equal((await post(HEADLESS_PLAN_STEP_PATH, {...read, input: {...read.input, privatePath: "PRIVATE"}})).status, 400);
    let getters = 0;
    const original = planReview.readSystemTestTask!;
    planReview.readSystemTestTask = async () => new Proxy({} as never, {getPrototypeOf() {getters++; throw Error("PRIVATE");}});
    response = await post(HEADLESS_PLAN_STEP_PATH, read); assert.equal(response.status, 503); assert.equal(getters, 0);
    planReview.readSystemTestTask = async (...args) => ({result: (await original(...args)).result});
    assert.equal((await post(HEADLESS_PLAN_STEP_PATH, read)).status, 403, "A valid DTO alone cannot authorize disclosure.");
    planReview.readSystemTestTask = async (...args) => {
      const value = await original(...args); return {result: value.result, publishIfCurrent: value.publishIfCurrent};
    };
    assert.equal((await post(HEADLESS_PLAN_STEP_PATH, read)).status, 403, "An old snapshot publisher cannot substitute for current-task publication.");
    for (const malformed of [{taskId: randomUUID()}, {privatePath: "PRIVATE"}]) {
      planReview.readSystemTestTask = async (...args) => {
        const value = await original(...args); assert.ok(value.result.ok);
        const selected = value.result.value;
        return {...value, publishCurrentTask: async send => send({ok: true, value: {...selected, ...malformed}})};
      };
      response = await post(HEADLESS_PLAN_STEP_PATH, read); assert.equal(response.status, 403);
      assert.equal(JSON.stringify(response.body).includes("PRIVATE"), false);
    }
    for (const kind of ["outer-proxy", "inner-proxy", "outer-getter", "inner-getter"]) {
      let traps = 0;
      const active = () => {traps++; throw Error("PRIVATE");};
      planReview.readSystemTestTask = async (...args) => {
        const outcome = await original(...args); assert.ok(outcome.result.ok);
        const selected = outcome.result.value;
        const bad: unknown = kind === "outer-proxy" ? new Proxy(outcome.result, {getPrototypeOf: active, ownKeys: active}) :
          kind === "inner-proxy" ? {ok: true, value: new Proxy(selected, {getPrototypeOf: active, ownKeys: active})} :
          kind === "outer-getter" ? Object.defineProperty({ok: true}, "value", {enumerable: true, get: active}) :
          {ok: true, value: Object.defineProperty({...selected}, "progress", {enumerable: true, get: active})};
        return {...outcome, publishCurrentTask: async send => send(bad as never)};
      };
      response = await post(HEADLESS_PLAN_STEP_PATH, read); assert.equal(response.status, 403);
      assert.equal(traps, 0); assert.equal(JSON.stringify(response.body).includes("PRIVATE"), false);
    }
    planReview.readSystemTestTask = original;
    assert.equal(await registry.revokeClient(paired.registeredClientId), true);
    assert.equal((await post(HEADLESS_PLAN_STEP_PATH, read)).status, 403); assert.equal(f.publicState.factories, 1);
  } finally {f.releaseManifest(); await connector.close(); agent.destroy(); registry.close(); await f.cleanup();}
});
