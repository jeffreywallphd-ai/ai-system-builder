import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {HeadlessBuildPlanReviewUseCase, type HeadlessPlanReviewActor} from "../headless-build-plan-review.use-case";
import type {HeadlessPlanReviewChannel, HeadlessPlanReviewMode, HeadlessPlanReviewPort, HeadlessPlanReviewResult,
  HeadlessPlanReviewState} from "../../../ports/system-builder/headless-build-plan-review.port";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";

function fixture(channel: HeadlessPlanReviewChannel = "app-popup", mode: HeadlessPlanReviewMode = "whole-plan") {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const scope = {organizationId: createOrganizationId("org.review-clock"), workspaceId: createWorkspaceId("workspace.review-clock"),
    principalId: "principal.synthetic", registeredClientId: randomUUID()};
  const request = {fingerprint: "c".repeat(64), expectedRevision: 1,
    decision: mode === "whole-plan" ? {kind: "approve", mode} as const : {kind: "approve", mode, step: 1} as const};
  const pending: HeadlessPlanReviewState = {revision: 1, stepCount: 2, approvedSteps: 0, status: "pending", expiresAt: 10000};
  const state: {current: boolean; allowed: boolean; phase: string; clockValue: number; calls: number;
    offered?: HeadlessPlanReviewResult; saved?: HeadlessPlanReviewState; onClock: () => void} =
    {current: true, allowed: true, phase: "idle", clockValue: 1000, calls: 0, onClock() {}};
  const store: HeadlessPlanReviewPort = {async decide(input) {
    state.calls++; assert.deepEqual(input.target, {hostIncarnationId: host, scope, fingerprint: request.fingerprint});
    assert.equal(input.isCurrent(), true);
    state.phase = "update"; state.offered = input.update({...pending}); state.phase = "idle";
    // A conforming provider independently vetoes withdrawal. The application
    // must not rely on that to offer an already stale transition.
    if (!input.isCurrent()) return {ok: false, code: "forbidden"};
    if (state.offered.ok) state.saved = structuredClone(state.offered.state);
    state.phase = "postawait"; return state.offered;
  }};
  const actor: HeadlessPlanReviewActor = {organizationId: scope.organizationId, principalId: scope.principalId, channel,
    isCurrent: () => state.current, async canDecide(target) {assert.deepEqual(target.scope, scope); return state.allowed;}};
  const now = () => {state.onClock(); return state.clockValue;};
  const service = new HeadlessBuildPlanReviewUseCase(store, now);
  return {host, scope, request, pending, state, actor, now, service, run: () => service.decide(request, host, scope, actor)};
}

for (const channel of ["app-popup", "authenticated-chat"] as const) for (const mode of ["whole-plan", "each-change"] as const) {
  test(`application approval ${channel}/${mode} preserves original valid transitions`, async () => {
    const f = fixture(channel, mode), result = await f.run(); assert.ok(result.ok);
    assert.equal(result.state.revision, 2); assert.equal(result.state.mode, mode); assert.equal(result.state.lastChannel, channel);
    assert.equal(result.state.approvedSteps, mode === "whole-plan" ? 2 : 1);
    assert.equal(result.state.status, mode === "whole-plan" ? "approved" : "pending");
    assert.deepEqual(f.state.saved, result.state); assert.equal(f.state.calls, 1);
  });

  test(`application update clock ${channel}/${mode} cannot offer a withdrawn transition`, async () => {
    const f = fixture(channel, mode); let fired = false;
    f.state.onClock = () => {if (f.state.phase === "update") {fired = true; f.state.current = false;}};
    assert.deepEqual(await f.run(), {ok: false, code: "forbidden"}); assert.equal(fired, true);
    assert.deepEqual(f.state.offered, {ok: false, code: "forbidden"}); assert.equal(f.state.saved, undefined);
  });

  test(`application publication clock ${channel}/${mode} withholds a withdrawn result without rollback`, async () => {
    const f = fixture(channel, mode); let fired = false;
    f.state.onClock = () => {if (f.state.phase === "postawait") {fired = true; f.state.current = false;}};
    const result = await f.run(); assert.equal(fired, true); assert.deepEqual(result, {ok: false, code: "forbidden"});
    assert.equal(f.state.offered?.ok, true); assert.equal(f.state.saved?.revision, 2);
    assert.equal(f.state.saved?.status, mode === "whole-plan" ? "approved" : "pending");
  });
}

test("initial caller, permission and scope denial do not enter the repository", async () => {
  for (const change of ["caller", "permission", "organization", "principal"] as const) {
    const f = fixture();
    if (change === "caller") f.state.current = false;
    if (change === "permission") f.state.allowed = false;
    const actor = {...f.actor, ...(change === "organization" ? {organizationId: createOrganizationId("org.foreign")} : {}),
      ...(change === "principal" ? {principalId: "principal.foreign"} : {})};
    assert.deepEqual(await f.service.decide(f.request, f.host, f.scope, actor), {ok: false, code: "forbidden"});
    assert.equal(f.state.calls, 0); assert.equal(f.state.saved, undefined);
  }
});

test("clock expiry and invalid clock values preserve the original veto", async () => {
  for (const value of [10000, 10001, NaN, Infinity, -1]) {
    const f = fixture(); f.state.clockValue = value;
    assert.deepEqual(await f.run(), {ok: false, code: "expired"}); assert.equal(f.state.saved, undefined);
  }
});

test("a clock exception withholds a confirmed result without exposing its error or deleting history", async () => {
  const f = fixture(); f.state.onClock = () => {if (f.state.phase === "postawait") throw Error("private-synthetic-clock-diagnostic");};
  const result = await f.run(); assert.deepEqual(result, {ok: false, code: "unconfirmed"});
  assert.equal(f.state.saved?.revision, 2); assert.doesNotMatch(JSON.stringify(result), /private-synthetic|diagnostic/);
});

for (const channel of ["app-popup", "authenticated-chat"] as const) {
  test(`application ${channel} preserves original authorized revocation`, async () => {
    const f = fixture(channel); Object.assign(f.pending, {revision: 2, approvedSteps: 2, status: "approved", mode: "whole-plan"});
    const result = await f.service.decide({...f.request, expectedRevision: 2, decision: {kind: "revoke"}}, f.host, f.scope, f.actor);
    assert.ok(result.ok); assert.equal(result.state.status, "revoked"); assert.equal(result.state.revision, 3);
    assert.equal(result.state.lastChannel, channel); assert.equal(f.state.saved?.status, "revoked");
  });
}
