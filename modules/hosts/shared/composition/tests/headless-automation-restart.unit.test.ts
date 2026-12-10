import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {lstatSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {test, type TestContext} from "node:test";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy, type OpenedLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {composeAssistantCredentialOwner} from "../composeAssistantCredentialOwner";
import {composeOriginalHeadlessReadLifetime} from "../composeOriginalHeadlessReadLifetime";
import type {PreparedFrontierAssistant} from "../composeFrontierAssistantController";
import {hostAutomationFixture} from "./headless-host-automation.fixture";

const NS = "headless/automation-admission", KEY = "current";
const control = () => ({signal: new AbortController().signal, isCurrent: () => true});
const request = {name: "aisb_host_describe", argumentsJson: "{}"};
function deferred() {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};}

/** Fresh test-owned profile only. Exact known leaves are removed after handles close. */
function profile(t: TestContext) {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "aisb-chat-restart-")), owner = randomUUID();
  const marker = path.join(root, ".owner"); writeFileSync(marker, owner, {flag: "wx", mode: 0o600});
  const policy = resolveLocalSqliteDatabasePolicy({dataRootDirectory: root, databaseFileName: "chat-test.sqlite3"});
  let database: OpenedLocalSqliteDatabase | undefined;
  const close = () => {database?.close(); database = undefined;};
  t.after(() => {
    close(); assert.equal(realpathSync(root), root);
    const mark = lstatSync(marker); assert.ok(mark.isFile() && mark.nlink === 1 && mark.size === 36 && realpathSync(marker) === marker);
    assert.equal(readFileSync(marker, "utf8"), owner);
    if (lstatSync(policy.persistenceRootDirectory, {throwIfNoEntry: false})) {
      assert.equal(realpathSync(policy.persistenceRootDirectory), policy.persistenceRootDirectory);
      for (const suffix of ["", "-wal", "-shm", "-journal"]) {
        const file = policy.databaseFilePath + suffix, stat = lstatSync(file, {throwIfNoEntry: false});
        if (stat) {assert.ok(stat.isFile() && stat.nlink === 1 && realpathSync(file) === file); unlinkSync(file);}
      }
      rmdirSync(policy.persistenceRootDirectory);
    }
    unlinkSync(marker); rmdirSync(root);
  });
  return {root, owner, policy, close, async open() {
    assert.equal(database, undefined); database = await openLocalSqliteDatabase({policy});
    assert.equal(database.checkHealth().journalMode, "wal"); return database;
  }};
}

/** Actual provider adapter consumes this synthetic stream; it performs no network I/O. */
function toolStream() {
  const item = {id: "function-fixture", type: "function_call", name: request.name,
    call_id: "call-fixture", arguments: "{}", status: "completed"};
  const events = [{type: "response.created", response: {id: "response-fixture"}},
    {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", arguments: ""}},
    {type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: "{}"},
    {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: "{}"},
    {type: "response.output_item.done", output_index: 0, item},
    {type: "response.completed", response: {id: "response-fixture", status: "completed", output: [item]}}];
  return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""),
    {headers: {"content-type": "text/event-stream"}});
}

function host(documents: StructuredDocumentStore) {
  const f = hostAutomationFixture(documents), entered = deferred(), release = deferred();
  const state = {effects: 0, providers: 0, reviews: 0, keys: 0, physical: false, hold: false, retain: true, allowed: true};
  let assembly!: ReturnType<typeof composeHeadlessHostAutomation>, app: PreparedFrontierAssistant | undefined;
  const read = () => composeOriginalHeadlessReadLifetime({originalModelInvocationCapture: assembly.originals}, async () => {
    state.effects++; entered.resolve(); if (state.hold) await release.promise;
    return {ok: false as const, code: "headless.forbidden" as const};
  })();
  const credentials = composeAssistantCredentialOwner({async getSecret() {state.keys++; return "synthetic-openai-key";},
    async hasSecret() {return true;}, async setSecret() {assert.fail();}, async clearSecret() {assert.fail();}},
    {currentScope: () => f.owner.organizationId});
  assembly = composeHeadlessHostAutomation({...f.options, catalog: {async forward() {
    if (state.retain) assert.equal(assembly.originals.retainOriginalModel({isSettled: () => state.physical}), true);
    return read();
  }}, assistant: {credentials, containsProtectedContent: () => false, policy: async () => state.allowed,
    async requestReview(view) {
      state.reviews++; assert.ok(app);
      const result = await new HeadlessBuildPlanReviewUseCase(app.reviews, Date.now).decide({fingerprint: view.target.fingerprint,
        expectedRevision: view.state.revision, decision: {kind: "approve", mode: "whole-plan"}}, f.owner.hostIncarnationId, view.target.scope,
        {organizationId: f.owner.organizationId, principalId: f.owner.principalId, channel: "app-popup",
          isCurrent: () => state.allowed, canDecide: async () => state.allowed});
      assert.equal(result.ok, true);
    }, fetch: async () => {state.providers++; return toolStream();}}});
  async function consumer(kind: "external" | "in-app") {
    if (kind === "external") {
      const client = assembly.createExternalClient(f.owner); assert.ok(client);
      return {start: (active = control()) => client.call(request, active), stop: () => client.stop(), settled: () => client.observeOriginalSettlement()};
    }
    app = await assembly.controller.prepare({owner: f.owner, selection: {provider: "openai", modelId: "fixture-model"},
      definition: {modelId: "fixture-model", instructions: "Use the supplied approved tools.", tools: assembly.broker.listTools()!, maxOutputTokens: 64, timeoutMs: 5000},
      limits: {maximumProviderCalls: 2, maximumToolSteps: 1, maximumAllocatedOutputTokens: 128, maximumTurnDurationMs: 5000}}, control());
    assert.ok(app); const original = app;
    return {start: (active = control()) => original.session.submit("Describe this host.", active),
      stop: () => original.session.close(), settled: () => original.session.isSettled()};
  }
  return {f, assembly, state, entered, release, consumer};
}

for (const kind of ["external", "in-app"] as const) {
  for (const ending of ["disconnect", "cancel", "shutdown"] as const) {
    test(`${kind}: ${ending} retains original work, then only original physical closure permits retirement`, {timeout: 15_000}, async t => {
      const p = profile(t), database = await p.open(), h = host(database.documents), consumer = await h.consumer(kind);
      t.after(() => {h.release.resolve(); consumer.stop();});
      const caller = new AbortController();
      assert.equal((await consumer.start({signal: caller.signal, isCurrent: () => true})).kind, "unconfirmed");
      assert.equal(h.state.effects, 1); assert.equal((await h.assembly.inspect()).phase, "unconfirmed");
      if (ending === "cancel") caller.abort(); else consumer.stop();
      if (ending === "shutdown") h.assembly.stopAdmission();
      const other = {...h.f.owner, registeredClientId: randomUUID(), automationId: randomUUID()};
      assert.equal((await h.assembly.admission.acquire(other)).kind, ending === "shutdown" ? "unavailable" : "busy");
      assert.equal(await consumer.settled(), false); assert.equal(h.state.effects, 1);
      h.state.physical = true; assert.equal(await consumer.settled(), true);
      assert.equal((await h.assembly.inspect()).phase, "idle");
      consumer.stop(); assert.equal((await consumer.start()).kind, "not-dispatched");
      assert.equal(h.state.effects, 1); assert.equal(h.state.providers, kind === "in-app" ? 1 : 0);
      p.close(); const reopened = await p.open(), next = host(reopened.documents); next.state.retain = false;
      assert.equal((await next.assembly.inspect()).phase, "idle"); assert.equal(next.state.effects + next.state.providers, 0);
      const fresh = await next.consumer("external"); assert.equal((await fresh.start()).kind, "reply"); fresh.stop();
      assert.equal(next.state.effects, 1); assert.equal((await next.assembly.inspect()).phase, "idle");
    });
  }

  test(`${kind}: late delivery and physical completion remain independent after Stop`, {timeout: 15_000}, async t => {
    const p = profile(t), h = host((await p.open()).documents), consumer = await h.consumer(kind);
    h.state.hold = true; const started = consumer.start();
    t.after(() => {h.release.resolve(); consumer.stop();});
    await h.entered.promise; consumer.stop(); h.state.physical = true;
    assert.equal(await consumer.settled(), false, "A late delivery frame is not physical closure.");
    assert.equal((await h.assembly.admission.acquire({...h.f.owner, automationId: randomUUID()})).kind, "busy");
    h.release.resolve(); assert.notEqual((await started).kind, "reply");
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(await consumer.settled(), true); assert.equal((await h.assembly.inspect()).phase, "idle");
    assert.equal(h.state.effects, 1); assert.equal(h.state.providers, kind === "in-app" ? 1 : 0);
  });
}

for (const phase of ["reserved", "issued", "unconfirmed"] as const)
test(`abrupt exit: ${phase} state survives a fresh host without owner adoption or repeat effects`, {timeout: 45_000}, async t => {
  const p = profile(t), source = fileURLToPath(import.meta.url).endsWith(".ts");
  const child = fileURLToPath(new URL(source ? "./fixtures/headless-automation-restart-child.ts" : "./fixtures/headless-automation-restart-child.js", import.meta.url));
  const keys = new Set(["path", "systemroot", "windir", "tmp", "temp", "tmpdir"]);
  const result = spawnSync(process.execPath, [...(source ? ["--import", "tsx"] : []), child, phase, p.root], {
    windowsHide: true, timeout: 20_000, maxBuffer: 4096, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    env: {...Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.has(key.toLowerCase()))),
      AISB_RESTART_TEST_OWNER: p.owner, TSX_DISABLE_CACHE: "1", NODE_OPTIONS: "--preserve-symlinks --preserve-symlinks-main"},
  });
  assert.equal(result.signal, null); assert.equal(result.status, 73, "The fixed writer exits before original cleanup.");
  assert.equal(result.stdout, "owned admission state saved\n");
  const db = await p.open(), before = await db.documents.readDocument(NS, KEY), h = host(db.documents);
  assert.equal((await h.assembly.inspect()).phase, phase);
  for (const kind of ["external", "in-app"] as const) {
    const consumer = await h.consumer(kind);
    assert.equal((await consumer.start()).kind, "not-dispatched");
    assert.equal(await consumer.settled(), true, "Known busy non-entry closes only this unused new consumer."); consumer.stop();
  }
  const saved = before!.value as {owner: object};
  assert.equal((await h.assembly.admission.acquire({...saved.owner, isCurrent: () => true} as never)).kind, "unavailable");
  assert.deepEqual(await db.documents.readDocument(NS, KEY), before);
  assert.equal(h.state.effects + h.state.providers + h.state.reviews, 0);
  p.close(); const again = host((await p.open()).documents);
  assert.equal((await again.assembly.admission.acquire(again.f.owner)).kind, "busy");
});

test("corrupt and unavailable durable state cannot become idle or expose private details", {timeout: 15_000}, async t => {
  const p = profile(t), db = await p.open();
  await db.documents.writeDocument(NS, KEY, {version: 1, phase: "idle", private: "synthetic-private"});
  const before = await db.documents.readDocument(NS, KEY);
  for (const kind of ["external", "in-app"] as const) {
    // Each fresh consumer must encounter corrupt persistence itself. Sharing the
    // first coordinator would correctly report its already-retained local busy lane.
    const h = host(db.documents);
    await assert.rejects(h.assembly.inspect(), {message: "Automation admission state is unavailable."});
    const consumer = await h.consumer(kind), result = await consumer.start();
    assert.deepEqual(result, {kind: "unconfirmed", code: kind === "external" ? "headless.unavailable" : "assistant.unavailable"});
    assert.equal(await consumer.settled(), false); consumer.stop();
    assert.equal(JSON.stringify(result).includes("synthetic-private"), false);
    assert.equal(h.state.effects + h.state.providers, 0);
  }
  assert.deepEqual(await db.documents.readDocument(NS, KEY), before);
  p.close(); const lost = host(db.documents);
  assert.deepEqual(await lost.assembly.admission.acquire(lost.f.owner), {kind: "unconfirmed"});
  assert.equal(lost.state.effects + lost.state.providers, 0);
});
