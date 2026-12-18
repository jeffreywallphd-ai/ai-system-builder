// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotificationBell, NotificationViewport } from "../NotificationCenter";
import { NotificationProvider, useNotificationCenter } from "../NotificationProvider";

let root: Root;
let view: HTMLDivElement;
const publish = () => view.querySelector<HTMLButtonElement>("#publish-fixture-notification")!;
const bell = () => view.querySelector<HTMLButtonElement>("#application-notification-bell")!;
const toastDismiss = () => view.querySelector<HTMLButtonElement>('.ui-notification__toast [aria-label="Dismiss notification"]')!;

function Fixture({ theme }: { readonly theme?: "light" | "dark" }) {
  const notifications = useNotificationCenter();
  return <>
    <button id="publish-fixture-notification" type="button" onClick={() => notifications.publish({ message: "Sample saved.", tone: "success" })}>Publish</button>
    <button id="open-fixture-panel" type="button" onClick={() => notifications.setPanelOpen(true)}>Open panel</button>
    <button id="switch-fixture-workspace" type="button" onClick={() => notifications.setActiveWorkspaceId("other-workspace")}>Switch workspace</button>
    <main className="ui-shell" data-ui-theme={theme}>
      <header className="ui-shell__header"><NotificationBell /></header>
      <div className="ui-shell__main"><NotificationViewport /></div>
    </main>
  </>;
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  view = document.body.appendChild(document.createElement("div"));
  root = createRoot(view);
  await act(async () => root.render(<NotificationProvider><Fixture /></NotificationProvider>));
  await act(async () => publish().click());
});

afterEach(async () => {
  await act(async () => root.unmount());
  view.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("notification dismissal focus", () => {
  it.each([false, true])("returns focus from a dismissed toast to the notification button when panel open is %s", async (panelOpen) => {
    if (panelOpen) await act(async () => bell().click());
    const dismiss = toastDismiss();
    dismiss.focus();
    expect(document.activeElement).toBe(dismiss);
    await act(async () => dismiss.click());
    expect(dismiss.isConnected).toBe(false);
    expect(bell().getAttribute("aria-expanded")).toBe(String(panelOpen));
    expect(document.activeElement).toBe(bell());
  });

  it("keeps focus inside the open panel after dismissing a focused item", async () => {
    await act(async () => bell().click());
    const panel = view.querySelector<HTMLElement>('[role="dialog"]')!;
    const dismiss = panel.querySelector<HTMLButtonElement>('[aria-label="Dismiss notification"]')!;
    const close = panel.querySelector<HTMLButtonElement>('[aria-label="Close notifications"]')!;
    dismiss.focus();
    expect(document.activeElement).toBe(dismiss);
    await act(async () => dismiss.click());
    expect(dismiss.isConnected).toBe(false);
    expect(bell().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(close);
  });

  it.each(["mousedown", "touchstart"])("keeps another control focused when %s closes the panel", async (eventType) => {
    await act(async () => bell().click());
    const outside = publish();
    outside.focus();
    expect(bell().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(outside);

    await act(async () => outside.dispatchEvent(new Event(eventType, { bubbles: true })));

    expect(view.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(outside);
  });

  it.each(["Escape", "Close", "workspace change"])("returns focus on %s after a batched close and reopen", async (action) => {
    await act(async () => bell().click());
    const panel = view.querySelector<HTMLElement>('[role="dialog"]')!;
    const reopen = view.querySelector<HTMLButtonElement>("#open-fixture-panel")!;
    const outside = publish();
    outside.focus();
    await act(async () => {
      outside.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      reopen.click();
    });

    expect(view.querySelector('[role="dialog"]')).toBe(panel);
    expect(document.activeElement).toBe(outside);
    await act(async () => {
      if (action === "Escape") {
        outside.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      } else if (action === "Close") {
        panel.querySelector<HTMLButtonElement>('[aria-label="Close notifications"]')!.click();
      } else {
        view.querySelector<HTMLButtonElement>("#switch-fixture-workspace")!.click();
      }
    });

    expect(view.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(bell());
  });

  it("preserves another control's focus during an unfocused dismissal", async () => {
    const dismiss = toastDismiss();
    publish().focus();
    await act(async () => dismiss.click());
    expect(dismiss.isConnected).toBe(false);
    expect(document.activeElement).toBe(publish());
  });
});

it("allows toast text to shrink and wrap while preserving the dismiss button size", () => {
  const sheet = document.createElement("style");
  sheet.textContent = readFileSync("modules/ui/shared/styles/components/notifications.css", "utf8");
  document.head.appendChild(sheet);
  try {
    const copy = view.querySelector<HTMLElement>(".ui-notification__toast > div")!;
    const copyStyle = getComputedStyle(copy);
    expect(Number.parseFloat(copyStyle.getPropertyValue("min-inline-size"))).toBe(0);
    expect(copyStyle.getPropertyValue("overflow-wrap")).toBe("anywhere");
    expect(getComputedStyle(toastDismiss()).flexShrink).toBe("0");
  } finally {
    sheet.remove();
  }
});

it("keeps live toast text while the narrow open panel owns the visible controls", async () => {
  await act(async () => bell().click());
  const panel = view.querySelector<HTMLElement>(".ui-notification__panel")!;
  const toasts = view.querySelector<HTMLElement>(".ui-notification__panel + .ui-notification__toasts")!;
  expect(panel.textContent).toContain("Sample saved.");
  expect(toasts.getAttribute("aria-live")).toBe("polite");
  expect(toasts.querySelector('[role="status"]')?.textContent).toContain("Sample saved.");
  expect(document.activeElement).toBe(panel.querySelector('[aria-label="Close notifications"]'));

  const sheet = document.createElement("style");
  sheet.textContent = readFileSync("modules/ui/shared/styles/components/notifications.css", "utf8");
  document.head.appendChild(sheet);
  try {
    const media = Array.from(sheet.sheet!.cssRules)
      .filter((rule): rule is CSSMediaRule => rule.type === CSSRule.MEDIA_RULE);
    const narrow = media.find(rule => rule.media.mediaText === "(max-width: 54rem)");
    expect(narrow).toBeDefined();
    const rules = Array.from(narrow!.cssRules).filter((rule): rule is CSSStyleRule => rule.type === CSSRule.STYLE_RULE);
    const adjacent = ".ui-notification__panel + .ui-notification__toasts";
    expect(rules.find(rule => rule.selectorText === adjacent + ":not(:focus-within)")?.style.getPropertyValue("clip-path")).toBe("inset(50%)");
    const otherToast = adjacent + " .ui-notification__toast:not(:focus-within)";
    expect(rules.find(rule => rule.selectorText === otherToast + " .ui-notification__icon-button")?.style.display).toBe("none");
    expect(rules.find(rule => rule.selectorText === adjacent + ":focus-within")?.style.getPropertyValue("inset-block-end")).toBe("var(--space-sm)");
    expect(rules.find(rule => rule.selectorText === adjacent + " .ui-notification__toast:focus-within")?.style.overflow).toBe("auto");
  } finally {
    sheet.remove();
  }
});

it("leaves notification badge and action colors to the shared forced palette", () => {
  const sheet = document.createElement("style");
  sheet.textContent = readFileSync("modules/ui/shared/styles/components/notifications.css", "utf8");
  document.head.appendChild(sheet);
  try {
    const badge = ".ui-shell[data-ui-theme] .ui-notification__badge";
    const action = ".ui-shell[data-ui-theme] .ui-notification__panel-actions .ui-button";
    const colors = (rules: CSSRuleList) => Array.from(rules)
      .filter((rule): rule is CSSStyleRule => rule.type === CSSRule.STYLE_RULE)
      .filter(rule => rule.selectorText === badge || rule.selectorText.startsWith(action))
      .filter(rule => ["color", "background", "border-color", "opacity", "outline"]
        .some(prop => rule.style.getPropertyValue(prop) !== ""))
      .map(rule => rule.selectorText);
    const all = sheet.sheet!.cssRules;
    expect(colors(all)).toEqual([]);
    const ordinary = Array.from(all)
      .filter((rule): rule is CSSMediaRule => rule.type === CSSRule.MEDIA_RULE)
      .filter(rule => rule.media.mediaText === "(forced-colors: none)")
      .flatMap(rule => colors(rule.cssRules));
    expect(ordinary).toEqual(expect.arrayContaining([
      badge, action, action + ":disabled", action + ":enabled:hover", action + ":focus-visible",
    ]));
  } finally {
    sheet.remove();
  }
});

it("keeps one live region, focused controls and the same activity while changing appearance", async () => {
  const sheet = document.createElement("style");
  sheet.textContent = readFileSync("modules/ui/shared/styles/components/notifications.css", "utf8");
  document.head.appendChild(sheet);
  try {
    await act(async () => bell().click());
    const close = view.querySelector<HTMLButtonElement>('[aria-label="Close notifications"]')!;
    const panel = view.querySelector<HTMLElement>(".ui-notification__panel")!;
    const item = panel.querySelector<HTMLElement>("li")!;
    const toast = view.querySelector<HTMLElement>('[role="status"]')!;
    for (const theme of ["light", "dark", undefined] as const) {
      await act(async () => root.render(<NotificationProvider><Fixture theme={theme} /></NotificationProvider>));
      expect(view.querySelector(".ui-notification__panel")).toBe(panel);
      expect(view.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
      expect(view.querySelector('[role="status"]')).toBe(toast);
      expect(document.activeElement).toBe(close);
      expect(panel.querySelector("li")).toBe(item);
      expect(getComputedStyle(panel).getPropertyValue("overflow-wrap")).toBe(theme ? "anywhere" : "");
      expect(bell().getAttribute("aria-expanded")).toBe("true");
    }
    await act(async () => close.click());
    expect(document.activeElement).toBe(bell());
  } finally {
    sheet.remove();
  }
});
