import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { ImageGenerationResults } from "../components/ImageGenerationResults";

describe("ImageGenerationResults", () => {
  it("renders finalized preview and no deferred text", async () => {
    const c = document.createElement("div");
    const root = createRoot(c);
    await act(async () => {
      root.render(<ImageGenerationResults status="succeeded" outputs={[{ fileName: "tmp.png" }]} finalizedAssets={[{ assetId: "a1", artifactId: "generated/images/a1/x.png", previewUrl: "blob:x", previewStatus: "ready" }]} />);
    });
    expect(c.textContent).not.toContain("Preview retrieval is deferred");
    expect(c.querySelector("img")?.getAttribute("src")).toBe("blob:x");
  expect(c.querySelector("img")?.getAttribute("style")).toContain("max-width: 100%");
  await act(async () => root.unmount());
  });

  it("renders previous generations in a maximizable session gallery", async () => {
    const c = document.createElement("div");
    document.body.append(c);
    const root = createRoot(c);
    try {
      await act(async () => root.render(
        <ImageGenerationResults
          status="succeeded"
          outputs={[]}
          finalizedAssets={[{ assetId: "current", artifactId: "artifact-current", previewUrl: "blob:current", previewStatus: "ready" }]}
          sessionGallery={[{ id: "g1", createdAt: "2026-05-27T00:00:00.000Z", assets: [{ assetId: "previous", artifactId: "artifact-previous", previewUrl: "blob:previous", previewStatus: "ready" }] }]}
        />,
      ));
      expect(c.textContent).toContain("Session Gallery");
      const buttons = c.querySelectorAll<HTMLButtonElement>(".image-generation-result-card__preview");
      expect(buttons).toHaveLength(2);
      for (const [index, command] of [[1, "Escape"], [0, "close"], [1, "backdrop"]] as const) {
        const trigger = buttons[index]!;
        trigger.focus();
        await act(async () => trigger.click());
        const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
        expect(dialog.getAttribute("aria-modal")).toBe("true");
        expect(dialog.querySelector("img")?.getAttribute("src")).toBe(index === 1 ? "blob:previous" : "blob:current");
        expect(dialog.contains(document.activeElement)).toBe(true);
        for (const shiftKey of [false, true]) {
          const tab = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
          document.activeElement?.dispatchEvent(tab);
          expect(tab.defaultPrevented).toBe(true);
          expect(dialog.contains(document.activeElement)).toBe(true);
        }
        await act(async () => {
          if (command === "Escape") {
            document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: command, bubbles: true, cancelable: true }));
          } else if (command === "backdrop") {
            dialog.parentElement!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
          } else {
            dialog.querySelector<HTMLButtonElement>('[aria-label="Close preview"]')!.click();
          }
        });
        expect(document.body.querySelector('[role="dialog"]')).toBeNull();
        expect(document.activeElement).toBe(trigger);
      }
    } finally {
      await act(async () => root.unmount());
      c.remove();
    }
  });

  it("closes an enlarged result on replacement and keeps keyboard access to the new image", async () => {
    const c = document.createElement("div");
    document.body.append(c);
    const root = createRoot(c);
    const render = (url: string) => act(async () => root.render(
      <ImageGenerationResults status="succeeded" outputs={[]} finalizedAssets={[
        { assetId: "same", artifactId: "same-artifact", previewUrl: url, previewStatus: "ready" },
      ]} />,
    ));
    try {
      await render("blob:before");
      const trigger = c.querySelector<HTMLButtonElement>(".image-generation-result-card__preview")!;
      const old = trigger.querySelector("img")!;
      trigger.focus();
      await act(async () => trigger.click());
      expect(document.body.querySelector('[role="dialog"] img')?.getAttribute("src")).toBe("blob:before");
      await render("blob:after");
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(trigger);
      await act(async () => { old.dispatchEvent(new Event("error")); });
      expect(trigger.querySelector("img")?.getAttribute("src")).toBe("blob:after");
      await act(async () => trigger.click());
      expect(document.body.querySelector('[role="dialog"] img')?.getAttribute("src")).toBe("blob:after");
    } finally {
      await act(async () => root.unmount());
      c.remove();
    }
  });

  it.each(["thumbnail", "open", "elsewhere"])(
    "preserves the right focus after thumbnail failure with focus on %s",
    async mode => {
      const c = document.createElement("div");
      document.body.append(c);
      const root = createRoot(c);
      const render = (url: string) => act(async () => root.render(
        <ImageGenerationResults status="succeeded" outputs={[]} finalizedAssets={[
          { assetId: "primary", artifactId: "record-a", previewUrl: url, previewStatus: "ready" },
          { assetId: "other", artifactId: "record-b", previewUrl: "blob:other", previewStatus: "ready" },
        ]} />,
      ));
      try {
        await render("blob:primary");
        const [first, other] = Array.from(c.querySelectorAll<HTMLButtonElement>(".image-generation-result-card__preview"));
        const initial = first!.querySelector("img")!;
        first!.focus();
        if (mode === "open") {
          await act(async () => first!.click());
          expect(document.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(true);
        } else if (mode === "elsewhere") {
          other!.focus();
        }
        await act(async () => { initial.dispatchEvent(new Event("error")); });
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        const alert = c.querySelector('[role="alert"]')!;
        expect(alert.textContent).toBe("Image preview could not be loaded.");
        expect(document.activeElement).toBe(mode === "elsewhere" ? other : alert);
        expect(c.textContent).toContain("Artifact ID: record-a");
        await render("blob:replacement");
        expect(c.querySelector('[role="alert"]')).toBeNull();
        expect(document.activeElement).toBe(mode === "elsewhere" ? other : c.querySelector(".image-generation-result-card__preview"));
      } finally {
        await act(async () => root.unmount());
        c.remove();
      }
    },
  );

  it("keeps the original thumbnail when only the enlarged image fails", async () => {
    const c = document.createElement("div");
    document.body.append(c);
    const root = createRoot(c);
    try {
      await act(async () => root.render(
        <ImageGenerationResults status="succeeded" outputs={[]} finalizedAssets={[
          { assetId: "primary", artifactId: "record-a", previewUrl: "blob:primary", previewStatus: "ready" },
        ]} />,
      ));
      const trigger = c.querySelector<HTMLButtonElement>(".image-generation-result-card__preview")!;
      trigger.focus();
      await act(async () => trigger.click());
      const dialog = document.querySelector('[role="dialog"]')!;
      await act(async () => { dialog.querySelector("img")!.dispatchEvent(new Event("error")); });
      expect(dialog.querySelector('[role="alert"]')?.textContent).toBe("Image preview could not be loaded.");
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(c.querySelector('[role="alert"]')).toBeNull();
      expect(trigger.querySelector("img")?.getAttribute("src")).toBe("blob:primary");
      await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Close preview"]')!.click());
      expect(document.activeElement).toBe(trigger);
    } finally {
      await act(async () => root.unmount());
      c.remove();
    }
  });

  it("keeps a decode error local to one image and ignores a late failure after replacement", async () => {
    const c = document.createElement("div");
    const root = createRoot(c);
    const render = (url: string) => act(async () => root.render(
      <ImageGenerationResults
        status="succeeded"
        outputs={[]}
        finalizedAssets={[
          { assetId: "primary", artifactId: "record-a", previewUrl: url, previewStatus: "ready" },
          { assetId: "other", artifactId: "record-b", previewUrl: "blob:other", previewStatus: "ready" },
        ]}
      />,
    ));
    try {
      await render("blob:corrupt");
      const unavailable = c.querySelector("img")!;
      await act(async () => { unavailable.dispatchEvent(new Event("error")); });
      expect(c.querySelector('[role="alert"]')?.textContent).toBe("Image preview could not be loaded.");
      expect(c.querySelectorAll(".image-generation-result-card__preview")).toHaveLength(1);
      expect(c.querySelector("img")?.getAttribute("src")).toBe("blob:other");
      expect(c.textContent).toContain("Artifact ID: record-a");
      await render("blob:late");
      const late = c.querySelector("img")!;
      await render("blob:next");
      await act(async () => { late.dispatchEvent(new Event("error")); });
      expect(c.querySelector('[role="alert"]')).toBeNull();
      expect(c.querySelector("img")?.getAttribute("src")).toBe("blob:next");
      expect(c.querySelectorAll(".image-generation-result-card__preview")).toHaveLength(2);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("shows pending and failure messaging", async () => {
    const c = document.createElement("div");
    const root = createRoot(c);
    await act(async () => {
      root.render(<ImageGenerationResults status="finalizing" error={undefined} outputs={[]} finalizedAssets={[]} />);
    });
    expect(c.textContent).toContain("Finalizing generated images");
    await act(async () => {
      root.render(<ImageGenerationResults status="failed" error="finalize failed" outputs={[]} finalizedAssets={[]} />);
    });
    expect(c.textContent).toContain("finalize failed");
    await act(async () => root.unmount());
  });
});


it("applies requested preview dimensions", async () => {
  const c = document.createElement("div");
  const root = createRoot(c);
  await act(async () => {
    root.render(<ImageGenerationResults status="succeeded" outputs={[]} finalizedAssets={[{ assetId: "a1", artifactId: "generated/images/a1/x.png", previewUrl: "blob:x", previewStatus: "ready" }]} previewWidth={640} previewHeight={384} />);
  });
  expect(c.querySelector("img")?.getAttribute("style")).toContain("width: 640px");
  expect(c.querySelector("img")?.getAttribute("style")).toContain("height: 384px");
  await act(async () => root.unmount());
});
