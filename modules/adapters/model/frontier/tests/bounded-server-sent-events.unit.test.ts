import assert from "node:assert/strict";
import {test} from "node:test";
import {readBoundedServerSentEvents, PROVIDER_SSE_LIMITS} from "../boundedServerSentEvents";
const encode = (text: string) => new TextEncoder().encode(text);
async function decode(chunks: Uint8Array[]) {
  const stream = new ReadableStream<Uint8Array>({start(controller) {for (const chunk of chunks) controller.enqueue(chunk); controller.close();}});
  const reader = stream.getReader();
  try {const values = []; for await (const event of readBoundedServerSentEvents(reader)) values.push(event); return values;}
  finally {await reader.cancel(); reader.releaseLock();}
}
test("split UTF-8, CRLF and multiline data produce exactly the original framed events", async () => {
  const bytes = encode('\ufeff: keepalive\r\nevent: response.created\r\ndata: {"text":\r\ndata: "hello 🌎"}\r\n\r\ndata: next\n\n');
  assert.deepEqual(await decode([...bytes].map(byte => Uint8Array.of(byte))), [
    {event: "response.created", data: '{"text":\n"hello 🌎"}'}, {data: "next"},
  ]);
});
test("incomplete event, invalid UTF-8 and invalid event field cannot supply completion", async () => {
  for (const data of [encode('data: {"unfinished":true}\n'), encode('event: invalid event\ndata: {}\n\n'), Uint8Array.of(0xf0, 0x9f)])
    await assert.rejects(decode([data]));
});
test("byte, event, chunk and field counts are bounded independently", async () => {
  for (const data of [[new Uint8Array(PROVIDER_SSE_LIMITS.bytes + 1)],
    [encode('data: {}\n\n'.repeat(PROVIDER_SSE_LIMITS.events + 1))],
    Array.from({length: PROVIDER_SSE_LIMITS.chunks + 1}, () => new Uint8Array()),
    [encode(': comment\n'.repeat(PROVIDER_SSE_LIMITS.fields + 1) + '\n')]]) await assert.rejects(decode(data));
});
test("comment-only frames are not model events and framing does not close its caller's reader", async () => {
  assert.deepEqual(await decode([encode(': ping\n\n'), encode('event: unused\n\ndata: {}\r\r')]), [{data: '{}'}]);
});
