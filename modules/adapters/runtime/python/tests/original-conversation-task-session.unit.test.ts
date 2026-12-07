import assert from "node:assert/strict";
import test from "node:test";
import {createPythonRuntimeHttpClient} from "../client/createPythonRuntimeHttpClient";
import {ORIGINAL_CONVERSATION_CAPABILITY} from "../client/originalConversationTaskSession";

const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-07T00:00:00.000Z"};
const auth = "synthetic-original-conversation-token-32bytes";
const request = () => ({requestId: "conversation-original-1", taskType: "conversation-text-generation",
  payload: {messages: [{role: "user", content: "Synthetic prompt"}], selectedModelId: "fixture/model"},
  metadata: {workspaceId: "workspace.1"}, timeoutMs: 1000});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};

test("owned conversation framing preserves legal multibyte and escaped responses above 64 KiB", async () => {
  for (const text of ["界".repeat(24_000), "\0".repeat(24_000)]) {
    const f = fixture(), task = await f.prepare(); await task.start();
    f.hook((path, body) => path.endsWith("/read") ? Response.json({requestId: body.requestId,
      taskType: "conversation-text-generation", status: "succeeded", data: {assistantResponseText: text},
      metadata: {runtimeId: runtime.runtimeId, workspaceId: body.workspaceId}}) : undefined);
    assert.ok(Buffer.byteLength(JSON.stringify({assistantResponseText: text}), "utf8") > 64 * 1024);
    assert.deepEqual((await task.read()).data, {assistantResponseText: text});
    f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  }
});

test("reserved dot segments refuse before issue while normal dotted conversation IDs stay reachable", async () => {
  for (const requestId of [".", ".."]) {
    const f = fixture(), session = await f.client.captureOriginalConversationTaskSession();
    assert.throws(() => session.prepare({...request(), requestId}));
    assert.equal(f.calls.filter(call => call.path === "/tasks/start").length, 0);
  }
  const f = fixture(), session = await f.client.captureOriginalConversationTaskSession();
  const task = session.prepare({...request(), requestId: "normal..conversation.1"});
  assert.equal((await task.start()).kind, "accepted"); f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.ok(f.calls.some(call => call.path === "/tasks/normal..conversation.1/conversation/completion"));
});

function fixture(options: {owned?: boolean; healthy?: boolean; capability?: boolean; foreignRuntime?: boolean} = {}) {
  const calls: {path: string; body: any}[] = [];
  let active = true, nativeDone = false, lostStart = false, lostRelease = false;
  let hook: ((path: string, body: any) => Response | Promise<Response | undefined> | undefined) | undefined;
  let credentialHook: (() => void) | undefined;
  const client = createPythonRuntimeHttpClient({baseUrl: "http://127.0.0.1:43111", authorizationToken: auth,
    authorizationTokenProvider: () => {credentialHook?.(); return auth;},
    ...(options.owned === false ? {} : {captureProcessOwnership: () => () => {if (!active) throw new Error("Original launch stopped.");}}),
    fetchImplementation: (async (url: unknown, init?: RequestInit) => {
      const path = new URL(String(url)).pathname, body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({path, body}); assert.equal((init?.headers as Record<string, string>).authorization, "Bearer " + auth);
      if (path === "/health") return Response.json({healthy: options.healthy !== false,
        status: {status: "ready", ...runtime}});
      if (path === "/capabilities") return Response.json({runtimeId: options.foreignRuntime ? "foreign" : runtime.runtimeId,
        capabilities: options.capability === false ? [] : [ORIGINAL_CONVERSATION_CAPABILITY]});
      const overridden = await hook?.(path, body); if (overridden) return overridden;
      if (path === "/tasks/start") {
        if (lostStart) throw new Error("PRIVATE-lost-start");
        return Response.json({requestId: body.requestId, taskType: body.taskType, accepted: true,
          status: "running", metadata: {workspaceId: body.metadata.workspaceId, runtimeId: runtime.runtimeId}});
      }
      assert.equal(body.token, calls.find(c => c.path === "/tasks/start")?.body.originalCompletion.token);
      if (path.endsWith("/completion")) {
        if (body.release && lostRelease) throw new Error("PRIVATE-lost-release");
        const {release, ...binding} = body;
        return Response.json({...binding, settled: nativeDone, released: release && nativeDone});
      }
      if (path.endsWith("/read")) return Response.json({requestId: body.requestId, taskType: "conversation-text-generation",
        status: "succeeded", data: {assistantResponseText: "Synthetic result"}, metadata: {runtimeId: runtime.runtimeId, workspaceId: body.workspaceId}});
      if (path.endsWith("/cancel")) return Response.json({requestId: body.requestId, status: "running", cancelled: false,
        metadata: {runtimeId: runtime.runtimeId}});
      throw new Error("Unexpected transport.");
    }) as never});
  return {client, calls, finish() {nativeDone = true;}, retire() {active = false;}, loseStart() {lostStart = true;},
    loseRelease() {lostRelease = true;}, hook(value: typeof hook) {hook = value;}, credentialHook(value: typeof credentialHook) {credentialHook = value;},
    async prepare() {return (await client.captureOriginalConversationTaskSession()).prepare(request());}};
}

test("original session requires owned healthy exact-capability runtime before effects", async () => {
  for (const options of [{owned: false}, {healthy: false}, {capability: false}, {foreignRuntime: true}]) {
    const f = fixture(options); await assert.rejects(f.prepare());
    assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 0);
  }
});

test("capture is passive and fixed; one prepare and one dispatch cannot repeat an uncertain issue", async () => {
  const f = fixture(), session = await f.client.captureOriginalConversationTaskSession(), input = request();
  const task = session.prepare(input); input.payload.messages[0].content = "changed later";
  await assert.rejects(task.read()); await assert.rejects(task.cancel()); await assert.rejects(task.refreshSettlement());
  assert.throws(() => session.prepare(request())); f.loseStart();
  assert.deepEqual(await task.start(), {kind: "unconfirmed"}); await assert.rejects(task.start());
  await assert.rejects(task.read()); assert.equal(task.isSettled(), false);
  const starts = f.calls.filter(c => c.path === "/tasks/start"); assert.equal(starts.length, 1);
  assert.equal(starts[0].body.payload.messages[0].content, "Synthetic prompt");
  f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("business result, cancellation and return do not settle an original native invocation", async () => {
  const f = fixture(), task = await f.prepare(); assert.equal((await task.start()).kind, "accepted");
  assert.equal((await task.read()).status, "succeeded"); assert.equal((await task.cancel()).cancelled, false);
  assert.equal(task.isSettled(), false); assert.equal(await task.refreshSettlement(), false);
  f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  const calls = f.calls.length; f.retire(); assert.equal(task.isSettled(), true); assert.equal(await task.refreshSettlement(), true);
  assert.equal(f.calls.length, calls); await assert.rejects(task.read()); await assert.rejects(task.cancel());
});

test("single-flight physical refresh keeps first proof pending until original read and cancel finish", async () => {
  for (const operation of ["read", "cancel"] as const) {
    const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
    const held = deferred(), entered = deferred(), physical = deferred(), physicalEntered = deferred();
    f.hook(async (path, body) => {
      if (path.endsWith("/" + operation)) {entered.release(); await held.promise;}
      if (path.endsWith("/completion") && !body.release) {physicalEntered.release(); await physical.promise;}
      return undefined;
    });
    const business = task[operation](); await entered.promise;
    const first = task.refreshSettlement(), second = task.refreshSettlement(); assert.equal(first, second);
    await physicalEntered.promise; assert.equal(task.isSettled(), false); physical.release();
    assert.equal(await first, true); assert.equal(task.isSettled(), false);
    held.release(); await business; assert.equal(task.isSettled(), true);
  }
});

test("original launch withdrawal and foreign proof cannot earn first physical credit", async () => {
  for (const mode of ["retire", "token", "workspace", "incarnation", "extra", "coerce"] as const) {
    const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
    f.hook((path, body) => {
      if (!path.endsWith("/completion")) return;
      if (mode === "retire") {f.retire(); return Response.json({});}
      const {release, ...binding} = body;
      return Response.json({...binding, settled: true, released: false,
        ...(mode === "token" ? {token: "foreign"} : mode === "workspace" ? {workspaceId: "foreign"} :
          mode === "incarnation" ? {workerStartedAt: "2020-01-01T00:00:00.000Z"} : mode === "extra" ? {extra: true} : {settled: 1})});
    });
    await assert.rejects(task.refreshSettlement()); assert.equal(task.isSettled(), false);
  }
});

test("known native fact survives lost release ACK without model retry or renewed business permission", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); await task.read(); f.finish(); f.loseRelease();
  assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  assert.deepEqual(f.calls.filter(c => !["/health", "/capabilities"].includes(c.path)).map(c => c.path),
    ["/tasks/start", "/tasks/conversation-original-1/conversation/read", "/tasks/conversation-original-1/conversation/completion", "/tasks/conversation-original-1/conversation/completion"]);
});

test("the original actor fence runs after token preparation and before the one fetch", async () => {
  const f = fixture(); let actor = true, fences = 0;
  const session = await f.client.captureOriginalConversationTaskSession(() => {fences++; if (!actor) throw new Error("Actor retired.");});
  const task = session.prepare(request());
  f.credentialHook(() => {actor = false;});
  assert.equal((await task.start()).kind, "not-dispatched"); assert.equal(fences, 1); assert.equal(task.isSettled(), true);
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 0); await assert.rejects(task.start());
});

test("original physical completion retains its native result until the private receiver observes terminal data", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
  assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  assert.equal(f.calls.filter(c => c.path.endsWith("/completion") && c.body.release).length, 0);
  await task.read(); assert.equal(f.calls.filter(c => c.path.endsWith("/completion") && c.body.release).length, 1);
});

test("passive malformed requests reject getters, proxies, extra capabilities and wrong family before dispatch", async () => {
  const f = fixture(), session = await f.client.captureOriginalConversationTaskSession(); let effects = 0;
  const getter = {...request(), get payload() {effects++; throw new Error("Do not invoke.");}};
  const proxy = new Proxy(request(), {ownKeys() {effects++; throw new Error("Do not trap.");}});
  for (const input of [getter, proxy, {...request(), taskType: "train-model"}, {...request(), originalCompletion: {}},
      {...request(), requestId: "../../foreign"}, {...request(), metadata: {workspaceId: ""}}]) assert.throws(() => session.prepare(input));
  assert.equal(effects, 0); assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 0);
});

test("token-provider revocation before start dispatch cannot launch work", async () => {
  const f = fixture(), task = await f.prepare(); f.credentialHook(() => f.retire());
  assert.equal((await task.start()).kind, "not-dispatched");
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 0); assert.equal(task.isSettled(), true);
});

test("stale business replies do not substitute foreign request, family or workspace", async () => {
  for (const mode of ["request", "type", "workspace"] as const) {
    const f = fixture(), task = await f.prepare(); await task.start();
    f.hook(path => path.endsWith("/read") ? Response.json({requestId: mode === "request" ? "foreign" : task.requestId,
      taskType: mode === "type" ? "train-model" : "conversation-text-generation", status: "succeeded",
      metadata: {runtimeId: runtime.runtimeId, workspaceId: mode === "workspace" ? "foreign" : task.workspaceId}}) : undefined);
    await assert.rejects(task.read()); assert.equal(task.isSettled(), false);
  }
});

test("private conversation mode preserves existing long user and result text limits", async () => {
  const f = fixture(), session = await f.client.captureOriginalConversationTaskSession(), input = request();
  input.payload.messages[0].content = "a".repeat(3000);
  const task = session.prepare(input); await task.start();
  f.hook(path => path.endsWith("/read") ? Response.json({requestId: task.requestId, taskType: input.taskType, status: "succeeded",
    data: {assistantResponseText: "b".repeat(8000)}, metadata: {runtimeId: runtime.runtimeId, workspaceId: task.workspaceId}}) : undefined);
  assert.equal(((await task.read()).data as any).assistantResponseText.length, 8000);
});
