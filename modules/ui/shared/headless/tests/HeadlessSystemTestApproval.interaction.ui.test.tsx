// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {act} from "react";
import {createRoot} from "react-dom/client";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_SYSTEM_TEST_PROFILE, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  type DesktopPlanApprovalDecision, type DesktopPlanApprovalView} from "../../../../contracts/headless";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient} from "../HeadlessPlanApprovalDialog";

for (const mixed of [false, true])
test(`${mixed ? "Mixed original write/query/test" : "Test-only"} popup and chat preserve scoped permissions, limits and original decisions`, async () => {
  const host = randomUUID() as never, workspaceId = createWorkspaceId("workspace.test-approval-ui"),
    step = {operation: "systems.test-build", systemId: "system.intake", revisionId: "revision.intake.2", buildId: "build.intake",
      lockDigest: "sha256:" + "a".repeat(64), manifestDigest: "sha256:" + "b".repeat(64), entityType: "service-request",
      profileId: HEADLESS_SYSTEM_TEST_PROFILE.id, idempotencyKey: randomUUID()},
    parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId,
      steps: [step, {...step, buildId: "build.second", idempotencyKey: randomUUID()}, ...(mixed ? [
        {operation: "systems.rename", systemId: "system.business", name: "Synthetic renamed system", baseRevisionId: "revision.business.1", baseRecordRevision: 1, idempotencyKey: randomUUID()},
        {operation: "context.query", idempotencyKey: randomUUID(), reference: {workspaceId, contextId: randomUUID(), taskId: randomUUID(),
          kind: "rag-database", artifactDigest: "sha256:" + "c".repeat(64)}, queryDigest: "sha256:" + "d".repeat(64), modelRecordId: "model.synthetic",
          modelUpdatedAt: "2026-11-18T00:00:00.000Z", maximumResults: 3, embeddingDevice: "cpu"},
      ] : [])]}, host, {allowLocalFileSave: false, allowSystemTests: true, allowContextQuery: mixed});
  assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"),
    selection = {workspaceId, registeredClientId: randomUUID(), fingerprint}, expiresAt = Date.now() + 60000,
    state: DesktopPlanApprovalView["state"] = {fingerprint, revision: 1, stepCount: parsed.requests.length, approvedSteps: 0, expiresAt, status: "pending"},
    packet = {selection, viewId: randomUUID(), preview: parsed.preview, state},
    view = readDesktopPlanApprovalView(packet, selection, {allowLocalFileSave: false, allowSystemTests: true, allowContextQuery: mixed});
  assert.ok(view);
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true}),
    globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true},
    originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  try {
    for (const surface of ["popup", "chat"] as const) for (const mode of ["each-change", "whole-plan"] as const) {
      const decisions: DesktopPlanApprovalDecision[] = [];
      const client: HeadlessPlanApprovalClient = {async list() {return [{...selection, expiresAt}];}, async open() {return view;}, async dismiss() {},
        async decide(decision) {decisions.push(decision); return undefined;}};
      const root = createRoot(dom.window.document.getElementById("app")!);
      const click = async (label: string) => {
        const button = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent?.trim().startsWith(label));
        assert.ok(button, label); await act(async () => button.click());
      };
      try {
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Test workspace" client={client} surface={surface} />));
        await click(surface === "popup" ? "Review plan requests" : "Open plan approval chat"); await click("Review request " + fingerprint.slice(0, 8));
        assert.equal(decisions.length, 0);
        const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent ?? "",
          changes = dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent ?? "";
        for (const value of ["For these test steps:", "fixed reference-data checks", "temporary test records", "These test steps make no model calls or outside service calls",
          "Other listed steps keep their own permissions", "Approval does not mean these test steps can run or that the system passed"]) assert.ok(permissions.includes(value), value);
        if (mixed) {
          assert.ok(permissions.includes("Search the exact saved RAG database with its original local model"));
          assert.ok(changes.includes("Synthetic renamed system")); assert.ok(changes.includes("model.synthetic"));
          assert.ok(changes.includes("Search a saved RAG database"));
        }
        for (const value of ["Test saved build", step.systemId, step.revisionId, step.buildId, "build.second", step.entityType, step.profileId,
          "8 fixed", "64 temporary records", "512 audit entries", "4 MiB of stored JSON", "does not reserve process memory", "30 seconds", "64 KiB",
          "Readiness has not been checked", "not every feature", step.lockDigest, step.manifestDigest, "artifact:write"])
          assert.ok(changes.includes(value), value);
        if (mode === "whole-plan") {
          const radio = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
            .find(item => item.parentElement?.textContent?.includes("Approve all listed changes")); assert.ok(radio);
          await act(async () => radio.click());
        }
        await click(mode === "whole-plan" ? "Approve all changes" : "Approve change 1");
        assert.equal(decisions.length, 1); assert.deepEqual(decisions[0].selection, selection);
        assert.equal(decisions[0].expectedRevision, state.revision); assert.equal(decisions[0].viewId, view.viewId);
        assert.deepEqual(decisions[0].decision, mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1});
      } finally {await act(async () => root.unmount());}
    }
  } finally {
    dom.window.close();
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete (globalThis as Record<string, unknown>)[key];
    }
  }
});
