import assert from "node:assert/strict";
import {afterEach, before, test as nodeTest, type TestContext} from "node:test";
import {createRequire} from "node:module";
import path from "node:path";
import {act} from "react";
import {flushSync} from "react-dom";
import type {Root} from "react-dom/client";
import type {AssetWindowContents} from "../../../../application/ports/asset/asset-window-contents-read.port";
import {createAssetWindowContentsFixture} from "../../../../application/use-cases/asset/tests/asset-window-contents-fixture";
import {AssetWindowPresentation} from "../NativeAssetWindow";
import {createAssetWindowStaging, type AssetWindowStaging, type ReadyNativeAssetWindow} from "../assetWindowStaging";
const {JSDOM} = createRequire(path.resolve("package.json"))("jsdom") as {JSDOM: new (html: string, options?: object) => {window: Window & typeof globalThis}};
const dom = new JSDOM("<!doctype html><html><body></body></html>", {pretendToBeVisual: true});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, Event: dom.window.Event, Node: dom.window.Node,
  HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement, HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  IS_REACT_ACT_ENVIRONMENT: true});
let createRoot: typeof import("react-dom/client")["createRoot"];
before(async () => {createRoot = (await import("react-dom/client")).createRoot;});
const roots: Root[] = [];
const stages: AssetWindowStaging[] = [];
function test(name: string, run: (context: TestContext) => void | Promise<void>) {return nodeTest(name, {timeout: 10_000}, run);}
afterEach(() => {act(() => {for (const staging of stages.splice(0)) staging.clear(); for (const root of roots.splice(0)) root.unmount();}); document.body.replaceChildren();});
async function mounted() {
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host); roots.push(root);
  const staging = createAssetWindowStaging(document);
  stages.push(staging);
  await act(async () => root.render(<><div aria-label="Manual page"><input aria-label="Unfinished manual note" defaultValue="Keep my draft"/></div>
    <AssetWindowPresentation staging={staging}/></>));
  return {host, root, staging};
}
async function prepare(m: Awaited<ReturnType<typeof mounted>>, contents: AssetWindowContents,
  current = () => true, canReveal = () => true) {
  const abort = new AbortController(); let pending!: Promise<ReadyNativeAssetWindow | undefined>;
  await act(async () => {pending = m.staging.stage(contents, abort.signal, current, canReveal);});
  return {abort, pending};
}
function visible(m: Awaited<ReturnType<typeof mounted>>) {
  return m.host.querySelector<HTMLDivElement>('[aria-label="Saved Asset view shown by automation"]:not([hidden])');
}
for (const kind of ["catalog", "user-library", "studio-draft", "derived-draft", "composition-plan", "setup", "validation"] as const) {
  test(`renders the original saved ${kind} view and preserves manual work on reveal and retirement`, async () => {
    const f = await createAssetWindowContentsFixture(), target = f.targets.find(value => value.kind === kind)!;
    const contents = await f.owner.execute(target, f.authority); assert.ok(contents);
    const reads = f.state.reads.slice(), m = await mounted();
    const manual = m.host.querySelector<HTMLInputElement>('[aria-label="Unfinished manual note"]')!;
    manual.value = `Unfinished ${kind} work`; const manualParent = manual.parentElement!; manualParent.scrollTop = 47;
    const p = await prepare(m, contents), ready = await p.pending; assert.ok(ready);
    assert.equal(visible(m), null);
    const staged = m.host.querySelector<HTMLDivElement>('[aria-label="Saved Asset view shown by automation"]')!;
    assert.ok(staged.hidden); assert.ok(staged.hasAttribute("inert"));
    assert.equal(manual.isConnected, true);
    await act(async () => {flushSync(() => assert.equal(ready.reveal(), true));});
    assert.equal(ready.isVisible(), true); const view = visible(m)!; assert.equal(view, staged);
    if (kind === "catalog" || kind === "user-library") {
      assert.match(view.textContent!, /Base Tool/); assert.match(view.textContent!, /Read.only/);
      assert.equal(view.querySelector("iframe"), null); assert.equal(view.querySelector('[aria-label="Live asset preview"]'), null);
      assert.equal([...view.querySelectorAll("button")].some(button => button.textContent?.includes("Load validation")), false);
    } else if (kind === "studio-draft") {
      assert.match(view.textContent!, /Read-only saved asset/);
      assert.ok([...view.querySelectorAll<HTMLInputElement>("input")].some(input => input.value === "Saved report"));
      assert.ok(view.querySelector(".asset-studio"));
      const values = [...view.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input,textarea")].map(input => input.value).join("\n");
      assert.match(values, /January/); assert.match(values, /original saved report/);
      assert.ok([...view.querySelectorAll<HTMLInputElement>("fieldset input,fieldset textarea,fieldset select")].every(input => input.matches(":disabled")));
    } else if (kind === "derived-draft") {
      assert.ok(view.querySelector(".asset-customizer")); assert.match(view.textContent!, /Saved customization/);
      assert.match(view.textContent! + [...view.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input,textarea")].map(input => input.value).join("\n"), /Actual saved label/);
    } else {
      assert.match(view.textContent!, /Weekly report/); assert.match(view.textContent!, /node.window-0/);
      assert.match(view.textContent!, /data-source/); assert.match(view.textContent!, /processor/); assert.match(view.textContent!, /output/);
      assert.equal(view.querySelectorAll('[aria-label="Selected assets"] > ul > li').length, 3);
      assert.match(view.textContent!, /Execution readiness has not been checked/);
      if (kind === "setup") assert.match(view.textContent!, /Required capabilities/);
      if (kind === "validation") assert.ok(view.querySelector('[aria-label="Planning validation"]'));
    }
    assert.deepEqual(f.state.reads, reads); assert.equal(f.state.writes, 0);
    assert.equal(m.host.querySelector('[aria-label="Unfinished manual note"]'), manual);
    assert.equal(manual.value, `Unfinished ${kind} work`); assert.equal(manualParent.scrollTop, 47);
    await act(async () => m.staging.clear());
    assert.equal(visible(m), null); assert.equal(staged.isConnected, false);
    assert.equal(manual.value, `Unfinished ${kind} work`); assert.equal(manualParent.scrollTop, 47);
  });
}
for (const mismatch of ["kind", "workspace", "revision", "effects", "plan-time", "preview-plan", "preview-workspace"] as const) {
  test(`refuses mismatched ${mismatch} before native readiness`, async () => {
    const f = await createAssetWindowContentsFixture();
    const target = f.targets.find(value => value.kind === (mismatch.startsWith("preview") ? "validation" : mismatch === "plan-time" ? "composition-plan" : "studio-draft"))!;
    const contents = structuredClone((await f.owner.execute(target, f.authority))!);
    if (mismatch === "kind") Reflect.set(contents, "target", f.targets[0]);
    if (mismatch === "workspace") Reflect.set(contents, "workspaceId", "workspace.foreign");
    if (mismatch === "revision" && contents.target.kind === "studio-draft") Reflect.set(contents.target, "expectedRevision", 9);
    if (mismatch === "effects") Reflect.set(contents, "effects", "writes");
    if (mismatch === "plan-time" && contents.target.kind === "composition-plan") Reflect.set(contents.target, "planUpdatedAt", "2026-11-01T00:00:00.000Z");
    if ((contents.kind === "setup" || contents.kind === "validation") && mismatch === "preview-plan") Reflect.set(contents.preview.sourcePlan!, "planId", "plan.foreign");
    if ((contents.kind === "setup" || contents.kind === "validation") && mismatch === "preview-workspace") Reflect.set(contents.preview, "workspaceId", "workspace.foreign");
    const m = await mounted(), p = await prepare(m, contents);
    assert.equal(await p.pending, undefined); assert.equal(visible(m), null); assert.deepEqual(m.staging.getSnapshot(), {});
    assert.equal(f.state.writes, 0);
  });
}
test("retired preparation and denied final navigation cannot displace a visible native view", async () => {
  const f = await createAssetWindowContentsFixture(), m = await mounted();
  const definition = (await f.owner.execute(f.targets[0], f.authority))!, plan = (await f.owner.execute(f.targets[4], f.authority))!;
  const first = await prepare(m, definition), firstReady = (await first.pending)!;
  await act(async () => {flushSync(() => firstReady.reveal());});
  const original = visible(m), replacement = await prepare(m, plan, () => true, () => false), failed = (await replacement.pending)!;
  assert.equal(m.host.querySelectorAll('[aria-label="Saved Asset view shown by automation"]').length, 2);
  await act(async () => {flushSync(() => assert.equal(failed.reveal(), false));});
  assert.equal(visible(m), original); assert.equal(firstReady.isVisible(), true);
  const cancelled = await prepare(m, plan), ready = (await cancelled.pending)!;
  await act(async () => cancelled.abort.abort());
  assert.equal(ready.reveal(), false); assert.equal(visible(m), original);
  await act(async () => m.staging.clear()); assert.equal(visible(m), null);
});
test("literal saved source is inert and survives the staging copy without execution", async () => {
  const f = await createAssetWindowContentsFixture(), contents = structuredClone((await f.owner.execute(f.targets[2], f.authority))!);
  assert.equal(contents.kind, "studio-draft"); if (contents.kind !== "studio-draft") assert.fail();
  const literal = '<script>globalThis.privateAssetExecuted=true</script><img src="x" onerror="alert(1)">';
  Reflect.set(contents.view.resources[0], "content", literal);
  const m = await mounted(), p = await prepare(m, contents), ready = await p.pending; assert.ok(ready);
  await act(async () => {flushSync(() => ready.reveal());});
  assert.equal(ready.isVisible(), true); const view = visible(m)!;
  assert.equal(view.querySelectorAll("script,img,iframe").length, 0);
  assert.ok([...view.querySelectorAll<HTMLTextAreaElement>("textarea")].some(input => input.value === literal));
  assert.equal(Reflect.get(globalThis, "privateAssetExecuted"), undefined);
});
