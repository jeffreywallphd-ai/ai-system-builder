import assert from "node:assert/strict";
import {randomUUID, X509Certificate} from "node:crypto";
import https, {createServer} from "node:https";
import type {IncomingMessage} from "node:http";
import {syncBuiltinESMExports} from "node:module";
import path from "node:path";
import {pathToFileURL} from "node:url";
import test from "node:test";
import selfsigned from "selfsigned";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_SYSTEM_TEST_PROFILE, type HeadlessSystemTestTaskValue} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemBuildId, normalizeSystemBuildDigest} from "../../../../contracts/system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../../../contracts/system-builder";

const workspaceId = createWorkspaceId("workspace.test-wire"), hostIncarnationId = randomUUID() as HeadlessSystemTestTaskValue["hostIncarnationId"],
  taskId = randomUUID(), fingerprint = "a".repeat(64), credential = "k".repeat(43), hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
const input = {hostIncarnationId, workspaceId, selection: {kind: "task" as const, taskId}},
  read = {version, operation: "systems.test-task", input} as const,
  cancel = {version, operation: "systems.cancel-test", input: {hostIncarnationId, workspaceId, taskId, fingerprint, approvalRevision: 2, step: 1}} as const;
const unavailable = {ok: false, code: "headless.unavailable"}, unconfirmed = {ok: false, code: "headless.operation-unconfirmed"};
function value(): HeadlessSystemTestTaskValue {
  return {hostIncarnationId, taskId, fingerprint, approvalRevision: 2, step: 1,
    source: {workspaceId, systemId: normalizeSystemBuilderSystemId("system.wire"), revisionId: normalizeSystemBuilderRevisionId("revision.wire"), buildId: normalizeSystemBuildId("build.wire"),
      lockDigest: hash, manifestDigest: hash, entityType: "service-request"}, profileId: HEADLESS_SYSTEM_TEST_PROFILE.id,
    state: "running", cancellationRequested: false, cleanup: "pending", progress: {phase: "checking-source", completedCases: 0, totalCases: 8},
    report: null, evidence: null, diagnostic: null};
}
async function fixture() {
  const imported = await import(pathToFileURL(path.resolve("modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts")).href);
  const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
    extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
  const state = {requests: 0, status: 200, body: {ok: true, value: value()} as unknown};
  const server = createServer({key: certificate.private, cert: certificate.cert, minVersion: "TLSv1.3"}, (request, response) => {
    assert.equal(request.url, "/aisb-headless/v1/plan-step"); assert.equal(request.headers.authorization, "Bearer " + credential);
    let text = ""; request.on("data", chunk => {text += String(chunk); if (Buffer.byteLength(text) > 8192) request.destroy();});
    request.on("end", () => {state.requests++; const body = JSON.stringify(state.body);
      response.writeHead(state.status, {"content-type": "application/json", "content-length": Buffer.byteLength(body)}).end(body);
    });
  });
  await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const endpoint = `https://127.0.0.1:${address.port}`, pin = new X509Certificate(certificate.cert).fingerprint256.replaceAll(":", "").toLowerCase();
  return {state, endpoint, pin, imported, close: async () => {server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));}};
}

test("test forwarders keep default-off and Managed workspace guards ahead of any request", {timeout: 15_000}, async () => {
  const f = await fixture();
  try {
    const ordinary = f.imported.createHeadlessMcpReadForwarder(f.endpoint, f.pin, credential);
    assert.deepEqual(await ordinary(read), {ok: false, code: "headless.forbidden"}); assert.deepEqual(await ordinary(cancel), {ok: false, code: "headless.forbidden"});
    const managed = f.imported.createManagedHeadlessMcpReadForwarder({httpsOrigin: f.endpoint, credential, organizationId: "organization.wire", workspaceId}, false, false, false, true);
    assert.deepEqual(await managed({...read, input: {...input, workspaceId: "workspace.foreign"}}), {ok: false, code: "headless.forbidden"});
    assert.equal(f.state.requests, 0);
    const forward = f.imported.createHeadlessMcpReadForwarder(f.endpoint, f.pin, credential, false, false, false, true);
    assert.deepEqual(await forward({...read, input: {...input, path: "PRIVATE"}}), {ok: false, code: "headless.invalid-request"}); assert.equal(f.state.requests, 0);
    assert.deepEqual(await forward(read), {ok: true, value: value()}); assert.equal(f.state.requests, 1);
  } finally {await f.close();}
});

test("test replies bind exact selectors, redact secrets and retain uncertain Stop semantics", {timeout: 15_000}, async () => {
  const f = await fixture();
  try {
    const forward = f.imported.createHeadlessMcpReadForwarder(f.endpoint, f.pin, credential, false, false, false, true);
    const plan = {...read, input: {...input, selection: {kind: "plan-step", fingerprint, step: 1}}};
    assert.deepEqual(await forward(plan), {ok: true, value: value()});
    for (const body of [{ok: true, value: {...value(), taskId: randomUUID()}}, {ok: true, value: {...value(), privatePath: "PRIVATE"}},
      {ok: true, value: {...value(), source: {...value().source, workspaceId: "workspace.foreign"}}},
      {ok: true, value: {...value(), hostIncarnationId: randomUUID()}},
      {ok: true, value: {...value(), source: {...value().source, systemId: credential}}}]) {
      f.state.body = body; assert.deepEqual(await forward(read), unavailable);
    }
    f.state.body = {ok: true, value: {...value(), fingerprint: "b".repeat(64)}}; assert.deepEqual(await forward(plan), unavailable);
    f.state.body = {ok: false, code: "headless.forbidden"}; f.state.status = 403;
    assert.deepEqual(await forward(read), {ok: false, code: "headless.forbidden"}); assert.deepEqual(await forward(cancel), unconfirmed);
    f.state.status = 200; f.state.body = {ok: true, value: {...value(), cancellationRequested: true}};
    assert.deepEqual(await forward(cancel), f.state.body);
    assert.deepEqual(await forward({...cancel, input: {...cancel.input, approvalRevision: 3}}), unconfirmed);
    f.state.body = {ok: false, code: "headless.invalid-request"}; f.state.status = 400;
    assert.deepEqual(await forward(cancel), f.state.body);
  } finally {await f.close();}
});

test("abort after HTTP settlement withholds test reads and cannot confirm Stop", {timeout: 15_000}, async () => {
  const f = await fixture(), original = https.request; let controller = new AbortController(), settlements = 0;
  try {
    const forward = f.imported.createHeadlessMcpReadForwarder(f.endpoint, f.pin, credential, false, false, false, true);
    https.request = ((...args: unknown[]) => {const callback = args[2]; assert.equal(typeof callback, "function");
      args[2] = (response: IncomingMessage) => {response.once("end", () => {settlements++; queueMicrotask(() => controller.abort());});
        (callback as (response: IncomingMessage) => void)(response);}; return Reflect.apply(original, https, args);}) as typeof https.request;
    syncBuiltinESMExports();
    assert.deepEqual(await forward(read, controller.signal), unavailable);
    controller = new AbortController(); f.state.body = {ok: true, value: {...value(), cancellationRequested: true}};
    assert.deepEqual(await forward(cancel, controller.signal), unconfirmed); assert.equal(settlements, 2);
  } finally {https.request = original; syncBuiltinESMExports(); await f.close();}
});
