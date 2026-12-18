// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationTestHarness, readNotificationMessages } from "../../notifications/tests/NotificationTestHarness";
import {
  DatasetReviewWorkspace,
  type DatasetReviewWorkspaceService,
} from "../DatasetReviewWorkspace";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe("DatasetReviewWorkspace", () => {
  it("shows the newest version and saves an exact row edit as a new version", async () => {
    const fingerprint = `sha256:${"a".repeat(64)}` as const;
    const groups = [
      {
        groupId: "dataset:support",
        datasetId: "support" as never,
        name: "Support dataset",
        versions: [
          {
            versionId: "support:v2" as never,
            label: "1.1",
            artifactKey: "datasets/v2.parquet" as never,
            latest: true,
            totalRows: 2,
          },
          {
            versionId: "support:v1" as never,
            label: "1.0",
            artifactKey: "datasets/v1.parquet" as never,
            latest: false,
            totalRows: 3,
          },
        ],
      },
    ] as const;
    const rejectRow = vi.fn(async () => ({
      version: { versionId: "support:v3" } as never,
      versionLabel: "1.2",
      rejectedRowIndex: 0,
    }));
    const editRow = vi.fn(async () => ({
      version: { versionId: "support:v3" } as never,
      versionLabel: "1.2",
      editedRowIndex: 0,
    }));
    const service: DatasetReviewWorkspaceService = {
      listTargets: vi.fn(async () => groups),
      readPage: vi.fn(async () => ({
        artifactKey: "datasets/v2.parquet" as never,
        versionId: "support:v2" as never,
        page: 0,
        pageSize: 10 as const,
        totalRows: 2,
        rows: [
          {
            rowIndex: 0,
            rowFingerprint: fingerprint,
            values: { instruction: "Be concise." },
          },
        ],
      })),
      rejectRow,
      editRow,
    };
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(
        <DatasetReviewWorkspace
          workspaceId="workspace-review"
          service={service}
        />,
      ),
    );
    await settle();
    await settle();

    expect(
      container.querySelectorAll(".dataset-review__card-grid article").length,
    ).toBe(1);
    const versionSelect = container.querySelector<HTMLSelectElement>(
      ".dataset-review__card-grid select",
    );
    expect(versionSelect?.value).toBe("support:v2");
    expect(versionSelect?.textContent).toContain("1.1 - Latest");
    expect(
      [...container.querySelectorAll<HTMLButtonElement>("button")].some(
        (button) => button.textContent === "View table",
      ),
    ).toBe(true);
    const tableApprove = [
      ...container.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent === "Approve");
    expect(tableApprove?.disabled).toBe(true);
    expect(
      tableApprove?.closest<HTMLElement>(
        ".dataset-review__locked-approval",
      )?.title,
    ).toBe("This row is already approved.");
    const openReview = [
      ...container.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent === "Review rows");
    await act(async () => openReview?.click());
    const modalApprove = [
      ...document.body.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent === "Approve row");
    expect(modalApprove?.disabled).toBe(true);
    const closeReview = document.body.querySelector<HTMLButtonElement>(
      "button[aria-label='Close dialog']",
    );
    await act(async () => closeReview?.click());
    const reject = [
      ...container.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent === "Reject");
    await act(async () => reject?.click());
    await settle();
    expect(rejectRow).toHaveBeenCalledWith({
      workspaceId: "workspace-review",
      artifactKey: "datasets/v2.parquet",
      versionId: "support:v2",
      rowIndex: 0,
      rowFingerprint: fingerprint,
    });
    const edit = [
      ...container.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent === "Edit");
    await act(async () => edit?.click());
    const editor = document.body.querySelector<HTMLTextAreaElement>(
      ".dataset-review__editor textarea",
    );
    expect(editor?.value).toBe("Be concise.");
    const cancel = [
      ...document.body.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent === "Cancel");
    await act(async () => cancel?.click());
    expect(document.body.querySelector(".dataset-review__editor")).toBeNull();
    expect(editRow).not.toHaveBeenCalled();
    const reopenEdit = [
      ...document.body.querySelectorAll<HTMLButtonElement>("button"),
    ].find(
      (button) =>
        button.textContent === "Edit" &&
        button.closest(".dataset-review__modal") !== null,
    );
    await act(async () => reopenEdit?.click());
    const reopenedEditor = document.body.querySelector<HTMLTextAreaElement>(
      ".dataset-review__editor textarea",
    );
    expect(reopenedEditor?.value).toBe("Be concise.");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set?.call(reopenedEditor, "Be clear and concise.");
      reopenedEditor?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const approveChanges = [
      ...document.body.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent === "Approve changes");
    await act(async () => approveChanges?.click());
    await settle();

    expect(editRow).toHaveBeenCalledWith({
      workspaceId: "workspace-review",
      artifactKey: "datasets/v2.parquet",
      versionId: "support:v2",
      rowIndex: 0,
      rowFingerprint: fingerprint,
      values: { instruction: "Be clear and concise." },
    });
    expect(rejectRow).toHaveBeenCalledTimes(1);
  });
});

describe("review loading and data boundaries", () => {
  const artifactKey = "datasets/sample.parquet" as never;
  const version = { label: "1.0", artifactKey, latest: true };
  const groups = [{ groupId: "sample", name: "Example group", versions: [version] }];
  const canary = "synthetic-transport-detail";
  const denied = async (): Promise<never> => { throw new Error(canary); };
  const service = (): DatasetReviewWorkspaceService => ({
    listTargets: vi.fn(async () => groups),
    readPage: vi.fn(async () => ({
      artifactKey, page: 0, pageSize: 10 as const, totalRows: 1,
      rows: [{ rowIndex: 0, rowFingerprint: `sha256:${"a".repeat(64)}` as const, values: { text: "<strong>Example</strong>" } }],
    })),
    editRow: vi.fn(denied),
    rejectRow: vi.fn(denied),
  });
  const mount = async (client: DatasetReviewWorkspaceService) => {
    const scope = document.createElement("div");
    container = scope;
    document.body.append(scope);
    root = createRoot(scope);
    await act(async () => root!.render(
      <NotificationTestHarness>
        <DatasetReviewWorkspace workspaceId="sample" service={client} />
      </NotificationTestHarness>,
    ));
    await settle();
    return scope;
  };
  const action = (scope: ParentNode, label: string) =>
    [...scope.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === label)!;

  it("distinguishes a denied list from verified absence without revealing transport details", async () => {
    const client = service();
    const scope = await mount({ ...client, listTargets: denied });
    expect(scope.textContent).toContain("switch to another Data Management tab and return to Dataset Review");
    expect(scope.textContent).not.toContain("No local Parquet datasets");
    expect(readNotificationMessages(scope)).toEqual(["Workspace datasets could not be loaded."]);
    expect(scope.innerHTML).not.toContain(canary);
    expect(client.readPage).not.toHaveBeenCalled();
  });

  it("keeps pending and denied pages distinct from an empty review", async () => {
    let refuse!: (reason: Error) => void;
    const pending = new Promise<never>((_, reject) => { refuse = reject; });
    const client = service();
    const scope = await mount({ ...client, readPage: () => pending });
    await act(async () => action(scope, "Review rows").click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelector('[role="status"]')?.textContent).toContain("Loading review records");
    await act(async () => refuse(new Error(canary)));
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("page is unavailable");
    expect(dialog.textContent).toContain("switch to another Data Management tab");
    expect(dialog.textContent).not.toContain("nothing to review");
    expect(scope.textContent).not.toContain("No rows are available");
    expect(readNotificationMessages(scope)).toEqual(["Dataset rows could not be loaded."]);
    expect(document.body.innerHTML).not.toContain(canary);
    expect(client.editRow).not.toHaveBeenCalled();
    expect(client.rejectRow).not.toHaveBeenCalled();
  });

  it("identifies a successfully read empty page without a second request", async () => {
    const client = service();
    const readPage = vi.fn(async () => ({
      artifactKey, page: 0, pageSize: 10 as const, totalRows: 0, rows: [],
    }));
    const scope = await mount({ ...client, readPage });
    expect(scope.textContent).toContain("No rows are available on this page.");
    expect(scope.textContent).not.toContain("Rows unavailable");
    await act(async () => action(scope, "Review rows").click());
    const dialog = document.querySelector<HTMLElement>(".dataset-review__modal")!;
    expect(dialog.textContent).toContain("There is nothing to review.");
    expect(dialog.querySelector('[role="alert"], [role="status"]')).toBeNull();
    expect(readNotificationMessages(scope)).toEqual([]);
    expect(client.listTargets).toHaveBeenCalledTimes(1);
    expect(readPage).toHaveBeenCalledTimes(1);
    expect(client.editRow).not.toHaveBeenCalled();
    expect(client.rejectRow).not.toHaveBeenCalled();
  });

  it("keeps a validation problem with the current row and publishes it once", async () => {
    const client = service();
    const scope = await mount({
      ...client,
      readPage: vi.fn(async () => ({
        artifactKey, page: 0, pageSize: 10 as const, totalRows: 2,
        rows: [0, 1].map(rowIndex => ({
          rowIndex, rowFingerprint: `sha256:${String(rowIndex).repeat(64)}` as const, values: { score: 1 },
        })),
      })),
    });
    const open = action(scope, "Review rows");
    await act(async () => open.click());
    const dialog = document.querySelector<HTMLElement>(".dataset-review__modal")!;
    await act(async () => action(dialog, "Edit").click());
    const field = dialog.querySelector<HTMLInputElement>('input[type="number"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => action(dialog, "Approve changes").click());
    const feedback = "Enter a valid number before approving changes.";
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe(feedback);
    expect(dialog.querySelector("input")).toBe(field);
    expect(field.value).toBe("");
    await act(async () => action(dialog, "Next").click());
    expect(dialog.textContent).toContain("Row 2");
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
    await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')!.click());
    await act(async () => open.click());
    expect(document.querySelector('.dataset-review__modal [role="alert"]')).toBeNull();
    expect(readNotificationMessages(scope)).toEqual([feedback]);
    expect(client.editRow).not.toHaveBeenCalled();
    expect(client.rejectRow).not.toHaveBeenCalled();
  });

  it.each(["edit", "reject"])("names saved controls and keeps a denied %s private", async operation => {
    const client = service();
    const scope = await mount(client);
    const picker = scope.querySelector("select")!;
    const label = picker.getAttribute("aria-describedby")!;
    expect(document.getElementById(label)?.textContent).toBe("Example group");
    expect(scope.querySelector('[role="group"]')?.getAttribute("aria-labelledby")).toBe(label);
    const region = scope.querySelector<HTMLElement>('.dataset-review__table-wrap[role="region"]')!;
    region.focus();
    expect(document.activeElement).toBe(region);
    expect(document.getElementById(region.getAttribute("aria-labelledby")!)?.textContent).toBe("Example group");
    const row = region.querySelector("tbody tr")!;
    const headingIds = row.querySelector('[role="group"]')!.getAttribute("aria-labelledby")!.split(" ");
    expect(headingIds.map(id => document.getElementById(id)?.textContent)).toEqual(["Row", "1"]);
    expect(row.querySelector("strong")).toBeNull();
    expect(row.textContent).toContain("<strong>Example</strong>");
    if (operation === "edit") {
      await act(async () => action(row, "Edit").click());
      const article = document.querySelector<HTMLElement>(".dataset-review__item")!;
      article.focus();
      expect(document.activeElement).toBe(article);
      expect(document.getElementById(article.getAttribute("aria-labelledby")!)?.textContent).toBe("Row 1");
      const editor = document.querySelector("textarea")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(editor, "Synthetic edit");
        editor.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => action(document, "Approve changes").click());
      expect(client.editRow).toHaveBeenCalledTimes(1);
      expect(client.rejectRow).not.toHaveBeenCalled();
      expect(document.querySelector("textarea")).toBe(editor);
      expect(editor.value).toBe("Synthetic edit");
      expect(document.querySelector('.dataset-review__modal [role="alert"]')?.textContent)
        .toBe("Could not confirm the edit. Check the latest version before trying again.");
    } else {
      await act(async () => action(row, "Reject").click());
      expect(client.rejectRow).toHaveBeenCalledTimes(1);
      expect(client.editRow).not.toHaveBeenCalled();
    }
    expect(client.listTargets).toHaveBeenCalledTimes(1);
    expect(client.readPage).toHaveBeenCalledTimes(1);
    expect(readNotificationMessages(scope)).toHaveLength(1);
    expect(readNotificationMessages(scope)[0]).toContain("Check the latest version");
    expect(document.body.innerHTML).not.toContain(canary);
  });
});
