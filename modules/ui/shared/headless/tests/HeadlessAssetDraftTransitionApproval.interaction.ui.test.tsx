// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {act} from "react";
import {createRoot} from "react-dom/client";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  readManagedBrowserPlanApprovalValue, type DesktopPlanApprovalDecision, type DesktopPlanApprovalSelection,
  type DesktopPlanApprovalView, type HeadlessAssetDraftTransition} from "../../../../contracts/headless";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient} from "../HeadlessPlanApprovalDialog";

test("review and publication permissions are distinct and visible in both approval surfaces and modes", async () => {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.draft-consent"), caps = {allowLocalFileSave: false, allowAssetDraftTransitions: true};
  const changes: readonly HeadlessAssetDraftTransition[] = [
    {kind: "review-studio", draftId: "studio.review", expectedRevision: 1},
    {kind: "publish-studio", draftId: "studio.publish", expectedRevision: 2},
    {kind: "review-derived", customizationId: "customization.review", expectedRevision: 3},
    {kind: "publish-derived", customizationId: "customization.publish", expectedRevision: 4},
  ];
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: changes.map(change => ({
    operation: "assets.transition-draft", idempotencyKey: randomUUID(), sourceFingerprint: `sha256:${"a".repeat(64)}`, change}))}, host, caps);
  assert.ok(parsed.ok, JSON.stringify(parsed));
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), expiresAt = Date.now() + 60_000;
  const selection: DesktopPlanApprovalSelection = {workspaceId, fingerprint, registeredClientId: randomUUID()}, viewId = randomUUID();
  const state: DesktopPlanApprovalView["state"] = {fingerprint, revision: 1, stepCount: 4, approvedSteps: 0, expiresAt, status: "pending"};
  const packet: DesktopPlanApprovalView = {selection, viewId, preview: parsed.preview, state};
  assert.equal(readDesktopPlanApprovalView(packet, selection), undefined, "Old flags must not admit draft approval.");
  const view = readDesktopPlanApprovalView(packet, selection, caps); assert.ok(view);
  assert.deepEqual(readManagedBrowserPlanApprovalValue({operation: "open", selection,
    document: {hostIncarnationId: host, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}}, packet, caps), view);
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  try {
    for (const surface of ["popup", "chat"] as const) for (const mode of ["each-change", "whole-plan"] as const) {
      const decisions: DesktopPlanApprovalDecision[] = [];
      const client: HeadlessPlanApprovalClient = {async list() {return [{...selection, expiresAt}];}, async open() {return view;}, async dismiss() {},
        async decide(decision) {decisions.push(decision); return {...state, revision: 2, mode,
          approvedSteps: mode === "whole-plan" ? 4 : 1, status: mode === "whole-plan" ? "approved" : "pending"};}};
      const root = createRoot(dom.window.document.getElementById("app")!);
      const button = (label: string, prefix = false) => {
        const found = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(item => prefix
          ? item.textContent?.trim().startsWith(label) : item.textContent?.trim() === label);
        assert.ok(found, "Missing action: " + label); return found;
      };
      try {
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Draft workspace" client={client} surface={surface} />));
        await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
        await act(async () => button("Review request " + fingerprint.slice(0, 8), true).click());
        const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent ?? "";
        for (const expected of [/Read the selected saved asset drafts and base assets/, /listed review or publication actions/,
          /fixed review copy/, /does not publish the asset/, /successful saved review and its own exact approval/,
          /exact saved source before each new change/, /Keep original source files and overlays/,
          /No User Library entry, code trust, installation, activation or execution is granted/,
          /No outside service calls or provider charges/]) assert.match(permissions, expected);
        const rendered = dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent ?? "";
        for (const expected of ["Review a saved asset draft", "Publish a reviewed asset definition", "studio.review", "studio.publish",
          "customization.review", "customization.publish", "Saved revision: 1", "Saved revision: 2", "Saved revision: 3", "Saved revision: 4",
          "does not admit code or run the asset"]) assert.ok(rendered.includes(expected), expected);
        assert.equal(dom.window.document.querySelectorAll("img,script").length, 0, "Proposed content must remain inert text.");
        assert.equal(dom.window.document.querySelectorAll('[aria-label="Requested changes"] > li').length, 4);
        assert.equal(decisions.length, 0, "Viewing a request grants no approval.");
        if (mode === "whole-plan") await act(async () => {
          const radio = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(item => item.parentElement?.textContent?.includes("Approve all listed changes"));
          assert.ok(radio); radio.click();
        });
        await act(async () => button(mode === "whole-plan" ? "Approve all changes" : "Approve change 1").click());
        assert.equal(decisions.length, 1); assert.equal(decisions[0].viewId, viewId); assert.equal(decisions[0].expectedRevision, 1);
        assert.deepEqual(decisions[0].decision, mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1});
      } finally {await act(async () => root.unmount());}
    }
  } finally {
    for (const [key, descriptor] of Object.entries(originals)) {if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key);}
    dom.window.close();
  }
});
