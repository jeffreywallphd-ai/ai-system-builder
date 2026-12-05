import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {StructuredDocumentPublicationUnavailableError} from "../../../../persistence/shared";
import {publicSystemTestFixture} from "../../../../../hosts/shared/composition/tests/headless-system-test-public.fixture";
import {HEADLESS_CONTRACT_VERSION as version} from "../../../../../contracts/headless";
import {setExpressAuthContext} from "../../security/expressAuthContext";
import {setExpressOrganizationContext} from "../../security/expressOrganizationContext";
import {MANAGED_HEADLESS_AGENT_PATHS} from "../../security/apiRouteSecurityPolicy";
import {registerManagedHeadlessAgentRoutes, type ManagedAgentRouteHandlers} from "../registerManagedHeadlessAgentRoutes";

for (const stop of [false, true]) test(`authenticated Managed HTTP starts a real approved System test and ${stop ? "stops it" : "reads its saved evidence"}`, {timeout: 90_000}, async t => {
  const f = await publicSystemTestFixture(t, "Managed", "SQLite"), app = express(), state = {enabled: true, live: true}; f.publicState.holdManifest = true;
  app.use((req, _res, next) => {
    if (req.headers.authorization === "Bearer synthetic-test") {
      setExpressAuthContext(req, {authenticated: true, authMethod: "bearer-token", principal: {principalId: f.identity.principalId,
        kind: "service", roles: [], scopes: ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"]}});
      setExpressOrganizationContext(req, f.identity);
    } next();
  });
  const handlers: ManagedAgentRouteHandlers<typeof f.registration> = {hostIncarnationId: f.host,
    identify: ({auth, organization, organizationHeader}) => auth?.authenticated && organization?.organizationId === f.identity.organizationId &&
      organizationHeader === f.identity.organizationId ? f.registration : undefined,
    isCurrent: () => state.live && f.current(), read: async () => ({ok: false, code: "headless.forbidden"}), author: async () => ({ok: false, code: "headless.forbidden"}),
    allowSystemTests: true, planReview: f.managed, planStep: (request, agent, current) => f.managed.runStep!(request, agent, current),
    readSystemTestTask: (request, agent, current) => f.managed.readSystemTestTask!(request, agent, current),
    cancelSystemTest: (request, agent, current) => f.managed.cancelSystemTest!(request, agent, current)};
  const retire = registerManagedHeadlessAgentRoutes(app, () => ({...handlers, allowSystemTests: state.enabled}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = (path: "plan-review" | "plan-step", body: unknown, auth = true, organization = f.identity.organizationId as string) =>
    fetch(`http://127.0.0.1:${address.port}${MANAGED_HEADLESS_AGENT_PATHS[path]}`, {method: "POST", headers: {"content-type": "application/json",
      "x-organization-id": organization, ...(auth ? {authorization: "Bearer synthetic-test"} : {})}, body: JSON.stringify(body)});
  const submit = {version, operation: "plan.submit", input: {...f.proposal, fingerprint: f.fingerprint}},
    step = (approvalRevision: number) => ({version, operation: "plan.run-step", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      fingerprint: f.fingerprint, approvalRevision, step: 1}});
  try {
    for (const r of [await post("plan-review", submit, false), await post("plan-review", submit, true, "organization.foreign")]) assert.equal(r.status, 403);
    state.enabled = false; assert.equal((await post("plan-review", submit)).status, 400); state.enabled = true;
    let response = await post("plan-review", submit); assert.equal(response.status, 200); const pending = await response.json() as any;
    assert.notEqual((await post("plan-step", step(pending.value.revision))).status, 200); assert.equal(f.publicState.factories, 0);
    assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const observed = await f.status(); assert.ok(observed.ok);
    response = await post("plan-step", step(observed.value.revision)); assert.equal(response.status, 200);
    const started = await response.json() as any, taskId = started.value.reference.taskId,
      read = {version, operation: "systems.test-task", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, selection: {kind: "task", taskId}}};
    if (stop) {
      await f.atManifest; response = await post("plan-step", read); assert.equal(response.status, 200); const running = await response.json() as any;
      assert.equal(running.value.state, "running");
      const cancel = {version, operation: "systems.cancel-test", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
        fingerprint: f.fingerprint, approvalRevision: observed.value.revision, step: 1, taskId}};
      assert.notEqual((await post("plan-step", {...cancel, input: {...cancel.input, approvalRevision: observed.value.revision + 1}})).status, 200);
      response = await post("plan-step", cancel); assert.equal(response.status, 200); const ack = await response.json() as any;
      assert.equal(ack.value.cancellationRequested, true); assert.equal(ack.value.cleanup, "pending"); f.releaseManifest();
    } else {
      await f.atManifest;
      const original = handlers.readSystemTestTask!, mutate = handlers as {-readonly [K in keyof typeof handlers]: typeof handlers[K]};
      mutate.readSystemTestTask = async (...args) => {
        const observed = await original(...args); assert.ok(observed.result.ok);
        assert.equal(observed.result.value.state, "running");
        f.releaseManifest(); await f.waitForIdle();
        return observed;
      };
      response = await post("plan-step", read); assert.equal(response.status, 200, "Normal progress must publish the current authorized task, not become a permission denial.");
      const advanced = await response.json() as any; assert.equal(advanced.value.state, "succeeded");
      assert.equal(advanced.value.cleanup, "confirmed"); assert.equal(advanced.value.report.counts.passed, 8);
      mutate.readSystemTestTask = original;
    }
    await f.waitForIdle(); response = await post("plan-step", read); assert.equal(response.status, 200); const result = await response.json() as any;
    assert.equal(result.value.state, stop ? "cancelled" : "succeeded"); assert.equal(result.value.cleanup, "confirmed");
    if (!stop) {assert.equal(result.value.report.counts.passed, 8); assert.ok(result.value.evidence);}
    const byPlan = {...read, input: {...read.input, selection: {kind: "plan-step", fingerprint: f.fingerprint, step: 1}}};
    assert.deepEqual(await (await post("plan-step", byPlan)).json(), result);
    assert.equal((await post("plan-step", {...read, input: {...read.input, filePath: "PRIVATE"}})).status, 400);
    const original = handlers.readSystemTestTask!; let getters = 0;
    const mutate = handlers as {-readonly [K in keyof typeof handlers]: typeof handlers[K]};
    let publications = 0;
    mutate.readSystemTestTask = async (...args) => {
      const observed = await original(...args);
      return {...observed, async publishCurrentTask() {publications++; throw new StructuredDocumentPublicationUnavailableError();}};
    };
    response = await post("plan-step", read); assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {ok: false, code: "headless.unavailable"}); assert.equal(publications, 1);
    mutate.readSystemTestTask = original;
    response = await post("plan-step", read); assert.equal(response.status, 200, "A new original status request remains independently authorized.");
    mutate.readSystemTestTask = async () => new Proxy({} as never, {getPrototypeOf() {getters++; throw Error("PRIVATE");}});
    response = await post("plan-step", read); assert.equal(response.status, 503); assert.equal(getters, 0);
    mutate.readSystemTestTask = async (...args) => ({result: (await original(...args)).result});
    assert.equal((await post("plan-step", read)).status, 403);
    mutate.readSystemTestTask = async (...args) => {
      const value = await original(...args); return {result: value.result, publishIfCurrent: value.publishIfCurrent};
    };
    assert.equal((await post("plan-step", read)).status, 403, "An old snapshot publisher cannot substitute for current-task publication.");
    for (const malformed of [{taskId: randomUUID()}, {privatePath: "PRIVATE"}]) {
      mutate.readSystemTestTask = async (...args) => {
        const value = await original(...args); assert.ok(value.result.ok);
        const selected = value.result.value;
        return {...value, publishCurrentTask: async send => send({ok: true, value: {...selected, ...malformed}})};
      };
      response = await post("plan-step", read); assert.equal(response.status, 403);
      assert.equal(JSON.stringify(await response.json()).includes("PRIVATE"), false);
    }
    for (const kind of ["outer-proxy", "inner-proxy", "outer-getter", "inner-getter"]) {
      let traps = 0;
      const active = () => {traps++; throw Error("PRIVATE");};
      mutate.readSystemTestTask = async (...args) => {
        const outcome = await original(...args); assert.ok(outcome.result.ok);
        const selected = outcome.result.value;
        const bad: unknown = kind === "outer-proxy" ? new Proxy(outcome.result, {getPrototypeOf: active, ownKeys: active}) :
          kind === "inner-proxy" ? {ok: true, value: new Proxy(selected, {getPrototypeOf: active, ownKeys: active})} :
          kind === "outer-getter" ? Object.defineProperty({ok: true}, "value", {enumerable: true, get: active}) :
          {ok: true, value: Object.defineProperty({...selected}, "progress", {enumerable: true, get: active})};
        return {...outcome, publishCurrentTask: async send => send(bad as never)};
      };
      response = await post("plan-step", read); assert.equal(response.status, 403);
      assert.equal(traps, 0); assert.equal(JSON.stringify(await response.json()).includes("PRIVATE"), false);
    }
    mutate.readSystemTestTask = original; state.live = false;
    assert.equal((await post("plan-step", read)).status, 403); assert.equal(f.publicState.factories, 1);
  } finally {f.releaseManifest(); retire(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await f.cleanup();}
});
