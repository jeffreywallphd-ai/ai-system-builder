import { renderToStaticMarkup } from "react-dom/server";

import { describe, expect, it } from "../../../../testing/node-test";
import { ArtifactPreviewPanel } from "../ArtifactPreviewPanel";
import {
  createMediaArtifactPreview,
  createParquetArtifactPreview,
  createTextArtifactPreview,
  createUnsupportedArtifactPreview,
} from "../artifactPreviewModel";

describe("ArtifactPreviewPanel", () => {
  it("shows guidance only for a download the host offers and keeps the preview intact", () => {
    const encode = (value: string) => new TextEncoder().encode(value);
    const samples = [
      createTextArtifactPreview({ storageKey: "file.txt" }, encode("Sample")),
      createTextArtifactPreview({ storageKey: "file.csv" }, encode('name\n"broken')),
      createTextArtifactPreview({ storageKey: "file.json" }, encode("{}")),
      createTextArtifactPreview({ storageKey: "file.json" }, encode("{")),
      createMediaArtifactPreview({ storageKey: "image.png" }, "blob:photo"),
      createMediaArtifactPreview({ storageKey: "report.pdf" }, "blob:first-page"),
      createUnsupportedArtifactPreview({ storageKey: "file.docx" }),
      createUnsupportedArtifactPreview({ storageKey: "file.bin" }),
    ];
    for (const preview of samples) {
      const desktop = renderToStaticMarkup(<ArtifactPreviewPanel preview={preview} />);
      const managed = renderToStaticMarkup(<ArtifactPreviewPanel preview={preview} downloadAvailable={false} />);
      expect(desktop).toContain("Download");
      expect(managed).not.toContain("Download");
      expect(managed).toContain(preview.title);
      expect(managed).toContain(preview.message!.split(" Download")[0]!);
    }
    const table = createParquetArtifactPreview({ storageKey: "file.parquet" }, [{ n: 5 }], 1);
    expect(renderToStaticMarkup(<ArtifactPreviewPanel preview={table} downloadAvailable={false} />))
      .toContain("Showing 1 row.");
  });

  it("shows a rasterized PDF first page without embedding active PDF content", () => {
    const html = renderToStaticMarkup(
      <ArtifactPreviewPanel
        preview={{
          status: "ready",
          title: "PDF preview",
          descriptor: {
            storageKey: "uploads/report.pdf",
            kind: "pdf",
            fileTypeLabel: "PDF",
          },
          mediaUrl: "blob:first-page-image",
        }}
      />,
    );
    expect(html).toContain("artifact-preview__pdf-page");
    expect(html).toContain("First page of uploads/report.pdf");
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("<object");
    expect(html).not.toContain("<embed");
  });
});
