import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "../../../../testing/node-test";

describe("page dashboard layout", () => {
  it("keeps page summaries in the right header column", () => {
    const styles = readFileSync(
      resolve(
        process.cwd(),
        "modules/ui/shared/styles/components/page-dashboard.css",
      ),
      "utf8",
    );

    expect(styles).toMatch(
      /\.page-dashboard-header\s*\{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(31rem, 44rem\);/s,
    );
    expect(styles).toMatch(
      /\.page-dashboard__grid\s*\{[^}]*grid-template-columns: repeat\([^;]*var\(--page-dashboard-card-inline-size\)[^;]*;[^}]*justify-content: end;/s,
    );
    expect(styles).toMatch(
      /\.page-dashboard__metric\s*\{[^}]*inline-size: var\(--page-dashboard-card-inline-size\);[^}]*block-size: 6rem;/s,
    );
    expect(styles).toMatch(
      /\.page-dashboard__metric dd\s*\{[^}]*font-size: 1\.6rem;/s,
    );
    expect(styles).toMatch(
      /\.page-dashboard-header__summary \.page-dashboard\s*\{[^}]*inline-size: 100%;[^}]*margin: 0;/s,
    );
    expect(styles).toMatch(
      /\.page-dashboard--large\s*\{[^}]*inline-size: 100%;/s,
    );
    expect(styles).toMatch(
      /\.page-dashboard--large \.page-dashboard__grid\s*\{[^}]*grid-template-columns: repeat\([^;]*2,[^;]*var\(--page-dashboard-card-inline-size\)[^;]*;/s,
    );
    expect(styles).toMatch(
      /@media \(max-width: 56rem\)[\s\S]*\.page-dashboard\s*\{[^}]*display: none;[\s\S]*\.page-dashboard-header\s*\{[^}]*grid-template-columns: 1fr;/,
    );
  });

  it("limits Home art to the six local decorative assets and preserves summary content", () => {
    const ui = resolve(process.cwd(), "modules/ui/shared");
    const styles = readFileSync(resolve(ui, "styles/components/home.css"), "utf8");
    const files = {
      "home-blueprint.webp": "dbd96d2b85f9eb231b1c2996d5471e1c3093e1f80448ada91bca1b2221f6f89e",
      "home-coil.webp": "73742910af5bbb8d10ebe0df90b05c6ba5c287fa27937175adcdc7ce612a91d2",
      "home-layers.webp": "721312034274e8bc683ab7d7796f9cdc1cc9000172be4f868048a980c623c917",
      "home-studio.webp": "ceb192c632af21af65445771963fd16d07ca1332cce274ba0b09a19104d22838",
      "home-violet.webp": "25d3592cb4f8a695c41a20b0b0720406167e27058a9ab3a29b92e6958f418048",
      "home-wave.webp": "b1f5edafa2859aa598ba91ef86ffa0948c1502eb2693f118ec6b264f75c9eb08",
    };
    const urls = [...styles.matchAll(/url\("([^"]+)"\)/g)].map(match => match[1]);
    expect(urls.sort()).toEqual(Object.keys(files).map(name => `../../assets/illustrations/${name}`).sort());
    for (const [name, hash] of Object.entries(files)) {
      const image = readFileSync(resolve(ui, "assets/illustrations", name));
      expect(image.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(image.subarray(8, 12).toString("ascii")).toBe("WEBP");
      expect(createHash("sha256").update(image).digest("hex")).toBe(hash);
    }
    expect(styles).toMatch(/@media \(forced-colors: none\)[\s\S]*\.ui-shell\[data-ui-theme\].*\.home-area-card.*::before\s*\{[^}]*content: "";[^}]*var\(--home-art\)/);
    expect(styles).toMatch(/\.ui-shell\[data-ui-theme\] \.home-page \.page-dashboard\s*\{[^}]*display: block;/);
  });
});
