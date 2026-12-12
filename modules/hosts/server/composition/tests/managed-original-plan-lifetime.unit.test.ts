import assert from "node:assert/strict";
import test from "node:test";
import {composeManagedHeadlessPlanReview} from "../composeManagedHeadlessPlanReview";
import {publicSystemBuildFixture} from "../../../shared/composition/tests/headless-system-build-public.fixture";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";

const methods = ["execute", "runStep", "readSystemTestTask", "cancelSystemTest", "cancelSystemBuild"] as const;
for (const method of methods)
test(`original Managed ${method} refuses unsupported capture before source entry`, async t => {
  const f = await publicSystemBuildFixture(t, "Managed", "Core");
  try {
    for (const mode of ["false", "promise", "throw"] as const) {
      let registrations = 0;
      const owner = composeManagedHeadlessPlanReview({...f.configuration, contexts: f.contexts, placement: f.placement,
        allowSystemTests: true, async getSystemTestBuild() {assert.fail("No native task may start.");},
        originalModelInvocationCapture: {retainOriginalInvocation() {
          registrations++; if (mode === "throw") throw new Error("Synthetic capture refusal.");
          return mode === "false" ? false : Promise.resolve(true) as never;
        }}});
      try {
        const source = method === "execute" ? owner : owner[method]; assert.equal(typeof source, "function");
        const actual = await Reflect.apply(source!, undefined, [null, f.registration, f.current]);
        assert.equal(actual.ok ?? actual.result?.ok, false, mode); assert.equal(registrations, 1, mode);
        assert.equal(f.publicState.factories, 0);
      } finally {owner.closeSystemBuildAdmission(); await owner.waitForSystemBuildIdle();}
    }
  } finally {await f.cleanup();}
});

test("original Managed metadata retains its real permission IO until closure", async t => {
  const f = await publicSystemBuildFixture(t, "Managed", "Core"); await f.submit();
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const retained: HeadlessAutomationInvocation<unknown>[] = [], authorization = f.configuration.authorization;
  const owner = composeManagedHeadlessPlanReview({...f.configuration, contexts: f.contexts, placement: f.placement,
    authorization: {async authorizeWorkspaceOperation(...args: Parameters<typeof authorization.authorizeWorkspaceOperation>) {
      assert.equal(retained.length, 1); entered.resolve(); await release.promise;
      return authorization.authorizeWorkspaceOperation(...args);
    }}, originalModelInvocationCapture: {retainOriginalInvocation(value) {retained.push(value); return true;}}});
  const pending = owner({operation: "plan.status", target: {hostIncarnationId: f.host,
    workspaceId: f.scope.workspaceId, fingerprint: f.fingerprint}}, f.registration, f.current);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([entered.promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Original Managed metadata did not reach permission IO.")), 5000);
    })]);
    assert.equal(await retained[0].isSettled(), false);
    release.resolve(); await pending; assert.equal(await retained[0].isSettled(), true);
  } finally {
    if (timer) clearTimeout(timer); release.resolve(); await pending;
    owner.closeSystemBuildAdmission(); await owner.waitForSystemBuildIdle(); await f.cleanup();
  }
});
