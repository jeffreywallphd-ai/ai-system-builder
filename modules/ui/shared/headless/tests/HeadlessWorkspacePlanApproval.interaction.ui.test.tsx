import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {test} from "node:test";
// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import {act} from "react";
import {createRoot} from "react-dom/client";

import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  type DesktopPlanApprovalDecision, type DesktopPlanApprovalSelection} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient} from "../HeadlessPlanApprovalDialog";

test("Workspace review shows the exact action and permissions before sending an approval", async () => {
  const host = randomUUID(), workspaceId = createWorkspaceId("workspace.current"), expiresAt = Date.now() + 60000;
  assert.ok(isHeadlessHostIncarnationId(host));
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  try {
    for (const surface of ["popup", "chat"] as const) {
      const action = surface === "popup" ? {kind: "create", displayName: "Research", includeSystemFoundationAssets: true,
        foundation: {packId: "system.foundation", packVersion: "3.0.0"}} : {kind: "select", targetWorkspaceId: "workspace.next", foundation: null};
      const caps = {allowLocalFileSave: false, allowWorkspaceActions: true};
      const parsed: ReturnType<typeof parseHeadlessBuildPlanProposal> = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId,
        steps: [{operation: "workspaces.apply-action", idempotencyKey: randomUUID(), ...action}]}, host, caps);
      assert.ok(parsed.ok);
      const fingerprint: string = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
      const selection: DesktopPlanApprovalSelection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
      const view = readDesktopPlanApprovalView({selection, viewId: randomUUID(), preview: parsed.preview,
        state: {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt, status: "pending"}}, selection, caps);
      assert.ok(view);
      const decisions: DesktopPlanApprovalDecision[] = [];
      const client: HeadlessPlanApprovalClient = {async list() {return [{...selection, expiresAt}];}, async open() {return view;},
        async dismiss() {}, async decide(value) {decisions.push(value); return undefined;}};
      const root = createRoot(dom.window.document.getElementById("app")!);
      const click = async (label: string) => {
        const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim().startsWith(label));
        assert.ok(button, label);
        await act(async () => button.click());
      };
      try {
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Current workspace" client={client} surface={surface}/>));
        await click(surface === "popup" ? "Review plan requests" : "Open plan approval chat");
        await click("Review request " + fingerprint.slice(0, 8));
        assert.deepEqual(decisions, []);
        const permissions = document.querySelector('[aria-label="Required workspace permissions"]');
        assert.match(permissions?.textContent ?? "", /Read the workspace scope and verify access/);
        if (surface === "popup") {
          const dialog = document.querySelector('[role="dialog"]');
          assert.ok(dialog);
          assert.match(dialog.textContent ?? "", /Create workspace Research.*System Foundation assets included, version 3\.0\.0.*separate selection/);
          assert.match(permissions?.textContent ?? "", /Create the named workspace/);
        } else {
          assert.match(document.body.textContent ?? "", /Select a workspace.*Workspace ID workspace\.next/);
          assert.match(permissions?.textContent ?? "", /Save the selected workspace/);
        }
        await click("Approve change 1");
        assert.deepEqual(decisions, [{selection, viewId: view.viewId, expectedRevision: 1,
          decision: {kind: "approve", mode: "each-change", step: 1}}]);
      } finally {await act(async () => root.unmount());}
    }
  } finally {
    dom.window.close();
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  }
});
