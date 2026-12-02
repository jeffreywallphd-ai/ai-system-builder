// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {act} from "react";
import {createRoot} from "react-dom/client";
import type {DesktopPlanApprovalDecision} from "../../../../contracts/headless";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient} from "../HeadlessPlanApprovalDialog";
import {publicSystemDesignFixture} from "../../../../hosts/shared/composition/tests/headless-system-design-public-save.fixture";
import {formDesignEdits} from "../../../../hosts/shared/composition/tests/headless-form-design.fixture";

test("Form consent renders exact routes and mapped fields in both original channels and approval modes", async t => {
  const f = await publicSystemDesignFixture(t, "Desktop"), p = await f.propose(await formDesignEdits(f)); assert.ok(p.submitted.ok);
  const expiresAt = Date.now() + 60_000, viewId = randomUUID(), state = {fingerprint: p.selection.fingerprint, revision: 1,
    stepCount: 1, approvedSteps: 0, expiresAt, status: "pending" as const};
  const view = {selection: p.selection, viewId, preview: p.parsed.preview, state};
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  try {
    for (const surface of ["popup", "chat"] as const) for (const mode of ["whole-plan", "each-change"] as const) {
      const decisions: DesktopPlanApprovalDecision[] = [], root = createRoot(dom.window.document.getElementById("app")!);
      const client: HeadlessPlanApprovalClient = {async list() {return [{...p.selection, expiresAt}];}, async open() {return view;}, async dismiss() {},
        async decide(decision) {decisions.push(decision); return {...state, revision: 2, approvedSteps: 1, status: "approved", mode};}};
      const button = (name: string, prefix = false) => {
        const value = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(row => prefix ? row.textContent?.trim().startsWith(name) : row.textContent?.trim() === name);
        assert.ok(value, name); return value;
      };
      try {
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={f.scope.workspaceId} workspaceName="Equipment requests" client={client} surface={surface} />));
        await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
        await act(async () => button("Review request " + p.selection.fingerprint.slice(0, 8), true).click());
        const content = dom.window.document.querySelector('[aria-label="System design edits"]')?.textContent ?? "";
        for (const text of ["Add supporting data or action asset", "request.quantity-record", "Set route from form page request.intro", "less-than",
          "Use as the default route", "request.details", "Answer request.count", "record field quantity", "Save these settings only"])
          assert.ok(content.includes(text), text);
        assert.equal(decisions.length, 0); assert.equal(dom.window.document.querySelectorAll("img,script").length, 0);
        if (mode === "whole-plan") await act(async () => {
          const radio = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(row => row.parentElement?.textContent?.includes("Approve all listed changes")); assert.ok(radio); radio.click();
        });
        await act(async () => button(mode === "whole-plan" ? "Approve all changes" : "Approve change 1").click());
        assert.equal(decisions.length, 1); assert.deepEqual(decisions[0]!.decision, mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1});
        assert.equal(decisions[0]!.viewId, viewId);
      } finally {await act(async () => root.unmount());}
    }
  } finally {
    for (const [key, descriptor] of Object.entries(originals)) {if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key);}
    dom.window.close();
  }
});
