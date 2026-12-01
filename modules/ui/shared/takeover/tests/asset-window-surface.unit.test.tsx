import assert from "node:assert/strict";
import {afterEach, before, test} from "node:test";
import {createRequire} from "node:module";
import path from "node:path";
import {act, useState} from "react";
import {flushSync} from "react-dom";
import type {Root} from "react-dom/client";
import {AssetWindowSurface} from "../AssetWindowSurface";
import {createAssetWindowStaging, type AssetWindowStaging, type ReadyNativeAssetWindow} from "../assetWindowStaging";
import {createAssetWindowContentsFixture} from "../../../../application/use-cases/asset/tests/asset-window-contents-fixture";
import {ModalDialog} from "../../components/ModalDialog";
const {JSDOM} = createRequire(path.resolve("package.json"))("jsdom") as {JSDOM: new (html: string, options?: object) => {window: Window & typeof globalThis}};
const dom = new JSDOM("<!doctype html><html><body></body></html>", {pretendToBeVisual: true});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, Event: dom.window.Event, Node: dom.window.Node,
  HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement, HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  IS_REACT_ACT_ENVIRONMENT: true});
let createRoot: typeof import("react-dom/client")["createRoot"], osFocused = true;
Object.defineProperty(document, "hasFocus", {configurable: true, value: () => osFocused});
before(async () => {createRoot = (await import("react-dom/client")).createRoot;});
const roots: Root[] = [], stages: AssetWindowStaging[] = [];
afterEach(() => {act(() => {for (const root of roots.splice(0)) root.unmount(); for (const staging of stages.splice(0)) staging.clear();}); document.body.replaceChildren(); osFocused = true;});
function Manual() {
  const [edits, setEdits] = useState(0);
  return <form><input aria-label="Manual draft" defaultValue="Unfinished note"/>
    <button type="button" onClick={() => setEdits(value => value + 1)}>Keep {edits} changes</button></form>;
}
async function fixture() {
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host); roots.push(root); const staging = createAssetWindowStaging(document); stages.push(staging);
  await act(async () => root.render(<AssetWindowSurface staging={staging}><Manual/></AssetWindowSurface>));
  const f = await createAssetWindowContentsFixture(), contents = (await f.owner.execute(f.targets[4], f.authority))!;
  async function prepare() {
    const abort = new AbortController(); let pending!: Promise<ReadyNativeAssetWindow | undefined>;
    await act(async () => {pending = staging.stage(contents, abort.signal, () => true, () => true); await import("../NativeAssetWindow");});
    return {abort, ready: (await pending)!};
  }
  return {host, root, staging, prepare};
}

test("native Asset reveal suspends manual portals and restores the same dialog fields and focus", {timeout: 10_000}, async () => {
  const f = await fixture(); let closed = 0;
  await act(async () => f.root.render(<AssetWindowSurface staging={f.staging}>
    <ModalDialog open title="Manual asset editor" onClose={() => {closed++;}}>
      <input aria-label="Manual dialog draft" defaultValue="Pending manual edit"/>
    </ModalDialog>
  </AssetWindowSurface>));
  const input = document.querySelector<HTMLInputElement>('[aria-label="Manual dialog draft"]')!;
  input.value = "Preserve my dialog edit"; input.focus();
  const prepared = await f.prepare(); assert.ok(prepared.ready);
  await act(async () => {flushSync(() => assert.equal(prepared.ready.reveal(), true));});
  const overlay = input.closest<HTMLElement>(".ui-modal-overlay")!;
  assert.equal(input.isConnected, true); assert.equal(overlay.hidden, true); assert.equal(overlay.style.display, "none");
  const summary = f.host.querySelector<HTMLElement>('[aria-label="Saved composition plan"] summary')!;
  summary.focus(); assert.equal(document.activeElement, summary, "A suspended manual focus trap cannot cover native contents.");
  await act(async () => f.staging.clear());
  assert.equal(document.querySelector('[aria-label="Manual dialog draft"]'), input);
  assert.equal(input.value, "Preserve my dialog edit"); assert.equal(overlay.hidden, false);
  assert.equal(document.activeElement, input); assert.equal(closed, 0);
});
test("the lazy native surface preserves the manual tree, values, scroll and component state", {timeout: 10_000}, async () => {
  const f = await fixture(), manual = f.host.querySelector<HTMLDivElement>('[aria-label="Manual workspace"]')!;
  const input = manual.querySelector<HTMLInputElement>("input")!; input.value = "Keep this unfinished value"; manual.scrollTop = 63;
  await act(async () => manual.querySelector("button")!.click());
  const prepared = await f.prepare(); assert.ok(prepared.ready);
  assert.equal(manual.style.visibility, ""); assert.equal(manual.hasAttribute("inert"), false);
  await act(async () => {flushSync(() => assert.equal(prepared.ready.reveal(), true));});
  assert.equal(prepared.ready.isVisible(), true); assert.equal(manual.style.visibility, "hidden");
  assert.equal(manual.style.display, ""); assert.ok(manual.hasAttribute("inert")); assert.equal(manual.getAttribute("aria-hidden"), "true");
  assert.equal(f.host.querySelector('[aria-label="Manual draft"]'), input); assert.equal(input.value, "Keep this unfinished value");
  assert.equal(manual.scrollTop, 63); assert.match(manual.textContent!, /Keep 1 changes/);
  await act(async () => f.staging.clear());
  assert.equal(manual.style.visibility, ""); assert.equal(manual.hasAttribute("inert"), false);
  assert.equal(f.host.querySelector('[aria-label="Saved Asset view shown by automation"]'), null);
  assert.equal(input.value, "Keep this unfinished value"); assert.equal(manual.scrollTop, 63); assert.match(manual.textContent!, /Keep 1 changes/);
});
for (const focused of [true, false]) test(`restores manual focus only when the OS document is focused (${focused})`, {timeout: 10_000}, async () => {
  const f = await fixture(), input = f.host.querySelector<HTMLInputElement>("input")!;
  await act(async () => input.focus());
  const prepared = await f.prepare(); await act(async () => {flushSync(() => prepared.ready.reveal());});
  const summary = f.host.querySelector<HTMLElement>('[aria-label="Saved composition plan"] summary')!;
  summary.focus(); assert.equal(document.activeElement, summary);
  let calls = 0; const originalFocus = input.focus.bind(input); input.focus = options => {calls++; originalFocus(options);};
  osFocused = focused;
  await act(async () => f.staging.clear());
  assert.equal(calls, focused ? 1 : 0);
  if (focused) assert.equal(document.activeElement, input);
});
test("unmount retires the private stage and cannot leave a ready handle active", {timeout: 10_000}, async () => {
  const f = await fixture(), prepared = await f.prepare(), view = f.staging.getSnapshot().staged!;
  await act(async () => f.root.unmount()); roots.splice(roots.indexOf(f.root), 1);
  assert.deepEqual(f.staging.getSnapshot(), {}); assert.equal(view.isCurrent(), false); assert.equal(prepared.ready.reveal(), false);
});
test("retirement does not steal focus from another app control", {timeout: 10_000}, async () => {
  const f = await fixture(), input = f.host.querySelector<HTMLInputElement>("input")!;
  await act(async () => input.focus());
  const prepared = await f.prepare(); await act(async () => {flushSync(() => prepared.ready.reveal());});
  const other = document.createElement("button"); document.body.append(other); other.focus();
  let calls = 0; input.focus = () => {calls++;};
  await act(async () => f.staging.clear());
  assert.equal(calls, 0); assert.equal(document.activeElement, other);
});
test("private reply parsing matches the captured command, workspace and immutable contents", async () => {
  const f = await createAssetWindowContentsFixture(), target = f.targets[2], contents = (await f.owner.execute(target, f.authority))!;
  const {readNativeAssetWindowContents} = await import("../NativeAssetWindow");
  const value = readNativeAssetWindowContents(contents, target, f.workspaceA); assert.ok(value); assert.notEqual(value, contents);
  assert.equal(readNativeAssetWindowContents(contents, f.targets[0], f.workspaceA), undefined);
  assert.equal(readNativeAssetWindowContents(contents, target, "workspace.foreign"), undefined);
  assert.equal(readNativeAssetWindowContents(undefined, target, f.workspaceA), undefined);
  assert.equal(readNativeAssetWindowContents({...contents, executionReadiness: "ready"}, target, f.workspaceA), undefined);
});
