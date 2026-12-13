// @vitest-environment jsdom
import React, {act} from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { WindowTakeoverControls, WindowTakeoverProvider } from "../../../../../../../modules/ui/shared/takeover/WindowTakeoverControls";
import { PresentedWindowResource } from "../../../../../../../modules/ui/shared/takeover/PresentedWindowResource";
import { pairedDeviceTokenStore } from "../../../../security/pairedDeviceTokenStore";
import { useManagedBrowserTakeover } from "../useManagedBrowserTakeover";
import {SavedWindowSurface} from "../../../../../../../modules/ui/shared/takeover/SavedWindowSurface";
import {createAssetWindowContentsFixture} from "../../../../../../../modules/application/use-cases/asset/tests/asset-window-contents-fixture";
import {designFixture} from "../../../../../../../modules/application/use-cases/system-builder/tests/headless-system-design-preparation.fixture";
import type {SavedSystemWindowContents} from "../../../../../../../modules/ui/shared/takeover/savedWindowContents";
import {normalizeSystemBuildId} from "../../../../../../../modules/contracts/system-build";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_EXTERNAL_USER_INPUT_OPERATION, HEADLESS_USER_INPUT_VERSION, MANAGED_BROWSER_USER_INPUT_PATH,
  type HeadlessHostIncarnationId, type HeadlessUserInputQuestion} from "../../../../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../../../../modules/contracts/workspace";

const id = (suffix: number) => `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
const target = {hostIncarnationId: id(1), windowId: id(2), uiIncarnationId: id(3), workspaceId: "workspace.fixture"};
const attempt = {...target, requestId: id(4), attemptId: id(5)};
const grant = {target: {...attempt, leaseId: id(7), generation: 1}, remainingMs: 10_000};
const pending = {target: attempt, status: "pending", agentSessionId: id(8), taskId: id(9), expiresAt: 50_000};
const proof = "a".repeat(43);

it("ordinary browser question controls use the existing document without delivery flags, focus or a provider key", async () => {
  hide(false); vi.spyOn(document, "hasFocus").mockReturnValue(false); pairedDeviceTokenStore.setToken("fixture-browser-token");
  const question: Extract<HeadlessUserInputQuestion, {kind: "form"}> = {version: HEADLESS_USER_INPUT_VERSION,
    target: {hostIncarnationId: target.hostIncarnationId as HeadlessHostIncarnationId, workspaceId: createWorkspaceId(target.workspaceId),
      clientId: id(61), sessionId: id(62), turnId: id(63), requestId: id(64), revision: 1},
    kind: "form", purpose: "configuration", title: "Name the connected system", explanation: "An ordinary answer grants no permission.",
    expiresAt: Date.now() + 60_000, fields: [{id: "name", kind: "text", label: "System name", required: true, minLength: 1, maxLength: 40}]};
  const calls: Record<string, any>[] = [], answers: unknown[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, options: RequestInit) => {
    const body = JSON.parse(String(options.body)); calls.push(body);
    if (body.operation === "register") return reply({target: {...target, workspaceId: body.workspaceId}, proof});
    if (body.operation === "observe") return reply({status: "ready"}); // No delivery, plan or chat capability headers.
    if (body.operation === "disconnect") return reply({ok: true});
    expect(input instanceof Request ? input.url : String(input)).toContain(MANAGED_BROWSER_USER_INPUT_PATH);
    expect(new Headers(options.headers).get("x-aisb-headless-document")).toBe(proof);
    expect(Object.keys(body)).toEqual(["document", "request"]); expect(body.document).toEqual(target);
    const action = body.request.input.action;
    if (action === "list") return reply({ok: true, version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
      value: {kind: "questions", questions: [question]}});
    if (action === "read") return reply({ok: true, version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
      value: {kind: "pending", question}});
    answers.push(body.request.input.answer);
    return reply({ok: true, version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
      value: {kind: "acknowledged", receipt: {kind: "recorded", target: question.target, status: "answered"}}});
  });
  const container = document.createElement("div"); document.body.append(container); const root = createRoot(container);
  let current!: ReturnType<typeof useManagedBrowserTakeover>;
  function Fixture({workspace = target.workspaceId, organization = "fixture-org"}) {
    current = useManagedBrowserTakeover(workspace, organization, false); return <input aria-label="Existing manual draft" defaultValue="Keep the manual draft"/>;
  }
  try {
    await act(async () => root.render(<Fixture/>)); await vi.waitFor(() => expect(current.questions).toBeDefined());
    expect(current.planApprovals).toBeUndefined(); const port = current.questions!;
    const snapshot = await port.list(createWorkspaceId(target.workspaceId)); expect(snapshot?.result.ok).toBe(true);
    expect((await port.read(question.target))?.ok).toBe(true);
    const answer = {version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "answer" as const, values: [{fieldId: "name", value: "Invoice helper"}]};
    expect((await port.submit(answer))?.ok).toBe(true); expect(answers).toEqual([answer]);
    expect(calls.some(body => ["accept", "ready", "revoke"].includes(body.operation))).toBe(false);
    const before = calls.length;
    await act(async () => root.render(<Fixture workspace="workspace.other"/>));
    expect(port.isCurrent()).toBe(false); expect(await port.list(createWorkspaceId(target.workspaceId))).toBeUndefined();
    expect(answers).toHaveLength(1); expect(calls.slice(before).some(body => body.request)).toBe(false);
    expect(container.querySelector<HTMLInputElement>('input')!.value).toBe("Keep the manual draft");
  } finally {await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks();}
});

it("a browser with no selected workspace exposes no question port and starts no registration", async () => {
  hide(false); pairedDeviceTokenStore.setToken("fixture-browser-token"); const fetch = vi.fn<typeof globalThis.fetch>(); vi.stubGlobal("fetch", fetch);
  const container = document.createElement("div"); document.body.append(container); const root = createRoot(container);
  let current!: ReturnType<typeof useManagedBrowserTakeover>;
  function Fixture() {current = useManagedBrowserTakeover(undefined, "fixture-org", false); return <p>Choose a workspace</p>;}
  try {
    await act(async () => root.render(<Fixture/>)); expect(current.questions).toBeUndefined(); expect(fetch).not.toHaveBeenCalled();
    expect(container.textContent).toBe("Choose a workspace");
  } finally {await act(async () => root.unmount()); container.remove();}
});

async function nativeManagedFixture(index: number, fault?: "missing" | "wrong-target" | "dirty" | "busy" | "held", systemView?: "open-system" | "select-component" | "show-validation" | "build") {
  hide(false); pairedDeviceTokenStore.setToken("fixture-browser-token");
  const f = await createAssetWindowContentsFixture(), assetTarget = f.targets[index]!;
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
  const nativeLabel = systemView ? "Saved view shown by automation" : "Saved view shown by automation";
  const documentTarget = {...target, workspaceId: f.workspaceA}, lease = {...grant.target, workspaceId: f.workspaceA};
  const pendingRequest = {...pending, target: {...attempt, workspaceId: f.workspaceA}};
  const command = {target: lease, commandId: id(41), intent, sequence: 1, remainingMs: 5_000};
  const entered = Promise.withResolvers<void>(), held = Promise.withResolvers<Response>();
  let current!: ReturnType<typeof useManagedBrowserTakeover>, accepted = false, served = false;
  const reads: unknown[] = [], contexts: unknown[] = [], acknowledgments: {status: string; nativeConnected: boolean; manualHidden: boolean}[] = [];
  const pulls: number[] = [], deliveryEvents: string[] = [], readSignals: AbortSignal[] = [];
  const mount = document.createElement("div"); document.body.append(mount); const root = createRoot(mount);
  vi.stubGlobal("fetch", async (_input: string, options: RequestInit) => {
    const request = JSON.parse(String(options.body));
    switch (request.operation) {
      case "register": return reply({target: documentTarget, proof});
      case "observe": return reply({status: "ready", request: {...pendingRequest, status: accepted ? "active" : "pending"},
        ...(accepted ? {lease: {target: lease, remainingMs: 10_000}} : {})}, true);
      case "accept": return reply({target: lease, remainingMs: 10_000});
      case "ready": accepted = true; return reply({target: lease, remainingMs: 10_000});
      case "challenge": return systemView === "build" ? reply({challenge: id(60)}) : reply({ok: true});
      case "publish": contexts.push(request.input.context); return reply({ok: true});
      case "pull":
        pulls.push(request.input.sequence); deliveryEvents.push(`pull-${request.input.sequence}`);
        if (served) return reply({status: "empty"}); served = true;
        return reply({status: "command", command, detail: {title: "Saved asset"}});
      case "asset-contents":
      case "system-contents":
        expect(request.operation).toBe(systemView ? "system-contents" : "asset-contents");
        if (options.signal) readSignals.push(options.signal);
        deliveryEvents.push("contents-start");
        reads.push(request.input); entered.resolve();
        if (fault === "held") return held.promise;
        if (fault === "dirty") current.registerDraft(() => ({status: "dirty", save: async () => false}));
        if (fault === "busy") current.registerDraft(() => ({status: "busy"}));
        return reply(fault === "missing" ? {} : fault === "wrong-target" ? {...(contents as object), target: f.targets[(index + 1) % 7]} : contents);
      case "acknowledge": deliveryEvents.push(`ack-${request.input.receipt.sequence}`); acknowledgments.push({status: request.input.receipt.status,
        nativeConnected: Boolean(mount.querySelector(`[aria-label="${nativeLabel}"]:not([hidden])`)),
        manualHidden: mount.querySelector<HTMLElement>('[aria-label="Manual workspace"]')?.style.visibility === "hidden"});
        return reply({ok: true});
      default: return reply({ok: true});
    }
  });
  function Fixture({workspace = f.workspaceA}: {workspace?: string}) {
    current = useManagedBrowserTakeover(workspace, "fixture-org", fault === "dirty" || fault === "busy");
    return <SavedWindowSurface staging={current.assetStaging}><input aria-label="Preserved browser draft" defaultValue="Unfinished work"/></SavedWindowSurface>;
  }
  await act(async () => root.render(<Fixture/>));
  if (fault === "dirty" || fault === "busy") current.registerDraft(() => ({status: "clean"}));
  const manual = mount.querySelector<HTMLInputElement>("input")!; manual.value = "Keep this browser draft";
  return {mount, manual, reads, contexts, acknowledgments, pulls, deliveryEvents, readSignals, entered, held, contents, command, get current() {return current;},
    async navigate() {await act(async () => root.render(<Fixture workspace="workspace.other"/>));},
    async cleanup() {held.resolve(reply({})); await act(async () => root.unmount()); mount.remove();},
  };
}

for (const systemView of [undefined, "show-validation"] as const) it(`Managed browser waits for held ${systemView ?? "Asset"} contents before pulling the next command`, async () => {
  const f = await nativeManagedFixture(2, "held", systemView);
  try {
    await act(async () => f.current.controller.accept()); await f.entered.promise;
    // Cross several normal150ms delivery ticks while the real queue awaits its
    // private source. A duplicate pull would collide with the server position lock.
    await act(async () => new Promise(resolve => setTimeout(resolve, 600)));
    expect(f.pulls).toEqual([1]); expect(f.reads).toHaveLength(1);
    expect(f.current.controller.getSnapshot().status).toBe("active");
    await act(async () => f.held.resolve(reply(f.contents)));
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "applied", nativeConnected: true, manualHidden: true}]), {timeout: 4_500});
    await vi.waitFor(() => expect(f.pulls).toContain(2));
    expect(f.deliveryEvents.indexOf("ack-1")).toBeLessThan(f.deliveryEvents.indexOf("pull-2"));
    expect(f.reads).toHaveLength(1);
  } finally {await f.cleanup();}
});

for (const kind of ["open-system", "select-component", "show-validation", "build"] as const) it(`Managed browser mounts complete saved System ${kind} before acknowledgment`, async () => {
  const f = await nativeManagedFixture(2, undefined, kind);
  try {
    await act(async () => f.current.controller.accept());
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "applied", nativeConnected: true, manualHidden: true}]), {timeout: 4_500});
    expect(f.reads).toEqual([{target: f.command.target, sequence: 1, commandId: f.command.commandId}]);
    expect(f.mount.textContent).toContain("Execution readiness has not been checked");
    expect(f.current.presented).toBeUndefined();
    if (kind === "build") await vi.waitFor(() => expect(f.contexts).toContainEqual({
      view: "system-evidence", ready: true, dirtyNavigationBlocked: false, selection: f.command.intent,
    }));
    await act(async () => f.current.controller.revoke());
    expect(f.mount.querySelector('[aria-label="Saved view shown by automation"]')).toBeNull();
    expect(f.mount.querySelector('[aria-label="Preserved browser draft"]')).toBe(f.manual);
    expect(f.manual.value).toBe("Keep this browser draft");
  } finally {await f.cleanup();}
});
for (const fault of ["missing", "wrong-target", "dirty", "busy"] as const) it(`Managed browser refuses ${fault} System contents without a summary fallback`, async () => {
  const f = await nativeManagedFixture(2, fault, "build");
  try {
    await act(async () => f.current.controller.accept());
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "rejected", nativeConnected: false, manualHidden: false}]), {timeout: 4_500});
    expect(f.current.presented).toBeUndefined(); expect(f.manual.value).toBe("Keep this browser draft");
  } finally {await f.cleanup();}
});
it("Managed browser discards System contents after revoke", async () => {
  const f = await nativeManagedFixture(2, "held", "open-system");
  try {
    await act(async () => f.current.controller.accept()); await f.entered.promise;
    await act(async () => f.current.controller.revoke());
    expect(f.readSignals).toHaveLength(1); expect(f.readSignals[0]!.aborted).toBe(true);
    await act(async () => f.held.resolve(reply(f.contents)));
    expect(f.acknowledgments).toEqual([]); expect(f.manual.value).toBe("Keep this browser draft");
  } finally {await f.cleanup();}
});

for (const index of [0, 1, 2, 3, 4, 5, 6]) it(`Managed browser mounts original saved Asset ${index} before acknowledgment and restores manual work`, async () => {
  const f = await nativeManagedFixture(index);
  try {
    await act(async () => {await f.current.controller.accept();});
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "applied", nativeConnected: true, manualHidden: true}]), {timeout: 4_500});
    expect(f.reads).toEqual([{target: f.command.target, sequence: 1, commandId: f.command.commandId}]);
    expect(f.mount.querySelector("input")).toBe(f.manual); expect(f.manual.value).toBe("Keep this browser draft");
    await act(async () => {f.current.controller.revoke();});
    expect(f.mount.querySelector('[aria-label="Saved view shown by automation"]')).toBeNull();
    expect(f.mount.querySelector<HTMLElement>('[aria-label="Manual workspace"]')?.style.visibility).not.toBe("hidden");
    expect(f.manual.value).toBe("Keep this browser draft");
  } finally {await f.cleanup();}
});

for (const fault of ["missing", "wrong-target", "dirty", "busy"] as const) it(`Managed browser refuses ${fault} native preparation without hiding manual work`, async () => {
  const f = await nativeManagedFixture(2, fault);
  try {
    await act(async () => {await f.current.controller.accept();});
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "rejected", nativeConnected: false, manualHidden: false}]), {timeout: 4_500});
    expect(f.manual.value).toBe("Keep this browser draft");
  } finally {await f.cleanup();}
});

for (const retirement of ["revoke", "token", "pagehide", "workspace"] as const) it(`Managed browser discards a held private read after ${retirement}`, async () => {
  const f = await nativeManagedFixture(2, "held");
  try {
    await act(async () => {await f.current.controller.accept();}); await f.entered.promise;
    if (retirement === "workspace") await f.navigate();
    else await act(async () => {
      if (retirement === "revoke") f.current.controller.revoke();
      if (retirement === "token") pairedDeviceTokenStore.setToken("replacement-token");
      if (retirement === "pagehide") window.dispatchEvent(new Event("pagehide"));
    });
    await act(async () => {f.held.resolve(reply(f.contents));});
    expect(f.acknowledgments).toEqual([]);
    expect(f.mount.querySelector('[aria-label="Saved view shown by automation"]')).toBeNull();
    expect(f.manual.value).toBe("Keep this browser draft");
  } finally {await f.cleanup();}
});

it("Managed browser keeps the parent draft after nested editor cleanup and requires explicit Save before reveal", async () => {
  const f = await nativeManagedFixture(2); let dirty = true, saves = 0;
  try {
    f.current.registerDraft(() => dirty ? {status: "dirty", async save() {saves++; dirty = false; return true;}} : {status: "clean"});
    const closeNested = f.current.registerDraft(() => ({status: "clean"})); closeNested();
    await act(async () => {await f.current.controller.accept();});
    expect(f.current.controller.getSnapshot().status).toBe("confirm-save"); expect(f.reads).toEqual([]);
    await act(async () => {await f.current.controller.saveAndAccept();});
    await vi.waitFor(() => expect(f.acknowledgments).toEqual([{status: "applied", nativeConnected: true, manualHidden: true}]), {timeout: 4_500});
    expect(saves).toBe(1); expect(f.manual.value).toBe("Keep this browser draft");
  } finally {await f.cleanup();}
});
const reply = (value: unknown, presentation = false) => new Response(JSON.stringify(value), {
  headers: {"content-type": "application/json", ...(presentation ? {"x-aisb-headless-presentation": "1"} : {})},
});
const click = (label: string) => {
  const node = [...document.querySelectorAll("button")].find(button => button.textContent?.trim() === label);
  expect(node?.isConnected).toBe(true);
  node!.click();
};

(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT: boolean}).IS_REACT_ACT_ENVIRONMENT = true;
const originalHidden = Object.getOwnPropertyDescriptor(document, "hidden");
function hide(hidden: boolean) {
  Object.defineProperty(document, "hidden", {configurable: true, value: hidden});
  document.dispatchEvent(new Event("visibilitychange"));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
  if (originalHidden) Object.defineProperty(document, "hidden", originalHidden);
  else Reflect.deleteProperty(document, "hidden");
});

it("retries transient registration serially and stays detached between pagehide and pageshow", async () => {
  vi.useFakeTimers();
  hide(false);
  pairedDeviceTokenStore.setToken("fixture-browser-token");
  let registerCalls = 0;
  const held = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", async (_input: string, options: RequestInit) => {
    const request = JSON.parse(String(options.body));
    if (request.operation !== "register") return reply({status: "ready"});
    registerCalls++;
    if (registerCalls === 1) return new Response(null, {status: 503});
    if (registerCalls === 2) return held.promise;
    return new Response(null, {status: 404});
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  function Fixture({workspace}: {workspace: string}) {
    const control = useManagedBrowserTakeover(workspace, "fixture-org", false);
    return <WindowTakeoverProvider control={control}><WindowTakeoverControls /></WindowTakeoverProvider>;
  }
  try {
    await act(async () => {root.render(<Fixture workspace={target.workspaceId} />);});
    expect(registerCalls).toBe(1);
    await act(async () => vi.advanceTimersByTimeAsync(1_499));
    expect(registerCalls).toBe(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(registerCalls).toBe(2);
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
      hide(false);
      pairedDeviceTokenStore.setToken("replacement-fixture-token");
      root.render(<Fixture workspace="workspace.other" />);
    });
    await act(async () => {held.resolve(reply({target, proof}));});
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(registerCalls).toBe(2);
    await act(async () => {window.dispatchEvent(new Event("pageshow"));});
    expect(registerCalls).toBe(3);
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(registerCalls).toBe(3);
  } finally {
    held.resolve(reply({target, proof}));
    await act(async () => {root.unmount();});
    container.remove();
  }
});

it("uses the existing modal and fences revoke before the server reply", async () => {
  hide(false);
  pairedDeviceTokenStore.setToken("fixture-browser-token");
  let revoked = false;
  let retired = false;
  const held = Promise.withResolvers<Response>();
  const fetch = vi.fn(async (input: string, options: RequestInit) => {
    const headers = new Headers(options.headers);
    expect(options.mode).toBe("same-origin");
    const request = JSON.parse(String(options.body));
    expect(input).toBe(request.operation === "observe" ? "/api/headless/browser/observe" : "/api/headless/browser/consent");
    expect(headers.get("x-organization-id")).toBe("fixture-org");
    if (request.operation === "register") {
      expect(headers.has("x-aisb-headless-document")).toBe(false);
      return reply({target, proof});
    }
    expect(headers.get("x-aisb-headless-document")).toBe(proof);
    if (request.operation === "observe") return reply({status: "ready", request: pending});
    if (request.operation === "accept" || request.operation === "ready") return reply(grant);
    if (request.operation === "revoke") { revoked = true; return held.promise; }
    retired = true;
    expect(options.keepalive).toBe(true);
    return reply({ok: true});
  });
  vi.stubGlobal("fetch", fetch);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  function Fixture() {
    const control = useManagedBrowserTakeover(target.workspaceId, "fixture-org", false);
    return <WindowTakeoverProvider control={control}><button>Human action</button><WindowTakeoverControls /></WindowTakeoverProvider>;
  }
  try {
    await act(async () => {root.render(<Fixture />);});
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Automation takeover request");
    await act(async () => {click("Accept automation takeover");});
    expect(document.body.textContent).toContain("Automation controls this window.");
    await act(async () => {click("Revoke automation takeover");});
    expect(revoked).toBe(true);
    expect(document.body.textContent).toContain("You have control of this window.");
    expect(document.body.textContent).not.toContain("Automation controls this window.");
    await act(async () => {hide(true);});
    expect(retired).toBe(true);
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem(localStorage.key(0)!)).toBe("fixture-browser-token");
  } finally {
    held.resolve(reply({ok: true}));
    await act(async () => {root.unmount();});
    container.remove();
  }
});

it("recovers consent after the server reaches temporary registration capacity", async () => {
  vi.useFakeTimers();
  hide(false);
  pairedDeviceTokenStore.setToken("fixture-browser-token");
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (_input: string, options: RequestInit) => {
    const {operation} = JSON.parse(String(options.body));
    calls.push(operation);
    if (calls.length === 1) return new Response(null, {status: 503});
    if (operation === "register") return reply({target, proof});
    return reply({status: "ready", request: pending});
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  function Fixture() {
    const control = useManagedBrowserTakeover(target.workspaceId, "fixture-org", false);
    return <WindowTakeoverProvider control={control}><WindowTakeoverControls /></WindowTakeoverProvider>;
  }
  try {
    await act(async () => {root.render(<Fixture />);});
    expect(calls).toEqual(["register"]);
    await act(async () => vi.advanceTimersByTimeAsync(1_500));
    expect(calls).toEqual(["register", "register", "observe"]);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Automation takeover request");
    expect(pairedDeviceTokenStore.getToken()).toBe("fixture-browser-token");
  } finally {
    await act(async () => {root.unmount();});
    container.remove();
  }
});

it("cannot present a delayed observation after the browser credential is replaced", async () => {
  hide(false);
  pairedDeviceTokenStore.setToken("fixture-first-browser-token");
  const held = Promise.withResolvers<Response>();
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (_input: string, options: RequestInit) => {
    const token = new Headers(options.headers).get("authorization");
    const {operation} = JSON.parse(String(options.body));
    calls.push(operation);
    if (token !== "Bearer fixture-first-browser-token") return new Response(null, {status: 403});
    return operation === "register" ? reply({target, proof}) : held.promise;
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  function Fixture() {
    const control = useManagedBrowserTakeover(target.workspaceId, "fixture-org", false);
    return <WindowTakeoverProvider control={control}><WindowTakeoverControls /></WindowTakeoverProvider>;
  }
  try {
    await act(async () => {root.render(<Fixture />);});
    expect(calls).toEqual(["register", "observe"]);
    await act(async () => {pairedDeviceTokenStore.setToken("fixture-new-browser-token");});
    await act(async () => {held.resolve(reply({status: "ready", request: pending}));});
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(calls).toEqual(["register", "observe", "register"]);
  } finally {
    held.resolve(reply({status: "ready"}));
    await act(async () => {root.unmount();});
    container.remove();
  }
});

it("shows the first saved command and withholds a held command and context after local revoke", async () => {
  vi.useFakeTimers();
  hide(false);
  pairedDeviceTokenStore.setToken("fixture-browser-token");
  const lateCommand = Promise.withResolvers<Response>();
  const lateContext = Promise.withResolvers<Response>();
  const intent = {action:"show-run", runId:"fixture.run"};
  const command = {target:grant.target, commandId:id(11), intent, sequence:1, remainingMs:1_000};
  const acknowledged: unknown[] = [];
  const published: unknown[] = [];
  let accepted = false;
  let waitingToPull = false;
  let challengeCalls = 0;
  let revokeCalls = 0;
  let discardFirstAckReply = true;
  vi.stubGlobal("fetch", async (_input: string, options: RequestInit) => {
    const request = JSON.parse(String(options.body));
    switch (request.operation) {
      case "register": return reply({target, proof});
      case "observe": return accepted ? reply({status:"ready", request:{...pending, status:"active"}, lease:grant}, true)
        : reply({status:"ready", request:pending}, true);
      case "accept": return reply(grant);
      case "ready": accepted = true; return reply(grant);
      case "challenge": return ++challengeCalls === 1 ? reply({challenge:id(12)}) : lateContext.promise;
      case "publish": published.push(request.input); return reply({ok:true});
      case "acknowledge":
        acknowledged.push(request.input.receipt);
        if (discardFirstAckReply) {
          discardFirstAckReply = false;
          throw new TypeError("The acknowledgment reply was lost after application.");
        }
        return reply({ok:true});
      case "pull":
        if (request.input.sequence === 1) return reply({status:"command", command, detail:{title:"Saved metadata"}});
        waitingToPull = true;
        return lateCommand.promise;
      case "revoke": revokeCalls++; return reply({ok:true});
      default: return reply({ok:true});
    }
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  function Fixture() {
    const control = useManagedBrowserTakeover(target.workspaceId, "fixture-org", false);
    return <WindowTakeoverProvider control={control}>
      <h1>Existing view</h1>
      {control.presented && <PresentedWindowResource {...control.presented} elementRef={control.presentedElement} />}
      <WindowTakeoverControls />
    </WindowTakeoverProvider>;
  }
  try {
    await act(async () => {root.render(<Fixture />);});
    await act(async () => {click("Accept automation takeover");});
    expect(container.querySelector('[aria-label="Resource shown by automation"]')?.textContent).toContain("Saved metadata");
    await act(async () => vi.advanceTimersByTimeAsync(650));
    const receipt = {sequence:1, commandId:id(11), status:"applied"};
    expect(acknowledged).toEqual([receipt,receipt]);
    expect(waitingToPull).toBe(true);
    expect(challengeCalls).toBe(2);
    expect(published).toEqual([{target:grant.target, challenge:id(12),
      context:{view:"run", ready:true, dirtyNavigationBlocked:false, selection:intent}}]);
    await act(async () => {click("Revoke automation takeover");});
    expect(revokeCalls).toBe(1);
    expect(container.querySelector('[aria-label="Resource shown by automation"]')).toBeNull();
    await act(async () => {
      lateCommand.resolve(reply({status:"command", command:{...command, commandId:id(13), sequence:2},
        detail:{title:"Late saved data"}}));
      lateContext.resolve(reply({challenge:id(14)}));
    });
    expect(acknowledged).toHaveLength(2);
    expect(published).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent).toBe("Existing view");
    expect(container.textContent).not.toContain("Late saved data");
  } finally {
    lateCommand.resolve(reply({status:"empty"}));
    lateContext.resolve(reply({}));
    await act(async () => {root.unmount();});
    container.remove();
  }
});
