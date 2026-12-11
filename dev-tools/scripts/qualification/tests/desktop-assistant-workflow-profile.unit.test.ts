import assert from "node:assert/strict";
import test from "node:test";
import {Script} from "node:vm";
import {DESKTOP_ASSISTANT_WORKFLOW_TITLE, DESKTOP_ASSISTANT_WORKFLOW_ARGUMENTS,
  requireDesktopAssistantFocusConsent, readAssistantWorkflowLoopbackInstaller,
  startAssistantWorkflowServer} from "../visual-composer/desktop-assistant-workflow-profile";
import {ASSISTANT_WORKFLOW_SYNTHETIC_KEY, ASSISTANT_WORKFLOW_COMPLETION,
  type AssistantWorkflowLoopbackGlobal} from "../visual-composer/assistant-workflow-protocol";
import {createOpenAIFrontierAssistantAdapter} from "../../../../modules/adapters/model/frontier/createOpenAIFrontierAssistantAdapter";
test("Desktop assistant qualification selects one actual app journey without automatic retries", () => {
  assert.deepEqual(DESKTOP_ASSISTANT_WORKFLOW_ARGUMENTS, ["node_modules/@playwright/test/cli.js", "test",
    "--config=dev-tools/config/playwright.visual-composer.config.ts", "--project=packaged-desktop", "--workers=1",
    "--retries=0", "--forbid-only", `--grep=${DESKTOP_ASSISTANT_WORKFLOW_TITLE}$`, "packaged-desktop-frontier-assistant.e2e.spec.ts"]);
  assert.ok(Object.isFrozen(DESKTOP_ASSISTANT_WORKFLOW_ARGUMENTS));
  const match = new RegExp(DESKTOP_ASSISTANT_WORKFLOW_ARGUMENTS.find(value => value.startsWith("--grep="))!.slice(7));
  assert.equal(match.test("[packaged-desktop] › fixture › " + DESKTOP_ASSISTANT_WORKFLOW_TITLE), true);
  assert.equal(match.test(DESKTOP_ASSISTANT_WORKFLOW_TITLE + " unrelated"), false);
  assert.throws(() => requireDesktopAssistantFocusConsent({}));
  requireDesktopAssistantFocusConsent({AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "1"});
});

test("native loopback HTTP preserves the real provider codec, terminal witness and owned socket cleanup", async () => {
  const fixture = await startAssistantWorkflowServer();
  const realm = {Response, Headers, AbortSignal, AbortController, TextEncoder, Uint8Array, URL,
    fetch: globalThis.fetch, console: {info() {}}, selection: fixture.selection} as unknown as AssistantWorkflowLoopbackGlobal;
  new Script("(" + readAssistantWorkflowLoopbackInstaller().toString() + ")(undefined, selection)")
    .runInNewContext(realm, {timeout: 1000});
  const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => ASSISTANT_WORKFLOW_SYNTHETIC_KEY,
    fetch: realm.fetch});
  const session = adapter.createConversation({modelId: "synthetic/loopback-fixture", instructions: "Public synthetic instructions.",
    tools: [], maxOutputTokens: 64, timeoutMs: 3000}, () => true); assert.ok(session);
  try {
    const reply = session.reply({kind: "user", text: "A public fixture message."},
      {signal: new AbortController().signal, isCurrent: () => true});
    const deadline = performance.now() + 2000;
    while (!fixture.protocol.snapshot().pending && performance.now() < deadline) await new Promise(done => setTimeout(done, 10));
    assert.equal(fixture.protocol.snapshot().pending, true); fixture.protocol.text();
    const result = await reply; assert.equal(result.kind, "message");
    if (result.kind === "message") assert.equal(result.text, ASSISTANT_WORKFLOW_COMPLETION);
    assert.equal(await session.isSettled(), true);
    assert.equal(fixture.protocol.snapshot().calls, 1);
    const refused = await globalThis.fetch(fixture.selection.url, {method: "POST", headers: {"content-type": "application/json"}, body: '{"input":[]}'});
    assert.equal(refused.status, 403); assert.equal(fixture.protocol.snapshot().calls, 1);
    await assert.rejects(realm.fetch("https://unexpected.invalid/"));
    realm.__aisbAssistantLoopbackQualification!.close();
    await assert.rejects(realm.fetch("https://api.openai.com/v1/responses", {method: "POST",
      headers: {authorization: "Bearer " + ASSISTANT_WORKFLOW_SYNTHETIC_KEY}, body: '{"input":[]}'}));
  } finally {session.close(); realm.__aisbAssistantLoopbackQualification?.close(); await fixture.close();}
});

test("loopback installer rejects foreign destinations and malformed configuration before any forwarding", () => {
  const install = readAssistantWorkflowLoopbackInstaller(); let requests = 0;
  const good = {url: "http://127.0.0.1:12345/provider", nonce: "a".repeat(64)};
  const candidates = [{...good, url: "https://127.0.0.1:12345/provider"}, {...good, url: "http://localhost:12345/provider"},
    {...good, url: "http://127.0.0.1:12345/other"}, {...good, url: good.url + "?secret=private-value"},
    {...good, nonce: "wrong"}, {...good, extra: true}, Object.create(good)];
  for (const selection of candidates) {
    const realm = {Response, Headers, AbortSignal, AbortController, TextEncoder, Uint8Array, URL,
      fetch: async () => {requests++; throw Error("No network.");}, selection};
    assert.throws(() => new Script("(" + install.toString() + ")(undefined, selection)").runInNewContext(realm, {timeout: 1000}));
  }
  assert.equal(requests, 0);
});

test("owned loopback fixture retires only its closed protocol expectation between real codec sessions", async () => {
  const fixture = await startAssistantWorkflowServer();
  const realm = {Response, Headers, AbortSignal, AbortController, TextEncoder, Uint8Array, URL,
    fetch: globalThis.fetch, console: {info() {}}, selection: fixture.selection} as unknown as AssistantWorkflowLoopbackGlobal;
  new Script("(" + readAssistantWorkflowLoopbackInstaller().toString() + ")(undefined, selection)")
    .runInNewContext(realm, {timeout: 1000});
  const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => ASSISTANT_WORKFLOW_SYNTHETIC_KEY, fetch: realm.fetch});
  const definition = {modelId: "synthetic/loopback-closed-turn", instructions: "Public synthetic instructions.",
    tools: [{name: "aisb_host_describe", description: "Read public synthetic host metadata.",
      inputSchemaJson: '{"type":"object","properties":{},"additionalProperties":false}', annotations: {readOnlyHint: true}}],
    maxOutputTokens: 64, timeoutMs: 3000};
  const original = adapter.createConversation(definition, () => true), fresh = adapter.createConversation(definition, () => true);
  assert.ok(original && fresh);
  const held = async () => {
    const deadline = performance.now() + 2000;
    while (!fixture.protocol.snapshot().pending && performance.now() < deadline) await new Promise(done => setTimeout(done, 10));
    assert.equal(fixture.protocol.snapshot().pending, true);
  };
  try {
    const first = original.reply({kind: "user", text: "Synthetic original message."},
      {signal: new AbortController().signal, isCurrent: () => true});
    await held(); fixture.protocol.tool("aisb_host_describe", "{}");
    assert.equal((await first).kind, "tool-call"); original.close();
    fixture.protocol.retireClosedToolTurn();
    assert.equal(fixture.protocol.snapshot().calls, 1); assert.equal(fixture.protocol.snapshot().result, undefined);
    const next = fresh.reply({kind: "user", text: "Synthetic fresh message."},
      {signal: new AbortController().signal, isCurrent: () => true});
    await held(); assert.equal(fixture.protocol.snapshot().result, undefined); fixture.protocol.text();
    assert.equal((await next).kind, "message"); assert.equal(fixture.protocol.snapshot().calls, 2);
  } finally {original.close(); fresh.close(); realm.__aisbAssistantLoopbackQualification?.close(); await fixture.close();}
});
