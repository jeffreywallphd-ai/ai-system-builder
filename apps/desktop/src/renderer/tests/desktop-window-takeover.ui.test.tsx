// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import type { UiControlAttempt, UiControlLeaseTarget, UiControlRequestView } from "../../../../../modules/contracts/headless";
import { readUiControlLeaseTarget } from "../../../../../modules/contracts/headless";
import { useDesktopWindowTakeover } from "../features/workspace/hooks/useActiveWorkspaceTakeover";
import {SavedWindowSurface} from "../../../../../modules/ui/shared/takeover/SavedWindowSurface";
import {createAssetWindowContentsFixture} from "../../../../../modules/application/use-cases/asset/tests/asset-window-contents-fixture";
import {designFixture} from "../../../../../modules/application/use-cases/system-builder/tests/headless-system-design-preparation.fixture";
import type {SavedSystemWindowContents} from "../../../../../modules/ui/shared/takeover/savedWindowContents";
import {normalizeSystemBuildId} from "../../../../../modules/contracts/system-build";

test.each([
  {mode: "explicit revoke", asset: false}, {mode: "native retirement", asset: false},
  {mode: "explicit revoke", asset: true}, {mode: "native retirement", asset: true},
] as const)("the desktop fences the visible effect and context for $mode (Asset: $asset)", async ({mode, asset}) => {
  const host = "b4d241c0-c0a4-42ca-ae65-be1ccff1b068";
  const id = (n: number) => `a28b2b28-3baa-4cce-b6ae-${String(n).padStart(12, "0")}`;
  const lease: UiControlLeaseTarget = readUiControlLeaseTarget({
    hostIncarnationId: host, uiIncarnationId: id(1), windowId: id(2), workspaceId: "sample",
    requestId: id(3), attemptId: id(4), leaseId: id(5), generation: 1,
  })!;
  const { leaseId: _leaseId, generation: _generation, ...target } = lease;
  let request: UiControlRequestView = { target, status: "pending", agentSessionId: id(6), taskId: id(7), expiresAt: 5000 };
  const grant = { target: lease, remainingMs: 5000 };
  const mount = document.createElement("div");
  document.body.append(mount);
  const root = createRoot(mount);
  let current!: ReturnType<typeof useDesktopWindowTakeover>;
  let served = false;
  let currentRead: (() => Promise<unknown>) | undefined;
  let acknowledgedAtView: string | undefined;
  let acknowledgedStatus: string | undefined;
  const previous = Object.getOwnPropertyDescriptor(window, "desktopApi");
  const previousHidden = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  const publishWindowContext = vi.fn(async (_input: {context?: {view?: string}}) => true);
  let notifyRetirement: ((attempt: UiControlAttempt) => void) | undefined;
  Object.defineProperty(window, "desktopApi", { configurable: true, value: {
    onWindowTakeoverRetired(listener: typeof notifyRetirement) {
      notifyRetirement = listener;
      return () => { notifyRetirement = undefined; };
    },
    async readWindowTakeover() {
      if (currentRead) return currentRead();
      return request.status === "active" ? { status: "ready", request, lease: grant, contextChallenge: id(8) } : { status: "ready", request };
    },
    async acceptWindowTakeover() { return grant; },
    async readyWindowTakeover() { request = { ...request, status: "active" }; return grant; },
    async revokeWindowTakeover() { return false; }, // Main process never receives this revoke.
    async pullWindowPresentation() {
      if (served) return { status: "empty" };
      served = true;
      return { status: "command", detail: { title: "Exact saved resource" }, command: {
        target: lease, sequence: 1, commandId: id(9), remainingMs: 3000,
        intent: asset ? {action: "show-asset", assetTarget: {kind: "studio-draft", draftId: "studio.report", expectedRevision: 2}} :
          { action: "show-run", runId: "sample-run" },
      } };
    },
    async acknowledgeWindowPresentation(input: {receipt: {status: string}}) {
      acknowledgedAtView = mount.querySelector("section")?.textContent ?? undefined;
      acknowledgedStatus = input.receipt.status;
      return true;
    },
    publishWindowContext,
  } });
  const previousAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  function Witness() {
    current = useDesktopWindowTakeover("sample", false);
    return current.presented ? <section ref={current.presentedElement}>{current.presented.detail.title}</section> : null;
  }
  try {
    await act(async () => root.render(<Witness />));
    expect(current.controller.getSnapshot().status).toBe("pending");
    await act(async () => current.controller.accept());
    if (asset) {
      await vi.waitFor(() => expect(acknowledgedStatus).toBe("rejected"));
      expect(acknowledgedAtView).toBeUndefined();
      expect(current.presented).toBeUndefined();
      expect(publishWindowContext.mock.calls.some(([input]) => input.context?.view === "asset")).toBe(false);
    } else {
      await vi.waitFor(() => expect(acknowledgedAtView).toBe("Exact saved resource"));
      expect(acknowledgedStatus).toBe("applied");
      await vi.waitFor(() => expect(publishWindowContext).toHaveBeenCalledWith(expect.objectContaining({
        target: lease, challenge: id(8), context: expect.objectContaining({
          view: "run", selection: { action: "show-run", runId: "sample-run" },
        }),
      })));
    }
    await act(async () => notifyRetirement?.({ ...target, attemptId: id(99) }));
    expect(current.controller.getSnapshot().status).toBe("active");
    await act(async () => {
      if (mode === "native retirement") notifyRetirement?.(target);
      else current.controller.revoke();
    });
    expect(current.controller.getSnapshot().status).toBe("manual");
    expect(mount.querySelector("section")).toBeNull();
    const calls = publishWindowContext.mock.calls.length;
    const inFlight = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<{ status: "ready"; request: UiControlRequestView }>();
    currentRead = () => { inFlight.resolve(); return reply.promise; };
    await act(async () => inFlight.promise);
    const oldPending = { ...request, target: { ...target, attemptId: id(10) }, status: "pending" as const };
    await act(async () => notifyRetirement?.(oldPending.target));
    await act(async () => reply.resolve({ status: "ready", request: oldPending }));
    currentRead = undefined;
    expect(current.controller.getSnapshot().status).toBe("manual");
    expect(publishWindowContext.mock.calls).toHaveLength(calls);
    const nextObservation = current.controller.beginObservation();
    const nextPending = { ...oldPending, target: { ...oldPending.target, attemptId: id(11) } };
    await act(async () => notifyRetirement?.(oldPending.target));
    await act(async () => nextObservation(nextPending));
    expect(current.controller.getSnapshot()).toEqual({ status: "pending", request: nextPending });
  } finally {
    await act(async () => root.unmount());
    expect(notifyRetirement).toBeUndefined();
    mount.remove();
    if (previous) Object.defineProperty(window, "desktopApi", previous);
    else Reflect.deleteProperty(window, "desktopApi");
    if (previousHidden) Object.defineProperty(document, "hidden", previousHidden);
    else Reflect.deleteProperty(document, "hidden");
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});

async function nativeDesktopFixture(kind: "catalog" | "user-library" | "studio-draft" | "derived-draft" | "composition-plan" | "setup" | "validation",
  fault?: "missing" | "wrong-target" | "late-revoke" | "dirty" | "busy", systemView?: "open-system" | "select-component" | "show-validation" | "build") {
  const f = await createAssetWindowContentsFixture(), assetTarget = f.targets.find(value => value.kind === kind)!;
  let contents: unknown = (await f.owner.execute(assetTarget, f.authority))!;
  let systemContents: SavedSystemWindowContents | undefined;
  if (systemView) {
    const source = await designFixture(), revision = {...source.revision, targetWorkspaceId: f.workspaceA};
    const record = {...(await source.repository.readRecord(source.workspaceId, revision.systemId))!, targetWorkspaceId: f.workspaceA};
    const selected = {systemId: record.systemId, revisionId: revision.revisionId};
    const ordinary = {workspaceId: f.workspaceA, record, revision, effects: "none" as const, executionReadiness: "not-checked" as const};
    systemContents = systemView === "build" ? {...ordinary, kind: "build", artifactIntegrity: "not-checked",
      target: {...selected, kind: "build", buildId: normalizeSystemBuildId("build.ui-saved"), expectedBuildRevision: 1},
      build: {buildId: normalizeSystemBuildId("build.ui-saved"), targetWorkspaceId: f.workspaceA, systemId: record.systemId, systemRevisionId: revision.revisionId,
        revision: 1, status: "failed", outputArtifacts: [], evidenceArtifacts: [], diagnostics: [], assurance: "repeatable", cancellationRequested: false,
        createdAt: record.createdAt, requestedBy: "principal.synthetic"}} : {...ordinary,
      target: systemView === "select-component" ? {...selected, action: systemView, instanceId: String(revision.instances[0]!.instanceId)} : {...selected, action: systemView}};
    contents = systemContents;
  }
  const intent = systemContents ? "kind" in systemContents.target ? {action: "show-system-evidence" as const, evidenceTarget: systemContents.target} : systemContents.target : {action: "show-asset" as const, assetTarget};
  const nativeLabel = systemContents ? "Saved view shown by automation" : "Saved view shown by automation";
  const id = (n: number) => `f28b2b28-3baa-4cce-b6ae-${String(n).padStart(12, "0")}`;
  const lease = readUiControlLeaseTarget({hostIncarnationId: id(1), windowId: id(2), uiIncarnationId: id(3), workspaceId: f.workspaceA,
    requestId: id(4), attemptId: id(5), leaseId: id(6), generation: 1})!;
  const {leaseId: _leaseId, generation: _generation, ...target} = lease;
  let request: UiControlRequestView = {target, status: "pending", agentSessionId: id(7), taskId: id(8), expiresAt: 15_000};
  const grant = {target: lease, remainingMs: 15_000}, commandId = id(9);
  let current!: ReturnType<typeof useDesktopWindowTakeover>, served = false;
  const reads: unknown[] = [], acknowledgments: {status: string; nativeConnected: boolean; manualHidden: boolean}[] = [];
  const held = Promise.withResolvers<unknown>(), entered = Promise.withResolvers<void>();
  const previousApi = Object.getOwnPropertyDescriptor(window, "desktopApi"), previousHidden = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", {configurable: true, value: false});
  const mount = document.createElement("div"); document.body.append(mount); const root = createRoot(mount);
  Object.defineProperty(window, "desktopApi", {configurable: true, value: {
    async readWindowTakeover(workspaceId: string) {
      return workspaceId !== f.workspaceA ? {status: "unavailable"} : request.status === "active" ? {status: "ready", request, lease: grant} : {status: "ready", request};
    },
    async acceptWindowTakeover() {return grant;},
    async readyWindowTakeover() {request = {...request, status: "active"}; return grant;},
    async revokeWindowTakeover() {return true;},
    async pullWindowPresentation() {
      if (served) return {status: "empty"}; served = true;
      return {status: "command", detail: {title: "Saved Asset"}, command: {target: lease, sequence: 1, commandId, remainingMs: 5_000,
        intent}};
    },
    readWindowAssetContents: systemView ? undefined : readContents,
    readWindowSystemContents: systemView ? readContents : undefined,
    async acknowledgeWindowPresentation(input: {receipt: {status: string}}) {
      acknowledgments.push({status: input.receipt.status,
        nativeConnected: Boolean(mount.querySelector(`[aria-label="${nativeLabel}"]:not([hidden])`)),
        manualHidden: mount.querySelector<HTMLElement>('[aria-label="Manual workspace"]')?.style.visibility === "hidden"});
      return true;
    },
  }});
  async function readContents(input: unknown) {
      reads.push(structuredClone(input)); entered.resolve();
      if (fault === "late-revoke") return held.promise;
      if (fault === "dirty") current.registerDraft(() => ({status: "dirty", save: async () => false}));
      if (fault === "busy") current.registerDraft(() => ({status: "busy"}));
      if (fault === "missing") return undefined;
      if (fault === "wrong-target") return {...(contents as object), target: f.targets.find(value => value.kind !== kind)!};
      return contents;
  }
  function Witness() {
    current = useDesktopWindowTakeover(f.workspaceA, false);
    return <SavedWindowSurface staging={current.assetStaging}><input aria-label="Preserved desktop draft" defaultValue="Unfinished Desktop work"/></SavedWindowSurface>;
  }
  const previousAct = (globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean}).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean}).IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => root.render(<Witness/>));
  const manual = mount.querySelector<HTMLInputElement>("input")!; manual.value = "Keep this Desktop draft";
  return {mount, manual, reads, acknowledgments, lease, commandId, entered, held, contents,
    get current() {return current;},
    async cleanup() {
      await act(async () => root.unmount()); mount.remove();
      if (previousApi) Object.defineProperty(window, "desktopApi", previousApi); else Reflect.deleteProperty(window, "desktopApi");
      if (previousHidden) Object.defineProperty(document, "hidden", previousHidden); else Reflect.deleteProperty(document, "hidden");
      (globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean}).IS_REACT_ACT_ENVIRONMENT = previousAct;
    }};
}

test.each(["open-system", "select-component", "show-validation", "build"] as const)("Desktop mounts the complete saved System %s before acknowledging and preserves manual drafts", async kind => {
  const f = await nativeDesktopFixture("studio-draft", undefined, kind);
  try {
    await act(async () => f.current.controller.accept());
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "applied", nativeConnected: true, manualHidden: true}]), {timeout: 4_500});
    expect(f.reads).toEqual([{target: f.lease, sequence: 1, commandId: f.commandId}]);
    expect(f.mount.textContent).toContain("Execution readiness has not been checked");
    expect(f.current.presented).toBeUndefined();
    await act(async () => f.current.controller.revoke());
    expect(f.mount.querySelector('[aria-label="Saved view shown by automation"]')).toBeNull();
    expect(f.mount.querySelector('[aria-label="Preserved desktop draft"]')).toBe(f.manual);
    expect(f.manual.value).toBe("Keep this Desktop draft");
  } finally {await f.cleanup();}
});
test.each(["missing", "wrong-target", "dirty", "busy"] as const)("Desktop refuses %s saved System contents without a summary fallback", async fault => {
  const f = await nativeDesktopFixture("studio-draft", fault, "build");
  try {
    await act(async () => f.current.controller.accept());
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "rejected", nativeConnected: false, manualHidden: false}]), {timeout: 4_500});
    expect(f.current.presented).toBeUndefined(); expect(f.manual.value).toBe("Keep this Desktop draft");
  } finally {await f.cleanup();}
});
test("Desktop discards saved System contents that arrive after local revoke", async () => {
  const f = await nativeDesktopFixture("studio-draft", "late-revoke", "open-system");
  try {
    await act(async () => f.current.controller.accept()); await f.entered.promise;
    await act(async () => f.current.controller.revoke()); await act(async () => f.held.resolve(f.contents));
    expect(f.acknowledgments).toEqual([]); expect(f.manual.value).toBe("Keep this Desktop draft");
  } finally {f.held.resolve(undefined); await f.cleanup();}
});

test.each(["catalog", "user-library", "studio-draft", "derived-draft", "composition-plan", "setup", "validation"] as const)(
  "Desktop reveals the original saved %s only after connected native commit and restores manual content", async kind => {
    const f = await nativeDesktopFixture(kind);
    try {
      await act(async () => f.current.controller.accept());
      await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "applied", nativeConnected: true, manualHidden: true}]), {timeout: 4_500});
      expect(f.reads).toEqual([{target: f.lease, sequence: 1, commandId: f.commandId}]);
      expect(f.mount.querySelector('[aria-label="Preserved desktop draft"]')).toBe(f.manual);
      expect(f.manual.value).toBe("Keep this Desktop draft");
      expect(f.current.presented).toBeUndefined();
      await act(async () => f.current.controller.revoke());
      expect(f.mount.querySelector('[aria-label="Saved view shown by automation"]')).toBeNull();
      expect(f.mount.querySelector<HTMLElement>('[aria-label="Manual workspace"]')!.style.visibility).toBe("");
      expect(f.manual.value).toBe("Keep this Desktop draft");
    } finally {await f.cleanup();}
  });
test.each(["missing", "wrong-target", "dirty", "busy"] as const)("Desktop rejects %s native contents and keeps the manual view", async fault => {
  const f = await nativeDesktopFixture("studio-draft", fault);
  try {
    await act(async () => f.current.controller.accept());
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "rejected", nativeConnected: false, manualHidden: false}]), {timeout: 4_500});
    expect(f.mount.querySelector('[aria-label="Saved view shown by automation"]')).toBeNull();
    expect(f.manual.value).toBe("Keep this Desktop draft");
  } finally {await f.cleanup();}
});
test("Desktop discards a private native read after revocation without acknowledging or showing it", async () => {
  const f = await nativeDesktopFixture("studio-draft", "late-revoke");
  try {
    await act(async () => f.current.controller.accept()); await f.entered.promise;
    await act(async () => f.current.controller.revoke());
    await act(async () => f.held.resolve(f.contents));
    expect(f.acknowledgments).toEqual([]); expect(f.mount.querySelector('[aria-label="Saved view shown by automation"]')).toBeNull();
    expect(f.manual.value).toBe("Keep this Desktop draft");
  } finally {f.held.resolve(undefined); await f.cleanup();}
});

test("Desktop keeps a parent's dirty guard after a nested editor closes and uses explicit Save before reveal", async () => {
  const f = await nativeDesktopFixture("studio-draft"); let dirty = true, saves = 0;
  try {
    f.current.registerDraft(() => dirty ? {status: "dirty", async save() {saves++; dirty = false; return true;}} : {status: "clean"});
    const closeNested = f.current.registerDraft(() => ({status: "clean"})); closeNested();
    await act(async () => {await f.current.controller.accept();});
    expect(f.current.controller.getSnapshot().status).toBe("confirm-save"); expect(f.reads).toEqual([]);
    await act(async () => {await f.current.controller.saveAndAccept();});
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "applied", nativeConnected: true, manualHidden: true}]), {timeout: 4_500});
    expect(saves).toBe(1); expect(f.manual.value).toBe("Keep this Desktop draft");
  } finally {await f.cleanup();}
});
