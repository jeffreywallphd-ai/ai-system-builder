import { renderToStaticMarkup } from "react-dom/server";
// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import assert from "node:assert/strict";
import { act, useEffect, type ReactNode } from "react";
import {createRoot} from "react-dom/client";
import {normalizeAssetId} from "../../../../contracts/asset";

import { describe, expect, it } from "../../../../testing/node-test";
import {
  buildAssetLibraryAdvancedSections,
  formatAssetLibraryBoolean,
  formatAssetLibraryDate,
  formatAssetLibraryLabel,
  getAssetLibraryAdvancedSections,
  mapAssetDefinitionDetail,
  useAssetLibraryDefinitionBrowser,
  type AssetLibraryClient,
  type AssetLibraryDefinitionDetail,
} from "../index";
import {
  AssetLibraryDefinitionDetailView,
  AssetLibraryDetailRow,
  type AssetLibraryDefinitionDetailViewProps,
} from "../assetLibraryDetailPanels";

const baseDetail: AssetLibraryDefinitionDetail = {
  id: "builtin.document@1.0.0",
  definitionId: "builtin.document",
  version: "1.0.0",
  displayName: "Document",
  summary: "Document building block",
  assetType: "document",
  assetFamily: "resource-backed",
  lifecycleStatus: "published",
  builtIn: true,
};

const advancedDetail: AssetLibraryDefinitionDetail = {
  ...baseDetail,
  sourcePackId: "system.foundation",
  sourcePackVersion: "1.0.0",
  sourcePackDisplayName: "System Foundation",
  sourceKind: "system",
  sourceLayer: "system-default",
  trustStatus: "system-trusted",
  packCategoryId: "ui-structure",
  packCategoryDisplayName: "UI Structure",
  systemDefault: true,
  sourceBadgeLabel: "System default",
  packLabel: "System Foundation",
  categoryLabel: "UI Structure",
  overview: {
    description: "Reusable document descriptor",
    reviewStatus: "approved",
  },
  aiContextSummary: {
    purpose: "Represent document-backed assets",
    userFacingSummary: "Document asset",
    developerFacingSummary: "Maps document resources",
    capabilityCount: 1,
    limitationCount: 1,
    safetyNoteCount: 1,
  },
  configurationSummary: {
    schemaId: "document.schema",
    schemaVersion: "1",
    fieldCount: 2,
    requiredFieldCount: 1,
    strict: true,
    description: "Small configuration surface",
  },
  portsSummary: {
    totalCount: 2,
    inputCount: 1,
    outputCount: 1,
    eventCount: 0,
    controlCount: 0,
  },
  requirementsSummary: {
    totalCount: 1,
    requiredCount: 1,
    runtimeCapabilityIds: ["python-runtime"],
    hostKinds: ["desktop"],
    safetyStatuses: ["safe"],
  },
  provenanceSummary: {
    sourceKind: "system-generated",
    authorship: "human-authored",
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-02T00:00:00.000Z",
  },
  metadata: {
    safeNote: "safe nested note",
  },
};

describe("asset library shared detail panels", () => {
  it("detail rows render fallback text for missing values", () => {
    const markup = renderToStaticMarkup(<dl><AssetLibraryDetailRow label="Schema ID" value={undefined} /></dl>);

    expect(markup).toContain("Schema ID");
    expect(markup).toContain("Not specified");
  });

  it("formats labels, dates, and booleans safely", () => {
    expect(formatAssetLibraryLabel("resource-backed")).toBe("Resource Backed");
    expect(formatAssetLibraryLabel(undefined)).toBe("Not specified");
    expect(formatAssetLibraryBoolean(false)).toBe("No");
    expect(formatAssetLibraryDate("not a date")).toBeUndefined();
  });

  it("builds only available advanced sections", () => {
    expect(buildAssetLibraryAdvancedSections(baseDetail).map((section) => section.key)).toEqual([]);
    expect(getAssetLibraryAdvancedSections(advancedDetail)).toEqual([
      "aiContext",
      "configuration",
      "ports",
      "requirements",
      "packSource",
      "provenance",
      "metadata",
    ]);
    expect(buildAssetLibraryAdvancedSections(advancedDetail).map((section) => section.title)).toEqual([
      "AI-readable context",
      "Configuration",
      "Inputs and outputs",
      "Requirements",
      "Pack and source",
      "Source",
      "Details",
    ]);
  });

  it("renders advanced sections collapsed by default", () => {
    const markup = renderToStaticMarkup(
      <AssetLibraryDefinitionDetailView
        detail={advancedDetail}
        isLoading={false}
        isLoadingValidation={false}
        onLoadValidationDetails={() => undefined}
      />,
    );

    expect(markup).toContain("AI-readable context");
    expect(markup).toContain("aria-expanded=\"false\"");
    expect(markup).toContain("hidden=\"\"");
    expect(markup).not.toContain("Definition ID");
    expect(markup).not.toContain("asset-definition:");
    expect(markup).not.toContain("Review");
  });

  it("does not render fake validation success or zero issue state when validation is absent", () => {
    const markup = renderToStaticMarkup(
      <AssetLibraryDefinitionDetailView
        detail={advancedDetail}
        isLoading={false}
        isLoadingValidation={false}
        onLoadValidationDetails={() => undefined}
      />,
    );

    expect(markup).toContain("Check validation when needed.");
    expect(markup).not.toContain("Valid With Warnings");
    expect(markup).not.toContain("Issues</dt><dd>0</dd>");
  });

  it("renders the safe metadata note when metadata is present", () => {
    const markup = renderToStaticMarkup(
      <AssetLibraryDefinitionDetailView
        detail={advancedDetail}
        isLoading={false}
        isLoadingValidation={false}
        onLoadValidationDetails={() => undefined}
      />,
    );

    expect(markup).toContain("Sensitive or unsafe metadata is omitted");
    expect(markup).toContain("safe nested note");
  });

  it("does not render unsafe metadata values after shared mapping", () => {
    const detail = mapAssetDefinitionDetail({
      definition: {
        definitionId: "custom.asset",
        version: "1.0.0",
        displayName: "Custom asset",
        metadata: {
          safeNote: "visible",
          localPath: "C:\\Users\\name\\secret.txt",
          tempPath: "/tmp/private/file",
          cachePath: "/home/user/.cache/token",
          token: "Bearer abc123",
          apiKey: "apiKey=abc123",
          password: "password",
          secret: "secret",
          auth: "auth",
          encoded: "data:image/png;base64,AAAA",
          stack: "stack trace",
          command: "command",
          env: "process.env",
          rawProviderPayload: "raw provider payloads",
          bytes: "bytes",
          blobs: "blobs",
        },
      },
    });
    const markup = renderToStaticMarkup(
      <AssetLibraryDefinitionDetailView
        detail={detail}
        isLoading={false}
        isLoadingValidation={false}
        onLoadValidationDetails={() => undefined}
      />,
    );

    expect(markup).toContain("visible");
    for (const unsafe of [
      "C:\\Users\\name\\secret.txt",
      "/tmp/private/file",
      "/home/user/.cache/token",
      "Bearer abc123",
      "apiKey=abc123",
      "password",
      "secret",
      "auth",
      "data:image/png;base64",
      "stack trace",
      "command",
      "process.env",
      "raw provider payloads",
      "bytes",
      "blobs",
    ]) {
      expect(markup).not.toContain(unsafe);
    }
  });
});

type DetailProps = AssetLibraryDefinitionDetailViewProps;
type Presentation = NonNullable<DetailProps["presentation"]>;
const nativePresentation = (kind: "catalog" | "user-library" = "catalog"): Presentation => ({
  target: {kind, definitionRef: {kind: "asset-definition-version", id: normalizeAssetId(baseDetail.definitionId), version: baseDetail.version}},
  isCurrent: () => true, onReady() {},
});
const detailProps = (extra: Partial<DetailProps> = {}): DetailProps => ({
  detail: advancedDetail, isLoading: false, isLoadingValidation: false, onLoadValidationDetails() {}, ...extra,
});

async function withDetailDom(run: (view: {
  mount: (node: ReactNode) => Promise<void>;
  document: Document; container: HTMLElement; render: (props: DetailProps) => Promise<void>;
}) => Promise<void>, connected = true) {
  const dom = new JSDOM("<body></body>", {pretendToBeVisual: true});
  const globals = {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  const container: HTMLElement = dom.window.document.createElement("div");
  if (connected) dom.window.document.body.append(container);
  const root = createRoot(container);
  try {
    await run({document: dom.window.document, container,
      mount: async node => { await act(async () => root.render(node)); },
      render: async props => {await act(async () => root.render(<AssetLibraryDefinitionDetailView {...props} />));}});
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key);
    }
    dom.window.close();
  }
}

describe("manual validation focus", () => {
  for (const destination of ["resource", "no workspace"] as const) {
    it(`retires a held validation when switching to ${destination}`, async () => {
      await withDetailDom(async ({ mount }) => {
        const workspace = "workspace-alpha";
        const item = { id: "image-1", viewId: "view-1", displayName: "Image", registrationStatusLabel: "Not registered" };
        const reads: unknown[] = [];
        let unexpected = 0;
        const blocked = async (): Promise<never> => { unexpected++; throw new Error("Unexpected action"); };
        let release!: () => void;
        const held = new Promise<void>((resolve) => { release = resolve; });
        const client: AssetLibraryClient = {
          listAssetDefinitions: async () => ({ ok: true, value: { items: [baseDetail] } }),
          listAssetResourceBackedViews: async () => ({ ok: true, value: { items: [item] } }),
          readAssetDefinitionVersion: async (input, options) => {
            reads.push([input, options?.workspaceId, options?.includeValidation]);
            if (options?.includeValidation) {
              await held;
              return { ok: false, error: { code: "denied", message: "Retired refusal" } };
            }
            return { ok: true, value: baseDetail };
          },
          readAssetResourceBackedView: async (input, options) => {
            reads.push([input, options?.workspaceId]);
            return { ok: true, value: item };
          },
          readAssetDefinition: blocked,
          registerResourceBackedViewAsAsset: blocked,
          finalizeGeneratedOutputAsAsset: blocked,
          importExternalRepositoryObjectAsAsset: blocked,
          localizeExternalRepositoryObjectAsAsset: blocked,
        };
        let latest!: ReturnType<typeof useAssetLibraryDefinitionBrowser>;
        function Probe({ workspaceId }: { workspaceId?: string }) {
          const state = useAssetLibraryDefinitionBrowser(client, workspaceId);
          useEffect(() => { latest = state; }, [state]);
          return null;
        }
        await mount(<Probe workspaceId={workspace} />);
        await act(async () => { await latest.selectDefinition(baseDetail); });
        let operation!: Promise<void>;
        await act(async () => { operation = latest.loadValidationDetails(); });
        assert.equal(latest.isLoadingValidation, true);
        if (destination === "resource") {
          await act(async () => { await latest.selectResourceBackedView(item); });
        } else {
          await mount(<Probe />);
        }
        assert.equal(latest.isLoadingValidation, false);
        await act(async () => { release(); await operation; });
        assert.equal(latest.isLoadingValidation, false);
        assert.equal(latest.validationError, undefined);
        assert.equal(latest.selectedDetail, undefined);
        assert.equal(latest.selectedResourceBackedViewDetail?.viewId, destination === "resource" ? item.viewId : undefined);
        const target = { definitionId: baseDetail.definitionId, version: baseDetail.version };
        assert.deepEqual(reads, [
          [target, workspace, undefined], [target, workspace, true],
          ...(destination === "resource" ? [[{ viewId: item.viewId }, workspace]] : []),
        ]);
        assert.equal(unexpected, 0);
      });
    });
  }

  it("keeps a focused validation command reachable on immediate, refused and held replies", async () => {
    await withDetailDom(async ({ container, document, render }) => {
      container.setAttribute("role", "dialog");
      container.tabIndex = -1;
      await render(detailProps({ detail: baseDetail }));
      const button = container.querySelector<HTMLButtonElement>("button.ui-button");
      assert.ok(button);
      const scrolls: ScrollIntoViewOptions[] = [];
      button.scrollIntoView = (options) => {
        assert.equal(document.activeElement, button);
        if (typeof options === "object") scrolls.push(options);
      };
      button.focus();
      await render(detailProps());
      assert.equal(document.activeElement, button);
      assert.deepEqual(scrolls, [{ block: "nearest", inline: "nearest" }]);

      await render(detailProps({ isLoadingValidation: true }));
      assert.equal(button.disabled, true);
      assert.equal(document.activeElement, container);
      await render(detailProps({ validationError: "Validation is unavailable." }));
      assert.equal(button.disabled, false);
      assert.equal(document.activeElement, button);
      assert.equal(scrolls.length, 2);
      assert.equal(container.querySelector('[role="alert"]')?.textContent, "Validation is unavailable.");

      await render(detailProps({ isLoadingValidation: true }));
      const other = container.querySelector<HTMLButtonElement>(".asset-library-advanced-panel button[aria-expanded]");
      assert.ok(other);
      other.focus();
      await render(detailProps());
      assert.equal(document.activeElement, other);
      assert.equal(scrolls.length, 2);

      button.focus();
      await render(detailProps({ isLoadingValidation: true }));
      await render(detailProps({ detail: { ...baseDetail, id: "other@1.0.0", definitionId: "other" } }));
      assert.equal(document.activeElement, container);
      assert.equal(scrolls.length, 2);
    });
  });
});

describe("original native asset detail presentation", () => {
  it("mounts actual Catalog and User Library details without previews or validation actions", async () => {
    for (const kind of ["catalog", "user-library"] as const) await withDetailDom(async ({container, render}) => {
      let validation = 0; const ready: HTMLElement[] = [], presentation = {...nativePresentation(kind), onReady: (element: HTMLElement) => ready.push(element)};
      await render(detailProps({presentation, onLoadValidationDetails() {validation++;}}));
      assert.equal(ready.length, 1); assert.equal(ready[0].isConnected, true);
      assert.equal(ready[0], container.querySelector('section[aria-label="Selected asset details"]'));
      for (const text of ["Document", "Document building block", "v1.0.0", "System Foundation", "document.schema", "safe nested note"])
        assert.ok(ready[0].textContent?.includes(text), text);
      assert.ok(ready[0].textContent?.includes("Read-only saved asset details."));
      assert.ok(ready[0].textContent?.includes("Validation has not been checked for this view."));
      assert.equal(container.querySelector(".foundation-preview,form,input,select,textarea,iframe,script,img"), null);
      assert.equal([...container.querySelectorAll("button")].some(button => button.textContent?.includes("Check validation")), false);
      await act(async () => {
        for (const button of container.querySelectorAll<HTMLButtonElement>('button[aria-controls]')) button.click();
      });
      assert.equal(validation, 0); assert.equal(ready.length, 1, "expanding details does not repeat native readiness");
    });
  });

  it("preserves original manual preview, validation action and advanced-detail controls", async () => {
    await withDetailDom(async ({container, render}) => {
      let validation = 0;
      await render(detailProps({onLoadValidationDetails() {validation++;}}));
      assert.ok(container.querySelector(".foundation-preview"));
      const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent === "Check validation details");
      assert.ok(button); await act(async () => button.click()); assert.equal(validation, 1);
      const advanced = container.querySelector<HTMLButtonElement>('.asset-library-detail__advanced button.ui-panel__toggle'); assert.ok(advanced);
      assert.equal(advanced.getAttribute("aria-expanded"), "false");
      await act(async () => advanced.click()); assert.equal(advanced.getAttribute("aria-expanded"), "true");
      assert.equal(container.textContent?.includes("Read-only saved asset details."), false);
    });
  });

  it("does not mount the real Foundation form preview during hidden preparation", async () => {
    await withDetailDom(async ({container, render}) => {
      const definitionId = "builtin.form.form", version = "3.0.0";
      const detail = {...advancedDetail, id: `${definitionId}@${version}`, definitionId, version, displayName: "Saved form asset"};
      await render(detailProps({detail}));
      assert.ok(container.querySelector(".foundation-preview form"), "the original manual consumer mounts an actual form preview");
      let ready = 0;
      await render(detailProps({detail, presentation: {target: {kind: "catalog", definitionRef: {
        kind: "asset-definition-version", id: normalizeAssetId(definitionId), version}}, isCurrent: () => true, onReady() {ready++;}}}));
      assert.equal(ready, 1); assert.equal(container.querySelector(".foundation-preview,form,input,textarea,select"), null);
      assert.equal(container.querySelector("h2")?.textContent, "Saved form asset");
    });
  });

  it("cannot report readiness for missing, loading, errored, foreign or stale details", async () => {
    await withDetailDom(async ({container, render}) => {
      let ready = 0; const presentation = {...nativePresentation(), onReady() {ready++;}};
      const variants: Partial<DetailProps>[] = [{detail: undefined}, {isLoading: true}, {isLoadingValidation: true},
        {error: "Unavailable"}, {validationError: "Unavailable"}, {detail: {...advancedDetail, definitionId: "foreign"}},
        {detail: {...advancedDetail, version: "2.0.0"}}, {detail: {...advancedDetail, definitionRef: {kind: "asset-definition-version", id: normalizeAssetId("foreign"), version: "1.0.0"}}},
        {detail: {...advancedDetail, definitionRef: {kind: "asset-instance", id: advancedDetail.definitionId} as never}}];
      for (const variant of variants) {
        await render(detailProps({presentation, ...variant}));
        assert.equal(ready, 0); assert.equal(container.childElementCount, 0);
      }
    });
  });

  it("requires connected actual contents before declaring native readiness", async () => {
    await withDetailDom(async ({document, container, render}) => {
      const ready: HTMLElement[] = [], presentation = {...nativePresentation(), onReady: (element: HTMLElement) => ready.push(element)};
      await render(detailProps({presentation}));
      assert.ok(container.querySelector("h2")); assert.equal(container.isConnected, false); assert.equal(ready.length, 0);
      document.body.append(container);
      await render(detailProps({presentation: {...presentation}}));
      assert.equal(ready.length, 1); assert.equal(ready[0].isConnected, true);
    }, false);
  });

  it("denies retired, throwing or asynchronous current guards and contains observer failures", async () => {
    await withDetailDom(async ({container, render}) => {
      let ready = 0;
      const guards: (() => boolean)[] = [() => false, () => {throw new Error("private");}, (() => Promise.resolve(true)) as never,
        (() => Promise.reject(new Error("private guard rejection"))) as never];
      for (const isCurrent of guards) await render(detailProps({presentation: {...nativePresentation(), isCurrent, onReady() {ready++;}}}));
      assert.equal(ready, 0);
      await render(detailProps({presentation: {...nativePresentation(), onReady() {throw new Error("private observer");}}}));
      assert.ok(container.querySelector("h2")); assert.equal(container.textContent?.includes("private observer"), false);
      let observed = 0;
      await render(detailProps({presentation: {...nativePresentation(), onReady() {
        observed++; return Promise.reject(new Error("private observer rejection"));
      }}}));
      await new Promise<void>(resolve => setImmediate(resolve));
      assert.equal(observed, 1); assert.equal(container.textContent?.includes("private observer rejection"), false);
    });
  });

  it("does not invoke arbitrary thenables returned by readiness callbacks", async () => {
    await withDetailDom(async ({container, render}) => {
      let active = 0, ready = 0;
      const thenable = Object.defineProperty({}, "then", {get() {active++; throw new Error("private thenable");}});
      await render(detailProps({presentation: {...nativePresentation(), isCurrent: (() => thenable) as never, onReady() {ready++;}}}));
      assert.equal(ready, 0); assert.equal(active, 0);
      await render(detailProps({presentation: {...nativePresentation(), onReady() {ready++; return thenable;}}}));
      assert.equal(ready, 1); assert.equal(active, 0); assert.ok(container.querySelector("h2"));
    });
  });

  it("captures saved values and refuses target or callback replacement during the final current check", async () => {
    await withDetailDom(async ({container, render}) => {
      const detail = structuredClone(advancedDetail); let ready = 0;
      await render(detailProps({detail, presentation: {...nativePresentation(), isCurrent() {
        Object.assign(detail, {displayName: "Changed borrowed value"}); return true;
      }, onReady() {ready++;}}}));
      assert.equal(ready, 1); assert.equal(container.querySelector("h2")?.textContent, "Document");
      assert.equal(container.textContent?.includes("Changed borrowed value"), false);
      for (const change of ["target", "current", "observer"] as const) {
        let original = 0, replacement = 0; const presentation = nativePresentation();
        Object.assign(presentation, {onReady() {original++;}, isCurrent() {
          if (change === "target") Object.assign(presentation.target.definitionRef, {version: "9.0.0"});
          else if (change === "current") Object.assign(presentation, {isCurrent: () => true});
          else Object.assign(presentation, {onReady() {replacement++;}});
          return true;
        }});
        await render(detailProps({presentation})); assert.equal(original, 0, change); assert.equal(replacement, 0, change);
      }
    });
  });
});
