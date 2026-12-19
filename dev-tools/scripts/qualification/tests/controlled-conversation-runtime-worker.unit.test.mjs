import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, readdir, rm, symlink, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
import {Readable} from "node:stream";

import { createControlledConversationRuntimeWorker, createControlledOriginalTasks, controlledRuntimeReadyLine, readJsonBody } from "../visual-composer/controlled-conversation-runtime-worker.mjs";

test("malformed inherited launch proof exits without leaving a listening fixture process", async () => {
  await assert.rejects(promisify(execFile)(process.execPath,
    [fileURLToPath(new URL("../visual-composer/controlled-conversation-runtime-worker.mjs", import.meta.url))],
    {windowsHide: true, timeout: 5000, maxBuffer: 4096, env: {
      ...(process.env.SystemRoot ? {SystemRoot: process.env.SystemRoot} : {}),
      PYTHON_RUNTIME_HOST: "127.0.0.1", PYTHON_RUNTIME_PORT: "0",
      PYTHON_RUNTIME_AUTH_TOKEN: "qualification-token-0123456789abcdef", PYTHON_RUNTIME_STARTUP_PROOF: "invalid",
    }}), error => error.code === 1 && error.killed === false && error.signal === null &&
      error.stdout === "" && error.stderr === "Controlled runtime qualification failed to start.\n");
});

test("the controlled worker emits only the original exact owned-launch proof after binding", async () => {
  const nonce = "a".repeat(64), worker = createControlledConversationRuntimeWorker({port: 0, token: "qualification-token-0123456789abcdef"});
  const endpoint = await worker.start();
  try {
    assert.equal(controlledRuntimeReadyLine(nonce, endpoint), `AISB_OWNED_RUNTIME_READY_V1 ${nonce} 127.0.0.1:${endpoint.port}\n`);
    assert.equal(controlledRuntimeReadyLine(undefined, endpoint), undefined);
    for (const invalid of ["", "a".repeat(63), "A".repeat(64), nonce + "\n", {}, null])
      assert.throws(() => controlledRuntimeReadyLine(invalid, endpoint));
    for (const invalid of [{...endpoint, host: "0.0.0.0"}, {...endpoint, port: 0}, {...endpoint, port: 65536}, {...endpoint, port: "43172"}])
      assert.throws(() => controlledRuntimeReadyLine(nonce, invalid));
  } finally {await worker.stop();}
});

test("structured output fixture declares controls readiness without performing dataset generation", async () => {
  const token = "qualification-token-0123456789abcdef";
  assert.throws(() => createControlledConversationRuntimeWorker({ port: 0, token, scenario: "unknown-controls" }));
  for (const scenario of ["immediate", "structured-output-controls"]) {
    const worker = createControlledConversationRuntimeWorker({ port: 0, token, scenario });
    const { port } = await worker.start();
    try {
      const origin = `http://127.0.0.1:${port}`;
      const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
      assert.equal((await fetch(`${origin}/capabilities`)).status, 401);
      const capabilities = await (await fetch(`${origin}/capabilities`, { headers })).json();
      assert.equal(capabilities.capabilities.includes("dataset-preparation.constrained-json"), scenario === "structured-output-controls");
      assert.equal(capabilities.totalAcceleratorMemoryBytes, scenario === "structured-output-controls" ? 8 * 1024 ** 3 : undefined);
      assert.equal(capabilities.capabilities.includes("dataset-preparation.offload-v1"), false);
      const refused = await fetch(`${origin}/tasks/start`, { method: "POST", headers,
        body: JSON.stringify({ requestId: "dataset.controls-only", taskType: "prepare-training-dataset", payload: {} }) });
      assert.equal(refused.status, 400);
      assert.equal((await refused.json()).error.message, "The runtime request is invalid.");
      assert.deepEqual((await (await fetch(`${origin}/models/status`, { headers })).json()).loadedModels, []);
    } finally { await worker.stop(); }
  }
});

test("controlled conversation worker authenticates, bounds, and completes synthetic turns", async () => {
  const token = "qualification-token-0123456789abcdef";
  const worker = createControlledConversationRuntimeWorker({
    host: "127.0.0.1",
    port: 0,
    token,
  });
  const address = await worker.start();
  const origin = `http://${address.host}:${address.port}`;
  try {
    assert.equal((await fetch(`${origin}/health`)).status, 401);

    const headers = { authorization: `Bearer ${token}` };
    const health = await fetch(`${origin}/health`, { headers });
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status.status, "ready");

    const started = await fetch(`${origin}/tasks/start`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        requestId: "conversation-text-generation.synthetic",
        taskType: "conversation-text-generation",
        payload: {
          selectedModelId: "qualification/controlled-chat",
          messages: [{ role: "user", content: "Hello qualification" }],
        },
      }),
    });
    assert.equal(started.status, 200);
    const status = await fetch(
      `${origin}/tasks/conversation-text-generation.synthetic`,
      { headers },
    );
    assert.deepEqual((await status.json()).data, {
      assistantResponseText: "Controlled response to: Hello qualification",
    });

    const oversized = await fetch(`${origin}/tasks/start`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: "x".repeat(65 * 1024),
    });
    assert.equal(oversized.status, 413);
    assert.equal(
      (await oversized.json()).error.code,
      "runtime.request-too-large",
    );
  } finally {
    await worker.stop();
  }
});

test("controlled conversation worker rejects non-loopback and weak launch identity", () => {
  assert.throws(
    () =>
      createControlledConversationRuntimeWorker({
        host: "0.0.0.0",
        port: 43172,
        token: "qualification-token-0123456789abcdef",
      }),
    /loopback/,
  );
  assert.throws(
    () =>
      createControlledConversationRuntimeWorker({
        host: "127.0.0.1",
        port: 43172,
        token: "short",
      }),
    /authentication/,
  );
});

test("observed download preserves active identity and cancellation releases timers without materializing a model", async () => {
  const directory=await mkdtemp(path.join(os.tmpdir(),"observed-download-"));
  const modelCacheRoot=path.join(directory,"cache");
  const token="qualification-token-0123456789abcdef";
  const worker=createControlledConversationRuntimeWorker({port:0,token,modelCacheRoot,scenario:"observed-download"});
  const {port}=await worker.start();
  const origin=`http://127.0.0.1:${port}`;
  const headers={authorization:`Bearer ${token}`,"content-type":"application/json"};
  const body={requestId:"observed.synthetic",taskType:"ensure-model-download",payload:{provider:"transformers",modelId:"qualification/controlled-chat"}};
  try {
    assert.throws(()=>createControlledConversationRuntimeWorker({port:0,token,scenario:"arbitrary"}),/fixed qualification/);
    const start=()=>fetch(`${origin}/tasks/start`,{method:"POST",headers,body:JSON.stringify(body)});
    assert.equal((await start()).status,200);
    assert.equal((await start()).status,409);
    const running=await (await fetch(`${origin}/tasks/observed.synthetic`,{headers})).json();
    assert.equal(running.status,"running");assert.equal(running.progress.downloadPercent,10);
    assert.equal((await (await fetch(`${origin}/models/status`,{headers})).json()).activeTaskCount,1);
    const cancelled=await (await fetch(`${origin}/tasks/observed.synthetic/cancel`,{method:"POST",headers})).json();
    assert.equal(cancelled.cancelled,true);assert.equal(cancelled.status,"cancelled");
    assert.equal((await (await fetch(`${origin}/tasks/observed.synthetic`,{headers})).json()).status,"cancelled");
    assert.equal((await (await fetch(`${origin}/models/status`,{headers})).json()).activeTaskCount,0);
    assert.deepEqual(await readdir(directory),[]);
    assert.equal((await fetch(`${origin}/tasks/unknown/cancel`,{method:"POST",headers})).status,404);
    assert.equal((await fetch(`${origin}/tasks/observed.synthetic/cancel`,{method:"POST"})).status,401);
  } finally {await worker.stop();await rm(directory,{recursive:true,force:true});}
});

test("fixed disconnect closes the real listener and resumes the same accepted task", {timeout:10000}, async () => {
  const directory=await mkdtemp(path.join(os.tmpdir(),"disconnect-download-"));
  const token="qualification-token-0123456789abcdef";
  let disconnected, reconnected;
  const down=new Promise(resolve=>{disconnected=resolve;});
  const up=new Promise(resolve=>{reconnected=resolve;});
  const worker=createControlledConversationRuntimeWorker({port:0,token,modelCacheRoot:path.join(directory,"cache"),scenario:"disconnect-download",onTransportEvent:event=>{if(event==="disconnected")disconnected();else reconnected();}});
  const {port}=await worker.start();const origin=`http://127.0.0.1:${port}`;
  const headers={authorization:`Bearer ${token}`,"content-type":"application/json"};
  try {
    assert.equal((await fetch(`${origin}/tasks/start`,{method:"POST",headers,body:JSON.stringify({requestId:"disconnect.synthetic",taskType:"ensure-model-download",payload:{provider:"transformers",modelId:"qualification/controlled-chat"}})})).status,200);
    await down;
    await assert.rejects(()=>fetch(`${origin}/tasks/disconnect.synthetic`,{headers}));
    await up;
    const restored=await(await fetch(`${origin}/tasks/disconnect.synthetic`,{headers})).json();
    assert.equal(restored.requestId,"disconnect.synthetic");assert.equal(restored.status,"running");
    assert.equal((await fetch(`${origin}/tasks/disconnect.synthetic/cancel`,{method:"POST",headers})).status,200);
  }finally{await worker.stop();await rm(directory,{recursive:true,force:true});}
});

test("cancellation fences an in-flight owned fault gate without scheduling later work", {timeout:5000}, async()=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),"gated-download-"));
  let release, entered;const waiting=new Promise(resolve=>{entered=resolve;});
  const gate=new Promise(resolve=>{release=resolve;});let failures=0;
  const token="qualification-token-0123456789abcdef";
  const worker=createControlledConversationRuntimeWorker({port:0,token,modelCacheRoot:path.join(directory,"cache"),scenario:"worker-failure-download",waitForOwnedFaultTrigger:()=>{entered();return gate;},onOwnedFailure:()=>{failures++;}});
  const {port}=await worker.start();const origin=`http://127.0.0.1:${port}`;
  const headers={authorization:`Bearer ${token}`,"content-type":"application/json"};
  try{
    await fetch(`${origin}/tasks/start`,{method:"POST",headers,body:JSON.stringify({requestId:"gated.synthetic",taskType:"ensure-model-download",payload:{provider:"transformers",modelId:"qualification/controlled-chat"}})});
    await waiting;
    assert.equal((await(await fetch(`${origin}/tasks/gated.synthetic/cancel`,{method:"POST",headers})).json()).cancelled,true);
    release(true);await new Promise(resolve=>setTimeout(resolve,1300));
    assert.equal(failures,0);assert.equal((await(await fetch(`${origin}/tasks/gated.synthetic`,{headers})).json()).status,"cancelled");
    assert.deepEqual(await readdir(directory),[]);
  }finally{await worker.stop();await rm(directory,{recursive:true,force:true});}
});

test("controlled download uses one opaque fixture handle and refuses caller paths before writes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "controlled-download-"));
  const modelCacheRoot = path.join(directory, "cache");
  const token = "qualification-token-0123456789abcdef";
  const worker = createControlledConversationRuntimeWorker({ port: 0, token, modelCacheRoot });
  const { port } = await worker.start();
  const origin = `http://127.0.0.1:${port}`;
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const start = (payload, requestId = "download.synthetic") => fetch(`${origin}/tasks/start`, { method: "POST", headers,
    body: JSON.stringify({ requestId, taskType: "ensure-model-download", payload }) });
  try {
    const capabilities = await (await fetch(`${origin}/capabilities`, { headers })).json();
    assert.ok(capabilities.capabilities.includes("ensure-model-download"));
    for (const payload of [
      { provider: "transformers", modelId: "unapproved/model" },
      { provider: "transformers", modelId: "qualification/controlled-chat", localPath: directory },
      { provider: "transformers", modelId: "qualification/controlled-chat", modelHandle: "../escape" },
    ]) assert.equal((await start(payload)).status, 400);
    assert.deepEqual(await readdir(directory), []);
    const payload = { provider: "transformers", modelId: "qualification/controlled-chat" };
    assert.equal((await start(payload)).status, 200);
    const status = await (await fetch(`${origin}/tasks/download.synthetic`, { headers })).json();
    assert.equal(status.status, "succeeded");
    assert.deepEqual(status.data, { ...payload,
      modelHandle: "models--qualification--controlled-chat/snapshots/controlled-fixture",
      downloaded: true, fromCache: false });
    assert.ok(!JSON.stringify(status).includes(directory));
    const snapshot = path.join(modelCacheRoot, status.data.modelHandle);
    assert.deepEqual(await readdir(snapshot), ["QUALIFICATION-ONLY.txt"]);
    assert.match(await readFile(path.join(snapshot, "QUALIFICATION-ONLY.txt"), "utf8"), /contains no model weights and does not qualify inference/);
    assert.equal((await start(payload)).status, 409, "an existing task identity cannot be reused");
    assert.equal((await start(payload, "download.repeat")).status, 200, "a new task retains the exact controlled fixture");
    await writeFile(path.join(snapshot, "QUALIFICATION-ONLY.txt"), "x".repeat(128 * 1024));
    assert.equal((await start(payload, "download.invalid-marker")).status, 400, "unexpected marker size is denied before bounded content read");
  } finally { await worker.stop(); await rm(directory, { recursive: true, force: true }); }
});

test("controlled download denies unavailable capability and redirected cache ancestors", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "controlled-denial-"));
  const token = "qualification-token-0123456789abcdef";
  const target = path.join(directory, "target");
  const link = path.join(directory, "redirect");
  await mkdir(target);
  await symlink(target, link, process.platform === "win32" ? "junction" : "dir");
  try {
    for (const modelCacheRoot of [undefined, path.join(link, "cache")]) {
      const worker = createControlledConversationRuntimeWorker({ port: 0, token, modelCacheRoot });
      const { port } = await worker.start();
      try {
        const origin = `http://127.0.0.1:${port}`;
        const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
        const result = await fetch(`${origin}/tasks/start`, { method: "POST", headers,
          body: JSON.stringify({ requestId: "download.denied", taskType: "ensure-model-download",
            payload: { provider: "transformers", modelId: "qualification/controlled-chat" } }) });
        assert.equal(result.status, 400);
        assert.equal((await result.json()).error.message, "The runtime request is invalid.");
        assert.deepEqual(await readdir(target), []);
        if (!modelCacheRoot) {
          const capabilities = await (await fetch(`${origin}/capabilities`, { headers })).json();
          assert.ok(!capabilities.capabilities.includes("ensure-model-download"));
        }
      } finally { await worker.stop(); }
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("offline controlled original ownership binds both fixed families to one continuation", async () => {
  const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-18T20:00:00.000Z"};
  for (const [taskType, purpose, version] of [
    ["ensure-model-download", "download", "original-model-download-completion-v1"],
    ["conversation-text-generation", "conversation", "original-conversation-completion-v1"],
  ]) {
    const requestId = "original.synthetic";
    const workspaceId = "workspace.synthetic";
    const selection = {version, token: "fdb7f142-8d83-4b38-9e4f-a0bdcf292801", ...runtime};
    const binding = {...selection, requestId, workspaceId};
    const request = {requestId, taskType, metadata: {workspaceId}, originalCompletion: selection};
    let finish;
    const held = new Promise(resolve => {finish = resolve;});
    let entries = 0;
    const owner = createControlledOriginalTasks(runtime, async input => {
      assert.equal(input, request);
      entries++;
      await held;
      return {requestId, taskType, status: "succeeded", data: {synthetic: true}};
    });
    const observe = (operation, fields = {}) => owner.observe(requestId, purpose, operation, {...binding, release: false, ...fields});
    for (const requestId of [123, [request.requestId], {toString: () => request.requestId}]) {
      assert.throws(() => owner.start({...request, requestId}));
    }
    assert.equal(owner.count(), 0);
    assert.throws(() => owner.start({...request, originalCompletion: {...selection, workerStartedAt: "foreign"}}));
    assert.equal(owner.count(), 0);
    const start = owner.start(request);
    assert.equal(start.accepted, true);
    assert.equal(start.status, "running");
    assert.deepEqual(start.metadata, {workspaceId, runtimeId: runtime.runtimeId});
    assert.equal(owner.custodyCount(), 1);
    assert.equal(Object.hasOwn(start, "originalCompletion"), false);
    assert.throws(() => owner.start(request));
    assert.equal(owner.activeCount(), 1);
    assert.throws(() => owner.observe(requestId, purpose === "download" ? "conversation" : "download", "read", {...binding, release: false}));
    for (const fields of [{token: "foreign"}, {workspaceId: "workspace.foreign"}, {requestId: "foreign"},
      {version: "foreign"}, {workerStartedAt: "foreign"}, {extra: false}]) assert.throws(() => observe("read", fields));
    assert.throws(() => observe("read", {release: true}));
    assert.deepEqual(observe("completion", {release: true}), {...binding, settled: false, released: false});
    assert.equal(observe("cancel").cancelled, false);
    assert.equal(observe("read").status, "running");
    finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(entries, 1);
    assert.equal(owner.activeCount(), 0);
    assert.deepEqual(observe("completion", {release: true}), {...binding, settled: true, released: false});
    assert.deepEqual(observe("read").data, {synthetic: true});
    assert.deepEqual(observe("completion"), {...binding, settled: true, released: false});
    assert.equal(owner.activeCount(), 0);
    assert.equal(owner.custodyCount(), 1);
    assert.deepEqual(observe("completion", {release: true}), {...binding, settled: true, released: true});
    assert.equal(owner.custodyCount(), 0);
    await owner.stop();
    assert.equal(owner.count(), 0);
    assert.throws(() => observe("read"));
    assert.throws(() => owner.start(request));
  }
});

test("offline controlled original failure and stop retain their own boundaries", async () => {
  const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-18T20:00:00.000Z"};
  const requestId = "original.failed", taskType = "conversation-text-generation", workspaceId = "workspace.synthetic";
  const selection = {version: "original-conversation-completion-v1", token: "fdb7f142-8d83-4b38-9e4f-a0bdcf292801", ...runtime};
  const request = {requestId, taskType, metadata: {workspaceId}, originalCompletion: selection};
  const owner = createControlledOriginalTasks(runtime, () => {throw new Error("private synthetic error");});
  owner.start(request);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(owner.observe(requestId, "conversation", "read", {...selection, requestId, workspaceId, release: false}).error,
    {code: "controlled_task_failed", message: "Controlled fixture failed."});
  await owner.stop();
  let stopped = false;
  const awaiting = createControlledOriginalTasks(runtime, (_input, signal) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => {stopped = true; reject(new Error("fixture stopped"));}, {once: true});
  }));
  awaiting.start(request);
  await Promise.resolve();
  await awaiting.stop();
  assert.equal(stopped, true);
  assert.equal(awaiting.activeCount(), 0);
  assert.equal(awaiting.count(), 0);
  let entered = false;
  const unissued = createControlledOriginalTasks(runtime, () => {entered = true;});
  unissued.start(request);
  await unissued.stop();
  assert.equal(entered, false);
});

test("offline controlled original requests require the client's compact UTF-8 JSON", async () => {
  const decode = (body, mode, limit = 4096) => readJsonBody(Readable.from([Buffer.from(body)]), limit, mode);
  const start = {requestId: "original.synthetic", originalCompletion: {token: "synthetic"}};
  const observe = {requestId: start.requestId, release: false};
  assert.deepEqual(await decode(JSON.stringify(start), "original-start"), start);
  assert.deepEqual(await decode(JSON.stringify(observe), "original"), observe);
  for (const [text, mode] of [
    ['{"requestId":"foreign","requestId":"original.synthetic","originalCompletion":{"token":"synthetic"}}', "original-start"],
    ['{"requestId":"original.synthetic","originalCompletion":{"token":"foreign","token":"synthetic"}}', "original-start"],
    ['{"requestId":"foreign","requestId":"original.synthetic","release":false}', "original"],
    [JSON.stringify(observe, null, 2), "original"],
  ]) await assert.rejects(decode(text, mode));
  const invalidUtf8 = Buffer.concat([Buffer.from('{"requestId":"'), Buffer.from([0xff]), Buffer.from('","release":false}')]);
  await assert.rejects(decode(invalidUtf8, "original"));
  await assert.rejects(decode(JSON.stringify(observe), "original", 8), {code: "request-too-large"});

  const legacy = '{"requestId":"old","requestId":"original.synthetic"}';
  assert.deepEqual(await decode(legacy, "original-start"), {requestId: start.requestId});
  assert.deepEqual(await decode(legacy), {requestId: start.requestId});
});

test("offline controlled original status and unload retain custody through terminal read and exact release", {timeout: 10_000}, async () => {
  const token = "a".repeat(64);
  const worker = createControlledConversationRuntimeWorker({port: 0, token, scenario: "headless-conversation"});
  async function request(method, url, body) {
    const input = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body), "utf8")]);
    Object.assign(input, {method, url, headers: {authorization: `Bearer ${token}`}});
    let status, payload;
    await worker.handleRequest(input, {writeHead(code) {status = code;}, end(text) {payload = JSON.parse(text);}});
    assert.ok(Number.isSafeInteger(status));
    return {status, payload};
  }
  const assertCustody = async held => {
    const status = await request("GET", "/models/status");
    assert.deepEqual(status, {status: 200, payload: {loadedModels: [], activeTaskCount: held ? 1 : 0}});
    const unload = await request("POST", "/models/unload");
    if (held) {
      assert.equal(unload.status, 409);
      assert.equal(unload.payload.error.code, "model_unload_blocked");
    } else assert.deepEqual(unload, {status: 200, payload: {unloadedModels: [], activeTaskCount: 0}});
  };

  try {
    await assertCustody(false);
    const health = await request("GET", "/health");
    assert.equal(health.status, 200);
    const {runtimeId, workerStartedAt} = health.payload.status;
    const requestId = "original.synthetic-custody", workspaceId = "workspace.synthetic";
    const selection = {version: "original-conversation-completion-v1", runtimeId, workerStartedAt,
      token: "11111111-1111-4111-8111-111111111111"};
    const binding = {...selection, requestId, workspaceId};
    const start = await request("POST", "/tasks/start", {requestId, taskType: "conversation-text-generation",
      metadata: {workspaceId}, originalCompletion: selection,
      payload: {selectedModelId: "qualification/controlled-chat", messages: [{role: "user", content: "Synthetic custody"}]}});
    assert.equal(start.status, 200);
    assert.equal(start.payload.accepted, true);
    await assertCustody(true);

    const endpoint = `/tasks/${requestId}/conversation`;
    let completion;
    for (let attempt = 0; attempt < 120; attempt++) {
      completion = await request("POST", endpoint + "/completion", {...binding, release: false});
      assert.equal(completion.status, 200);
      if (completion.payload.settled) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.deepEqual(completion, {status: 200, payload: {...binding, settled: true, released: false}});
    await assertCustody(true);
    assert.deepEqual(await request("POST", endpoint + "/completion", {...binding, release: true}), completion);
    await assertCustody(true);

    const terminal = await request("POST", endpoint + "/read", {...binding, release: false});
    assert.equal(terminal.status, 200);
    assert.equal(terminal.payload.status, "succeeded");
    assert.equal(terminal.payload.requestId, requestId);
    await assertCustody(true);
    const foreign = await request("POST", endpoint + "/completion",
      {...binding, token: "22222222-2222-4222-8222-222222222222", release: true});
    assert.equal(foreign.status, 400);
    await assertCustody(true);
    assert.deepEqual(await request("POST", endpoint + "/completion", {...binding, release: true}),
      {status: 200, payload: {...binding, settled: true, released: true}});
    await assertCustody(false);
  } finally {
    await worker.stop();
  }
});
