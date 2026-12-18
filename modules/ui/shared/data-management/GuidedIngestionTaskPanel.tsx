import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  INGESTION_TASK_RECOMMENDED_CHUNK_BYTES,
  normalizeIngestionTaskTransportCommand,
  type IngestionTaskRecord,
  type IngestionTaskTransportCommand,
  type IngestionTaskTransportValue,
} from "../../../contracts/ingestion";
import { readAppHeadlessLocalFileSelectionValue, type AppHeadlessLocalFileSelectionValue,
  type DesktopLocalFileSelectionInput } from "../../../contracts/headless";
import { describeHuggingFaceDatasetLicense, type DatasetLicenseCategory,
  type HuggingFaceDatasetSummary } from "../../../contracts/storage";
import { useOptionalNotificationCenter } from "../notifications/NotificationProvider";
import { ApplicationIcon } from "../components/ApplicationIcon";
import { WorkflowSequence, WorkflowStep } from "../components/WorkflowSequence";

export interface GuidedIngestionTaskClient {
  execute(input: {
    workspaceId: string;
    command: IngestionTaskTransportCommand;
  }): Promise<IngestionTaskTransportValue>;
}

export interface GuidedHeadlessFileClient {
  listClients(workspaceId: string): Promise<readonly string[]>;
  select(input: DesktopLocalFileSelectionInput): Promise<AppHeadlessLocalFileSelectionValue | undefined>;
  selectProvider?(input: DesktopLocalFileSelectionInput): Promise<AppHeadlessLocalFileSelectionValue | undefined>;
}

interface ChatFileScope {
  readonly client?: GuidedHeadlessFileClient;
}

interface PreparedLocalFile {
  readonly scope: ChatFileScope;
  readonly source: "files" | "hugging-face";
  readonly request: DesktopLocalFileSelectionInput;
  readonly receipt?: AppHeadlessLocalFileSelectionValue;
}

export interface GuidedHuggingFaceBrowserClient {
  getHuggingFaceTokenStatus?: () => Promise<{
    readonly configured: boolean;
    readonly maskedToken?: string;
  }>;
  setHuggingFaceToken?: (input: { readonly token: string }) => Promise<{
    readonly configured: boolean;
    readonly maskedToken?: string;
  }>;
  clearHuggingFaceToken?: () => Promise<{
    readonly configured: boolean;
    readonly maskedToken?: string;
  }>;
  browseHuggingFaceNamespaceDatasets?: (input: {
    namespace: string;
  }) => Promise<readonly HuggingFaceDatasetSummary[]>;
  browseHuggingFaceDatasetParquetFiles?: (input: {
    repository: string;
    revision?: string;
  }) => Promise<
    readonly {
      readonly repository: string;
      readonly path: string;
      readonly revision: string;
      readonly sizeBytes?: number;
    }[]
  >;
}

export interface GuidedIngestionTaskPanelProps {
  readonly client?: GuidedIngestionTaskClient;
  readonly sourceBrowserClient?: GuidedHuggingFaceBrowserClient;
  readonly headlessFileClient?: GuidedHeadlessFileClient;
  readonly workspaceId?: string;
  readonly onComplete?: () => void;
}

type SourceKind = "files" | "website" | "hugging-face";
type WebsiteScope = "pages" | "sitemap";
type ProviderLicenseFilter = "all" | "creative-commons" | "other-open";
const providerLicenseLabel: Record<DatasetLicenseCategory, string> = {
  "creative-commons": "Open Creative Commons",
  "other-open": "Other open license",
  "non-open": "Non-open license",
  unknown: "License unknown",
};
function providerLicenseText(license: ReturnType<typeof describeHuggingFaceDatasetLicense>) {
  const declared = license.ids.filter((id) => id !== "unknown");
  const label = providerLicenseLabel[license.category];
  return declared.length ? `${label} (${declared.join(", ")})` : label;
}
type HuggingFaceDatasetFile = Awaited<
  ReturnType<
    NonNullable<
      GuidedHuggingFaceBrowserClient["browseHuggingFaceDatasetParquetFiles"]
    >
  >
>[number];
type ProviderBrowseState = {
  readonly status: "idle" | "loading" | "success" | "error";
  readonly message?: string;
};
type ProviderTokenState = {
  readonly status:
    "idle" | "loading" | "unconfigured" | "configured" | "saving" | "error";
  readonly message?: string;
};
type ProviderFilesByRepository = Readonly<
  Record<string, readonly HuggingFaceDatasetFile[]>
>;

export function GuidedIngestionTaskPanel(props: GuidedIngestionTaskPanelProps) {
  const [scope, setScope] = useState({ client: props.client, browser: props.sourceBrowserClient,
    workspaceId: props.workspaceId, key: 0 });
  if (scope.client !== props.client || scope.browser !== props.sourceBrowserClient ||
      scope.workspaceId !== props.workspaceId) {
    setScope({ client: props.client, browser: props.sourceBrowserClient,
      workspaceId: props.workspaceId, key: scope.key + 1 });
    return null;
  }
  return <ScopedIngestionTaskPanel key={scope.key} {...props} />;
}

function ScopedIngestionTaskPanel({
  client,
  sourceBrowserClient,
  headlessFileClient,
  workspaceId,
  onComplete,
}: GuidedIngestionTaskPanelProps) {
  const notifications = useOptionalNotificationCenter();
  const [sourceKind, setSourceKind] = useState<SourceKind>("files");
  const [files, setFiles] = useState<readonly File[]>([]);
  const [websiteScope, setWebsiteScope] = useState<WebsiteScope>("pages");
  const [websiteInput, setWebsiteInput] = useState("");
  const [maximumPages, setMaximumPages] = useState(10);
  const [providerNamespace, setProviderNamespace] = useState("");
  const [providerDatasets, setProviderDatasets] = useState<readonly HuggingFaceDatasetSummary[]>([]);
  const [providerLicenseFilter, setProviderLicenseFilter] = useState<ProviderLicenseFilter>("all");
  const providerLicenseDescriptionId = useId();
  const [selectedProviderRepositories, setSelectedProviderRepositories] =
    useState<ReadonlySet<string>>(() => new Set());
  const [providerFilesByRepository, setProviderFilesByRepository] =
    useState<ProviderFilesByRepository>({});
  const [selectedProviderFileKeys, setSelectedProviderFileKeys] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const [providerBrowseState, setProviderBrowseState] =
    useState<ProviderBrowseState>({ status: "idle" });
  const [providerToken, setProviderToken] = useState("");
  const [providerTokenState, setProviderTokenState] =
    useState<ProviderTokenState>({ status: "idle" });
  const [task, setTask] = useState<IngestionTaskRecord>();
  const [lastProviderImport, setLastProviderImport] = useState<readonly {
    id: string; name: string; license: string;
  }[]>([]);
  const [error, setError] = useState<string>();
  const [chatScope, setChatScope] = useState<ChatFileScope>({ client: headlessFileClient });
  if (chatScope.client !== headlessFileClient) setChatScope({ client: headlessFileClient });
  const currentChatScope = useRef(chatScope);
  useLayoutEffect(() => { currentChatScope.current = chatScope; }, [chatScope]);
  const [chatClients, setChatClients] = useState<{ scope: ChatFileScope; ids: readonly string[] }>();
  const headlessClients = chatClients?.scope === chatScope ? chatClients.ids : [];
  const [selectedHeadlessClient, setSelectedHeadlessClient] = useState("");
  const [preparedLocalFile, setPreparedLocalFile] = useState<PreparedLocalFile>();
  const [startedForChat, setStartedForChat] = useState(false);
  const [copiedReference, setCopiedReference] = useState(false);
  const [working, setWorking] = useState(false);
  const [statusNeedsConfirmation, setStatusNeedsConfirmation] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);
  const currentTaskIdRef = useRef<string | undefined>(undefined);
  const mountedRef = useRef(true);
  const operationSequenceRef = useRef(0);
  const activeOperationRef = useRef<number | undefined>(undefined);
  const statusRequestRef = useRef(false);
  const latestTaskRef = useRef<IngestionTaskRecord | undefined>(undefined);
  const providerBrowseSequenceRef = useRef(0);
  const providerBrowseRef = useRef<number | undefined>(undefined);
  const providerFilesCurrentRef = useRef(false);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; cancelledRef.current = true; };
  }, []);
  const canChooseChatClient = (sourceKind === "files" && files.length === 1) ||
    (sourceKind === "hugging-face" && headlessFileClient?.selectProvider !== undefined &&
      selectedProviderFileKeys.size === 1);
  useEffect(() => {
    const fileClient = chatScope.client;
    if (!fileClient || !workspaceId || !canChooseChatClient) {
      setChatClients(undefined);
      setSelectedHeadlessClient("");
      return;
    }
    let active = true;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      void fileClient.listClients(workspaceId).catch(() => [] as readonly string[]).then(clients => {
        if (!active || current !== request || currentChatScope.current !== chatScope) return;
        setChatClients({ scope: chatScope, ids: clients });
        setSelectedHeadlessClient(selected => clients.includes(selected) ? selected :
          clients.length === 1 ? clients[0]! : "");
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [chatScope, workspaceId, canChooseChatClient]);

  const ownsOperation = (token: number) => mountedRef.current && activeOperationRef.current === token;
  function beginOperation(keepCurrentTask = false) {
    const token = ++operationSequenceRef.current;
    activeOperationRef.current = token;
    cancelledRef.current = false;
    if (!keepCurrentTask) latestTaskRef.current = undefined;
    setStatusNeedsConfirmation(false);
    setWorking(true);
    setError(undefined);
    return {
      token,
      client: { execute: async (input: Parameters<GuidedIngestionTaskClient["execute"]>[0]) => {
        if (!ownsOperation(token) || cancelledRef.current) throw new Error("This task is no longer active.");
        const value = await client!.execute(input);
        if (!ownsOperation(token)) throw new Error("This task response is no longer active.");
        return value;
      } },
      accept: (value: IngestionTaskTransportValue) => {
        if (!ownsOperation(token)) throw new Error("This task response is no longer active.");
        return acceptTask(value);
      },
      isActive: () => ownsOperation(token) && !cancelledRef.current,
    };
  }
  function finishOperation(token: number, waitingForSelection = false) {
    if (!ownsOperation(token)) return;
    const latest = latestTaskRef.current;
    if (latest && !isTerminalTask(latest) && (!waitingForSelection || cancelledRef.current)) {
      setStatusNeedsConfirmation(true);
      setWorking(true);
    } else {
      activeOperationRef.current = undefined;
      setWorking(false);
    }
  }
  const websiteUrls = useMemo(() => lines(websiteInput), [websiteInput]);
  const visibleProviderDatasets = useMemo(
    () => providerDatasets
      .map((dataset) => ({ ...dataset, license: describeHuggingFaceDatasetLicense(dataset.licenseIds) }))
      .filter(({ license }) => providerLicenseFilter === "all" || license.category === providerLicenseFilter),
    [providerDatasets, providerLicenseFilter],
  );
  const selectedProviderDatasets = useMemo(
    () =>
      visibleProviderDatasets.filter((dataset) =>
        selectedProviderRepositories.has(dataset.repository),
      ),
    [visibleProviderDatasets, selectedProviderRepositories],
  );
  const loadedProviderFiles = useMemo(
    () => Object.values(providerFilesByRepository).flat(),
    [providerFilesByRepository],
  );
  const selectedProviderFiles = useMemo(
    () =>
      loadedProviderFiles.filter((file) =>
        selectedProviderFileKeys.has(providerFileKey(file)),
      ),
    [loadedProviderFiles, selectedProviderFileKeys],
  );
  const allProviderDatasetsSelected =
    visibleProviderDatasets.length > 0 &&
    visibleProviderDatasets.every((dataset) =>
      selectedProviderRepositories.has(dataset.repository),
    );
  const allProviderFilesSelected =
    loadedProviderFiles.length > 0 &&
    loadedProviderFiles.every((file) =>
      selectedProviderFileKeys.has(providerFileKey(file)),
    );
  const selectedDescription =
    sourceKind === "files"
      ? `${files.length} file${files.length === 1 ? "" : "s"} selected`
      : sourceKind === "website"
        ? `${websiteUrls.length} ${websiteScope === "sitemap" ? "sitemap" : "page"}${websiteUrls.length === 1 ? "" : "s"} selected`
        : `${selectedProviderFiles.length} dataset file${selectedProviderFiles.length === 1 ? "" : "s"} selected`;

  useEffect(() => {
    if (sourceKind !== "hugging-face") return;
    const readStatus = sourceBrowserClient?.getHuggingFaceTokenStatus;
    if (!readStatus) {
      setProviderTokenState({ status: "idle" });
      return;
    }
    let active = true;
    setProviderTokenState({ status: "loading" });
    void readStatus().then(
      (value) => {
        if (active) {
          setProviderTokenState({
            status: value.configured ? "configured" : "unconfigured",
          });
        }
      },
      (reason) => {
        if (active) {
          setProviderTokenState({
            status: "error",
            message: safeUiError(
              reason,
              "Hugging Face settings could not be loaded. You can still try a public dataset.",
            ),
          });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [sourceBrowserClient, sourceKind]);

  async function saveProviderToken(): Promise<void> {
    const save = sourceBrowserClient?.setHuggingFaceToken;
    if (
      !save ||
      !providerToken.trim() ||
      providerTokenState.status === "saving"
    )
      return;
    setProviderTokenState({ status: "saving" });
    try {
      const value = await save({ token: providerToken.trim() });
      setProviderToken("");
      setProviderTokenState({
        status: value.configured ? "configured" : "unconfigured",
        message: value.configured
          ? "Hugging Face access is now configured in Settings."
          : undefined,
      });
    } catch (reason) {
      setProviderTokenState({
        status: "error",
        message: safeUiError(
          reason,
          "The Hugging Face token could not be saved. Check the token and try again.",
        ),
      });
    }
  }

  async function clearProviderToken(): Promise<void> {
    const clear = sourceBrowserClient?.clearHuggingFaceToken;
    if (!clear || providerTokenState.status === "saving") return;
    setProviderTokenState({ status: "saving" });
    try {
      await clear();
      setProviderToken("");
      setProviderTokenState({
        status: "unconfigured",
        message: "Hugging Face access was cleared from Settings.",
      });
    } catch (reason) {
      setProviderTokenState({
        status: "error",
        message: safeUiError(
          reason,
          "The Hugging Face token could not be cleared. Try again.",
        ),
      });
    }
  }

  function changeProviderDatasets(next: ReadonlySet<string>): void {
    if (providerBrowseRef.current !== undefined || activeOperationRef.current !== undefined) return;
    providerFilesCurrentRef.current = false;
    setSelectedProviderRepositories(next);
    setProviderFilesByRepository({});
    setSelectedProviderFileKeys(new Set());
    setProviderBrowseState({ status: "idle" });
  }

  function changeProviderNamespace(value: string): void {
    if (providerBrowseRef.current !== undefined || activeOperationRef.current !== undefined || value === providerNamespace) return;
    setProviderNamespace(value);
    setProviderDatasets([]);
    changeProviderDatasets(new Set());
  }

  function changeProviderLicenseFilter(value: string): void {
    if (providerBrowseRef.current !== undefined || activeOperationRef.current !== undefined ||
        preparedLocalFile || value === providerLicenseFilter ||
        (value !== "all" && value !== "creative-commons" && value !== "other-open")) return;
    setProviderLicenseFilter(value);
    changeProviderDatasets(new Set());
  }

  function toggleAllProviderDatasets(): void {
    changeProviderDatasets(
      allProviderDatasetsSelected
        ? new Set()
        : new Set(visibleProviderDatasets.map((dataset) => dataset.repository)),
    );
  }

  function toggleAllProviderFiles(): void {
    setSelectedProviderFileKeys(
      allProviderFilesSelected
        ? new Set()
        : new Set(loadedProviderFiles.map(providerFileKey)),
    );
  }

  async function findProviderDatasets(): Promise<void> {
    const browse = sourceBrowserClient?.browseHuggingFaceNamespaceDatasets;
    if (
      !browse || !mountedRef.current || providerBrowseRef.current !== undefined ||
      working ||
      providerBrowseState.status === "loading" ||
      !providerNamespace.trim()
    )
      return;
    const request = ++providerBrowseSequenceRef.current;
    providerBrowseRef.current = request;
    providerFilesCurrentRef.current = false;
    const current = () => mountedRef.current && providerBrowseRef.current === request;
    setProviderDatasets([]); setSelectedProviderRepositories(new Set());
    setProviderFilesByRepository({}); setSelectedProviderFileKeys(new Set());
    setProviderBrowseState({ status: "loading", message: "Finding datasets…" });
    try {
      const datasets = await browse({ namespace: providerNamespace.trim() });
      if (!current()) return;
      setProviderDatasets(datasets);
      setSelectedProviderRepositories(new Set());
      setProviderFilesByRepository({});
      setSelectedProviderFileKeys(new Set());
      setProviderBrowseState(
        datasets.length
          ? { status: "success" }
          : {
              status: "success",
              message: "No datasets were found for that user or organization.",
            },
      );
    } catch (reason) {
      if (!current()) return;
      setProviderBrowseState({
        status: "error",
        message: safeUiError(
          reason,
          "Datasets could not be loaded. Check the Hugging Face settings and try again.",
        ),
      });
    } finally {
      if (providerBrowseRef.current === request) providerBrowseRef.current = undefined;
    }
  }

  async function loadSelectedProviderFiles(): Promise<void> {
    const browse = sourceBrowserClient?.browseHuggingFaceDatasetParquetFiles;
    if (
      !browse || !mountedRef.current || providerBrowseRef.current !== undefined ||
      working ||
      providerBrowseState.status === "loading" ||
      selectedProviderDatasets.length === 0
    )
      return;
    const request = ++providerBrowseSequenceRef.current;
    providerBrowseRef.current = request;
    providerFilesCurrentRef.current = false;
    const current = () => mountedRef.current && providerBrowseRef.current === request;
    setProviderFilesByRepository({}); setSelectedProviderFileKeys(new Set());
    setProviderBrowseState({
      status: "loading",
      message: "Loading files from the selected datasets…",
    });
    try {
      const entries = await Promise.all(
        selectedProviderDatasets.map(
          async (dataset) =>
            [
              dataset.repository,
              await browse({ repository: dataset.repository }),
            ] as const,
        ),
      );
      if (!current()) return;
      const filesByRepository = Object.fromEntries(entries);
      providerFilesCurrentRef.current = true;
      setProviderFilesByRepository(filesByRepository);
      setSelectedProviderFileKeys(new Set());
      const count = Object.values(filesByRepository).flat().length;
      setProviderBrowseState(
        count
          ? { status: "success" }
          : {
              status: "success",
              message:
                "No importable files were found in the selected datasets.",
            },
      );
    } catch (reason) {
      if (!current()) return;
      setProviderBrowseState({
        status: "error",
        message: safeUiError(
          reason,
          "Dataset files could not be loaded. Check the selection and try again.",
        ),
      });
    } finally {
      if (providerBrowseRef.current === request) providerBrowseRef.current = undefined;
    }
  }

  const upsertTaskActivity = (value: IngestionTaskRecord) => {
    notifications?.upsertActivity({
      id: `ingestion:${value.taskId}`,
      title:
        value.kind === "website"
          ? "Adding website data"
          : value.kind === "hugging-face"
            ? "Adding Hugging Face data"
            : "Adding files",
      message: value.progress.message ?? taskMessage(value),
      status: notificationStatus(value.status),
      progress: {
        current: value.progress.completedItems,
        total: value.progress.totalItems,
        percent: value.progress.percent,
        unit: "items",
      },
      source: "Data Management",
      workspaceId,
      updatedAt: value.updatedAt,
    });
  };

  const acceptTask = (
    value: IngestionTaskTransportValue,
  ): IngestionTaskRecord => {
    if (!mountedRef.current) throw new Error("This task response is no longer active.");
    if (value.kind !== "task")
      throw new Error("The ingestion task response was incomplete.");
    if (value.task.workspaceId !== workspaceId ||
        (currentTaskIdRef.current && value.task.taskId !== currentTaskIdRef.current)) {
      throw new Error("The ingestion task response did not match this workspace or task.");
    }
    if (latestTaskRef.current && value.task.revision < latestTaskRef.current.revision) return latestTaskRef.current;
    latestTaskRef.current = value.task;
    setTask(value.task);
    currentTaskIdRef.current = value.task.taskId;
    upsertTaskActivity(value.task);
    if (cancelledRef.current && !isTerminalTask(value.task) && !statusRequestRef.current) {
      queueMicrotask(() => { if (mountedRef.current) void cancel(); });
    }
    return value.task;
  };

  function completeSuccessfully(): void {
    const completed = latestTaskRef.current;
    if (completed?.kind === "hugging-face" && completed.status === "succeeded") {
      setLastProviderImport(completed.files.map(file => ({
        id: file.fileId,
        name: file.providerSource
          ? `${file.providerSource.repository} · ${file.providerSource.path}`
          : file.fileName,
        license: providerLicenseText(describeHuggingFaceDatasetLicense(file.output?.providerLicenseIds)),
      })));
    }
    providerFilesCurrentRef.current = false;
    setSourceKind("files");
    setFiles([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setWebsiteScope("pages");
    setWebsiteInput("");
    setMaximumPages(10);
    setProviderNamespace("");
    setProviderDatasets([]);
    setSelectedProviderRepositories(new Set());
    setProviderFilesByRepository({});
    setSelectedProviderFileKeys(new Set());
    setProviderBrowseState({ status: "idle" });
    setProviderToken("");
    setTask(undefined);
    setPreparedLocalFile(undefined);
    setStartedForChat(false);
    setCopiedReference(false);
    setError(undefined);
    currentTaskIdRef.current = undefined;
    latestTaskRef.current = undefined;
    notifications?.setPanelOpen(true);
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    onComplete?.();
  }

  async function confirmPreparedFile(prepared: PreparedLocalFile, isActive: () => boolean) {
    const { scope, request, source } = prepared;
    if (currentChatScope.current !== scope) return;
    const current = () => isActive() && currentChatScope.current === scope;
    const pending = source === "files" ? scope.client?.select(request) : scope.client?.selectProvider?.(request);
    const selected = await pending?.catch(reason => {
      if (current()) throw reason;
    });
    if (!current()) return;
    const receipt = readAppHeadlessLocalFileSelectionValue(selected, request);
    if (!receipt) throw new Error("The file is staged. Check that the chat client is still paired, then try preparing it again.");
    setPreparedLocalFile({ ...prepared, receipt });
  }

  async function retryPreparedFile() {
    if (!client || !headlessFileClient || !preparedLocalFile || preparedLocalFile.scope !== currentChatScope.current ||
        preparedLocalFile.receipt ||
        activeOperationRef.current !== undefined || statusRequestRef.current || cancelledRef.current) return;
    const operation = beginOperation(true);
    try {
      await confirmPreparedFile(preparedLocalFile, operation.isActive);
    } catch (reason) {
      if (operation.isActive()) setError(safeUiError(reason));
    } finally {
      finishOperation(operation.token, true);
    }
  }

  async function start(registeredClientId?: string): Promise<void> {
    if (!client || !workspaceId || activeOperationRef.current !== undefined ||
        statusRequestRef.current || preparedLocalFile) return;
    if (registeredClientId && (!canChooseChatClient ||
        (sourceKind === "hugging-face" && selectedProviderFiles.length !== 1) ||
        !headlessClients.includes(registeredClientId))) return;
    if (sourceKind === "hugging-face" && (providerBrowseRef.current !== undefined || !providerFilesCurrentRef.current)) return;
    const operation = beginOperation();
    setTask(undefined);
    setLastProviderImport([]);
    setPreparedLocalFile(undefined);
    setStartedForChat(Boolean(registeredClientId));
    setCopiedReference(false);
    currentTaskIdRef.current = undefined;
    let waitingForSelection = false;
    try {
      const completed =
        sourceKind === "files"
          ? await addFiles(operation.client, workspaceId, files, operation.accept, cancelledRef, !registeredClientId)
          : sourceKind === "website"
            ? await addWebsite(
                operation.client,
                workspaceId,
                websiteScope,
                websiteUrls,
                maximumPages,
                operation.accept,
                operation.isActive,
              )
            : await addProviderFiles(
                operation.client,
                workspaceId,
                selectedProviderFiles,
                operation.accept,
                operation.isActive,
                !registeredClientId,
              );
      if (!operation.isActive()) return;
      if (completed.status === "failed")
        throw new Error(
          completed.files.find((file) => file.error)?.error?.message ??
            "Some data could not be added.",
        );
      if (completed.status === "succeeded") completeSuccessfully();
      else if (registeredClientId && (completed.status === "queued" || completed.status === "transferring")) {
        const file = completed.files[0];
        if (!file || completed.files.length !== 1 || file.acceptedBytes !== file.totalBytes)
          throw new Error("The file transfer did not finish. Check the upload before preparing it for chat.");
        if (sourceKind === "website" || (sourceKind === "hugging-face" && completed.status !== "queued"))
          throw new Error("The selected repository file could not be prepared for chat.");
        const request: DesktopLocalFileSelectionInput = { workspaceId: completed.workspaceId, taskId: completed.taskId,
          fileId: file.fileId, taskRevision: completed.revision, registeredClientId, expectedSelectionRevision: 0 };
        waitingForSelection = true;
        const prepared = { scope: chatScope, request, source: sourceKind };
        setPreparedLocalFile(prepared);
        await confirmPreparedFile(prepared, operation.isActive);
      }
    } catch (reason) {
      if (ownsOperation(operation.token) && !cancelledRef.current) setError(safeUiError(reason));
    } finally {
      finishOperation(operation.token, waitingForSelection);
    }
  }

  async function cancel(): Promise<void> {
    if (!mountedRef.current || statusRequestRef.current) return;
    cancelledRef.current = true;
    if (preparedLocalFile) {
      setPreparedLocalFile(undefined);
      setCopiedReference(false);
      setWorking(true);
    }
    const taskId = currentTaskIdRef.current;
    if (!client || !workspaceId || !taskId) {
      setStatusNeedsConfirmation(true);
      setError("The task is still starting. Cancellation will be requested when its identity is available.");
      return;
    }
    await reconcileTask("cancel", taskId);
  }

  async function reconcileTask(action: "cancel" | "read", taskId: string): Promise<void> {
    if (!client || !workspaceId || statusRequestRef.current || !mountedRef.current) return;
    const token = activeOperationRef.current;
    statusRequestRef.current = true;
    setCheckingStatus(true);
    try {
      const response = await client.execute({ workspaceId, command: { action, taskId } });
      if (!mountedRef.current || activeOperationRef.current !== token || currentTaskIdRef.current !== taskId) return;
      const confirmed = acceptTask(response);
      if (isTerminalTask(confirmed)) {
        activeOperationRef.current = undefined;
        cancelledRef.current = true;
        setWorking(false);
        setStatusNeedsConfirmation(false);
        setError(undefined);
        setPreparedLocalFile(undefined);
        setCopiedReference(false);
        if (confirmed.status === "succeeded") completeSuccessfully();
      } else {
        setStatusNeedsConfirmation(true);
        setWorking(true);
        setError("The task has not stopped. Check task status before starting another task.");
      }
    } catch {
      if (mountedRef.current && activeOperationRef.current === token) {
        setStatusNeedsConfirmation(true);
        setWorking(true);
        setError("The task status could not be confirmed. Check task status before starting another task.");
      }
    } finally {
      statusRequestRef.current = false;
      if (mountedRef.current) setCheckingStatus(false);
    }
  }

  async function resume(): Promise<void> {
    if (!client || !workspaceId || !task || task.status !== "failed" || startedForChat ||
        activeOperationRef.current !== undefined) return;
    const operation = beginOperation();
    try {
      if (task.kind === "file-batch") normalizedSelectedFiles(files);
      const resumed = operation.accept(
        await operation.client.execute({
          workspaceId,
          command: { action: "resume", taskId: task.taskId },
        }),
      );
      const action: "run-website" | "run-hugging-face" | undefined =
        task.kind === "website"
          ? "run-website"
          : task.kind === "hugging-face"
            ? "run-hugging-face"
            : undefined;
      const completed = action
        ? await runWithPolling(
            operation.client,
            workspaceId,
            { action, taskId: task.taskId },
            operation.accept,
            operation.isActive,
          )
        : await transferFilesToTask(
            operation.client,
            workspaceId,
            files,
            resumed,
            operation.accept,
            cancelledRef,
          );
      if (!ownsOperation(operation.token)) return;
      if (completed.status === "failed")
        throw new Error(
          completed.files.find((file) => file.error)?.error?.message ??
            "The task paused again.",
        );
      if (completed.status === "succeeded") completeSuccessfully();
    } catch (reason) {
      if (ownsOperation(operation.token) && !cancelledRef.current) setError(safeUiError(reason));
    } finally {
      finishOperation(operation.token);
    }
  }

  const canStart = Boolean(
    client &&
    workspaceId &&
    !working &&
    !preparedLocalFile &&
    (sourceKind === "files"
      ? files.length > 0
      : sourceKind === "website"
        ? websiteUrls.length > 0
        : selectedProviderFiles.length > 0),
  );
  const canPrepareForChat = Boolean(canChooseChatClient &&
    headlessClients.length && !preparedLocalFile);
  const isPreparedChatCurrent = preparedLocalFile?.scope === chatScope;
  const visibleError = !preparedLocalFile || isPreparedChatCurrent ? error : undefined;
  const preparedReference = isPreparedChatCurrent && preparedLocalFile?.receipt ? JSON.stringify({
    workspaceId: preparedLocalFile.receipt.workspaceId, taskId: preparedLocalFile.receipt.taskId,
    fileId: preparedLocalFile.receipt.fileId, taskRevision: preparedLocalFile.receipt.taskRevision,
  }) : undefined;

  async function copyPreparedReference() {
    if (!preparedReference || currentChatScope.current !== chatScope) return;
    try {
      await navigator.clipboard.writeText(preparedReference);
      if (mountedRef.current && !cancelledRef.current && currentChatScope.current === chatScope &&
          currentTaskIdRef.current === preparedLocalFile?.request.taskId) setCopiedReference(true);
    } catch {
      if (mountedRef.current && !cancelledRef.current && currentChatScope.current === chatScope &&
          currentTaskIdRef.current === preparedLocalFile?.request.taskId)
        setError("The reference could not be copied. Select the reference to copy it manually.");
    }
  }
  return (
    <WorkflowSequence ariaLabel="Add data workflow" className="data-ingestion">
      <WorkflowStep
        title={<><span className="data-ingestion__number">1.</span>{" "}Choose a source</>}
        description="Choose where the data is coming from. Recommended limits are applied automatically."
        active
      >
        <fieldset className="ui-choice-group" disabled={working || Boolean(preparedLocalFile)}>
          <legend className="ui-sr-only">Data source</legend>
          <div className="ui-choice-list">
            <label className="ui-choice">
              <input
                type="radio"
                name="ingestion-source"
                checked={sourceKind === "files"}
                onChange={() => setSourceKind("files")}
              />
              <ApplicationIcon name="browse" className="data-ingestion__icon" />
              <span>Files</span>
            </label>
            <label className="ui-choice">
              <input
                type="radio"
                name="ingestion-source"
                checked={sourceKind === "website"}
                onChange={() => setSourceKind("website")}
              />
              <ApplicationIcon name="link" className="data-ingestion__icon" />
              <span>Website pages</span>
            </label>
            <label className="ui-choice">
              <input
                type="radio"
                name="ingestion-source"
                checked={sourceKind === "hugging-face"}
                onChange={() => setSourceKind("hugging-face")}
              />
              <ApplicationIcon name="dataset" className="data-ingestion__icon" />
              <span>Hugging Face dataset</span>
            </label>
          </div>
        </fieldset>
      </WorkflowStep>
      <WorkflowStep
        title={<><span className="data-ingestion__number">2.</span>{" "}Select the data</>}
        description="Only the selected files or pages will be added."
      >
        {sourceKind === "files" ? (
          <div className="ui-stack ui-stack--sm">
            <label className="ui-field">
              <span className="ui-label">Choose one or more files</span>
              <input
                ref={fileInputRef}
                className="ui-file-input"
                type="file"
                multiple
                disabled={working || Boolean(preparedLocalFile)}
                accept=".csv,.json,.jsonl,.parquet,.pdf,text/csv,application/json,application/jsonl,application/vnd.apache.parquet,application/pdf"
                onChange={(event) =>
                  setFiles(Array.from(event.target.files ?? []))
                }
              />
            </label>
            {files.length > 0 ? (
              <section aria-label="Selected files" className="data-ingestion__files">
                <p>
                  {files.length === 1
                    ? "1 file selected"
                    : `${files.length} files selected`}
                </p>
                <ul>
                  {files.map((file, index) => (
                    <li key={`${index}:${file.name}`}>
                      <ApplicationIcon name="artifacts" className="data-ingestion__icon" />
                      {file.name}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
        {sourceKind === "website" ? (
          <div className="ui-stack ui-stack--sm">
            <fieldset className="ui-choice-group" disabled={working}>
              <legend className="ui-label">Website scope</legend>
              <div className="ui-choice-list">
                <label className="ui-choice">
                  <input
                    type="radio"
                    name="website-scope"
                    checked={websiteScope === "pages"}
                    onChange={() => setWebsiteScope("pages")}
                  />
                  <span>Specific pages</span>
                </label>
                <label className="ui-choice">
                  <input
                    type="radio"
                    name="website-scope"
                    checked={websiteScope === "sitemap"}
                    onChange={() => setWebsiteScope("sitemap")}
                  />
                  <span>One sitemap</span>
                </label>
              </div>
            </fieldset>
            <label className="ui-field">
              {websiteScope === "sitemap"
                ? "Sitemap address"
                : "Page addresses, one per line"}
              <textarea
                value={websiteInput}
                rows={4}
                disabled={working}
                onInput={(event) => setWebsiteInput(event.currentTarget.value)}
              />
            </label>
            <details>
              <summary>Advanced settings</summary>
              <label className="ui-field">
                Maximum pages
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={maximumPages}
                  disabled={working}
                  onChange={(event) =>
                    setMaximumPages(
                      Math.max(
                        1,
                        Math.min(25, Number(event.target.value) || 1),
                      ),
                    )
                  }
                />
              </label>
              <p className="ui-text-muted">
                To minimize the potential for abusive scraping practices, only
                25 pages can be scraped at a time. You are responsible for
                following the data use and web scraping policies of the sites
                you enter above.
              </p>
            </details>
          </div>
        ) : null}
        {sourceKind === "hugging-face" ? (
          <div className="ui-stack ui-stack--sm">
            {sourceBrowserClient?.getHuggingFaceTokenStatus ? (
              <section
                className="ui-panel ui-stack ui-stack--sm settings-panel--compact"
                aria-labelledby="guided-ingestion-hugging-face-settings"
              >
                <h4 id="guided-ingestion-hugging-face-settings">
                  Hugging Face settings
                </h4>
                <p className="ui-text-muted">
                  Public datasets work without a token. Add one here for private
                  or gated datasets; it will be saved to Settings.
                </p>
                {providerTokenState.status === "loading" ? (
                  <p role="status" className="ui-text-muted">
                    Checking Hugging Face access…
                  </p>
                ) : providerTokenState.status === "configured" ? (
                  <>
                    <p role="status">
                      {providerTokenState.message ??
                        "Hugging Face access is configured in Settings."}
                    </p>
                    <button
                      className="ui-button ui-button--outline"
                      type="button"
                      disabled={
                        working || !sourceBrowserClient.clearHuggingFaceToken
                      }
                      onClick={() => void clearProviderToken()}
                    >
                      Clear token
                    </button>
                  </>
                ) : (
                  <>
                    <label className="ui-field">
                      Hugging Face token
                      <input
                        type="password"
                        autoComplete="off"
                        value={providerToken}
                        disabled={
                          working || providerTokenState.status === "saving"
                        }
                        onInput={(event) =>
                          setProviderToken(event.currentTarget.value)
                        }
                      />
                    </label>
                    <button
                      className="ui-button"
                      type="button"
                      disabled={
                        working ||
                        providerTokenState.status === "saving" ||
                        !providerToken.trim() ||
                        !sourceBrowserClient.setHuggingFaceToken
                      }
                      onClick={() => void saveProviderToken()}
                    >
                      {providerTokenState.status === "saving"
                        ? "Saving…"
                        : "Save token"}
                    </button>
                    {providerTokenState.message ? (
                      <p
                        role={
                          providerTokenState.status === "error"
                            ? "alert"
                            : "status"
                        }
                      >
                        {providerTokenState.message}
                      </p>
                    ) : null}
                  </>
                )}
              </section>
            ) : null}
            <label className="ui-field">
              User or organization
              <input
                value={providerNamespace}
                disabled={working || providerBrowseState.status === "loading"}
                placeholder="Hugging Face name"
                onInput={(event) =>
                  changeProviderNamespace(event.currentTarget.value)
                }
              />
            </label>
            {!sourceBrowserClient?.browseHuggingFaceNamespaceDatasets ||
            !sourceBrowserClient.browseHuggingFaceDatasetParquetFiles ? (
              <p role="alert">
                Hugging Face browsing is not available in the current session.
              </p>
            ) : null}
            <button
              className="ui-button"
              type="button"
              disabled={
                working ||
                providerBrowseState.status === "loading" ||
                !providerNamespace.trim() ||
                !sourceBrowserClient?.browseHuggingFaceNamespaceDatasets
              }
              onClick={() => void findProviderDatasets()}
            >
              {providerBrowseState.status === "loading"
                ? "Working…"
                : "Find datasets"}
            </button>
            {providerDatasets.length ? (
              <section
                className="ui-stack ui-stack--sm"
                aria-labelledby="guided-ingestion-datasets-heading"
              >
                <div className="ui-row ui-row--wrap ui-gap-sm">
                  <h4 id="guided-ingestion-datasets-heading">Datasets</h4>
                  <button
                    className="ui-button ui-button--outline"
                    type="button"
                    aria-pressed={allProviderDatasetsSelected}
                    disabled={
                      working || providerBrowseState.status === "loading" ||
                      !visibleProviderDatasets.length
                    }
                    onClick={toggleAllProviderDatasets}
                  >
                    {allProviderDatasetsSelected
                      ? "Deselect all"
                      : "Select all"}
                  </button>
                </div>
                <label className="ui-field">
                  Dataset license
                  <select
                    value={providerLicenseFilter}
                    disabled={working || providerBrowseState.status === "loading" || Boolean(preparedLocalFile)}
                    onChange={(event) => changeProviderLicenseFilter(event.currentTarget.value)}
                  >
                    <option value="all">All data</option>
                    <option value="creative-commons">Open Creative Commons</option>
                    <option value="other-open">Other open licenses</option>
                  </select>
                </label>
                <p>License labels come from the Hugging Face listing.</p>
                {!visibleProviderDatasets.length && <p role="status">No datasets match this license filter.</p>}
                <fieldset className="ui-choice-group">
                  <legend className="ui-sr-only">Select datasets</legend>
                  <div className="ui-choice-list">
                    {visibleProviderDatasets.map((dataset, index) => (
                      <label className="ui-choice" key={dataset.repository}>
                        <input
                          type="checkbox"
                          aria-label={dataset.repository}
                          aria-describedby={`${providerLicenseDescriptionId}-${index}`}
                          checked={selectedProviderRepositories.has(
                            dataset.repository,
                          )}
                          disabled={
                            working || providerBrowseState.status === "loading"
                          }
                          onChange={(event) =>
                            changeProviderDatasets(
                              toggleSet(
                                selectedProviderRepositories,
                                dataset.repository,
                                event.target.checked,
                              ),
                            )
                          }
                        />
                        <span>
                          {dataset.repository}{" "}
                          <small id={`${providerLicenseDescriptionId}-${index}`}>
                            {providerLicenseText(dataset.license)}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <button
                  className="ui-button"
                  type="button"
                  disabled={
                    working ||
                    providerBrowseState.status === "loading" ||
                    selectedProviderDatasets.length === 0 ||
                    !sourceBrowserClient?.browseHuggingFaceDatasetParquetFiles
                  }
                  onClick={() => void loadSelectedProviderFiles()}
                >
                  View files from selected datasets
                </button>
              </section>
            ) : null}
            {loadedProviderFiles.length ? (
              <section
                className="ui-stack ui-stack--sm"
                aria-labelledby="guided-ingestion-files-heading"
              >
                <div className="ui-row ui-row--wrap ui-gap-sm">
                  <h4 id="guided-ingestion-files-heading">Files</h4>
                  <button
                    className="ui-button ui-button--outline"
                    type="button"
                    aria-pressed={allProviderFilesSelected}
                    disabled={
                      working || providerBrowseState.status === "loading"
                    }
                    onClick={toggleAllProviderFiles}
                  >
                    {allProviderFilesSelected
                      ? "Deselect all files"
                      : "Select all files"}
                  </button>
                </div>
                <ul className="ui-stack ui-stack--sm">
                  {Object.entries(providerFilesByRepository).map(
                    ([providerRepository, providerFiles]) => (
                      <li
                        className="ui-panel ui-stack ui-stack--sm"
                        key={providerRepository}
                      >
                        <strong>{providerRepository}</strong>
                        <fieldset className="ui-choice-group">
                          <legend className="ui-sr-only">
                            Select files from {providerRepository}
                          </legend>
                          <div className="ui-choice-list">
                            {providerFiles.map((file) => (
                              <label
                                className="ui-choice"
                                key={providerFileKey(file)}
                              >
                                <input
                                  type="checkbox"
                                  checked={selectedProviderFileKeys.has(
                                    providerFileKey(file),
                                  )}
                                  disabled={
                                    working ||
                                    providerBrowseState.status === "loading"
                                  }
                                  onChange={(event) =>
                                    setSelectedProviderFileKeys(
                                      toggleSet(
                                        selectedProviderFileKeys,
                                        providerFileKey(file),
                                        event.target.checked,
                                      ),
                                    )
                                  }
                                />
                                <span>{file.path}</span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      </li>
                    ),
                  )}
                </ul>
                <p className="ui-text-muted">
                  The exact version of each selected file is recorded
                  automatically.
                </p>
              </section>
            ) : null}
            {providerBrowseState.message ? (
              <p
                className={
                  providerBrowseState.status === "error"
                    ? undefined
                    : "ui-text-muted"
                }
                role={
                  providerBrowseState.status === "error" ? "alert" : "status"
                }
              >
                {providerBrowseState.message}
              </p>
            ) : null}
          </div>
        ) : null}
        <p aria-live="polite" className="ui-text-muted">
          {selectedDescription}
        </p>
      </WorkflowStep>
      <WorkflowStep
        title={<><span className="data-ingestion__number">3.</span>{" "}Add data</>}
        description="You can leave this page while long-running work continues in Notifications."
      >
        {!workspaceId ? (
          <p role="alert">Select a workspace before adding data.</p>
        ) : null}
        {!client ? (
          <p role="alert">
            This ingestion path is not available in the current session.
          </p>
        ) : null}
        {task ? (
          <div className="ui-stack ui-stack--xs" aria-live="polite">
            <progress
              value={task.progress.percent}
              max={100}
              aria-label="Ingestion progress"
            />
            <p>
              {task.progress.percent}% —{" "}
              {task.progress.message ?? taskMessage(task)}
            </p>
            <p>
              {task.progress.completedItems} of {task.progress.totalItems} items
              ready.
            </p>
          </div>
        ) : null}
        {lastProviderImport.length > 0 && (
          <details className="ui-stack ui-stack--xs">
            <summary>Imported file licenses ({lastProviderImport.length})</summary>
            <ul className="ui-stack ui-stack--xs">
              {lastProviderImport.map(file => <li key={file.id}>{file.name} — {file.license}</li>)}
            </ul>
          </details>
        )}
        {canPrepareForChat ? (
          <div className="ui-row ui-row--wrap ui-gap-sm">
            <label className="ui-field">
              <span className="ui-label">Chat client</span>
              <select aria-label="Chat client" value={selectedHeadlessClient} disabled={working}
                onChange={event => setSelectedHeadlessClient(event.currentTarget.value)}>
                <option value="">Choose a chat client</option>
                {headlessClients.map(id => <option value={id} key={id}>Client {id.slice(0, 8)} ({id.slice(-4)})</option>)}
              </select>
            </label>
            <button type="button" className="ui-button ui-button--outline"
              disabled={!canStart || !selectedHeadlessClient}
              onClick={() => void start(selectedHeadlessClient)}>
              Prepare for chat
            </button>
          </div>
        ) : null}
        {preparedLocalFile ? (
          <div className="ui-stack ui-stack--xs" aria-live="polite">
            {preparedReference ? <>
              <p>{preparedLocalFile.source === "hugging-face"
                ? "Ready for the selected chat client to preview the repository file."
                : "Ready for the selected chat client to preview."}</p>
              <textarea className="ui-textarea" aria-label="File reference" readOnly rows={2} value={preparedReference} />
              <button type="button" className="ui-button ui-button--outline" disabled={working}
                onClick={() => void copyPreparedReference()}>{copiedReference ? "Reference copied" : "Copy file reference"}</button>
            </> : isPreparedChatCurrent ? <>
              <p>The file is staged. Chat preparation is awaiting confirmation.</p>
              <button type="button" className="ui-button ui-button--outline" disabled={working || checkingStatus}
                onClick={() => void retryPreparedFile()}>Try preparing again</button>
            </> : <p>The chat connection changed. Cancel this upload before preparing the file again.</p>}
          </div>
        ) : null}
        {visibleError ? <p role="alert">{visibleError}</p> : null}
        <div className="ui-row ui-row--wrap ui-gap-sm">
          <button
            type="button"
            className="ui-button"
            disabled={!canStart}
            onClick={() => void start()}
          >
            {working ? "Adding data…" : "Add data"}
          </button>
          {working || preparedLocalFile ? (
            <button
              type="button"
              className="ui-button ui-button--outline"
              disabled={checkingStatus}
              onClick={() => void cancel()}
            >
              Cancel
            </button>
          ) : null}
          {statusNeedsConfirmation && currentTaskIdRef.current ? (
            <button type="button" className="ui-button ui-button--outline" disabled={checkingStatus}
              onClick={() => void reconcileTask("read", currentTaskIdRef.current!)}>
              Check task status
            </button>
          ) : null}
          {task?.status === "failed" && !startedForChat &&
          task.files.some((file) => file.error?.retryable) ? (
            <button
              type="button"
              className="ui-button ui-button--outline"
              disabled={working}
              onClick={() => void resume()}
            >
              Try again
            </button>
          ) : null}
        </div>
      </WorkflowStep>
    </WorkflowSequence>
  );
}

function fileIdentity(name: string, size: number): string {
  return JSON.stringify([name, size]);
}

function normalizedSelectedFiles(files: readonly File[]) {
  const command = normalizeIngestionTaskTransportCommand({
    action: "create-files",
    files: files.map(file => ({
      fileName: file.name,
      mediaType: file.type || mediaTypeFromName(file.name.trim()),
      sizeBytes: file.size,
    })),
  });
  if (command.action !== "create-files") throw new Error("The file selection is invalid.");
  const byIdentity = new Map<string, File>();
  for (const [index, file] of command.files.entries()) {
    const key = fileIdentity(file.fileName, file.sizeBytes);
    if (byIdentity.has(key)) {
      throw new Error(
        "Two selected files have the same name and size. Rename one file and select the files again.",
      );
    }
    byIdentity.set(key, files[index]!);
  }
  return { command, byIdentity };
}

async function addFiles(
  client: GuidedIngestionTaskClient,
  workspaceId: string,
  files: readonly File[],
  accept: (value: IngestionTaskTransportValue) => IngestionTaskRecord,
  cancelled: { current: boolean },
  finalize = true,
): Promise<IngestionTaskRecord> {
  // Use the contract's canonical names for both admission and byte selection.
  // Raw File names can differ while the server normalizes them to one name.
  const { command } = normalizedSelectedFiles(files);
  const task = accept(
    await client.execute({
      workspaceId,
      command,
    }),
  );
  return transferFilesToTask(
    client,
    workspaceId,
    files,
    task,
    accept,
    cancelled,
    finalize,
  );
}
async function transferFilesToTask(
  client: GuidedIngestionTaskClient,
  workspaceId: string,
  files: readonly File[],
  startingTask: IngestionTaskRecord,
  accept: (value: IngestionTaskTransportValue) => IngestionTaskRecord,
  cancelled: { current: boolean },
  finalize = true,
): Promise<IngestionTaskRecord> {
  if (isTerminalTask(startingTask)) return startingTask;
  const { byIdentity } = normalizedSelectedFiles(files);
  let task = startingTask;
  if (new Set(task.files.map(file => fileIdentity(file.fileName, file.totalBytes))).size !== task.files.length) {
    throw new Error("This task contains files with the same name and size. Start a new task with renamed files.");
  }
  for (const taskFile of task.files) {
    if (taskFile.status === "finalized") continue;
    const file = byIdentity.get(fileIdentity(taskFile.fileName, taskFile.totalBytes));
    if (!file)
      throw new Error(
        `Select ${taskFile.fileName} again to resume its transfer.`,
      );
    let offset = taskFile.acceptedBytes;
    let chunkIndex = taskFile.nextChunkIndex;
    while (offset < file.size) {
      if (cancelled.current) throw new Error("Cancelled.");
      const end = Math.min(
        file.size,
        offset + INGESTION_TASK_RECOMMENDED_CHUNK_BYTES,
      );
      const bytes = new Uint8Array(await file.slice(offset, end).arrayBuffer());
      const sha256 = await sha256Digest(bytes);
      task = accept(
        await client.execute({
          workspaceId,
          command: {
            action: "append-chunk",
            taskId: task.taskId,
            fileId: taskFile.fileId,
            chunkIndex,
            expectedOffset: offset,
            bytes,
            sha256,
          },
        }),
      );
      if (isTerminalTask(task)) return task;
      offset = end;
      chunkIndex += 1;
    }
    if (!finalize) continue;
    task = accept(
      await client.execute({
        workspaceId,
        command: {
          action: "finalize-file",
          taskId: task.taskId,
          fileId: taskFile.fileId,
        },
      }),
    );
    if (isTerminalTask(task)) return task;
  }
  return task;
}

async function addWebsite(
  client: GuidedIngestionTaskClient,
  workspaceId: string,
  kind: WebsiteScope,
  urls: readonly string[],
  maximumPages: number,
  accept: (value: IngestionTaskTransportValue) => IngestionTaskRecord,
  isActive: () => boolean,
): Promise<IngestionTaskRecord> {
  const task = accept(
    await client.execute({
      workspaceId,
      command: {
        action: "create-website",
        scope: { kind, urls, maximumPages },
      },
    }),
  );
  if (["succeeded", "failed", "cancelled"].includes(task.status)) return task;
  return runWithPolling(
    client,
    workspaceId,
    { action: "run-website", taskId: task.taskId },
    accept,
    isActive,
  );
}
async function addProviderFiles(
  client: GuidedIngestionTaskClient,
  workspaceId: string,
  files: readonly HuggingFaceDatasetFile[],
  accept: (value: IngestionTaskTransportValue) => IngestionTaskRecord,
  isActive: () => boolean,
  run = true,
): Promise<IngestionTaskRecord> {
  const task = accept(
    await client.execute({
      workspaceId,
      command: {
        action: "create-hugging-face",
        files: files.map((file) => ({
          repository: file.repository,
          path: file.path,
          revision: file.revision,
        })),
      },
    }),
  );
  if (!run || ["succeeded", "failed", "cancelled"].includes(task.status)) return task;
  return runWithPolling(
    client,
    workspaceId,
    { action: "run-hugging-face", taskId: task.taskId },
    accept,
    isActive,
  );
}
async function runWithPolling(
  client: GuidedIngestionTaskClient,
  workspaceId: string,
  command: {
    readonly action: "run-website" | "run-hugging-face";
    readonly taskId: string;
  },
  accept: (value: IngestionTaskTransportValue) => IngestionTaskRecord,
  isActive: () => boolean,
): Promise<IngestionTaskRecord> {
  let settled = false;
  let result: IngestionTaskTransportValue | undefined;
  let failure: unknown;
  const completion = client.execute({ workspaceId, command }).then(
    (value) => {
      result = value;
      settled = true;
    },
    (error) => {
      failure = error;
      settled = true;
    },
  );
  while (!settled) {
    if (!isActive()) throw new Error("This task is no longer active.");
    await Promise.race([completion, delay(500)]);
    if (!isActive()) throw new Error("This task is no longer active.");
    if (!settled) {
      try {
        accept(
          await client.execute({
            workspaceId,
            command: { action: "read", taskId: command.taskId },
          }),
        );
      } catch {
        /* A transient progress-read failure must not abandon the authoritative running request. */
      }
    }
  }
  if (failure) throw failure;
  return accept(result!);
}
async function sha256Digest(bytes: Uint8Array): Promise<`sha256:${string}`> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return `sha256:${[...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}
function lines(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/\r?\n/)
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
}
function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}
function mediaTypeFromName(name: string): string {
  const extension = name.toLowerCase().split(".").pop();
  return extension === "csv"
    ? "text/csv"
    : extension === "jsonl"
      ? "application/jsonl"
      : extension === "json"
        ? "application/json"
        : extension === "parquet"
          ? "application/vnd.apache.parquet"
          : extension === "pdf"
            ? "application/pdf"
            : "application/octet-stream";
}
function safeUiError(
  error: unknown,
  fallback = "The data could not be added. Check the selected source and try again.",
): string {
  const value = error instanceof Error ? error.message.trim() : "";
  return value &&
    value.length <= 512 &&
    !/[A-Za-z]:\\|\/Users\/|authorization|cookie|token=/i.test(value)
    ? value
    : fallback;
}
function isTerminalTask(task: IngestionTaskRecord): boolean {
  return task.status === "succeeded" || task.status === "failed" || task.status === "cancelled";
}

function taskMessage(task: IngestionTaskRecord): string {
  return task.status === "succeeded"
    ? "Data is ready."
    : task.status === "failed"
      ? "The task needs attention."
      : task.status === "cancelled"
        ? "The task was cancelled."
        : "Adding data.";
}
function notificationStatus(
  status: IngestionTaskRecord["status"],
): "queued" | "running" | "succeeded" | "failed" | "cancelled" {
  return status === "queued"
    ? "queued"
    : status === "succeeded" || status === "failed" || status === "cancelled"
      ? status
      : "running";
}
function toggleSet<T>(
  current: ReadonlySet<T>,
  value: T,
  checked: boolean,
): ReadonlySet<T> {
  const next = new Set(current);
  if (checked) next.add(value);
  else next.delete(value);
  return next;
}
function providerFileKey(file: HuggingFaceDatasetFile): string {
  return `${file.repository}:${file.revision}:${file.path}`;
}
