// @vitest-environment jsdom
import { act, useState } from "react";
import { InterfaceVersionContext } from "../../components/InterfaceVersionControl";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SYSTEM_FOUNDATION_APPLICATION_LAYOUT_IDS,
  SYSTEM_FOUNDATION_LAYOUT_PRESETS,
} from "../../../../application/services/asset-packs/system-packs";
import type {
  AssetInstance,
  AssetPlacement,
} from "../../../../contracts/asset";
import {
  ASSET_PLACEMENT_SCHEMA_VERSION,
  normalizeAssetId,
  normalizeAssetSlotId,
} from "../../../../contracts/asset";
import type { SystemBuilderComposerAsset } from "../../../../contracts/system-builder";
import {
  SystemComposerStructureEditor,
  SystemLayoutGallery,
} from "../SystemComposerStructureEditor";
import {
  deriveProtectedSystemInstanceIds,
  removeSystemComposerSubtree,
  type SystemComposerDraft,
} from "../systemComposerDraft";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  root = undefined;
  container = undefined;
});

describe("SystemComposerStructureEditor interactions", () => {
  it("keeps the semantic canvas, keyboard tree, and native actions on one draft", async () => {
    const onSelect = vi.fn();
    const onTargetSlotChange = vi.fn();
    const onAdd = vi.fn();
    const onRemove = vi.fn();
    const onRedo = vi.fn();
    const system = composerAsset("builtin.system.system", [
      "application-shell",
    ]);
    const shell = applicationLayout(
      "builtin.layout.application.navigation-footer",
      ["top-bar", "start-sidebar", "content", "states", "footer"],
      [
        ["top-bar", "top-bar"],
        ["start-sidebar", "content"],
        ["states", "states"],
        ["footer", "footer"],
      ],
      "start-content",
    );
    const card = composerAsset("builtin.container.card", ["body"]);
    const emptyState = composerAsset("builtin.state.empty-state", []);
    const policy = {
      ...composerAsset("builtin.security.authorization-policy", []),
      assetType: "policy" as const,
    };

    render(
      <SystemComposerStructureEditor
        draft={{
          instances: [
            instance("instance.root", "builtin.system.system", "System root"),
            instance("instance.shell", shell.definitionId, "Application shell"),
            instance("instance.card", card.definitionId, "Unassigned card"),
            instance(
              "instance.empty-state",
              emptyState.definitionId,
              "Empty state",
            ),
            instance("instance.policy", policy.definitionId, "Access policy"),
          ],
          placements: [
            placement("instance.root", "application-shell", "instance.shell"),
            placement("instance.shell", "states", "instance.empty-state"),
          ],
          bindings: [],
        }}
        rootInstanceRefs={[
          { kind: "asset-instance", id: normalizeAssetId("instance.root") },
        ]}
        catalog={[system, shell, card, emptyState, policy]}
        compatibleAssets={[card]}
        layoutOptions={[shell]}
        selectedLayoutDefinitionId={shell.definitionId}
        selectedInstanceId="instance.shell"
        targetSlot={{ parentInstanceId: "instance.shell", slotId: "content" }}
        protectedInstanceIds={new Set(["instance.root", "instance.shell"])}
        propertiesPanel={<div>Property controls</div>}
        stylingPanel={<div>Theme controls</div>}
        canUndo={false}
        canRedo
        onSelect={onSelect}
        onTargetSlotChange={onTargetSlotChange}
        onSelectLayout={vi.fn()}
        onAdd={onAdd}
        onPlace={vi.fn()}
        onRemove={onRemove}
        onUndo={vi.fn()}
        onRedo={onRedo}
      />,
    );

    expect(
      container!.querySelector('[aria-label="Drag builtin.container.card"]'),
    ).toBeNull();
    expect(container!.textContent).not.toContain("Theme controls");
    expect(
      container!.querySelectorAll<HTMLButtonElement>('[role="treeitem"]'),
    ).toHaveLength(0);
    await click(button("Layers"));

    const treeItems = Array.from(
      container!.querySelectorAll<HTMLButtonElement>('[role="treeitem"]'),
    );
    expect(treeItems).toHaveLength(3);
    expect(treeItems[1]?.getAttribute("aria-selected")).toBe("true");
    expect(document.getElementById(treeItems[0]!.getAttribute("aria-labelledby")!)?.textContent).toBe("System root");
    expect(document.getElementById(treeItems[0]!.getAttribute("aria-labelledby")!)?.textContent).not.toContain("Application shell");
    for (const item of treeItems.filter(item => item.getAttribute("aria-expanded") === "true")) {
      const ownedGroup = document.getElementById(item.getAttribute("aria-owns")!);
      expect(ownedGroup?.getAttribute("role")).toBe("group");
      expect(ownedGroup?.querySelector('[role="treeitem"]')).not.toBeNull();
    }
    expect(container!.textContent).toContain("System root");
    expect(container!.textContent).toContain("Application shell");

    await fire(treeItems[1]!, "keydown", { key: "ArrowUp" });
    expect(onSelect).toHaveBeenCalledWith("instance.root");
    await fire(treeItems[0]!, "keydown", { key: "ArrowLeft" });
    expect(treeItems[0]?.hasAttribute("aria-owns")).toBe(false);
    expect(
      container!.querySelectorAll<HTMLButtonElement>('[role="treeitem"]'),
    ).toHaveLength(1);
    await fire(treeItems[0]!, "keydown", { key: "ArrowRight" });
    expect(
      container!.querySelectorAll<HTMLButtonElement>('[role="treeitem"]'),
    ).toHaveLength(3);
    const toggle = container!.querySelector<HTMLButtonElement>(".system-composer__tree-toggle")!;
    expect(toggle.getAttribute("aria-hidden")).toBe("true");
    await click(toggle);
    expect(document.activeElement).toBe(treeItems[0]);
    expect(onSelect).toHaveBeenLastCalledWith("instance.root");
    await fire(treeItems[0]!, "keydown", { key: "ArrowRight" });

    const layersTab = container!.querySelector<HTMLButtonElement>("#system-composer-sidebar-tab-layers")!;
    const propertiesTab = container!.querySelector<HTMLButtonElement>("#system-composer-sidebar-tab-properties")!;
    const stylingTab = container!.querySelector<HTMLButtonElement>("#system-composer-sidebar-tab-styling")!;
    layersTab.focus();
    await fire(layersTab, "keydown", { key: "ArrowRight" });
    expect(document.activeElement).toBe(propertiesTab);
    expect(propertiesTab.getAttribute("aria-selected")).toBe("true");
    await fire(propertiesTab, "keydown", { key: "ArrowRight" });
    expect(document.activeElement).toBe(stylingTab);
    await fire(stylingTab, "keydown", { key: "End" });
    expect(document.activeElement).toBe(layersTab);
    await fire(layersTab, "keydown", { key: "Home" });
    expect(document.activeElement).toBe(propertiesTab);
    await fire(propertiesTab, "keydown", { key: "ArrowLeft" });
    expect(document.activeElement).toBe(layersTab);

    expect(
      Array.from(
        container!.querySelectorAll<HTMLElement>(
          ".system-composer__workspace > .system-composer__panel",
        ),
      ).map(
        (panel) => panel.className.match(/system-composer__panel--[a-z]+/)?.[0],
      ),
    ).toEqual([
      "system-composer__panel--canvas",
      "system-composer__panel--details",
    ]);
    await click(button("Properties"));
    await flushFocus();
    expect(document.activeElement?.id).toBe("system-composer-details-panel");
    expect(
      container!
        .querySelector("#system-composer-properties-panel")
        ?.hasAttribute("hidden"),
    ).toBe(false);
    await click(button("Styling"));
    expect(
      container!
        .querySelector("#system-composer-styling-panel")
        ?.hasAttribute("hidden"),
    ).toBe(false);
    expect(
      container!.querySelector("#system-composer-styling-panel")?.textContent,
    ).toContain("Theme controls");
    const sidebarTabList = container!.querySelector<HTMLElement>(
      ".system-composer__sidebar-tabs",
    );
    expect(sidebarTabList?.classList.contains("ui-tabbed-panel__tablist")).toBe(
      true,
    );
    expect(
      Array.from(
        sidebarTabList!.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
      ).every((tab) => tab.classList.contains("ui-tabbed-panel__tab")),
    ).toBe(true);
    expect(
      Array.from(
        sidebarTabList!.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
      ).map((tab) => tab.textContent?.trim()),
    ).toEqual(["Properties", "Styling", "Layers"]);
    const sidebarHeader = container!.querySelector<HTMLElement>(
      ".system-composer__sidebar-header",
    );
    expect(
      sidebarTabList!.compareDocumentPosition(sidebarHeader!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    await click(button("Layers"));
    expect(
      container!
        .querySelector("#system-composer-properties-panel")
        ?.hasAttribute("hidden"),
    ).toBe(true);
    expect(
      container!
        .querySelector("#system-composer-layers-panel")
        ?.hasAttribute("hidden"),
    ).toBe(false);
    const layersPanel = container!.querySelector<HTMLElement>(
      "#system-composer-layers-panel",
    );
    expect(layersPanel?.textContent).not.toContain("Unassigned visual assets");
    expect(layersPanel?.textContent).toContain("System resources & logic");
    const collapseDetails = container!.querySelector<HTMLButtonElement>(
      "button[aria-label='Collapse Composer details sidebar']",
    );
    expect(collapseDetails).not.toBeNull();
    expect(collapseDetails?.closest("header")?.textContent).toContain(
      "Configure Application shell",
    );
    await click(collapseDetails!);
    expect(
      container!
        .querySelector("#system-composer-details-panel")
        ?.getAttribute("data-collapsed"),
    ).toBe("true");
    await click(
      container!.querySelector<HTMLButtonElement>(
        "button[aria-label='Expand Composer details sidebar']",
      )!,
    );
    expect(
      container!
        .querySelector("#system-composer-details-panel")
        ?.getAttribute("data-collapsed"),
    ).toBe("false");

    const workspace = container!.querySelector<HTMLElement>(
      ".system-composer__workspace",
    )!;
    expect(workspace.classList).toContain(
      "system-composer__workspace--without-library",
    );
    expect(container!.textContent).not.toContain("Asset Palette");

    const canvas = container!.querySelector<HTMLElement>(
      ".system-composer__panel--canvas",
    )!;
    expect(canvas.getAttribute("data-active-layout")).toBe(shell.definitionId);
    expect(canvas.querySelector("h3")?.textContent).toBe("Canvas");
    expect(
      Array.from(canvas.querySelectorAll<HTMLElement>("[data-slot-id]")).map(
        (slot) => slot.dataset.slotId,
      ),
    ).toEqual(["top-bar", "start-sidebar", "content", "states", "footer"]);
    expect(
      canvas.querySelector<HTMLElement>(
        '[data-instance-id="instance.shell"] > .system-composer__slots',
      )?.style.gridTemplateRows,
    ).toBe(
      "minmax(7rem, max-content) minmax(14rem, max-content) minmax(14rem, max-content) minmax(7rem, max-content)",
    );
    expect(
      canvas.querySelector('[data-slot-id="application-shell"]'),
    ).toBeNull();
    const statesRegion = canvas.querySelector<HTMLElement>(
      '[data-slot-id="states"]',
    )!;
    const statesContent = statesRegion.querySelector<HTMLElement>(
      ".system-composer__slot-content",
    )!;
    expect(statesRegion.getAttribute("data-collapsed")).toBe("true");
    expect(statesContent.hidden).toBe(true);
    expect(
      statesRegion.querySelector('[data-instance-id="instance.empty-state"]'),
    ).toBeNull();
    await click(ariaButton("Expand states region"));
    expect(statesRegion.getAttribute("data-collapsed")).toBe("false");
    expect(statesContent.hidden).toBe(false);
    expect(
      statesRegion.querySelector('[data-instance-id="instance.empty-state"]'),
    ).not.toBeNull();
    await click(ariaButton("Collapse states region"));
    expect(statesRegion.getAttribute("data-collapsed")).toBe("true");
    expect(statesContent.hidden).toBe(true);
    expect(
      statesRegion.querySelector('[data-instance-id="instance.empty-state"]'),
    ).toBeNull();

    expect(button("Undo").disabled).toBe(true);
    await click(button("Redo"));
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(button("Remove asset").disabled).toBe(true);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("scopes the redesigned canvas without pruning the draft or the keyboard tree", async () => {
    const system = composerAsset("builtin.system.system", ["application-shell"]);
    const shell = applicationLayout("builtin.layout.application.standard", ["content"], [["content"]], "single");
    const page = { ...composerAsset("builtin.shell.page", ["content"]), assetType: "page" as const };
    const card = composerAsset("builtin.container.card", ["body"]);
    const field = composerAsset("builtin.form.text-field", []);
    const names = ["root", "shell", "page", "group", "field", "other", "extra"];
    const catalog = [system, shell, page, card, field];
    const draft: SystemComposerDraft = {
      instances: [
        instance("root", system.definitionId, "Root"),
        instance("shell", shell.definitionId, "App"),
        instance("page", page.definitionId, "Page"),
        instance("group", card.definitionId, "Address"),
        instance("field", field.definitionId, "Town"),
        instance("other", field.definitionId, "Postal code"),
        instance("extra", page.definitionId, "Other page"),
        instance("unplaced", card.definitionId, "Unplaced"),
      ],
      placements: [
        placement("root", "application-shell", "shell"),
        placement("shell", "content", "page"),
        placement("page", "content", "group"),
        placement("group", "body", "field"),
        { ...placement("page", "content", "other"), order: 1 },
        { ...placement("shell", "content", "extra"), order: 1 },
      ],
      bindings: [],
    };
    const initial = JSON.stringify(draft);
    const mutate = vi.fn();
    const selected = vi.fn();
    let select!: (id: string) => void;
    function Editor({ version, unavailable, locked }: {
      readonly version: "classic" | "redesigned";
      readonly unavailable?: boolean;
      readonly locked?: boolean;
    }) {
      const [id, setId] = useState("page");
      select = setId;
      return (
        <InterfaceVersionContext.Provider value={version}>
          <SystemComposerStructureEditor
            draft={draft}
            rootInstanceRefs={[{ kind: "asset-instance", id: normalizeAssetId("root") }]}
            catalog={unavailable ? catalog.filter(asset => asset !== page) : catalog}
            protectedInstanceIds={new Set(["root", "shell"])}
            selectedInstanceId={id}
            propertiesPanel={<p>Edit properties of {id}</p>}
            stylingPanel={<p>Edit styles of {id}</p>}
            canUndo canRedo
            onSelect={next => { selected(next); if (!locked) setId(next); }}
            onAdd={mutate} onPlace={mutate} onRemove={mutate}
            onUndo={mutate} onRedo={mutate} onTargetSlotChange={mutate}
          />
        </InterfaceVersionContext.Provider>
      );
    }
    const items = () => Array.from(container!.querySelectorAll<HTMLButtonElement>('[role="treeitem"]'));
    const canvas = () => Array.from(container!.querySelectorAll<HTMLElement>(".system-composer__canvas [data-instance-id]"),
      node => node.dataset.instanceId);
    const canvasButton = (id: string) => container!.querySelector<HTMLButtonElement>(
      `[data-instance-id="${id}"] > .system-composer__canvas-node-heading > .system-composer__canvas-node-select`,
    )!;
    const crumbs = () => Array.from(container!.querySelectorAll<HTMLButtonElement>('[aria-label="Selected asset path"] button'));
    const choose = async (id: string) => {
      const control = canvasButton(id);
      control.focus();
      await click(control);
      expect(document.activeElement).toBe(canvasButton(id));
    };
    render(<Editor version="redesigned" />);
    expect(canvas()).toEqual(["page", "group", "field", "other"]);
    expect(container!.textContent).toContain("Edit properties of page");
    act(() => select("shell"));
    expect(canvas()).toEqual(names.slice(1));
    await choose("page");
    expect(canvas()).toEqual(["page", "group", "field", "other"]);
    await choose("group");
    expect(canvas()).toEqual(["group", "field"]);
    await choose("field");
    expect(canvas()).toEqual(["field"]);
    expect(crumbs().map(node => node.textContent)).toEqual(["Root", "App", "Page", "Address", "Town"]);
    expect(crumbs()[4]?.getAttribute("aria-current")).toBe("location");
    expect(container!.textContent).toContain("Edit properties of field");
    await click(button("Styling"));
    expect(container!.textContent).toContain("Edit styles of field");
    await click(button("Layers"));
    expect(items()).toHaveLength(names.length);
    expect(items().map(node => node.tabIndex)).toEqual([-1, -1, -1, -1, 0, -1, -1]);
    await fire(items()[4]!, "keydown", { key: "ArrowLeft" });
    expect(document.activeElement).toBe(items()[3]);
    expect(items()[3]!.getAttribute("aria-selected")).toBe("true");
    expect(canvas()).toEqual(["group", "field"]);
    await fire(items()[3]!, "keydown", { key: "ArrowLeft" });
    await choose("field");
    expect(items().filter(node => node.tabIndex === 0)).toEqual([items()[3]]);
    await click(crumbs()[2]!);
    expect(canvas()).toEqual(["page", "group", "field", "other"]);
    await click(button("Show full canvas"));
    expect(canvas()).toEqual(names.slice(1));
    await click(button("Focus selected branch"));
    expect(canvas()).toEqual(["page", "group", "field", "other"]);
    act(() => root!.render(<Editor version="classic" />));
    expect(canvas()).toEqual(names.slice(1));
    act(() => root!.render(<Editor version="redesigned" />));
    expect(canvas()).toEqual(["page", "group", "field", "other"]);
    act(() => root!.render(<Editor version="redesigned" locked />));
    const retained = canvasButton("group");
    retained.focus();
    await click(retained);
    expect(document.activeElement).toBe(retained);
    expect(canvas()).toEqual(["page", "group", "field", "other"]);
    act(() => root!.render(<Editor version="redesigned" unavailable />));
    expect(canvas()).toEqual(names.slice(1));
    expect(button("Focus selected branch").disabled).toBe(true);
    act(() => root!.render(<Editor version="redesigned" />));
    expect(canvas()).toEqual(["page", "group", "field", "other"]);
    for (const id of ["root", "unplaced", "stale"]) {
      act(() => select(id));
      expect(canvas()).toEqual(names.slice(1));
      expect(button("Focus selected branch").disabled).toBe(true);
      expect(items().filter(node => node.tabIndex === 0)).toEqual([items()[0]]);
    }
    act(() => select("field"));
    expect(canvas()).toEqual(["field"]);
    expect(selected.mock.calls).toEqual([["page"], ["group"], ["field"], ["group"], ["field"], ["page"], ["group"]]);
    expect(JSON.stringify(draft)).toBe(initial);
    expect(mutate).not.toHaveBeenCalled();
  });

  it("keeps a long native destination readable in Redesigned without changing the selected option", async () => {
    const system = composerAsset("builtin.system.system", ["application-shell"]);
    const shell = applicationLayout("builtin.layout.application.standard", ["content"], [["content"]], "single");
    const group = composerAsset("builtin.container.card", ["body"]);
    const item = composerAsset("builtin.ui.prose", []);
    const draft: SystemComposerDraft = {
      instances: [
        instance("root", system.definitionId, "Root"),
        instance("shell", shell.definitionId, "Dashboard"),
        instance("north", group.definitionId, "Northern customer correspondence and instructions"),
        instance("note", item.definitionId, "Note"),
      ],
      placements: [
        placement("root", "application-shell", "shell"),
        placement("shell", "content", "north"),
        { ...placement("shell", "content", "note"), order: 1 },
      ],
      bindings: [],
    };
    const place = vi.fn();
    // Switch only presentation. A replacement catalog intentionally resets the move target.
    const screen = (
      <SystemComposerStructureEditor
        draft={draft}
        rootInstanceRefs={[{ kind: "asset-instance", id: normalizeAssetId("root") }]}
        selectedInstanceId="note" catalog={[system, shell, group, item]}
        protectedInstanceIds={new Set(["root", "shell"])}
        canUndo={false} canRedo={false} onAdd={vi.fn()} onPlace={place}
        onSelect={vi.fn()} onRemove={vi.fn()} onUndo={vi.fn()} onRedo={vi.fn()}
      />
    );
    const editor = (version: "classic" | "redesigned") => (
      <InterfaceVersionContext.Provider value={version}>{screen}</InterfaceVersionContext.Provider>
    );
    render(editor("classic"));
    await click(button("Layers"));
    const move = container!.querySelector<HTMLSelectElement>("#system-composer-layers-panel select")!;
    await act(async () => {
      move.value = "north|body";
      move.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const label = "Northern customer correspondence and instructions / body";
    expect(move.selectedOptions[0]?.textContent).toBe(label);
    expect(container!.querySelector(".system-composer__move-path")).toBeNull();
    await act(async () => root!.render(editor("redesigned")));
    const cue = container!.querySelector(".system-composer__move-path")!;
    expect(cue.textContent).toBe("Destination: " + label);
    expect(cue.getAttribute("aria-hidden")).toBe("true");
    expect(move.getAttribute("aria-describedby")).toBeNull();
    expect(move.value).toBe("north|body");
    expect(place).not.toHaveBeenCalled();
    await click(button("Move selected asset"));
    expect(place).toHaveBeenCalledTimes(1);
    expect(place).toHaveBeenCalledWith("note", { parentInstanceId: "north", slotId: "body" });
  });

  it("distinguishes repeated destinations and candidates without substituting the chosen identity", async () => {
    const system = composerAsset("builtin.system.system", ["application-shell"]);
    const shell = applicationLayout("builtin.layout.application.standard", ["content"], [["content"]], "single");
    const group = composerAsset("builtin.container.card", ["body"]);
    const item = composerAsset("builtin.ui.prose", []);
    const first = { ...composerAsset("builtin.ui.greeting", []), displayName: "Welcome note" };
    const second = { ...composerAsset("builtin.ui.welcome", []), displayName: "Welcome   note" };
    const others = [first, second, item];
    const draft: SystemComposerDraft = {
      instances: [
        instance("root", system.definitionId, "Root"),
        instance("shell", shell.definitionId, "Dashboard"),
        instance("north", group.definitionId, "North"),
        instance("south", group.definitionId, "South"),
        instance("address.a", group.definitionId, "Address"),
        instance("address.b", group.definitionId, "Address"),
        instance("address.c", group.definitionId, "Address"),
        instance("note", item.definitionId, "Note"),
        instance("extra.a", item.definitionId, "Saved note"),
        instance("extra.b", item.definitionId, "Saved  note"),
      ],
      placements: [
        placement("root", "application-shell", "shell"),
        placement("shell", "content", "north"),
        { ...placement("shell", "content", "south"), order: 1 },
        placement("north", "body", "address.a"),
        placement("south", "body", "address.b"),
        { ...placement("south", "body", "address.c"), order: 1 },
        { ...placement("shell", "content", "note"), order: 2 },
      ],
      bindings: [],
    };
    const retained = JSON.stringify(draft);
    const place = vi.fn(), add = vi.fn();
    render(
      <SystemComposerStructureEditor
        draft={draft}
        rootInstanceRefs={[{ kind: "asset-instance", id: normalizeAssetId("root") }]}
        selectedInstanceId="note"
        catalog={[system, shell, group, ...others]} compatibleAssets={others}
        protectedInstanceIds={new Set(["root", "shell"])}
        canUndo={false} canRedo={false} onAdd={add} onPlace={place}
        onSelect={vi.fn()} onRemove={vi.fn()} onUndo={vi.fn()} onRedo={vi.fn()}
      />,
    );
    await click(button("Layers"));
    const move = container!.querySelector<HTMLSelectElement>("#system-composer-layers-panel select")!;
    const options = Array.from(move.options, option => [option.value, option.textContent]);
    expect(options).toContainEqual(["north|body", "North / body"]);
    expect(options).toContainEqual(["address.a|body", "Root › Dashboard › North › Address / body"]);
    expect(options).toContainEqual(["address.b|body", "Root › Dashboard › South › Address / body (address.b / body)"]);
    expect(options).toContainEqual(["address.c|body", "Root › Dashboard › South › Address / body (address.c / body)"]);
    expect(options.some(([value]) => value?.startsWith("note|"))).toBe(false);
    for (const id of ["address.a", "address.b", "address.c"]) {
      await act(async () => {
        move.value = id + "|body";
        move.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const cue = document.getElementById(move.getAttribute("aria-describedby")!)!;
      expect(cue.textContent).toBe("Destination: " + move.selectedOptions[0]?.textContent);
      await click(button("Move selected asset"));
      expect(place).toHaveBeenLastCalledWith("note", { parentInstanceId: id, slotId: "body" });
    }
    expect(place).toHaveBeenCalledTimes(3);
    const trigger = ariaButton("Add element to body in North");
    for (const selected of [first, second]) {
      await click(trigger);
      await flushAsync();
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".system-composer__asset-picker-card"));
      const matches = buttons.filter(b => b.querySelector("strong")?.textContent?.replace(/\s+/g, " ") === "Welcome note");
      expect(matches).toHaveLength(2);
      const chosen = matches.find(b => b.querySelector("small")?.textContent === selected.definitionId)!;
      expect(buttons.find(b => b.textContent?.includes(item.displayName))?.querySelector("small")).toBeNull();
      await click(chosen);
      await flushAsync();
      expect(add).toHaveBeenLastCalledWith(selected, { parentInstanceId: "north", slotId: "body" });
    }
    expect(add).toHaveBeenCalledTimes(2);
    for (const id of ["extra.a", "extra.b"]) {
      await click(trigger);
      await flushAsync();
      const existing = Array.from(document.querySelectorAll<HTMLButtonElement>(
        '[aria-labelledby="system-composer-unassigned-picker-heading"] .system-composer__asset-picker-card',
      ));
      expect(existing).toHaveLength(2);
      await click(existing.find(b => b.querySelector("small")?.textContent === id)!);
      await flushAsync();
      expect(place).toHaveBeenLastCalledWith(id, { parentInstanceId: "north", slotId: "body" });
    }
    expect(place).toHaveBeenCalledTimes(5);
    expect(add).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(draft)).toBe(retained);
  });

  it("renders every nested reference container and keeps all embedded assets visible", () => {
    const system = {
      ...composerAsset("builtin.system.system", ["application-shell"]),
      assetType: "system" as const,
    };
    const shell = applicationLayout(
      "builtin.layout.application.standard",
      ["top-bar", "content"],
      [["top-bar"], ["content"]],
      "single",
    );
    const page = {
      ...composerAsset("builtin.shell.page", ["content", "actions"]),
      assetType: "page" as const,
    };
    const assistant = {
      ...composerAsset("conversation.basic-assistant-system", ["interface"]),
      assetType: "system" as const,
    };
    const chatShell = {
      ...composerAsset("conversation.chat-shell", [
        "status",
        "history",
        "composer",
        "states",
      ]),
      assetType: "feature" as const,
    };
    const history = composerAsset("conversation.message-history-display", []);
    const composer = composerAsset("conversation.message-composer", [
      "input",
      "actions",
    ]);
    const input = composerAsset("conversation.user-message-input", []);
    const send = composerAsset("builtin.form.submit-action", []);
    const catalog = [
      system,
      shell,
      page,
      assistant,
      chatShell,
      history,
      composer,
      input,
      send,
    ];

    render(
      <SystemComposerStructureEditor
        draft={{
          instances: [
            instance("instance.root", system.definitionId, "System root"),
            instance("instance.shell", shell.definitionId, "Application shell"),
            {
              ...instance("instance.page", page.definitionId, "Assistant page"),
              definitionRef: {
                ...page.definitionRef,
                version: "1.0.0",
              },
            },
            instance(
              "instance.assistant",
              assistant.definitionId,
              "Basic assistant system",
            ),
            {
              ...instance(
                "instance.chat",
                chatShell.definitionId,
                "Conversation shell",
              ),
              definitionRef: {
                ...chatShell.definitionRef,
                version: "1.0.0",
              },
            },
            instance("instance.history", history.definitionId, "History"),
            instance("instance.composer", composer.definitionId, "Composer"),
            instance("instance.input", input.definitionId, "Message input"),
            instance("instance.send", send.definitionId, "Send"),
          ],
          placements: [
            placement("instance.root", "application-shell", "instance.shell"),
            placement("instance.shell", "content", "instance.page"),
            placement("instance.page", "content", "instance.assistant"),
            placement("instance.assistant", "interface", "instance.chat"),
            placement("instance.chat", "history", "instance.history"),
            placement("instance.chat", "composer", "instance.composer"),
            placement("instance.composer", "input", "instance.input"),
            placement("instance.composer", "actions", "instance.send"),
          ],
          bindings: [],
        }}
        rootInstanceRefs={[
          { kind: "asset-instance", id: normalizeAssetId("instance.root") },
        ]}
        catalog={catalog}
        compatibleAssets={catalog}
        layoutOptions={[shell]}
        selectedLayoutDefinitionId={shell.definitionId}
        selectedInstanceId="instance.page"
        targetSlot={undefined}
        protectedInstanceIds={
          new Set(["instance.root", "instance.shell", "instance.page"])
        }
        canUndo={false}
        canRedo={false}
        onSelect={vi.fn()}
        onTargetSlotChange={vi.fn()}
        onSelectLayout={vi.fn()}
        onAdd={vi.fn()}
        onPlace={vi.fn()}
        onRemove={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
      />,
    );

    const canvas = container!.querySelector<HTMLElement>(
      ".system-composer__panel--canvas",
    )!;
    const canvasInstanceIds = Array.from(
      canvas.querySelectorAll<HTMLElement>("[data-instance-id]"),
    ).map((node) => node.dataset.instanceId);
    expect(canvasInstanceIds).toHaveLength(8);
    expect(canvasInstanceIds).toEqual(
      expect.arrayContaining([
        "instance.shell",
        "instance.page",
        "instance.assistant",
        "instance.chat",
        "instance.history",
        "instance.composer",
        "instance.input",
        "instance.send",
      ]),
    );
    const assistantNode = canvas.querySelector<HTMLElement>(
      '[data-instance-id="instance.assistant"]',
    );
    const legacyPageRegion = canvas.querySelector<HTMLElement>(
      '[data-instance-id="instance.page"] [data-slot-id="content"]',
    );
    expect(legacyPageRegion?.dataset.structuralOnly).toBe("true");
    expect(
      assistantNode?.querySelector(
        '[data-slot-id="interface"] [data-instance-id="instance.chat"] [data-slot-id="composer"] [data-instance-id="instance.composer"] [data-slot-id="input"] [data-instance-id="instance.input"]',
      ),
    ).not.toBeNull();
    expect(
      assistantNode?.querySelector(
        '[data-instance-id="instance.composer"] [data-slot-id="actions"] [data-instance-id="instance.send"]',
      ),
    ).not.toBeNull();
    const legacyChatRegions = Array.from(
      canvas.querySelectorAll<HTMLElement>(
        '[data-instance-id="instance.chat"] > .system-composer__slots > [data-structural-only="true"]',
      ),
    );
    expect(
      legacyChatRegions
        .map((region) => region.dataset.slotId)
        .sort((left, right) => String(left).localeCompare(String(right))),
    ).toEqual(["composer", "history"]);
    expect(
      legacyChatRegions.every((region) => region.style.gridArea === ""),
    ).toBe(true);
    expect(container!.querySelector('[aria-label^="Drag "]')).toBeNull();

    for (const instanceId of [
      "instance.shell",
      "instance.page",
      "instance.assistant",
      "instance.chat",
      "instance.composer",
    ]) {
      const node = canvas.querySelector<HTMLElement>(
        `[data-instance-id="${instanceId}"]`,
      );
      expect(directEditablePreview(node)).toBeNull();
    }

    const historyNode = canvas.querySelector<HTMLElement>(
      '[data-instance-id="instance.history"]',
    );
    const historyPreview = directEditablePreview(historyNode);
    expect(
      historyPreview?.querySelector(
        '[data-foundation-definition="conversation.message-history-display"]',
      ),
    ).not.toBeNull();
    expect(historyPreview?.querySelector("textarea")).toBeNull();

    const inputNode = canvas.querySelector<HTMLElement>(
      '[data-instance-id="instance.input"]',
    );
    const inputPreview = directEditablePreview(inputNode);
    expect(
      inputPreview?.querySelector(
        '[data-foundation-definition="conversation.user-message-input"]',
      ),
    ).not.toBeNull();
    expect(inputPreview?.querySelector("textarea")).not.toBeNull();
    expect(inputPreview?.textContent).not.toContain("Conversation");

    expect(canvas.textContent).not.toContain("Send preview");
    expect(
      canvas.querySelector('[aria-label="Example conversation"]'),
    ).toBeNull();
  });

  it("offers predefined layouts as a native single-choice gallery", async () => {
    const onSelect = vi.fn();
    const presets = SYSTEM_FOUNDATION_LAYOUT_PRESETS.filter((preset) => preset.kind === "application-shell");
    const layouts = presets.map((preset) => ({
      ...applicationLayout(preset.presetId, preset.sourceOrder, preset.responsive.regular.areas, preset.responsive.regular.columnPattern),
      displayName: preset.displayName,
      slots: preset.slots,
    }));
    function LayoutFixture({ disabled = false }: { disabled?: boolean }) {
      const [selected, setSelected] = useState(layouts[0]!.definitionId);
      return <SystemLayoutGallery
        layouts={layouts}
        selectedDefinitionId={selected}
        disabled={disabled}
        mode="change"
        compact
        hideLegend
        onSelect={(layout) => { onSelect(layout); setSelected(layout.definitionId); }}
      />;
    }
    render(<LayoutFixture />);

    const choices = Array.from(
      container!.querySelectorAll<HTMLInputElement>(
        'input[name="system-layout"]',
      ),
    );
    expect(choices.map((choice) => choice.value)).toEqual(SYSTEM_FOUNDATION_APPLICATION_LAYOUT_IDS);
    expect(container!.querySelector("fieldset > legend")?.textContent).toBe("Layout");
    expect(choices[0]?.checked).toBe(true);

    for (const [index, choice] of choices.entries()) {
      const layout = layouts[index]!;
      expect(choice.type).toBe("radio");
      const label = choice.labels?.[0];
      expect(label?.querySelector("strong")?.textContent).toBe(layout.displayName);
      expect(label?.querySelector("[aria-hidden=true]")).toBe(choice.nextElementSibling);
      const regions = Array.from(label?.querySelectorAll<HTMLElement>("[data-layout-area]") ?? []);
      expect(regions.map((region) => region.style.gridArea)).toEqual(presets[index]!.sourceOrder);
      choice.focus();
      expect(document.activeElement).toBe(choice);
      if (index > 0) {
        await click(choice);
        expect(onSelect).toHaveBeenLastCalledWith(layout);
      }
      expect(choices.filter((item) => item.checked)).toEqual([choice]);
    }

    await act(async () => root!.render(<LayoutFixture disabled />));
    expect(choices.every((choice) => choice.matches(":disabled"))).toBe(true);
    await click(choices[0]!);
    expect(onSelect).toHaveBeenCalledTimes(layouts.length - 1);
    expect(choices.at(-1)?.checked).toBe(true);
  });

  it("loads layouts on demand and adds compatible elements through a container-scoped modal", async () => {
    const system = composerAsset("builtin.system.system", [
      "application-shell",
    ]);
    const shell = applicationLayout(
      "builtin.layout.application.standard",
      ["top-bar", "content"],
      [["top-bar"], ["content"]],
      "single",
    );
    const card = composerAsset("builtin.container.card", ["body"]);
    const formInput = {
      ...composerAsset("builtin.form.text-input", []),
      categoryId: "forms-fields",
    };
    const onAdd = vi.fn();
    const onPlace = vi.fn();
    const onTargetSlotChange = vi.fn();
    const pendingLayouts = Promise.withResolvers<{ ok: true; value: { items: typeof shell[] } }>();
    const loadLayouts = vi.fn()
      .mockRejectedValueOnce(new Error("Synthetic transport failure"))
      .mockReturnValue(pendingLayouts.promise);
    const loadCompatibleAssets = vi.fn().mockResolvedValue({
      ok: true,
      value: { items: [card, formInput] },
    });

    render(
      <SystemComposerStructureEditor
        draft={{
          instances: [
            instance("instance.root", "builtin.system.system", "System root"),
            instance("instance.shell", shell.definitionId, "Application shell"),
            instance("instance.card", card.definitionId, "Unassigned card"),
          ],
          placements: [
            placement("instance.root", "application-shell", "instance.shell"),
          ],
          bindings: [],
        }}
        rootInstanceRefs={[
          { kind: "asset-instance", id: normalizeAssetId("instance.root") },
        ]}
        catalog={[system, shell, card, formInput]}
        compatibleAssets={[card, formInput]}
        layoutOptions={[]}
        selectedLayoutDefinitionId={shell.definitionId}
        selectedInstanceId="instance.shell"
        protectedInstanceIds={new Set(["instance.root", "instance.shell"])}
        canUndo={false}
        canRedo={false}
        onSelect={vi.fn()}
        onTargetSlotChange={onTargetSlotChange}
        onSelectLayout={vi.fn()}
        loadLayouts={loadLayouts}
        loadCompatibleAssets={loadCompatibleAssets}
        onAdd={onAdd}
        onPlace={onPlace}
        onRemove={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
      />,
    );

    expect(loadLayouts).not.toHaveBeenCalled();
    await click(ariaButton("Show layouts"));
    await flushAsync();
    expect(container!.textContent).toContain("Unable to load predefined layouts. Reopen Layouts to retry.");
    await click(ariaButton("Hide layouts"));
    await click(ariaButton("Show layouts"));
    await click(ariaButton("Hide layouts"));
    await click(ariaButton("Show layouts"));
    expect(loadLayouts).toHaveBeenCalledTimes(2);
    pendingLayouts.resolve({ ok: true, value: { items: [shell] } });
    await flushAsync();
    expect(loadLayouts).toHaveBeenCalledTimes(2);
    expect(
      container!.querySelectorAll<HTMLInputElement>(
        'input[name="system-layout"]',
      ),
    ).toHaveLength(1);

    const addElement = ariaButton("Add element to content in Application shell");
    expect(addElement.closest("[data-slot-id]")?.getAttribute("data-slot-id")).toBe("content");
    expect(container!.querySelector(".system-composer__canvas-node-heading .system-composer__add-element")).toBeNull();
    await click(addElement);
    await flushAsync();
    expect(loadCompatibleAssets).toHaveBeenCalledWith(
      { parentInstanceId: "instance.shell", slotId: "content" },
      { limit: 48 },
    );
    const modal = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain("Unassigned visual assets");
    expect(modal?.textContent).toContain("Containers and layout");
    expect(modal?.textContent).toContain("Forms and inputs");
    const typeFilter = modal!.querySelector<HTMLSelectElement>(
      '[aria-label="Filter elements by type"]',
    )!;
    await act(async () => {
      typeFilter.value = "forms";
      typeFilter.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(modal?.textContent).toContain("builtin.form.text-input");
    expect(modal?.textContent).not.toContain("builtin.container.card");
    await act(async () => {
      typeFilter.value = "all";
      typeFilter.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const destination = Array.from(
      modal!.querySelectorAll<HTMLSelectElement>("select"),
    ).find((candidate) => candidate !== typeFilter)!;
    expect(destination.value).toBe("content");
    await act(async () => {
      destination.value = "top-bar";
      destination.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushAsync();
    expect(loadCompatibleAssets).toHaveBeenLastCalledWith(
      { parentInstanceId: "instance.shell", slotId: "top-bar" },
      { limit: 48 },
    );
    expect(onTargetSlotChange).toHaveBeenLastCalledWith({
      parentInstanceId: "instance.shell",
      slotId: "top-bar",
    });
    const newCard = Array.from(
      modal!.querySelectorAll<HTMLButtonElement>(
        ".system-composer__asset-picker-card",
      ),
    ).find((candidate) =>
      candidate.textContent?.includes("builtin.container.card"),
    );
    expect(newCard).not.toBeUndefined();
    await click(newCard!);
    expect(onAdd).toHaveBeenCalledWith(card, {
      parentInstanceId: "instance.shell",
      slotId: "top-bar",
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    await click(addElement);
    await flushAsync();
    const existingCard = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        ".system-composer__asset-picker-card",
      ),
    ).find((candidate) =>
      candidate.textContent?.includes("Existing unassigned element"),
    );
    expect(existingCard).not.toBeUndefined();
    await click(existingCard!);
    expect(onPlace).toHaveBeenCalledWith("instance.card", {
      parentInstanceId: "instance.shell",
      slotId: "content",
    });
    addElement.focus();
    await click(addElement);
    const reopened = document.querySelector<HTMLElement>('[role="dialog"]')!;
    await fire(reopened, "keydown", { key: "Escape" });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(addElement);
    expect(container!.querySelector('[aria-label^="Drag "]')).toBeNull();
  });
});

it("opens a collapsed region for insertion and focuses the new element when the region fills", async () => {
  const containerAsset = composerAsset("builtin.container.root", ["states"]);
  const system = {
    ...containerAsset,
    slots: containerAsset.slots.map((slot) => ({
      ...slot,
      cardinality: { minItems: 0, maxItems: 1 },
    })),
  };
  const card = composerAsset("builtin.container.card", []);
  const parent = instance("root", system.definitionId, "Root");
  const child = instance("child", card.definitionId, "New card");
  const onAdd = vi.fn();

  function Editor() {
    const [filled, setFilled] = useState(false);
    return (
      <SystemComposerStructureEditor
        draft={{
          instances: filled ? [parent, child] : [parent],
          placements: filled ? [placement("root", "states", "child")] : [],
          bindings: [],
        }}
        rootInstanceRefs={[{ kind: "asset-instance", id: parent.instanceId }]}
        catalog={[system, card]}
        compatibleAssets={[card]}
        selectedInstanceId={filled ? "child" : "root"}
        protectedInstanceIds={new Set()}
        canUndo={false}
        canRedo={false}
        onSelect={vi.fn()}
        onAdd={(asset, target) => {
          onAdd(asset, target);
          setFilled(true);
        }}
        onPlace={vi.fn()}
        onRemove={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
      />
    );
  }

  render(<Editor />);
  const addElement = ariaButton("Add element to states in Root");
  const region = addElement.closest("section")!;
  expect(region.dataset.collapsed).toBe("true");
  addElement.focus();
  await click(addElement);
  expect(region.dataset.collapsed).toBe("false");

  const choice = document.querySelector<HTMLButtonElement>(
    '[role="dialog"] .system-composer__asset-picker-card',
  )!;
  await click(choice);
  expect(onAdd).toHaveBeenCalledWith(card, { parentInstanceId: "root", slotId: "states" });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(addElement.disabled).toBe(true);
  expect(document.activeElement).toBe(
    region.querySelector('[data-instance-id="child"] .system-composer__canvas-node-select'),
  );
});

it("removes an old placeholder and confirms all nested assets before removing a container", async () => {
  function foundationAsset(id: string, slots: readonly string[]) {
    const asset = composerAsset(id, slots);
    return { ...asset, version: "3.0.0", definitionRef: { ...asset.definitionRef, version: "3.0.0" } };
  }
  const page = foundationAsset("builtin.layout.page.single", ["content"]);
  const pageDefinition = {
    ...page,
    slots: page.slots.map((slot) => ({ ...slot, cardinality: { minItems: 1, maxItems: 8 } })),
  };
  const placeholder = foundationAsset("builtin.state.empty-state", []);
  const card = foundationAsset("builtin.ui.card", ["content"]);
  const roots = [{ kind: "asset-instance" as const, id: normalizeAssetId("page") }];
  const catalog = [pageDefinition, placeholder, card];
  const initial: SystemComposerDraft = {
    instances: [
      { ...instance("page", page.definitionId, "Main page"), definitionRef: page.definitionRef },
      { ...instance("empty", placeholder.definitionId, "Empty content"), definitionRef: placeholder.definitionRef },
      { ...instance("card", card.definitionId, "Details card"), definitionRef: card.definitionRef },
      { ...instance("child", card.definitionId, "Child card"), definitionRef: card.definitionRef },
    ],
    placements: [
      placement("page", "content", "empty"),
      { ...placement("page", "content", "card"), order: 1 },
      placement("card", "content", "child"),
    ],
    bindings: [],
    structure: { schemaVersion: "system-builder-structure.v1", profile: "interactive" },
  };
  function Editor() {
    const [draft, setDraft] = useState(initial);
    const [selected, setSelected] = useState("page");
    const protectedIds = deriveProtectedSystemInstanceIds(draft, roots, catalog);
    return (
      <SystemComposerStructureEditor draft={draft} rootInstanceRefs={roots} catalog={catalog}
        selectedInstanceId={selected} protectedInstanceIds={protectedIds}
        canUndo={false} canRedo={false} onSelect={setSelected} onAdd={vi.fn()} onPlace={vi.fn()}
        onRemove={(id) => {
          const result = removeSystemComposerSubtree(draft, id, protectedIds);
          if (result.ok) {
            setDraft(result.value);
            setSelected("page");
          }
        }}
        onUndo={vi.fn()} onRedo={vi.fn()} />
    );
  }

  render(<Editor />);
  const node = (id: string) => container!.querySelector(`[data-instance-id="${id}"]`);
  const select = (id: string) => node(id)!.querySelector<HTMLButtonElement>(".system-composer__canvas-node-select")!;
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const dialogButton = (name: string) => Array.from(dialog().querySelectorAll("button"))
    .find((candidate) => candidate.textContent?.trim() === name)!;
  expect(node("page")!.querySelector('button[aria-label="Remove Main page"]')).toBeNull();

  await click(select("empty"));
  await click(ariaButton("Remove Empty content"));
  expect(dialog().textContent).toContain("Empty content");
  expect(dialog().textContent).not.toContain("All child assets");
  expect(node("empty")).not.toBeNull();
  await click(dialogButton("Remove asset"));
  expect(node("empty")).toBeNull();
  expect(document.activeElement).toBe(select("page"));

  await click(select("card"));
  const removeCard = ariaButton("Remove Details card");
  removeCard.focus();
  await click(removeCard);
  expect(dialog().textContent).toContain("All child assets will also be removed");
  expect(dialog().textContent).toContain("1 total");
  expect(document.activeElement).toBe(dialogButton("Cancel"));
  await click(dialogButton("Cancel"));
  expect(node("card")).not.toBeNull();
  expect(node("child")).not.toBeNull();
  expect(document.activeElement).toBe(removeCard);
  await click(removeCard);
  await click(dialogButton("Remove asset"));
  expect(node("card")).toBeNull();
  expect(node("child")).toBeNull();
  expect(node("page")).not.toBeNull();
});

it("ignores a late Load more response after the destination changes", async () => {
  const system = composerAsset("builtin.container.root", ["one", "two"]);
  const first = composerAsset("builtin.container.first", []);
  const stale = composerAsset("builtin.container.stale", []);
  let resolveMore: (value: any) => void = () => {};
  const loader = vi.fn((target, query) => query.cursor
    ? new Promise(resolve => { resolveMore = resolve; })
    : Promise.resolve({ok: true, value: {items: target.slotId === "one" ? [first] : [], ...(target.slotId === "one" ? {nextCursor: "page.two"} : {})}}));
  render(<SystemComposerStructureEditor draft={{instances: [instance("root", system.definitionId, "Root")], placements: [], bindings: []}}
    rootInstanceRefs={[{kind: "asset-instance", id: normalizeAssetId("root")}]} catalog={[system, first, stale]} selectedInstanceId="root"
    protectedInstanceIds={new Set()} canUndo={false} canRedo={false} onSelect={vi.fn()} onAdd={vi.fn()} onPlace={vi.fn()}
    onRemove={vi.fn()} onUndo={vi.fn()} onRedo={vi.fn()} loadCompatibleAssets={loader as any} />);
  await click(ariaButton("Add element to one in Root")); await flushAsync();
  const more = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent?.trim() === "Load more")!;
  await click(more);
  const modal = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const filter = modal.querySelector('[aria-label="Filter elements by type"]');
  const destination = Array.from(modal.querySelectorAll<HTMLSelectElement>("select")).find(select => select !== filter)!;
  await act(async () => { destination.value = "two"; destination.dispatchEvent(new Event("change", {bubbles: true})); });
  await flushAsync();
  await act(async () => { resolveMore({ok: true, value: {items: [stale], nextCursor: "page.three"}}); });
  await flushAsync();
  expect(modal.textContent).not.toContain(stale.definitionId);
  expect(Array.from(modal.querySelectorAll("button")).some(button => button.textContent?.trim() === "Load more")).toBe(false);
});

function render(element: React.ReactNode): void {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(element));
}

function directEditablePreview(node: HTMLElement | null): HTMLElement | null {
  return (
    (Array.from(node?.children ?? []).find((child) =>
      child.classList.contains("system-composer__editable-preview"),
    ) as HTMLElement | undefined) ?? null
  );
}

function button(label: string): HTMLButtonElement {
  const match = Array.from(
    container!.querySelectorAll<HTMLButtonElement>("button"),
  ).find((candidate) => candidate.textContent?.trim() === label);
  if (!match) throw new Error(`Missing button: ${label}`);
  return match;
}

function ariaButton(label: string): HTMLButtonElement {
  const match = container!.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  );
  if (!match) throw new Error(`Missing aria button: ${label}`);
  return match;
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => element.click());
}
async function fire(
  element: HTMLElement,
  type: string,
  init: KeyboardEventInit,
): Promise<void> {
  await act(async () =>
    element.dispatchEvent(new KeyboardEvent(type, { ...init, bubbles: true })),
  );
}

async function flushFocus(): Promise<void> {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function flushAsync(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function instance(
  instanceId: string,
  definitionId: string,
  displayName: string,
): AssetInstance {
  return {
    instanceId: normalizeAssetId(instanceId),
    definitionRef: {
      kind: "asset-definition-version",
      id: normalizeAssetId(definitionId),
      version: "2.0.0",
    },
    displayName,
    lifecycleStatus: "draft",
    selectedConfiguration: {},
    provenance: { sourceKind: "system-generated" },
  };
}

function placement(
  parentId: string,
  slotId: string,
  childId: string,
): AssetPlacement {
  return {
    schemaVersion: ASSET_PLACEMENT_SCHEMA_VERSION,
    placementId: normalizeAssetId(`placement.${parentId}.${slotId}.${childId}`),
    parentInstanceRef: {
      kind: "asset-instance",
      id: normalizeAssetId(parentId),
    },
    slotId: normalizeAssetSlotId(slotId),
    childInstanceRef: { kind: "asset-instance", id: normalizeAssetId(childId) },
    order: 0,
  };
}

function composerAsset(
  definitionId: string,
  slotIds: readonly string[],
): SystemBuilderComposerAsset {
  return {
    definitionRef: {
      kind: "asset-definition-version",
      id: normalizeAssetId(definitionId),
      version: "2.0.0",
    },
    definitionId,
    version: "2.0.0",
    displayName: definitionId,
    description: `${definitionId} description`,
    assetType: "ui-component",
    assetFamily: "structural",
    lifecycleStatus: "published",
    builtIn: true,
    ports: [],
    slots: slotIds.map((slotId) => ({
      schemaVersion: "asset-slot-definition.v1",
      slotId: normalizeAssetSlotId(slotId),
      displayName: slotId,
      cardinality: { minItems: 0, maxItems: 8 },
      acceptedAssetTypes: ["ui-component"],
    })),
    compatibility: { status: "compatible" },
    implementationAvailability: "trusted-system-foundation",
    previewAvailability: "trusted-declarative",
  };
}

function applicationLayout(
  definitionId: string,
  slotIds: readonly string[],
  areas: readonly (readonly string[])[],
  columnPattern:
    "single" | "start-content" | "content-end" | "equal-split" | "three-panel",
): SystemBuilderComposerAsset {
  return {
    ...composerAsset(definitionId, slotIds),
    layoutRole: "application-shell",
    layoutGeometry: {
      columnPattern,
      areas,
      sourceOrder: slotIds,
      dimensionsLocked: true,
    },
  };
}
