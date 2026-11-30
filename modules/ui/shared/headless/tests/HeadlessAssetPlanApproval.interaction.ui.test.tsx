// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {act} from "react";
import {createRoot} from "react-dom/client";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  readManagedBrowserPlanApprovalValue, type DesktopPlanApprovalDecision, type DesktopPlanApprovalSelection, type DesktopPlanApprovalView,
  type HeadlessAssetPlanChange} from "../../../../contracts/headless";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient} from "../HeadlessPlanApprovalDialog";

test("asset consent shows exact structure and permissions in popup/chat and both approval modes", async () => {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.asset-consent"), caps = {allowLocalFileSave: false, allowAssetPlanChanges: true};
  const allChanges: readonly HeadlessAssetPlanChange[] = [
    {kind: "build", name: "Report & review", description: "Collect, format and report", assets: [
      {projectionId: "projection.data" as never, role: "data-source", label: "Source records"},
      {projectionId: "projection.format" as never, role: "processor", label: "Formatted records"},
      {projectionId: "projection.report" as never, role: "output", label: "Report document"}], connections: [
      {sourceProjectionId: "projection.data" as never, targetProjectionId: "projection.format" as never, relationshipKind: "feeds-into"}]},
    {kind: "create", name: "New plan", description: ""},
    {kind: "rename", planId: "plan.rename" as never, name: "New name", description: "Changed description"},
    {kind: "select-projection", planId: "plan.select" as never, projectionId: "projection.input" as never, role: "input", label: "Selected input"},
    {kind: "remove-projection", planId: "plan.remove" as never, projectionId: "projection.remove" as never},
    {kind: "set-role", planId: "plan.role" as never, nodeId: "node.role" as never, role: "supporting-asset"},
    {kind: "connect", planId: "plan.connect" as never, sourceNodeId: "node.source" as never, targetNodeId: "node.output" as never, relationshipKind: "feeds-into"},
    {kind: "disconnect", planId: "plan.disconnect" as never, relationshipId: "edge.remove" as never},
    {kind: "validate", planId: "plan.validate" as never},
  ];
  // Keep the original eight-change plan bound while covering all nine intents.
  for (const changes of [allChanges.slice(0, 8), allChanges.slice(8)]) {
    const parsed: ReturnType<typeof parseHeadlessBuildPlanProposal> = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: changes.map(change => ({
      operation: "assets.change-plan", idempotencyKey: randomUUID(), sourceFingerprint: `sha256:${"a".repeat(64)}`, change}))}, host, caps); assert.ok(parsed.ok);
    const fingerprint: string = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), expiresAt = Date.now() + 60000;
    const selection: DesktopPlanApprovalSelection = {workspaceId, fingerprint, registeredClientId: randomUUID()}, viewId = randomUUID();
    const state: DesktopPlanApprovalView["state"] = {fingerprint, revision: 1, stepCount: changes.length, approvedSteps: 0, expiresAt, status: "pending"};
    const packet: DesktopPlanApprovalView = {selection, viewId, preview: parsed.preview, state};
    const view: DesktopPlanApprovalView | undefined = readDesktopPlanApprovalView(packet, selection, caps); assert.ok(view);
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
            approvedSteps: mode === "whole-plan" ? changes.length : 1, status: mode === "whole-plan" ? "approved" : "pending"};}};
        const root = createRoot(dom.window.document.getElementById("app")!);
        const button = (label: string, prefix = false) => {
          const found = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(item => prefix
            ? item.textContent?.trim().startsWith(label) : item.textContent?.trim() === label);
          assert.ok(found, "Missing action: " + label); return found;
        };
        try {
          await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Report workspace" client={client} surface={surface} />));
          await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
          await act(async () => button("Review request " + fingerprint.slice(0, 8), true).click());
          const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent ?? "";
          for (const expected of [/Read the selected assets/, /Save only the listed plan changes/, /Recheck your permissions and the exact source/,
            /Repeating a saved change returns its existing result/, /Validation checks the plan structure/, /Building, running, publishing and changing asset definitions need separate permission/]) assert.match(permissions, expected);
          const rendered = dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent ?? "";
          for (const expected of changes.length === 1 ? ["Validate the saved plan"] : ["Report & review", "Collect, format and report", "projection.data", "data-source", "Source records", "processor", "Report document",
            "From projection.data to projection.format", "New plan", "Empty", "Changed description", "Selected input", "Connected assets cannot be removed",
            "node.role", "supporting-asset", "From node.source to node.output", "edge.remove"]) assert.ok(rendered.includes(expected), expected);
          assert.equal(dom.window.document.querySelectorAll("img,script").length, 0);
          assert.equal(decisions.length, 0, "Inspecting a request does not approve it.");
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
  }
});
