import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import {createHash, randomUUID} from "node:crypto";
import {act} from "react";
import {createRoot} from "react-dom/client";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildDigest} from "../../../../contracts/system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../../../contracts/system-builder";
import {HEADLESS_CONTRACT_VERSION, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  type DesktopPlanApprovalDecision, type HeadlessSystemOperationDraft} from "../../../../contracts/headless";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient} from "../HeadlessPlanApprovalDialog";
const host = "14ac2fc6-adf1-4479-b2f1-e220f76455c1" as HeadlessSystemOperationDraft["input"]["hostIncarnationId"],
  workspaceId = createWorkspaceId("workspace.operation-plan"), releaseId = normalizeSystemReleaseId("release.operation-plan"),
  hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
function request(): HeadlessSystemOperationDraft {
  return {version: HEADLESS_CONTRACT_VERSION, operation: "systems.invoke-lifecycle", input: {hostIncarnationId: host, workspaceId, releaseId,
    action: "install", expectedRevision: "not-installed", idempotencyKey: "d2e1d7ee-11be-4744-9bed-b31cc020cab0",
    lifecycle: {workspaceId, releaseId, systemId: normalizeSystemBuilderSystemId("system.operation-plan"), revisionId: normalizeSystemBuilderRevisionId("revision.1"),
      effects: "none", executionReadiness: "not-checked", operationalAuthority: "not-granted", state: "not-installed", revision: "not-installed", eligibleActions: ["install"], health: "stopped"},
    lockDigest: hash, releaseDigest: hash, hostPolicyDigest: "b".repeat(64), operationPolicyDigest: "c".repeat(64),
    preparationDigest: "d".repeat(64), operationContextDigest: "e".repeat(64), selectedRunDigest: null, relatedRelease: null, resources: [],
    limits: {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024, maximumConcurrentRuns: 1}}};
}
function proposal(value = request()) {
  const {hostIncarnationId, workspaceId, ...input} = value.input;
  return {hostIncarnationId, workspaceId, steps: [{operation: value.operation, ...input}]};
}

test("operation permissions use the existing popup/chat controls and require a real exact decision", async () => {
  const parsed = parseHeadlessBuildPlanProposal(proposal(), host, {allowLocalFileSave: false, allowSystemOperations: true}); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), selection = {workspaceId, registeredClientId: randomUUID(), fingerprint}, expiresAt = Date.now() + 60000,
    view = readDesktopPlanApprovalView({selection, viewId: randomUUID(), preview: parsed.preview, state: {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt, status: "pending"}}, selection,
      {allowLocalFileSave: false, allowSystemOperations: true}); assert.ok(view);
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true}),
    globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true},
    originals = Object.fromEntries(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)])); Object.assign(globalThis, globals);
  try {
    for (const surface of ["popup", "chat"] as const) for (const mode of ["each-change", "whole-plan"] as const) {
      const decisions: DesktopPlanApprovalDecision[] = [], client: HeadlessPlanApprovalClient = {async list() {return [{...selection, expiresAt}];}, async open() {return view;}, async dismiss() {},
        async decide(value) {decisions.push(value); return undefined;}};
      const root = createRoot(dom.window.document.getElementById("app")!);
      const click = async (label: string) => {const button = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim().startsWith(label)); assert.ok(button, label); await act(async () => button.click());};
      try {
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Operation workspace" client={client} surface={surface}/>));
        await click(surface === "popup" ? "Review plan requests" : "Open plan approval chat"); await click("Review request " + fingerprint.slice(0, 8)); assert.equal(decisions.length, 0);
        if (surface === "popup") assert.ok(dom.window.document.querySelector('[role="dialog"]'));
        const text = dom.window.document.body.textContent ?? "";
        for (const value of ["Install and activate", request().input.releaseId, "New installation limits", "300 seconds", "512 MiB", "1,024 bytes", "Maximum concurrent runs: 1",
          "Read this workspace", "Perform the listed runtime action", "selected run", "changed request needs a new approval", "No window control", "have not been checked by this preview"])
          assert.ok(text.includes(value), value);
        if (mode === "whole-plan") {const radio = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(r => r.parentElement?.textContent?.includes("Approve all listed changes")); assert.ok(radio); await act(async () => radio.click());}
        await click(mode === "whole-plan" ? "Approve all changes" : "Approve change 1"); assert.equal(decisions.length, 1);
        assert.deepEqual(decisions[0], {selection, viewId: view.viewId, expectedRevision: 1, decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}});
      } finally {await act(async () => root.unmount());}
    }
  } finally {dom.window.close(); for (const [k, v] of Object.entries(originals)) {if (v) Object.defineProperty(globalThis, k, v); else delete (globalThis as Record<string, unknown>)[k];}}
});
