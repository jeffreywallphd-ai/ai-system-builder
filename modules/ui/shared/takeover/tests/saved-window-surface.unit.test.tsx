import assert from "node:assert/strict";
import {afterEach, before, test} from "node:test";
import {createRequire} from "node:module";
import path from "node:path";
import {act, useState} from "react";
import {flushSync} from "react-dom";
import type {Root} from "react-dom/client";
import {SavedWindowSurface} from "../SavedWindowSurface";
import {createAssetWindowStaging, type AssetWindowStaging, type ReadyNativeAssetWindow} from "../assetWindowStaging";
import type {SavedWindowContents} from "../savedWindowContents";
import {designFixture} from "../../../../application/use-cases/system-builder/tests/headless-system-design-preparation.fixture";
import {createAssetWindowContentsFixture} from "../../../../application/use-cases/asset/tests/asset-window-contents-fixture";
import {ModalDialog} from "../../components/ModalDialog";

const {JSDOM} = createRequire(path.resolve("package.json"))("jsdom") as {JSDOM: new (html: string, options?: object) => {window: Window & typeof globalThis}};
const dom = new JSDOM("<!doctype html><html><body></body></html>", {pretendToBeVisual: true});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, Event: dom.window.Event, Node: dom.window.Node,
  HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement, HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  IS_REACT_ACT_ENVIRONMENT: true});
let createRoot: typeof import("react-dom/client")["createRoot"], osFocused = true, hidden = false;
Object.defineProperty(document, "hasFocus", {configurable: true, value: () => osFocused});
Object.defineProperty(document, "hidden", {configurable: true, get: () => hidden});
before(async () => {createRoot = (await import("react-dom/client")).createRoot;});
const roots: Root[] = [], stages: AssetWindowStaging<SavedWindowContents>[] = [];
afterEach(() => {
  act(() => {for (const root of roots.splice(0)) root.unmount(); for (const staging of stages.splice(0)) staging.clear();});
  document.body.replaceChildren(); osFocused = true; hidden = false;
});
function Manual() {
  const [edits, setEdits] = useState(0);
  return <form><input aria-label="Manual draft" defaultValue="Unfinished System draft"/>
    <button type="button" onClick={() => setEdits(value => value + 1)}>Keep {edits} changes</button></form>;
}
async function fixture() {
  const f = await designFixture(), record = (await f.repository.readRecord(f.workspaceId, f.revision.systemId))!;
  const contents: SavedWindowContents = {workspaceId: f.workspaceId, target: {action: "open-system", systemId: record.systemId, revisionId: f.revision.revisionId},
    record, revision: f.revision, effects: "none", executionReadiness: "not-checked"};
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host); roots.push(root);
  const staging = createAssetWindowStaging<SavedWindowContents>(document); stages.push(staging);
  let current = true, clean = true;
  await act(async () => root.render(<SavedWindowSurface staging={staging}><Manual/></SavedWindowSurface>));
  async function prepare(value: SavedWindowContents = contents) {
    const abort = new AbortController(); let pending!: Promise<ReadyNativeAssetWindow | undefined>;
    await act(async () => {pending = staging.stage(value, abort.signal, () => current, () => clean); await import("../SavedWindowPresentation");});
    return {abort, ready: await pending};
  }
  return {host, root, staging, contents, prepare, current: (value: boolean) => {current = value;}, clean: (value: boolean) => {clean = value;}};
}

test("System staging reveals only connected current native contents and keeps the same unsaved manual tree", {timeout: 10_000}, async () => {
  const f = await fixture(), input = f.host.querySelector<HTMLInputElement>("input")!;
  input.value = "Keep these unsaved changes"; await act(async () => f.host.querySelector("button")!.click());
  const prepared = await f.prepare(); assert.ok(prepared.ready);
  const pending = f.host.querySelector<HTMLElement>('[aria-label="Saved view shown by automation"]')!;
  assert.equal(pending.hidden, true); assert.ok(pending.hasAttribute("inert")); assert.equal(prepared.ready.isVisible(), false);
  assert.equal(f.host.querySelector('[aria-label="Manual workspace"]')!.getAttribute("aria-hidden"), null);
  await act(async () => {flushSync(() => assert.equal(prepared.ready!.reveal(), true));});
  assert.equal(prepared.ready.isVisible(), true); assert.equal(pending.hidden, false);
  assert.equal(f.host.querySelector('[aria-label="Manual workspace"]')!.getAttribute("aria-hidden"), "true");
  assert.match(pending.textContent!, /Saved System composition/); assert.match(pending.textContent!, /3 frontend surfaces/);
  assert.equal(input.isConnected, true); assert.equal(input.value, "Keep these unsaved changes");
  await act(async () => f.staging.clear());
  assert.equal(f.host.querySelector("input"), input); assert.equal(input.value, "Keep these unsaved changes");
  assert.match(f.host.textContent!, /Keep 1 changes/); assert.equal(prepared.ready.isVisible(), false);
});

for (const reason of ["dirty", "revoked", "hidden", "detached"] as const) test(`System reveal denies ${reason} without hiding the manual draft`, {timeout: 10_000}, async () => {
  const f = await fixture(), input = f.host.querySelector("input"), prepared = await f.prepare(); assert.ok(prepared.ready);
  if (reason === "dirty") f.clean(false);
  if (reason === "revoked") f.current(false);
  if (reason === "hidden") hidden = true;
  if (reason === "detached") f.host.remove();
  await act(async () => {flushSync(() => assert.equal(prepared.ready!.reveal(), false));});
  assert.equal(prepared.ready.isVisible(), false); assert.equal(f.host.querySelector("input"), input);
  assert.equal(f.host.querySelector('[aria-label="Manual workspace"]')!.getAttribute("aria-hidden"), null);
  assert.deepEqual(f.staging.getSnapshot(), {});
});

test("malformed saved System content retires staging and cannot acknowledge a summary as a native view", {timeout: 10_000}, async () => {
  const f = await fixture(), input = f.host.querySelector("input");
  const prepared = await f.prepare({...f.contents, revision: null} as unknown as SavedWindowContents);
  assert.equal(prepared.ready, undefined); assert.deepEqual(f.staging.getSnapshot(), {}); assert.equal(f.host.querySelector("input"), input);
});

test("combined surface switches Asset and System views under one suspension owner and restores the same manual dialog", {timeout: 10_000}, async () => {
  const f = await fixture(); let closed = 0;
  await act(async () => f.root.render(<SavedWindowSurface staging={f.staging}><ModalDialog open title="Manual System editor" onClose={() => {closed++;}}>
    <input aria-label="Manual dialog draft" defaultValue="Unsaved dialog value"/>
  </ModalDialog></SavedWindowSurface>));
  const input = document.querySelector<HTMLInputElement>('[aria-label="Manual dialog draft"]')!; input.focus(); input.value = "Preserve this too";
  const asset = await createAssetWindowContentsFixture(), assetContents = (await asset.owner.execute(asset.targets[4], asset.authority))!;
  const first = await f.prepare(assetContents); assert.ok(first.ready);
  await act(async () => {flushSync(() => assert.equal(first.ready!.reveal(), true));});
  const overlay = input.closest<HTMLElement>(".ui-modal-overlay")!; assert.equal(overlay.hidden, true);
  const second = await f.prepare(); assert.ok(second.ready); assert.equal(first.ready.isVisible(), true);
  await act(async () => {flushSync(() => assert.equal(second.ready!.reveal(), true));});
  assert.equal(first.ready.isVisible(), false); assert.equal(second.ready.isVisible(), true); assert.equal(overlay.hidden, true);
  const button = f.host.querySelector<HTMLElement>('[aria-label="Saved System composition"] button')!;
  button.focus(); assert.equal(document.activeElement, button, "The hidden manual focus trap must stay suspended.");
  await act(async () => f.staging.clear());
  assert.equal(document.querySelector('[aria-label="Manual dialog draft"]'), input); assert.equal(input.value, "Preserve this too");
  assert.equal(overlay.hidden, false); assert.equal(document.activeElement, input); assert.equal(closed, 0);
});

for (const kind of ["studio-draft", "derived-draft"] as const) test(`shared surface retains the same ${kind} presentation across connected reveal`, {timeout: 10_000}, async () => {
  const f = await fixture(), asset = await createAssetWindowContentsFixture(), selected = asset.targets.find(value => value.kind === kind)!;
  const contents = await asset.owner.execute(selected, asset.authority); assert.ok(contents);
  const input = f.host.querySelector<HTMLInputElement>("input")!; input.value = "Preserve manual work";
  const prepared = await f.prepare(contents); assert.ok(prepared.ready);
  await act(async () => {flushSync(() => assert.equal(prepared.ready!.reveal(), true));});
  assert.equal(prepared.ready.isVisible(), true); assert.ok(f.staging.getSnapshot().active);
  assert.equal(f.host.querySelector('[aria-label="Manual workspace"]')!.getAttribute("aria-hidden"), "true");
  await act(async () => f.root.render(<SavedWindowSurface staging={f.staging}><Manual/></SavedWindowSurface>));
  assert.equal(prepared.ready.isVisible(), true, "An ordinary parent render cannot retire a saved editor.");
  await act(async () => f.staging.clear()); assert.equal(input.value, "Preserve manual work");
});

test("retirement and unmount keep lease and OS focus ownership", {timeout: 10_000}, async () => {
  const f = await fixture(), input = f.host.querySelector<HTMLInputElement>("input")!; input.focus();
  const prepared = await f.prepare(); assert.ok(prepared.ready);
  await act(async () => {flushSync(() => prepared.ready!.reveal());});
  f.host.querySelector<HTMLElement>('[aria-label="Saved System composition"] button')!.focus();
  let focusCalls = 0; input.focus = () => {focusCalls++;}; osFocused = false;
  await act(async () => f.staging.clear()); assert.equal(focusCalls, 0);
  const pending = await f.prepare(); assert.ok(pending.ready);
  await act(async () => f.root.unmount()); roots.splice(roots.indexOf(f.root), 1);
  assert.deepEqual(f.staging.getSnapshot(), {}); assert.equal(pending.ready.reveal(), false);
});
