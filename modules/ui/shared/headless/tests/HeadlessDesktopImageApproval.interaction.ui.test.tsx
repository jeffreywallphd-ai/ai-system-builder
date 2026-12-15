// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {act} from "react";
import {createRoot} from "react-dom/client";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, type DesktopPlanApprovalDecision,
  type DesktopPlanApprovalSelection} from "../../../../contracts/headless";
import {HeadlessPlanApprovals} from "../../../../../apps/desktop/src/renderer/features/settings/components/HeadlessPlanApprovals";
import {registerDesktopHeadlessPlanApprovalIpc} from "../../../../../apps/desktop/src/main/desktopHeadlessPlanApprovalIpc";
import {createDesktopPreloadApi} from "../../../../../apps/desktop/src/preload/exposedApi";
import {AssistantTaskList} from "../../assistant/AssistantTaskList";
import {readAssistantOwnedTask, type AssistantOwnedTask} from "../../../../contracts/frontier-assistant";

// Actual Desktop renderer/client mapping, preload, main codecs and shared dialog.
// Only the approval repository and trusted-window resolver are controlled here;
// this test grants no original host, native process or installed engine proof.
for (const operation of ["models.generate-image", "models.import-images"] as const)
for (const surface of ["popup", "chat"] as const) for (const mode of ["whole-plan", "each-change"] as const)
test(`Desktop image UI/IPC ${operation}/${surface}/${mode} preserves exact approval identity`, async () => {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.desktop-image-ui"), updatedAt = "2026-11-27T00:00:00.000Z";
  const step = operation === "models.generate-image" ? {operation, name: "Synthetic image", idempotencyKey: randomUUID(),
    model: {modelRecordId: "model.synthetic-image", updatedAt},
    checkpointReference: {workspaceId, modelRecordId: "model.synthetic-image", updatedAt, fileName: "image.safetensors", byteLength: 1024, sha256: "a".repeat(64)},
    promptDigest: "sha256:" + "b".repeat(64), settings: {width: 64, height: 128, steps: 1, cfg: 1, seed: 0,
      numImages: 1, sampler: "euler", scheduler: "normal", denoise: 1}}
    : {operation, name: "Synthetic saved image", idempotencyKey: randomUUID(), taskId: randomUUID(), reviewDigest: "sha256:" + "b".repeat(64),
      images: [{index: 0, mediaType: "image/png", width: 64, height: 128, byteLength: 1024, sha256: "a".repeat(64)}]};
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: [step]}, host,
    {allowLocalFileSave: false, allowModelImageGeneration: true, allowModelImageImport: true}); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"),
    selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const state = {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt: Date.now() + 60_000, status: "pending" as const};
  let live = true, opened = 0;
  const decisions: {selection: DesktopPlanApprovalSelection; request: Omit<DesktopPlanApprovalDecision, "selection" | "viewId"> & {fingerprint: string}; channel: string}[] = [];
  const service = {
    async list(actual: unknown, current: () => boolean) {assert.equal(actual, workspaceId); assert.equal(current(), true);
      return {ok: true, requests: [{...selection, expiresAt: state.expiresAt}]};},
    async open(actual: unknown, caller: any) {assert.deepEqual(actual, selection); assert.equal(caller.isCurrent(), true); opened++;
      return {ok: true, snapshot: {preview: parsed.preview, state}};},
    async decide(actual: DesktopPlanApprovalSelection, request: any, caller: any) {
      assert.deepEqual(actual, selection); assert.equal(caller.isCurrent(), true); decisions.push({selection: actual, request, channel: caller.channel});
      return {ok: true, state: {...state, revision: 2, approvedSteps: 1, status: "approved", mode}};
    },
  };
  const handlers = new Map<string, (event: unknown, payload: any) => any>(), key = {};
  registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as any);}},
    getApprovals: () => service as never, resolveWindow: () => live ? {key, isUsable: () => live} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {const handler = handlers.get(channel); assert.ok(handler); return handler({}, payload);}}});
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true});
  Object.assign(dom.window, {desktopApi: api});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const original = Object.fromEntries(Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const root = createRoot(dom.window.document.getElementById("app")!);
  const button = (label: string, exact = true) => {
    const match = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(value => exact
      ? value.textContent?.trim() === label : value.textContent?.trim().startsWith(label));
    assert.ok(match, label); return match;
  };
  try {
    await act(async () => root.render(<HeadlessPlanApprovals workspaceId={workspaceId} workspaceName="Image workspace"/>));
    await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
    await act(async () => button("Review request " + fingerprint.slice(0, 8), false).click());
    assert.ok(opened >= 1);
    assert.deepEqual(decisions, [], "Opening or refreshing never grants permission.");
    const changes = dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent ?? "";
    const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent ?? "";
    assert.ok(changes.includes("a".repeat(64))); assert.ok(changes.includes("sha256:" + "b".repeat(64)));
    if (operation === "models.generate-image") {
      assert.match(changes, /model\.synthetic-image/); assert.match(changes, /image\.safetensors/);
      assert.match(permissions, /Adding an image to Assets needs separate approval/);
    } else {
      assert.match(changes, /Image 1: 64 × 128 pixels/); assert.match(permissions, /Create new image records/);
    }
    const radio = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(value => value.parentElement?.textContent?.includes(
      mode === "whole-plan" ? "Approve all listed changes" : "Approve each change separately")); assert.ok(radio);
    await act(async () => radio.click());
    await act(async () => button(mode === "whole-plan" ? "Approve all changes" : "Approve change 1").click());
    assert.deepEqual(decisions, [{selection, request: {fingerprint, expectedRevision: 1,
      decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}},
      channel: surface === "popup" ? "app-popup" : "authenticated-chat"}]);
    const publishedViews = opened; live = false;
    assert.equal(await api.openHeadlessPlanApproval(selection), undefined);
    assert.equal(await api.openHeadlessPlanChat(selection), undefined);
    assert.equal(opened, publishedViews);
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
    }
    dom.window.close();
  }
});

test("the existing assistant task view shows image progress and sends only original task controls", async () => {
  const task = readAssistantOwnedTask({id: randomUUID(), revision: 2, family: "model-image", state: "running", percent: 25,
    sourceStatus: "current", canStop: true, stopState: "not-requested", settlement: "not-confirmed", retry: "unavailable",
    review: null, plan: {fingerprint: "a".repeat(64), step: 1}}); assert.ok(task);
  const dom = new JSDOM("<body><div id='image-task'></div></body>", {pretendToBeVisual: true});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const original = Object.fromEntries(Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const root = createRoot(dom.window.document.getElementById("image-task")!), controls: {task: AssistantOwnedTask; action: string}[] = [];
  const render = async (value: AssistantOwnedTask) => act(async () => root.render(<AssistantTaskList tasks={[value]} retryDisabled={false}
    onControl={(task, action) => {controls.push({task, action});}} onPrepareRetry={() => assert.fail("Image result cannot authorize retry.")}/>));
  try {
    await render(task);
    const article = dom.window.document.querySelector('[aria-label="Image generation 1"]'); assert.ok(article);
    assert.equal(article.querySelector("progress")?.value, 25); assert.match(article.textContent ?? "", /Waiting for the app to confirm/);
    const check = article.querySelector<HTMLButtonElement>('[aria-label="Check Image generation 1 status"]'),
      stop = article.querySelector<HTMLButtonElement>('[aria-label="Stop Image generation 1"]'); assert.ok(check); assert.ok(stop);
    await act(async () => {check.click(); stop.click();});
    assert.deepEqual(controls, [{task, action: "read"}, {task, action: "stop"}]);
    const reviewed = readAssistantOwnedTask({...task, revision: 3, state: "review-required", percent: 100, canStop: false, settlement: "confirmed",
      review: {verification: "current-observation", facts: [{label: "files", value: 1}, {label: "bytes", value: 123}]}}); assert.ok(reviewed);
    await render(reviewed);
    assert.match(dom.window.document.body.textContent ?? "", /Current task observation\. This does not approve using the result/);
    assert.equal(dom.window.document.querySelector('[aria-label="Stop Image generation 1"]'), null);
    assert.equal(dom.window.document.querySelector('[aria-label="Prepare retry for Image generation 1"]'), null);
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
    }
    dom.window.close();
  }
});
