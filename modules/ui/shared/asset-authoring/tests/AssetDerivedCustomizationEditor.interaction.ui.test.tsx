// @vitest-environment jsdom
import { act, Suspense, startTransition } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssetDerivedCustomizationEditor, type AssetDerivedCustomizationClient } from "../AssetDerivedCustomizationEditor";
import { NotificationTestHarness, readNotificationMessages } from "../../notifications/tests/NotificationTestHarness";
import { ASSET_STUDIO_LIMITS } from "../../../../contracts/asset-studio";
import {createFixture as savedFixture} from "../../../../application/use-cases/asset-authoring/tests/asset-derived-customization-fixture";
import {ReadAssetDerivedCustomizationDraftViewUseCase} from "../../../../application/use-cases/asset-authoring";
import {WindowTakeoverProvider} from "../../takeover/WindowTakeoverContext";
import {createWindowDraftHandoffRegistry} from "../../takeover/windowDraftHandoffRegistry";
import {createWindowTakeoverController} from "../../takeover/windowTakeoverController";

async function actualSavedPresentation() {
  const f = await savedFixture();
  const made = await f.workflow.create({workspaceId: f.workspaceA, baseDefinitionRef: f.baseRef,
    baseImplementationReleaseId: f.releaseId, derivedDefinitionRef: f.derivedRef,
    semanticPatch: {"display-name": "Saved monthly report", "default-configuration": {account: "Checking"}},
    sourceChanges: [{operation: "upsert", path: "backend/logic.ts", content: "export const report = 'saved';"},
      {operation: "delete", path: "frontend/styles.css"},
      {operation: "upsert", path: "backend/new-report.ts", role: "backend-logic", mediaType: "text/typescript", content: "export const month = 'January';"}],
    actorId: "fixture.author"});
  if (made.kind !== "success") throw new Error("Saved fixture did not create.");
  const view = await new ReadAssetDerivedCustomizationDraftViewUseCase({workspaceAccess: {async authorize() {}},
    customizations: f.constructorOptions.customizations, targets: f.targets, artifacts: f.artifacts}).execute({
      workspaceId: f.workspaceA, customizationId: made.value.customizationId, expectedRevision: made.value.revision});
  if (!view) throw new Error("Saved fixture did not reopen.");
  return view;
}

(globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean}).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let container: HTMLDivElement;
afterEach(() => {act(() => root?.unmount()); container?.remove(); root = undefined;});
function deferred<T = any>() {let resolve!: (value: T) => void, reject!: (error: Error) => void; const promise = new Promise<T>((yes, no) => {resolve = yes; reject = no;}); return {promise, resolve, reject};}
function target(name: string, workspaceId = "a") {return {workspaceId, displayName: name, description: "Synthetic target", sourceKind: "workspace-imported-asset", definitionRef: {kind: "asset-definition-version", id: `asset.${name}`, version: "1.0.0"}, implementationReleaseId: `implementation-release.${name}`, eligibility: {eligible: true, code: "eligible", message: "Ready"}, resources: {total: 0, editable: 0, frontendStructure: 0, frontendStyle: 0, backendLogic: 0, other: 0}};}
const listed = (...items: any[]) => ({ok: true, value: {items}});
function client(overrides: Record<string, unknown> = {}) {return {listCustomizationTargets: vi.fn().mockResolvedValue(listed()), listDerivedCustomizations: vi.fn().mockResolvedValue(listed()), ...overrides} as unknown as AssetDerivedCustomizationClient;}
async function render(workspaceId: string, source: AssetDerivedCustomizationClient, initialTarget?: {definitionId: string; version: string}) {
  if (!root) {container = document.createElement("div"); document.body.append(container); root = createRoot(container);}
  await act(async () => root!.render(<Suspense fallback={<p>Pending replacement</p>}><NotificationTestHarness><AssetDerivedCustomizationEditor workspaceId={workspaceId} client={source} initialTarget={initialTarget} /></NotificationTestHarness></Suspense>));
}
function searchButton() {return [...container.querySelectorAll("button")].find(button => button.textContent?.trim() === "Search")!;}
async function search(text: string) {
  const input = container.querySelector<HTMLInputElement>('.asset-customizer__search input[type="search"]')!;
  await act(async () => {Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text); input.dispatchEvent(new Event("input", {bubbles: true}));});
  await act(async () => searchButton().click());
}

describe("customization asynchronous reads", () => {
  it("marks no unavailable target as selected, then associates one exact version and release", async () => {
    const blocked = (name: string) => ({
      ...target(name), implementationReleaseId: undefined,
      eligibility: { eligible: false, message: "No backing resources" },
    });
    const exact = target("same");
    const alternate = { ...exact, definitionRef: { ...exact.definitionRef, version: "2.0.0" } };
    const read = vi.fn().mockResolvedValue({ ok: true, value: detail("same") });
    await render("a", client({
      listCustomizationTargets: vi.fn().mockResolvedValue(listed(blocked("one"), blocked("two"), exact, alternate)),
      readCustomizationTarget: read,
    }));
    const choices = [...container.querySelectorAll<HTMLButtonElement>(".asset-customizer__target")];
    const pressed = () => choices.map(choice => choice.getAttribute("aria-pressed"));
    expect(pressed()).toEqual(["false", "false", "false", "false"]);
    expect(choices.map(choice => choice.disabled)).toEqual([true, true, false, false]);
    expect(read).not.toHaveBeenCalled();
    choices[2]!.focus();
    await act(async () => choices[2]!.click());
    expect(document.activeElement).toBe(choices[2]);
    expect(pressed()).toEqual(["false", "false", "true", "false"]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith({
      workspaceId: "a", definitionRef: exact.definitionRef, implementationReleaseId: exact.implementationReleaseId,
    });
  });

  for (const moved of [false, true]) {
    it(moved ? "leaves focus in Search after a refused release read" : "restores the initiating release after a delayed read disables it", async () => {
      const selection = deferred();
      const read = vi.fn().mockReturnValue(selection.promise);
      await render("a", client({
        listCustomizationTargets: vi.fn().mockResolvedValue(listed(target("first"), target("same"))),
        readCustomizationTarget: read,
      }));
      const button = container.querySelectorAll<HTMLButtonElement>(".asset-customizer__target")[1]!;
      const search = container.querySelector<HTMLInputElement>('.asset-customizer__search input[type="search"]')!;
      button.focus();
      await act(async () => button.click());
      expect(button.disabled).toBe(true);
      // jsdom does not blur a button when it becomes disabled.
      search.focus();
      if (!moved) search.blur();
      expect(document.activeElement).toBe(moved ? search : document.body);
      await act(async () => selection.resolve(moved
        ? { ok: false, error: { message: "Release unavailable" } }
        : { ok: true, value: detail("second") }));
      expect(button.disabled).toBe(false);
      expect(document.activeElement).toBe(moved ? search : button);
      expect(button.getAttribute("aria-pressed")).toBe(moved ? "false" : "true");
      expect(read).toHaveBeenCalledTimes(1);
    });
  }

  it("keeps the exact proposed implementation visible for two releases of one definition", async () => {
    const first = target("same");
    const second = { ...first, implementationReleaseId: "implementation-release.next" };
    const read = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: detail("same") })
      .mockResolvedValueOnce({ ok: true, value: { ...detail("same"), implementationReleaseId: second.implementationReleaseId } });
    await render("a", client({
      listCustomizationTargets: vi.fn().mockResolvedValue(listed(first, second)), readCustomizationTarget: read,
    }));
    const controls = [...container.querySelectorAll<HTMLButtonElement>(".asset-customizer__target")];
    expect(controls[0]!.textContent).toContain(first.implementationReleaseId);
    expect(controls[1]!.textContent).toContain(second.implementationReleaseId);
    await act(async () => controls[0]!.click());
    await act(async () => controls[1]!.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    const prompt = document.getElementById(dialog.getAttribute("aria-describedby")!);
    expect(dialog.contains(prompt)).toBe(true);
    expect(prompt?.textContent).toContain(second.implementationReleaseId);
    expect(prompt?.textContent).not.toContain(first.implementationReleaseId);
    expect(read).toHaveBeenCalledTimes(1);
    await click("Change asset");
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenLastCalledWith({
      workspaceId: "a", definitionRef: second.definitionRef, implementationReleaseId: second.implementationReleaseId,
    });
    expect(controls.map(choice => choice.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
  });

  it("keeps the user's exact search when the older default list arrives later", async () => {
    const older = deferred();
    const list = vi.fn().mockImplementationOnce(() => older.promise).mockResolvedValueOnce(listed(target("latest")));
    await render("a", client({listCustomizationTargets: list}));
    await search("latest");
    expect(container.querySelector(".asset-customizer__targets")?.textContent).toContain("latest");
    await act(async () => older.resolve(listed(target("older-default"))));
    expect(container.querySelector(".asset-customizer__targets")?.textContent).toContain("latest");
    expect(container.querySelector(".asset-customizer__targets")?.textContent).not.toContain("older-default");
    expect(list.mock.calls[1][0].text).toBe("latest");
    expect(container.textContent).not.toContain("Loading customization targets");
  });

  it("ignores old workspace targets and rejected history without stale feedback", async () => {
    const oldTargets = deferred(), oldHistory = deferred();
    const source = client({
      listCustomizationTargets: vi.fn(({workspaceId}) => workspaceId === "a" ? oldTargets.promise : Promise.resolve(listed(target("current-b", "b")))),
      listDerivedCustomizations: vi.fn(({workspaceId}) => workspaceId === "a" ? oldHistory.promise : Promise.resolve(listed())),
    });
    await render("a", source); await render("b", source);
    await act(async () => {oldTargets.resolve(listed(target("old-a"))); oldHistory.reject(new Error("private transport detail"));});
    expect(container.querySelector(".asset-customizer__targets")?.textContent).toContain("current-b");
    expect(container.textContent).not.toContain("old-a"); expect(readNotificationMessages(container)).toEqual([]);
  });

  it("keeps the latest search loading when an older request rejects", async () => {
    const old = deferred(), latest = deferred();
    const list = vi.fn().mockImplementationOnce(() => old.promise).mockImplementationOnce(() => latest.promise);
    await render("a", client({listCustomizationTargets: list}));
    expect(searchButton().disabled).toBe(false);
    await search("latest");
    await act(async () => old.reject(new Error("private old query detail")));
    expect(container.textContent).toContain("Loading customization targets");
    expect(readNotificationMessages(container)).toEqual([]);
    await act(async () => latest.resolve(listed(target("latest"))));
    expect(container.querySelector(".asset-customizer__targets")?.textContent).toContain("latest");
    expect(container.textContent).not.toContain("Loading customization targets");
  });

  it("recovers from a rejected target query and does not reveal transport detail", async () => {
    const list = vi.fn().mockRejectedValueOnce(new Error("private transport detail")).mockResolvedValueOnce(listed(target("recovered")));
    await render("a", client({listCustomizationTargets: list}));
    expect(container.textContent).not.toContain("Loading customization targets");
    expect(readNotificationMessages(container).join(" ")).toContain("Customization targets are unavailable");
    expect(container.innerHTML).not.toContain("private transport detail");
    await search("recovered"); expect(container.querySelector(".asset-customizer__targets")?.textContent).toContain("recovered");
  });

  it("discards an old workspace detail response and releases the current search controls", async () => {
    const detail = deferred();
    const source = client({listCustomizationTargets: vi.fn(({workspaceId}) => Promise.resolve(listed(target(`choice-${workspaceId}`, workspaceId)))), readCustomizationTarget: vi.fn(() => detail.promise)});
    await render("a", source);
    await act(async () => (container.querySelector(".asset-customizer__target") as HTMLButtonElement).click());
    await render("b", source);
    await act(async () => detail.resolve({ok: true, value: {...target("private-old-a"), backingResources: [], protectedFields: []}}));
    expect(container.textContent).not.toContain("private-old-a"); expect(searchButton().disabled).toBe(false);
    expect(container.querySelector('input[value="asset.private-old-a.custom"]')).toBeNull();
  });
});


function detail(displayName: string) {return {...target("same"), displayName, description: displayName, backingResources: [{path: "frontend/example.css", role: "frontend-style", mediaType: "text/css", content: `/* ${displayName} */`, editable: true, sizeCharacters: 10}], protectedFields: []};}
function draft(name: string, status = "draft", revision = 1): any {
  const at = "2026-10-27T00:00:00Z", actor = "fixture-agent";
  const base = { definitionRef: target("same").definitionRef, implementationReleaseId: target("same").implementationReleaseId,
    sourceSnapshotId: "snapshot.base-same", sourceArtifact: { artifactId: "artifact.base-same", kind: "source", digest: `sha256:${"1".repeat(64)}`, mediaType: "application/json", sizeBytes: 12 } };
  const derivedDefinitionRef = { kind: "asset-definition-version", id: "asset.same.custom", version: "1.0.0" };
  const review = { implementationDraftId: "implementation-draft.custom", sourceSnapshotId: "snapshot.custom", sourceArtifact: { ...base.sourceArtifact, artifactId: "artifact.custom", digest: `sha256:${"2".repeat(64)}` },
    semanticPatchDigest: `sha256:${"3".repeat(64)}`, materializedFromRevision: status === "published" ? revision - 1 : revision, materializedAt: at, materializedBy: actor };
  return { workspaceId: "a", customizationId: `customization.${name}`, base, derivedDefinitionRef, semanticPatch: { "display-name": name }, status, revision,
    provenance: { kind: "layered-derived-customization", sourceKind: "workspace-imported-asset", baseDefinitionRef: base.definitionRef, baseImplementationReleaseId: base.implementationReleaseId, baseSourceSnapshotId: base.sourceSnapshotId, derivedAt: at, derivedBy: actor },
    createdAt: at, updatedAt: at, createdBy: actor,
    ...(["reviewed", "published"].includes(status) ? { review } : {}),
    ...(status === "published" ? { publication: { definitionRef: derivedDefinitionRef, implementationDraftId: review.implementationDraftId, sourceSnapshotId: review.sourceSnapshotId, publishedAt: at, publishedBy: actor } } : {}) };
}
const preferred = {definitionId: "asset.same", version: "1.0.0"};
function selectedClient(displayName: string, overrides: Record<string, unknown> = {}) {return client({listCustomizationTargets: vi.fn().mockResolvedValue(listed(target("same"))), readCustomizationTarget: vi.fn().mockResolvedValue({ok: true, value: detail(displayName)}), ...overrides});}
function button(text: string) {const found = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === text); expect(found).toBeDefined(); return found!;}
async function click(text: string) {await act(async () => button(text).click());}
function displayNameInput() {return [...container.querySelectorAll("label")].find(label => label.firstChild?.textContent?.trim() === "Display name")?.querySelector("input");}

describe("customization owner and mutation recovery", () => {
  it("makes read-only source keyboard focusable without adding an editor", async () => {
    const sourceText = "export const example = 1;\n".repeat(40);
    const path = "backend/example.js";
    const editable = detail("Sample asset");
    const readCustomizationTarget = vi.fn().mockResolvedValue({
      ok: true,
      value: {
        ...editable,
        backingResources: [...editable.backingResources, {
          path,
          role: "backend-logic",
          mediaType: "text/javascript",
          content: sourceText,
          editable: false,
          sizeCharacters: sourceText.length,
        }],
      },
    });
    await render("a", selectedClient("Sample asset", {readCustomizationTarget}), preferred);
    const source = container.querySelector<HTMLElement>(
      'pre[role="region"][aria-label="Read-only source for backend/example.js"]',
    );
    expect(source?.tabIndex).toBe(0);
    source!.focus();
    expect(document.activeElement).toBe(source);
    expect(source!.querySelector("code")?.textContent).toBe(sourceText);
    expect(container.querySelector(`textarea[aria-label="Content for ${path}"]`)).toBeNull();
    expect(container.querySelector('textarea[aria-label="Content for frontend/example.css"]')).not.toBeNull();
  });

  it.each([false, true])("keeps the chosen target when a manual search includes the initial preference=%s", async includePreferred => {
    const initial = target("preferred"), chosen = target("chosen");
    const listing = vi.fn().mockResolvedValueOnce(listed(initial, chosen)).mockResolvedValueOnce(listed(...(includePreferred ? [initial, chosen] : [chosen])));
    const read = vi.fn(({definitionRef}: any) => Promise.resolve({ok: true, value: {...(definitionRef.id === initial.definitionRef.id ? initial : chosen), backingResources: [], protectedFields: []}}));
    await render("a", client({listCustomizationTargets: listing, readCustomizationTarget: read}), {definitionId: String(initial.definitionRef.id), version: "1.0.0"});
    expect(displayNameInput()?.value).toBe("preferred (Custom)");
    await act(async () => ([...container.querySelectorAll<HTMLButtonElement>(".asset-customizer__target")].find(item => item.textContent?.includes("chosen"))!).click());
    await click("Change asset");
    expect(displayNameInput()?.value).toBe("chosen (Custom)");
    await search("chosen");
    expect(displayNameInput()?.value).toBe("chosen (Custom)");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
    expect(readNotificationMessages(container).join(" ")).not.toContain("does not currently have an exact implementation");
    expect(container.querySelector(".asset-customizer__targets")?.textContent).toContain("chosen");
  });

  it.each([false, true])("replaces preferred detail on a new client, denied=%s", async denied => {
    await render("a", selectedClient("Old owner detail"), preferred);
    expect(displayNameInput()?.value).toContain("Old owner detail");
    const listing = deferred();
    const next = selectedClient("New owner detail", {listCustomizationTargets: vi.fn(() => listing.promise)});
    await render("a", next, preferred);
    expect(displayNameInput()).toBeUndefined();
    const summary = target("same"); if (denied) summary.eligibility = {eligible: false, code: "unavailable", message: "No longer eligible"};
    await act(async () => listing.resolve(listed(summary)));
    expect(next.readCustomizationTarget).toHaveBeenCalledTimes(denied ? 0 : 1);
    expect(displayNameInput()?.value).toBe(denied ? undefined : "New owner detail (Custom)");
    expect(container.textContent).not.toContain("Old owner detail");
    expect(container.querySelector("textarea")?.value ?? "").not.toContain("Old owner detail");
  });

  it.each(["resolve", "reject"])("ignores an old owner's save %s without releasing the new owner's save", async settlement => {
    const older = deferred(), newer = deferred();
    const createOld = vi.fn(() => older.promise), createNew = vi.fn(() => newer.promise);
    await render("a", selectedClient("Old", {createDerivedCustomization: createOld}), preferred);
    await act(async () => {button("Create customization draft").click(); button("Create customization draft").click();});
    expect(createOld).toHaveBeenCalledTimes(1);
    await render("a", selectedClient("New", {createDerivedCustomization: createNew}), preferred);
    await click("Create customization draft");
    await act(async () => settlement === "resolve" ? older.resolve({ok: true, value: draft("old-private")}) : older.reject(new Error("private old transport")));
    expect(searchButton().disabled).toBe(true);
    expect(container.textContent).not.toContain("old-private"); expect(readNotificationMessages(container).join(" ")).not.toContain("private old transport");
    await act(async () => newer.resolve({ok: true, value: draft("new-current")}));
    expect(searchButton().disabled).toBe(false); expect(button("Save changes").disabled).toBe(false);
    expect(container.querySelector(".asset-customizer__history")?.textContent).toContain("new-current");
    expect(container.querySelector(".asset-customizer__history")?.textContent).not.toContain("old-private");
  });

  it("releases rejected review controls, keeps safe feedback and retries the same exact revision", async () => {
    const review = vi.fn().mockRejectedValueOnce(new Error("private review transport")).mockResolvedValueOnce({ok: true, value: draft("current", "reviewed", 2)});
    await render("a", selectedClient("Current", {createDerivedCustomization: vi.fn().mockResolvedValue({ok: true, value: draft("current")}), reviewDerivedCustomization: review}), preferred);
    await click("Create customization draft"); await click("Materialize review snapshot");
    expect(button("Materialize review snapshot").disabled).toBe(false);
    expect(readNotificationMessages(container).join(" ")).toContain("could not be reviewed");
    expect(container.innerHTML).not.toContain("private review transport");
    await click("Materialize review snapshot");
    expect(review.mock.calls).toEqual([[{workspaceId: "a", customizationId: "customization.current", expectedRevision: 1}], [{workspaceId: "a", customizationId: "customization.current", expectedRevision: 1}]]);
    expect(button("Publish customized copy").disabled).toBe(false);
  });

  it("identifies a same-name history draft in the prompt and dispatches only its confirmed revision", async () => {
    const first = draft("first");
    const second = draft("second", "draft", 4);
    first.semanticPatch = second.semanticPatch = { "display-name": "Invoice card" };
    second.derivedDefinitionRef = { ...second.derivedDefinitionRef, version: "2.0.0" };
    const abandon = vi.fn().mockRejectedValue(new Error("Synthetic refusal"));
    await render("a", client({
      listDerivedCustomizations: vi.fn().mockResolvedValue(listed(first, second)), abandonDerivedCustomization: abandon,
    }));
    const actions = [...container.querySelectorAll<HTMLButtonElement>(".asset-customizer__history li button")];
    expect(actions).toHaveLength(2);
    for (const [index, action] of actions.entries()) {
      const caption = document.getElementById(action.getAttribute("aria-describedby")!);
      expect(action.closest("li")!.contains(caption)).toBe(true);
      expect(caption?.textContent).toContain(index ? "v2.0.0" : "v1.0.0");
    }
    const open = async () => {
      actions[1]!.focus();
      await act(async () => actions[1]!.click());
      const dialog = document.querySelector('[role="dialog"]')!;
      const prompt = document.getElementById(dialog.getAttribute("aria-describedby")!);
      expect(dialog.contains(prompt)).toBe(true);
      expect(prompt?.textContent).toContain("Invoice card");
      expect(prompt?.textContent).toContain("asset.same.custom v2.0.0");
      expect(prompt?.textContent).toContain("revision 4");
      expect(prompt?.textContent).not.toContain("v1.0.0");
    };
    await open();
    await click("Keep customization");
    expect(abandon).not.toHaveBeenCalled();
    await open();
    await click("Abandon customization");
    expect(abandon).toHaveBeenCalledTimes(1);
    expect(abandon).toHaveBeenCalledWith({ workspaceId: "a", customizationId: second.customizationId, expectedRevision: 4 });
    expect(actions[1]!.disabled).toBe(false);
    expect(container.querySelectorAll(".asset-customizer__history li")).toHaveLength(2);
  });

  it("releases rejected abandon controls and preserves the draft history", async () => {
    const abandon = vi.fn().mockRejectedValue(new Error("private abandon transport"));
    await render("a", client({listDerivedCustomizations: vi.fn().mockResolvedValue(listed(draft("retained"))), abandonDerivedCustomization: abandon}));
    await click("Abandon"); await click("Abandon customization");
    expect(button("Abandon").disabled).toBe(false); expect(searchButton().disabled).toBe(false);
    expect(container.querySelector(".asset-customizer__history")?.textContent).toContain("retained");
    expect(readNotificationMessages(container).join(" ")).toContain("could not be abandoned"); expect(container.innerHTML).not.toContain("private abandon transport");
  });
});

function editField(label: string, value: string) {
  const input = [...container.querySelectorAll<HTMLLabelElement>("label")].find(item => item.firstChild?.textContent?.trim() === label)?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input,textarea");
  expect(input).toBeDefined();
  Object.getOwnPropertyDescriptor(input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input!.dispatchEvent(new Event("input", { bubbles: true }));
  return input!;
}
function editSource(value: string) {
  const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Content for frontend/example.css"]')!;
  expect(input).not.toBeNull();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
function editingClient(overrides: Record<string, unknown> = {}) {
  let saved = draft("working");
  return selectedClient("Useful card", {
    createDerivedCustomization: vi.fn(async (input: any) => ({ ok: true, value: saved = { ...draft("working"), semanticPatch: input.semanticPatch } })),
    updateDerivedCustomization: vi.fn(async (input: any) => ({ ok: true, value: saved = { ...draft("working", "draft", input.expectedRevision + 1), semanticPatch: input.semanticPatch } })),
    reviewDerivedCustomization: vi.fn(async (input: any) => ({ ok: true, value: saved = { ...draft("working", "reviewed", input.expectedRevision + 1), semanticPatch: saved.semanticPatch } })),
    publishDerivedCustomization: vi.fn(async (input: any) => ({ ok: true, value: saved = { ...draft("working", "published", input.expectedRevision + 1), semanticPatch: saved.semanticPatch } })),
    ...overrides,
  });
}

describe("customization saved edit admission", () => {
  it("locks content before publication dispatch and releases it after a failed publication", async () => {
    const pending = deferred(); const source = editingClient({ publishDerivedCustomization: vi.fn(() => pending.promise) });
    await render("a", source, preferred); await click("Create customization draft"); await click("Materialize review snapshot");
    const beforeName = displayNameInput()!.value;
    await act(async () => {
      button("Publish customized copy").click();
      editField("Display name", "Unadmitted late publication edit");
      editSource(".unadmitted-late-publication-edit {}");
    });
    expect(displayNameInput()?.disabled).toBe(true);
    expect(displayNameInput()?.value).toBe(beforeName);
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Content for frontend/example.css"]')?.value).toBe("/* Useful card */");
    await act(async () => pending.reject(new Error("synthetic-private-publication-detail")));
    expect(displayNameInput()?.disabled).toBe(false);
    expect(button("Publish customized copy").disabled).toBe(false);
    expect(readNotificationMessages(container).join(" ")).not.toContain("synthetic-private-publication-detail");
    await act(async () => editField("Display name", "Admitted after publication failure"));
    expect(button("Publish customized copy").disabled).toBe(true);
  });

  for (const settlement of ["resolve", "reject"] as const) it(`keeps a new owner's publication edit lock when an older publication ${settlement}s`, async () => {
    const older = deferred(), newer = deferred();
    const oldClient = editingClient({ publishDerivedCustomization: vi.fn(() => older.promise) });
    await render("a", oldClient, preferred); await click("Create customization draft"); await click("Materialize review snapshot"); await click("Publish customized copy");
    const next = editingClient({ publishDerivedCustomization: vi.fn(() => newer.promise) });
    await render("a", next, preferred); await click("Create customization draft"); await click("Materialize review snapshot"); await click("Publish customized copy");
    await act(async () => settlement === "resolve" ? older.resolve({ ok: true, value: draft("old-private", "published", 3) }) : older.reject(new Error("synthetic-private-retired-publication")));
    expect(displayNameInput()?.disabled).toBe(true);
    expect(readNotificationMessages(container).join(" ")).not.toContain("synthetic-private-retired-publication");
    expect(container.querySelector(".asset-customizer__history")?.textContent).not.toContain("old-private");
    await act(async () => newer.resolve({ ok: true, value: draft("working", "published", 3) }));
    expect(container.querySelector(".asset-customizer__history")?.textContent).toContain("published - revision 3");
  });

  it("keeps preparation errors in fixed notification copy", async () => {
    const source = editingClient(); await render("a", source, preferred);
    await act(async () => editField("Derived definition ID", "../synthetic-private-identity"));
    await click("Create customization draft");
    expect(source.createDerivedCustomization).not.toHaveBeenCalled();
    const messages = readNotificationMessages(container).join(" ");
    expect(messages).toContain("Check the identity and JSON fields");
    expect(messages).not.toContain("synthetic-private-identity");
    expect(button("Create customization draft").disabled).toBe(false);
  });

  for (const status of ["published", "abandoned"] as const) it(`shows ${status} customization fields as read only`, async () => {
    const source = editingClient({ abandonDerivedCustomization: vi.fn().mockResolvedValue({ ok: true, value: draft("working", "abandoned", 2) }) });
    await render("a", source, preferred); await click("Create customization draft");
    if (status === "published") { await click("Materialize review snapshot"); await click("Publish customized copy"); }
    else { await click("Abandon"); await click("Abandon customization"); }
    expect(displayNameInput()?.disabled).toBe(true);
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Content for frontend/example.css"]')?.disabled).toBe(true);
    expect(button("Save changes").disabled).toBe(true);
    expect(searchButton().disabled).toBe(false);
  });

  it("saves a useful semantic and source copy before review and explicit publication", async () => {
    const original = detail("Useful card"), originalBytes = JSON.stringify(original);
    const source = editingClient({ readCustomizationTarget: vi.fn().mockResolvedValue({ ok: true, value: original }) });
    await render("a", source, preferred);
    await act(async () => { editField("Display name", "Incident intake card"); editField("Description", "Show incident severity to the operations team."); editSource(".incident-card { border: 2px solid orange; }"); });
    await click("Create customization draft");
    expect(source.createDerivedCustomization).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "a", baseDefinitionRef: target("same").definitionRef,
      baseImplementationReleaseId: target("same").implementationReleaseId, derivedDefinitionRef: { kind: "asset-definition-version", id: "asset.same.custom", version: "1.0.0" },
      semanticPatch: expect.objectContaining({ "display-name": "Incident intake card", description: "Show incident severity to the operations team." }),
      sourceChanges: [{ operation: "upsert", path: "frontend/example.css", role: "frontend-style", mediaType: "text/css", content: ".incident-card { border: 2px solid orange; }" }] }));
    expect(button("Materialize review snapshot").disabled).toBe(false);
    expect(button("Publish customized copy").disabled).toBe(true);
    await click("Materialize review snapshot");
    expect(source.reviewDerivedCustomization).toHaveBeenCalledWith({ workspaceId: "a", customizationId: "customization.working", expectedRevision: 1 });
    expect(source.publishDerivedCustomization).not.toHaveBeenCalled();
    await click("Publish customized copy");
    expect(source.publishDerivedCustomization).toHaveBeenCalledWith({ workspaceId: "a", customizationId: "customization.working", expectedRevision: 2 });
    expect(container.querySelector(".asset-customizer__history")?.textContent).toContain("published - revision 3");
    expect(JSON.stringify(original)).toBe(originalBytes);
  });

  for (const kind of ["semantic", "source"] as const) it(`requires saving ${kind} edits before review and publication`, async () => {
    const source = editingClient(); await render("a", source, preferred);
    await click("Create customization draft"); await click("Materialize review snapshot");
    await act(async () => {
      if (kind === "semantic") editField("Display name", "New unsaved card"); else editSource(".new-unsaved-card {}");
      // Try dispatch in the same turn, before disabled state is painted.
      button("Publish customized copy").click(); button("Materialize review snapshot").click();
    });
    expect(source.publishDerivedCustomization).not.toHaveBeenCalled();
    expect(source.reviewDerivedCustomization).toHaveBeenCalledTimes(1);
    expect(button("Publish customized copy").disabled).toBe(true);
    expect(button("Materialize review snapshot").disabled).toBe(true);
    expect(container.textContent).toContain("Save your changes before review or publication.");
    await click("Save changes"); expect(button("Publish customized copy").disabled).toBe(true);
    await click("Materialize review snapshot"); await click("Publish customized copy");
    expect(source.updateDerivedCustomization).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 2 }));
    expect(source.publishDerivedCustomization).toHaveBeenCalledWith({ workspaceId: "a", customizationId: "customization.working", expectedRevision: 4 });
  });

  for (const kind of ["create", "update"] as const) it(`retains newer edits when the earlier ${kind} is acknowledged`, async () => {
    const pending = deferred();
    const source = editingClient(kind === "create" ? { createDerivedCustomization: vi.fn(() => pending.promise) } : { updateDerivedCustomization: vi.fn(() => pending.promise) });
    await render("a", source, preferred);
    if (kind === "update") { await click("Create customization draft"); await act(async () => editField("Display name", "First update")); }
    await click(kind === "create" ? "Create customization draft" : "Save changes");
    await act(async () => { editField("Display name", "Newer retained value"); editSource(".newer-retained-value {}"); });
    await act(async () => pending.resolve({ ok: true, value: draft("working", "draft", kind === "create" ? 1 : 2) }));
    expect(displayNameInput()?.value).toBe("Newer retained value");
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Content for frontend/example.css"]')?.value).toBe(".newer-retained-value {}");
    expect(button("Materialize review snapshot").disabled).toBe(true);
    expect(readNotificationMessages(container).join(" ")).toContain("Save your newer changes");
    await click("Materialize review snapshot"); expect(source.reviewDerivedCustomization).not.toHaveBeenCalled();
  });

  it("keeps unsaved edits after a failed save and permits explicit retry", async () => {
    const update = vi.fn().mockRejectedValueOnce(new Error("synthetic-private-save-detail")).mockResolvedValueOnce({ ok: true, value: draft("working", "draft", 2) });
    const source = editingClient({ updateDerivedCustomization: update }); await render("a", source, preferred);
    await click("Create customization draft"); await act(async () => editField("Display name", "Retry this value"));
    await click("Save changes");
    expect(displayNameInput()?.value).toBe("Retry this value"); expect(button("Save changes").disabled).toBe(false);
    expect(button("Materialize review snapshot").disabled).toBe(true);
    expect(readNotificationMessages(container).join(" ")).not.toContain("synthetic-private-save-detail");
    await click("Save changes"); expect(update).toHaveBeenCalledTimes(2); expect(button("Materialize review snapshot").disabled).toBe(false);
  });

  it("keeps new edits unsaved when a prior review finishes", async () => {
    const pending = deferred(); const source = editingClient({ reviewDerivedCustomization: vi.fn(() => pending.promise) });
    await render("a", source, preferred); await click("Create customization draft"); await click("Materialize review snapshot");
    await act(async () => editSource(".edited-during-review {}"));
    await act(async () => pending.resolve({ ok: true, value: draft("working", "reviewed", 2) }));
    expect(button("Publish customized copy").disabled).toBe(true); await click("Publish customized copy");
    expect(source.publishDerivedCustomization).not.toHaveBeenCalled();
  });

  it("locks the distinct derived identity after creation while keeping semantic edits available", async () => {
    const source = editingClient(); await render("a", source, preferred); await click("Create customization draft");
    for (const label of ["Derived definition ID", "Derived version"]) {
      const input = [...container.querySelectorAll("label")].find(item => item.firstChild?.textContent?.trim() === label)?.querySelector("input");
      expect(input?.disabled).toBe(true);
    }
    expect(displayNameInput()?.disabled).toBe(false);
  });
});

describe("customization committed lease and acknowledgement", () => {
  it("manual handoff saves visible customization while an unrelated replacement render is suspended", async () => {
    const drafts = createWindowDraftHandoffRegistry(), blocked = deferred<void>();
    const controller = createWindowTakeoverController({now: () => 0, readDraft: drafts.read,
      port: {async accept() {return undefined;}, async ready() {return undefined;}, async revoke() {return true;}}});
    const control = {controller, registerDraft: drafts.register}, source = editingClient();
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
    function Uncommitted(): never {throw blocked.promise;}
    const frame = (hold: boolean) => <WindowTakeoverProvider control={control}><Suspense fallback={<p>Pending replacement</p>}>
      <AssetDerivedCustomizationEditor workspaceId="a" client={source} initialTarget={preferred}/>
      {hold ? <Uncommitted/> : null}
    </Suspense></WindowTakeoverProvider>;
    await act(async () => root!.render(frame(false)));
    await act(async () => {
      editField("Relative path", "docs/tentative.txt");
      const content = container.querySelector<HTMLTextAreaElement>('[aria-label="Resource content"]')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(content, "Tentative content");
      content.dispatchEvent(new Event("input", {bubbles: true}));
    });
    try {
      await act(async () => startTransition(() => {root!.render(frame(true)); button("Add resource to draft").click();}));
      expect(container.textContent).not.toContain("Pending replacement");
      expect(container.querySelector('[aria-label="Content for docs/tentative.txt"]')).not.toBeNull();
      const handoff = drafts.read(); expect(handoff.status).toBe("dirty"); expect(source.createDerivedCustomization).not.toHaveBeenCalled();
      if (handoff.status !== "dirty") throw Error("Missing visible draft.");
      await act(async () => {expect(await handoff.save()).toBe(true);});
      expect(source.createDerivedCustomization).toHaveBeenCalledWith(expect.objectContaining({workspaceId: "a",
        sourceChanges: expect.arrayContaining([expect.objectContaining({path: "docs/tentative.txt", content: "Tentative content"})])}));
    } finally {await act(async () => {root!.render(frame(false)); blocked.resolve(undefined);});}
    expect(drafts.read().status).toBe("clean");
  });
  for (const outcome of ["saved", "failed", "newer-edit"] as const) it(`manual customization handoff uses original Save and preserves ${outcome}`, async () => {
    const drafts = createWindowDraftHandoffRegistry(), waiting = deferred();
    const controller = createWindowTakeoverController({now: () => 0, readDraft: drafts.read,
      port: {async accept() {return undefined;}, async ready() {return undefined;}, async revoke() {return true;}}});
    const create = vi.fn(() => waiting.promise), source = editingClient({createDerivedCustomization: create});
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
    await act(async () => root!.render(<WindowTakeoverProvider control={{controller, registerDraft: drafts.register}}>
      <AssetDerivedCustomizationEditor workspaceId="a" client={source} initialTarget={preferred}/>
    </WindowTakeoverProvider>));
    const selected = drafts.read(); expect(selected.status).toBe("dirty");
    if (selected.status !== "dirty") throw Error("Missing manual draft.");
    let saving!: Promise<boolean>; await act(async () => {saving = selected.save();});
    expect(drafts.read().status).toBe("busy");
    if (outcome === "newer-edit") await act(async () => editField("Display name", "Newer unsaved customization"));
    let result: boolean | undefined;
    await act(async () => {
      waiting.resolve(outcome === "failed" ? {ok: false, error: {code: "fixture.denied", message: "Save unavailable"}} : {ok: true, value: draft("working")});
      result = await saving;
    });
    expect(result).toBe(outcome === "saved"); expect(drafts.read().status).toBe(outcome === "saved" ? "clean" : "dirty");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({workspaceId: "a"}));
    if (outcome === "newer-edit") expect(displayNameInput()?.value).toBe("Newer unsaved customization");
  });
  it("keeps the visible owner's save when a replacement render has not committed", async () => {
    const save = deferred(), suspended = deferred(); const source = editingClient({ createDerivedCustomization: vi.fn(() => save.promise) });
    await render("a", source, preferred); await click("Create customization draft");
    const replacement = editingClient();
    function Uncommitted(): never { throw suspended.promise; }
    await act(async () => startTransition(() => root!.render(<Suspense fallback={<p>Pending replacement</p>}><NotificationTestHarness><AssetDerivedCustomizationEditor workspaceId="b" client={replacement} initialTarget={preferred}/><Uncommitted/></NotificationTestHarness></Suspense>)));
    expect(container.textContent).not.toContain("Pending replacement");
    await act(async () => save.resolve({ ok: true, value: draft("working") }));
    expect(button("Save changes").disabled).toBe(false);
    expect(source.createDerivedCustomization).toHaveBeenCalledTimes(1);
    expect(replacement.listCustomizationTargets).not.toHaveBeenCalled();
    await render("a", source, preferred);
  });

  it("locks edits while an abandon is pending and restores them after failure", async () => {
    const pending = deferred(); const source = editingClient({ abandonDerivedCustomization: vi.fn(() => pending.promise) });
    await render("a", source, preferred); await click("Create customization draft"); await click("Abandon"); await click("Abandon customization");
    const before = displayNameInput()!.value;
    await act(async () => { editField("Display name", "Unadmitted terminal edit"); editSource(".unadmitted-terminal-edit {}"); });
    expect(displayNameInput()?.disabled).toBe(true); expect(displayNameInput()?.value).toBe(before);
    await act(async () => pending.reject(new Error("synthetic-private-abandon-detail")));
    expect(displayNameInput()?.disabled).toBe(false); expect(button("Save changes").disabled).toBe(false);
    expect(readNotificationMessages(container).join(" ")).not.toContain("synthetic-private-abandon-detail");
  });

  const methods = { create: "createDerivedCustomization", update: "updateDerivedCustomization", review: "reviewDerivedCustomization", publish: "publishDerivedCustomization", abandon: "abandonDerivedCustomization" } as const;
  for (const operation of Object.keys(methods) as (keyof typeof methods)[]) for (const fault of ["workspace", "customization", "derived", "base", "release", "revision", "status", "missing"] as const) it(`refuses ${operation} ${fault} acknowledgement and retries without redirecting authority`, async () => {
    let calls = 0;
    const status = operation === "review" ? "reviewed" : operation === "publish" ? "published" : operation === "abandon" ? "abandoned" : "draft";
    const revision = operation === "create" ? 1 : operation === "publish" ? 3 : 2;
    const perform = vi.fn(async () => {
      const record = draft("working", status, revision);
      if (++calls > 1) return { ok: true, value: record };
      if (fault === "workspace") record.workspaceId = "workspace.foreign";
      if (fault === "customization") record.customizationId = operation === "create" ? "../synthetic-private-id" : "customization.other";
      if (fault === "derived") { record.derivedDefinitionRef = { ...record.derivedDefinitionRef, id: "asset.other.custom" }; if (record.publication) record.publication.definitionRef = record.derivedDefinitionRef; }
      if (fault === "base") { record.base.definitionRef = { ...record.base.definitionRef, id: "asset.other" }; record.provenance.baseDefinitionRef = record.base.definitionRef; }
      if (fault === "release") { record.base.implementationReleaseId = "implementation-release.other"; record.provenance.baseImplementationReleaseId = record.base.implementationReleaseId; }
      if (fault === "revision") { record.revision = 99; if (record.review) record.review.materializedFromRevision = status === "published" ? 98 : 99; }
      if (fault === "status") record.status = "invalid";
      return { ok: true, value: fault === "missing" ? undefined : record };
    });
    const source = editingClient({ [methods[operation]]: perform }); await render("a", source, preferred);
    if (operation !== "create") await click("Create customization draft");
    if (operation === "update") await act(async () => editField("Display name", "Pending saved value"));
    if (operation === "publish") await click("Materialize review snapshot");
    async function actOnce() {
      if (operation === "abandon") { await click("Abandon"); await click("Abandon customization"); }
      else await click(operation === "create" ? "Create customization draft" : operation === "update" ? "Save changes" : operation === "review" ? "Materialize review snapshot" : "Publish customized copy");
    }
    await actOnce(); expect(calls).toBe(1);
    expect(readNotificationMessages(container).join(" ")).toContain("could not");
    expect(readNotificationMessages(container).join(" ")).not.toContain("synthetic-private-id");
    expect(container.querySelector(".asset-customizer__history")?.textContent).not.toContain("asset.other");
    expect(searchButton().disabled).toBe(false);
    await actOnce(); expect(calls).toBe(2);
    if (operation === "create") { await click("Materialize review snapshot"); expect(source.reviewDerivedCustomization).toHaveBeenCalledWith({ workspaceId: "a", customizationId: "customization.working", expectedRevision: 1 }); }
  });

  it("accepts a fresh canonical server-assigned customization identity", async () => {
    const source = editingClient({ createDerivedCustomization: vi.fn().mockResolvedValue({ ok: true, value: draft("fresh-identity") }),
      reviewDerivedCustomization: vi.fn().mockResolvedValue({ ok: true, value: draft("fresh-identity", "reviewed", 2) }) });
    await render("a", source, preferred); await click("Create customization draft"); await click("Materialize review snapshot");
    expect(source.reviewDerivedCustomization).toHaveBeenCalledWith({ workspaceId: "a", customizationId: "customization.fresh-identity", expectedRevision: 1 });
    expect(button("Publish customized copy").disabled).toBe(false);
  });

  for (const fault of ["workspace", "definition", "release", "eligibility", "resources"] as const) it(`refuses a current target detail with wrong ${fault} and retries explicitly`, async () => {
    let calls = 0;
    const read = vi.fn(async () => {
      const value: any = detail("Useful card");
      if (++calls > 1) return { ok: true, value };
      if (fault === "workspace") value.workspaceId = "workspace.foreign";
      if (fault === "definition") value.definitionRef = { ...value.definitionRef, id: "asset.other" };
      if (fault === "release") value.implementationReleaseId = "implementation-release.other";
      if (fault === "eligibility") value.eligibility.eligible = false;
      if (fault === "resources") value.backingResources = undefined;
      return { ok: true, value };
    });
    const source = editingClient({ readCustomizationTarget: read }); await render("a", source, preferred);
    expect(displayNameInput()).toBeUndefined(); expect(readNotificationMessages(container).join(" ")).toContain("unavailable");
    await act(async () => container.querySelector<HTMLButtonElement>(".asset-customizer__target")!.click());
    expect(displayNameInput()?.value).toBe("Useful card (Custom)"); expect(calls).toBe(2);
  });
});

describe("customization target resource admission", () => {
  for (const fault of ["readonly-content", "editable-content", "path", "media-type", "role", "editable-flag", "size", "duplicate", "file-count", "file-content-limit", "aggregate-limit", "nul-content"] as const) it(`refuses ${fault} resource data before rendering and retries explicitly`, async () => {
    let calls = 0;
    const read = vi.fn(async () => {
      const value: any = detail("Useful card");
      if (++calls > 1) return { ok: true, value };
      const file = value.backingResources[0];
      if (fault === "readonly-content") { file.editable = false; file.content = { diagnostic: "synthetic-private-resource-detail" }; }
      if (fault === "editable-content") file.content = {};
      if (fault === "path") file.path = {};
      if (fault === "media-type") file.mediaType = {};
      if (fault === "role") file.role = "unknown";
      if (fault === "editable-flag") file.editable = {};
      if (fault === "size") file.sizeCharacters = -1;
      if (fault === "duplicate") value.backingResources.push({ ...file, path: file.path.toUpperCase() });
      if (fault === "file-count") value.backingResources = Array.from({ length: ASSET_STUDIO_LIMITS.maxFiles + 1 }, (_, i) => ({ ...file, path: `frontend/file-${i}.css` }));
      if (fault === "file-content-limit") file.content = "x".repeat(ASSET_STUDIO_LIMITS.maxFileCharacters + 1);
      if (fault === "aggregate-limit") value.backingResources = Array.from({ length: Math.floor(ASSET_STUDIO_LIMITS.maxTotalSourceCharacters / ASSET_STUDIO_LIMITS.maxFileCharacters) + 1 }, (_, i) => ({ ...file, path: `frontend/part-${i}.css`, content: "x".repeat(ASSET_STUDIO_LIMITS.maxFileCharacters) }));
      if (fault === "nul-content") file.content = "invalid\0content";
      return { ok: true, value };
    });
    const source = editingClient({ readCustomizationTarget: read }); await render("a", source, preferred);
    expect(displayNameInput()).toBeUndefined();
    expect(readNotificationMessages(container).join(" ")).toContain("unavailable");
    expect(readNotificationMessages(container).join(" ")).not.toContain("synthetic-private-resource-detail");
    expect(container.innerHTML).not.toContain("synthetic-private-resource-detail");
    await act(async () => container.querySelector<HTMLButtonElement>(".asset-customizer__target")!.click());
    expect(displayNameInput()?.value).toBe("Useful card (Custom)"); expect(calls).toBe(2);
  });

  it("preserves valid read-only HTML as displayed text alongside editable CSS", async () => {
    const value: any = detail("Useful card"); const text = "<p>Static reference help</p>";
    value.backingResources.push({ path: "other/reference.html", role: "other", mediaType: "text/html", content: text, editable: false, sizeCharacters: text.length });
    const original = JSON.stringify(value);
    await render("a", editingClient({ readCustomizationTarget: vi.fn().mockResolvedValue({ ok: true, value }) }), preferred);
    expect(container.querySelector(".asset-customizer__readonly-source code")?.textContent).toBe(text);
    expect(container.querySelector(".asset-customizer__readonly-source p")).toBeNull();
    expect(container.querySelector('textarea[aria-label="Content for frontend/example.css"]')).not.toBeNull();
    expect(JSON.stringify(value)).toBe(original); expect(readNotificationMessages(container)).toEqual([]);
  });

  it("retains the accepted base snapshot when a client later mutates its reply alias", async () => {
    const value: any = detail("Useful card"); value.definition = { displayName: "Original base", description: "Useful card" };
    const source = editingClient({ readCustomizationTarget: vi.fn().mockResolvedValue({ ok: true, value }) });
    await render("a", source, preferred);
    await act(async () => editField("Display name", "Explicit new name"));
    value.definition.displayName = "Explicit new name";
    await click("Create customization draft");
    expect(source.createDerivedCustomization).toHaveBeenCalledWith(expect.objectContaining({ semanticPatch: expect.objectContaining({ "display-name": "Explicit new name" }) }));
    expect(button("Materialize review snapshot").disabled).toBe(false);
  });
});


describe("read-only saved customization presentation", () => {
  it("shows actual saved semantics and changed/deleted/new source without editor reads or writes", async () => {
    let registrations = 0;
    const controller = createWindowTakeoverController({now: () => 0, readDraft: () => ({status: "clean"}),
      port: {async accept() {return undefined;}, async ready() {return undefined;}, async revoke() {return true;}}});
    const control = {controller, registerDraft: () => {registrations++; return () => {};}};
    const view = structuredClone(await actualSavedPresentation()), calls: string[] = [], ready: boolean[] = [];
    const methods = ["listCustomizationTargets", "readCustomizationTarget", "listDerivedCustomizations", "createDerivedCustomization",
      "updateDerivedCustomization", "reviewDerivedCustomization", "publishDerivedCustomization", "abandonDerivedCustomization"];
    const source = Object.fromEntries(methods.map(key => [key, vi.fn(async () => {calls.push(key); throw new Error("No editor owner may run.");})])) as unknown as AssetDerivedCustomizationClient;
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
    const presentation = {view, customizationId: view.record.customizationId, expectedRevision: view.record.revision,
      isCurrent: () => true, onReady(element: HTMLElement) {ready.push(element.isConnected);}};
    const show = () => act(async () => root!.render(<WindowTakeoverProvider control={control}><NotificationTestHarness><AssetDerivedCustomizationEditor workspaceId={view.record.workspaceId}
      client={source} presentation={presentation}/></NotificationTestHarness></WindowTakeoverProvider>));
    await show();
    expect(ready).toEqual([true]); expect(displayNameInput()?.value).toBe("Saved monthly report");
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Content for backend/logic.ts"]')?.value).toBe("export const report = 'saved';");
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Content for backend/new-report.ts"]')?.value).toBe("export const month = 'January';");
    const deleted = container.querySelector('textarea[aria-label="Content for frontend/styles.css"]')!.closest("details");
    expect(deleted?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true);
    expect(container.querySelector("fieldset")!.disabled).toBe(true);
    expect(container.textContent).toContain("draft - revision 1");
    expect(container.textContent).not.toContain("Save, review, and publish");
    expect(container.textContent).not.toContain("Customization history");
    expect(container.textContent).not.toContain("Add a backing resource");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    (view.semanticDefinition as {displayName: string}).displayName = "Changed old caller alias";
    await show(); expect(displayNameInput()?.value).toBe("Saved monthly report");
    expect(calls).toEqual([]); expect(readNotificationMessages(container)).toEqual([]); expect(registrations).toBe(0);
  });

  it("does not declare readiness for a foreign, stale or retired saved presentation", async () => {
    const view = await actualSavedPresentation(), source = client(); let ready = 0;
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
    for (const invalid of ["workspace", "id", "revision", "retired"] as const) {
      await act(async () => root!.render(<AssetDerivedCustomizationEditor workspaceId={invalid === "workspace" ? "workspace.other" : view.record.workspaceId}
        client={source} presentation={{view, customizationId: invalid === "id" ? "customization.other" : view.record.customizationId,
          expectedRevision: invalid === "revision" ? view.record.revision + 1 : view.record.revision,
          isCurrent: () => invalid !== "retired", onReady() {ready++;}}}/>));
    }
    expect(ready).toBe(0);
    expect(source.listCustomizationTargets).not.toHaveBeenCalled(); expect(source.listDerivedCustomizations).not.toHaveBeenCalled();
  });

  it("preserves the independently mounted manual draft and instance-specific headings", async () => {
    const view = await actualSavedPresentation(), source = editingClient();
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
    const ready: HTMLElement[] = [];
    const presentation = {view, customizationId: view.record.customizationId, expectedRevision: view.record.revision,
      isCurrent: () => true, onReady(element: HTMLElement) {ready.push(element);}};
    const show = (saved: boolean) => act(async () => root!.render(<Suspense fallback={<p>Pending replacement</p>}><NotificationTestHarness>
      <AssetDerivedCustomizationEditor key="manual" workspaceId="a" client={source} initialTarget={preferred}/>
      {saved ? <AssetDerivedCustomizationEditor key="saved" workspaceId={view.record.workspaceId} client={source} presentation={presentation}/> : null}
    </NotificationTestHarness></Suspense>));
    await show(false);
    await act(async () => editField("Display name", "My unfinished manual draft"));
    const manualName = displayNameInput()!;
    await show(true);
    expect(ready).toHaveLength(1); expect(manualName.isConnected).toBe(true);
    expect(manualName.value).toBe("My unfinished manual draft"); expect(manualName.disabled).toBe(false);
    const titles = [...container.querySelectorAll("h2")].map(element => element.id);
    expect(titles).toHaveLength(2); expect(new Set(titles).size).toBe(2);
    await show(false);
    expect(manualName.isConnected).toBe(true); expect(manualName.value).toBe("My unfinished manual draft");
  });
});
