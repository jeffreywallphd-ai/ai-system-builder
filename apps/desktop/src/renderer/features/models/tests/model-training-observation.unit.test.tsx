// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useModelTrainingFeature } from "../hooks/useModelTrainingFeature";
import { TrainModelTab } from "../components/TrainModelTab";
import { createDesktopModelsClient, type DesktopModelsClient } from "../api/desktopModelsClient";
import type { DesktopModelTrainingResult } from "../../../lib/desktopApi";
import { NotificationTestHarness, readNotificationMessages } from "../../../../../../../modules/ui/shared/notifications/tests/NotificationTestHarness";
import { TaskObservationProvider, useTaskObservationManager } from "../../../../../../../modules/ui/shared/notifications/TaskObservationProvider";

vi.mock("../../settings/components/SettingsPanel", () => ({ SettingsPanel: () => null }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined; let container: HTMLDivElement | undefined;
beforeEach(() => { (window as any).desktopApi = {}; });
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); sessionStorage.clear(); root = undefined; vi.restoreAllMocks(); });

function Probe({ client, workspaceId }: { client: any; workspaceId: string }) {
  const view = useModelTrainingFeature(client, workspaceId);
  return <output>{view.result?.runId ?? "none"}:{view.message}</output>;
}
function mount(client: any, workspaceId: string) {
  container ??= document.createElement("div"); document.body.appendChild(container);
  root ??= createRoot(container);
  return <Probe client={client} workspaceId={workspaceId} />;
}

it("reopens a saved task identity into explicit review without publishing a model", async () => {
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a", "run-a");
  const client = { listModels: vi.fn(async () => []), readModelTrainingStatus: vi.fn(async () => ({ runId: "run-a", status: "succeeded", reviewPending: true })), saveModelTraining: vi.fn() };
  const probe = mount(client, "workspace-a"); await act(async () => { root!.render(probe); });
  expect(container!.textContent).toContain("run-a:Training completed. Save or discard");
  expect(client.readModelTrainingStatus).toHaveBeenCalledWith({ runId: "run-a", workspaceId: "workspace-a" });
  expect(client.saveModelTraining).not.toHaveBeenCalled();
});

it("does not publish a late task reply or reuse its ID in another workspace", async () => {
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a", "run-a");
  let release!: (value: any) => void;
  const pending = new Promise<DesktopModelTrainingResult>((resolve) => { release = resolve; });
  const client = { listModels: vi.fn(async () => []), readModelTrainingStatus: vi.fn<DesktopModelsClient["readModelTrainingStatus"]>(() => pending) };
  const a = mount(client, "workspace-a"); await act(async () => { root!.render(a); });
  const b = mount(client, "workspace-b"); await act(async () => { root!.render(b); });
  await act(async () => { release({ runId: "run-a", status: "succeeded", reviewPending: true }); await Promise.resolve(); });
  expect(container!.textContent).not.toContain("run-a");
  expect(client.readModelTrainingStatus.mock.calls.every(([request]) => request.workspaceId === "workspace-a")).toBe(true);
});

const baseModel = { modelRecordId: "support-base", modelId: "example/support", displayName: "Support base", provider: "huggingface" as const, source: "huggingface" as const, lifecycleStatus: "downloaded" as const, artifactForm: "full-model" as const, localPath: "synthetic-unused", inferenceMode: "causal" as const, createdAt: "2026-01-01" };
const reviewRun = (): DesktopModelTrainingResult => ({ runId: "run-a", status: "succeeded", reviewPending: true });
const savedRun = (): DesktopModelTrainingResult => ({ runId: "run-a", status: "succeeded", reviewPending: false, outputModel: { ...baseModel, modelRecordId: "trained-support", source: "generated", lifecycleStatus: "generated" } });
function deferred<Value>() { let resolve!: (value: Value) => void; let reject!: (reason?: unknown) => void; const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
function trainingClient(overrides: Partial<DesktopModelsClient> = {}): DesktopModelsClient {
  return { listModels: vi.fn(async () => [baseModel]), trainModel: vi.fn<DesktopModelsClient["trainModel"]>(async () => reviewRun()), readModelTrainingStatus: vi.fn<DesktopModelsClient["readModelTrainingStatus"]>(async () => reviewRun()), saveModelTraining: vi.fn<DesktopModelsClient["saveModelTraining"]>(async () => savedRun()), discardModelTraining: vi.fn<DesktopModelsClient["discardModelTraining"]>(async () => ({ runId: "run-a", status: "cancelled" })), cancelModelTraining: vi.fn<DesktopModelsClient["cancelModelTraining"]>(async () => ({ runId: "run-a", status: "cancelled" })), ...overrides } as DesktopModelsClient;
}
let training: ReturnType<typeof useModelTrainingFeature>;
let trainingObserver: ReturnType<typeof useTaskObservationManager>;
function TrainingProbe({ client, workspace = "workspace-a" }: { client: DesktopModelsClient; workspace?: string }) {
  trainingObserver = useTaskObservationManager();
  training = useModelTrainingFeature(client, workspace);
  return <NotificationTestHarness><TrainModelTab state={training} /></NotificationTestHarness>;
}
function TrainingShell(props: { client: DesktopModelsClient; workspace?: string }) { return <TaskObservationProvider><TrainingProbe {...props}/></TaskObservationProvider>; }
async function mountTraining(client: DesktopModelsClient, includeMoreFormats = false) {
  (window as any).desktopApi = {
    readApplicationSettings: async () => ({ ok: true, value: { values: [] } }),
    readPythonRuntimeStatus: async () => ({ ok: true, value: { healthy: true, activeTaskCount: 0 } }),
    browseArtifacts: vi.fn(async () => ({ ok: true, value: [
      { artifactId: "support-train", storageKey: "datasets/support-train.parquet", originalName: "support-train.parquet", artifactFamily: "dataset", mediaType: "application/vnd.apache.parquet" },
      { artifactId: "support-validation", storageKey: "datasets/support-validation.jsonl", originalName: "support-validation.jsonl", artifactFamily: "dataset", mediaType: "application/x-ndjson" },
      ...(includeMoreFormats ? [
        { artifactId: "examples-json", storageKey: "datasets/opaque", originalName: "examples", mediaType: "application/json" },
        { artifactId: "examples-csv", storageKey: "datasets/examples.CSV", mediaType: "application/octet-stream" },
        { artifactId: "unsupported", storageKey: "datasets/inert.png", mediaType: "image/png" },
      ] : []),
    ] })),
  };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  await act(async () => { root!.render(<TrainingShell client={client} />); await new Promise(done => setTimeout(done, 0)); });
}
function trainingButton(label: string) { const value = [...container!.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.trim() === label); expect(value).toBeTruthy(); return value!; }
function trainingField(label: string, selector: string) { const value = [...container!.querySelectorAll<HTMLLabelElement>("label")].find(element => element.textContent?.includes(label))?.control; expect(value?.matches(selector)).toBe(true); return value as HTMLInputElement & HTMLSelectElement; }
function changeTraining(field: HTMLInputElement | HTMLSelectElement, value: string) { const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value); field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); }
async function selectTrainingInputs() { await act(async () => container!.querySelectorAll<HTMLInputElement>('input[name="training-dataset"]').forEach(input => input.click())); }

it("connects every normal advanced and publication training field to its native label", async () => {
  const client = trainingClient(); await mountTraining(client);
  await act(async () => { training.setShowAdvanced(true); training.setHuggingFaceDestinationEnabled(true); });
  const fields = [...container!.querySelectorAll<HTMLInputElement | HTMLSelectElement>('select,input:not([name="training-dataset"])')];
  expect(fields).toHaveLength(25);
  for (const field of fields) {
    const labels = [...(field.labels ?? [])];
    expect(labels).toHaveLength(1);
    expect(labels[0].control).toBe(field);
    expect(labels[0].htmlFor).toBe(field.id);
    expect(field.id).not.toBe("");
    expect(labels[0].querySelector("button")).toBeNull();
  }
  expect(new Set(fields.map(field => field.id)).size).toBe(fields.length);
  expect(container!.querySelectorAll("label button")).toHaveLength(0);
  expect(client.trainModel).not.toHaveBeenCalled();
});

it("keeps native training label identities separate across mounted forms", async () => {
  const client = trainingClient(); await mountTraining(client);
  await act(async () => { root!.render(<><TrainingShell client={client} /><TrainingShell client={client} /></>); await new Promise(done => setTimeout(done, 0)); });
  const fields = [...container!.querySelectorAll<HTMLInputElement | HTMLSelectElement>('select,input:not([name="training-dataset"])')];
  expect(fields.length).toBeGreaterThan(40);
  expect(fields.every(field => Boolean(field.id))).toBe(true);
  expect(new Set(fields.map(field => field.id)).size).toBe(fields.length);
  for (const field of fields) {
    expect(field.labels).toHaveLength(1);
    expect(field.labels![0].control).toBe(field);
    expect(document.getElementById(field.labels![0].htmlFor)).toBe(field);
  }
  const before = fields.map(field => field.id);
  await act(async () => training.setSeed("9"));
  const currentFields = [...container!.querySelectorAll<HTMLInputElement | HTMLSelectElement>('select,input:not([name="training-dataset"])')];
  expect(currentFields.map(field => field.id)).toEqual(before);
  for (const field of currentFields) {
    expect(field.labels).toHaveLength(1);
    expect(field.labels![0].control).toBe(field);
    expect(document.getElementById(field.labels![0].htmlFor)).toBe(field);
  }
  expect(client.trainModel).not.toHaveBeenCalled();
});

it("keeps base model paths private and retains the exact selectable record identities", async () => {
  const local = { ...baseModel, modelId: undefined, displayName: "Named base", localPath: "synthetic-private-location" };
  const unnamed = { ...local, modelRecordId: "second-base", displayName: "" };
  const client = trainingClient({ listModels: vi.fn(async () => [local, unnamed]) });
  await mountTraining(client);
  const field = trainingField("Base model", "select");
  expect([...field.options].map(option => option.value)).toEqual(["", local.modelRecordId, unnamed.modelRecordId]);
  expect(field.options[1]!.textContent).toContain("Named base");
  expect(field.options[1]!.textContent).not.toContain(local.modelRecordId);
  expect(field.options[2]!.textContent).toContain(unnamed.modelRecordId);
  expect(field.textContent).not.toContain(local.localPath);
  await act(async () => changeTraining(field, unnamed.modelRecordId));
  expect(training.baseModelRecordId).toBe(unnamed.modelRecordId);
  expect(field.parentElement?.querySelector(".model-training-workflow__record")).toBeNull();
  expect(client.trainModel).not.toHaveBeenCalled();
});

it.each([undefined, "example/shared"])(
  "disambiguates matching model captions for provider %s without exposing local paths",
  async (modelId) => {
    const models = ["first", "second"].map((key) => ({
      ...baseModel,
      displayName: "Same base",
      modelRecordId: `record.${key}`,
      modelId,
      localPath: `private-location-${key}`,
      metadata: { localDirectory: `private-location-${key}`, revision: key },
    }));
    const client = trainingClient({ listModels: vi.fn(async () => models) });
    await mountTraining(client);
    const field = trainingField("Base model", "select");
    expect(Array.from(field.options, option => option.value)).toEqual(["", "record.first", "record.second"]);
    expect(field.textContent).not.toContain("private-location");
    for (const [index, row] of models.entries()) {
      const caption = field.options[index + 1]!.textContent!;
      expect(caption).toContain("Same base");
      expect(caption).toContain(row.modelRecordId);
      expect(caption).not.toContain(models[1 - index]!.modelRecordId);
      await act(async () => changeTraining(field, row.modelRecordId));
      expect(training.baseModelRecordId).toBe(row.modelRecordId);
      expect(field.value).toBe(row.modelRecordId);
      const selected = field.parentElement?.querySelector(".model-training-workflow__record");
      expect(selected?.textContent).toBe(`Selected record ID: ${row.modelRecordId}`);
      expect(selected?.textContent).not.toContain("private-location");
    }
    expect(client.trainModel).not.toHaveBeenCalled();
  },
);

it("associates dataset formats and task guidance without changing selection or starting work", async () => {
  const client = trainingClient();
  await mountTraining(client);
  const group = container!.querySelector<HTMLElement>('.model-training-workflow__datasets[role="group"]')!;
  expect(document.getElementById(group.getAttribute("aria-labelledby")!)?.textContent).toBe("Training datasets");
  expect(document.getElementById(group.getAttribute("aria-describedby")!)?.textContent).toContain("Parquet, JSONL, JSON or CSV");
  const field = trainingField("Training task", "select");
  expect(field.options.length).toBe(9);
  const id = field.getAttribute("aria-describedby")!;
  const descriptions = new Set<string>();
  field.focus();
  for (const option of Array.from(field.options)) {
    await act(async () => changeTraining(field, option.value));
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("aria-describedby")).toBe(id);
    expect(field.value).toBe(option.value);
    const text = document.getElementById(id)?.textContent?.trim() ?? "";
    expect(text.length).toBeGreaterThan(10);
    descriptions.add(text);
  }
  expect(descriptions.size).toBe(9);
  expect(training.selectedDatasetArtifactIds).toEqual([]);
  expect(client.trainModel).not.toHaveBeenCalled();
});

it("preserves the supported formats and exact selected dataset identities", async () => {
  const client = trainingClient();
  await mountTraining(client, true);
  const items = Array.from(container!.querySelectorAll<HTMLInputElement>('input[name="training-dataset"]'));
  expect(items.map(item => item.value)).toEqual(["support-train", "support-validation", "examples-json", "examples-csv"]);
  expect(items.every(item => !item.checked)).toBe(true);
  await act(async () => { items[3]!.click(); items[2]!.click(); });
  expect(training.selectedDatasetArtifactIds).toEqual(["examples-csv", "examples-json"]);
  expect(trainingButton("Start Training").disabled).toBe(false);
  expect(client.trainModel).not.toHaveBeenCalled();
});

it("keeps the stable task and method order and all supported combinations without starting work", async () => {
  const client = trainingClient();
  await mountTraining(client);
  await selectTrainingInputs();
  const task = trainingField("Training task", "select");
  const method = trainingField("Method", "select");
  expect(task.compareDocumentPosition(method) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(method.value).toBe("lora");
  expect(task.value).toBe("llm-instruction");
  const ids = Array.from(task.options, option => option.value);
  expect(ids).toEqual(["llm-instruction", "llm-classification", "llm-extraction", "llm-embedding",
    "llm-reranker", "diffusion-lora", "vision-classification", "vision-detection", "vision-segmentation"]);
  const methods = ["lora", "qlora", "full-finetune"];
  for (const id of ids) {
    const allowed = id === "diffusion-lora" ? ["lora"] : id.startsWith("vision-") ? ["lora", "full-finetune"] : methods;
    for (const previous of methods) {
      await act(async () => changeTraining(task, "llm-instruction"));
      await act(async () => changeTraining(method, previous));
      expect(method.value).toBe(previous);
      task.focus();
      await act(async () => changeTraining(task, id));
      expect(document.activeElement).toBe(task);
      expect(Array.from(method.options, option => option.value)).toEqual(methods);
      expect(Array.from(method.options).filter(option => !option.disabled).map(option => option.value)).toEqual(allowed);
      expect(method.value).toBe(allowed.includes(previous) ? previous : "lora");
      expect(training.method).toBe(method.value);
      const helpId = method.getAttribute("aria-describedby");
      if (allowed.length === methods.length) {
        expect(helpId).toBeNull();
      } else {
        expect(document.getElementById(helpId!)?.textContent).toBe(allowed.length === 1
          ? "This task supports LoRA only."
          : "This task supports LoRA and full fine-tuning. QLoRA is unavailable.");
      }
      expect(trainingButton("Start Training").disabled).toBe(false);
      expect(client.trainModel).not.toHaveBeenCalled();
    }
  }
});

it("opens field help without changing or submitting the training configuration", async () => {
  const client = trainingClient(); await mountTraining(client); await selectTrainingInputs();
  const label = [...container!.querySelectorAll<HTMLLabelElement>("label")].find(item => item.textContent?.trim() === "Base model");
  expect(label?.control).toBeInstanceOf(HTMLSelectElement);
  const help = label!.parentElement!.querySelector<HTMLButtonElement>('button[aria-expanded]');
  expect(help).toBeTruthy(); expect(help!.closest("label")).toBeNull(); expect(help!.type).toBe("button");
  const before = { base: training.baseModelRecordId, seed: training.seed, local: training.localDestinationEnabled, publish: training.huggingFaceDestinationEnabled };
  await act(async () => help!.click());
  expect(help!.getAttribute("aria-expanded")).toBe("true");
  expect({ base: training.baseModelRecordId, seed: training.seed, local: training.localDestinationEnabled, publish: training.huggingFaceDestinationEnabled }).toEqual(before);
  expect(client.trainModel).not.toHaveBeenCalled();
  expect(trainingButton("Start Training").disabled).toBe(false);
});

it.each([
  ["Store locally", "localDestinationEnabled"],
  ["Publish to Hugging Face", "huggingFaceDestinationEnabled"],
  ["Validate after training", "validateAfterTraining"],
] as const)("toggles %s from its caption while separate help cannot toggle or submit", async (caption, key) => {
  const client = trainingClient(); await mountTraining(client);
  const readLabel = () => [...container!.querySelectorAll<HTMLLabelElement>("label")].find(label => label.textContent?.trim() === caption)!;
  const label = readLabel(); expect(label).toBeTruthy();
  expect(label.control).toBeInstanceOf(HTMLInputElement);
  expect((label.control as HTMLInputElement).type).toBe("checkbox");
  expect(label.querySelector("button")).toBeNull();
  const before = training[key]; await act(async () => label.click());
  expect(training[key]).toBe(!before);
  expect((readLabel().control as HTMLInputElement).checked).toBe(!before);
  const help = readLabel().parentElement!.querySelector<HTMLButtonElement>('button[aria-expanded]');
  expect(help).toBeTruthy(); expect(help!.closest("label")).toBeNull(); expect(help!.type).toBe("button");
  await act(async () => help!.click());
  expect(help!.getAttribute("aria-expanded")).toBe("true");
  expect(training[key]).toBe(!before);
  expect((readLabel().control as HTMLInputElement).checked).toBe(!before);
  expect(client.trainModel).not.toHaveBeenCalled();
});

it.each(["llm-instruction", "llm-classification", "llm-extraction", "llm-embedding", "llm-reranker", "diffusion-lora", "vision-classification", "vision-detection", "vision-segmentation"] as const)("builds a two-dataset %s training request from the actual form", async task => {
  const client = trainingClient(); await mountTraining(client); await selectTrainingInputs();
  await act(async () => changeTraining(trainingField("Training task", "select"), task));
  expect(client.trainModel).not.toHaveBeenCalled();
  expect(trainingButton("Start Training").disabled).toBe(false);
  await act(async () => trainingButton("Start Training").click());
  expect(client.trainModel).toHaveBeenCalledTimes(1);
  expect(client.trainModel).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "workspace-a", trainingTask: task, baseModel: { modelRecordId: "support-base" }, datasets: [{ artifactId: "support-train", splitRole: "train", format: "parquet" }, { artifactId: "support-validation", splitRole: "validation", format: "jsonl" }], method: "lora", output: expect.objectContaining({ destination: { local: { enabled: true }, huggingFace: undefined }, registration: expect.objectContaining({ artifactForm: "adapter" }) }), validation: { enabled: true, expectedLoRA: true } }));
  expect(trainingButton("Save model")).toBeTruthy(); expect(client.saveModelTraining).not.toHaveBeenCalled();
});

it("preserves explicit zero seed and LoRA dropout", async () => {
  const client = trainingClient(); await mountTraining(client); await selectTrainingInputs();
  await act(async () => { training.setSeed("0"); training.setLoraDropout("0"); });
  await act(async () => trainingButton("Start Training").click());
  expect(client.trainModel).toHaveBeenCalledWith(expect.objectContaining({ commonParameters: expect.objectContaining({ seed: 0 }), advancedParameters: expect.objectContaining({ lora: expect.objectContaining({ dropout: 0 }) }) }));
});

it("admits one start before its busy render", async () => {
  const pending = deferred<DesktopModelTrainingResult>(), client = trainingClient({ trainModel: vi.fn(async () => pending.promise) }); await mountTraining(client); await selectTrainingInputs();
  try { await act(async () => { const start = trainingButton("Start Training"); start.click(); start.click(); }); expect(client.trainModel).toHaveBeenCalledTimes(1); }
  finally { await act(async () => pending.resolve(reviewRun())); }
});

it.each(["save", "discard"] as const)("admits one %s while review is pending", async action => {
  const pending = deferred<DesktopModelTrainingResult>(); const client = trainingClient({ saveModelTraining: vi.fn(async () => pending.promise), discardModelTraining: vi.fn(async () => pending.promise) });
  await mountTraining(client); await selectTrainingInputs(); await act(async () => trainingButton("Start Training").click());
  try { await act(async () => { const target = trainingButton(action === "save" ? "Save model" : "Discard model"); target.click(); target.click(); }); expect(action === "save" ? client.saveModelTraining : client.discardModelTraining).toHaveBeenCalledTimes(1); }
  finally { await act(async () => pending.resolve(action === "save" ? savedRun() : { runId: "run-a", status: "cancelled" })); }
});

it.each(["save", "discard"] as const)("retains review after foreign %s acknowledgement", async action => {
  const client = trainingClient({ saveModelTraining: vi.fn(async () => ({ ...savedRun(), runId: "foreign-run" })), discardModelTraining: vi.fn<DesktopModelsClient["discardModelTraining"]>(async () => ({ runId: "foreign-run", status: "cancelled" })) });
  await mountTraining(client); await selectTrainingInputs(); await act(async () => trainingButton("Start Training").click());
  await act(async () => trainingButton(action === "save" ? "Save model" : "Discard model").click());
  expect(training.result?.runId).toBe("run-a"); expect(training.result?.reviewPending).toBe(true); expect(training.canSubmit).toBe(false);
});

it("does not save an old review through a replaced client", async () => {
  const pending = deferred<DesktopModelTrainingResult>(), client = trainingClient({ saveModelTraining: vi.fn(async () => pending.promise) }), next = trainingClient();
  await mountTraining(client); await selectTrainingInputs(); await act(async () => trainingButton("Start Training").click()); await act(async () => trainingButton("Save model").click());
  await act(async () => root!.render(<TrainingShell client={next} />)); const before = vi.mocked(client.listModels).mock.calls.length;
  await act(async () => pending.resolve(savedRun())); expect(client.listModels).toHaveBeenCalledTimes(before); expect(training.result?.outputModel).toBeUndefined();
});

it("routes a safe training failure to Notifications without an inline error", async () => {
  const client = trainingClient({ trainModel: vi.fn(async () => { throw new Error("private-training-payload"); }) }); await mountTraining(client); await selectTrainingInputs(); await act(async () => trainingButton("Start Training").click());
  expect(readNotificationMessages(container!)).toEqual(expect.arrayContaining([expect.stringContaining("Training could not start")]));
  expect(container!.querySelector('[role="alert"]')).toBeNull(); expect(container!.textContent).not.toContain("private-training-payload");
});

it.each(["save", "discard"] as const)("retains review after nonterminal %s acknowledgement",async action=>{
  const unconfirmed:DesktopModelTrainingResult={runId:"run-a",status:"running"};const client=trainingClient({saveModelTraining:vi.fn(async()=>unconfirmed),discardModelTraining:vi.fn(async()=>unconfirmed)});
  await mountTraining(client);await selectTrainingInputs();await act(async()=>trainingButton("Start Training").click());await act(async()=>trainingButton(action==="save"?"Save model":"Discard model").click());
  expect(training.result?.reviewPending).toBe(true);expect(training.canSubmit).toBe(false);expect(trainingButton("Save model")).toBeTruthy();
});

it("retains review when a successful save has no registered output model",async()=>{
  const client=trainingClient({saveModelTraining:vi.fn<DesktopModelsClient["saveModelTraining"]>(async()=>({runId:"run-a",status:"succeeded",reviewPending:false}))});
  await mountTraining(client);await selectTrainingInputs();await act(async()=>trainingButton("Start Training").click());await act(async()=>trainingButton("Save model").click());expect(training.result?.reviewPending).toBe(true);
});

it("keeps a confirmed saved model successful if the inventory refresh fails",async()=>{
  let saved=false;const client=trainingClient({saveModelTraining:vi.fn(async()=>{saved=true;return savedRun();}),listModels:vi.fn(async()=>{if(saved)throw new Error("private-list-payload");return[baseModel];})});
  await mountTraining(client);await selectTrainingInputs();await act(async()=>trainingButton("Start Training").click());await act(async()=>trainingButton("Save model").click());
  expect(training.status).toBe("succeeded");expect(training.result?.outputModel?.modelRecordId).toBe("trained-support");expect(training.result?.reviewPending).toBe(false);expect(training.message).toContain("saved");expect(training.message).not.toContain("private-list-payload");
});

it("keeps observing a recovered task when a status reply names another run",async()=>{
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a","run-a");const client=trainingClient({readModelTrainingStatus:vi.fn(async()=>({...reviewRun(),runId:"foreign-run"}))});
  await mountTraining(client);expect(training.result).toBeUndefined();expect(training.canSubmit).toBe(false);expect(training.canStopTraining).toBe(true);expect(client.saveModelTraining).not.toHaveBeenCalled();
});

it("admits one stop request and retains a task after a foreign cancellation",async()=>{
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a","run-a");const pending=deferred<DesktopModelTrainingResult>();
  const client=trainingClient({readModelTrainingStatus:vi.fn<DesktopModelsClient["readModelTrainingStatus"]>(async()=>({runId:"run-a",status:"running"})),cancelModelTraining:vi.fn(async()=>pending.promise)});
  await mountTraining(client);
  try{await act(async()=>{const stop=trainingButton("Stop training");stop.click();stop.click();});expect(client.cancelModelTraining).toHaveBeenCalledTimes(1);}
  finally{await act(async()=>pending.resolve({runId:"foreign-run",status:"cancelled"}));}
  expect(training.canStopTraining).toBe(true);expect(training.result?.runId).not.toBe("foreign-run");expect(training.canSubmit).toBe(false);
});

it("does not overwrite a newer recovery identity with a retired start reply",async()=>{
  const pending=deferred<DesktopModelTrainingResult>(),client=trainingClient({trainModel:vi.fn(async()=>pending.promise)}),next=trainingClient({trainModel:vi.fn(async()=>({...reviewRun(),runId:"run-b"}))});
  await mountTraining(client);await selectTrainingInputs();await act(async()=>trainingButton("Start Training").click());
  await act(async()=>{root!.render(<TrainingShell client={next}/>);await new Promise(done=>setTimeout(done,0));});await selectTrainingInputs();await act(async()=>trainingButton("Start Training").click());
  expect(sessionStorage.getItem("ai-system-builder.training-task.v1:workspace-a")).toBe("run-b");
  await act(async()=>pending.resolve(reviewRun()));
  expect(sessionStorage.getItem("ai-system-builder.training-task.v1:workspace-a")).toBe("run-b");expect(training.result?.runId).toBe("run-b");expect(client.cancelModelTraining).not.toHaveBeenCalled();
});

it.each(["running","rejected"] as const)("keeps a confirmed review when an older stop is %s",async resolution=>{
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a","run-a");let terminal=false;
  const pending=deferred<DesktopModelTrainingResult>(),client=trainingClient({readModelTrainingStatus:vi.fn<DesktopModelsClient["readModelTrainingStatus"]>(async()=>terminal?reviewRun():{runId:"run-a",status:"running"}),cancelModelTraining:vi.fn(async()=>pending.promise)});
  await mountTraining(client);await act(async()=>trainingButton("Stop training").click());
  terminal=true;await act(async()=>{trainingObserver.invalidate({workspaceId:"workspace-a",family:"model-training"});await new Promise(done=>setTimeout(done,0));});
  expect(training.result?.reviewPending).toBe(true);expect(training.status).toBe("succeeded");
  expect(trainingButton("Save model").disabled).toBe(true);
  await act(async()=>{if(resolution==="running")pending.resolve({runId:"run-a",status:"running"});else pending.reject(new Error("private-old-stop"));});
  expect(training.result?.reviewPending).toBe(true);expect(training.status).toBe("succeeded");expect(trainingButton("Save model").disabled).toBe(false);expect(training.canSubmit).toBe(false);expect(container!.textContent).not.toContain("private-old-stop");
});

it("notifies an uncertain stop without hiding active task controls",async()=>{
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a","run-a");const client=trainingClient({readModelTrainingStatus:vi.fn<DesktopModelsClient["readModelTrainingStatus"]>(async()=>({runId:"run-a",status:"running"})),cancelModelTraining:vi.fn(async()=>{throw new Error("private-cancel-payload");})});
  await mountTraining(client);await act(async()=>trainingButton("Stop training").click());
  expect(training.canStopTraining).toBe(true);expect(readNotificationMessages(container!)).toEqual(expect.arrayContaining([expect.stringContaining("Stop could not be confirmed")]));expect(container!.querySelector('[role="alert"]')).toBeNull();expect(container!.textContent).not.toContain("private-cancel-payload");
});

it("shows bounded training counters without runtime text or the internal run identifier", async () => {
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a", "run-a");
  const client = trainingClient({ readModelTrainingStatus: vi.fn<DesktopModelsClient["readModelTrainingStatus"]>(async () => ({
    runId: "run-a", status: "running", progress: { message: "synthetic-private-runtime C:/synthetic-private/train.log", epoch: 1, totalEpochs: 2, batch: 3, totalBatches: 4 },
  })) });
  await mountTraining(client);
  expect(training.result?.runId).toBe("run-a");
  expect(container!.textContent).toContain("Epoch 1 of 2"); expect(container!.textContent).toContain("Batch 3 of 4");
  expect(container!.textContent).not.toContain("synthetic-private-runtime"); expect(container!.textContent).not.toContain("C:/synthetic-private");
  expect(container!.textContent).not.toContain("run-a");
  expect(training.canStopTraining).toBe(true); expect(training.canSubmit).toBe(false);
});

it.each([
  { epoch: -1, totalEpochs: 2 }, { epoch: 3, totalEpochs: 2 },
  { epoch: 0.5, totalEpochs: 2 }, { epoch: 0, totalEpochs: 0 },
  { epoch: Number.NaN, totalEpochs: 2 }, { epoch: 0, totalEpochs: Number.POSITIVE_INFINITY },
  { epoch: 0, totalEpochs: Number.MAX_SAFE_INTEGER + 1 }, { totalEpochs: 2 },
])("omits invalid epoch progress %j while retaining valid batch progress and task controls", async progress => {
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a", "run-a");
  const client = trainingClient({ readModelTrainingStatus: vi.fn<DesktopModelsClient["readModelTrainingStatus"]>(async () => ({
    runId: "run-a", status: "running", progress: { ...progress, batch: 0, totalBatches: 4 },
  })) });
  await mountTraining(client);
  expect(container!.textContent).toContain("Batch 0 of 4"); expect(training.message).not.toContain("Epoch");
  expect(training.canStopTraining).toBe(true); expect(training.canSubmit).toBe(false);
});

it("retains valid epoch progress when batch counters are invalid", async () => {
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a", "run-a");
  const client = trainingClient({ readModelTrainingStatus: vi.fn<DesktopModelsClient["readModelTrainingStatus"]>(async () => ({
    runId: "run-a", status: "queued", progress: { epoch: 0, totalEpochs: 2, batch: 5, totalBatches: 4 },
  })) });
  await mountTraining(client);
  expect(training.message).toContain("Training queued."); expect(training.message).toContain("Epoch 0 of 2");
  expect(training.message).not.toContain("Batch"); expect(training.canStopTraining).toBe(true);
});

it("keeps a fixed waiting message when no numeric progress is valid", async () => {
  sessionStorage.setItem("ai-system-builder.training-task.v1:workspace-a", "run-a");
  const client = trainingClient({ readModelTrainingStatus: vi.fn<DesktopModelsClient["readModelTrainingStatus"]>(async () => ({
    runId: "run-a", status: "running", progress: { message: "synthetic-private-progress", epoch: -1, totalEpochs: 2, batch: 2, totalBatches: 1 },
  })) });
  await mountTraining(client);
  expect(training.message).toBe("Training running. Waiting for runtime progress.");
  expect(container!.textContent).not.toContain("synthetic-private-progress"); expect(training.canStopTraining).toBe(true);
});

it("shows report availability without a local path and keeps explicit model review", async () => {
  const client = trainingClient({ trainModel: vi.fn(async () => ({ ...reviewRun(), validationReportPath: "C:/synthetic-private/report.json" })) });
  await mountTraining(client); await selectTrainingInputs(); await act(async () => trainingButton("Start Training").click());
  expect(container!.textContent).toContain("Validation report is available.");
  expect(container!.textContent).not.toContain("C:/synthetic-private"); expect(container!.textContent).not.toContain("report.json");
  const actions = container!.querySelector<HTMLElement>('[role="group"][aria-label="Trained model review actions"]')!;
  const note = document.getElementById(actions.getAttribute("aria-describedby")!);
  expect(note?.textContent).toContain("Save or discard this result");
  expect(actions.contains(note)).toBe(true);
  expect(actions.contains(trainingButton("Save model"))).toBe(true);
  expect(actions.contains(trainingButton("Discard model"))).toBe(true);
  expect(trainingButton("Start Training").disabled).toBe(true);
  expect(trainingButton("Save model")).toBeTruthy(); expect(trainingButton("Discard model")).toBeTruthy();
  expect(client.saveModelTraining).not.toHaveBeenCalled(); expect(client.discardModelTraining).not.toHaveBeenCalled();
});

it.each([
  ["succeeded", "Training completed."], ["failed", "Training failed."], ["cancelled", "Training cancelled."],
] as const)("uses fixed %s terminal copy without stale progress", async (status, message) => {
  const client = trainingClient({ trainModel: vi.fn(async () => ({ runId: "run-a", status, progress: { message: "synthetic-private-terminal", epoch: 1, totalEpochs: 2 } })) });
  await mountTraining(client); await selectTrainingInputs(); await act(async () => trainingButton("Start Training").click());
  expect(training.status).toBe(status); expect(training.message).toBe(message);
  expect(container!.textContent).not.toContain("synthetic-private-terminal"); expect(training.message).not.toContain("Epoch");
  expect(training.canStopTraining).toBe(false); expect(client.saveModelTraining).not.toHaveBeenCalled();
});

it("chooses and submits the prepared text model from the real client's path-free inventory", async () => {
  const list = vi.fn(async () => ({ ok: true, value: { models: [
    { ...baseModel, modelRecordId: "newer-text", createdAt: "2026-10-01", localPath: "C:/synthetic-private/newer" },
    { ...baseModel, modelRecordId: "newer-image", inferenceMode: "text-to-image", taskTags: [], createdAt: "2026-10-23", localPath: "C:/synthetic-private/newer-image" },
    { ...baseModel, modelRecordId: "prepared-text", createdAt: "2026-01-01", metadata: { source: "dataset-preparation" }, localPath: "C:/synthetic-private/prepared" },
    { ...baseModel, modelRecordId: "remote-reference", createdAt: "2026-10-20", lifecycleStatus: "saved-reference", localPath: undefined },
    { ...baseModel, modelRecordId: "adapter-only", createdAt: "2026-10-20", artifactForm: "adapter", localPath: "C:/synthetic-private/adapter" },
  ] } }));
  Object.assign(window, { desktopApi: { listModels: list } });
  const actualClient = createDesktopModelsClient();
  const client = trainingClient({ listModels: actualClient.listModels });
  await mountTraining(client); await selectTrainingInputs();
  expect(list).toHaveBeenCalledWith({ workspaceId: "workspace-a" });
  expect(training.models.find(model => model.modelRecordId === "prepared-text")).toMatchObject({ localFilesAvailable: true });
  expect(training.models.every(model => model.localPath === undefined)).toBe(true);
  expect(training.baseModelRecordId).toBe("prepared-text");
  expect(trainingButton("Start Training").disabled).toBe(false);
  await act(async () => trainingButton("Start Training").click());
  expect(client.trainModel).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "workspace-a", baseModel: { modelRecordId: "prepared-text" } }));
  expect(JSON.stringify(vi.mocked(client.trainModel).mock.calls)).not.toContain("synthetic-private");
  expect(container!.textContent).not.toContain("C:/synthetic-private");
});

it("does not choose a remote reference or an adapter as the installed training default", async () => {
  Object.assign(window, { desktopApi: { listModels: vi.fn(async () => ({ ok: true, value: { models: [
    { ...baseModel, modelRecordId: "remote-reference", localPath: undefined, lifecycleStatus: "saved-reference" },
    { ...baseModel, modelRecordId: "adapter-only", localPath: "C:/synthetic-private/adapter", artifactForm: "adapter" },
  ] } })) } });
  const actualClient = createDesktopModelsClient(); const client = trainingClient({ listModels: actualClient.listModels });
  await mountTraining(client); await selectTrainingInputs();
  expect(training.baseModelRecordId).toBe(""); expect(trainingButton("Start Training").disabled).toBe(true);
  expect(client.trainModel).not.toHaveBeenCalled(); expect(container!.textContent).not.toContain("C:/synthetic-private");
});

it("retains the newest installed nontext fallback when no local text model exists", async () => {
  Object.assign(window, { desktopApi: { listModels: vi.fn(async () => ({ ok: true, value: { models: [
    { ...baseModel, modelRecordId: "older-image", inferenceMode: "text-to-image", taskTags: [], createdAt: "2026-01-01", localPath: "C:/synthetic-private/older-image" },
    { ...baseModel, modelRecordId: "newer-image", inferenceMode: "text-to-image", taskTags: [], createdAt: "2026-10-01", localPath: "C:/synthetic-private/newer-image" },
  ] } })) } });
  const actualClient = createDesktopModelsClient(); const client = trainingClient({ listModels: actualClient.listModels });
  await mountTraining(client);
  expect(training.baseModelRecordId).toBe("newer-image"); expect(container!.textContent).not.toContain("C:/synthetic-private");
});
