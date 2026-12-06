import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createManagedSystemSavedReadAccess} from "../createManagedSystemSavedReadAccess";

const workspace = createWorkspaceId("workspace.synthetic-read-boundary");
test("every source boundary retains original operation/receiver then current caller policy without caching", async () => {
  const events: string[] = []; let allowed = true;
  const access = {async authorize(...args: unknown[]) {assert.equal(this, access); assert.deepEqual(args.slice(0, 1), [workspace]);
    events.push(String(args[1])); assert.equal(args[2], "asset:read");}};
  const owner = createManagedSystemSavedReadAccess(workspace, access, () => true, async () => {events.push("caller"); return allowed;});
  assert.equal(owner.current(), true); assert.deepEqual(events, []);
  await owner.workspaceAccess.authorize(workspace, "system-window.contents.read", "asset:read");
  await owner.workspaceAccess.authorize(workspace, "system-window.evidence.read", "asset:read");
  allowed = false;
  await assert.rejects(owner.workspaceAccess.authorize(workspace, "system-window.contents.read", "asset:read"));
  assert.deepEqual(events, ["system-window.contents.read", "caller", "system-window.evidence.read", "caller", "system-window.contents.read", "caller"]);
});

test("operation denial cannot be replaced by a successful caller observation policy", async () => {
  let caller = 0;
  const owner = createManagedSystemSavedReadAccess(workspace, {async authorize() {throw Error("PRIVATE");}}, () => true, () => {caller++; return true;});
  await assert.rejects(owner.workspaceAccess.authorize(workspace, "system-window.evidence.read", "asset:read"));
  assert.equal(caller, 0);
});

test("wrong workspace, write or unknown operation is denied before original policy work", async () => {
  let calls = 0;
  const owner = createManagedSystemSavedReadAccess(workspace, {async authorize() {calls++;}}, () => true, () => {calls++; return true;});
  for (const [target, operation, scope] of [[createWorkspaceId("workspace.other"), "system-window.contents.read", "asset:read"],
    [workspace, "system-window.contents.read", "asset:write"], [workspace, "unrelated", "asset:read"]] as const)
    await assert.rejects(owner.workspaceAccess.authorize(target, operation, scope));
  assert.equal(calls, 0);
});

test("late caller denial, lease loss and original method replacement remain fenced across waits", async () => {
  for (const change of ["caller", "current", "method"] as const) {
    let live = true, allowed = true, caller = 0;
    const held = Promise.withResolvers<void>(), entered = Promise.withResolvers<void>();
    const access = {async authorize() {entered.resolve(); await held.promise;}};
    const owner = createManagedSystemSavedReadAccess(workspace, access, () => live, async () => {caller++; return allowed;});
    const pending = owner.workspaceAccess.authorize(workspace, "system-window.evidence.read", "asset:read"); await entered.promise;
    if (change === "caller") allowed = false; else if (change === "current") live = false; else access.authorize = async () => {};
    held.resolve(); await assert.rejects(pending); assert.equal(caller, change === "caller" ? 1 : 0);
  }
  let live = true; const held = Promise.withResolvers<boolean>(), entered = Promise.withResolvers<void>();
  const owner = createManagedSystemSavedReadAccess(workspace, {async authorize() {}}, () => live,
    () => {entered.resolve(); return held.promise;});
  const pending = owner.workspaceAccess.authorize(workspace, "system-window.contents.read", "asset:read");
  await entered.promise; live = false; held.resolve(true); await assert.rejects(pending);
});
