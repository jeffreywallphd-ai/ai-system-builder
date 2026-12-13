// @vitest-environment jsdom
import {act, StrictMode, useState, type ReactElement} from "react";
import {createRoot, type Root} from "react-dom/client";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {randomUUID} from "node:crypto";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_USER_INPUT_VERSION, type HeadlessHostIncarnationId, type HeadlessUserInputQuestion} from "../../../../contracts/headless";
import {AssistantQuestionSurface, createAssistantA2uiRenderer, ASSISTANT_QUESTION_RENDERER_VERSION,
  type AssistantQuestionRendererPort} from "../AssistantQuestionSurface";
import type {AssistantQuestionCardProps} from "../AssistantQuestionCard";
import {createQuestionDraft, readQuestionDraft, validateQuestionDraft} from "../assistantQuestionDraft";
import {projectAssistantA2uiQuestion} from "../a2ui/assistantA2uiProjection";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement;
beforeEach(() => {vi.useFakeTimers(); vi.setSystemTime(1000); container = document.createElement("div"); document.body.append(container); root = createRoot(container);});
afterEach(async () => {await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();});
const question = (): HeadlessUserInputQuestion => ({version: HEADLESS_USER_INPUT_VERSION,
  target: {hostIncarnationId: randomUUID() as HeadlessHostIncarnationId, workspaceId: createWorkspaceId("a2ui-ui"), clientId: randomUUID(),
    sessionId: randomUUID(), turnId: randomUUID(), requestId: randomUUID(), revision: 1}, kind: "form", purpose: "configuration",
  title: "Configure the reference system", explanation: "These answers prepare a draft only.", expiresAt: 5000, fields: [
    {id: "name", kind: "text", label: "System name", required: true, minLength: 1, maxLength: 80},
    {id: "licenses", kind: "choice", label: "Data licenses", required: false, default: "open",
      choices: [{id: "open", label: "Open licenses only"}, {id: "all", label: "All sources with license labels"}]},
    {id: "preview", kind: "boolean", label: "Show a preview", required: false, default: false},
    {id: "sections", kind: "multiple-choice", label: "Document sections", required: false, minItems: 1, maxItems: 2,
      choices: [{id: "summary", label: "Summary"}, {id: "details", label: "Details"}]},
    {id: "epochs", kind: "number", label: "Training epochs", required: true, min: 0, max: 3, integer: true, default: 0},
    {id: "notes", kind: "text", label: "Notes", required: false, minLength: 0, maxLength: 300, default: "First line\nSecond line"},
    {id: "source", kind: "resource", label: "Saved source", required: true, choices: [{id: "notes", label: "Reference notes"}]},
  ]});
function fixture(initial = question()) {
  let card = {state: "pending" as "pending" | "answered" | "cancelled", question: initial}, renderer: AssistantQuestionRendererPort | false | undefined,
    busy = false, unconfirmed = false, disabled = false;
  const submit = vi.fn(), cancel = vi.fn();
  function Harness() {
    const [draft, setDraft] = useState(() => createQuestionDraft(initial));
    return <AssistantQuestionSurface card={card} draft={draft} renderer={renderer} busy={busy} unconfirmed={unconfirmed} disabled={disabled}
      onChange={(displayed, fieldId, value) => {const next = readQuestionDraft({...draft, [fieldId]: value}, displayed);
        if (!next) return false; setDraft(next); return true;}}
      onSubmit={displayed => submit(validateQuestionDraft(displayed, draft, Date.now()).answer)} onCancel={cancel}/>;
  }
  return {initial, submit, cancel, async render(patch: {renderer?: AssistantQuestionRendererPort | false; question?: HeadlessUserInputQuestion;
    state?: typeof card.state; busy?: boolean; unconfirmed?: boolean; disabled?: boolean; strict?: boolean} = {}) {
    if ("renderer" in patch) renderer = patch.renderer;
    card = {state: patch.state ?? card.state, question: patch.question ?? card.question}; busy = patch.busy ?? busy;
    unconfirmed = patch.unconfirmed ?? unconfirmed; disabled = patch.disabled ?? disabled;
    await act(async () => root.render(patch.strict ? <StrictMode><Harness/></StrictMode> : <Harness/>));
  }};
}
const click = (node: HTMLElement) => act(async () => node.click());
const button = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent === text)!;
const text = async (value: string) => act(async () => {const field = container.querySelector<HTMLInputElement>('input[id$="-name"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value); field.dispatchEvent(new Event("input", {bubbles: true}));});
const resource = async () => act(async () => {const field = container.querySelector("select")!;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(field, "notes"); field.dispatchEvent(new Event("change", {bubbles: true}));});
const noPreference = (name: string) => Array.from(container.querySelectorAll("fieldset")).find(node => node.querySelector("legend")?.textContent?.startsWith(name))!
  .querySelector<HTMLInputElement>('input[value=""]')!;

for (const mode of ["native", "a2ui", "fallback"] as const) {
  test(`${mode} reference cards reuse app-owned permission controls without a form answer`, async () => {
    const base = question(), reference: HeadlessUserInputQuestion = {version: base.version, target: base.target, expiresAt: base.expiresAt,
      kind: "approval-reference", title: "Review app permissions", explanation: "Use the original app review before deciding.",
      reference: {kind: "plan-review", fingerprint: "a".repeat(64), revision: 1}};
    const open = vi.fn(), submit = vi.fn(), cancel = vi.fn();
    const renderer = mode === "native" ? false : mode === "fallback" ? createAssistantA2uiRenderer({}) : undefined;
    const render = async (displayed: HeadlessUserInputQuestion) => act(async () => root.render(<AssistantQuestionSurface
      card={{state: "pending", question: displayed}} draft={createQuestionDraft(displayed)} renderer={renderer}
      busy={false} unconfirmed={false} disabled={false} onChange={() => false} onSubmit={submit} onCancel={cancel}
      approvalControls={<button type="button" onClick={open}>Open original permissions</button>}/>));
    await render(reference);
    expect(container.querySelector("[data-question-renderer]")!.getAttribute("data-question-renderer")).toBe(mode === "a2ui" ? "a2ui" : "native");
    expect(container.querySelector("form")).toBeNull(); expect(container.textContent).toContain("A form answer cannot approve");
    await click(button("Open original permissions")); expect(open).toHaveBeenCalledOnce(); expect(submit).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(button("Open original permissions").matches(":disabled")).toBe(true);
    await click(button("Open original permissions")); expect(open).toHaveBeenCalledOnce(); expect(cancel).not.toHaveBeenCalled();
    await render({...base, expiresAt: 10000});
    expect(button("Open original permissions")).toBeUndefined(); expect(submit).not.toHaveBeenCalled();
  });
}

for (const mode of ["native", "a2ui"] as const) {
  test(`${mode} renders the same controls and submits typed bounded answers with optional omission`, async () => {
    const f = fixture(); await f.render({renderer: mode === "native" ? false : undefined});
    expect(container.querySelector("[data-question-renderer]")!.getAttribute("data-question-renderer")).toBe(mode);
    await click(button("Submit answers")); expect(f.submit).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Complete this required field");
    await text("Reference search"); await resource(); await click(noPreference("Data licenses")); await click(noPreference("Show a preview"));
    expect(container.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("First line\nSecond line");
    await click(button("Submit answers")); expect(f.submit).toHaveBeenCalledOnce();
    expect(f.submit.mock.calls[0][0]?.values).toEqual([{fieldId: "name", value: "Reference search"}, {fieldId: "epochs", value: 0},
      {fieldId: "notes", value: "First line\nSecond line"}, {fieldId: "source", value: "notes"}]);
  });
  test(`${mode} preserves pending input/focus and refuses actions while busy, unknown or expired`, async () => {
    const f = fixture(); await f.render({renderer: mode === "native" ? false : undefined}); await text("Private choice");
    const node = container.querySelector<HTMLInputElement>('input[id$="-name"]')!; node.focus();
    await f.render({question: structuredClone(f.initial)}); expect(document.activeElement).toBe(node); expect(node.value).toBe("Private choice");
    await f.render({busy: true}); expect(button("Submit answers").disabled).toBe(true);
    await f.render({busy: false, unconfirmed: true}); expect(button("Cancel question").disabled).toBe(true);
    await f.render({unconfirmed: false}); await click(button("Cancel question")); expect(f.cancel).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTime(4000)); expect(button("Submit answers").disabled).toBe(true);
    await click(button("Submit answers")); expect(f.submit).not.toHaveBeenCalled();
  });
}

test("unsupported, invalid and failed optional adapters fall back without changing original fields, focus or draft", async () => {
  const f = fixture(); await f.render(); await text("Keep this answer");
  const node = container.querySelector<HTMLInputElement>('input[id$="-name"]')!; node.focus();
  const unsupported = {version: "unknown", render: vi.fn(() => {throw new Error("Must not enter");})} as unknown as AssistantQuestionRendererPort;
  const invalid: AssistantQuestionRendererPort = {version: ASSISTANT_QUESTION_RENDERER_VERSION, render(props, binding) {
    const doc = JSON.parse(JSON.stringify(projectAssistantA2uiQuestion(props.card.question, binding.surfaceId)));
    doc.createSurface.catalogId = "https://example.invalid/catalog"; return createAssistantA2uiRenderer(doc).render(props, binding);
  }};
  for (const renderer of [false, unsupported, invalid, {version: ASSISTANT_QUESTION_RENDERER_VERSION,
    render() {throw new Error("private renderer detail");}}] as const) {
    await f.render({renderer}); expect(container.querySelector("[data-question-renderer]")!.getAttribute("data-question-renderer")).toBe("native");
    expect(container.querySelector('input[id$="-name"]')).toBe(node); expect(document.activeElement).toBe(node); expect(node.value).toBe("Keep this answer");
    expect(container.textContent).not.toContain("private renderer detail");
  }
  expect(unsupported.render).not.toHaveBeenCalled(); expect(f.submit).not.toHaveBeenCalled();
});

test("invalid neutral requests invoke neither renderer and cannot turn labels into markup", async () => {
  const f = fixture(), render = vi.fn(() => <div>Must not render</div>);
  await f.render({question: {...f.initial, title: "Enter a password"}, renderer: {version: ASSISTANT_QUESTION_RENDERER_VERSION, render}});
  expect(render).not.toHaveBeenCalled(); expect(container.querySelector("[data-question-renderer],form")).toBeNull();
  expect(container.textContent).toContain("This question is not available");
  await f.render({question: {...f.initial, title: "<img src=x onerror=alert(1)>"}, renderer: undefined});
  expect(container.querySelector("img,script,a,iframe")).toBeNull(); expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
});

test("surface activations retire old callbacks and projected documents never acquire private user drafts", async () => {
  const f = fixture(), captures: {props: AssistantQuestionCardProps; binding: {surfaceId: string; isCurrent: () => boolean}; document: unknown}[] = [];
  const renderer: AssistantQuestionRendererPort = {version: ASSISTANT_QUESTION_RENDERER_VERSION, render(props, binding) {
    const document = projectAssistantA2uiQuestion(props.card.question, binding.surfaceId); captures.push({props, binding, document});
    return createAssistantA2uiRenderer(document).render(props, binding);
  }};
  await f.render({renderer}); const first = captures[0]; expect(first.binding.isCurrent()).toBe(true);
  await text("A private user draft"); expect(JSON.stringify(captures.map(item => item.document))).not.toContain("A private user draft");
  const next = {...f.initial, target: {...f.initial.target, requestId: randomUUID(), revision: 2}};
  await f.render({question: next}); expect(first.binding.isCurrent()).toBe(false); first.props.onCancel(f.initial);
  expect(f.cancel).not.toHaveBeenCalled(); const last = captures[captures.length - 1]; expect(last.binding.surfaceId).not.toBe(first.binding.surfaceId);
  await act(async () => root.render(null)); expect(last.binding.isCurrent()).toBe(false); last.props.onSubmit(next); expect(f.submit).not.toHaveBeenCalled();
});

test("StrictMode probes keep the committed A2UI activation usable and perform no external IO", async () => {
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch); const f = fixture(); await f.render({strict: true});
  await text("Reference system"); await resource(); await click(button("Submit answers"));
  expect(f.submit).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
});

test("retained renderer callbacks cannot act after the same question becomes busy or resolved", async () => {
  const f = fixture(); let captured!: AssistantQuestionCardProps;
  const renderer: AssistantQuestionRendererPort = {version: ASSISTANT_QUESTION_RENDERER_VERSION, render(props, binding) {
    captured = props; return createAssistantA2uiRenderer().render(props, binding);
  }};
  await f.render({renderer}); const earlier = captured;
  await f.render({busy: true}); earlier.onSubmit(f.initial); earlier.onCancel(f.initial);
  expect(f.submit).not.toHaveBeenCalled(); expect(f.cancel).not.toHaveBeenCalled();
  await f.render({busy: false, state: "answered"}); earlier.onSubmit(f.initial); earlier.onCancel(f.initial);
  expect(f.submit).not.toHaveBeenCalled(); expect(f.cancel).not.toHaveBeenCalled();
});
