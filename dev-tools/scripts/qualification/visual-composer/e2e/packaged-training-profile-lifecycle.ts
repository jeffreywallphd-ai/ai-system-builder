import assert from "node:assert/strict";
import {mkdirSync, realpathSync} from "node:fs";
import path from "node:path";
import {observeOwnedNativeProcessExit} from "../owned-native-process-exit.mjs";
import {ownFreshTrainingDirectory} from "../owned-training-profile-directory";

type App = {
  process(): {readonly pid?: number; readonly exitCode: number | null; readonly signalCode: string | null;
    once(event: "exit", listener: () => void): unknown; removeListener(event: "exit", listener: () => void): unknown};
  evaluate<R>(callback: (electron: {app: {getPath(name: "userData"): string}}) => R): Promise<R>;
  close(): Promise<void>;
};
const pid = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 0xffffffff;

/** Exclusively own a new training profile. Native app exit without original
 * training settlement allows shutdown but supplies no authority to remove files. */
export function allocatePackagedTrainingProfile(base: string, observeExit = observeOwnedNativeProcessExit) {
  const prefix = path.join(realpathSync(process.cwd()), "artifacts", "qualification", "visual-composer", "d");
  assert.ok(path.isAbsolute(base) && realpathSync(base) === base);
  const relative = path.relative(prefix, base).split(path.sep);
  assert.ok(relative.length === 2 && /^[a-f0-9]{16}$/.test(relative[0]) && relative[1] === "desktop");
  const dataRoot = path.join(base, "training");
  mkdirSync(dataRoot);
  const profile = ownFreshTrainingDirectory(dataRoot);
  let bound = false;
  return {
    dataRoot,
    async bindOriginalApp(app: App) {
      assert.equal(bound, false); bound = true;
      const owner = app.process(), rootPid = owner.pid;
      assert.ok(pid(rootPid));
      const close = app.close.bind(app), evaluate = app.evaluate.bind(app);
      const once = owner.once.bind(owner), remove = owner.removeListener.bind(owner);
      const read = () => evaluate(({app}) => ({mainPid: process.pid, parentPid: process.ppid, dataRoot: app.getPath("userData")}));
      const originalIdentity = Object.freeze(await read());
      assert.ok(pid(originalIdentity.mainPid) && pid(originalIdentity.parentPid) &&
        (originalIdentity.mainPid === rootPid || originalIdentity.parentPid === rootPid) && originalIdentity.dataRoot === dataRoot);
      let attempted = false;
      return async (originalTrainingSettled?: true) => {
        assert.equal(attempted, false); attempted = true;
        let observer: Awaited<ReturnType<typeof observeExit>> | undefined;
        let failed = false;
        try {
          assert.deepEqual(await read(), originalIdentity);
          observer = await observeExit(originalIdentity.mainPid, {rootPid});
          assert.equal(observer.admission.pid, originalIdentity.mainPid);
          assert.equal(observer.admission.rootPid, rootPid);
          assert.equal(observer.admission.parentPid, originalIdentity.parentPid);
          assert.deepEqual(await read(), originalIdentity);
        } catch {failed = true;}
        const exits = Promise.withResolvers<void>();
        const markExit = () => exits.resolve();
        once("exit", markExit);
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const closing = Promise.resolve().then(close);
          await Promise.race([closing, new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error("Original Desktop close is unconfirmed.")), 20_000);
          })]);
          if (timer) clearTimeout(timer);
          if (owner.exitCode === null && owner.signalCode === null)
            await Promise.race([exits.promise, new Promise<void>(resolve => {timer = setTimeout(resolve, 10_000);})]);
        } catch {failed = true;} finally {remove("exit", markExit); if (timer) clearTimeout(timer);}
        try {
          assert.ok(observer);
          const outcome = await observer.outcome;
          assert.ok(outcome.pid === originalIdentity.mainPid && outcome.rootPid === rootPid && outcome.exitCode === 0 &&
            outcome.retired?.length && outcome.retired.every(entry => entry.exitCode === 0));
        } catch {failed = true;} finally {try {await observer?.close();} catch {failed = true;}}
        assert.ok(!failed && owner.exitCode === 0 && owner.signalCode === null, "Original training profile cleanup was not qualified.");
        if (originalTrainingSettled !== true) return {originalAppClosed: true, originalNativeExitConfirmed: true, freshProfileRemoved: false};

        profile.remove();
        return {originalAppClosed: true, originalNativeExitConfirmed: true, freshProfileRemoved: true};
      };
    },
  };
}
