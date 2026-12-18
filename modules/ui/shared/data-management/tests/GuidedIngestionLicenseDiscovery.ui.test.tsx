// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { normalizeIngestionTaskRecord, type IngestionTaskRecord } from "../../../../contracts/ingestion";
import { GuidedIngestionTaskPanel, type GuidedIngestionTaskClient } from "../GuidedIngestionTaskPanel";

it("filters provider-declared licenses and clears checked files when the filter changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const namespace = "example";
  const revision = "a".repeat(40);
  const now = "2026-11-17T00:00:00.000Z";
  let task: IngestionTaskRecord;
  const client: GuidedIngestionTaskClient = {
    execute: vi.fn(async ({ workspaceId, command }) => {
      if (command.action === "create-hugging-face") {
        task = normalizeIngestionTaskRecord({
          schemaVersion: "1.0", taskId: "provider-import", workspaceId, kind: "hugging-face",
          status: "queued", revision: 1, cleanupPending: false, createdAt: now, updatedAt: now,
          files: command.files.map(({ repository, path, revision }, index) => ({
            fileId: `file-${index}`, checkpointId: `checkpoint-${index}`, fileName: "train.parquet",
            mediaType: "application/vnd.apache.parquet", status: "pending", totalBytes: 0,
            acceptedBytes: 0, nextChunkIndex: 0, providerSource: { provider: "huggingface", repository, path, revision },
          })),
        } as IngestionTaskRecord);
      } else if (command.action === "run-hugging-face") {
        task = normalizeIngestionTaskRecord({
          ...task, status: "succeeded", revision: 2, completedAt: now,
          files: task.files.map((file) => ({
            ...file, status: "finalized",
            output: { key: `artifacts/${file.fileId}`, sizeBytes: 0, mediaType: file.mediaType,
              providerRevision: revision, sourceSnapshotId: `snapshot.${file.fileId}`,
              providerLicenseIds: file.providerSource?.repository === "example/cc" ? ["cc-by-nc-4.0"] : undefined },
          })),
        });
      } else {
        throw new Error("Unexpected task operation in the license fixture.");
      }
      return { kind: "task", task };
    }),
  };
  const browseFiles = vi.fn(async ({ repository }: { repository: string }) => [
    { repository, path: "data/train.parquet", revision },
  ]);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    await act(async () => root.render(
      <GuidedIngestionTaskPanel workspaceId="workspace-a" client={client}
        sourceBrowserClient={{
          browseHuggingFaceNamespaceDatasets: async () => [
            { namespace, repository: "example/cc", licenseIds: ["cc-by-4.0"] },
            { namespace, repository: "example/mit", licenseIds: ["mit"] },
            { namespace, repository: "example/restricted", licenseIds: ["cc-by-nc-4.0", "mit"] },
            { namespace, repository: "example/unrecognized", licenseIds: ["UNTRUSTED_LABEL_CANARY"] },
          ],
          browseHuggingFaceDatasetParquetFiles: browseFiles,
        }}
      />,
    ));
    const radio = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
      .find((input) => input.parentElement?.textContent?.includes("Hugging Face dataset"))!;
    const button = (label: string) => Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === label)!;
    await act(async () => radio.click());
    const namespaceInput = container.querySelector<HTMLInputElement>('input[placeholder="Hugging Face name"]')!;
    await act(async () => {
      namespaceInput.value = namespace;
      namespaceInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    await act(async () => button("Find datasets").click());
    const checkboxes = () => Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"][aria-label]'));
    const visibleRepositories = () => checkboxes().map((input) => input.getAttribute("aria-label"));
    const filter = Array.from(container.querySelectorAll("select"))
      .find((select) => select.options[0]?.text === "All data")!;
    const changeFilter = (value: string) => act(async () => {
      filter.value = value;
      filter.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    expect(filter.value).toBe("all");
    expect(checkboxes()).toHaveLength(4);
    expect(container.textContent).toContain("Non-open license (cc-by-nc-4.0, mit)");
    expect(container.textContent).toContain("License unknown");
    expect(container.textContent).not.toContain("UNTRUSTED_LABEL_CANARY");

    await act(async () => checkboxes().find((input) => input.getAttribute("aria-label") === "example/restricted")!.click());
    await act(async () => button("View files from selected datasets").click());
    expect(container.textContent).toContain("data/train.parquet");

    await changeFilter("creative-commons");
    expect(visibleRepositories()).toEqual(["example/cc"]);
    expect(container.textContent).not.toContain("data/train.parquet");
    expect(button("View files from selected datasets").disabled).toBe(true);
    await act(async () => button("Select all").click());
    await act(async () => button("View files from selected datasets").click());
    expect(browseFiles.mock.calls).toEqual([
      [{ repository: "example/restricted" }],
      [{ repository: "example/cc" }],
    ]);

    await changeFilter("other-open");
    expect(visibleRepositories()).toEqual(["example/mit"]);
    await changeFilter("all");
    expect(checkboxes().every((input) => !input.checked)).toBe(true);

    for (const repo of ["example/cc", "example/mit"]) {
      await act(async () => checkboxes().find(input => input.getAttribute("aria-label") === repo)!.click());
    }
    await act(async () => button("View files from selected datasets").click());
    await act(async () => button("Select all files").click());
    await act(async () => button("Add data").click());
    const summary = container.querySelector("details");
    expect(summary?.querySelector("summary")?.textContent).toBe("Imported file licenses (2)");
    expect(summary?.textContent).toContain("example/cc · data/train.parquet — Non-open license (cc-by-nc-4.0)");
    expect(summary?.textContent).toContain("example/mit · data/train.parquet — License unknown");
    expect(summary?.textContent).not.toContain("Other open license");
    await act(async () => root.render(<GuidedIngestionTaskPanel workspaceId="workspace-b" client={client} />));
    expect(container.textContent).not.toContain("Imported file licenses");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    scrollTo.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("keeps provider access and browsing failures private and retries only the selected action", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const rejected = new Error("UNTRUSTED_PROVIDER_DETAIL");
  const read = vi.fn(async () => ({ configured: true })).mockRejectedValueOnce(rejected);
  const save = vi.fn(async (_input: { token: string }) => ({ configured: true })).mockRejectedValueOnce(rejected);
  const clear = vi.fn(async () => ({ configured: false })).mockRejectedValueOnce(rejected);
  const datasets = vi.fn(async (_input: { namespace: string }) => [
    { namespace: "example", repository: "example/data", licenseIds: ["mit"] },
  ]).mockRejectedValueOnce(rejected);
  const files = vi.fn(async ({ repository }: { repository: string }) => [
    { repository, path: "data/train.parquet", revision: "a".repeat(40) },
  ]).mockRejectedValueOnce(rejected);
  const execute = vi.fn(async () => { throw new Error("No import was selected."); });
  const client = { execute };
  const sourceBrowserClient = {
    getHuggingFaceTokenStatus: read,
    setHuggingFaceToken: save,
    clearHuggingFaceToken: clear,
    browseHuggingFaceNamespaceDatasets: datasets,
    browseHuggingFaceDatasetParquetFiles: files,
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const render = async (workspaceId: string) => act(async () => root.render(
    <GuidedIngestionTaskPanel workspaceId={workspaceId} client={client} sourceBrowserClient={sourceBrowserClient} />,
  ));
  const choose = async (label: string) => act(async () => {
    const control = Array.from(container.querySelectorAll<HTMLInputElement>('input[name="ingestion-source"]'))
      .find(input => input.parentElement?.textContent === label)!;
    control.click();
  });
  const click = async (text: string) => act(async () => {
    Array.from(container.querySelectorAll("button")).find(button => button.textContent === text)!.click();
  });
  const type = async (input: HTMLInputElement, value: string) => act(async () => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const refusal = (message: string) => {
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(container.textContent).not.toContain(rejected.message);
    expect(execute).not.toHaveBeenCalled();
  };
  try {
    await render("workspace-a");
    expect(read).not.toHaveBeenCalled();
    await choose("Hugging Face dataset");
    refusal("Hugging Face settings could not be loaded.");
    const field = container.querySelector<HTMLInputElement>('input[type="password"]')!;
    await type(field, "synthetic-entry");
    expect(save).not.toHaveBeenCalled();
    await click("Save token");
    refusal("The Hugging Face token could not be saved.");
    expect(field.type).toBe("password");
    expect(field.value).toBe("synthetic-entry");
    expect(container.textContent).not.toContain(field.value);
    await click("Save token");
    expect(save).toHaveBeenCalledTimes(2);
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(clear).not.toHaveBeenCalled();
    await click("Clear token");
    refusal("The Hugging Face token could not be cleared.");
    await choose("Files");
    await choose("Hugging Face dataset");
    expect(read).toHaveBeenCalledTimes(2);
    expect(clear).toHaveBeenCalledTimes(1);
    await click("Clear token");
    expect(clear).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Hugging Face access was cleared from Settings.");
    const namespace = container.querySelector<HTMLInputElement>('input[placeholder="Hugging Face name"]')!;
    await type(namespace, "example");
    expect(datasets).not.toHaveBeenCalled();
    await click("Find datasets");
    refusal("Datasets could not be loaded.");
    expect(namespace.value).toBe("example");
    await click("Find datasets");
    expect(datasets.mock.calls).toEqual([[{ namespace: "example" }], [{ namespace: "example" }]]);
    const repository = container.querySelector<HTMLInputElement>('input[aria-label="example/data"]')!;
    await act(async () => repository.click());
    expect(files).not.toHaveBeenCalled();
    await click("View files from selected datasets");
    refusal("Dataset files could not be loaded.");
    expect(repository.checked).toBe(true);
    await click("View files from selected datasets");
    expect(files.mock.calls).toEqual([[{ repository: "example/data" }], [{ repository: "example/data" }]]);
    expect(container.textContent).toContain("data/train.parquet");
    type Rows = Awaited<ReturnType<typeof datasets>>;
    let finish!: (rows: Rows) => void;
    datasets.mockImplementationOnce(async () => new Promise<Rows>(resolve => { finish = resolve; }));
    await click("Find datasets");
    expect(datasets).toHaveBeenCalledTimes(3);
    expect(container.textContent).toContain("Finding datasets");
    await render("workspace-b");
    await choose("Hugging Face dataset");
    await act(async () => finish([{ namespace: "example", repository: "example/retired", licenseIds: ["mit"] }]));
    expect(container.textContent).not.toContain("example/retired");
    expect(container.textContent).not.toContain("example/data");
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("preserves sitemap scope and the current page limit on a policy refusal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const execute = vi.fn(async (_input: Parameters<GuidedIngestionTaskClient["execute"]>[0]) => {
    throw new Error("The website is blocked by policy.");
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const change = async (selector: string, value: string) => act(async () => {
    const input = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    const prototype = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  try {
    await act(async () => root.render(<GuidedIngestionTaskPanel workspaceId="workspace-a" client={{ execute }} />));
    const sources = container.querySelectorAll<HTMLInputElement>('input[name="ingestion-source"]');
    await act(async () => sources[1].click());
    const sitemap = container.querySelectorAll<HTMLInputElement>('input[name="website-scope"]')[1];
    await act(async () => sitemap.click());
    const address = "https://example.invalid/sitemap.xml";
    await change("textarea", address);
    await act(async () => container.querySelector("summary")!.click());
    const maximum = container.querySelector<HTMLInputElement>('input[type="number"]')!;
    expect(maximum.max).toBe("25");
    await change('input[type="number"]', "41");
    expect(maximum.value).toBe("25");
    const add = Array.from(container.querySelectorAll("button")).find(button => button.textContent === "Add data")!;
    expect(execute).not.toHaveBeenCalled();
    for (const attempt of [1, 2]) {
      await act(async () => add.click());
      expect(execute).toHaveBeenCalledTimes(attempt);
      expect(execute).toHaveBeenLastCalledWith({
        workspaceId: "workspace-a",
        command: { action: "create-website", scope: { kind: "sitemap", urls: [address], maximumPages: 25 } },
      });
      expect(container.querySelector('[role="alert"]')?.textContent).toBe("The website is blocked by policy.");
      expect(sitemap.checked).toBe(true);
      expect(container.querySelector("textarea")?.value).toBe(address);
      expect(container.querySelector("details")?.open).toBe(true);
      expect(maximum.value).toBe("25");
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
