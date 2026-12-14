// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {act} from "react";
import {createRoot} from "react-dom/client";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  type DesktopPlanApprovalDecision} from "../../../../contracts/headless";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient} from "../HeadlessPlanApprovalDialog";

for (const surface of ["popup", "chat"] as const) for (const mode of ["whole-plan", "each-change"] as const)
test(`image approval ${surface}/${mode} shows exact local effects and uses the original decision`, async () => {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.image-ui"), at = "2026-11-27T00:00:00.000Z";
  const step = {operation: "models.generate-image", idempotencyKey: randomUUID(), name: "Product illustration",
    model: {modelRecordId: "model.synthetic-image", updatedAt: at},
    checkpointReference: {workspaceId, modelRecordId: "model.synthetic-image", updatedAt: at,
      fileName: "image.safetensors", byteLength: 1024, sha256: "a".repeat(64)},
    promptDigest: "sha256:" + "b".repeat(64), negativePromptDigest: "sha256:" + "c".repeat(64),
    settings: {width: 512, height: 256, steps: 20, cfg: 7, seed: 42, numImages: 2, sampler: "euler", scheduler: "normal", denoise: 1}};
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId,
    steps: [step, {...step, idempotencyKey: randomUUID(), name: "Alternative illustration"}]}, host,
    {allowLocalFileSave: false, allowModelImageGeneration: true}); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const selection = {workspaceId, fingerprint, registeredClientId: randomUUID()}, viewId = randomUUID();
  const state = {fingerprint, revision: 1, stepCount: 2, approvedSteps: 0, expiresAt: Date.now() + 60000, status: "pending" as const};
  const view = readDesktopPlanApprovalView({selection, viewId, preview: parsed.preview, state}, selection,
    {allowLocalFileSave: false, allowModelImageGeneration: true}); assert.ok(view);
  const decisions: DesktopPlanApprovalDecision[] = [];
  const client: HeadlessPlanApprovalClient = {
    async list(workspace) {assert.equal(workspace, workspaceId); return [{...selection, expiresAt: state.expiresAt}];},
    async open(target) {assert.deepEqual(target, selection); return view;},
    async decide(decision) {decisions.push(decision); return {...state, revision: 2, approvedSteps: mode === "whole-plan" ? 2 : 1,
      status: mode === "whole-plan" ? "approved" : "pending", mode};},
    async dismiss() {},
  };
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const original = Object.fromEntries(Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const root = createRoot(dom.window.document.getElementById("app")!);
  const button = (label: string, exact = true) => {
    const result = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(value =>
      exact ? value.textContent?.trim() === label : value.textContent?.trim().startsWith(label));
    assert.ok(result, label); return result;
  };
  try {
    await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Image workspace" client={client} surface={surface} />));
    await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
    await act(async () => button("Review request " + fingerprint.slice(0, 8), false).click());
    const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent ?? "";
    const changes = dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent ?? "";
    assert.match(permissions, /one model task at a time/); assert.match(permissions, /Adding an image to Assets needs separate approval/);
    assert.match(permissions, /does not confirm those checks or reserve memory/); assert.match(permissions, /text is not stored in this plan/);
    assert.match(changes, /Generate local images: Product illustration/); assert.match(changes, /Alternative illustration/);
    assert.match(changes, /model\.synthetic-image/); assert.match(changes, /image\.safetensors/);
    assert.match(changes, new RegExp("a".repeat(64))); assert.match(changes, new RegExp("sha256:" + "b".repeat(64)));
    assert.match(changes, new RegExp("sha256:" + "c".repeat(64)));
    assert.match(changes, /512 × 256 pixels/); assert.match(changes, /Maximum images: 2\. Steps per image: 20/);
    assert.match(changes, /Prompt guidance: 7\. Seed: 42/); assert.match(changes, /Sampler: euler\. Scheduler: normal/);
    assert.doesNotMatch(changes, /localPath|Synthetic private prompt|native custody/);
    const radio = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
      .find(value => value.parentElement?.textContent?.includes(mode === "whole-plan" ? "Approve all listed changes" : "Approve each change separately"));
    assert.ok(radio); await act(async () => radio.click());
    await act(async () => button(mode === "whole-plan" ? "Approve all changes" : "Approve change 1").click());
    assert.deepEqual(decisions, [{selection, viewId, expectedRevision: 1,
      decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}}]);
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
    }
    dom.window.close();
  }
});
