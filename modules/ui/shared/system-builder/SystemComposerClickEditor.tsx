import {
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type {
  AssetInstance,
  AssetPlacement,
  AssetReference,
} from "../../../contracts/asset";
import type {
  SystemBuilderComposerAsset,
  SystemBuilderComposerCatalog,
  SystemBuilderComposerLayoutGeometry,
  SystemBuilderResult,
} from "../../../contracts/system-builder";
import {
  ApplicationIcon,
  type ApplicationIconName,
} from "../components/ApplicationIcon";
import { EmptyState } from "../components/EmptyState";
import { InterfaceVersionContext } from "../components/InterfaceVersionControl";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { ModalDialog } from "../components/ModalDialog";
import { FoundationAssetPreview } from "../foundation-assets";
import {
  buildSystemComposerTree,
  createSystemComposerFormPlacementPolicy,
  flattenSystemComposerTree,
  systemComposerDescendantIds,
  type SystemComposerDraft,
  type SystemComposerTreeNode,
} from "./systemComposerDraft";
import {
  groupSystemComposerUnplacedInstances,
  isSystemComposerVisualAsset,
  isSystemComposerVisualInstance,
  systemComposerAssetForInstance,
} from "./systemComposerAssetClassification";

export interface SystemComposerTargetSlot {
  readonly parentInstanceId: string;
  readonly slotId: string;
  readonly order?: number;
}

export type SystemComposerSidebarTab = "properties" | "styling" | "layers";
const composerDetailsTabs = ["properties", "styling", "layers"] as const;

export interface SystemComposerAssetBrowseRequest {
  readonly searchText?: string;
  readonly cursor?: string;
  readonly limit?: number;
}

interface SystemComposerCanvasSlot {
  readonly slot: SystemBuilderComposerAsset["slots"][number];
  readonly editable: boolean;
}

type OpenRegionPicker = (
  node: SystemComposerTreeNode,
  slotId: string,
  trigger: HTMLButtonElement,
) => void;

interface AssetPickerState {
  readonly parentInstanceId: string;
  readonly slotId: string;
}

interface MoveTarget {
  readonly key: string;
  readonly showPath?: boolean;
  readonly label: string;
  readonly target: SystemComposerTargetSlot;
}

const EMPTY_COMPOSER_ASSETS: readonly SystemBuilderComposerAsset[] = [];

type ComposerAssetBrowseCategoryId =
  | "containers"
  | "navigation"
  | "forms"
  | "actions"
  | "content"
  | "feedback"
  | "conversation"
  | "other";

interface ComposerAssetBrowseCategory {
  readonly id: ComposerAssetBrowseCategoryId;
  readonly label: string;
  readonly description: string;
}

const COMPOSER_ASSET_BROWSE_CATEGORIES: readonly ComposerAssetBrowseCategory[] =
  [
    {
      id: "containers",
      label: "Containers and layout",
      description:
        "Pages, cards, panels, and other elements that contain content.",
    },
    {
      id: "navigation",
      label: "Navigation",
      description: "Menus, links, tabs, breadcrumbs, and navigation regions.",
    },
    {
      id: "forms",
      label: "Forms and inputs",
      description: "Forms, fields, inputs, selectors, and validation controls.",
    },
    {
      id: "actions",
      label: "Actions and controls",
      description: "Buttons, action groups, and interactive controls.",
    },
    {
      id: "content",
      label: "Content and data display",
      description: "Text, tables, lists, metrics, media, and data previews.",
    },
    {
      id: "feedback",
      label: "Status and feedback",
      description: "Loading, empty, error, success, and status elements.",
    },
    {
      id: "conversation",
      label: "Conversation",
      description: "Messages, prompts, responses, and conversational surfaces.",
    },
    {
      id: "other",
      label: "Other UI",
      description: "Other compatible visual elements.",
    },
  ];

export interface SystemComposerStructureEditorProps {
  readonly browseScopeKey?: string;
  readonly draft: SystemComposerDraft;
  readonly rootInstanceRefs: readonly AssetReference[];
  readonly catalog: readonly SystemBuilderComposerAsset[];
  readonly compatibleAssets?: readonly SystemBuilderComposerAsset[];
  readonly layoutOptions?: readonly SystemBuilderComposerAsset[];
  readonly selectedLayoutDefinitionId?: string;
  readonly layoutSelectionDisabled?: boolean;
  readonly selectedInstanceId?: string;
  readonly targetSlot?: SystemComposerTargetSlot;
  readonly protectedInstanceIds: ReadonlySet<string>;
  readonly propertiesPanel?: ReactNode;
  readonly stylingPanel?: ReactNode;
  readonly catalogLoading?: boolean;
  readonly catalogError?: string;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onSelect: (instanceId: string) => void;
  readonly onTargetSlotChange?: (target: SystemComposerTargetSlot) => void;
  readonly onSelectLayout?: (layout: SystemBuilderComposerAsset) => void;
  readonly loadLayouts?: () => Promise<
    SystemBuilderResult<SystemBuilderComposerCatalog>
  >;
  readonly loadCompatibleAssets?: (
    target: SystemComposerTargetSlot,
    query: SystemComposerAssetBrowseRequest,
  ) => Promise<SystemBuilderResult<SystemBuilderComposerCatalog>>;
  readonly onSidebarTabChange?: (tab: SystemComposerSidebarTab) => void;
  readonly onAdd: (
    asset: SystemBuilderComposerAsset,
    target: SystemComposerTargetSlot,
  ) => void;
  readonly onPlace: (
    instanceId: string,
    target: SystemComposerTargetSlot,
  ) => void;
  readonly onRemove: (instanceId: string) => void;
  readonly editableFormIds?: ReadonlySet<string>;
  readonly onEditForm?: (instanceId: string) => void;
  readonly revealInstanceId?: string;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
}

export function SystemComposerStructureEditor({
  browseScopeKey,
  draft,
  rootInstanceRefs,
  catalog,
  compatibleAssets = EMPTY_COMPOSER_ASSETS,
  layoutOptions = EMPTY_COMPOSER_ASSETS,
  selectedLayoutDefinitionId,
  layoutSelectionDisabled = false,
  selectedInstanceId,
  protectedInstanceIds,
  propertiesPanel,
  stylingPanel,
  catalogLoading = false,
  catalogError,
  canUndo,
  canRedo,
  onSelect,
  onTargetSlotChange,
  onSelectLayout,
  loadLayouts,
  loadCompatibleAssets,
  onSidebarTabChange,
  onAdd,
  onPlace,
  onRemove,
  editableFormIds,
  onEditForm,
  revealInstanceId,
  onUndo,
  onRedo,
}: SystemComposerStructureEditorProps) {
  const version = useContext(InterfaceVersionContext);
  const [focusByVersion, setFocusMode] = useState<Partial<Record<typeof version, boolean>>>({});
  const [pendingCanvasFocus, setPendingCanvasFocus] = useState<string>();
  const [sidebarTab, setSidebarTab] =
    useState<SystemComposerSidebarTab>("properties");
  const [detailsCollapsed, setDetailsCollapsed] = useState(false);
  const [responsiveDetailsOpen, setResponsiveDetailsOpen] = useState(false);
  const [layoutsExpanded, setLayoutsExpanded] = useState(false);
  const [layoutsLoading, setLayoutsLoading] = useState(false);
  const [layoutsLoaded, setLayoutsLoaded] = useState(false);
  const [loadedLayouts, setLoadedLayouts] = useState<
    readonly SystemBuilderComposerAsset[]
  >([]);
  const [layoutError, setLayoutError] = useState<string>();
  const [assetPicker, setAssetPicker] = useState<AssetPickerState>();
  const [assetSearch, setAssetSearch] = useState("");
  const [assetCategoryId, setAssetCategoryId] = useState<
    ComposerAssetBrowseCategoryId | "all"
  >("all");
  const deferredAssetSearch = useDeferredValue(assetSearch);
  const [assetResults, setAssetResults] = useState<
    readonly SystemBuilderComposerAsset[]
  >([]);
  const [assetNextCursor, setAssetNextCursor] = useState<string>();
  const [assetLoading, setAssetLoading] = useState(false);
  const [assetError, setAssetError] = useState<string>();
  const [pendingRemoval, setPendingRemoval] = useState<{
    draft: SystemComposerDraft;
    instanceId: string;
    name: string;
    descendants: number;
  }>();
  const removalDescriptionId = useId();
  const moveDescriptionId = useId();
  const [moveTargetKey, setMoveTargetKey] = useState("");
  const [collapsedInstanceIds, setCollapsedInstanceIds] = useState<
    ReadonlySet<string>
  >(new Set());
  const treeItemRefs = useRef(new Map<string, HTMLButtonElement>());
  const detailsPanelRef = useRef<HTMLElement>(null);
  const detailsToggleRefs = useRef(
    new Map<SystemComposerSidebarTab, HTMLButtonElement>(),
  );
  const detailsTabRefs = useRef(new Map<SystemComposerSidebarTab, HTMLButtonElement>());
  const canvasRef = useRef<HTMLDivElement>(null);
  const canvasHeadingRef = useRef<HTMLHeadingElement>(null);
  const removedInstanceId = useRef<string | undefined>(undefined);
  const pickerTrigger = useRef<HTMLButtonElement | undefined>(undefined);
  const insertedFrom = useRef<HTMLButtonElement | undefined>(undefined);
  const assetGeneration = useRef(0);
  const assetCursors = useRef(new Set<string>());
  const layoutRequest = useRef<object | undefined>(undefined);
  const loadCompatibleAssetsRef = useRef(loadCompatibleAssets);
  const sidebarChangeRef = useRef(onSidebarTabChange);
  loadCompatibleAssetsRef.current = loadCompatibleAssets;
  sidebarChangeRef.current = onSidebarTabChange;

  const tree = useMemo(
    () => buildSystemComposerTree(draft, rootInstanceRefs),
    [draft, rootInstanceRefs],
  );
  const formPlacement = useMemo(() => createSystemComposerFormPlacementPolicy(draft), [draft]);
  const flatTree = useMemo(() => flattenSystemComposerTree(tree), [tree]);
  const {
    unplacedInstances,
    unassignedVisualInstances,
    systemResourceInstances,
  } = useMemo(
    () =>
      groupSystemComposerUnplacedInstances({
        instances: draft.instances,
        placements: draft.placements,
        rootInstanceRefs,
        catalog,
      }),
    [catalog, draft.instances, draft.placements, rootInstanceRefs],
  );
  const visibleTreeItems = useMemo(
    () => flattenVisibleSystemComposerTree(tree, collapsedInstanceIds),
    [collapsedInstanceIds, tree],
  );
  const placedSelection = flatTree.find(
    (node) => String(node.instance.instanceId) === selectedInstanceId,
  );
  const selectedNode =
    placedSelection ??
    unplacedInstances
      .filter((instance) => String(instance.instanceId) === selectedInstanceId)
      .map(
        (instance) =>
          ({ instance, depth: 1, children: [] }) as SystemComposerTreeNode,
      )[0];
  const removal = pendingRemoval?.draft === draft ? pendingRemoval : undefined;
  useEffect(() => {
    if (!removedInstanceId.current) return;
    const instanceId = removedInstanceId.current;
    removedInstanceId.current = undefined;
    if (draft.instances.some((instance) => String(instance.instanceId) === instanceId)) return;
    const selected = canvasRef.current?.querySelector<HTMLButtonElement>(
      '.system-composer__canvas-node[data-selected="true"] > .system-composer__canvas-node-heading > .system-composer__canvas-node-select',
    );
    (selected ?? canvasHeadingRef.current)?.focus();
  }, [draft, removal]);

  function requestAssetRemoval(instanceId: string) {
    if (protectedInstanceIds.has(instanceId)) return;
    const instance = draft.instances.find((item) => String(item.instanceId) === instanceId);
    if (!instance) return;
    setPendingRemoval({
      draft,
      instanceId,
      name: instance.displayName ?? String(instance.definitionRef.id),
      descendants: systemComposerDescendantIds(draft.placements, instanceId).size,
    });
  }
  const breadcrumb = selectedNode
    ? breadcrumbFor(selectedNode, draft.instances, draft.placements)
    : [];
  const visualCanvasTree = useMemo(
    () => systemComposerVisualCanvasRoots(tree, catalog),
    [catalog, tree],
  );
  // Presentation only. Placement, validation and history still operate on the full draft.
  const selectableLayer = version === "redesigned" && placedSelection &&
    !isSystemComposerVisualInstance(placedSelection.instance, catalog)
    ? undefined
    : placedSelection;
  const focusMode = focusByVersion[version] ?? (version === "redesigned");
  const branch = focusMode ? selectableLayer : undefined;
  const canvasTree = branch ? [branch] : visualCanvasTree;
  const treeTabStop = version === "redesigned"
    ? [...breadcrumb].reverse().find(instance =>
        visibleTreeItems.some(item => item.instance.instanceId === instance.instanceId),
      )?.instanceId ?? visibleTreeItems[0]?.instance.instanceId
    : undefined;

  function selectOnCanvas(id: string) {
    if (version === "redesigned" && focusByVersion[version] !== false && id !== selectedInstanceId) {
      setPendingCanvasFocus(id);
    }
    onSelect(id);
  }

  useEffect(() => {
    if (!pendingCanvasFocus) return;
    setPendingCanvasFocus(undefined);
    const canvas = canvasRef.current;
    if (
      !canvas || canvas.closest("[inert]") || !branch ||
      pendingCanvasFocus !== selectedInstanceId ||
      canvas.ownerDocument.activeElement !== canvas.ownerDocument.body
    ) return;
    // The original child button was unmounted when its branch became the canvas.
    canvas.querySelector<HTMLButtonElement>(
      ':scope > .system-composer__canvas-node[data-selected="true"] > .system-composer__canvas-node-heading > .system-composer__canvas-node-select',
    )?.focus();
  }, [branch, pendingCanvasFocus, selectedInstanceId]);
  const activeCanvasLayout = definitionForInstance(
    visualCanvasTree[0]?.instance,
    catalog,
  );
  const pickerParentNode = assetPicker
    ? flatTree.find(
        (node) =>
          String(node.instance.instanceId) === assetPicker.parentInstanceId,
      )
    : undefined;
  const pickerParentDefinition = definitionForInstance(
    pickerParentNode?.instance,
    catalog,
  );
  const pickerDestination = pickerParentNode?.instance.displayName ??
    pickerParentDefinition?.displayName ?? "container";
  const pickerSlots = pickerParentNode
    ? canvasSlotsForNode(pickerParentNode, pickerParentDefinition).filter(
        ({ slot, editable }) => editable && hasRegionCapacity(pickerParentNode, slot),
      )
    : [];
  const activePickerSlot = pickerSlots.find(
    ({ slot }) => String(slot.slotId) === assetPicker?.slotId,
  )?.slot;
  const activePickerTarget =
    assetPicker && activePickerSlot
      ? {
          parentInstanceId: assetPicker.parentInstanceId,
          slotId: String(activePickerSlot.slotId),
        }
      : undefined;
  const pickerAssets = useMemo(() => activePickerTarget ? assetResults.filter((asset) =>
    formPlacement.permits(asset.definitionRef, activePickerTarget.parentInstanceId, activePickerTarget.slotId)) : [],
  [activePickerTarget?.parentInstanceId, activePickerTarget?.slotId, assetResults, formPlacement]);
  const compatibleDefinitionKeys = useMemo(
    () =>
      new Set(
        pickerAssets.map((asset) => `${asset.definitionId}@${asset.version}`),
      ),
    [pickerAssets],
  );
  const compatibleUnassigned = unassignedVisualInstances.filter((instance) =>
    compatibleDefinitionKeys.has(
      `${String(instance.definitionRef.id)}@${instance.definitionRef.version ?? ""}`,
    ) && activePickerTarget && formPlacement.permits(instance.definitionRef, activePickerTarget.parentInstanceId,
      activePickerTarget.slotId, String(instance.instanceId)),
  );
  const assetResultGroups = useMemo(
    () => groupComposerAssetsForBrowse(pickerAssets),
    [pickerAssets],
  );
  const visibleAssetResultGroups =
    assetCategoryId === "all"
      ? assetResultGroups
      : assetResultGroups.filter(
          (group) => group.category.id === assetCategoryId,
        );
  const repeatedCandidates = repeatedNames(
    visibleAssetResultGroups.flatMap(({ items }) => items.map(candidateCaption)),
  );
  const visibleAssetResultCount = visibleAssetResultGroups.reduce(
    (count, group) => count + group.items.length,
    0,
  );
  const visibleCompatibleUnassigned = compatibleUnassigned.filter(
    (instance) => {
      if (assetCategoryId === "all") return true;
      const definition = definitionForInstance(instance, catalog);
      return (
        definition !== undefined &&
        categoryForComposerAsset(definition).id === assetCategoryId
      );
    },
  );
  const repeatedUnassigned = repeatedNames(
    visibleCompatibleUnassigned.map(unassignedName),
  );
  const moveTargets = useMemo(
    () =>
      selectedNode
        ? buildMoveTargets(selectedNode, flatTree, catalog, draft.placements, formPlacement)
        : [],
    [catalog, draft.placements, flatTree, formPlacement, selectedNode],
  );
  const selectedMoveTarget =
    moveTargets.find((entry) => entry.key === moveTargetKey) ?? moveTargets[0];
  const selectedPlacement = selectedNode?.placement;
  const selectedSiblingCount = selectedPlacement
    ? draft.placements.filter(
        (placement) =>
          String(placement.parentInstanceRef.id) ===
            String(selectedPlacement.parentInstanceRef.id) &&
          String(placement.slotId) === String(selectedPlacement.slotId),
      ).length
    : 0;

  useEffect(() => {
    sidebarChangeRef.current?.(sidebarTab);
  }, [sidebarTab]);

  useEffect(() => {
    setMoveTargetKey(moveTargets[0]?.key ?? "");
  }, [selectedInstanceId, moveTargets]);

  useEffect(() => {
    if (!selectedInstanceId) return;
    const frame = globalThis.requestAnimationFrame?.(() => {
      const element = Array.from(
        canvasRef.current?.querySelectorAll<HTMLElement>(
          "[data-instance-id]",
        ) ?? [],
      ).find(
        (candidate) => candidate.dataset.instanceId === selectedInstanceId,
      );
      if (typeof element?.scrollIntoView === "function") {
        element.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
    return () => {
      if (frame !== undefined) globalThis.cancelAnimationFrame?.(frame);
    };
  }, [draft.instances.length, draft.placements, selectedInstanceId]);

  useEffect(() => () => {
    layoutRequest.current = undefined;
  }, []);

  useEffect(() => {
    if (assetPicker) return;
    const trigger = insertedFrom.current;
    insertedFrom.current = undefined;
    if (!trigger || (trigger.isConnected && !trigger.disabled)) return;
    canvasRef.current?.querySelector<HTMLButtonElement>(
      '.system-composer__canvas-node[data-selected="true"] > .system-composer__canvas-node-heading > .system-composer__canvas-node-select',
    )?.focus();
  }, [assetPicker]);

  useEffect(() => {
    const generation = ++assetGeneration.current;
    assetCursors.current.clear();
    if (!activePickerTarget) {
      setAssetResults([]);
      setAssetNextCursor(undefined);
      setAssetLoading(false);
      setAssetError(undefined);
      return;
    }
    onTargetSlotChange?.(activePickerTarget);
    let active = true;
    setAssetLoading(true);
    setAssetError(undefined);
    const loader = loadCompatibleAssetsRef.current;
    if (!loader) {
      const query = deferredAssetSearch.trim().toLowerCase();
      setAssetResults(
        compatibleAssets.filter(
          (asset) =>
            asset.compatibility.status === "compatible" &&
            isSystemComposerVisualAsset(asset) &&
            (!query ||
              `${asset.displayName} ${asset.definitionId} ${asset.assetType}`
                .toLowerCase()
                .includes(query)),
        ),
      );
      setAssetNextCursor(undefined);
      setAssetLoading(false);
      return;
    }
    void loader(activePickerTarget, {
      ...(deferredAssetSearch.trim()
        ? { searchText: deferredAssetSearch.trim() }
        : {}),
      limit: 48,
    }).then((result) => {
      if (!active || generation !== assetGeneration.current) return;
      if (result.ok) {
        setAssetResults(result.value.items.filter(isSystemComposerVisualAsset));
        setAssetNextCursor(result.value.nextCursor);
      } else {
        setAssetResults([]);
        setAssetNextCursor(undefined);
        setAssetError(result.error.message);
      }
      setAssetLoading(false);
    });
    return () => {
      active = false;
    };
  }, [
    browseScopeKey,
    activePickerTarget?.parentInstanceId,
    activePickerTarget?.slotId,
    compatibleAssets,
    deferredAssetSearch,
    onTargetSlotChange,
  ]);

  const loadMoreAssets = async () => {
    if (!activePickerTarget || !assetNextCursor || assetLoading) return;
    const loader = loadCompatibleAssetsRef.current;
    if (!loader) return;
    setAssetLoading(true);
    setAssetError(undefined);
    const generation = assetGeneration.current;
    const requestedCursor = assetNextCursor;
    if (assetCursors.current.has(requestedCursor)) { setAssetNextCursor(undefined); setAssetLoading(false); setAssetError("Unable to continue browsing assets. Search again."); return; }
    assetCursors.current.add(requestedCursor);
    const result = await loader(activePickerTarget, {
      ...(deferredAssetSearch.trim()
        ? { searchText: deferredAssetSearch.trim() }
        : {}),
      cursor: assetNextCursor,
      limit: 48,
    });
    if (generation !== assetGeneration.current) return;
    if (result.ok) {
      if (result.value.nextCursor && assetCursors.current.has(result.value.nextCursor)) { setAssetNextCursor(undefined); setAssetLoading(false); setAssetError("Unable to continue browsing assets. Search again."); return; }
      const merged = new Map(
        assetResults.map((asset) => [
          `${asset.definitionId}@${asset.version}`,
          asset,
        ]),
      );
      for (const asset of result.value.items.filter(
        isSystemComposerVisualAsset,
      )) {
        merged.set(`${asset.definitionId}@${asset.version}`, asset);
      }
      setAssetResults([...merged.values()]);
      setAssetNextCursor(result.value.nextCursor);
    } else {
      assetCursors.current.delete(requestedCursor);
      setAssetError(result.error.message);
    }
    setAssetLoading(false);
  };

  const openAssetPicker: OpenRegionPicker = (node, slotId, trigger) => {
    const definition = definitionForInstance(node.instance, catalog);
    const available = canvasSlotsForNode(node, definition).some(
      ({ slot, editable }) =>
        editable && String(slot.slotId) === slotId && hasRegionCapacity(node, slot),
    );
    if (!available) return;
    pickerTrigger.current = trigger;
    setAssetSearch("");
    setAssetCategoryId("all");
    setAssetResults([]);
    setAssetNextCursor(undefined);
    setAssetError(undefined);
    setAssetPicker({
      parentInstanceId: String(node.instance.instanceId),
      slotId,
    });
  };

  const closeAssetPicker = () => {
    assetGeneration.current++;
    pickerTrigger.current = undefined;
    setAssetPicker(undefined);
    setAssetSearch("");
    setAssetCategoryId("all");
    setAssetResults([]);
    setAssetNextCursor(undefined);
    setAssetError(undefined);
  };

  function finishAssetSelection() {
    insertedFrom.current = pickerTrigger.current;
    closeAssetPicker();
  }

  const moveTreeFocus = (
    event: KeyboardEvent<HTMLButtonElement>,
    node: SystemComposerTreeNode,
  ) => {
    const id = String(node.instance.instanceId);
    const index = visibleTreeItems.findIndex(
      (item) => String(item.instance.instanceId) === id,
    );
    let nextId: string | undefined;
    if (event.key === "ArrowDown") {
      nextId = visibleTreeItems[index + 1]
        ? String(visibleTreeItems[index + 1]?.instance.instanceId)
        : undefined;
    } else if (event.key === "ArrowUp") {
      nextId = visibleTreeItems[index - 1]
        ? String(visibleTreeItems[index - 1]?.instance.instanceId)
        : undefined;
    } else if (event.key === "Home") {
      nextId = visibleTreeItems[0]
        ? String(visibleTreeItems[0]?.instance.instanceId)
        : undefined;
    } else if (event.key === "End") {
      nextId = visibleTreeItems[visibleTreeItems.length - 1]
        ? String(
            visibleTreeItems[visibleTreeItems.length - 1]?.instance.instanceId,
          )
        : undefined;
    } else if (event.key === "ArrowRight" && node.children[0]) {
      if (collapsedInstanceIds.has(id)) {
        setCollapsedInstanceIds(
          withCollapsedInstance(collapsedInstanceIds, id, false),
        );
        event.preventDefault();
        return;
      }
      nextId = String(node.children[0].instance.instanceId);
    } else if (event.key === "ArrowLeft") {
      if (node.children.length && !collapsedInstanceIds.has(id)) {
        setCollapsedInstanceIds(
          withCollapsedInstance(collapsedInstanceIds, id, true),
        );
        event.preventDefault();
        return;
      }
      nextId = node.placement
        ? String(node.placement.parentInstanceRef.id)
        : undefined;
    }
    if (!nextId) return;
    event.preventDefault();
    onSelect(nextId);
    treeItemRefs.current.get(nextId)?.focus();
  };

  const openDetails = (tab: SystemComposerSidebarTab) => {
    setDetailsCollapsed(false);
    setSidebarTab(tab);
    setResponsiveDetailsOpen(true);
    globalThis.setTimeout(() => detailsPanelRef.current?.focus(), 0);
  };

  function handleDetailsTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    tab: SystemComposerSidebarTab,
  ) {
    const current = composerDetailsTabs.indexOf(tab);
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = (current - 1 + composerDetailsTabs.length) % composerDetailsTabs.length;
        break;
      case "ArrowRight":
        next = (current + 1) % composerDetailsTabs.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = composerDetailsTabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = composerDetailsTabs[next]!;
    setSidebarTab(target);
    detailsTabRefs.current.get(target)?.focus();
  }

  function toggleLayouts() {
    const expanded = !layoutsExpanded;
    setLayoutsExpanded(expanded);
    if (!expanded || layoutsLoaded || layoutRequest.current) return;
    setLayoutError(undefined);
    if (!loadLayouts) {
      setLoadedLayouts(layoutOptions);
      setLayoutsLoaded(true);
      return;
    }
    const request = {};
    layoutRequest.current = request;
    setLayoutsLoading(true);
    void Promise.resolve()
      .then(loadLayouts)
      .then((result) => {
        if (layoutRequest.current !== request) return;
        if (result.ok) {
          setLoadedLayouts(
            result.value.items.filter((asset) => asset.layoutRole === "application-shell"),
          );
          setLayoutsLoaded(true);
        } else {
          setLayoutError(result.error.message);
        }
      })
      .catch(() => {
        if (layoutRequest.current === request) {
          setLayoutError("Unable to load predefined layouts. Reopen Layouts to retry.");
        }
      })
      .finally(() => {
        if (layoutRequest.current === request) {
          layoutRequest.current = undefined;
          setLayoutsLoading(false);
        }
      });
  }

  const availableLayouts = layoutsLoaded ? loadedLayouts : [];

  return (
    <div className="system-composer system-composer--click ui-stack ui-stack--md">
      <div
        className="system-composer__toolbar"
        role="toolbar"
        aria-label="Composition history"
      >
        <button
          type="button"
          className="system-composer__flat-control"
          onClick={onUndo}
          disabled={!canUndo}
        >
          <ApplicationIcon name="switch" />
          <span>Undo</span>
        </button>
        <button
          type="button"
          className="system-composer__flat-control"
          onClick={onRedo}
          disabled={!canRedo}
        >
          <ApplicationIcon name="refresh" />
          <span>Redo</span>
        </button>
        <button
          type="button"
          className="system-composer__flat-control"
          aria-pressed={!!branch}
          onClick={() => setFocusMode((current) => ({ ...current, [version]: !focusMode }))}
          disabled={!selectableLayer}
        >
          <ApplicationIcon name="expand" />
          <span>
            {branch ? "Show full canvas" : "Focus selected branch"}
          </span>
        </button>
        <div
          className="system-composer__panel-controls"
          role="group"
          aria-label="Responsive composer panels"
        >
          {composerDetailsTabs.map((tab) => (
            <button
              key={tab}
              ref={(element) => {
                if (element) detailsToggleRefs.current.set(tab, element);
                else detailsToggleRefs.current.delete(tab);
              }}
              type="button"
              className="system-composer__flat-control"
              aria-controls="system-composer-details-panel"
              aria-expanded={responsiveDetailsOpen && sidebarTab === tab}
              onClick={() =>
                responsiveDetailsOpen && sidebarTab === tab
                  ? setResponsiveDetailsOpen(false)
                  : openDetails(tab)
              }
            >
              {tab[0]!.toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {breadcrumb.length ? (
        <nav
          className="system-composer__breadcrumbs"
          aria-label="Selected asset path"
        >
          <ol>
            {breadcrumb.map((instance) => (
              <li key={String(instance.instanceId)}>
                <button
                  type="button"
                  className="system-composer__link-control"
                  aria-current={version === "redesigned" && String(instance.instanceId) === selectedInstanceId ? "location" : undefined}
                  onClick={() => onSelect(String(instance.instanceId))}
                >
                  {instance.displayName ?? String(instance.definitionRef.id)}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}

      {onSelectLayout ? (
        <section
          className="system-composer__layout-bar"
          aria-labelledby="system-composer-layout-bar-title"
        >
          <h3 id="system-composer-layout-bar-title">
            <button
              type="button"
              className="system-composer__layout-bar-toggle"
              aria-label={layoutsExpanded ? "Hide layouts" : "Show layouts"}
              aria-expanded={layoutsExpanded}
              aria-controls="system-composer-layout-bar-content"
              onClick={toggleLayouts}
            >
              <ApplicationIcon name="chevron" />
              <span>Layouts</span>
              <small>Choose a predefined Canvas structure</small>
            </button>
          </h3>
          <div
            id="system-composer-layout-bar-content"
            className="system-composer__layout-bar-content"
            hidden={!layoutsExpanded}
          >
            {layoutsExpanded ? (
              <SystemLayoutGallery
                layouts={availableLayouts}
                selectedDefinitionId={selectedLayoutDefinitionId}
                disabled={layoutSelectionDisabled}
                mode="change"
                compact
                hideLegend
                loading={layoutsLoading}
                error={layoutError}
                onSelect={onSelectLayout}
              />
            ) : null}
          </div>
        </section>
      ) : null}

      <div
        className="system-composer__workspace system-composer__workspace--without-library"
        data-details-collapsed={detailsCollapsed}
      >
        <section
          className="system-composer__panel system-composer__panel--canvas"
          aria-labelledby="composer-canvas-title"
          data-active-layout={activeCanvasLayout?.definitionId}
        >
          <div className="system-composer__panel-heading">
            <div>
              <h3 ref={canvasHeadingRef} id="composer-canvas-title" tabIndex={-1}>Canvas</h3>
              <p className="ui-text-muted">
                {version === "redesigned" && branch ? (
                  <>Editing {branch.instance.displayName ?? String(branch.instance.definitionRef.id)}. Use the path above to return to a parent or choose Show full canvas.</>
                ) : (
                  <>
                    {activeCanvasLayout?.layoutGeometry
                      ? `${activeCanvasLayout.displayName} exposes ${activeCanvasLayout.slots.length} fixed named ${activeCanvasLayout.slots.length === 1 ? "region" : "regions"}. `
                      : ""}
                    Use Add element in the region where the new element belongs.
                  </>
                )}
              </p>
            </div>
          </div>
          {canvasTree.length ? (
            <div ref={canvasRef} className="system-composer__canvas">
              {canvasTree.map((node) => (
                <CanvasNode
                  key={String(node.instance.instanceId)}
                  node={node}
                  catalog={catalog}
                  selectedInstanceId={selectedInstanceId}
                  protectedInstanceIds={protectedInstanceIds}
                  onSelect={selectOnCanvas}
                  onAddElement={openAssetPicker}
                  onRequestRemove={requestAssetRemoval}
                  editableFormIds={editableFormIds}
                  onEditForm={onEditForm}
                  revealInstanceId={revealInstanceId}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              title="No canonical hierarchy"
              description="This historical revision needs an explicit upgrade before visual layout editing."
              icon="systems"
            />
          )}
        </section>

        <aside
          id="system-composer-details-panel"
          ref={detailsPanelRef}
          tabIndex={-1}
          className="system-composer__panel system-composer__panel--details"
          data-responsive-panel="details"
          data-panel-open={responsiveDetailsOpen}
          data-collapsed={detailsCollapsed}
          aria-label="Composer details"
        >
          <div
            className="system-composer__sidebar-tabs ui-tabbed-panel__tablist"
            role="tablist"
            aria-label="Composer details"
            aria-orientation="horizontal"
          >
            {composerDetailsTabs.map((tab) => (
              <button
                key={tab}
                ref={(element) => {
                  if (element) detailsTabRefs.current.set(tab, element);
                  else detailsTabRefs.current.delete(tab);
                }}
                id={`system-composer-sidebar-tab-${tab}`}
                type="button"
                role="tab"
                className={`ui-tabbed-panel__tab${sidebarTab === tab ? " ui-tabbed-panel__tab--active" : ""}`}
                aria-selected={sidebarTab === tab}
                aria-controls={`system-composer-${tab}-panel`}
                tabIndex={sidebarTab === tab ? 0 : -1}
                onClick={() => setSidebarTab(tab)}
                onKeyDown={(event) => handleDetailsTabKeyDown(event, tab)}
              >
                {tab === "layers"
                  ? "Layers"
                  : tab[0]!.toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>
          <header className="system-composer__sidebar-header">
            <div className="system-composer__sidebar-heading">
              <h3>
                Configure{" "}
                {selectedNode?.instance.displayName ?? "selected asset"}
              </h3>
              {selectedNode ? (
                <p>
                  {String(selectedNode.instance.definitionRef.id)}@
                  {selectedNode.instance.definitionRef.version}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="system-composer__flat-control system-composer__sidebar-collapse"
              aria-label={`${detailsCollapsed ? "Expand" : "Collapse"} Composer details sidebar`}
              aria-expanded={!detailsCollapsed}
              title={`${detailsCollapsed ? "Expand" : "Collapse"} Composer details sidebar`}
              onClick={() => setDetailsCollapsed((current) => !current)}
            >
              <ApplicationIcon
                name={detailsCollapsed ? "expand" : "collapse"}
              />
              <span>{detailsCollapsed ? "Expand" : "Collapse"}</span>
            </button>
          </header>
          <section
            id="system-composer-properties-panel"
            role="tabpanel"
            aria-labelledby="system-composer-sidebar-tab-properties"
            hidden={sidebarTab !== "properties"}
            className="system-composer__sidebar-panel system-composer__sidebar-panel--properties"
          >
            {sidebarTab === "properties"
              ? (propertiesPanel ?? (
                  <EmptyState
                    compact
                    title="Select an asset"
                    description="Choose a Canvas node or layer to edit its declared properties."
                    icon="settings"
                  />
                ))
              : null}
          </section>
          <section
            id="system-composer-styling-panel"
            role="tabpanel"
            aria-labelledby="system-composer-sidebar-tab-styling"
            hidden={sidebarTab !== "styling"}
            className="system-composer__sidebar-panel system-composer__sidebar-panel--styling"
          >
            {sidebarTab === "styling"
              ? (stylingPanel ?? (
                  <EmptyState
                    compact
                    title="System styling is unavailable"
                    description="Load a system with a declared reusable style profile."
                    icon="settings"
                  />
                ))
              : null}
          </section>
          <section
            id="system-composer-layers-panel"
            role="tabpanel"
            aria-labelledby="system-composer-sidebar-tab-layers"
            hidden={sidebarTab !== "layers"}
            className="system-composer__sidebar-panel system-composer__sidebar-panel--layers"
          >
            {sidebarTab === "layers" ? (
              <>
                <p id="composer-tree-help" className="ui-text-muted">
                  Use arrow keys, Home, and End to navigate. Enter or click
                  selects.
                </p>
                <ul
                  role="tree"
                  aria-label="System asset hierarchy"
                  aria-describedby="composer-tree-help"
                  className="system-composer__tree"
                >
                  {tree.map((node) => (
                    <TreeNode
                      key={String(node.instance.instanceId)}
                      node={node}
                      selectedInstanceId={selectedInstanceId}
                      protectedInstanceIds={protectedInstanceIds}
                      collapsedInstanceIds={collapsedInstanceIds}
                      treeTabStop={treeTabStop}
                      itemRefs={treeItemRefs.current}
                      onSelect={onSelect}
                      onKeyDown={moveTreeFocus}
                      onToggle={(instanceId) =>
                        setCollapsedInstanceIds(
                          withCollapsedInstance(
                            collapsedInstanceIds,
                            instanceId,
                            !collapsedInstanceIds.has(instanceId),
                          ),
                        )
                      }
                    />
                  ))}
                </ul>
                {systemResourceInstances.length ? (
                  <section
                    className="system-composer__resources"
                    aria-labelledby="system-composer-resource-heading"
                  >
                    <h4 id="system-composer-resource-heading">
                      System resources &amp; logic
                    </h4>
                    <p className="ui-text-muted">
                      Nonvisual assets remain part of the system but do not
                      occupy Canvas space.
                    </p>
                    <ul>
                      {systemResourceInstances.map((instance) => (
                        <SystemResourceItem
                          key={String(instance.instanceId)}
                          instance={instance}
                          definition={systemComposerAssetForInstance(
                            instance,
                            catalog,
                          )}
                          selected={
                            String(instance.instanceId) === selectedInstanceId
                          }
                          onSelect={onSelect}
                        />
                      ))}
                    </ul>
                  </section>
                ) : null}
                {selectedNode ? (
                  <div className="system-composer__actions ui-stack ui-stack--sm">
                    <dl>
                      <dt>Selected</dt>
                      <dd>
                        {selectedNode.instance.displayName ??
                          String(selectedNode.instance.definitionRef.id)}
                      </dd>
                      <dt>Exact definition</dt>
                      <dd>
                        {String(selectedNode.instance.definitionRef.id)}@
                        {selectedNode.instance.definitionRef.version}
                      </dd>
                    </dl>
                    {selectedPlacement &&
                    !protectedInstanceIds.has(
                      String(selectedNode.instance.instanceId),
                    ) ? (
                      <>
                        <label>
                          Move to region
                          <select
                            aria-describedby={selectedMoveTarget?.showPath ? moveDescriptionId : undefined}
                            value={selectedMoveTarget?.key ?? ""}
                            onChange={(event) =>
                              setMoveTargetKey(event.currentTarget.value)
                            }
                          >
                            {moveTargets.map((entry) => (
                              <option key={entry.key} value={entry.key}>
                                {entry.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        {selectedMoveTarget && (version === "redesigned" || selectedMoveTarget.showPath) ? (
                          <p
                            className="system-composer__move-path ui-text-muted"
                            id={moveDescriptionId}
                            aria-hidden={selectedMoveTarget.showPath ? undefined : true}
                          >
                            Destination: {selectedMoveTarget.label}
                          </p>
                        ) : null}
                        <button
                          type="button"
                          className="system-composer__flat-control"
                          disabled={!selectedMoveTarget}
                          onClick={() => {
                            if (selectedMoveTarget) {
                              onPlace(
                                String(selectedNode.instance.instanceId),
                                selectedMoveTarget.target,
                              );
                            }
                          }}
                        >
                          <ApplicationIcon name="switch" />
                          <span>Move selected asset</span>
                        </button>
                        <div
                          className="ui-inline-actions"
                          role="group"
                          aria-label="Selected asset order"
                        >
                          <button
                            type="button"
                            className="system-composer__flat-control"
                            disabled={selectedPlacement.order <= 0}
                            onClick={() =>
                              onPlace(
                                String(selectedNode.instance.instanceId),
                                {
                                  parentInstanceId: String(
                                    selectedPlacement.parentInstanceRef.id,
                                  ),
                                  slotId: String(selectedPlacement.slotId),
                                  order: selectedPlacement.order - 1,
                                },
                              )
                            }
                          >
                            Move up
                          </button>
                          <button
                            type="button"
                            className="system-composer__flat-control"
                            disabled={
                              selectedPlacement.order >=
                              selectedSiblingCount - 1
                            }
                            onClick={() =>
                              onPlace(
                                String(selectedNode.instance.instanceId),
                                {
                                  parentInstanceId: String(
                                    selectedPlacement.parentInstanceRef.id,
                                  ),
                                  slotId: String(selectedPlacement.slotId),
                                  order: selectedPlacement.order + 1,
                                },
                              )
                            }
                          >
                            Move down
                          </button>
                        </div>
                      </>
                    ) : null}
                    {protectedInstanceIds.has(
                      String(selectedNode.instance.instanceId),
                    ) ? (
                      <p className="ui-status ui-status--info">
                        Required by the selected layout
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className="system-composer__flat-control system-composer__flat-control--danger"
                      aria-haspopup="dialog"
                      onClick={() => requestAssetRemoval(String(selectedNode.instance.instanceId))}
                      disabled={protectedInstanceIds.has(
                        String(selectedNode.instance.instanceId),
                      )}
                    >
                      <ApplicationIcon name="delete" />
                      <span>Remove asset</span>
                    </button>
                  </div>
                ) : null}
              </>
            ) : null}
          </section>
        </aside>
      </div>

      <ModalDialog
        open={Boolean(removal)}
        title="Remove asset?"
        dialogClassName="system-composer__remove-dialog"
        descriptionId={removalDescriptionId}
        onClose={() => setPendingRemoval(undefined)}
      >
        {removal ? (
          <>
            <div id={removalDescriptionId}>
              <p>Remove <strong>{removal.name}</strong> from the Canvas draft?</p>
              {removal.descendants > 0 ? (
                <p>All child assets will also be removed, including nested children ({removal.descendants} total).</p>
              ) : null}
              <p>You can undo this change before saving.</p>
            </div>
            <div className="ui-workflow__actions">
              <button
                type="button"
                className="ui-button ui-button--outline"
                data-modal-initial-focus
                onClick={() => setPendingRemoval(undefined)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ui-button ui-button--destructive"
                onClick={() => {
                  removedInstanceId.current = removal.instanceId;
                  onRemove(removal.instanceId);
                  setPendingRemoval(undefined);
                }}
              >
                Remove asset
              </button>
            </div>
          </>
        ) : null}
      </ModalDialog>

      <ModalDialog
        open={Boolean(assetPicker && pickerParentNode)}
        title={<>Add an element<span className="ui-visually-hidden"> to {pickerDestination}</span></>}
        onClose={closeAssetPicker}
        closeLabel="Close asset selection"
        descriptionId="system-composer-asset-picker-description"
        dialogClassName="system-composer__asset-picker-dialog"
        bodyClassName="system-composer__asset-picker"
      >
        <p className="system-composer__asset-picker-destination" aria-hidden="true">
          Destination: <strong>{pickerDestination}</strong>
        </p>
        <p
          id="system-composer-asset-picker-description"
          className="ui-text-muted"
        >
          Select a compatible element to add it to the chosen region. The
          Canvas selects and reveals the new element.
        </p>
        {pickerSlots.length > 1 ? (
          <label>
            Destination region
            <select
              value={assetPicker?.slotId ?? ""}
              onChange={(event) => {
                if (!assetPicker) return;
                setAssetPicker({
                  ...assetPicker,
                  slotId: event.currentTarget.value,
                });
                setAssetResults([]);
                setAssetNextCursor(undefined);
              }}
            >
              {pickerSlots.map(({ slot }) => (
                <option key={String(slot.slotId)} value={String(slot.slotId)}>
                  {slot.displayName}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label>
          Search compatible elements
          <input
            data-modal-initial-focus
            type="search"
            value={assetSearch}
            onChange={(event) => setAssetSearch(event.currentTarget.value)}
            placeholder="Card, navigation, form..."
          />
        </label>
        <label>
          Filter elements by type
          <select
            aria-label="Filter elements by type"
            value={assetCategoryId}
            onChange={(event) =>
              setAssetCategoryId(
                event.currentTarget.value as
                  ComposerAssetBrowseCategoryId | "all",
              )
            }
          >
            <option value="all">All element types</option>
            {COMPOSER_ASSET_BROWSE_CATEGORIES.map((category) => (
              <option key={category.id} value={category.id}>
                {category.label}
              </option>
            ))}
          </select>
        </label>
        {assetError || catalogError ? (
          <p className="ui-status ui-status--error" role="alert">
            {assetError ?? catalogError}
          </p>
        ) : null}
        {visibleCompatibleUnassigned.length ? (
          <section
            className="system-composer__asset-picker-section"
            aria-labelledby="system-composer-unassigned-picker-heading"
          >
            <h3 id="system-composer-unassigned-picker-heading">
              Unassigned visual assets
            </h3>
            <p className="ui-text-muted">
              Reuse an existing visual asset preserved during a layout change.
            </p>
            <ul className="system-composer__asset-picker-grid">
              {visibleCompatibleUnassigned.map((instance) => (
                <li key={String(instance.instanceId)}>
                  <button
                    type="button"
                    className="system-composer__asset-picker-card"
                    onClick={() => {
                      if (!activePickerTarget) return;
                      onPlace(String(instance.instanceId), activePickerTarget);
                      finishAssetSelection();
                    }}
                  >
                    <ApplicationIcon name="assets" />
                    <strong>
                      {instance.displayName ??
                        String(instance.definitionRef.id)}
                    </strong>
                    <span>Existing unassigned element</span>
                    {repeatedUnassigned.has(unassignedName(instance)) ? (
                      <small>{String(instance.instanceId)}</small>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section
          className="system-composer__asset-picker-section"
          aria-labelledby="system-composer-new-picker-heading"
        >
          <h3 id="system-composer-new-picker-heading">Add a new element</h3>
          {assetLoading && assetResults.length === 0 ? (
            <div className="system-composer__asset-picker-loading">
              <LoadingSpinner label="Loading compatible elements" />
              <span>Loading compatible elements...</span>
            </div>
          ) : null}
          {!assetLoading &&
          !assetError &&
          !catalogError &&
          visibleAssetResultCount === 0 ? (
            <EmptyState
              compact
              title={
                assetCategoryId === "all"
                  ? "No compatible elements"
                  : "No compatible elements in this type"
              }
              description="Try another type, destination region, or search term."
              icon="assets"
            />
          ) : null}
          <div className="system-composer__asset-picker-categories">
            {visibleAssetResultGroups.map(({ category, items }) => (
              <section
                key={category.id}
                className="system-composer__asset-picker-category"
                aria-labelledby={`system-composer-category-${category.id}`}
              >
                <div className="system-composer__asset-picker-category-heading">
                  <h4 id={`system-composer-category-${category.id}`}>
                    {category.label}
                  </h4>
                  <span>
                    {items.length}
                    <span className="ui-visually-hidden">
                      {items.length === 1 ? " compatible element" : " compatible elements"}
                    </span>
                  </span>
                </div>
                <p className="ui-text-muted">{category.description}</p>
                <ul className="system-composer__asset-picker-grid">
                  {items.map((asset) => (
                    <li key={`${asset.definitionId}@${asset.version}`}>
                      <button
                        type="button"
                        className="system-composer__asset-picker-card"
                        onClick={() => {
                          if (!activePickerTarget) return;
                          onAdd(asset, activePickerTarget);
                          finishAssetSelection();
                        }}
                      >
                        <ApplicationIcon name={iconForComposerAsset(asset)} />
                        <strong>{asset.displayName}</strong>
                        <span>{`${asset.assetType} / v${asset.version}`}</span>
                        {repeatedCandidates.has(candidateCaption(asset)) ? (
                          <small>{asset.definitionId}</small>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {assetNextCursor ? (
            <button
              type="button"
              className="ui-button ui-button--outline"
              disabled={assetLoading}
              onClick={() => void loadMoreAssets()}
            >
              {assetLoading ? (
                <LoadingSpinner label="Loading more elements" />
              ) : null}
              <span>Load more</span>
            </button>
          ) : null}
        </section>
      </ModalDialog>
    </div>
  );
}

export function SystemLayoutGallery({
  layouts,
  selectedDefinitionId,
  disabled = false,
  mode = "create",
  compact = false,
  hideLegend = false,
  loading = false,
  error,
  onSelect,
}: {
  readonly layouts: readonly SystemBuilderComposerAsset[];
  readonly selectedDefinitionId?: string;
  readonly disabled?: boolean;
  readonly mode?: "create" | "change";
  readonly compact?: boolean;
  readonly hideLegend?: boolean;
  readonly loading?: boolean;
  readonly error?: string;
  readonly onSelect: (asset: SystemBuilderComposerAsset) => void;
}) {
  return (
    <fieldset
      className="system-layout-gallery"
      data-compact={compact}
      disabled={disabled}
    >
      <legend className={hideLegend ? "ui-visually-hidden" : undefined}>
        {compact ? "Layout" : "Application layout"}
      </legend>
      <p className="ui-text-muted">
        {mode === "change"
          ? "Choose a predefined fixed region configuration. The local Canvas updates immediately and remains undoable until saved."
          : "Choose a predefined responsive region configuration for the new interaction system."}
      </p>
      <div className="system-layout-gallery__grid">
        {layouts.map((layout) => (
          <label
            key={`${layout.definitionId}@${layout.version}`}
            className="system-layout-gallery__card"
          >
            <input
              type="radio"
              name="system-layout"
              value={layout.definitionId}
              checked={selectedDefinitionId === layout.definitionId}
              onChange={() => onSelect(layout)}
            />
            <span
              className="system-layout-gallery__thumbnail"
              aria-hidden="true"
              style={layoutThumbnailStyle(layout)}
            >
              {layoutThumbnailSlots(layout).map((slot) => (
                <span
                  key={String(slot.slotId)}
                  data-layout-area={slot.slotId}
                  style={{ gridArea: slot.slotId }}
                >
                  {slot.displayName}
                </span>
              ))}
            </span>
            <strong>{layout.displayName}</strong>
            <small>
              {layout.slots.map((slot) => slot.displayName).join(" / ")}
            </small>
          </label>
        ))}
      </div>
      {loading && layouts.length === 0 ? (
        <div className="system-composer__layout-loading" role="status">
          <LoadingSpinner label="Loading predefined layouts" />
          <span>Loading predefined layouts...</span>
        </div>
      ) : null}
      {!loading && error && layouts.length === 0 ? (
        <p className="ui-status ui-status--error" role="alert">
          {error}
        </p>
      ) : null}
      {!loading && !error && layouts.length === 0 ? (
        <p className="ui-text-muted" role="status">
          No predefined layouts are available in this workspace.
        </p>
      ) : null}
    </fieldset>
  );
}

function TreeNode({
  node,
  treeTabStop,
  selectedInstanceId,
  protectedInstanceIds,
  collapsedInstanceIds,
  itemRefs,
  onSelect,
  onKeyDown,
  onToggle,
}: {
  readonly node: SystemComposerTreeNode;
  readonly selectedInstanceId?: string;
  readonly protectedInstanceIds: ReadonlySet<string>;
  readonly collapsedInstanceIds: ReadonlySet<string>;
  readonly treeTabStop?: string;
  readonly itemRefs: Map<string, HTMLButtonElement>;
  readonly onSelect: (instanceId: string) => void;
  readonly onKeyDown: (
    event: KeyboardEvent<HTMLButtonElement>,
    node: SystemComposerTreeNode,
  ) => void;
  readonly onToggle: (instanceId: string) => void;
}) {
  const instanceId = String(node.instance.instanceId);
  const childrenId = useId();
  const selected = instanceId === selectedInstanceId;
  const expanded = node.children.length
    ? !collapsedInstanceIds.has(instanceId)
    : undefined;
  return (
    <li role="none">
      <div className="system-composer__tree-row" role="none">
        {node.children.length ? (
          <button
            type="button"
            className="system-composer__tree-toggle"
            aria-label={`${expanded ? "Collapse" : "Expand"} ${node.instance.displayName ?? instanceId}`}
            data-expanded={expanded}
            tabIndex={-1}
            aria-hidden="true"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onToggle(instanceId);
              onSelect(instanceId);
              itemRefs.get(instanceId)?.focus();
            }}
          >
            <ApplicationIcon name="chevron" />
          </button>
        ) : (
          <span className="system-composer__tree-toggle-placeholder" />
        )}
        <button
          ref={(element) => {
            if (element) itemRefs.set(instanceId, element);
            else itemRefs.delete(instanceId);
          }}
          type="button"
          role="treeitem"
          aria-level={node.depth}
          aria-selected={selected}
          aria-expanded={expanded}
          aria-owns={expanded ? childrenId : undefined}
          aria-labelledby={`${childrenId}-label`}
          aria-describedby={`${childrenId}-description${protectedInstanceIds.has(instanceId) ? ` ${childrenId}-required` : ""}`}
          tabIndex={
            treeTabStop !== undefined
              ? treeTabStop === instanceId ? 0 : -1
              : selected || (!selectedInstanceId && node.depth === 1) ? 0 : -1
          }
          onClick={() => onSelect(instanceId)}
          onKeyDown={(event) => onKeyDown(event, node)}
        >
          <span id={`${childrenId}-label`}>
            {node.instance.displayName ??
              String(node.instance.definitionRef.id)}
          </span>
          {node.placement ? (
            <small id={`${childrenId}-description`}>
              Region {node.placement.slotId} / layer {node.placement.order + 1}
            </small>
          ) : (
            <small id={`${childrenId}-description`}>System root</small>
          )}
          {protectedInstanceIds.has(instanceId) ? (
            <span className="ui-badge ui-badge--info" id={`${childrenId}-required`}>Required</span>
          ) : null}
        </button>
      </div>
      {node.children.length && expanded ? (
        <ul role="group" id={childrenId}>
          {node.children.map((child) => (
            <TreeNode
              key={String(child.instance.instanceId)}
              node={child}
              selectedInstanceId={selectedInstanceId}
              protectedInstanceIds={protectedInstanceIds}
              collapsedInstanceIds={collapsedInstanceIds}
              treeTabStop={treeTabStop}
              itemRefs={itemRefs}
              onSelect={onSelect}
              onKeyDown={onKeyDown}
              onToggle={onToggle}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function hasRegionCapacity(
  node: SystemComposerTreeNode,
  slot: SystemComposerCanvasSlot["slot"],
) {
  return node.children.filter(
    (child) => String(child.placement?.slotId) === String(slot.slotId),
  ).length < slot.cardinality.maxItems;
}

function CanvasNode({
  node,
  catalog,
  selectedInstanceId,
  protectedInstanceIds,
  onSelect,
  onAddElement,
  onRequestRemove,
  editableFormIds,
  onEditForm,
  revealInstanceId,
}: {
  readonly node: SystemComposerTreeNode;
  readonly catalog: readonly SystemBuilderComposerAsset[];
  readonly selectedInstanceId?: string;
  readonly protectedInstanceIds: ReadonlySet<string>;
  readonly onSelect: (instanceId: string) => void;
  readonly onAddElement: OpenRegionPicker;
  readonly onRequestRemove: (instanceId: string) => void;
  readonly editableFormIds?: ReadonlySet<string>;
  readonly onEditForm?: (instanceId: string) => void;
  readonly revealInstanceId?: string;
}) {
  const instanceId = String(node.instance.instanceId);
  const definition = definitionForInstance(node.instance, catalog);
  const parentName = node.instance.displayName ?? definition?.displayName ?? String(node.instance.definitionRef.id);
  const protectedInstance = protectedInstanceIds.has(instanceId);
  const fixedLayout = Boolean(definition?.layoutRole);
  const layoutStyle = definition?.layoutGeometry
    ? layoutGridStyle(definition.layoutGeometry, fixedLayout)
    : undefined;
  const canvasSlots = canvasSlotsForNode(node, definition);
  return (
    <article
      className="system-composer__canvas-node"
      data-instance-id={instanceId}
      data-selected={instanceId === selectedInstanceId}
      data-layout-container={fixedLayout}
      data-containment-container={Boolean(definition?.slots.length)}
    >
      <div className="system-composer__canvas-node-heading">
        <button
          type="button"
          className="system-composer__canvas-node-select"
          aria-pressed={instanceId === selectedInstanceId}
          onClick={() => onSelect(instanceId)}
        >
          <span>
            <strong>
              {node.instance.displayName ??
                String(node.instance.definitionRef.id)}
            </strong>
            <small>
              {String(node.instance.definitionRef.id)}@
              {node.instance.definitionRef.version}
            </small>
          </span>
          {protectedInstance ? (
            <span className="ui-badge ui-badge--info">Required</span>
          ) : null}
        </button>
        {editableFormIds?.has(instanceId) && onEditForm ? (
          <button
            type="button"
            className="system-composer__flat-control"
            aria-label={`Edit Form: ${parentName}`}
            data-edit-form-id={instanceId}
            onClick={() => onEditForm(instanceId)}
          >
            Edit Form
          </button>
        ) : null}
        {!protectedInstance && instanceId === selectedInstanceId ? (
          <button
            type="button"
            className="system-composer__flat-control system-composer__flat-control--danger"
            aria-label={`Remove ${parentName}`}
            aria-haspopup="dialog"
            onClick={() => onRequestRemove(instanceId)}
          >
            <ApplicationIcon name="delete" />
            <span>Remove</span>
          </button>
        ) : null}
      </div>
      {definition?.previewAvailability === "trusted-declarative" &&
      !definition.layoutRole &&
      definition.slots.length === 0 ? (
        <div
          className="system-composer__editable-preview"
          role="group"
          aria-label={`${node.instance.displayName ?? definition.displayName} safe visual preview`}
        >
          <FoundationAssetPreview
            definitionId={definition.definitionId}
            version={definition.version}
            displayName={node.instance.displayName ?? definition.displayName}
            configuration={node.instance.selectedConfiguration}
            presentation="composed"
          />
        </div>
      ) : null}
      {canvasSlots.length ? (
        <div className="system-composer__slots" style={layoutStyle}>
          {canvasSlots.map(({ slot, editable }) => (
            <CanvasSlot
              key={String(slot.slotId)}
              parentInstanceId={instanceId}
              parentName={parentName}
              slot={slot}
              childrenNodes={node.children.filter(
                (child) =>
                  String(child.placement?.slotId) === String(slot.slotId),
              )}
              editable={editable}
              catalog={catalog}
              selectedInstanceId={selectedInstanceId}
              protectedInstanceIds={protectedInstanceIds}
              onSelect={onSelect}
              onAddToRegion={(trigger) => onAddElement(node, String(slot.slotId), trigger)}
              onAddElement={onAddElement}
              onRequestRemove={onRequestRemove}
              editableFormIds={editableFormIds}
              onEditForm={onEditForm}
              revealInstanceId={revealInstanceId}
            />
          ))}
        </div>
      ) : null}
    </article>
  );
}

function CanvasSlot({
  parentInstanceId,
  parentName,
  slot,
  childrenNodes,
  editable,
  catalog,
  selectedInstanceId,
  protectedInstanceIds,
  onSelect,
  onAddToRegion,
  onAddElement,
  onRequestRemove,
  editableFormIds,
  onEditForm,
  revealInstanceId,
}: {
  readonly parentInstanceId: string;
  readonly parentName: string;
  readonly slot: SystemBuilderComposerAsset["slots"][number];
  readonly childrenNodes: readonly SystemComposerTreeNode[];
  readonly editable: boolean;
  readonly catalog: readonly SystemBuilderComposerAsset[];
  readonly selectedInstanceId?: string;
  readonly protectedInstanceIds: ReadonlySet<string>;
  readonly onSelect: (instanceId: string) => void;
  readonly onAddToRegion: (trigger: HTMLButtonElement) => void;
  readonly onAddElement: OpenRegionPicker;
  readonly onRequestRemove: (instanceId: string) => void;
  readonly editableFormIds?: ReadonlySet<string>;
  readonly onEditForm?: (instanceId: string) => void;
  readonly revealInstanceId?: string;
}) {
  const collapsible = String(slot.slotId) === "states";
  const [collapsed, setCollapsed] = useState(() => !collapsible || !revealInstanceId ||
    !flattenSystemComposerTree(childrenNodes).some(({instance}) => instance.instanceId === revealInstanceId));
  const contentId = `system-composer-slot-${parentInstanceId}-${String(slot.slotId)}-content`;
  return (
    <section
      className="system-composer__slot"
      data-slot-id={slot.slotId}
      data-collapsible={collapsible}
      data-collapsed={collapsible && collapsed}
      data-structural-only={!editable}
      style={editable ? { gridArea: slot.slotId } : undefined}
      aria-label={`${slot.displayName} region`}
    >
      <header>
        <strong>{slot.displayName}</strong>
        <span className="system-composer__slot-summary">
          <small>
            {childrenNodes.length}/{slot.cardinality.maxItems}
          </small>
          {collapsible ? (
            <button
              type="button"
              className="system-composer__region-collapse"
              aria-label={`${collapsed ? "Expand" : "Collapse"} ${slot.displayName} region`}
              aria-expanded={!collapsed}
              aria-controls={contentId}
              data-expanded={!collapsed}
              onClick={() => setCollapsed((current) => !current)}
            >
              <ApplicationIcon name="chevron" />
            </button>
          ) : null}
        </span>
      </header>
      {editable ? (
        <button
          type="button"
          className="system-composer__flat-control system-composer__add-element"
          aria-label={`Add element to ${slot.displayName} in ${parentName}`}
          aria-haspopup="dialog"
          disabled={childrenNodes.length >= slot.cardinality.maxItems}
          title={childrenNodes.length >= slot.cardinality.maxItems ? "This region is full" : undefined}
          onClick={(event) => {
            if (collapsible) setCollapsed(false);
            onAddToRegion(event.currentTarget);
          }}
        >
          <ApplicationIcon name="add" />
          <span>Add element</span>
        </button>
      ) : null}
      <div
        id={contentId}
        className="system-composer__slot-content"
        hidden={collapsible && collapsed}
      >
        {collapsible && collapsed ? null : (
          <>
            <p>
              {slot.description ??
                (editable ? "Container region" : "Saved canonical region")}
            </p>
            {childrenNodes.map((child) => (
              <CanvasNode
                key={String(child.instance.instanceId)}
                node={child}
                catalog={catalog}
                selectedInstanceId={selectedInstanceId}
                protectedInstanceIds={protectedInstanceIds}
                onSelect={onSelect}
                onAddElement={onAddElement}
                onRequestRemove={onRequestRemove}
                editableFormIds={editableFormIds}
                onEditForm={onEditForm}
                revealInstanceId={revealInstanceId}
              />
            ))}
            {childrenNodes.length === 0 ? (
              <span className="system-composer__slot-empty">
                {editable ? "No elements assigned" : "No assigned assets"}
              </span>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

function SystemResourceItem({
  instance,
  definition,
  selected,
  onSelect,
}: {
  readonly instance: AssetInstance;
  readonly definition?: SystemBuilderComposerAsset;
  readonly selected: boolean;
  readonly onSelect: (instanceId: string) => void;
}) {
  const instanceId = String(instance.instanceId);
  return (
    <li data-selected={selected}>
      <button
        type="button"
        className="system-composer__link-control"
        onClick={() => onSelect(instanceId)}
      >
        {instance.displayName ?? String(instance.definitionRef.id)}
      </button>
      <small>{definition?.assetType ?? "nonvisual resource"}</small>
    </li>
  );
}

function canvasSlotsForNode(
  node: SystemComposerTreeNode,
  definition: SystemBuilderComposerAsset | undefined,
): readonly SystemComposerCanvasSlot[] {
  const slots = new Map<string, SystemComposerCanvasSlot>(
    (definition?.slots ?? []).map((slot) => [
      String(slot.slotId),
      { slot, editable: true },
    ]),
  );
  const childCountBySlot = new Map<string, number>();
  for (const child of node.children) {
    const slotId = child.placement?.slotId;
    if (!slotId) continue;
    const key = String(slotId);
    childCountBySlot.set(key, (childCountBySlot.get(key) ?? 0) + 1);
    if (slots.has(key)) continue;
    slots.set(key, {
      slot: {
        schemaVersion: "asset-slot-definition.v1",
        slotId,
        displayName: structuralSlotDisplayName(key),
        description:
          "Saved canonical region. Its exact container definition is unavailable, so existing descendants remain visible but this region cannot accept new elements.",
        cardinality: { minItems: 0, maxItems: 1 },
      },
      editable: false,
    });
  }
  return [...slots.entries()].map(([slotId, value]) => {
    if (value.editable) return value;
    const count = childCountBySlot.get(slotId) ?? 1;
    return {
      ...value,
      slot: {
        ...value.slot,
        cardinality: { minItems: 0, maxItems: Math.max(1, count) },
      },
    };
  });
}

function visibleCaption(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function unassignedName(instance: AssetInstance): string {
  return visibleCaption(instance.displayName ?? String(instance.definitionRef.id));
}

function candidateCaption(asset: SystemBuilderComposerAsset): string {
  return JSON.stringify([visibleCaption(asset.displayName), asset.assetType, asset.version]);
}

function repeatedNames(values: readonly string[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return repeated;
}

function describeMoveRegions(
  targets: readonly MoveTarget[],
  nodes: readonly SystemComposerTreeNode[],
): readonly MoveTarget[] {
  const repeated = repeatedNames(targets.map(({ label }) => visibleCaption(label)));
  if (!repeated.size) return targets;

  // Build paths in the same pre-order traversal used by Layers.
  const path: string[] = [];
  const parents = new Map<string, string>();
  for (const node of nodes) {
    path.length = node.depth - 1;
    parents.set(String(node.instance.instanceId), path.join(" › "));
    path.push(node.instance.displayName ?? String(node.instance.definitionRef.id));
  }
  const named = targets.map((item) => {
    const parent = parents.get(item.target.parentInstanceId);
    return repeated.has(visibleCaption(item.label))
      ? { ...item, showPath: true, label: parent ? `${parent} › ${item.label}` : item.label }
      : item;
  });
  const collisions = repeatedNames(named.map(({ label }) => visibleCaption(label)));
  return named.map((item) => collisions.has(visibleCaption(item.label))
    ? { ...item, showPath: true, label: `${item.label} (${item.target.parentInstanceId} / ${item.target.slotId})` }
    : item);
}

function buildMoveTargets(
  selectedNode: SystemComposerTreeNode,
  nodes: readonly SystemComposerTreeNode[],
  catalog: readonly SystemBuilderComposerAsset[],
  placements: readonly AssetPlacement[],
  formPlacement: ReturnType<typeof createSystemComposerFormPlacementPolicy>,
): readonly MoveTarget[] {
  const selectedId = String(selectedNode.instance.instanceId);
  const excluded = new Set(
    flattenSystemComposerTree([selectedNode]).map((node) =>
      String(node.instance.instanceId),
    ),
  );
  const definitions = new Map(catalog.map(asset => [`${asset.definitionId}@${asset.version}`, asset]));
  const childCounts = new Map<string, number>();
  for (const placement of placements) {
    const key = `${String(placement.parentInstanceRef.id)}|${String(placement.slotId)}`;
    childCounts.set(key, (childCounts.get(key) ?? 0) + 1);
  }
  const targets = nodes.flatMap((node) => {
    const parentId = String(node.instance.instanceId);
    if (excluded.has(parentId)) return [];
    const definition = definitions.get(`${String(node.instance.definitionRef.id)}@${node.instance.definitionRef.version ?? ""}`);
    return (definition?.slots ?? []).flatMap((slot) => {
      if (!formPlacement.permits(selectedNode.instance.definitionRef, parentId, String(slot.slotId), selectedId)) return [];
      const key = `${parentId}|${String(slot.slotId)}`;
      const currentCount = childCounts.get(key) ?? 0;
      const selectedAlreadyHere = selectedNode.placement?.parentInstanceRef.id === parentId && String(selectedNode.placement.slotId) === String(slot.slotId);
      if (
        !selectedAlreadyHere &&
        currentCount >= slot.cardinality.maxItems
      ) {
        return [];
      }
      return [
        {
          key,
          label: `${
            node.instance.displayName ?? String(node.instance.definitionRef.id)
          } / ${slot.displayName}`,
          target: {
            parentInstanceId: parentId,
            slotId: String(slot.slotId),
          },
        },
      ];
    });
  });
  return describeMoveRegions(targets, nodes);
}

function structuralSlotDisplayName(slotId: string): string {
  return slotId
    .split("-")
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join(" ");
}

function withCollapsedInstance(
  current: ReadonlySet<string>,
  instanceId: string,
  collapsed: boolean,
): ReadonlySet<string> {
  const next = new Set(current);
  if (collapsed) next.add(instanceId);
  else next.delete(instanceId);
  return next;
}

function flattenVisibleSystemComposerTree(
  tree: readonly SystemComposerTreeNode[],
  collapsedInstanceIds: ReadonlySet<string>,
): readonly SystemComposerTreeNode[] {
  const visible: SystemComposerTreeNode[] = [];
  const visit = (node: SystemComposerTreeNode) => {
    visible.push(node);
    if (collapsedInstanceIds.has(String(node.instance.instanceId))) return;
    node.children.forEach(visit);
  };
  tree.forEach(visit);
  return visible;
}

function definitionForInstance(
  instance: AssetInstance | undefined,
  catalog: readonly SystemBuilderComposerAsset[],
): SystemBuilderComposerAsset | undefined {
  return systemComposerAssetForInstance(instance, catalog);
}

function layoutGridStyle(
  geometry: SystemBuilderComposerLayoutGeometry,
  fixedLayout = true,
): CSSProperties {
  return {
    gridTemplateAreas: geometry.areas
      .map((row) => `"${row.join(" ")}"`)
      .join(" "),
    gridTemplateColumns:
      geometry.columnPattern === "single"
        ? "minmax(0, 1fr)"
        : geometry.columnPattern === "three-panel"
          ? "minmax(7rem, 0.3fr) minmax(12rem, 1fr) minmax(7rem, 0.3fr)"
          : geometry.columnPattern === "equal-split"
            ? "repeat(2, minmax(10rem, 1fr))"
            : geometry.columnPattern === "start-content"
              ? "minmax(8rem, 0.32fr) minmax(14rem, 1fr)"
              : "minmax(14rem, 1fr) minmax(8rem, 0.32fr)",
    gridTemplateRows: fixedLayout
      ? geometry.areas
          .map((row) =>
            row.every((area) =>
              ["top-bar", "page-header", "footer"].includes(area),
            )
              ? "minmax(7rem, max-content)"
              : "minmax(14rem, max-content)",
          )
          .join(" ")
      : geometry.areas.map(() => "minmax(5rem, auto)").join(" "),
  };
}

function layoutThumbnailStyle(
  layout: SystemBuilderComposerAsset,
): CSSProperties | undefined {
  const geometry = layout.layoutGeometry;
  if (!geometry) return undefined;
  return {
    gridTemplateAreas: geometry.areas
      .map((row) => `"${row.join(" ")}"`)
      .join(" "),
    gridTemplateColumns:
      geometry.columnPattern === "three-panel"
        ? "0.55fr 1.4fr 0.55fr"
        : geometry.columnPattern === "start-content"
          ? "0.65fr 1.35fr"
          : geometry.columnPattern === "content-end"
            ? "1.35fr 0.65fr"
            : geometry.columnPattern === "equal-split"
              ? "repeat(2, 1fr)"
              : "1fr",
    gridTemplateRows: `repeat(${geometry.areas.length}, minmax(0.7rem, 1fr))`,
  };
}

function layoutThumbnailSlots(
  layout: SystemBuilderComposerAsset,
): readonly SystemBuilderComposerAsset["slots"][number][] {
  const sourceOrder = layout.layoutGeometry?.sourceOrder;
  if (!sourceOrder) return layout.slots;
  const byId = new Map(layout.slots.map((slot) => [String(slot.slotId), slot]));
  return sourceOrder.flatMap((slotId) => {
    const slot = byId.get(String(slotId));
    return slot ? [slot] : [];
  });
}

function groupComposerAssetsForBrowse(
  assets: readonly SystemBuilderComposerAsset[],
): readonly {
  readonly category: ComposerAssetBrowseCategory;
  readonly items: readonly SystemBuilderComposerAsset[];
}[] {
  const grouped = new Map<
    ComposerAssetBrowseCategoryId,
    SystemBuilderComposerAsset[]
  >();
  for (const asset of assets) {
    const category = categoryForComposerAsset(asset);
    const items = grouped.get(category.id) ?? [];
    items.push(asset);
    grouped.set(category.id, items);
  }
  return COMPOSER_ASSET_BROWSE_CATEGORIES.flatMap((category) => {
    const items = grouped.get(category.id);
    return items?.length ? [{ category, items }] : [];
  });
}

function categoryForComposerAsset(
  asset: SystemBuilderComposerAsset,
): ComposerAssetBrowseCategory {
  const sourceCategory = asset.categoryId?.trim().toLowerCase();
  const identity =
    `${asset.definitionId} ${asset.displayName} ${asset.assetType} ${asset.assetFamily}`.toLowerCase();
  let id: ComposerAssetBrowseCategoryId;
  if (asset.layoutRole === "page-layout") {
    id = "containers";
  } else if (/\b(navigation|menu|breadcrumb|tabs?|link)\b/.test(identity)) {
    id = "navigation";
  } else if (/\b(button|action|submit|trigger|toolbar)\b/.test(identity)) {
    id = "actions";
  } else if (
    sourceCategory === "forms-fields" ||
    /\b(form|input|field|select|checkbox|radio|textarea|picker|upload)\b/.test(
      identity,
    )
  ) {
    id = "forms";
  } else if (
    sourceCategory === "state-messages" ||
    /\b(state|status|loading|empty|error|success|warning|progress|alert|badge)\b/.test(
      identity,
    )
  ) {
    id = "feedback";
  } else if (
    sourceCategory === "conversational-systems" ||
    /\b(conversation|message|chat|prompt|response|assistant)\b/.test(identity)
  ) {
    id = "conversation";
  } else if (
    sourceCategory === "data-display" ||
    sourceCategory === "artifact-preview" ||
    /\b(text|heading|content|table|list|metric|chart|media|image|data|record|preview|avatar|divider)\b/.test(
      identity,
    )
  ) {
    id = "content";
  } else if (
    asset.slots.length > 0 ||
    sourceCategory === "page-feature-shells" ||
    sourceCategory === "workflow-system-shells" ||
    asset.assetType === "page" ||
    asset.assetType === "subsystem" ||
    asset.assetType === "system"
  ) {
    id = "containers";
  } else {
    id = "other";
  }
  return (
    COMPOSER_ASSET_BROWSE_CATEGORIES.find((category) => category.id === id) ??
    COMPOSER_ASSET_BROWSE_CATEGORIES[
      COMPOSER_ASSET_BROWSE_CATEGORIES.length - 1
    ]!
  );
}

function iconForComposerAsset(
  asset: SystemBuilderComposerAsset,
): ApplicationIconName {
  const identity =
    `${asset.definitionId} ${asset.assetType} ${asset.assetFamily}`.toLowerCase();
  if (identity.includes("security") || identity.includes("policy")) {
    return "security";
  }
  if (identity.includes("image")) return "image-generation";
  if (
    identity.includes("data") ||
    identity.includes("table") ||
    identity.includes("form") ||
    identity.includes("record")
  ) {
    return "dataset";
  }
  if (identity.includes("navigation") || identity.includes("menu")) {
    return "menu";
  }
  if (identity.includes("link") || identity.includes("connection")) {
    return "link";
  }
  if (identity.includes("model")) return "models";
  if (identity.includes("system")) return "systems";
  if (
    identity.includes("page") ||
    identity.includes("layout") ||
    identity.includes("container") ||
    identity.includes("card")
  ) {
    return "library";
  }
  return "assets";
}

function systemComposerVisualCanvasRoots(
  tree: readonly SystemComposerTreeNode[],
  catalog: readonly SystemBuilderComposerAsset[],
): readonly SystemComposerTreeNode[] {
  const applicationLayouts = tree.flatMap((root) =>
    root.children.filter(
      (child) =>
        definitionForInstance(child.instance, catalog)?.layoutRole ===
        "application-shell",
    ),
  );
  return applicationLayouts.length ? applicationLayouts : tree;
}

function breadcrumbFor(
  selected: SystemComposerTreeNode,
  instances: readonly AssetInstance[],
  placements: readonly AssetPlacement[],
): readonly AssetInstance[] {
  const byId = new Map(
    instances.map((instance) => [String(instance.instanceId), instance]),
  );
  const byChild = new Map(
    placements.map((placement) => [
      String(placement.childInstanceRef.id),
      String(placement.parentInstanceRef.id),
    ]),
  );
  const path: AssetInstance[] = [];
  let currentId: string | undefined = String(selected.instance.instanceId);
  const seen = new Set<string>();
  while (currentId && !seen.has(currentId) && path.length <= 32) {
    seen.add(currentId);
    const instance = byId.get(currentId);
    if (instance) path.unshift(instance);
    currentId = byChild.get(currentId);
  }
  return path;
}
