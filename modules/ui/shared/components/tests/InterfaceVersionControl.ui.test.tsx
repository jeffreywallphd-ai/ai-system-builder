// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { InterfaceVersionControl, useInterfaceVersion } from "../InterfaceVersionControl";

const key = "ai-system-builder.ui.version";
let root: Root;
let host: HTMLElement;

function Header({ locked = false }: { locked?: boolean }) {
  const preference = useInterfaceVersion();
  return <InterfaceVersionControl preference={preference} locked={locked} />;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("main");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function open() {
  const button = host.querySelector("button")!;
  button.focus();
  act(() => button.click());
  return button;
}

function choose(text: string) {
  const option = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
    .find(button => button.textContent === text)!;
  option.focus();
  act(() => option.click());
  return option;
}

test("Classic is the rollout default and an explicit selection survives reopening until reset", () => {
  localStorage.setItem("other", "untouched");
  const write = vi.spyOn(Storage.prototype, "setItem");
  act(() => root.render(<Header />));
  expect(write).not.toHaveBeenCalled();
  const trigger = open();
  expect(trigger.textContent).toBe("Classic");
  expect(document.activeElement?.textContent).toBe("Classic");
  expect(choose("Redesigned").getAttribute("aria-pressed")).toBe("true");
  expect(write.mock.calls).toEqual([[key, "redesigned"]]);
  expect(trigger.textContent).toBe("Redesigned");
  act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(document.activeElement).toBe(trigger);
  expect(document.querySelector('[role="dialog"]')).toBeNull();

  act(() => root.render(<Header key="reload" />));
  expect(open().textContent).toBe("Redesigned");
  choose("Classic");
  expect(localStorage.getItem(key)).toBe("classic");
  choose("Reset version");
  expect(localStorage.getItem(key)).toBeNull();
  expect(localStorage.getItem("other")).toBe("untouched");
  expect(localStorage.length).toBe(1);
  choose("Done");
  expect(document.activeElement).toBe(host.querySelector("button"));
});

test.each(["", "DARK", "Redesigned", "<b>private-invalid-value</b>", "x".repeat(512)])(
  "invalid stored selection falls back without displaying or rewriting the raw value %#",
  value => {
    localStorage.setItem(key, value);
    act(() => root.render(<Header />));
    expect(open().textContent).toBe("Classic");
    expect(document.body.textContent).toContain("Classic is active");
    expect(document.body.textContent).not.toContain("private-invalid-value");
    expect(localStorage.getItem(key)).toBe(value);
    choose("Reset version");
    expect(localStorage.getItem(key)).toBeNull();
  },
);

test("denied storage access, writes and reset leave a usable session with no exception detail", () => {
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new Error("private-denial-detail");
  });
  act(() => root.render(<Header />));
  const trigger = open();
  expect(trigger.textContent).toBe("Classic");
  choose("Redesigned");
  expect(trigger.textContent).toBe("Redesigned");
  expect(document.querySelector('[role="status"]')?.textContent).toContain("may not be saved");
  choose("Reset version");
  expect(trigger.textContent).toBe("Classic");
  expect(document.body.textContent).not.toContain("private-denial-detail");
});

test("a failed save keeps the visible version for this session", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("write failed"); });
  act(() => root.render(<Header />));
  const trigger = open();
  choose("Redesigned");
  expect(trigger.textContent).toBe("Redesigned");
  expect(localStorage.getItem(key)).toBeNull();
  expect(document.body.textContent).toContain("may not be saved");
  choose("Classic");
  expect(trigger.textContent).toBe("Classic");
});

test("failure to remove a saved choice still restores Classic for the session", () => {
  localStorage.setItem(key, "redesigned");
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("private error"); });
  act(() => root.render(<Header />));
  const trigger = open();
  choose("Reset version");
  expect(trigger.textContent).toBe("Classic");
  expect(localStorage.getItem(key)).toBe("redesigned");
  expect(document.body.textContent).toContain("may not be saved");
  expect(document.body.textContent).not.toContain("private error");
});

test("automation suspension dismisses the display dialog without altering the choice", () => {
  act(() => root.render(<Header />));
  const trigger = open();
  act(() => root.render(<Header locked />));
  expect(trigger.disabled).toBe(true);
  expect(trigger.getAttribute("aria-label")).toContain("Finish or revoke automation");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  act(() => root.render(<Header />));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(localStorage.getItem(key)).toBeNull();
  expect(open()).toBe(trigger);
});
