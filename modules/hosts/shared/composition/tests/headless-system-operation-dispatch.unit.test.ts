import assert from "node:assert/strict";
import test from "node:test";
import {composeHeadlessSystemOperationDispatch} from "../headlessSystemOperationDispatch";
import {approvedSystemOperationFixture} from "./headless-approved-system-operations.fixture";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";

type Fixture = Awaited<ReturnType<typeof approvedSystemOperationFixture>>;
const request = (f: Fixture) => ({version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step" as const,
  input: {hostIncarnationId: f.host, workspaceId: f.target.scope.workspaceId,
    fingerprint: f.target.fingerprint, approvalRevision: f.query.approvalRevision, step: f.query.step}});

test("closed admission inspects no configuration, request or query", async () => {
  const owner = composeHeadlessSystemOperationDispatch(); owner.closeAdmission();
  let traps = 0; const active = new Proxy({}, {ownKeys() {traps++; throw Error("PRIVATE");}, getPrototypeOf() {traps++; throw Error("PRIVATE");}});
  assert.deepEqual(await owner.run(active, active, active as never, () => true), {result: {ok: false, code: "headless.forbidden"}});
  await owner.waitForIdle(); assert.equal(traps, 0);
});

test("an idle never-used response cannot begin publication after the host drain", async t => {
  const f = await approvedSystemOperationFixture(t, "Core"), owner = composeHeadlessSystemOperationDispatch();
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    const reply = await owner.run(request(f), f.query, f.configuration, f.current); assert.ok(reply.result.ok);
    const disclosures = f.approvalState.disclosures;
    owner.closeAdmission(); await owner.waitForIdle(); let sends = 0;
    assert.equal(await reply.publishIfCurrent?.(() => {sends++; return true;}), false);
    assert.equal(sends, 0); assert.equal(f.approvalState.disclosures, disclosures);
  } finally {owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
});

for (const shutdown of [false, true])
test(`in-flight publication is tracked, duplicate delivery is inert and shutdown=${shutdown} preserves the original owner`, async t => {
  const f = await approvedSystemOperationFixture(t, "Core"), owner = composeHeadlessSystemOperationDispatch();
  let pause = false, reached!: () => void, resume!: () => void;
  const observed = new Promise<void>(resolve => {reached = resolve;}), gate = new Promise<void>(resolve => {resume = resolve;});
  const configuration = {...f.configuration, async canDisclose(...args: Parameters<typeof f.configuration.canDisclose>) {
    const allowed = await f.configuration.canDisclose(...args); if (pause) {reached(); await gate;} return allowed;
  }};
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    const reply = await owner.run(request(f), f.query, configuration, f.current); assert.ok(reply.result.ok);
    pause = true; let sends = 0;
    const first = reply.publishIfCurrent!(() => {sends++; return true;}); await observed;
    assert.equal(await reply.publishIfCurrent!(() => {sends++; return true;}), false);
    if (shutdown) owner.closeAdmission();
    let idle = false; const drained = owner.waitForIdle().then(() => {idle = true;});
    await Promise.resolve(); assert.equal(idle, false); resume();
    assert.equal(await first, !shutdown); await drained; assert.equal(sends, shutdown ? 0 : 1);
  } finally {resume(); owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
});
