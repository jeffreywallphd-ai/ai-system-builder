// @vitest-environment jsdom
import { act, useContext } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { InterfaceVersionContext, InterfaceVersionControl, useInterfaceVersion } from "../InterfaceVersionControl";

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

test("a surface outside the shell retains Classic without reading a stored preference", () => {
  localStorage.setItem(key, "redesigned");
  const read = vi.spyOn(Storage.prototype, "getItem");
  function IsolatedSurface() {
    return <span>{useContext(InterfaceVersionContext)}</span>;
  }
  act(() => root.render(<IsolatedSurface />));
  expect(host.textContent).toBe("classic");
  expect(read).not.toHaveBeenCalledWith(key);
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

const appearanceKey = "ai-system-builder.ui.appearance";
const appearanceChoices = () => document.querySelector('[role="group"][aria-label="Appearance"]');

test("only the Redesigned chooser offers Light and Dark, independent of the stored version", () => {
  const write = vi.spyOn(Storage.prototype, "setItem");
  act(() => root.render(<Header />));
  open();
  expect(appearanceChoices()).toBeNull();
  choose("Redesigned");
  const group = appearanceChoices()!;
  expect(Array.from(group.querySelectorAll("button"), option => option.textContent)).toEqual(["Light", "Dark"]);
  expect(group.querySelector('[aria-pressed="true"]')?.textContent).toBe("Dark");
  expect(localStorage.getItem(appearanceKey)).toBeNull();
  expect(choose("Light").getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector('[role="dialog"]')?.classList.contains("ui-version-dialog--light")).toBe(true);
  expect(write.mock.calls).toEqual([[key, "redesigned"], [appearanceKey, "light"]]);
  choose("Reset version");
  expect(appearanceChoices()).toBeNull();
  expect(localStorage.getItem(appearanceKey)).toBe("light");
  choose("Redesigned");
  choose("Done");

  act(() => root.render(<Header key="reload" />));
  expect(open().textContent).toBe("Redesigned");
  expect(appearanceChoices()?.querySelector('[aria-pressed="true"]')?.textContent).toBe("Light");
  choose("Reset");
  expect(localStorage.getItem(appearanceKey)).toBeNull();
  expect(localStorage.getItem(key)).toBe("redesigned");
  expect(appearanceChoices()?.querySelector('[aria-pressed="true"]')?.textContent).toBe("Dark");
  choose("Dark");
  expect(localStorage.getItem(appearanceKey)).toBe("dark");
});

test.each(["system", "auto", "Light", "classic", "", "<private-value>", "y".repeat(1024)])(
  "an invalid appearance never changes the version or enters the rendered output %#", value => {
    localStorage.setItem(key, "redesigned");
    localStorage.setItem(appearanceKey, value);
    const write = vi.spyOn(Storage.prototype, "setItem");
    act(() => root.render(<Header />));
    expect(open().textContent).toBe("Redesigned");
    expect(appearanceChoices()?.querySelector('[aria-pressed="true"]')?.textContent).toBe("Dark");
    expect(document.body.textContent).toContain("Dark is active");
    expect(document.body.innerHTML).not.toContain("private-value");
    expect(write).not.toHaveBeenCalled();
    choose("Light");
    expect(localStorage.getItem(appearanceKey)).toBe("light");
    expect(write.mock.calls).toEqual([[appearanceKey, "light"]]);
  },
);

test("appearance read, save and reset failures remain local without disclosing details", () => {
  localStorage.setItem(key, "redesigned");
  const get = Storage.prototype.getItem;
  const reject = () => { throw new Error("private detail"); };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, name) {
    return name === appearanceKey ? reject() : get.call(this, name);
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(reject);
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(reject);
  act(() => root.render(<Header />));
  expect(open().textContent).toBe("Redesigned");
  expect(appearanceChoices()?.querySelector('[aria-pressed="true"]')?.textContent).toBe("Dark");
  expect(choose("Light").getAttribute("aria-pressed")).toBe("true");
  expect(document.body.textContent).toContain("appearance may not be saved");
  choose("Reset");
  expect(appearanceChoices()?.querySelector('[aria-pressed="true"]')?.textContent).toBe("Dark");
  expect(document.body.textContent).not.toContain("private detail");
  expect(localStorage.getItem(key)).toBe("redesigned");
});
