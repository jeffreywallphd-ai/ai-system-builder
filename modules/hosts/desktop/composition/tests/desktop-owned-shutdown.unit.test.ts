// @vitest-environment node
import assert from "node:assert/strict";
import {afterEach, it, vi} from "vitest";
import {composeDesktopHost} from "../composeDesktopHost";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";

const state = vi.hoisted(() => ({failConnection: false, failOwned: false, ownedCalls: 0,
  errors: [] as Error[]}));
vi.mock("../composeDesktopHeadlessConnection", async original => {
  const module = await original<typeof import("../composeDesktopHeadlessConnection")>();
  return {...module, composeDesktopHeadlessConnection(...args: Parameters<typeof module.composeDesktopHeadlessConnection>) {
    const connection = module.composeDesktopHeadlessConnection(...args);
    return {...connection, async close() {await connection.close(); if (state.failConnection) {
      const error = Error("Private synthetic connector key and path."); state.errors.push(error); throw error;
    }}};
  }};
});
vi.mock("../../../shared/shutdownOwnedTasks", async original => {
  const module = await original<typeof import("../../../shared/shutdownOwnedTasks")>();
  return {...module, async shutdownOwnedTasks(...args: Parameters<typeof module.shutdownOwnedTasks>) {
    state.ownedCalls++; await module.shutdownOwnedTasks(...args);
    if (state.failOwned) {const error = Error("Private synthetic runtime detail."); state.errors.push(error); throw error;}
  }};
});
afterEach(() => {state.failConnection = state.failOwned = false; state.ownedCalls = 0; state.errors = []; vi.restoreAllMocks();});

for (const failOwned of [false, true]) for (const failSink of [false, true])
it(`original shutdown preserves failures and fixed diagnostics (owned=${failOwned}, sink=${failSink})`, async () => {
  const f = await trainingPublicFixture(cleanup => afterEach(cleanup));
  const logs: {serialized: string; stage: unknown}[] = [];
  let sinkBroken = false;
  if (failSink) vi.spyOn(console, "error").mockImplementation(() => {});
  const host = composeDesktopHost({persistence: f, localIdentity: f.identity, runtimeDataRootDirectory: f.folder,
    logSink(serialized, event) {
      if (event.event === "desktop.shutdown.unconfirmed") logs.push({serialized, stage: event.data?.stage});
      if (sinkBroken) throw Error("Private synthetic log failure.");
    }});
  f.attachHost(host);
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true}, storageRootDirectory: f.folder});
  state.failConnection = true; state.failOwned = failOwned;
  sinkBroken = failSink;
  await assert.rejects(host.shutdownBackgroundTasks(), error => {
    assert.ok(error instanceof AggregateError); assert.equal(error.errors.length, failOwned ? 2 : 1);
    assert.deepEqual(error.errors, state.errors); return true;
  });
  assert.deepEqual(logs.map(row => row.stage), failOwned ? ["connection", "owned-runtimes"] : ["connection"]);
  assert.ok(logs.every(row => !row.serialized.includes("Private synthetic") && !row.serialized.includes('"error"')));
  assert.equal(state.ownedCalls, 1, "A failed connector cannot skip the original task/runtime shutdown owner.");
  state.failConnection = state.failOwned = false;
  sinkBroken = false;
  await host.shutdownBackgroundTasks(); assert.equal(state.ownedCalls, 2, "Original retained owners allow a later confirmed drain.");
});
