// @vitest-environment jsdom
import {act, useState} from "react";
import {createRoot, type Root} from "react-dom/client";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {randomUUID} from "node:crypto";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_USER_INPUT_VERSION, type HeadlessHostIncarnationId, type HeadlessUserInputQuestion} from "../../../../contracts/headless";
import {AssistantQuestionCard} from "../AssistantQuestionCard";
import {createQuestionDraft, readQuestionDraft, validateQuestionDraft, type AssistantQuestionDraft} from "../assistantQuestionDraft";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement;
beforeEach(() => {vi.useFakeTimers(); vi.setSystemTime(1000); container = document.createElement("div"); document.body.append(container); root = createRoot(container);});
afterEach(async () => {await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.restoreAllMocks();});
const question = (): HeadlessUserInputQuestion => ({version: HEADLESS_USER_INPUT_VERSION,
  target: {hostIncarnationId: randomUUID() as HeadlessHostIncarnationId, workspaceId: createWorkspaceId("input-ui"),
    clientId: randomUUID(), sessionId: randomUUID(), turnId: randomUUID(), requestId: randomUUID(), revision: 1},
  title: "Set up the reference system", explanation: "Choose sources and bounded training settings. This grants no permission.",
  expiresAt: 5000, kind: "form", purpose: "configuration", fields: [
    {id: "licenses", kind: "choice", label: "Data licenses", required: true, default: "open",
      choices: [{id: "open", label: "Open licenses only"}, {id: "all", label: "All sources with license labels"}]},
    {id: "sections", kind: "multiple-choice", label: "Document sections", required: true, minItems: 1, maxItems: 2,
      choices: [{id: "summary", label: "Summary"}, {id: "details", label: "Details"}], default: ["summary"]},
    {id: "preview", kind: "boolean", label: "Preview the sources", required: true, default: false},
    {id: "name", kind: "text", label: "System name", help: "Use a short descriptive name.", required: true, minLength: 2, maxLength: 80},
    {id: "epochs", kind: "number", label: "Training epochs", required: true, min: 0, max: 3, integer: true, default: 1},
    {id: "source", kind: "resource", label: "Saved source", required: true,
      choices: [{id: "source-1", label: "Reference notes"}, {id: "source-2", label: "Synthetic handbook"}]},
  ]});
function fixture(initial = question()) {
  let draft: AssistantQuestionDraft = createQuestionDraft(initial);
  const submit = vi.fn(), cancel = vi.fn(), change = vi.fn();
  let card = {state: "pending" as "pending" | "answered" | "cancelled", question: initial}, busy = false, unconfirmed = false, disabled = false;
  function Harness() {
    const [value, setValue] = useState(draft);
    return <><input aria-label="Chat draft" defaultValue="Keep this original draft"/><AssistantQuestionCard card={card} draft={value}
      busy={busy} unconfirmed={unconfirmed} disabled={disabled} onSubmit={submit} onCancel={cancel} onChange={(displayed, id, next) => {
        change(displayed, id, next); const safe = readQuestionDraft({...value, [id]: next}, displayed); if (!safe) return false;
        draft = safe; setValue(safe); return true;
      }}/></>;
  }
  return {initial, submit, cancel, change, get draft() {return draft;},
    async render(patch: {state?: typeof card.state; busy?: boolean; unconfirmed?: boolean; disabled?: boolean; question?: HeadlessUserInputQuestion} = {}) {
      card = {state: patch.state ?? card.state, question: patch.question ?? card.question};
      busy = patch.busy ?? busy; unconfirmed = patch.unconfirmed ?? unconfirmed; disabled = patch.disabled ?? disabled;
      await act(async () => root.render(<Harness/>));
    }};
}
const button = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent === text)!;
const input = (ending: string) => container.querySelector<HTMLInputElement>(`input[id$="-${ending}"]`)!;
const setText = async (field: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", {bubbles: true}));
});
const select = async (value: string) => act(async () => {
  const field = container.querySelector("select")!;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("change", {bubbles: true}));
});
const click = async (node: HTMLElement) => act(async () => node.click());

test("six native controls show labels/defaults/limits and validate a meaningful system configuration before submit", async () => {
  const f = fixture(); await f.render();
  expect(container.textContent).toContain("This grants no permission");
  expect(container.querySelectorAll("fieldset")).toHaveLength(3);
  expect(Array.from(container.querySelectorAll("legend")).map(node => node.textContent)).toEqual([
    "Data licenses (Required)", "Document sections (Required)", "Preview the sources (Required)"]);
  expect(container.querySelector<HTMLInputElement>('input[value="open"]')!.checked).toBe(true);
  expect(container.querySelector<HTMLInputElement>('input[value="false"]')!.checked).toBe(true);
  expect(input("epochs").value).toBe("1"); expect(input("name").maxLength).toBe(80);
  expect(container.textContent).toContain("Whole numbers from 0 to 3");
  expect(f.submit).not.toHaveBeenCalled(); await click(button("Submit answers"));
  expect(f.submit).not.toHaveBeenCalled(); expect(container.textContent).toContain("Complete this required field");
  expect(document.activeElement).toBe(input("name"));
  await setText(input("name"), "Reference search system"); await select("source-1");
  await click(container.querySelector<HTMLInputElement>('input[value="details"]')!);
  await setText(input("epochs"), "9"); await click(button("Submit answers"));
  expect(f.submit).not.toHaveBeenCalled(); expect(container.textContent).toContain("Enter a whole number from 0 to 3");
  await setText(input("epochs"), "0"); await click(button("Submit answers"));
  expect(f.submit).toHaveBeenCalledOnce(); expect(f.submit).toHaveBeenCalledWith(f.initial);
  const result = validateQuestionDraft(f.initial, f.draft, Date.now()); expect(result.answer?.kind).toBe("answer");
  if (result.answer?.kind === "answer") expect(result.answer.values).toEqual([
    {fieldId: "licenses", value: "open"}, {fieldId: "sections", value: ["summary", "details"]}, {fieldId: "preview", value: false},
    {fieldId: "name", value: "Reference search system"}, {fieldId: "epochs", value: 0}, {fieldId: "source", value: "source-1"}]);
  expect(container.querySelector<HTMLInputElement>('[aria-label="Chat draft"]')!.value).toBe("Keep this original draft");
});

test("current refresh preserves the field node, focus and draft while pending, submitted and cancellation states stay clear", async () => {
  const f = fixture(); await f.render(); await setText(input("name"), "Keep this private choice"); input("name").focus();
  const node = input("name"); await f.render({question: structuredClone(f.initial)});
  expect(input("name")).toBe(node); expect(document.activeElement).toBe(node); expect(input("name").value).toBe("Keep this private choice");
  await f.render({busy: true}); expect(button("Submit answers").disabled).toBe(true); expect(container.textContent).toContain("Sending your answer");
  await f.render({busy: false, unconfirmed: true}); expect(button("Submit answers").disabled).toBe(true);
  expect(container.textContent).toContain("Check status before trying again");
  await f.render({unconfirmed: false}); await click(button("Cancel question")); expect(f.cancel).toHaveBeenCalledWith(f.initial);
  expect(f.submit).not.toHaveBeenCalled(); await f.render({state: "answered"});
  expect(container.textContent).toContain("Your answer was received"); expect(container.textContent).not.toContain("Keep this private choice");
  expect(container.querySelector("form")).toBeNull();
});

test("expiry disables actions without automatic submission, cancellation or a new request", async () => {
  const f = fixture(); await f.render(); await act(async () => vi.advanceTimersByTime(4000));
  expect(container.textContent).toContain("This question has expired"); expect(button("Submit answers").disabled).toBe(true);
  expect(button("Cancel question").disabled).toBe(true); expect(f.submit).not.toHaveBeenCalled(); expect(f.cancel).not.toHaveBeenCalled();
});

test("model labels remain text and obvious secret input refuses without callbacks, values in errors or arbitrary controls", async () => {
  const raw = question(); const injected = {...raw, title: "<img src=x onerror=alert(1)>"};
  const f = fixture(injected); await f.render(); expect(container.querySelector("img,svg,script,a,iframe")).toBeNull();
  expect(container.textContent).toContain(injected.title);
  const secret = "hf_" + "A".repeat(32); await setText(input("name"), secret);
  expect(input("name").value).toBe(""); expect(container.textContent).toContain("Use Settings for API keys");
  expect(container.textContent).not.toContain(secret); expect(f.submit).not.toHaveBeenCalled();
  const unsafe = {...raw, title: "Enter a password"}; await f.render({question: unsafe});
  expect(container.textContent).toContain("This question is not available"); expect(container.querySelector("form")).toBeNull();
});

test("approval references have no ordinary approval or values submission control", async () => {
  const raw = question(), ref: HeadlessUserInputQuestion = {version: raw.version, target: raw.target, title: "Review app permissions",
    explanation: "Use the original permission controls.", expiresAt: raw.expiresAt, kind: "approval-reference",
    reference: {kind: "plan-review", fingerprint: "a".repeat(64), revision: 1}};
  const f = fixture(ref); await f.render(); expect(container.querySelector("form")).toBeNull();
  expect(container.textContent).toContain("original permission controls");
  expect(Array.from(container.querySelectorAll("button")).map(node => node.textContent)).toEqual(["Cancel question"]);
  await click(button("Cancel question")); expect(f.cancel).toHaveBeenCalledOnce(); expect(f.submit).not.toHaveBeenCalled();
});

test("private draft helpers bound shape, choices, aggregate input and required false/zero values", () => {
  const q = question(), draft = createQuestionDraft(q);
  expect(Object.isFrozen(draft)).toBe(true); expect(Object.isFrozen(draft.sections)).toBe(true);
  for (const patch of [{extra: "no"}, {licenses: "foreign"}, {sections: ["summary", "summary"]}, {preview: "approve"}, {epochs: "9".repeat(65)},
    {name: "x".repeat(81)}, {name: {execute: true}}]) expect(readQuestionDraft({...draft, ...patch}, q)).toBeUndefined();
  let calls = 0; const active = Object.defineProperty({...draft}, "name", {enumerable: true, get() {calls++; return "private";}});
  expect(readQuestionDraft(active, q)).toBeUndefined(); expect(calls).toBe(0);
  const invalid = validateQuestionDraft(q, {...draft, name: "Research", source: "source-1", sections: [], preview: "", epochs: "1.5"}, 1000);
  expect(Object.keys(invalid.errors).sort()).toEqual(["epochs", "preview", "sections"]);
  expect(validateQuestionDraft(q, draft, 5000).errors.$question).toContain("expired");
  const wide: HeadlessUserInputQuestion = {...q, kind: "form", purpose: "configuration", fields: Array.from({length: 8}, (_, n) => ({
    id: `field-${n}`, label: `Description ${n + 1}`, kind: "text", required: false, minLength: 0, maxLength: 1024}))};
  const excessive = Object.fromEntries(Array.from({length: 8}, (_, n) => [`field-${n}`, "x".repeat(1024)]));
  expect(readQuestionDraft(excessive, wide)).toBeUndefined();
  const boundedDraft = Object.fromEntries(Array.from({length: 8}, (_, n) => [`field-${n}`, "x".repeat(600)]));
  expect(readQuestionDraft(boundedDraft, wide)).toBeDefined();
  expect(validateQuestionDraft(wide, boundedDraft, 1000).answer).toBeUndefined();
  expect(validateQuestionDraft(wide, boundedDraft, 1000).errors.$form).toContain("Keep all answers short");
});

test("aggregate answer validation focuses its associated summary without a competing live region", async () => {
  const q: HeadlessUserInputQuestion = {...question(), kind: "form", purpose: "configuration", fields: Array.from({length: 8}, (_, n) => ({
    id: `field-${n}`, label: `Description ${n + 1}`, kind: "text", required: false, minLength: 0, maxLength: 1024, default: "x".repeat(600)}))};
  const f = fixture(q); await f.render(); await click(button("Submit answers"));
  const summary = container.querySelector<HTMLParagraphElement>('p[id$="-feedback"]')!;
  expect(summary.textContent).toContain("Keep all answers short"); expect(document.activeElement).toBe(summary);
  expect(container.querySelector("form")!.getAttribute("aria-describedby")).toBe(summary.id);
  expect(container.querySelector('[role="alert"],[role="status"],[aria-live]')).toBeNull(); expect(f.submit).not.toHaveBeenCalled();
});
