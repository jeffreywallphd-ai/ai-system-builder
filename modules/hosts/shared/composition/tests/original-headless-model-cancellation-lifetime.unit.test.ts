import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {publicSystemBuildFixture} from "./headless-system-build-public.fixture";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {HEADLESS_CONTRACT_VERSION as version} from "../../../../contracts/headless";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {composeOriginalModelInvocationScope, captureOriginalTrainingInvocationRegistration} from "../originalModelInvocationScope";
import {composeOriginalHeadlessModelDownloadCancelLifetime, composeOriginalHeadlessModelTrainingCancelLifetime} from "../composeOriginalHeadlessReadLifetime";

const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);
async function reached(pending: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {await Promise.race([pending, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Original cancellation did not reach its held callback.")), 20_000);
  })]);} finally {if (timer) clearTimeout(timer);}
}

for (const kind of ["Desktop", "Managed"] as const)
for (const method of ["cancelModelDownload", "cancelTrainingTask"] as const)
test(`${kind} original ${method} refuses declined registration before any source callback`, async t => {
  const f = await publicSystemBuildFixture(t, kind, "Core");
  let registrations = 0, effects = 0;
  const options = {...f.configuration, isModelHostCurrent: () => true,
    peekModelDownloadTasks() {effects++; return undefined;},
    async getModelTrainingInputs() {effects++; return undefined;},
    async getModelTrainingStart() {effects++; return undefined;},
    async getModelTrainingReaders() {effects++; return undefined;},
    originalModelInvocationCapture: {retainOriginalInvocation() {registrations++; assert.equal(effects, 0); return false;}},
  };
  const desktop = composeDesktopHeadlessPlanReview({...options, identity: f.identity, isOpen: f.current});
  const managed = composeManagedHeadlessPlanReview({...options, contexts: f.contexts, placement: f.placement});
  try {
    // A selected producer must register even before parsing this invalid input.
    // Otherwise an unsupported request could be used to credit an empty frame.
    assert.ok(kind === "Desktop" ? desktop[method] : managed[method]);
    const result = kind === "Desktop" ? await desktop[method]!(null, f.grant, async () => {effects++; return f.grant;}) :
      await managed[method]!(null, f.registration, () => {effects++; return true;});
    assert.equal(result.ok, false); assert.equal(registrations, 1); assert.equal(effects, 0);
  } finally {
    desktop.closeSystemBuildAdmission(); managed.closeSystemBuildAdmission();
    await Promise.all([desktop.waitForSystemBuildIdle(), managed.waitForSystemBuildIdle()]); await f.cleanup();
  }
});

for (const kind of ["Desktop", "Managed"] as const)
for (const method of ["cancelModelDownload", "cancelTrainingTask"] as const)
test(`${kind} original ${method} retains its actual policy request until its Promise closes`, async t => {
  const f = await publicSystemBuildFixture(t, kind, "Core"), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const retained: HeadlessAutomationInvocation<unknown>[] = [];
  const originalAuthorization = f.configuration.authorization;
  const hold = async () => {assert.equal(retained.length, 1); entered.resolve(); await release.promise;};
  const options = {...f.configuration, isModelHostCurrent: () => true,
    peekModelDownloadTasks: () => undefined,
    async getModelTrainingInputs() {return undefined;}, async getModelTrainingStart() {return undefined;},
    async getModelTrainingReaders() {return undefined;},
    ...(kind === "Managed" ? {authorization: {async authorizeWorkspaceOperation(...args: Parameters<typeof originalAuthorization.authorizeWorkspaceOperation>) {
      await hold(); return originalAuthorization.authorizeWorkspaceOperation(...args);
    }}} : {}),
    originalModelInvocationCapture: {retainOriginalInvocation(value: HeadlessAutomationInvocation<unknown>) {retained.push(value); return true;}},
  };
  const desktop = composeDesktopHeadlessPlanReview({...options, identity: f.identity, isOpen: f.current});
  const managed = composeManagedHeadlessPlanReview({...options, contexts: f.contexts, placement: f.placement});
  let pending: Promise<unknown> | undefined;
  try {
    const request = {version, operation: method === "cancelModelDownload" ? "models.cancel-download" : "models.cancel-training",
      input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, selection: {kind: "task", taskId: randomUUID()}}};
    pending = kind === "Desktop" ? desktop[method]!(request, f.grant, async () => {await hold(); return f.grant;}) :
      managed[method]!(request, f.registration, f.current);
    await reached(entered.promise);
    assert.equal(await retained[0].isSettled(), false);
    release.resolve(); await pending;
    assert.equal(await retained[0].isSettled(), true);
  } finally {
    release.resolve(); await pending;
    desktop.closeSystemBuildAdmission(); managed.closeSystemBuildAdmission();
    await Promise.all([desktop.waitForSystemBuildIdle(), managed.waitForSystemBuildIdle()]); await f.cleanup();
  }
});

for (const family of ["download", "training"] as const) {
  const wrap = family === "download" ? composeOriginalHeadlessModelDownloadCancelLifetime : composeOriginalHeadlessModelTrainingCancelLifetime;
  test(`${family} cancellation keeps the exact legacy source without a selected participant`, async () => {
    const source = async () => unavailable;
    const original = wrap(undefined, source); assert.equal(original, source); assert.equal(await original(), unavailable);
  });
  test(`${family} cancellation refuses declined or uncertain registration without invoking its source`, async () => {
    for (const kind of ["false", "promise", "throw"] as const) {
      let calls = 0;
      const register = (() => {if (kind === "throw") throw new Error("Synthetic private detail.");
        return kind === "false" ? false : Promise.resolve(true);}) as never;
      assert.deepEqual(await wrap(register, async () => {calls++; return unavailable;})(), unavailable);
      assert.equal(calls, 0);
    }
  });
  for (const withdraw of [false, true])
  test(`${family} finite broker keeps native custody separate from foreground closure${withdraw ? " after withdrawal" : ""}`, async () => {
    const host = randomUUID(), workspaceId = "workspace.model-cancellation", entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    let nativeClosed = false, current = true;
    let dispatch!: () => Promise<typeof unavailable>;
    const broker = createHeadlessToolBroker({managed: false, enablePlanReview: true, enableModelTaskControl: true,
      async forward() {
        assert.equal(originals.retainOriginalModel({isSettled: () => nativeClosed}), true);
        return dispatch();
      }});
    const originals = composeOriginalModelInvocationScope(broker);
    const toolName = family === "download" ? "aisb_cancel_model_download" : "aisb_cancel_model_training";
    assert.ok(broker.listTools()?.some(tool => tool.name === toolName));
    const registration = captureOriginalTrainingInvocationRegistration({originalModelInvocationCapture: originals});
    const original = wrap(registration, async () => {entered.resolve(); await release.promise; return unavailable;});
    dispatch = async () => {await original(); return unavailable;};
    const invocation = originals.tools.prepare({name: toolName,
      argumentsJson: JSON.stringify({hostIncarnationId: host, workspaceId, selection: {kind: "task", taskId: randomUUID()}})},
      {signal: new AbortController().signal, isCurrent: () => current});
    assert.ok(invocation);
    const pending = invocation.invoke();
    try {
      await reached(entered.promise); assert.equal(await invocation.isSettled(), false);
      if (withdraw) current = false;
      release.resolve(); await pending;
      assert.equal(await invocation.isSettled(), false, "Foreground closure cannot settle a native task.");
      nativeClosed = true; assert.equal(await invocation.isSettled(), true);
    } finally {release.resolve(); await pending;}
  });
}
