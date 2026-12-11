import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createFrontierAssistantRequest, createFrontierAssistantSuccess, FRONTIER_ASSISTANT_VERSION,
  type FrontierAssistantRequest, type FrontierAssistantView} from "../../../../../../../modules/contracts/frontier-assistant";
import {isHeadlessHostIncarnationId} from "../../../../../../../modules/contracts/headless";
import type {WorkspaceId} from "../../../../../../../modules/contracts/workspace";
import {createDesktopAssistantClient} from "../api/desktopAssistantClient";
import {ASSISTANT_DELIVERY_TIMEOUT_MS} from "../../../../../../../modules/ui/shared/assistant/assistantClient";

const workspaceId = "workspace.fixture" as WorkspaceId;
function fixture() {
  const hostIncarnationId = randomUUID(); assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const view: FrontierAssistantView = {version: FRONTIER_ASSISTANT_VERSION, hostIncarnationId, workspaceId,
    sessionId: randomUUID(), provider: "openai", modelId: "gpt-4.1-mini", revision: 1, phase: "idle"};
  const input = () => createFrontierAssistantRequest({version: FRONTIER_ASSISTANT_VERSION, workspaceId, kind: "open"}, randomUUID());
  return {view, input};
}

test("the renderer uses the original preload receiver and returns only a correlated strict reply", async () => {
  const f = fixture(); let receiver: unknown, calls = 0;
  const bridge = {async executeAssistant(this: unknown, request: FrontierAssistantRequest) {
    receiver = this; calls++; return createFrontierAssistantSuccess(request, f.view);
  }};
  const client = createDesktopAssistantClient(() => bridge);
  assert.equal(client.isCurrent(), true);
  const result = await client.execute(f.input());
  assert.ok(result && typeof result === "object" && "ok" in result && result.ok);
  assert.equal(receiver, bridge); assert.equal(calls, 1);
  assert.equal(await client.execute({privateProviderKey: "inert fixture"} as never), undefined);
  assert.equal(calls, 1);
});

test("replacement preload objects or methods cannot become the original client", async () => {
  const f = fixture(); let calls = 0;
  const original = {async executeAssistant(request: FrontierAssistantRequest) {calls++; return createFrontierAssistantSuccess(request, f.view);}};
  let bridge = original; const client = createDesktopAssistantClient(() => bridge);
  bridge = {...original}; assert.equal(await client.execute(f.input()), undefined); assert.equal(calls, 0);
  bridge = original;
  original.executeAssistant = async () => {throw new Error("replacement must not run");};
  assert.equal(client.isCurrent(), false); assert.equal(await client.execute(f.input()), undefined);
});

test("reply corruption, document loss and private exceptions are withheld", async () => {
  for (const kind of ["correlation", "throw", "retire"] as const) {
    const f = fixture(); let client: ReturnType<typeof createDesktopAssistantClient>;
    const bridge = {async executeAssistant(request: FrontierAssistantRequest) {
      if (kind === "throw") throw new Error("private bridge payload");
      if (kind === "retire") client.dispose();
      return createFrontierAssistantSuccess(kind === "correlation" ? f.input() : request, f.view);
    }};
    client = createDesktopAssistantClient(() => bridge);
    assert.equal(await client.execute(f.input()), undefined, kind);
  }
});

test("missing preload and local disposal do not throw or send Stop", async () => {
  const f = fixture(); let calls = 0;
  const unavailable = createDesktopAssistantClient(() => {throw new Error("not ready");});
  assert.equal(unavailable.isCurrent(), false); assert.equal(await unavailable.execute(f.input()), undefined);
  const client = createDesktopAssistantClient(() => ({async executeAssistant(request) {calls++; return createFrontierAssistantSuccess(request, f.view);}}));
  client.dispose(); assert.equal(await client.execute(f.input()), undefined); assert.equal(calls, 0);
});

test("a hung preload acknowledgment is bounded without releasing or cancelling its original work", async context => {
  context.mock.timers.enable({apis: ["setTimeout"]});
  const f = fixture(); let rejectOriginal!: (value: Error) => void, calls = 0;
  const original = new Promise<never>((_, reject) => {rejectOriginal = reject;});
  const bridge = {async executeAssistant() {calls++; return original;}};
  const client = createDesktopAssistantClient(() => bridge);
  const result = client.execute(f.input());
  context.mock.timers.tick(ASSISTANT_DELIVERY_TIMEOUT_MS);
  assert.equal(await result, undefined); assert.equal(calls, 1);
  rejectOriginal(new Error("private late response")); await Promise.resolve();
  assert.equal(calls, 1); assert.equal(client.isCurrent(), true);
});

test("the local wait budget and document disposal settle only delivery promises", async () => {
  const f = fixture(); let calls = 0;
  const bridge = {executeAssistant() {calls++; return new Promise<never>(() => {});}};
  const client = createDesktopAssistantClient(() => bridge);
  const pending = Array.from({length: 8}, () => client.execute(f.input()));
  const denied = await client.execute(f.input());
  assert.ok(denied && typeof denied === "object" && "ok" in denied && !denied.ok);
  client.dispose(); assert.ok((await Promise.all(pending)).every(value => value === undefined));
  assert.equal(calls, 8); assert.equal(client.isCurrent(), false);
});
