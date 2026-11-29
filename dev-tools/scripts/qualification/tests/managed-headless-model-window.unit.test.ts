import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {Client, SdkError, SdkErrorCode} from "@modelcontextprotocol/client";
import {InMemoryTransport, McpServer} from "@modelcontextprotocol/server";
import {z} from "zod/v4";
import {callManagedModelFeatureTool, savedModelWindowIntent} from "../visual-composer/managed-headless-model-window";

const at = "2026-11-28T00:00:00.000Z";
test("Model window proof projects only the exact saved record and timestamp", () => {
  const raw = {modelRecordId: "model.saved", updatedAt: at, displayName: "Synthetic model", localPath: "private-ignored"};
  assert.deepEqual(savedModelWindowIntent(raw), {action: "show-model", modelRecordId: "model.saved", modelUpdatedAt: at});
  assert.ok(Object.isFrozen(savedModelWindowIntent(raw)));
  assert.deepEqual(savedModelWindowIntent({modelRecordId: "model.saved", createdAt: at}),
    {action: "show-model", modelRecordId: "model.saved", modelUpdatedAt: at});
});
test("malformed or active Model selectors cannot become display evidence", () => {
  let reads = 0;
  for (const value of [undefined, null, [], {}, {modelRecordId: "../model", updatedAt: at},
    {modelRecordId: "model.saved", updatedAt: "not-a-time"},
    {get modelRecordId() {reads++; return "model.saved";}, updatedAt: at},
    new Proxy({modelRecordId: "model.saved", updatedAt: at}, {get() {reads++; throw new Error("Do not read.");}})])
    assert.throws(() => savedModelWindowIntent(value));
  assert.equal(reads, 0);
});

async function sdkPair(t: TestContext, handler: (input: {value?: string}, context: {mcpReq: {signal: AbortSignal}}) => Promise<{content: {type: "text"; text: string}[]}>) {
  const server = new McpServer({name: "in-memory-model-feature", version: "1"});
  server.registerTool("fixture", {inputSchema: z.strictObject({value: z.string().optional()})}, handler);
  const client = new Client({name: "in-memory-model-feature", version: "1"});
  t.after(async () => {try {await client.close();} finally {await server.close();}});
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport); await client.connect(clientTransport);
  return client;
}

test("the original SDK client preserves tool arguments and decodes a bounded reply", async t => {
  let calls = 0;
  const client = await sdkPair(t, async input => {
    calls++; assert.deepEqual(input, {value: "synthetic"});
    return {content: [{type: "text", text: JSON.stringify({ok: true, value: input.value})}]};
  });
  assert.deepEqual(await callManagedModelFeatureTool(client, "fixture", {value: "synthetic"}), {ok: true, value: "synthetic"});
  assert.equal(calls, 1);
});

test("the actual SDK times out and cancels a stalled tool at the configured deadline", {timeout: 10_000}, async t => {
  let entered = false, cancelled = false;
  const client = await sdkPair(t, async (_input, context) => {
    entered = true;
    await new Promise<void>(resolve => {
      const stop = () => {cancelled = true; resolve();};
      if (context.mcpReq.signal.aborted) stop(); else context.mcpReq.signal.addEventListener("abort", stop, {once: true});
    });
    return {content: [{type: "text", text: '{"ok":false}'}]};
  });
  await assert.rejects(() => callManagedModelFeatureTool(client, "fixture"),
    error => error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(entered, true); assert.equal(cancelled, true);
});

test("reply admission preserves the exact UTF-8 byte bound and refuses malformed or extra content", async () => {
  const response = (text: string) => ({content: [{type: "text", text}]});
  const json = '{"ok":true}', exact = response(" ".repeat(64 * 1024 - Buffer.byteLength(json)) + json);
  const client = (value: unknown) => ({async callTool() {return value;}}) as Pick<Client, "callTool">;
  assert.deepEqual(await callManagedModelFeatureTool(client(exact), "fixture"), {ok: true});
  const unicode = JSON.stringify({value: "\u20ac".repeat(24_000)});
  assert.ok(unicode.length < 64 * 1024 && Buffer.byteLength(unicode, "utf8") > 64 * 1024);
  for (const bad of [{content: []}, {content: [...exact.content, ...exact.content]}, response(exact.content[0]!.text + " "),
    response(unicode), response("invalid-json"), {content: [{type: "image", data: "synthetic", mimeType: "image/png"}]}])
    await assert.rejects(() => callManagedModelFeatureTool(client(bad), "fixture"));
});
