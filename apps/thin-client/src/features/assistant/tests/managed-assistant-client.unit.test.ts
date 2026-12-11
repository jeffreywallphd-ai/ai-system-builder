// @vitest-environment node
import {test} from "vitest";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {FRONTIER_ASSISTANT_DOCUMENT_HEADER as header, FRONTIER_ASSISTANT_API_PATH} from "../../../../../../modules/contracts/api";
import {createFrontierAssistantRequest, readFrontierAssistantRequest, createFrontierAssistantSuccess,
  createFrontierAssistantFailure, FRONTIER_ASSISTANT_VERSION, FRONTIER_ASSISTANT_WIRE_LIMITS,
  type FrontierAssistantRequest, type FrontierAssistantView} from "../../../../../../modules/contracts/frontier-assistant";
import {isHeadlessHostIncarnationId} from "../../../../../../modules/contracts/headless";
import type {WorkspaceId} from "../../../../../../modules/contracts/workspace";
import {createManagedAssistantClient} from "../api/managedAssistantClient";

const workspaceId = "workspace.fixture" as WorkspaceId, proof = "P".repeat(43);
function fixture() {
  const hostIncarnationId = randomUUID(); assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const view: FrontierAssistantView = {version: FRONTIER_ASSISTANT_VERSION, hostIncarnationId, workspaceId,
    sessionId: randomUUID(), provider: "openai", modelId: "gpt-4.1-mini", revision: 1, phase: "idle"};
  const input = (kind: "open" | "read" = "open", workspace = workspaceId) => createFrontierAssistantRequest(
    kind === "open" ? {version: FRONTIER_ASSISTANT_VERSION, workspaceId: workspace, kind} :
      {version: FRONTIER_ASSISTANT_VERSION, workspaceId: workspace, kind, sessionId: view.sessionId}, randomUUID());
  const response = (request: FrontierAssistantRequest, issued = request.payload.kind === "open" ? proof : undefined) =>
    new Response(JSON.stringify(createFrontierAssistantSuccess(request, {...view, workspaceId: request.payload.workspaceId})),
      {headers: {"content-type": "application/json", ...(issued ? {[header]: issued} : {})}});
  const calls: {request: FrontierAssistantRequest; init: RequestInit}[] = [];
  let version = 0, access: number | undefined;
  let reply = async (request: FrontierAssistantRequest, init: RequestInit) => response(request);
  const client = createManagedAssistantClient("org.fixture", {captureToken: () => ({readable: true, isCurrent: () => version === 0}),
    onAccessDenied: status => {access = status;},
    fetch: async (path, init) => {
      assert.equal(path, FRONTIER_ASSISTANT_API_PATH);
      const request = readFrontierAssistantRequest(JSON.parse(String(init?.body))); assert.ok(request);
      calls.push({request, init: init!}); return reply(request, init!);
    }});
  return {client, calls, view, input, response, reply(value: typeof reply) {reply = value;}, revoke() {version++;}, get access() {return access;}};
}

test("private document proof stays in the authenticated fixed-route header", async () => {
  const f = fixture(); const opened = await f.client.execute(f.input()); assert.ok(opened);
  assert.equal(JSON.stringify(opened).includes(proof), false);
  f.reply(async request => f.response(request, undefined));
  assert.ok(await f.client.execute(f.input("read")));
  const call = f.calls.at(-1)!;
  const headers = new Headers(call.init.headers);
  assert.equal(headers.get(header), proof); assert.equal(headers.get("x-organization-id"), "org.fixture");
  assert.equal(String(call.init.body).includes(proof), false);
  assert.equal(call.init.credentials, "same-origin"); assert.equal(call.init.mode, "same-origin");
  assert.equal(call.init.redirect, "error"); assert.equal(call.init.cache, "no-store");
  assert.equal(await f.client.execute(f.input("read", "workspace.other" as WorkspaceId)), undefined);
  assert.equal(f.calls.length, 2);
});

test("missing key keeps its private document for a later explicitly configured open", async () => {
  const f = fixture();
  f.reply(async request => new Response(JSON.stringify(createFrontierAssistantFailure("assistant.key-required", request)),
    {headers: {"content-type": "application/json", [header]: proof}}));
  const absent = await f.client.execute(f.input()); assert.ok(absent && typeof absent === "object" && "ok" in absent && !absent.ok);
  f.reply(async request => new Response(JSON.stringify(createFrontierAssistantSuccess(request, f.view)), {headers: {"content-type": "application/json"}}));
  assert.ok(await f.client.execute(f.input()));
  assert.equal(new Headers(f.calls[1]!.init.headers).get(header), proof);
});

test("lost or malformed opens are not repeated, and unknown document reservations stay bounded", async () => {
  const f = fixture(); f.reply(async () => {throw new Error("private network details");});
  for (let index = 0; index < 8; index++) assert.equal(await f.client.execute(f.input("open", `workspace.${index}` as WorkspaceId)), undefined);
  assert.equal(await f.client.execute(f.input("open", "workspace.0" as WorkspaceId)), undefined);
  const limited = await f.client.execute(f.input("open", "workspace.ninth" as WorkspaceId));
  assert.ok(limited && typeof limited === "object" && "ok" in limited && !limited.ok);
  assert.equal(f.calls.length, 8);
});

test("credential retirement and disposal withhold held replies without sending Stop", async () => {
  for (const dispose of [false, true]) {
    const f = fixture(); let finish!: (response: Response) => void;
    f.reply(async () => new Promise(done => {finish = done;}));
    const result = f.client.execute(f.input());
    if (dispose) f.client.dispose(); else f.revoke();
    finish(f.response(f.calls[0]!.request));
    assert.equal(await result, undefined); assert.equal(f.calls.length, 1);
    assert.equal(f.client.isCurrent(), false);
  }
});

test("wrong correlation, missing/forged proof, invalid UTF8 and oversized bodies are refused", async () => {
  for (const kind of ["correlation", "missing", "forged", "utf8", "large"] as const) {
    const f = fixture();
    f.reply(async request => {
      if (kind === "correlation") return f.response(f.input());
      const headers = {"content-type": "application/json", [header]: kind === "forged" ? "bad" : proof};
      if (kind === "large") return new Response("x".repeat(FRONTIER_ASSISTANT_WIRE_LIMITS.responseBytes + 1), {headers});
      if (kind === "utf8") return new Response(new Uint8Array([255]), {headers});
      const body = JSON.stringify(createFrontierAssistantSuccess(request, f.view));
      return new Response(body, {headers: kind === "missing" ? {"content-type": "application/json"} : headers});
    });
    assert.equal(await f.client.execute(f.input()), undefined, kind);
    assert.equal(await f.client.execute(f.input()), undefined, kind);
    assert.equal(f.calls.length, 1, kind);
  }
});

test("app authentication and permission status are kept separate from provider-key errors", async () => {
  for (const status of [401, 403] as const) {
    const f = fixture(); f.reply(async () => new Response("private forbidden response", {status}));
    assert.equal(await f.client.execute(f.input()), undefined);
    assert.equal(f.access, status);
  }
});
