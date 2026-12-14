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

for (const surface of ["popup", "chat"] as const) for (const mode of ["whole-plan", "each-change"] as const) {
  test(`image import ${surface}/${mode} shows selected images and submits the original approval decision`, async () => {
    const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
    const workspaceId = createWorkspaceId("workspace.image-import-ui"), caps = {allowLocalFileSave: false, allowModelImageImport: true};
    const step = {operation: "models.import-images", idempotencyKey: randomUUID(), name: "Product images", taskId: randomUUID(),
      reviewDigest: "sha256:" + "b".repeat(64), images: [{index: 0, mediaType: "image/png", width: 64, height: 128, byteLength: 1234, sha256: "a".repeat(64)},
        {index: 2, mediaType: "image/png", width: 256, height: 512, byteLength: 4321, sha256: "c".repeat(64)}]};
    const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: [step]}, host, caps); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const selection = {workspaceId, fingerprint, registeredClientId: randomUUID()}, viewId = randomUUID();
    const state = {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt: Date.now() + 60000, status: "pending" as const};
    const view = readDesktopPlanApprovalView({selection, viewId, preview: parsed.preview, state}, selection, caps); assert.ok(view);
    const decisions: DesktopPlanApprovalDecision[] = [];
    const client: HeadlessPlanApprovalClient = {
      async list(workspace) {assert.equal(workspace, workspaceId); return [{...selection, expiresAt: state.expiresAt}];},
      async open(actual) {assert.deepEqual(actual, selection); return view;},
      async decide(decision) {decisions.push(decision); return {...state, revision: 2, approvedSteps: 1, status: "approved", mode};},
      async dismiss() {},
    };
    const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true});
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
      await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Import workspace" client={client} surface={surface} />));
      await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
      await act(async () => button("Review request " + fingerprint.slice(0, 8), false).click());
      const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent ?? "";
      const changes = dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent ?? "";
      const images = dom.window.document.querySelector('[aria-label="Images selected for import"]'); assert.ok(images);
      assert.equal(images.querySelectorAll("li").length, 2);
      assert.match(permissions, /Create new image records and keep the generated source files/);
      assert.match(permissions, /changed selection needs a new approval/);
      assert.match(permissions, /do not run a model, download anything, send files to an outside service or control a window/);
      assert.match(changes, /Add reviewed images to Assets: Product images/);
      assert.match(changes, /Image 1: 64 × 128 pixels/); assert.match(changes, /Image 3: 256 × 512 pixels/);
      assert.match(changes, /1,234 bytes/); assert.match(changes, /4,321 bytes/);
      for (const digest of [step.reviewDigest, ...step.images.map(image => image.sha256)]) assert.ok(changes.includes(digest));
      assert.ok(changes.includes(step.taskId)); assert.match(changes, /Existing images are not replaced/);
      assert.doesNotMatch(changes, /fileName|localPath|storageKey|Synthetic private prompt|native custody/);
      const choice = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
        .find(value => value.parentElement?.textContent?.includes(mode === "whole-plan" ? "Approve all listed changes" : "Approve each change separately"));
      assert.ok(choice); await act(async () => choice.click());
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
}
