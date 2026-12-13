// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import { JSDOM } from "jsdom";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import {
  isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
} from "../../../../contracts/headless";
import { readDesktopPlanApprovalView, type DesktopPlanApprovalDecision } from "../../../../contracts/headless";
import { readManagedBrowserPlanApprovalRequest, readManagedBrowserPlanApprovalValue } from "../../../../contracts/headless";
import { createWorkspaceId } from "../../../../contracts/workspace";
import { HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient, type HeadlessPlanApprovalReference } from "../HeadlessPlanApprovalDialog";

for (const variant of ["local", "provider", "dataset", "result", "context", "rag", "mixed-context", "context-save", "mixed-save", "context-rebuild", "rag-rebuild", "query", "query-alternate"]) test(variant === "query-alternate"
  ? "changing only the question hash changes its displayed approved identity in both channels and modes"
  : variant === "query"
  ? "both approval channels and modes disclose the exact local query, citation-only output and separate permissions"
  : variant.endsWith("rebuild")
  ? `${variant} approval in both channels and modes identifies the saved parent and a new separately reviewed result`
  : variant === "context-save" || variant === "mixed-save"
  ? `${variant} approval in both channels and modes discloses separate reviewed Context saving permissions`
  : variant === "mixed-context"
  ? "mixed RAG and pack plans scope model permissions to their own actions in both channels and modes"
  : variant === "rag"
  ? "both approval channels and modes disclose exact RAG model, device, policy and separate save permissions"
  : variant === "context"
  ? "both approval channels and modes show exact Context sources, settings and separate review/save permissions"
  : variant === "result"
  ? "both approval channels disclose an exact immutable dataset save with no processing or publication permission"
  : variant === "dataset"
  ? "both approval channels show exact dataset mapping, split, processing limits and separate result permission"
  : variant === "provider"
  ? "both app channels disclose provider reads and approve the exact provider save"
  : "both app channels identify the exact file save and approve through the same scoped view", async () => {
  const mixed = variant === "mixed-context" || variant === "mixed-save";
  const contextSave = variant === "context-save" || variant === "mixed-save";
  const query = variant === "query" || variant === "query-alternate";
  const queryDigest = "sha256:" + (variant === "query-alternate" ? "b" : "a").repeat(64);
  const rebuild = variant.endsWith("rebuild");
  const provider = variant === "provider", dataset = variant === "dataset", result = variant === "result", context = variant === "context" || variant === "context-rebuild" || mixed, rag = variant === "rag" || variant === "rag-rebuild" || mixed;
  const hostIncarnationId = "d52c0a60-3384-48ce-80e4-6102898ad428";
  assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const workspaceId = createWorkspaceId("workspace.synthetic");
  const steps: Record<string, unknown>[] = [{
    ...(query ? {operation: "context.query", reference: {workspaceId, contextId: "4de870ce-e5e0-4e48-99c8-bc77026d64d8",
      taskId: "e5e875d7-55db-42e8-93ad-e58fd33bc317", kind: "rag-database", artifactDigest: "sha256:" + "f".repeat(64)},
      queryDigest, modelRecordId: "model.synthetic", modelUpdatedAt: "2026-11-18T00:00:00.000Z",
      maximumResults: 3, embeddingDevice: "cpu"} : context || rag ? {operation: rag ? "context.generate-rag" : "context.generate-pack", name: "Support reference", sources: [
      {kind: "ingestion-file", taskId: "ingestion.synthetic", fileId: "file.synthetic", taskRevision: 4},
      {kind: "dataset-version", datasetId: "support", versionId: "support:1234", versionDigest: "sha256:" + "c".repeat(64), role: "train"}],
      settings: {chunkCharacters: 500, overlapCharacters: 50, maximumChunks: 100, textFields: ["question", "answer"],
        ...(rag ? {kind: "rag-database", modelRecordId: "model.synthetic", modelUpdatedAt: "2026-11-18T00:00:00.000Z", device: "cpu", batchSize: 4,
          sourceChecks: {preset: "strict", allowedLanguages: ["en"], requireLicenseMetadata: true, requireConsentMetadata: true, includeSourceAttribution: false}}
          : {kind: "markdown-context-pack", cleaningPreset: "strict"})}}
      : contextSave ? {operation: "context.save-result", taskId: "26a7ce63-a472-4779-876a-58500d26b971",
      reportFingerprint: "a".repeat(64), name: "Reviewed support context"}
      : result ? {operation: "data.save-prepared-dataset", taskId: "26a7ce63-a472-4779-876a-58500d26b971",
      reportFingerprint: "a".repeat(64), outputBaseName: "Reviewed support answers"}
      : dataset ? {operation: "data.prepare-local-dataset", sources: [{taskId: "ingestion.synthetic", fileId: "file.synthetic", taskRevision: 4}],
      recipe: {kind: "provided-instruction-rows-v1", inputColumn: "question", outputColumn: "answer"},
      split: {trainRatio: 0.8, validationRatio: 0.1, testRatio: 0.1, seed: 42}, qualityPreset: "recommended"}
      : {operation: provider ? "data.save-provider-source" : "data.save-local-source", taskId: "ingestion.synthetic", fileId: "file.synthetic", taskRevision: 4}),
    idempotencyKey: "e6b5f077-1a85-4ca3-8067-34f8aa6086da",
  }];
  if (rebuild) steps[0].rebuildOf = {workspaceId, contextId: "4de870ce-e5e0-4e48-99c8-bc77026d64d8",
    taskId: "e5e875d7-55db-42e8-93ad-e58fd33bc317", kind: rag ? "rag-database" : "markdown-context-pack",
    artifactDigest: "sha256:" + "f".repeat(64)};
  if (mixed) steps.push({operation: "context.generate-pack", name: "Support reference", sources: steps[0].sources,
    idempotencyKey: "e6b5f077-1a85-4ca3-8067-34f8aa6086db", settings: {kind: "markdown-context-pack", cleaningPreset: "strict",
      chunkCharacters: 500, overlapCharacters: 50, maximumChunks: 100, textFields: ["question", "answer"]}});
  if (variant === "mixed-save") steps.push({operation: "context.save-result", taskId: "26a7ce63-a472-4779-876a-58500d26b971",
    reportFingerprint: "a".repeat(64), name: "Reviewed support context", idempotencyKey: "e6b5f077-1a85-4ca3-8067-34f8aa6086dc"});
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps}, hostIncarnationId, { allowLocalFileSave: true, allowProviderFileSave: provider, allowLocalDatasetPreparation: dataset,
    allowDatasetResultSave: result, allowContextPackGeneration: context, allowContextRagGeneration: rag, allowContextResultSave: contextSave,
    allowContextQuery: query });
  assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const selection = { workspaceId, fingerprint, registeredClientId: "83739bf2-c08e-4d9d-ad84-da05ae2d17f3" };
  const viewId = "36c91778-901d-4e0b-8e71-329157e9d79f";
  const expiresAt = Date.now() + 60_000;
  const state = { fingerprint, revision: 1, stepCount: parsed.requests.length, approvedSteps: 0, expiresAt, status: "pending" as const };
  const view = readDesktopPlanApprovalView({ selection, viewId, preview: parsed.preview, state }, selection);
  assert.ok(view);
  assert.equal(readDesktopPlanApprovalView({ selection, viewId, preview: parsed.preview, state }, selection,
    { allowLocalFileSave: false, allowDatasetResultSave: false, allowContextResultSave: false }), undefined);
  const managed = readManagedBrowserPlanApprovalRequest({ operation: "open", selection,
    document: { hostIncarnationId, workspaceId, windowId: "f57979a4-41e3-489f-b32b-40452707c441",
      uiIncarnationId: "90583b7a-16a4-4478-b28d-ec9f3349175c" } });
  assert.ok(managed);
  assert.equal(readManagedBrowserPlanApprovalValue(managed, view), undefined);
  const dom = new JSDOM("<body><div id='app'></div></body>", { pretendToBeVisual: true });
  const globals = { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true };
  const original = Object.fromEntries(Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  try {
    for (const surface of ["popup", "chat"] as const) for (const mode of (context || rag || contextSave || query ? ["each-change", "whole-plan"] : ["each-change"]) as ("each-change" | "whole-plan")[]) {
      const decisions: DesktopPlanApprovalDecision[] = [];
      const client: HeadlessPlanApprovalClient = {
        async list(workspace) { assert.equal(workspace, workspaceId); return [{ ...selection, expiresAt }]; },
        async open(target) { assert.deepEqual(target, selection); return view; },
        async decide(decision) { decisions.push(decision); return { ...state, revision: 2, approvedSteps: mode === "whole-plan" ? state.stepCount : 1,
          status: mode === "whole-plan" || state.stepCount === 1 ? "approved" : "pending", mode }; },
        async dismiss() {},
      };
      const root = createRoot(dom.window.document.getElementById("app")!);
      const button = (label: string, exact = true) => {
        const matching = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(item =>
          exact ? item.textContent?.trim() === label : item.textContent?.trim().startsWith(label));
        assert.ok(matching, `Expected button: ${label}`);
        return matching;
      };
      try {
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId}
          workspaceName="Synthetic workspace" client={client} surface={surface} />));
        await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
        await act(async () => button("Review request " + fingerprint.slice(0, 8), false).click());
        const changes = dom.window.document.querySelector('[aria-label="Requested changes"]');
        const permissions = dom.window.document.querySelector('[aria-label="Permissions and limits"]');
        assert.match(permissions?.textContent ?? "", query ? /Search the exact saved RAG database/ : rag ? /Build a RAG database/ : context ? /Prepare a Markdown Context pack/ : contextSave ? /Save only the reviewed Context result/ : result ? /Save the reviewed task output/ : dataset ? /Process the listed saved local files/ : /Save the listed files in this workspace/);
        assert.match(changes?.textContent ?? "", query ? /Search a saved RAG database/ : rebuild ? rag ? /Rebuild RAG database: Support reference/ : /Rebuild Context pack: Support reference/ : rag ? /Build RAG database: Support reference/ : context ? /Prepare Context pack: Support reference/ : contextSave ? /Save reviewed Context: Reviewed support context/ : result ? /Save reviewed dataset: Reviewed support answers/ : dataset ? /Prepare a dataset from saved local files/ : provider
          ? /Save the selected Hugging Face source in Data/ : /Save the selected file in Data/);
        if (rebuild) {
          assert.match(changes?.textContent ?? "", /Saved Context: 4de870ce-e5e0-4e48-99c8-bc77026d64d8/);
          assert.match(changes?.textContent ?? "", /Original task: e5e875d7-55db-42e8-93ad-e58fd33bc317/);
          assert.match(changes?.textContent ?? "", /Create a new result with the original sources and settings/);
          assert.match(changes?.textContent ?? "", /Keep the saved Context unchanged/);
        }
        if (provider) {
          assert.match(permissions?.textContent ?? "", /using your saved provider access/);
          assert.doesNotMatch(permissions?.textContent ?? "", /No outside service calls/);
        }
        if (result) {
          assert.match(changes?.textContent ?? "", /Preparation task: 26a7ce63-a472-4779-876a-58500d26b971/);
          assert.match(changes?.textContent ?? "", new RegExp("Approved quality report: " + "a".repeat(64)));
          assert.match(permissions?.textContent ?? "", /immutable dataset version/);
          assert.match(permissions?.textContent ?? "", /Saving this dataset makes no model calls\. No outside publication\. No second processing run/);
          assert.doesNotMatch(permissions?.textContent ?? "", /Process the listed|Save the listed files/);
        } else if (!query && (!contextSave || mixed)) {
          assert.match(changes?.textContent ?? "", /File reference file\.synthetic/);
          assert.match(changes?.textContent ?? "", /Upload ingestion\.synthetic, version 4/);
        }
        if (contextSave) {
          assert.match(changes?.textContent ?? "", /26a7ce63-a472-4779-876a-58500d26b971/);
          assert.match(changes?.textContent ?? "", new RegExp("a".repeat(64)));
          assert.match(permissions?.textContent ?? "", /64 MiB/);
          assert.match(permissions?.textContent ?? "", /This save starts no model or processing task/);
          assert.doesNotMatch(permissions?.textContent ?? "", /Save the listed files|immutable dataset version/);
        }
        if (query) {
          assert.ok(changes?.textContent?.includes(`Question fingerprint: ${queryDigest}`));
          assert.ok(!changes?.textContent?.includes("sha256:" + (variant === "query-alternate" ? "a" : "b").repeat(64)), "Different questions must not share a displayed fingerprint.");
          assert.match(permissions?.textContent ?? "", /64 MiB of saved data and 2,000 question characters/);
          assert.match(permissions?.textContent ?? "", /app does not save its text/);
          assert.match(permissions?.textContent ?? "", /only source references, scores and citation locations/);
          assert.match(permissions?.textContent ?? "", /Model downloads, installation and window control need separate permission/);
          assert.match(changes?.textContent ?? "", /Saved Context: 4de870ce-e5e0-4e48-99c8-bc77026d64d8/);
          assert.match(changes?.textContent ?? "", /Model record: model.synthetic/);
          assert.match(changes?.textContent ?? "", /Device: cpu\. Return at most 3 citation results/);
          assert.doesNotMatch(changes?.textContent ?? "", /excerpt|localModelReference|private\/model|Synthetic private question/);
        }
        if (dataset) {
          assert.match(permissions?.textContent ?? "", /4 files, 4 MiB per file, 16 MiB total and 1,000 rows per file/);
          assert.match(permissions?.textContent ?? "", /saving and publication need separate permission/);
          assert.match(changes?.textContent ?? "", /Input column: question\. Output column: answer/);
          assert.match(changes?.textContent ?? "", /80% training, 10% validation, 10% test\. Seed: 42/);
        }
        if (context) {
          assert.match(permissions?.textContent ?? "", /4 sources, 4 MiB per source, 16 MiB total and 1,000 text chunks/);
          assert.match(permissions?.textContent ?? "", /Preparing this Markdown pack makes no model calls and installs no models/);
          assert.match(permissions?.textContent ?? "", /Review the result before a separate request to save it/);
          assert.match(permissions?.textContent ?? "", /unknown terms stay unknown/);
          assert.doesNotMatch(permissions?.textContent ?? "", /Save the listed files|immutable dataset version/);
          assert.match(changes?.textContent ?? "", /Dataset support\. Saved version support:1234\. Part: train/);
          assert.match(changes?.textContent ?? "", /Text fields: question, answer/);
          assert.match(changes?.textContent ?? "", /Cleaning: strict\. Chunk size: 500 characters\. Overlap: 50 characters\. Maximum chunks: 100/);
          assert.match(changes?.textContent ?? "", /No summarization or model calls/);
        }
        if (rag) {
          assert.match(permissions?.textContent ?? "", /4 sources, 4 MiB per source, 16 MiB total and 1,000 text chunks/);
          assert.match(permissions?.textContent ?? "", /existing local safe-weight files/);
          assert.match(permissions?.textContent ?? "", /Model downloads, installation and outside publication need separate permission/);
          assert.doesNotMatch(permissions?.textContent ?? "", /No model calls/);
          assert.match(changes?.textContent ?? "", /Model record: model\.synthetic\. Saved at 2026-11-18T00:00:00.000Z/);
          assert.match(changes?.textContent ?? "", /Device: cpu\. Embedding batch size: 4/);
          assert.match(changes?.textContent ?? "", /Source checks: strict\. Languages: en/);
          assert.match(changes?.textContent ?? "", /Require license: Yes\. Require consent: Yes\. Include source attribution: No/);
          assert.match(changes?.textContent ?? "", /Use local embeddings/);
          assert.doesNotMatch(changes?.textContent ?? "", /localModelReference|private\/model/);
        }
        if (mode === "whole-plan") await act(async () => {
          const radio = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
            .find(element => element.parentElement?.textContent?.includes("Approve all listed changes"));
          assert.ok(radio); radio.click();
        });
        await act(async () => button(mode === "whole-plan" ? "Approve all changes" : "Approve change 1").click());
        assert.deepEqual(decisions, [{ selection, viewId, expectedRevision: 1,
          decision: mode === "whole-plan" ? {kind: "approve", mode} : { kind: "approve", mode, step: 1 } }]);
      } finally { await act(async () => root.unmount()); }
    }
  } finally {
    for (const [name, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    dom.window.close();
  }
});


async function withPermissionReference(surface: "popup" | "chat", run: (fixture: {
  reference: HeadlessPlanApprovalReference;
  view: NonNullable<ReturnType<typeof readDesktopPlanApprovalView>>;
  render: (reference?: HeadlessPlanApprovalReference) => Promise<void>;
  open: () => Promise<void>;
  button: (text: string) => HTMLButtonElement;
  calls: {listed: number; opened: unknown[]; dismissed: string[]; decisions: DesktopPlanApprovalDecision[]};
  state: {current: boolean; entries: readonly import("../../../../contracts/headless").DesktopPlanApprovalListEntry[];
    afterDecision?: () => void;
    open: () => Promise<NonNullable<ReturnType<typeof readDesktopPlanApprovalView>> | undefined>};
  document: Document;
}) => Promise<void>) {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.permission-reference");
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: [
    {operation: "data.save-local-source", taskId: "ingestion.synthetic", fileId: "file.synthetic", taskRevision: 1, idempotencyKey: randomUUID()},
    {operation: "data.save-local-source", taskId: "ingestion.second", fileId: "file.second", taskRevision: 1, idempotencyKey: randomUUID()},
  ]}, host, {allowLocalFileSave: true});
  assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const selection = {workspaceId, fingerprint, registeredClientId: randomUUID()}, expiresAt = Date.now() + 60000;
  const view = readDesktopPlanApprovalView({selection, viewId: randomUUID(), preview: parsed.preview,
    state: {fingerprint, revision: 1, stepCount: 2, approvedSteps: 0, expiresAt, status: "pending"}}, selection);
  assert.ok(view);
  const state = {current: true, entries: [{...selection, expiresAt}] as readonly import("../../../../contracts/headless").DesktopPlanApprovalListEntry[],
    open: async (): Promise<typeof view | undefined> => view, afterDecision: undefined as (() => void) | undefined};
  const calls = {listed: 0, opened: [] as unknown[], dismissed: [] as string[], decisions: [] as DesktopPlanApprovalDecision[]};
  const client: HeadlessPlanApprovalClient = {
    async list() {calls.listed++; return state.entries;},
    async open(request) {calls.opened.push(request); return state.open();},
    async dismiss(id) {calls.dismissed.push(id);},
    async decide(decision, displayed) {
      assert.equal(displayed, view.state); calls.decisions.push(decision);
      state.afterDecision?.();
      const choice = decision.decision;
      assert.equal(choice.kind, "approve");
      if (choice.kind !== "approve") throw Error("Unexpected controlled decision.");
      return {...view.state, revision: 2, mode: choice.mode, approvedSteps: choice.mode === "whole-plan" ? 2 : 1,
        status: choice.mode === "whole-plan" ? "approved" : "pending"};
    },
  };
  const reference: HeadlessPlanApprovalReference = {requestKey: randomUUID(), hostIncarnationId: host, selection,
    expectedRevision: 1, expiresAt, isCurrent: () => state.current};
  const dom = new JSDOM("<body><div id='app'></div></body>", {pretendToBeVisual: true});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  const root = createRoot(dom.window.document.getElementById("app")!);
  const button = (text: string) => {
    const found = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent?.trim() === text);
    assert.ok(found, "Missing expected action: " + text); return found;
  };
  const render = async (selected = reference) => act(async () => root.render(<HeadlessPlanApprovalDialog
    workspaceId={workspaceId} workspaceName="Reference workspace" client={client} surface={surface} reference={selected}/>));
  try {
    await render();
    await run({reference, view, state, calls, render, button, document: dom.window.document,
      open: async () => act(async () => button(surface === "popup" ? "Review this plan" : "Open plan approval chat").click())});
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key);
    }
    dom.window.close();
  }
}

for (const surface of ["popup", "chat"] as const) for (const mode of ["whole-plan", "each-change"] as const)
  test(`a permission reference opens only its original ${surface} review and preserves ${mode} decisions`, async () => {
    await withPermissionReference(surface, async f => {
      await f.open();
      assert.equal(f.calls.listed, 1); assert.deepEqual(f.calls.opened, [f.view.selection]); assert.deepEqual(f.calls.decisions, []);
      assert.ok(f.document.querySelector('[aria-label="Permissions and limits"]'));
      assert.match(f.document.body.textContent ?? "", /File reference file\.synthetic/);
      assert.match(f.document.body.textContent ?? "", /File reference file\.second/);
      if (mode === "whole-plan") await act(async () => {
        const radio = Array.from(f.document.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
          .find(node => node.parentElement?.textContent?.includes("Approve all listed changes")); assert.ok(radio); radio.click();
      });
      await act(async () => f.button(mode === "whole-plan" ? "Approve all changes" : "Approve change 1").click());
      assert.deepEqual(f.calls.decisions, [{selection: f.view.selection, viewId: f.view.viewId, expectedRevision: 1,
        decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}}]);
      assert.match(f.document.body.textContent ?? "", /Your decision was recorded/);
      assert.equal(f.calls.opened.length, 1, "A reference cannot automatically adopt the next revision.");
      assert.ok(!Array.from(f.document.querySelectorAll("button")).some(node => /^Approve /.test(node.textContent?.trim() ?? "")));
    });
  });

for (const failure of ["missing", "foreign-client", "foreign-workspace", "changed-host", "changed-selection", "changed-revision", "expired", "revoked-open", "lost-open"] as const)
  test(`permission references with ${failure} state cannot display or decide another review`, async () => {
    await withPermissionReference("popup", async f => {
      if (failure === "missing") f.state.entries = [];
      if (failure === "foreign-client") f.state.entries = [{...f.state.entries[0], registeredClientId: randomUUID()}];
      if (failure === "foreign-workspace") f.state.entries = [{...f.state.entries[0], workspaceId: createWorkspaceId("workspace.foreign")}];
      if (failure === "changed-host") f.state.open = async () => ({...f.view,
        preview: {...f.view.preview, hostIncarnationId: "11111111-1111-4111-8111-111111111111" as typeof f.view.preview.hostIncarnationId}});
      if (failure === "changed-selection") f.state.open = async () => ({...f.view, selection: {...f.view.selection, registeredClientId: randomUUID()}});
      if (failure === "changed-revision") f.state.open = async () => ({...f.view, state: {...f.view.state, revision: 2}});
      if (failure === "expired") await f.render({...f.reference, expiresAt: Date.now() - 1});
      if (failure === "revoked-open") f.state.open = async () => {f.state.current = false; return f.view;};
      if (failure === "lost-open") f.state.open = async () => undefined;
      await f.open();
      assert.match(f.document.body.textContent ?? "", /request is unavailable/);
      assert.equal(f.document.querySelector('[aria-label="Permissions and limits"]'), null);
      assert.deepEqual(f.calls.decisions, []);
      if (["missing", "foreign-client", "foreign-workspace", "expired"].includes(failure)) assert.deepEqual(f.calls.opened, []);
      if (failure === "expired") assert.equal(f.calls.listed, 0);
      if (["changed-host", "changed-selection", "changed-revision", "revoked-open"].includes(failure))
        assert.deepEqual(f.calls.dismissed, [f.view.viewId]);
    });
  });

test("a withdrawn reference refuses an old approval click without a decision or automatic retry", async () => {
  await withPermissionReference("popup", async f => {
    await f.open(); f.state.current = false;
    await act(async () => f.button("Approve change 1").click());
    assert.deepEqual(f.calls.decisions, []); assert.equal(f.calls.listed, 1); assert.equal(f.calls.opened.length, 1);
  });
});

test("a replacement question retires a held native permission view without adopting its reply", async () => {
  await withPermissionReference("popup", async f => {
    let resolve!: (view: typeof f.view) => void;
    f.state.open = () => new Promise(done => {resolve = done;});
    await f.open(); assert.equal(f.calls.opened.length, 1);
    await f.render({...f.reference, requestKey: randomUUID()});
    await act(async () => resolve(f.view));
    assert.equal(f.document.querySelector('[aria-label="Permissions and limits"]'), null);
    assert.deepEqual(f.calls.dismissed, [f.view.viewId]); assert.deepEqual(f.calls.decisions, []);
  });
});

test("a decision reply after reference withdrawal is withheld without repeating the original decision", async () => {
  await withPermissionReference("popup", async f => {
    await f.open(); f.state.afterDecision = () => {f.state.current = false;};
    await act(async () => f.button("Approve change 1").click());
    assert.equal(f.calls.decisions.length, 1); assert.equal(f.calls.opened.length, 1); assert.equal(f.calls.listed, 1);
    assert.deepEqual(f.calls.dismissed, [f.view.viewId]);
    assert.match(f.document.body.textContent ?? "", /request is unavailable/);
    assert.doesNotMatch(f.document.body.textContent ?? "", /Your decision was recorded/);
  });
});

test("exact resource limits remain visible in both training approval channels and modes", async () => {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.training-resources-ui");
  const resourcePolicy = {schema: "headless-training-resource-policy-v1", memoryBytes: 4 * 1024 ** 3,
    maximumModelBytes: 2 * 1024 ** 3, maximumResultBytes: 1024 ** 3, maximumDurationSeconds: 690,
    minimumFreeDiskBytes: 512 * 1024 ** 2, policyDigest: "sha256:" + "a".repeat(64)};
  const caps = {allowLocalFileSave: false, allowModelTraining: true};
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: [
    {operation: "models.train", idempotencyKey: randomUUID(), name: "Resource-limited trial",
      model: {modelRecordId: "model.synthetic", updatedAt: "2026-11-21T00:00:00.000Z"},
      dataset: {datasetId: "dataset.synthetic", versionId: "version.synthetic", versionDigest: "sha256:" + "b".repeat(64)},
      training: {trainingTask: "llm-instruction", method: "lora", commonParameters: {maxSteps: 8, seed: 0}}, resourcePolicy}]}, host, caps);
  assert.ok(parsed.ok); assert.equal(parsed.preview.version, "aisb-build-plan-preview-v15");
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const selection = {workspaceId, fingerprint, registeredClientId: randomUUID()}, viewId = randomUUID(), expiresAt = Date.now() + 60000;
  const state = {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt, status: "pending" as const};
  const packet = {selection, viewId, preview: parsed.preview, state};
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
      const client: HeadlessPlanApprovalClient = {
        async list() {return [{...selection, expiresAt}];}, async open() {return view;}, async dismiss() {},
        async decide(decision) {decisions.push(decision); return {...state, revision: 2, mode, approvedSteps: 1, status: "approved"};},
      };
      const root = createRoot(dom.window.document.getElementById("app")!);
      const button = (text: string, prefix = false) => {
        const found = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(b =>
          prefix ? b.textContent?.trim().startsWith(text) : b.textContent?.trim() === text);
        assert.ok(found, "Missing expected action: " + text); return found;
      };
      try {
        await act(async () => root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Training workspace" client={client} surface={surface} />));
        await act(async () => button(surface === "popup" ? "Review plan requests" : "Open plan approval chat").click());
        await act(async () => button("Review request " + fingerprint.slice(0, 8), true).click());
        const limits = dom.window.document.querySelector('[aria-label="Training resource limits"]')?.textContent ?? "";
        for (const [label, mib] of [["Maximum RAM", 4096], ["Maximum model copy", 2048], ["Maximum result files", 1024], ["Free disk space to keep", 512]] as const)
          assert.ok(limits.includes(label + ": " + mib.toLocaleString() + " MiB."));
        assert.match(limits, /Maximum runtime: 11 minutes 30 seconds/);
        assert.match(limits, /does not reserve this RAM at startup/);
        assert.match(limits, /open Settings, then Runtime/); assert.match(limits, /Restart the app and request a new plan/);
        assert.match(dom.window.document.body.textContent ?? "", /Runtime and resource checks are still required/);
        assert.deepEqual(decisions, [], "Inspecting limits cannot grant authority.");
        if (mode === "whole-plan") await act(async () => {
          const radio = [...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
            .find(r => r.parentElement?.textContent?.includes("Approve all listed changes")); assert.ok(radio); radio.click();
        });
        await act(async () => button(mode === "whole-plan" ? "Approve all changes" : "Approve change 1").click());
        assert.deepEqual(decisions, [{selection, viewId, expectedRevision: 1,
          decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}}]);
      } finally {await act(async () => root.unmount());}
    }
  } finally {
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key);
    }
    dom.window.close();
  }
});
