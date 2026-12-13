// @vitest-environment jsdom
import {act, useSyncExternalStore} from "react";
import {createRoot, type Root} from "react-dom/client";
import {randomUUID} from "node:crypto";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, HEADLESS_USER_INPUT_VERSION,
  type HeadlessAppUserInputResult, type HeadlessHostIncarnationId, type HeadlessUserInputAnswer, type HeadlessUserInputQuestion} from "../../../../contracts/headless";
import type {ConnectedQuestionClient} from "../connectedQuestionClient";
import {createConnectedQuestionController} from "../connectedQuestionController";
import {ConnectedQuestionPanel} from "../ConnectedQuestionPanel";

(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT: boolean}).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(1000); vi.spyOn(document, "hasFocus").mockReturnValue(false);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.restoreAllMocks();});
const success = (value: unknown) => ({ok: true, version, operation, value}) as HeadlessAppUserInputResult;
function fixture() {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("connected-question-panel");
  const question: Extract<HeadlessUserInputQuestion, {kind: "form"}> = {version: HEADLESS_USER_INPUT_VERSION,
    target: {hostIncarnationId, workspaceId, clientId: randomUUID(), sessionId: randomUUID(), turnId: randomUUID(), requestId: randomUUID(), revision: 1},
    kind: "form", purpose: "configuration", title: "Set up the invoice helper", explanation: "These are ordinary draft preferences.", expiresAt: 5000,
    fields: [{id: "name", kind: "text", label: "System name", required: true, minLength: 2, maxLength: 40},
      {id: "sources", kind: "multiple-choice", label: "Saved imports", required: true, minItems: 1, maxItems: 2,
        choices: [{id: "invoices", label: "Invoice samples"}, {id: "policy", label: "Processing policy"}], default: ["invoices"]},
      {id: "steps", kind: "number", label: "Maximum training steps", required: true, min: 1, max: 8, integer: true, default: 2}]};
  const state = {live: true, visible: true, lost: false, status: "pending" as "pending" | "answered" | "cancelled", sent: [] as HeadlessUserInputAnswer[]};
  const client: ConnectedQuestionClient = {isCurrent: () => state.live,
    async list() {return {version, hostIncarnationId, workspaceId, result: success({kind: "questions", questions: [question]})};},
    async read() {return success({kind: state.status, question});},
    async submit(answer) {state.sent.push(structuredClone(answer)); if (state.lost) return;
      state.status = answer.kind === "answer" ? "answered" : "cancelled";
      return success({kind: "acknowledged", receipt: {kind: "recorded", target: answer.target, status: state.status}});},
  };
  const controller = createConnectedQuestionController({workspaceId, client, notify: () => {}, canAnswer: () => state.visible});
  function Fixture() {
    const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
    return <><input aria-label="Manual editor draft" defaultValue="Keep this original draft"/>
      <ConnectedQuestionPanel controller={controller} snapshot={snapshot} enabled={state.visible}/></>;
  }
  return {question, state, controller, async render() {await act(async () => {root.render(<Fixture/>); await controller.refresh();});}};
}
const button = (text: string) => {const value = [...container.querySelectorAll("button")].find(node => node.textContent?.trim() === text); expect(value).toBeDefined(); return value!;};
const edit = async (type: "text" | "number", value: string) => act(async () => {
  const input = container.querySelector<HTMLInputElement>(`input[type="${type}"]`)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", {bubbles: true}));
});
const click = async (node: HTMLElement) => act(async () => {node.click();});

test("the shared form submits a meaningful saved-source configuration without focus, provider setup or permission controls", async () => {
  const f = fixture(); await f.render(); const manual = container.querySelector('[aria-label="Manual editor draft"]');
  expect(container.textContent).toContain("Set up the invoice helper"); expect(container.textContent).toContain("They do not approve actions");
  await click(button("Submit answers")); expect(f.state.sent).toHaveLength(0);
  await edit("text", "Invoice helper"); await edit("number", "4"); await click(button("Submit answers"));
  expect(f.state.sent).toEqual([{version: HEADLESS_USER_INPUT_VERSION, target: f.question.target, kind: "answer", values: [
    {fieldId: "name", value: "Invoice helper"}, {fieldId: "sources", value: ["invoices"]}, {fieldId: "steps", value: 4}]}]);
  expect(container.textContent).toContain("The app recorded an answer"); expect(container.querySelector('form')).toBeNull();
  expect(container.querySelector('[aria-label="Manual editor draft"]')).toBe(manual);
  expect((manual as HTMLInputElement).value).toBe("Keep this original draft");
  expect(container.querySelector('[aria-label="App permissions"]')).toBeNull();
});

test("background checks keep the same field node, focus and private edits", async () => {
  const f = fixture(); await f.render(); await edit("text", "Still typing");
  const field = container.querySelector<HTMLInputElement>('input[type="text"]')!; field.focus();
  await click(button("Check connected questions"));
  expect(container.querySelector('input[type="text"]')).toBe(field); expect(field.value).toBe("Still typing");
  expect(document.activeElement).toBe(field); expect(f.state.sent).toHaveLength(0);
});

test("an unknown answer stays locked until status permits an explicit same-answer resend", async () => {
  const f = fixture(); await f.render(); await edit("text", "Retained value"); f.state.lost = true;
  await click(button("Submit answers")); expect(f.state.sent).toHaveLength(1);
  expect(container.querySelector<HTMLInputElement>('input[type="text"]')!.disabled).toBe(true);
  expect(container.textContent).not.toContain("Resend the same answer");
  await click(button("Check connected questions")); expect(f.state.sent).toHaveLength(1);
  expect(container.querySelector<HTMLInputElement>('input[type="text"]')!.disabled).toBe(true);
  f.state.lost = false; await click(button("Resend the same answer"));
  expect(f.state.sent).toHaveLength(2); expect(f.state.sent[1]).toEqual(f.state.sent[0]);
  expect(container.textContent).toContain("The app recorded an answer");
});

test("cancellation is ordinary input and document retirement removes the form without touching the manual editor", async () => {
  const f = fixture(); await f.render(); await click(button("Cancel question"));
  expect(f.state.sent).toEqual([{version: HEADLESS_USER_INPUT_VERSION, target: f.question.target, kind: "cancel"}]);
  expect(container.textContent).toContain("Other accepted work is unchanged");
  await act(async () => f.controller.retire()); expect(container.querySelector('[aria-label="Questions from a connected assistant"]')).toBeNull();
  expect(container.querySelector('[aria-label="Manual editor draft"]')).not.toBeNull();
});

test("invalid bounded numbers and expired forms do not dispatch answers", async () => {
  const f = fixture(); await f.render(); await edit("text", "Invoice helper"); await edit("number", "99");
  await click(button("Submit answers")); expect(f.state.sent).toHaveLength(0);
  await edit("number", "3"); await act(async () => {vi.setSystemTime(5000); await vi.advanceTimersByTimeAsync(1000);});
  expect(button("Submit answers").disabled).toBe(true); await click(button("Submit answers")); expect(f.state.sent).toHaveLength(0);
});
