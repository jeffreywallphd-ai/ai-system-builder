import {test} from "node:test";
import assert from "node:assert/strict";
import {deflateSync} from "node:zlib";
import {inspectGeneratedPng} from "../generatedPngInspection";

// Independent bit-at-a-time fixture CRC; do not use the production CRC or
// production parser to generate expected valid/invalid chunks.
function checksum(bytes: Buffer) {
  let crc = 0xffff_ffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb8_8320 : crc >>> 1;
  }
  return (crc ^ 0xffff_ffff) >>> 0;
}
export function pngChunk(name: string, bytes: Buffer = Buffer.alloc(0)): Buffer {
  const type = Buffer.from(name, "latin1"), length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length); crc.writeUInt32BE(checksum(Buffer.concat([type, bytes])));
  return Buffer.concat([length, type, bytes, crc]);
}
export function pngFixture(options: {color?: number; width?: number; height?: number; raw?: Buffer;
  compressed?: Buffer; beforeData?: Buffer[]; afterData?: Buffer[]; splitData?: boolean; header?: (header: Buffer) => void} = {}) {
  const width = options.width ?? 64, height = options.height ?? 64, color = options.color ?? 2;
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = color; options.header?.(header);
  const raw = options.raw ?? Buffer.alloc((1 + width * (color === 6 ? 4 : 3)) * height);
  const data = options.compressed ?? deflateSync(raw);
  const idat = options.splitData ? [pngChunk("IDAT", data.subarray(0, 3)), pngChunk("IDAT", data.subarray(3))] : [pngChunk("IDAT", data)];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk("IHDR", header),
    ...(options.beforeData ?? []), ...idat, ...(options.afterData ?? []), pngChunk("IEND")]);
}
async function inspect(bytes: Buffer, expected = {width: 64, height: 64}) {
  let offset = 0, largestRead = 0;
  await inspectGeneratedPng(async length => {
    assert.ok(length > 0 && length <= 65_536); largestRead = Math.max(largestRead, length);
    assert.ok(offset + length <= bytes.length, "fixture EOF");
    const read = bytes.subarray(offset, offset + length); offset += length; return read;
  }, expected, () => {});
  return {offset, largestRead};
}

test("PNG inspector accepts independently checksummed RGB/RGBA, split IDAT and ancillary metadata without decoding text", async () => {
  for (const color of [2, 6]) {
    const image = pngFixture({color, splitData: true, beforeData: [pngChunk("tEXt", Buffer.from("private fixture metadata"))]});
    assert.equal((await inspect(image)).offset, image.length);
  }
});
test("PNG inspector streams a real large compressed payload with fixed reads", async () => {
  const raw = Buffer.alloc((1 + 512 * 3) * 512);
  // Deterministic varying pixels with all five permitted row filters.
  let x = 7;
  for (let at = 0; at < raw.length; at++) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    raw[at] = at % (1 + 512 * 3) === 0 ? Math.floor(at / (1 + 512 * 3)) % 5 : x & 255;
  }
  const image = pngFixture({width: 512, height: 512, raw});
  const result = await inspect(image, {width: 512, height: 512});
  assert.ok(image.length > 65_536); assert.equal(result.offset, image.length); assert.equal(result.largestRead, 65_536);
});
test("PNG inspector rejects signature, header and expected-dimension mismatches", async () => {
  const changed = pngFixture(); changed[0] = 0;
  for (const bytes of [changed, pngFixture({width: 65}), pngFixture({height: 65}),
    pngFixture({header: h => {h[8] = 16;}}), pngFixture({color: 0}),
    pngFixture({header: h => {h[10] = 1;}}), pngFixture({header: h => {h[11] = 1;}}),
    pngFixture({header: h => {h[12] = 1;}}), pngFixture({width: 63})]) await assert.rejects(inspect(bytes));
});
test("PNG inspector rejects CRC damage, truncation, repeated headers and invalid chunk names", async () => {
  const crc = pngFixture(); crc[crc.length - 1] ^= 1;
  const badHighBit = pngChunk("tEXt"); badHighBit[4] |= 0x80;
  const h = Buffer.alloc(13); h.writeUInt32BE(64); h.writeUInt32BE(64, 4); h[8] = 8; h[9] = 2;
  for (const bytes of [crc, pngFixture().subarray(0, -2), pngFixture({beforeData: [pngChunk("IHDR", h)]}),
    pngFixture({beforeData: [pngChunk("tezt")]}), pngFixture({beforeData: [badHighBit]}),
    pngFixture({beforeData: [pngChunk("WHAT")]})]) await assert.rejects(inspect(bytes));
});
test("PNG inspector rejects animated PNG and invalid palette/data ordering", async () => {
  for (const bytes of [pngFixture({beforeData: [pngChunk("acTL")]}), pngFixture({beforeData: [pngChunk("fcTL")]}),
    pngFixture({beforeData: [pngChunk("fdAT")]}), pngFixture({beforeData: [pngChunk("PLTE", Buffer.alloc(2))]}),
    pngFixture({beforeData: [pngChunk("PLTE", Buffer.alloc(3)), pngChunk("PLTE", Buffer.alloc(3))]}),
    pngFixture({afterData: [pngChunk("PLTE", Buffer.alloc(3))]}),
    pngFixture({afterData: [pngChunk("tEXt"), pngChunk("IDAT")]})]) await assert.rejects(inspect(bytes));
  await inspect(pngFixture({beforeData: [pngChunk("PLTE", Buffer.alloc(3))]}));
});
test("PNG inspector rejects corrupt/truncated zlib and compressed trailing data", async t => {
  const encoded = deflateSync(Buffer.alloc(193 * 64));
  for (const [name, compressed] of [["bad stream", Buffer.from("not-zlib")], ["truncated stream", encoded.subarray(0, -1)],
    ["trailing bytes", Buffer.concat([encoded, Buffer.from("tail")])], ["second stream", Buffer.concat([encoded, encoded])]] as const) {
    await t.test(name, {timeout: 2000}, async () => {await assert.rejects(inspect(pngFixture({compressed})));});
  }
});
test("PNG inspector enforces complete bounded decompressed rows and filter bytes", async () => {
  const badFilter = Buffer.alloc(193 * 64); badFilter[193] = 5;
  for (const raw of [Buffer.alloc(193 * 64 - 1), Buffer.alloc(193 * 64 + 1), Buffer.alloc(4 * 1024 * 1024), badFilter]) {
    await assert.rejects(inspect(pngFixture({raw})));
  }
});
test("PNG inspector requires current authority around original decoder waits", async () => {
  const bytes = pngFixture(); let offset = 0;
  await assert.rejects(inspectGeneratedPng(async n => {const b = bytes.subarray(offset, offset + n); offset += n; return b;},
    {width: 64, height: 64}, () => {throw Error("permission withdrawn");}), /permission withdrawn/);
});
test("PNG inspector bounds a hostile ancillary chunk list before consuming all input", async () => {
  const bytes = pngFixture({beforeData: Array<Buffer>(65_536).fill(pngChunk("tEXt"))});
  let offset = 0, reads = 0;
  await assert.rejects(inspectGeneratedPng(async n => {
    reads++; const b = bytes.subarray(offset, offset + n); offset += n; return b;
  }, {width: 64, height: 64}, () => {}));
  assert.ok(offset < bytes.length); assert.ok(reads <= 131_075);
});
