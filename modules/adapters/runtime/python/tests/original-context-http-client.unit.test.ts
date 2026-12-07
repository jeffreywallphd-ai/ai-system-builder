import assert from "node:assert/strict";
import test from "node:test";
import {createPythonRuntimeHttpClient, OriginalContextCapabilityUnavailable} from "../client/createPythonRuntimeHttpClient";
import {captureOriginalContextTaskRequest, ORIGINAL_CONTEXT_CAPABILITY, ORIGINAL_CONTEXT_DATA_BYTES} from "../client/originalContextTaskSession";
import * as fixedFactories from "../client/originalTaskSession";
import {capturePassiveModelData} from "../client/modelDownloadManifest";
import {CONTEXT_GENERATION_LIMITS as limits} from "../../../../contracts/context-management";

const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-07T00:00:00.000Z"};
const authorizationToken = "synthetic-private-context-auth-32bytes";
function request(content = "Synthetic Context") {
  return {requestId: "context-client-1", taskType: "generate-context-artifact", metadata: {workspaceId: "workspace.1"},
    payload: {workspaceId: "workspace.1", kind: "markdown-context-pack", name: "Synthetic Context", sources: [],
      manualEntries: [{id: "entry.1", title: "Synthetic", content, digest: "sha256:" + "a".repeat(64)}],
      chunking: {strategy: "fixed-length", chunkCharacters: 128, overlapCharacters: 0},
      contextPack: {inputMode: "manual", method: "none"}, runtime: {runtimeWorkingDirectory: "synthetic-owned"}}};
}
function fixture(options: {owned?: boolean; healthy?: boolean; capability?: boolean; foreign?: boolean; malformed?: boolean} = {}) {
  const calls: {path: string; body: any}[] = [];
  let active = true;
  let hook: ((path: string, body: any) => Response | undefined | Promise<Response | undefined>) | undefined;
  const client = createPythonRuntimeHttpClient({baseUrl: "http://127.0.0.1:43112", authorizationToken,
    ...(options.owned === false ? {} : {captureProcessOwnership: () => () => {if (!active) throw new Error("Synthetic retired launch.");}}),
    fetchImplementation: (async (url: unknown, init?: RequestInit) => {
      const path = new URL(String(url)).pathname, body = init?.body ? JSON.parse(String(init.body)) : undefined;
      assert.equal((init?.headers as Record<string, string>).authorization, "Bearer " + authorizationToken);
      calls.push({path, body});
      const overridden = await hook?.(path, body); if (overridden) return overridden;
      if (path === "/health") return Response.json({healthy: options.healthy !== false,
        status: {status: "ready", ...runtime, ...(options.malformed ? {workerStartedAt: "invalid"} : {})}});
      if (path === "/capabilities") return Response.json({runtimeId: options.foreign ? "foreign" : runtime.runtimeId,
        capabilities: options.capability === false ? [] : [ORIGINAL_CONTEXT_CAPABILITY]});
      if (path === "/tasks/start") return Response.json({requestId: body.requestId, taskType: body.taskType, accepted: true,
        status: "running", metadata: {runtimeId: runtime.runtimeId, workspaceId: body.metadata.workspaceId}});
      if (path.endsWith("/completion")) {const {release, ...binding} = body; return Response.json({...binding, settled: true, released: release});}
      if (path.endsWith("/read")) return Response.json({requestId: body.requestId, taskType: body.taskType, status: "succeeded",
        data: {synthetic: true}, metadata: {runtimeId: runtime.runtimeId, workspaceId: body.workspaceId}});
      if (path.endsWith("/cancel")) return Response.json({requestId: body.requestId, taskType: body.taskType, status: "running",
        cancelled: false, metadata: {runtimeId: runtime.runtimeId}});
      throw new Error("Unexpected private endpoint.");
    }) as never});
  return {client, calls, hook(value: typeof hook) {hook = value;}, retire() {active = false;},
    async prepare(raw = request()) {return (await client.captureOriginalContextTaskSession!()).prepare(raw);}};
}

test("fixed factory module exposes no configurable purpose or proof factory", () => {
  assert.equal("createOriginalSession" in fixedFactories, false);
  assert.equal("createOriginalTaskSession" in fixedFactories, false);
  assert.equal(typeof fixedFactories.createOriginalContextTaskSession, "function");
  assert.equal(typeof fixedFactories.createOriginalConversationTaskSession, "function");
  assert.equal(ORIGINAL_CONTEXT_DATA_BYTES, limits.maximumPackageEntryBytes);
  assert.throws(() => capturePassiveModelData("x".repeat(limits.maximumManualEntryCharacters)));
});

test("reserved dot segments refuse before issue while normal dotted Context IDs stay reachable", async () => {
  for (const requestId of [".", ".."]) {
    const f = fixture(); await assert.rejects(f.prepare({...request(), requestId}));
    assert.equal(f.calls.filter(call => call.path === "/tasks/start").length, 0);
  }
  const f = fixture(), task = await f.prepare({...request(), requestId: "normal..context.1"});
  assert.equal((await task.start()).kind, "accepted"); assert.equal(await task.refreshSettlement(), true);
  assert.ok(f.calls.some(call => call.path === "/tasks/normal..context.1/context/completion"));
});

test("legal 200k entries, aggregate 1M, Unicode and JSON escapes retain exact bytes before one issue", async () => {
  for (const character of ["界", "\0"]) {
    const raw = request(), f = fixture();
    raw.payload.manualEntries = Array.from({length: 5}, (_, at) => ({id: "entry." + at, title: "Synthetic",
      content: character.repeat(limits.maximumManualEntryCharacters), digest: "sha256:" + "a".repeat(64)}));
    const expected = raw.payload.manualEntries.map(entry => entry.content);
    assert.equal(expected.reduce((n, text) => n + text.length, 0), limits.maximumAggregateManualCharacters);
    const task = await f.prepare(raw); raw.payload.manualEntries[0].content = "changed after capture";
    assert.equal((await task.start()).kind, "accepted");
    const starts = f.calls.filter(call => call.path === "/tasks/start"); assert.equal(starts.length, 1);
    assert.deepEqual(starts[0].body.payload.manualEntries.map((entry: any) => entry.content), expected);
    assert.ok(Buffer.byteLength(JSON.stringify(starts[0].body), "utf8") < ORIGINAL_CONTEXT_DATA_BYTES);
    assert.equal(starts[0].body.originalCompletion.taskType, "generate-context-artifact");
    assert.equal(starts[0].body.originalCompletion.operation, "generate");
    assert.equal(await task.refreshSettlement(), true);
  }
});

test("manual count, per-entry, aggregate and actual escaped-wire overflow refuse before model effects", async () => {
  const tooLong = request("x".repeat(limits.maximumManualEntryCharacters + 1));
  const tooMany = request(); tooMany.payload.manualEntries = Array.from({length: limits.maximumManualEntryCount + 1}, () => tooMany.payload.manualEntries[0]);
  const aggregate = request(); aggregate.payload.manualEntries = Array.from({length: 6}, () => ({...aggregate.payload.manualEntries[0], content: "x".repeat(200_000)}));
  const wire = request() as any;
  wire.metadata.padding = Array.from({length: 8}, () => "\0".repeat(200_000));
  assert.ok(Buffer.byteLength(JSON.stringify(wire), "utf8") > ORIGINAL_CONTEXT_DATA_BYTES);
  for (const raw of [tooLong, tooMany, aggregate, wire]) {
    assert.throws(() => captureOriginalContextTaskRequest(raw));
    const f = fixture(); await assert.rejects(f.prepare(raw));
    assert.equal(f.calls.filter(call => call.path === "/tasks/start").length, 0);
  }
});

test("Context passive capture refuses arrays, depth, hooks, proxies and cycles without invoking them", () => {
  let callbacks = 0;
  const accessor = request() as any; Object.defineProperty(accessor.payload, "name", {enumerable: true, get() {callbacks++; return "unsafe";}});
  const proxy = new Proxy(request(), {get() {callbacks++; throw new Error("unsafe");}});
  const cycle = request() as any; cycle.metadata.loop = cycle;
  const hook = request() as any; hook.payload.toJSON = () => {callbacks++; return {};};
  const depth = request() as any; let cursor = depth.metadata;
  for (let at = 0; at <= limits.maximumPackageEntryCount; at++) cursor = cursor.next = {};
  const array = request() as any; array.metadata.large = new Array(limits.maximumChunkCount + 1);
  for (const raw of [accessor, proxy, cycle, hook, depth, array]) assert.throws(() => captureOriginalContextTaskRequest(raw));
  assert.equal(callbacks, 0);
});

test("only healthy owned exact-incarnation missing capability is typed pre-issue unavailability", async () => {
  const absent = fixture({capability: false});
  await assert.rejects(absent.prepare(), OriginalContextCapabilityUnavailable);
  for (const options of [{owned: false}, {healthy: false, capability: false}, {foreign: true, capability: false}, {malformed: true, capability: false}]) {
    const f = fixture(options);
    await assert.rejects(f.prepare(), error => error instanceof Error && !(error instanceof OriginalContextCapabilityUnavailable));
    assert.equal(f.calls.filter(call => call.path === "/tasks/start").length, 0);
  }
});

test("original health and capability methods/receiver are captured before startup awaits", async () => {
  const f = fixture(); let foreignCalls = 0;
  f.hook(path => {
    if (path === "/health") Object.defineProperty(f.client, "getCapabilities", {configurable: true,
      get() {foreignCalls++; throw new Error("Foreign method getter.");}});
    return undefined;
  });
  const task = await f.prepare(); assert.equal(foreignCalls, 0);
  assert.equal((await task.start()).kind, "accepted");
  assert.equal(f.calls.filter(call => call.path === "/capabilities").length, 1);
});

test("query selection snapshots exact task/suboperation/workspace and refuses cross-purpose proof", async () => {
  const raw = {requestId: "context-client-1", taskType: "context-artifact-operation", metadata: {workspaceId: "workspace.1"},
    payload: {workspaceId: "workspace.1", operation: "query", artifactId: "artifact.1", localPath: "synthetic-owned.zip",
      mediaType: "application/vnd.ai-system-builder.rag-database+lancedb+zip", digest: "sha256:" + "a".repeat(64), sizeBytes: 1,
      query: "Synthetic query", maximumResults: 3, runtime: {runtimeWorkingDirectory: "synthetic-owned"}}};
  const f = fixture(), session = await f.client.captureOriginalContextTaskSession!(), task = session.prepare(raw);
  raw.payload.operation = "inspect-artifact"; assert.equal((await task.start()).kind, "accepted");
  assert.equal(f.calls.find(call => call.path === "/tasks/start")?.body.originalCompletion.operation, "query");
  for (const key of ["taskType", "operation", "version"] as const) {
    f.hook((path, body) => path.endsWith("/completion") ? Response.json({...body, release: undefined,
      [key]: key === "taskType" ? "generate-context-artifact" : key === "operation" ? "generate" : "original-conversation-completion-v1",
      settled: true, released: false}) : undefined);
    await assert.rejects(task.refreshSettlement()); assert.equal(task.isSettled(), false);
  }
  assert.equal(f.calls.filter(call => call.path === "/tasks/start").length, 1);
});

test("Context business reads above 64 KiB stay bounded while metadata keeps its 4096-byte frame", async () => {
  const f = fixture(), task = await f.prepare(); await task.start();
  const text = "界".repeat(100_000);
  f.hook((path, body) => path.endsWith("/read") ? Response.json({requestId: body.requestId, taskType: body.taskType,
    status: "succeeded", data: {synthetic: text}, metadata: {runtimeId: runtime.runtimeId, workspaceId: body.workspaceId}}) : undefined);
  assert.deepEqual((await task.read()).data, {synthetic: text});
  let cancelled = 0;
  f.hook(path => path.endsWith("/completion") ? new Response(new ReadableStream<Uint8Array>({
    start(controller) {controller.enqueue(new TextEncoder().encode("x".repeat(4097)));}, cancel() {cancelled++;},
  })) : undefined);
  await assert.rejects(task.refreshSettlement()); assert.equal(task.isSettled(), false); assert.equal(cancelled, 1);
  assert.equal(f.calls.filter(call => call.path === "/tasks/start").length, 1);
});
