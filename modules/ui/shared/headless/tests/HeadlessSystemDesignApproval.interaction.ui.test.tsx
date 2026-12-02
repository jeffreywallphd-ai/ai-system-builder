// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {act} from "react";
import {createRoot} from "react-dom/client";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  type DesktopPlanApprovalDecision, type DesktopPlanApprovalSelection, type DesktopPlanApprovalView} from "../../../../contracts/headless";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient} from "../HeadlessPlanApprovalDialog";

test("System design approval shows exact edits, resource permissions and child removal in both surfaces and modes", async () => {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.design-consent"), caps = {allowLocalFileSave: false, allowSystemDesignChanges: true};
  const label = "Team form <img src=x onerror=alert(1)>";
  const step = {operation: "systems.apply-edits", idempotencyKey: randomUUID(), systemId: "system.form", baseRecordRevision: 2,
    baseRevisionId: "system.form.r2", previewDigest: "a".repeat(64), requiredScopes: ["workspace:read", "asset:read", "asset:write", "model:read", "artifact:read"],
    edits: [{kind: "add", instanceId: "node.new", definitionId: "builtin.ui.container", version: "3.0.0", configuration: {label}, parentInstanceId: "page.first", slotId: "content", order: 0},
      {kind: "configure", instanceId: "node.saved", values: {label: "Reviewed form"}},
      {kind: "connect", bindingId: "binding.event", bindingKind: "event", sourceInstanceId: "node.source", sourcePortId: "changed", targetInstanceId: "node.target", targetPortId: "receive"},
      {kind: "move", instanceId: "node.move", parentInstanceId: "node.new", slotId: "content", order: 0},
      {kind: "remove", instanceId: "node.remove"},
      {kind: "select-model", instanceId: "node.composer", modelRecordId: "model.synthetic"},
      {kind: "connect-conversation", bindingId: "binding.history", composerInstanceId: "node.composer", historyInstanceId: "node.history"}],
    summary: {editCount: 7, addCount: 1, configureCount: 2, connectCount: 2, moveCount: 1, removeCount: 1,
      removedInstanceCount: 3, removedBindingCount: 2, validation: "valid-with-warnings"}};
  const other = {...step, idempotencyKey: randomUUID(), systemId: "system.report", baseRevisionId: "system.report.r2"};
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: [step, other]}, host, caps); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), expiresAt = Date.now() + 60_000;
  const selection: DesktopPlanApprovalSelection = {workspaceId, fingerprint, registeredClientId: randomUUID()}, viewId = randomUUID();
  const state: DesktopPlanApprovalView["state"] = {fingerprint, revision: 1, stepCount: 2, approvedSteps: 0, expiresAt, status: "pending"};
  const packet = {selection, viewId, preview: parsed.preview, state};
  assert.equal(readDesktopPlanApprovalView(packet, selection), undefined);
  const view = readDesktopPlanApprovalView(packet, selection, caps); assert.ok(view);
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  try {
    for (const surface of ["popup", "chat"] as const) for (const mode of ["each-change", "whole-plan"] as const) {
      const decisions: DesktopPlanApprovalDecision[] = [];
      let currentView = view;
      const client: HeadlessPlanApprovalClient = {async list() {return [{...selection, expiresAt}];}, async open() {return currentView;}, async dismiss() {},
        async decide(decision) {decisions.push(decision); const next: DesktopPlanApprovalView["state"] = {...state, revision: 2, mode,
          approvedSteps: mode === "whole-plan" ? 2 : 1, status: mode === "whole-plan" ? "approved" : "pending"};
          currentView = {...view, viewId: randomUUID(), state: next}; return next;}};
      const root = createRoot(dom.window.document.getElementById("app")!);
      const button = (text: string, prefix = false) => {
        const found = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(item => prefix
          ? item.textContent?.trim().startsWith(text) : item.textContent?.trim() === text);
        assert.ok(found, "Missing action: " + text); return found;
      };
      try {
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Design workspace" client={client} surface={surface} />));
        await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
        await act(async () => button("Review request " + fingerprint.slice(0, 8), true).click());
        const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent ?? "";
        for (const expected of [/Read the selected saved system and asset definitions/, /one saved revision/, /permissions again before saving/,
          /Read the selected Model records/, /No model is loaded, trained or run/, /Data and Context references/, /Do not return file contents/,
          /child assets and connected bindings/, /separate permission/, /No outside service calls or provider charges/]) assert.match(permissions, expected);
        const edits = dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent ?? "";
        for (const expected of ["system.form", "system.report", "system.form.r2", "Record version: 2", "7 edits", "3 assets in total", "2 connected bindings",
          "Passed with warnings", "Execution has not been checked", "node.new", "builtin.ui.container@3.0.0", label, "node.saved", "Reviewed form",
          "node.source/changed", "node.target/receive", "binding.event", "node.move", "node.remove and all its child assets",
          "Use saved model model.synthetic for conversation node.composer", "Connect conversation node.composer to saved history node.history",
          "binding.history", "Use saved messages only"])
          assert.ok(edits.includes(expected), expected);
        assert.equal(dom.window.document.querySelector("img"), null);
        if (mode === "whole-plan") {
          const radio = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(item => item.parentElement?.textContent?.includes("Approve all listed changes"));
          assert.ok(radio); await act(async () => radio.click());
        }
        await act(async () => button(mode === "whole-plan" ? "Approve all changes" : "Approve change 1").click());
        assert.equal(decisions.length, 1); assert.deepEqual(decisions[0], {selection, viewId, expectedRevision: 1,
          decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}});
        if (mode === "each-change") assert.ok(button("Approve change 2"));
      } finally {await act(async () => root.unmount());}
    }
  } finally {
    dom.window.close(); for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete (globalThis as Record<string, unknown>)[key];
    }
  }
});
