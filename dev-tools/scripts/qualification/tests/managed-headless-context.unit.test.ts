import assert from "node:assert/strict";
import {mkdtemp, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import {test} from "node:test";
import ts from "typescript";
import {assertCurrentContextWorker, startManagedReferenceHost} from "../visual-composer/managed-reference-host";
import {contextLeaseRetirementConfirmed} from "../visual-composer/e2e/headless-context-workflow";
import {callAssetFeatureTool, AssetWorkflowDiagnosticError, assetWorkflowFailureFacts} from "../visual-composer/headless-asset-workflow-journey";
import {HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS} from "../../../../modules/contracts/headless";

test("Context reuses the wire-aware shared caller without changing ordinary reads or leaking SDK failures", async () => {
  const calls: unknown[] = [];
  const client = {async callTool(...args: unknown[]) {
    calls.push(args); return {content: [{type: "text", text: '{"ok":false,"code":"headless.unavailable"}'}], isError: true};
  }};
  for (const name of ["aisb_context_task", "aisb_run_approved_build_step"]) {
    assert.deepEqual(await callAssetFeatureTool(client as never, name, {}), {ok: false, code: "headless.unavailable"});
  }
  assert.deepEqual(calls, [
    [{name: "aisb_context_task", arguments: {}}, {timeout: 8_000}],
    [{name: "aisb_run_approved_build_step", arguments: {}}, {timeout: HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS}],
  ]);
  const privateMessage = "PRIVATE synthetic SDK diagnostic";
  await assert.rejects(callAssetFeatureTool({async callTool() {
    throw Object.assign(new Error(privateMessage), {code: "REQUEST_TIMEOUT"});
  }} as never, "aisb_context_task"), error => {
    assert.ok(error instanceof AssetWorkflowDiagnosticError);
    assert.equal(error.code, "qualification.tool-failure"); assert.equal(error.toolCode, "REQUEST_TIMEOUT");
    assert.ok(!JSON.stringify(error).includes(privateMessage)); assert.ok(!error.message.includes(privateMessage)); return true;
  });
  for (const text of ['{"ok":false,"code":"headless.unavailable","private":"PRIVATE"}', "not JSON"]) {
    await assert.rejects(callAssetFeatureTool({async callTool() {return {content: [{type: "text", text}], isError: true};}} as never, "aisb_context_task"));
  }
  const oversized = JSON.stringify({ok: true, value: {text: "é".repeat(32 * 1024)}});
  assert.ok(oversized.length < 64 * 1024 && Buffer.byteLength(oversized, "utf8") > 64 * 1024);
  assert.equal(JSON.parse(oversized).ok, true);
  await assert.rejects(callAssetFeatureTool({async callTool() {
    return {content: [{type: "text", text: oversized}]};
  }} as never, "aisb_context_task"), {name: "AssertionError"});
});

test("Context failure details use frozen original facts without inspecting active or forged caught values", () => {
  const original = new AssetWorkflowDiagnosticError("qualification.tool-failure", {toolCode: "REQUEST_TIMEOUT"});
  const facts = assetWorkflowFailureFacts(original);
  assert.deepEqual(facts, {code: "qualification.tool-failure", toolCode: "REQUEST_TIMEOUT"});
  assert.ok(Object.isFrozen(facts));
  let traps = 0; const active = () => {traps++; throw new Error("PRIVATE synthetic value");};
  Object.defineProperties(original, {code: {get: active}, toolCode: {get: active}});
  assert.equal(assetWorkflowFailureFacts(original), facts);
  const proxy = new Proxy(original, {get: active, getPrototypeOf: active, ownKeys: active, getOwnPropertyDescriptor: active});
  const forged = Object.assign(Object.create(AssetWorkflowDiagnosticError.prototype), {code: "PRIVATE", toolCode: "PRIVATE"});
  const getters = Object.defineProperties({}, {code: {get: active}, toolCode: {get: active}});
  for (const value of [proxy, forged, getters, null, "PRIVATE", 7, new Error("PRIVATE")]) {
    assert.equal(assetWorkflowFailureFacts(value), undefined);
  }
  const malformed = new AssetWorkflowDiagnosticError("PRIVATE", {toolCode: "PRIVATE"});
  assert.deepEqual(assetWorkflowFailureFacts(malformed), {code: "unexpected-reply", toolCode: null});
  assert.equal(traps, 0); assert.ok(!JSON.stringify([facts, assetWorkflowFailureFacts(malformed)]).includes("PRIVATE"));
});

test("Managed Context entry typechecks against the installed SDK", {timeout: 120_000}, () => {
  // Parse the actual fixed entry without executing its host/model startup.
  // Match the established Managed strict compiler profile, including JS owners.
  const program = ts.createProgram([path.resolve("dev-tools/scripts/qualification/visual-composer/managed-headless-context.ts")], {
    noEmit: true, strict: true, skipLibCheck: true, allowJs: true,
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, esModuleInterop: true,
    jsx: ts.JsxEmit.ReactJSX, lib: ["lib.es2024.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.ok(diagnostics.length <= 64, "The fixed Context entry produced too many type diagnostics.");
  assert.deepEqual(diagnostics.map(item => {
    const file = item.file ? path.relative(process.cwd(), item.file.fileName).replaceAll("\\", "/") : "";
    const confined = /^(?:apps|modules|dev-tools)\/[A-Za-z0-9_./-]+$/.test(file) && !file.split("/").includes("..");
    return {code: item.code, ...(confined && item.file && item.start !== undefined ?
      {file, line: item.file.getLineAndCharacterOfPosition(item.start).line + 1} : {})};
  }), [], "The original Context entry must use the current SDK and owner contracts.");
});

test("Context revoke proof requires affirmative retirement, never an unavailable or denied status", () => {
  for (const value of [{ok: true, value: {kind: "ended"}}, {ok: true, value: {kind: "request", request: {status: "ended"}}}])
    assert.equal(contextLeaseRetirementConfirmed(value), true);
  for (const value of [{}, {ok: false, code: "headless.unavailable"}, {ok: false, code: "headless.forbidden"},
    {ok: false, value: {kind: "ended"}}, {ok: true, value: {kind: "request", request: {status: "active"}}},
    {ok: true, value: {kind: "other", request: {status: "ended"}}}, {ok: true, value: {kind: "request"}}, {ok: true}])
    assert.equal(contextLeaseRetirementConfirmed(value), false);
});

test("Managed Context mode refuses unrelated fixture configurations before allocating an owned host", async () => {
  for (const options of [{headlessContext: true}, {headlessContext: true, headlessAgent: true, headlessBrowser: true},
    {headlessContext: true, headlessAgent: true, headlessPlanReview: true}]) {
    await assert.rejects(startManagedReferenceHost("", options), {name: "AssertionError"});
  }
});

test("Managed Context freshness compares each fixed packaged worker file to its actual source", async () => {
  const base = path.resolve(".local-codex/t"); await mkdir(base, {recursive: true});
  const root = await mkdtemp(path.join(base, "managed-context-freshness-"));
  const names = ["main.py", "models.py", "tasks/context_generation.py", "tasks/context_artifact_operation.py", "tasks/local_text_generation.py"];
  const source = path.join(root, "modules/adapters/runtime/python/worker"), target = path.join(root, "out/ai-system-builder-win32-x64/resources/worker");
  try {
    for (const name of names) {
      for (const folder of [source, target]) {await mkdir(path.dirname(path.join(folder, name)), {recursive: true}); await writeFile(path.join(folder, name), "# fixed synthetic worker\n");}
    }
    await assertCurrentContextWorker(root);
    for (const name of names) {
      await writeFile(path.join(target, name), "# changed\n");
      await assert.rejects(assertCurrentContextWorker(root), /Rebuild the packaged worker/);
      await writeFile(path.join(target, name), "# fixed synthetic worker\n");
    }
    await writeFile(path.join(target, names[0]), Buffer.alloc(1024 ** 2 + 1));
    await assert.rejects(assertCurrentContextWorker(root), {name: "AssertionError"});
  } finally {assert.equal(path.dirname(root), base); await rm(root, {recursive: true});}
});

test("Managed Context keeps installed input opt-in, seeds once and uses independent actual credentials and shutdown", async () => {
  const host = await readFile("dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts", "utf8");
  for (const required of ["options.headlessContext ? async", "!contextSeedReserved", "contextSeedReserved = true",
    "verifyManagedContextFixtureModel", 'workspace.status === "active"', "forOrganization(organizationId)",
    "registry.registerDownloadedModel", "...(options.headlessContext ? {seedContextModel} : {})", "assertCurrentContextWorker(root)"])
    assert.ok(host.includes(required), required);
  assert.ok(host.includes("HF_HOME: environment.HF_HUB_CACHE, TRANSFORMERS_CACHE: environment.HF_HUB_CACHE"));
  const start = host.indexOf("const seedContextModel ="), end = host.indexOf("const common =", start);
  assert.ok(start >= 0 && end > start);
  for (const forbidden of ["saveExecutionApproval", "saveHeadless", "saveContext", "getContextStart", "saveTask"])
    assert.ok(!host.slice(start, end).includes(forbidden));
  const runner = await readFile("dev-tools/scripts/qualification/visual-composer/managed-headless-context.ts", "utf8");
  for (const required of ["headlessContext: true", "fixture.seedContextModel(workspaceId)", "StdioClientTransport",
    "presentation ? agent!.access : agent!.planReview!", "NODE_EXTRA_CA_CERTS: agent!.caFile", 'serviceWorkers: "block"',
    'dataButtonLabel: "Artifacts"', "runHeadlessContextWorkflow", "route.abort()", "await fixture.stop()", "await client.close()",
    "await browser?.close()", 'flag: "wx"', "safeQualificationFailureType", "HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS",
    "client.callTool({name, arguments: input}, {timeout})", "decodePortfolioContextReply(result)"])
    assert.ok(runner.includes(required), required);
  for (const forbidden of ["ignoreHTTPSErrors", "NODE_TLS_REJECT_UNAUTHORIZED", "tracing.start", "page.screenshot", "recordVideo"])
    assert.ok(!runner.includes(forbidden), forbidden);
});
