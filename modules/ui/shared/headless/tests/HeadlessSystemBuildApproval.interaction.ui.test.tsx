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

test("System build approval shows the exact saved source, profile and permissions in both surfaces and modes", async () => {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.build-consent"), caps = {allowLocalFileSave: false, allowSystemBuilds: true};
  const label = "This computer <img src=x onerror=alert(1)>";
  const step = {operation: "systems.request-build", idempotencyKey: randomUUID(), systemId: "system.form", baseRecordRevision: 2,
    baseRevisionId: "system.form.r2", profileDigest: "a".repeat(64), preparationDigest: "b".repeat(64),
    profile: {id: "local-desktop", label, deploymentProfile: "local-desktop"},
    resources: [{kind: "model-record", instanceId: "node.model", modelRecordId: "model.synthetic"}],
    requiredScopes: ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write", "model:read"],
    summary: {instanceCount: 6, bindingCount: 1, resourceCount: 1, revisionNumber: 2}};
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
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Build workspace" client={client} surface={surface} />));
        await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
        await act(async () => button("Review request " + fingerprint.slice(0, 8), true).click());
        const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent ?? "";
        for (const expected of [/Read the listed saved system and asset definitions/, /Create one build record/,
          /permissions again before starting/, /No model is downloaded, trained or run/, /These build steps do not save design changes/,
          /publish a release or control a window/, /No outside service calls or provider charges/]) assert.match(permissions, expected);
        const changes = dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent ?? "";
        for (const expected of ["Build saved system", "system.form", "system.report", "system.form.r2", "Record version: 2",
          label, "6 assets", "1 connections", "1 selected resources", "Write the new build files", "without running them",
          "Build readiness is checked again", "a".repeat(64), "b".repeat(64), "model.synthetic"])
          assert.ok(changes.includes(expected), expected);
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

test("mixed build and design Save approval scopes each family's permissions in popup and chat", async () => {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.mixed-build-consent"), caps = {allowLocalFileSave: false, allowSystemBuilds: true, allowSystemDesignChanges: true};
  const build = {operation: "systems.request-build", systemId: "system.build", baseRecordRevision: 2, baseRevisionId: "system.build.r2", idempotencyKey: randomUUID(),
    profileDigest: "a".repeat(64), preparationDigest: "b".repeat(64), profile: {id: "cloud-build", label: "Cloud build", deploymentProfile: "cloud-server"},
    resources: [], requiredScopes: ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"],
    summary: {instanceCount: 6, bindingCount: 0, resourceCount: 0, revisionNumber: 2}};
  const design = {operation: "systems.apply-edits", systemId: "system.edit", baseRecordRevision: 1, baseRevisionId: "system.edit.r1", idempotencyKey: randomUUID(),
    previewDigest: "c".repeat(64), edits: [{kind: "configure", instanceId: "node.form", values: {label: "Updated report"}}],
    requiredScopes: ["workspace:read", "asset:read", "asset:write"],
    summary: {editCount: 1, addCount: 0, configureCount: 1, connectCount: 0, moveCount: 0, removeCount: 0, removedInstanceCount: 0, removedBindingCount: 0, validation: "valid"}};
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: [build, design]}, host, caps); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), expiresAt = Date.now() + 60_000;
  const selection = {workspaceId, fingerprint, registeredClientId: randomUUID()}, state = {fingerprint, revision: 1, stepCount: 2, approvedSteps: 0, expiresAt, status: "pending" as const};
  const view = readDesktopPlanApprovalView({selection, viewId: randomUUID(), preview: parsed.preview, state}, selection, caps); assert.ok(view);
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])); Object.assign(globalThis, globals);
  try {
    for (const surface of ["popup", "chat"] as const) {
      let decisions = 0;
      const client: HeadlessPlanApprovalClient = {async list() {return [{...selection, expiresAt}];}, async open() {return view;}, async dismiss() {},
        async decide() {decisions++; return undefined;}};
      const root = createRoot(dom.window.document.getElementById("app")!);
      const click = async (label: string) => {const button = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim().startsWith(label));
        assert.ok(button, label); await act(async () => button.click());};
      try {
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Mixed workspace" client={client} surface={surface} />));
        await click(surface === "popup" ? "Review plan requests" : "Open plan approval chat"); await click("Review request " + fingerprint.slice(0, 8));
        const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent ?? "";
        for (const text of ["For these build steps:", "No model is downloaded, trained or run by these build steps",
          "These build steps do not save design changes", "Other listed steps have their own permissions",
          "Save only the exact design changes listed below", "Each listed design batch is one saved revision",
          "These design steps do not build", "Other listed actions need separate permission"])
          assert.ok(permissions.includes(text), text);
        assert.equal(permissions.includes("This approval does not save design changes"), false);
        const changes = dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent ?? "";
        for (const text of ["Build saved system", "system.build.r2", "Cloud server", "Save system design changes", "system.edit.r1", "Updated report"])
          assert.ok(changes.includes(text), text);
        assert.equal(decisions, 0); assert.equal(dom.window.document.querySelector("img"), null);
      } finally {await act(async () => root.unmount());}
    }
  } finally {dom.window.close(); for (const [key, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete (globalThis as Record<string, unknown>)[key];
  }}
});
