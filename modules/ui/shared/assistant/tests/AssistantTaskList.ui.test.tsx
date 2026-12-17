// @vitest-environment jsdom
import {act} from "react";
import {createRoot, type Root} from "react-dom/client";
import {beforeEach, afterEach, expect, test, vi} from "vitest";
import {randomUUID} from "node:crypto";
import {AssistantTaskList} from "../AssistantTaskList";
import {readAssistantOwnedTask, type AssistantOwnedTask} from "../../../../contracts/frontier-assistant";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement;
beforeEach(() => {container = document.createElement("div"); document.body.append(container); root = createRoot(container);});
afterEach(async () => {await act(async () => root.unmount()); container.remove();});
function task(patch = {}): AssistantOwnedTask {
  const value = readAssistantOwnedTask({id: randomUUID(), revision: 1, family: "model-training", state: "running", percent: 25,
    sourceStatus: "current", canStop: true, stopState: "not-requested", settlement: "not-confirmed", retry: "unavailable", review: null,
    plan: {fingerprint: "a".repeat(64), step: 1}, progress: {kind: "training", epoch: 1, totalEpochs: 3, batch: 2, totalBatches: 8}, ...patch});
  if (!value) throw new Error("Invalid bounded task fixture."); return value;
}
test("task progress and Stop are distinct from chat Stop and result cleanup", async () => {
  const value = task(), control = vi.fn();
  await act(async () => root.render(<AssistantTaskList tasks={[value]} retryDisabled={false} onControl={control} onPrepareRetry={vi.fn()}/>));
  expect(container.textContent).toContain("Epoch 1 of 3. Batch 2 of 8.");
  expect(container.textContent).toContain("Waiting for the app to confirm");
  expect(container.querySelector("progress")?.value).toBe(25);
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Stop Model training 1"]')!.click());
  expect(control).toHaveBeenCalledExactlyOnceWith(value, "stop");
});
test("uncertain Stop and stale data cannot display fresh progress, review, retry or a second Stop", async () => {
  const value = task({canStop: false, sourceStatus: "unconfirmed", stopState: "unconfirmed", settlement: "confirmed"});
  await act(async () => root.render(<AssistantTaskList tasks={[value]} retryDisabled={false} onControl={vi.fn()} onPrepareRetry={vi.fn()}/>));
  expect(container.textContent).toContain("Stop request is not confirmed");
  expect(container.textContent).not.toContain("background work has finished");
  expect(container.querySelector("progress")).toBeNull(); expect(container.querySelector("details")).toBeNull();
  expect(container.querySelectorAll("button")).toHaveLength(1);
});
test("lost Stop delivery disables only that task's Stop and keeps its status read available", async () => {
  const value = task();
  await act(async () => root.render(<AssistantTaskList tasks={[value]} unconfirmedStopIds={[value.id]} retryDisabled={false}
    onControl={vi.fn()} onPrepareRetry={vi.fn()}/>));
  expect(container.textContent).toContain("Stop request is not confirmed");
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Stop Model training 1"]')?.disabled).toBe(true);
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Check Model training 1 status"]')?.disabled).toBe(false);
});
test("recorded result details are labelled and retry remains a draft-only action", async () => {
  const retry = vi.fn(), value = task({state: "failed", canStop: false, settlement: "confirmed", retry: "new-plan-required",
    review: {verification: "recorded-at-completion", facts: [{label: "bytes", value: 1234}]}});
  await act(async () => root.render(<AssistantTaskList tasks={[value]} retryDisabled={false} onControl={vi.fn()} onPrepareRetry={retry}/>));
  expect(container.querySelector("details")?.open).toBe(false); expect(container.textContent).toContain("Recorded when this task finished");
  expect(container.textContent).toContain("new plan needs your approval");
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Prepare retry for Model training 1"]')!.click());
  expect(retry).toHaveBeenCalledExactlyOnceWith(value);
  await act(async () => root.render(<AssistantTaskList tasks={[value]} busyId={value.id} retryDisabled onControl={vi.fn()} onPrepareRetry={retry}/>));
  expect(Array.from(container.querySelectorAll("button")).every(button => button.disabled)).toBe(true);
});
