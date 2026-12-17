import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {existsSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync} from "node:fs";
import path from "node:path";
import test from "node:test";
import {EventEmitter} from "node:events";
import {allocatePackagedTrainingProfile} from "../visual-composer/e2e/packaged-training-profile-lifecycle";
function fixture() {
  const prefix = path.join(realpathSync(process.cwd()), "artifacts", "qualification", "visual-composer", "d");
  mkdirSync(prefix, {recursive: true});
  const folder = path.join(prefix, randomBytes(8).toString("hex")); mkdirSync(folder);
  const base = path.join(folder, "desktop"); mkdirSync(base);
  const observation = {admissions: 0, closed: 0, failAdmission: false, failClose: false, exitCode: 0};
  const profile = allocatePackagedTrainingProfile(base, async (pid, options) => {
    observation.admissions++;
    if (observation.failAdmission) throw new Error("Synthetic observer admission failure.");
    return {admission: {pid, rootPid: options?.rootPid, parentPid: 10001, chain: [pid, 10001]},
      outcome: Promise.resolve({phase: "exited" as const, pid, rootPid: options?.rootPid, exitCode: observation.exitCode,
        retired: [{pid, exitCode: observation.exitCode}]}),
      async close() {observation.closed++; if (observation.failClose) throw new Error("Synthetic observer close failure.");}};
  });
  const identity = {mainPid: 10002, parentPid: 10001, dataRoot: profile.dataRoot};
  const processOwner = Object.assign(new EventEmitter(), {pid: 10001, exitCode: null as number | null, signalCode: null as string | null,
    spawnargs: ["controlled-unit-app", `--user-data-dir=${profile.dataRoot}`]});
  const app = {process: () => processOwner, async evaluate<R>(_callback: unknown): Promise<R> {return {...identity} as unknown as R;},
    async close() {processOwner.exitCode = 0; processOwner.emit("exit");}};
  return {prefix, folder, base, profile, processOwner, identity, observation, app, teardown() {
    assert.equal(path.dirname(folder), prefix); assert.equal(realpathSync(folder), folder);
    assert.match(path.basename(folder), /^[a-f0-9]{16}$/);
    rmSync(folder, {recursive: true});
  }};
}

test("training cleanup requires both original training settlement and a qualified app exit", async () => {
  for (const mode of ["settled", "unconfirmed", "failed-app-exit"] as const) {
    const f = fixture();
    try {
      assert.equal(path.basename(f.profile.dataRoot), "training");
      writeFileSync(path.join(f.profile.dataRoot, "synthetic-result.json"), "{}");
      assert.throws(() => allocatePackagedTrainingProfile(f.base));
      const close = await f.profile.bindOriginalApp(f.app);
      if (mode === "failed-app-exit") {
        f.observation.exitCode = 1;
        await assert.rejects(close(true));
      } else {
        const result = await close(mode === "settled" ? true : undefined);
        assert.equal(result.originalAppClosed, true);
        assert.equal(result.originalNativeExitConfirmed, true);
        assert.equal(result.freshProfileRemoved, mode === "settled");
      }
      assert.equal(existsSync(f.profile.dataRoot), mode !== "settled");
      assert.equal(f.processOwner.exitCode, 0);
      await assert.rejects(close(true));
    } finally {f.teardown();}
  }
});

test("a stalled training app close leaves its original profile available for recovery", async t => {
  const f = fixture();
  try {
    t.mock.timers.enable({apis: ["setTimeout"]});
    let closing!: () => void;
    const entered = new Promise<void>(resolve => {closing = resolve;});
    f.app.close = () => {closing(); return new Promise<void>(() => {});};
    writeFileSync(path.join(f.profile.dataRoot, "synthetic-result.json"), "{}");
    const close = await f.profile.bindOriginalApp(f.app);
    const attempted = assert.rejects(close(true), /cleanup was not qualified/);
    await entered;
    t.mock.timers.tick(20_000);
    await attempted;
    assert.ok(existsSync(f.profile.dataRoot));
    assert.equal(f.observation.closed, 1);
    assert.equal(f.processOwner.exitCode, null);
    await assert.rejects(close(true));
  } finally {f.teardown();}
});

test("a replacement directory cannot inherit retirement from the original training profile", async () => {
  const f = fixture();
  try {
    writeFileSync(path.join(f.profile.dataRoot, "original.json"), "{}");
    const close = await f.profile.bindOriginalApp(f.app);
    const retained = path.join(f.base, "retained-original");
    renameSync(f.profile.dataRoot, retained);
    mkdirSync(f.profile.dataRoot);
    writeFileSync(path.join(f.profile.dataRoot, "replacement.json"), "{}");
    await assert.rejects(close(true));
    assert.ok(existsSync(path.join(retained, "original.json")));
    assert.ok(existsSync(path.join(f.profile.dataRoot, "replacement.json")));
  } finally {f.teardown();}
});


