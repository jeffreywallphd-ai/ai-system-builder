import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import {test} from "node:test";
import express from "express";
import {createOrganizationId} from "../../../../../contracts/organization";
import {createWorkspaceId} from "../../../../../contracts/workspace";
import {HEADLESS_USER_INPUT_VERSION, type HeadlessHostIncarnationId} from "../../../../../contracts/headless";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantSuccess, FRONTIER_ASSISTANT_WIRE_LIMITS, readAssistantOwnedTask} from "../../../../../contracts/frontier-assistant";
import {FRONTIER_ASSISTANT_API_PATH as path, FRONTIER_ASSISTANT_DOCUMENT_HEADER as documentHeader,
  createFrontierAssistantApiRequest, readFrontierAssistantApiResponse} from "../../../../../contracts/api";
import type {InAppAssistantHostPort, InAppAssistantCaller} from "../../../../../application/ports/frontier-assistant";
import {setExpressAuthContext} from "../../security/expressAuthContext";
import {setExpressOrganizationContext} from "../../security/expressOrganizationContext";
import {registerFrontierAssistantApiRoutes} from "../registerFrontierAssistantApiRoutes";
import {createInAppAssistantService} from "../../../../../application/services/frontier-assistant/in-app-assistant.service";
import {createHeadlessUserInputService} from "../../../../../application/services/headless-user-input/headless-user-input.service";
import type {HeadlessUserInputTurnPort} from "../../../../../application/ports/headless-user-input";

test("actual HTTP and original app/question owners require the original authenticated document for answers", {timeout: 15000}, async t => {
  const app = express(), workspaceId = createWorkspaceId("api-question"), organizationId = createOrganizationId("api-question"),
    hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, proof = "q".repeat(43), wait = Promise.withResolvers<void>();
  const state = {allowed: true, submits: 0, answers: 0};
  app.use((request, _response, next) => {
    setExpressAuthContext(request, {authenticated: true, authMethod: "external", principal: {principalId: "synthetic-operator",
      kind: "user", roles: [], scopes: ["workspace:read", "provider-credential:use"]}});
    setExpressOrganizationContext(request, {organizationId, principalId: "synthetic-operator"}); next();
  });
  const caller: InAppAssistantCaller = {key: {}, hostIncarnationId, workspaceId, organizationId,
    principalId: "synthetic-operator", registeredClientId: randomUUID(), isCurrent: () => true, authorize: async () => state.allowed};
  const store = createHeadlessUserInputService({now: () => 1000, issueId: randomUUID}); let port!: HeadlessUserInputTurnPort;
  const service = createInAppAssistantService({hostIncarnationId, issueId: randomUUID, factory: {async prepare(original, control) {
    assert.equal(original, caller); assert.ok(control.sessionId);
    return {kind: "prepared", source: {selection: {provider: "openai", modelId: "synthetic-no-provider"},
      async submit(turn, active) {state.submits++; const bound = store.bind({key: {}, hostIncarnationId, organizationId, workspaceId,
        principalId: caller.principalId, registeredClientId: caller.registeredClientId, sessionId: control.sessionId!,
        turnId: turn.turnId, deadline: 5000, isCurrent: active.isCurrent}); assert.ok(bound); port = bound;
        assert.equal(port.publish({kind: "form", purpose: "configuration", title: "Name the system",
          explanation: "This prepares a draft only.", fields: [{id: "name", kind: "text", label: "System name", required: true,
            minLength: 1, maxLength: 80}]}).kind, "pending");
        await wait.promise; return {kind: "message", text: "Prepared."};},
      stop() {wait.resolve();}, async observeOriginalSettlement() {return true;}, isPublicText: () => true,
      async decide() {assert.fail("An answer cannot approve.");}, async readQuestion() {return port.read();},
      async submitQuestion(answer) {state.answers++; return port.submit(answer);}}};
  }}});
  const retire = registerFrontierAssistantApiRoutes(app, {getService: () => service, async resolveCaller(_request, selected, document) {
    if (selected !== workspaceId) return;
    if (document.kind === "open" && document.proof === undefined) return document.publishProof(proof) ? caller : undefined;
    return document.proof === proof ? caller : undefined;
  }});
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(async () => {retire(); service.close(); wait.resolve(); await new Promise<void>(done => setImmediate(done)); store.close();
    server.closeAllConnections(); await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));});
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = async (command: Record<string, unknown>, selected: string | undefined = proof, org = organizationId) => {
    const request = createFrontierAssistantApiRequest({version, workspaceId, ...command} as never, randomUUID());
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {method: "POST", headers: {
      "content-type": "application/json", "x-organization-id": org, ...(selected ? {[documentHeader]: selected} : {})}, body: JSON.stringify(request)});
    return {response, result: readFrontierAssistantApiResponse(await response.json(), request)};
  };
  const open = await post({kind: "open"}, ""); assert.equal(open.response.status, 200); assert.ok(open.result?.ok);
  const sessionId = open.result.value.sessionId;
  assert.ok((await post({kind: "submit", sessionId, turnId: randomUUID(), text: "Prepare a system."})).result?.ok);
  const read = await post({kind: "read", sessionId}); assert.ok(read.result?.ok && read.result.value.question);
  const answer = {version: HEADLESS_USER_INPUT_VERSION, target: read.result.value.question.question.target,
    kind: "answer", values: [{fieldId: "name", value: "Synthetic private choice"}]};
  for (const [selected, org] of [["f".repeat(43), organizationId], [proof, createOrganizationId("other")]] as const) {
    assert.equal((await post({kind: "answer-question", sessionId, answer}, selected, org)).response.status, 403);
  }
  assert.equal(state.answers, 0);
  const accepted = await post({kind: "answer-question", sessionId, answer}); assert.ok(accepted.result?.ok);
  assert.equal(accepted.result.value.questionReceipt?.kind, "recorded"); assert.equal(accepted.response.headers.get(documentHeader), null);
  assert.doesNotMatch(JSON.stringify(accepted.result), /Synthetic private choice/);
  const replay = await post({kind: "answer-question", sessionId, answer}); assert.ok(replay.result?.ok);
  assert.equal(replay.result.value.questionReceipt?.kind, "replayed");
  state.allowed = false; const withdrawn = await post({kind: "answer-question", sessionId, answer});
  assert.equal(withdrawn.response.status, 403); assert.equal(withdrawn.result, undefined);
  assert.equal(state.submits, 1); assert.equal(await service.observeOriginalSettlement(), false);
});

test("HTTP task controls keep the original document proof, exact selection and fresh publication permission", {timeout: 15000}, async t => {
  const app = express(), workspaceId = createWorkspaceId("api-task-document"), organizationId = createOrganizationId("api-task-document"),
    hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, sessionId = randomUUID(), proof = "t".repeat(43);
  const task = readAssistantOwnedTask({id: randomUUID(), revision: 1, family: "model-training", state: "running", percent: 25,
    sourceStatus: "current", canStop: true, stopState: "not-requested", settlement: "not-confirmed", retry: "unavailable", review: null,
    plan: {fingerprint: "a".repeat(64), step: 1}}); assert.ok(task);
  const state = {calls: 0, allowed: true, withdraw: false};
  app.use((request, _response, next) => {
    setExpressAuthContext(request, {authenticated: true, authMethod: "external", principal: {principalId: "synthetic-operator",
      kind: "user", roles: [], scopes: ["workspace:read", "provider-credential:use"]}});
    setExpressOrganizationContext(request, {organizationId, principalId: "synthetic-operator"}); next();
  });
  const caller: InAppAssistantCaller = Object.freeze({key: {}, hostIncarnationId, organizationId, principalId: "synthetic-operator",
    workspaceId, registeredClientId: randomUUID(), isCurrent: () => true, authorize: async () => state.allowed});
  const source: InAppAssistantHostPort = {async execute(request) {
    state.calls++; assert.equal(request.payload.kind, "task");
    if (request.payload.kind === "task") assert.deepEqual(request.payload.control, {taskId: task.id, expectedTaskRevision: 1, action: "read"});
    if (state.withdraw) state.allowed = false;
    return createFrontierAssistantSuccess(request, {version, workspaceId, hostIncarnationId, sessionId, provider: "openai", modelId: "synthetic",
      revision: 2, phase: "closed", tasks: [task]});
  }, stopAdmission() {}, close() {}, async observeOriginalSettlement() {return false;}};
  const retire = registerFrontierAssistantApiRoutes(app, {getService: () => source, async resolveCaller(_request, selected, frame) {
    assert.equal(frame.kind, "task"); assert.equal(frame.publishProof(proof), false);
    return selected === workspaceId && frame.proof === proof ? caller : undefined;
  }});
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(async () => {retire(); server.closeAllConnections(); await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));});
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const request = createFrontierAssistantApiRequest({version, workspaceId, sessionId, kind: "task",
    control: {taskId: task.id, expectedTaskRevision: 1, action: "read"}}, randomUUID());
  const post = (body: unknown = request, selected = proof) => fetch(`http://127.0.0.1:${address.port}${path}`, {method: "POST",
    headers: {"content-type": "application/json", "x-organization-id": organizationId, [documentHeader]: selected}, body: JSON.stringify(body)});
  const accepted = await post(); assert.equal(accepted.status, 200); assert.equal(accepted.headers.get(documentHeader), null);
  const result = readFrontierAssistantApiResponse(await accepted.json(), request); assert.ok(result?.ok); assert.equal(state.calls, 1);
  assert.equal(result.value.tasks?.[0].id, task.id);
  const foreign = await post(request, "f".repeat(43)); assert.equal(foreign.status, 403); await foreign.text(); assert.equal(state.calls, 1);
  const extended = await post({...request, payload: {...request.payload, tool: "arbitrary"}});
  assert.equal(extended.status, 400); await extended.text(); assert.equal(state.calls, 1);
  state.withdraw = true;
  const withdrawn = await post(); assert.equal(withdrawn.status, 403); assert.doesNotMatch(await withdrawn.text(), new RegExp(task.id));
});

test("document proof publishes only through current authenticated transport, never a chat/tool body", {timeout: 15000}, async t => {
  const app = express(), workspaceId = createWorkspaceId("api-private-document"), organizationId = createOrganizationId("api-private-document"),
    hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, sessionId = randomUUID(), proof = "s".repeat(43);
  const state = {allowed: true, malformed: false, calls: 0, resolves: 0, withdraw: false};
  app.use((request, _response, next) => {
    setExpressAuthContext(request, {authenticated: true, authMethod: "external", principal: {principalId: "synthetic-operator",
      kind: "user", roles: [], scopes: ["workspace:read", "provider-credential:use"]}});
    setExpressOrganizationContext(request, {organizationId, principalId: "synthetic-operator"}); next();
  });
  const caller: InAppAssistantCaller = Object.freeze({key: {}, hostIncarnationId, organizationId, principalId: "synthetic-operator",
    workspaceId, registeredClientId: randomUUID(), isCurrent: () => true, authorize: async () => state.allowed});
  const source: InAppAssistantHostPort = {async execute(request) {
    state.calls++; if (state.withdraw) state.allowed = false;
    if (state.malformed) return {} as never;
    return createFrontierAssistantSuccess(request, {version, hostIncarnationId, workspaceId, sessionId,
      provider: "openai", modelId: "synthetic-model", revision: 1, phase: "idle"});
  }, stopAdmission() {}, close() {}, async observeOriginalSettlement() {return true;}};
  const retire = registerFrontierAssistantApiRoutes(app, {getService: () => source,
    async resolveCaller(_request, actualWorkspace, document) {
      state.resolves++; assert.equal(actualWorkspace, workspaceId); assert.equal(Object.isFrozen(document), true);
      if (document.proof === undefined) {assert.equal(document.kind, "open"); assert.equal(document.publishProof(proof), true);
        assert.equal(document.publishProof(proof), false);}
      else {assert.equal(document.proof, proof); assert.equal(document.publishProof(proof), false);}
      return caller;
    }});
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(async () => {retire(); server.closeAllConnections(); await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));});
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = (request: unknown, selected?: string) => fetch(`http://127.0.0.1:${address.port}${path}`, {method: "POST",
    headers: {"content-type": "application/json", "x-organization-id": organizationId, ...(selected === undefined ? {} : {[documentHeader]: selected})}, body: JSON.stringify(request)});
  const open = createFrontierAssistantApiRequest({version, kind: "open", workspaceId}, randomUUID());
  const first = await post(open); assert.equal(first.status, 200); assert.equal(first.headers.get(documentHeader), proof);
  assert.equal(first.headers.get("access-control-expose-headers"), documentHeader); assert.doesNotMatch(await first.text(), new RegExp(proof));
  const read = createFrontierAssistantApiRequest({version, kind: "read", workspaceId, sessionId}, randomUUID());
  const again = await post(read, proof); assert.equal(again.status, 200); assert.equal(again.headers.get(documentHeader), null); await again.text();
  const before = state.resolves;
  for (const invalid of ["short", proof + "," + proof, " ".repeat(43)]) {
    const denied = await post(open, invalid); assert.equal(denied.status, 403); assert.equal(denied.headers.get(documentHeader), null); await denied.text();
  }
  const embedded = await post({...open, payload: {...open.payload, documentProof: proof}});
  assert.equal(embedded.status, 400); assert.equal(embedded.headers.get(documentHeader), null); await embedded.text();
  assert.equal(state.resolves, before);
  for (const failure of ["malformed", "withdraw"] as const) {
    state[failure] = true; const denied = await post(open);
    assert.equal(denied.status, failure === "malformed" ? 503 : 403); assert.equal(denied.headers.get(documentHeader), null);
    assert.doesNotMatch(await denied.text(), new RegExp(proof)); state[failure] = false; state.allowed = true;
  }
});

test("HTTP requires original authentication and current scoped document, and preserves correlated bounded replies", {timeout: 15000}, async t => {
  const app = express(), workspaceId = createWorkspaceId("api-assistant"), organizationId = createOrganizationId("api-assistant");
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
  const state = {auth: true, document: true, current: true, allowed: true, calls: 0, closes: 0,
    throwGetter: false, onCall: async () => {}, onAuthorize: async () => {}};
  app.use((request, _response, next) => {
    if (state.auth) {setExpressAuthContext(request, {authenticated: true, authMethod: "external", principal: {
      principalId: "synthetic-operator", kind: "user", roles: [], scopes: ["workspace:read", "provider-credential:use"]}});
    setExpressOrganizationContext(request, {organizationId, principalId: "synthetic-operator"});} next();
  });
  const caller: InAppAssistantCaller = {key: {}, hostIncarnationId, organizationId, workspaceId,
    principalId: "synthetic-operator", registeredClientId: randomUUID(), isCurrent: () => state.current,
    authorize: async () => {await state.onAuthorize(); return state.allowed;}};
  const source: InAppAssistantHostPort = {async execute(input, actual) {state.calls++; assert.equal(actual, caller); await state.onCall();
    return createFrontierAssistantSuccess(input, {version, hostIncarnationId, workspaceId, sessionId: randomUUID(),
      provider: "openai", modelId: "fixture-model", revision: 1, phase: "idle"});},
    stopAdmission() {}, close() {state.closes++;}, async observeOriginalSettlement() {return true;}};
  const retire = registerFrontierAssistantApiRoutes(app, {getService: () => {if (state.throwGetter) throw new Error("synthetic-private-service-error"); return source;},
    async resolveCaller(_request, actualWorkspace) {return state.document && actualWorkspace === workspaceId ? caller : undefined;}});
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(async () => {retire(); server.closeAllConnections(); await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));});
  const address = server.address(); assert.ok(address && typeof address !== "string"); const url = `http://127.0.0.1:${address.port}${path}`;
  const request = createFrontierAssistantApiRequest({version, kind: "open", workspaceId}, randomUUID(), randomUUID());
  const post = (body = JSON.stringify(request), headers: Record<string, string> = {}, suffix = "") => fetch(url + suffix,
    {method: "POST", headers: {"content-type": "application/json", "x-organization-id": organizationId, ...headers}, body});
  const first = await post(); assert.equal(first.status, 200); assert.equal(readFrontierAssistantApiResponse(await first.json(), request)?.ok, true);
  assert.equal(first.headers.get("cache-control"), "no-store");
  for (const change of ["auth", "document", "organization"] as const) {
    state.auth = change !== "auth"; state.document = change !== "document";
    const result = await post(undefined, change === "organization" ? {"x-organization-id": "wrong"} : {}); assert.equal(result.status, 403); await result.text();
  }
  state.auth = state.document = true; assert.equal(state.calls, 1);
  for (const [body, headers, status, suffix] of [["{}", {}, 400, ""], [JSON.stringify(request), {"content-type": "text/plain"}, 415, ""],
    [JSON.stringify(request), {}, 403, "?different=true"], ["x".repeat(FRONTIER_ASSISTANT_WIRE_LIMITS.requestBytes + 1), {}, 413, ""]] as const) {
    const result = await post(body, headers, suffix); assert.equal(result.status, status); await result.text();
  }
  assert.equal(state.calls, 1);
  state.onCall = async () => {state.allowed = false;};
  const withdrawn = await post(); assert.equal(withdrawn.status, 403); await withdrawn.text();
  state.allowed = true; state.onCall = async () => {throw new Error("synthetic-private-provider-body");};
  const failed = await post(); assert.equal(failed.status, 503); assert.doesNotMatch(await failed.text(), /synthetic-private-provider-body/);
  state.onCall = async () => {};
  for (const [key, value] of Object.entries({key: {}, hostIncarnationId: randomUUID(), organizationId: createOrganizationId("different"),
    principalId: "different-operator", workspaceId: createWorkspaceId("different"), registeredClientId: randomUUID(),
    isCurrent: () => true, authorize: async () => true})) {
    const original = Object.getOwnPropertyDescriptor(caller, key)!;
    state.onAuthorize = async () => {Object.assign(caller, {[key]: value});};
    const changed = await post(); assert.equal(changed.status, 403, key); await changed.text(); Object.defineProperty(caller, key, original);
  }
  for (const key of ["key", "hostIncarnationId", "organizationId", "principalId", "workspaceId", "registeredClientId", "isCurrent", "authorize"] as const) {
    const original = Object.getOwnPropertyDescriptor(caller, key)!; let hooks = 0;
    state.onAuthorize = async () => {Object.defineProperty(caller, key, {configurable: true, enumerable: true, get() {
      hooks++; Object.defineProperty(caller, key, original); return original.value;
    }});};
    const changed = await post(); assert.equal(changed.status, 403, key); await changed.text(); assert.equal(hooks, 0, key);
    Object.defineProperty(caller, key, original);
  }
  state.onAuthorize = async () => {}; state.throwGetter = true;
  const unavailable = await post(); assert.equal(unavailable.status, 503); assert.doesNotMatch(await unavailable.text(), /synthetic-private-service-error/);
  retire(); assert.equal(state.closes, 0);
});
