import {crc32, createInflate, type Inflate} from "node:zlib";
import {finished} from "node:stream/promises";

const invalid = () => Error("The generated PNG is invalid.");
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const maximumChunks = 65_536;

/** Internal codec for the existing Comfy static 8-bit RGB/RGBA output. Reads
 * and inflation are streamed; ancillary text is never decoded or returned.
 * Unsupported formats deny rather than pretending a header is a decoded PNG. */
export async function inspectGeneratedPng(
  read: (length: number) => Promise<Buffer>,
  expected: {readonly width: number; readonly height: number},
  assertCurrent: () => void,
): Promise<void> {
  if (!(await read(8)).equals(signature)) throw invalid();
  let decoder: Inflate | undefined, decoderClosed: Promise<void> | undefined, decoderFinished: Promise<void> | undefined;
  let decoderFailure = false, decoded = 0, compressed = 0, rowBytes = 0, expectedDecoded = 0;
  let ended = false, sawData = false, dataEnded = false, sawPalette = false;
  const write = async (bytes: Buffer) => {
    assertCurrent();
    await new Promise<void>((resolve, reject) => {
      let done = false;
      const failed = () => finish(invalid());
      const finish = (error?: Error | null) => {
        if (done) return; done = true;
        decoder!.removeListener("error", failed); decoder!.removeListener("close", failed);
        error ? reject(invalid()) : resolve();
      };
      // A rejected zlib header can emit error/close without calling the write
      // callback. Observe that original terminal event too, then join close in
      // finally; otherwise a malformed file could leave this read suspended.
      decoder!.once("error", failed); decoder!.once("close", failed);
      decoder!.write(bytes, error => finish(error));
    });
    assertCurrent(); if (decoderFailure) throw invalid();
  };
  try {
    for (let index = 0; index < maximumChunks; index++) {
      const header = await read(8), length = header.readUInt32BE(0), nameBytes = header.subarray(4);
      const name = nameBytes.toString("latin1");
      if (!/^[A-Za-z]{4}$/.test(name) || name[2] !== name[2].toUpperCase() ||
          length > 0x7fff_ffff || (index === 0) !== (name === "IHDR")) throw invalid();
      if (name === "acTL" || name === "fcTL" || name === "fdAT") throw invalid();
      if (!["IHDR", "PLTE", "IDAT", "IEND"].includes(name) && name[0] === name[0].toUpperCase()) throw invalid();
      if (sawData && name !== "IDAT") dataEnded = true;
      let crc = crc32(nameBytes);
      if (name === "IHDR") {
        if (length !== 13) throw invalid();
        const data = await read(13); crc = crc32(data, crc);
        const width = data.readUInt32BE(0), height = data.readUInt32BE(4), color = data[9];
        if (!Number.isSafeInteger(expected.width) || !Number.isSafeInteger(expected.height) ||
            width < 64 || height < 64 || width > 4096 || height > 4096 ||
            width !== expected.width || height !== expected.height || data[8] !== 8 ||
            ![2, 6].includes(color) || data[10] !== 0 || data[11] !== 0 || data[12] !== 0) throw invalid();
        rowBytes = 1 + width * (color === 6 ? 4 : 3); expectedDecoded = rowBytes * height;
      } else {
        if (name === "PLTE") {
          if (sawPalette || sawData || !length || length > 768 || length % 3) throw invalid();
          sawPalette = true;
        }
        if (name === "IEND" && (length !== 0 || !sawData)) throw invalid();
        if (name === "IDAT") {
          if (dataEnded) throw invalid();
          sawData = true;
          if (!decoder) {
            decoder = createInflate({chunkSize: 16 * 1024});
            decoderClosed = new Promise<void>(resolve => decoder!.once("close", resolve));
            decoderFinished = finished(decoder, {cleanup: true});
            void decoderFinished.catch(() => {});
            decoder.on("error", () => {decoderFailure = true;});
            decoder.on("end", () => {ended = true;});
            decoder.on("data", (data: Buffer) => {
              if (data.length > expectedDecoded - decoded) decoderFailure = true;
              // Only scanline filter bytes need interpretation for structural
              // validity; pixel values and optional text stay uninterpreted.
              for (let at = (rowBytes - decoded % rowBytes) % rowBytes;
                !decoderFailure && at < data.length; at += rowBytes) {
                if (data[at] > 4) decoderFailure = true;
              }
              decoded += data.length;
              if (decoderFailure) decoder!.destroy(invalid());
            });
          }
        }
        for (let remaining = length; remaining > 0;) {
          const data = await read(Math.min(remaining, 64 * 1024));
          crc = crc32(data, crc); remaining -= data.length;
          if (name === "IDAT") {compressed += data.length; await write(data);}
        }
      }
      if ((await read(4)).readUInt32BE(0) !== crc) throw invalid();
      if (name !== "IEND") continue;
      assertCurrent();
      decoder!.end(); await decoderFinished;
      assertCurrent();
      if (decoderFailure || !ended || decoded !== expectedDecoded || decoder!.bytesWritten !== compressed) throw invalid();
      return;
    }
    throw invalid();
  } finally {
    // Observe the original decoder's actual close on both success and failure.
    // No status, outward timeout or cancellation is substituted for this event.
    if (decoder) {decoder.destroy(); await decoderClosed;}
  }
}
