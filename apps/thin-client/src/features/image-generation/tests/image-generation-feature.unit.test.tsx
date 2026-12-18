import { readFile } from "node:fs/promises";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { NotificationTestHarness, readNotificationMessages } from "../../../../../../modules/ui/shared/notifications/tests/NotificationTestHarness";
const { secureFetchMock, formFixture } = vi.hoisted(() => ({
  secureFetchMock: vi.fn(),
  formFixture: { faceIdEnabled: false, previewKey: "key/1" },
}));
vi.mock("../../../security/secureFetch", () => ({
  secureFetch: secureFetchMock,
}));
const selection = vi.hoisted(() => ({
  record: undefined as { modelRecordId: string; lifecycleStatus: string } | undefined,
}));
vi.mock("../hooks/useImageGenerationFeature", () => ({
  useImageGenerationFeature: () => ({
    form: {
      prompt:
        "raw photo quality image; 35mm camera quality image; a dog in the park",
      negativePrompt: "anime; cartoon; melty; blurry",
      seed: "",
      width: "1024",
      height: "1024",
      steps: "20",
      cfg: "8",
      denoise: "1",
      sampler: "dpmpp_2m",
      scheduler: "karras",
      model: "",
      numImages: "1",
      latentSourceArtifactId: "",
      faceIdEnabled: formFixture.faceIdEnabled,
      faceIdArtifactId1: "",
      faceIdArtifactId2: "",
      faceIdArtifactId3: "",
      faceIdIdentityStrength: "0.85",
      faceIdStructureStrength: "0.75",
      faceIdNoise: "0.35",
    },
    setForm: vi.fn(),
    runtimeMode: "cpu",
    setRuntimeMode: vi.fn(),
    status: "failed",
    error: "boom",
    requestId: "r1",
    results: selection.record ? [] : [
      {
        assetId: "a1",
        artifactId: "art1",
        storageKey: formFixture.previewKey,
        mediaType: "image/png",
        source: "generated",
      },
    ],
    sessionGallery: selection.record ? [] : [
      {
        id: "g1",
        createdAt: "2026-05-27T00:00:00.000Z",
        assets: [
          {
            assetId: "a0",
            artifactId: "art0",
            storageKey: "key/0",
            mediaType: "image/png",
            source: "generated",
          },
        ],
      },
    ],
    start: vi.fn(),
    cancel: vi.fn(),
    unloadModel: vi.fn(),
    unloadModelState: { status: "idle" },
    runtimeResources: {
      memoryUsagePercent: 33,
      cpuUsagePercent: 22,
      gpuUsagePercent: 0,
    },
    qualityNote: undefined,
    validationError: undefined,
    isGenerateDisabled: false,
    isCancelDisabled: true,
    isUnloadModelDisabled: false,
    createPreviewUrl: (k: string) =>
      `/api/artifact/media/view?storageKey=${encodeURIComponent(k)}`,
    selectedModelRecordId: selection.record?.modelRecordId ?? "",
    setSelectedModelRecordId: vi.fn(),
    refreshModelInventory: vi.fn(),
    modelInventoryLoading: false,
    modelInventoryError: undefined,
    imageArtifacts: [],
    imageArtifactsLoading: false,
    imageArtifactsError: undefined,
    refreshImageArtifacts: vi.fn(),
    downloadedImageGenerationModels: [
      {
        modelRecordId: "d1",
        displayName: "D1",
        modelId: "org/d1",
        provider: "hf",
        lifecycleStatus: "downloaded",
        artifactForm: "checkpoint",
        inferenceMode: "text-to-image",
      },
    ],
    referenceOnlyImageGenerationModels: [
      {
        modelRecordId: "r1",
        displayName: "R1",
        modelId: "org/r1",
        provider: "hf",
        lifecycleStatus: "registered",
        artifactForm: "checkpoint",
        inferenceMode: "text-to-image",
      },
    ],
    selectedModelRecord: selection.record,
  }),
}));
import { ImageGenerationFeature } from "../components/ImageGenerationFeature";
describe("ImageGenerationFeature", () => {
  it("shows grouped model options and artifact-backed preview", async () => {
    secureFetchMock.mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["image"], { type: "image/png" }),
    });
    const originalCreateObjectUrl = URL.createObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:preview");
    const c = document.createElement("div");
    const root = createRoot(c);
    await act(async () => {
      root.render(<NotificationTestHarness><ImageGenerationFeature onNavigateToArtifacts={() => {}} /></NotificationTestHarness>);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(c.querySelector(".image-generation-model-caption")).toBeNull();
    expect(
      c.querySelector('optgroup[label="Downloaded image models"]'),
    ).toBeTruthy();
    expect(
      c.querySelector('optgroup[label="Saved references / download required"]'),
    ).toBeTruthy();
    expect(c.textContent).toContain("reference only");
    expect(c.textContent).toContain("Session Gallery");
    expect(secureFetchMock).toHaveBeenCalledWith(
      "/api/artifact/media/view?storageKey=key%2F1",
      expect.any(Object),
    );
    const img = c.querySelector("img") as HTMLImageElement;
    expect(img.src).toContain("blob:preview");
    expect(readNotificationMessages(c)).toContain("boom");
    expect(c.textContent).not.toContain("boom");
    await act(async () => root.unmount());
    URL.createObjectURL = originalCreateObjectUrl;
  });

  it("retains one retrieval owner and retires a failed preview when its source changes", async () => {
    const create = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const revoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const created: string[] = [];
    const retired: string[] = [];
    secureFetchMock.mockReset().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["synthetic"], { type: "image/png" }),
    });
    const c = document.createElement("div");
    const root = createRoot(c);
    const render = async (path: string) => {
      formFixture.previewKey = path;
      await act(async () => {
        root.render(<ImageGenerationFeature />);
        await Promise.resolve();
      });
    };
    try {
      Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => {
        const url = `blob:synthetic-${created.length}`;
        created.push(url);
        return url;
      } });
      Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: (url: string) => retired.push(url) });
      await render("key/1");
      const current = c.querySelector(".image-generation-current-result")!;
      const gallery = c.querySelector(".image-generation-session-gallery img")!;
      const before = current.querySelector("img")!;
      expect(secureFetchMock).toHaveBeenCalledTimes(2);
      await act(async () => { before.dispatchEvent(new Event("error")); });
      expect(current.querySelector('[role="alert"]')?.textContent).toBe("Image preview could not be loaded.");
      expect(current.querySelector("img")).toBeNull();
      expect(c.querySelector(".image-generation-session-gallery img")).toBe(gallery);
      expect(secureFetchMock).toHaveBeenCalledTimes(2);
      await render("key/2");
      const old = current.querySelector("img")!;
      await render("key/3");
      const replacement = current.querySelector("img")!;
      expect(replacement).not.toBe(old);
      await act(async () => { old.dispatchEvent(new Event("error")); });
      expect(current.querySelector('[role="alert"]')).toBeNull();
      expect(current.querySelector("img")).toBe(replacement);
      expect(c.querySelector(".image-generation-session-gallery img")).toBe(gallery);
      expect(secureFetchMock).toHaveBeenCalledTimes(4);
      expect(secureFetchMock.mock.calls.map(([url]) => url).sort()).toEqual(
        ["0", "1", "2", "3"].map(id => `/api/artifact/media/view?storageKey=key%2F${id}`),
      );
      expect(retired.sort()).toEqual([before.getAttribute("src"), old.getAttribute("src")].sort());
    } finally {
      await act(async () => root.unmount());
      formFixture.previewKey = "key/1";
      if (create) Object.defineProperty(URL, "createObjectURL", create);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (revoke) Object.defineProperty(URL, "revokeObjectURL", revoke);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
    expect(created).toHaveLength(4);
    expect(retired.sort()).toEqual(created.slice().sort());
  });

  it("uses textarea prompts, a denoise slider, and shared workflow steps", async () => {
    const c = document.createElement("div");
    const root = createRoot(c);
    await act(async () => {
      root.render(<ImageGenerationFeature />);
    });
    expect(
      (c.querySelector("#image-generation-prompt") as HTMLTextAreaElement)
        .tagName,
    ).toBe("TEXTAREA");
    expect(
      (
        c.querySelector(
          "#image-generation-negativePrompt",
        ) as HTMLTextAreaElement
      ).tagName,
    ).toBe("TEXTAREA");
    const denoise = c.querySelector(
      "#image-generation-denoise",
    ) as HTMLInputElement;
    expect(denoise.type).toBe("range");
    expect(denoise.min).toBe("0");
    expect(denoise.max).toBe("1");
    expect(c.querySelectorAll(".ui-workflow__step").length).toBeGreaterThan(4);
  });

  it.each(["downloaded", "generated", "validated", "registered"])(
    "uses the server inventory status and retains the reference warning for %s",
    async (lifecycleStatus) => {
      const reference = lifecycleStatus === "registered";
      const modelRecordId = reference ? "r1" : "d1";
      const c = document.createElement("div");
      const root = createRoot(c);
      const reads = secureFetchMock.mock.calls.length;
      selection.record = { modelRecordId, lifecycleStatus };
      try {
        await act(async () => root.render(<ImageGenerationFeature />));
        const input = c.querySelector<HTMLSelectElement>("#image-generation-model-record")!;
        expect(input.value).toBe(modelRecordId);
        const caption = c.querySelector(".image-generation-model-caption");
        expect(caption?.textContent).toBe(input.selectedOptions[0]?.textContent);
        expect(caption?.getAttribute("aria-hidden")).toBe("true");
        const notes = Array.from(c.querySelectorAll('[role="note"]'), (note) => note.textContent);
        const suffix = reference ? " (reference only; download before generating)." : ".";
        expect(notes).toContain(`The server lists this model as ${lifecycleStatus}${suffix}`);
        expect(c.textContent).not.toContain("available locally");
        expect(secureFetchMock.mock.calls).toHaveLength(reads);
      } finally {
        selection.record = undefined;
        await act(async () => root.unmount());
      }
    },
  );

  it.each([false, true])("associates every field with its label when FaceID is %s", async (faceIdEnabled) => {
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    formFixture.faceIdEnabled = faceIdEnabled;
    try {
      await act(async () => root.render(<ImageGenerationFeature />));
      const fields = [
        ["model-record", "Model (server inventory)"],
        ["runtime-mode", "Runtime mode"],
        ["latent-source", "Latent source"],
        ["face-id-enabled", "Enable FaceID (optional)"],
        ["prompt", "Prompt"],
        ["negativePrompt", "Negative Prompt (optional)"],
        ["seed", "Seed (optional)"],
        ["width", "Width"],
        ["height", "Height"],
        ["steps", "Steps"],
        ["cfg", "CFG"],
        ["sampler", "Sampler"],
        ["scheduler", "Scheduler"],
        ["numImages", "Number of Images"],
        ["denoise", "Denoise"],
        ["model", "Manual model/checkpoint"],
      ];
      if (faceIdEnabled) fields.push(
        ["faceIdArtifactId1", "Face reference image 1"],
        ["faceIdArtifactId2", "Face reference image 2 (optional)"],
        ["faceIdArtifactId3", "Face reference image 3 (optional)"],
        ["faceIdIdentityStrength", "Face identity strength"],
        ["faceIdStructureStrength", "Face structure strength"],
        ["faceIdNoise", "Face noise"],
      );
      const faceToggle = c.querySelector<HTMLInputElement>('#image-generation-face-id-enabled')!;
      const helpId = faceToggle.getAttribute("aria-describedby");
      expect(c.textContent).not.toContain("InstantID");
      if (faceIdEnabled) {
        expect(helpId).toBeTruthy();
        const help = c.querySelector(`[id="${helpId}"]`);
        expect(help?.textContent?.replace(/\s+/g, " ")).toContain(
          "If you leave the latent source empty, the default ComfyUI workflow uses the first face reference as the starting image.",
        );
        for (const index of [1, 2, 3]) {
          const choice = c.querySelector(`select[id$="-faceIdArtifactId${index}"]`)!;
          expect(choice.getAttribute("aria-describedby")).toBe(helpId);
        }
      } else {
        expect(helpId).toBeNull();
        expect(c.textContent).not.toContain("first face reference");
      }
      expect(c.querySelectorAll("input, select, textarea")).toHaveLength(fields.length);
      for (const [key, text] of fields) {
        const id = `image-generation-${key}`;
        const control = c.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`);
        expect(control?.labels?.length, id).toBe(1);
        const label = control?.labels?.[0];
        expect(label?.htmlFor).toBe(id);
        expect(label?.control === control).toBe(true);
        expect(label?.textContent?.trim()).toBe(text);
        const help = control?.parentElement?.querySelector("button.ui-glossary-hint__button");
        expect(Boolean(help), id).toBe(true);
        expect(help?.closest("label")).toBeNull();
      }
    } finally {
      try { await act(async () => root.unmount()); }
      finally { c.remove(); formFixture.faceIdEnabled = false; }
    }
  });

  it("does not import desktop/preload/ipc modules", async () => {
    const source = await readFile(
      "apps/thin-client/src/features/image-generation/components/ImageGenerationFeature.tsx",
      "utf-8",
    );
    for (const fragment of ["desktop", "preload", "ipc", "electron"])
      expect(source.includes(fragment)).toBe(false);
  });

  it("keeps thin-client image-generation sources free of duplicate implementation fragments", async () => {
    const [apiClient, hook, component, page, routes] = await Promise.all([
      readFile(
        "apps/thin-client/src/features/image-generation/api/apiImageGenerationClient.ts",
        "utf-8",
      ),
      readFile(
        "apps/thin-client/src/features/image-generation/hooks/useImageGenerationFeature.ts",
        "utf-8",
      ),
      readFile(
        "apps/thin-client/src/features/image-generation/components/ImageGenerationFeature.tsx",
        "utf-8",
      ),
      readFile("apps/thin-client/src/pages/ImageGenerationPage.tsx", "utf-8"),
      readFile("apps/thin-client/src/routes/thinClientPages.ts", "utf-8"),
    ]);

    expect(
      apiClient.match(/export function createApiImageGenerationClient/g),
    ).toHaveLength(1);
    expect(apiClient).not.toContain("export class ImageGenerationApiError");
    expect(
      hook.match(/export function useImageGenerationFeature/g),
    ).toHaveLength(1);
    expect(hook.match(/const defaultArtifactBrowserClient =/g)).toHaveLength(1);
    expect(
      component.match(/export function ImageGenerationFeature/g),
    ).toHaveLength(1);
    expect(page.match(/export function ImageGenerationPage/g)).toHaveLength(1);
    expect(routes.match(/export type ThinClientPageKey/g)).toHaveLength(1);
  });
});
