import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import path from "node:path";
import type {AssetWindowContents} from "../../../../application/ports/asset/asset-window-contents-read.port";
import {createAssetWindowStaging} from "../assetWindowStaging";
const {JSDOM} = createRequire(path.resolve("package.json"))("jsdom") as {JSDOM: new (html: string, options?: object) => {window: Window & typeof globalThis}};
function fixture() {
  const dom = new JSDOM("<!doctype html><body></body>", {pretendToBeVisual: true});
  const document = dom.window.document, staging = createAssetWindowStaging(document);
  const contents = {workspaceId: "workspace-a", kind: "definition", target: {kind: "catalog", definitionRef: {
    kind: "asset-definition-version", id: "asset.saved", version: "1.0.0"}}, effects: "none", executionReadiness: "not-checked",
    view: {definition: {definitionId: "asset.saved", version: "1.0.0", displayName: "Saved definition"}}} as AssetWindowContents;
  function connect(key: number) {
    const root = document.createElement("div"), native = document.createElement("section");
    root.hidden = true; root.setAttribute("inert", ""); root.append(native); document.body.append(root); staging.attach(key, root);
    return {root, native};
  }
  return {document, staging, contents, connect};
}
test("copies and freezes private contents without mutating caller data; aborted preparation settles", async () => {
  const f = fixture(), abort = new AbortController();
  const pending = f.staging.stage(f.contents, abort.signal, () => true, () => true);
  const view = f.staging.getSnapshot().staged!;
  assert.notEqual(view.contents, f.contents); assert.ok(view.contents.kind === "definition" && Object.isFrozen(view.contents.view));
  assert.equal(f.contents.kind, "definition");
  if (f.contents.kind === "definition") Reflect.set(f.contents.view.definition, "displayName", "Changed by original owner");
  assert.equal(view.contents.kind === "definition" && view.contents.view.definition.displayName, "Saved definition");
  abort.abort(); assert.equal(await pending, undefined); assert.deepEqual(f.staging.getSnapshot(), {}); assert.equal(view.isCurrent(), false);
});
test("requires the exact connected native descendant in the owning document", async () => {
  const f = fixture(), pending = f.staging.stage(f.contents, new AbortController().signal, () => true, () => true);
  const key = f.staging.getSnapshot().staged!.key, {root, native} = f.connect(key);
  root.remove(); assert.equal(f.staging.ready(key, native), false);
  f.document.body.append(root);
  const outsider = f.document.createElement("section"); f.document.body.append(outsider);
  assert.equal(f.staging.ready(key, outsider), false);
  const foreign = fixture().document.createElement("section");
  assert.equal(f.staging.ready(key, foreign), false);
  assert.equal(f.staging.ready(key + 1, native), false);
  assert.equal(f.staging.ready(key, native), true); assert.equal(f.staging.ready(key, native), false);
  const ready = (await pending)!;
  assert.equal(ready.isVisible(), false); assert.equal(ready.reveal(), true);
  assert.equal(ready.isVisible(), false); root.hidden = false; root.removeAttribute("inert"); assert.equal(ready.isVisible(), true);
  ready.retire(); assert.equal(ready.isVisible(), false); assert.deepEqual(f.staging.getSnapshot(), {});
});
for (const failure of ["lease", "navigation", "visibility", "disconnected", "throw", "async"] as const) test(`rechecks ${failure} at the synchronous reveal and retires failed contents`, async () => {
  const f = fixture(); let live = true, allowed: unknown = true;
  const pending = f.staging.stage(f.contents, new AbortController().signal, () => live, () => allowed as boolean);
  const key = f.staging.getSnapshot().staged!.key, {root, native} = f.connect(key);
  assert.equal(f.staging.ready(key, native), true); const ready = (await pending)!;
  if (failure === "lease") live = false;
  if (failure === "navigation") allowed = false;
  if (failure === "visibility") Object.defineProperty(f.document, "hidden", {value: true});
  if (failure === "disconnected") root.remove();
  if (failure === "throw") Object.defineProperty(f.document, "hidden", {get() {throw new Error("private");}});
  if (failure === "async") allowed = Promise.reject(new Error("private"));
  assert.equal(ready.reveal(), false); assert.deepEqual(f.staging.getSnapshot(), {}); assert.equal(ready.isVisible(), false);
  await Promise.resolve();
});
test("bounds one active plus one staged view and stale callbacks cannot affect a replacement", async () => {
  const f = fixture(), firstAbort = new AbortController();
  const first = f.staging.stage(f.contents, firstAbort.signal, () => true, () => true);
  const firstView = f.staging.getSnapshot().staged!, firstDom = f.connect(firstView.key);
  f.staging.ready(firstView.key, firstDom.native); const firstReady = (await first)!; firstReady.reveal();
  firstDom.root.hidden = false; firstDom.root.removeAttribute("inert");
  firstAbort.abort(); assert.equal(firstReady.isVisible(), true); // Terminal command lifetime is not the lease lifetime.
  const second = f.staging.stage(f.contents, new AbortController().signal, () => true, () => true);
  const secondView = f.staging.getSnapshot().staged!, secondDom = f.connect(secondView.key);
  assert.equal(f.staging.getSnapshot().active, firstView);
  const third = f.staging.stage(f.contents, new AbortController().signal, () => true, () => true);
  assert.equal(await second, undefined); assert.equal(secondView.isCurrent(), false);
  assert.equal(f.staging.ready(secondView.key, secondDom.native), false);
  const thirdView = f.staging.getSnapshot().staged!, thirdDom = f.connect(thirdView.key);
  f.staging.fail(secondView.key); assert.equal(f.staging.getSnapshot().staged, thirdView);
  f.staging.ready(thirdView.key, thirdDom.native); const thirdReady = (await third)!;
  thirdReady.reveal(); assert.equal(firstView.isCurrent(), false); firstReady.retire();
  assert.equal(f.staging.getSnapshot().active, thirdView);
  f.staging.clear(); assert.equal(thirdView.isCurrent(), false); assert.deepEqual(f.staging.getSnapshot(), {});
});
test("unusable input replaces pending preparation without displacing the active view", async () => {
  const f = fixture(), pending = f.staging.stage(f.contents, new AbortController().signal, () => true, () => true);
  assert.equal(await f.staging.stage({...f.contents, bad: () => {}} as unknown as AssetWindowContents, new AbortController().signal, () => true, () => true), undefined);
  assert.equal(await pending, undefined); assert.deepEqual(f.staging.getSnapshot(), {});
  const denied = await f.staging.stage(f.contents, new AbortController().signal, () => false, () => true);
  assert.equal(denied, undefined); assert.deepEqual(f.staging.getSnapshot(), {});
});
test("observer failure cannot prevent abort cleanup or other observers", async () => {
  const f = fixture(), abort = new AbortController(); let calls = 0;
  f.staging.subscribe(() => {throw new Error("observer");});
  const unsubscribe = f.staging.subscribe(() => {calls++;});
  const pending = f.staging.stage(f.contents, abort.signal, () => true, () => true);
  abort.abort(); assert.equal(await pending, undefined); assert.equal(calls, 2);
  unsubscribe(); f.staging.clear(); assert.equal(calls, 2);
});
