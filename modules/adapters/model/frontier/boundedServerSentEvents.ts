export const PROVIDER_SSE_LIMITS = Object.freeze({bytes: 1024 * 1024, events: 4096, chunks: 16384, fields: 256});
export interface ProviderServerSentEvent {readonly event?: string; readonly data: string}
const invalid = () => new Error("Invalid bounded provider stream.");

/** Pure bounded framing. The original caller owns reader cancellation/closure.
 * Incomplete events and invalid UTF-8 cannot become a terminal response. */
export async function* readBoundedServerSentEvents(reader: ReadableStreamDefaultReader<Uint8Array>): AsyncGenerator<ProviderServerSentEvent> {
  const decoder = new TextDecoder("utf-8", {fatal: true});
  let buffer = "", bytes = 0, chunks = 0, events = 0, fields = 0;
  let data: string[] = [], event: string | undefined;
  function line(value: string): ProviderServerSentEvent | undefined {
    if (value === "") {
      const result = data.length ? Object.freeze({...(event ? {event} : {}), data: data.join("\n")}) : undefined;
      data = []; event = undefined; fields = 0;
      if (result && ++events > PROVIDER_SSE_LIMITS.events) throw invalid();
      return result;
    }
    if (++fields > PROVIDER_SSE_LIMITS.fields) throw invalid();
    if (value.startsWith(":")) return;
    const at = value.indexOf(":"), name = at < 0 ? value : value.slice(0, at);
    let content = at < 0 ? "" : value.slice(at + 1); if (content.startsWith(" ")) content = content.slice(1);
    if (name === "data") data.push(content);
    else if (name === "event") {
      if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(content)) throw invalid();
      event = content;
    }
  }
  while (true) {
    const next = await reader.read();
    if (!next.done) {
      if (!(next.value instanceof Uint8Array) || ++chunks > PROVIDER_SSE_LIMITS.chunks ||
          (bytes += next.value.byteLength) > PROVIDER_SSE_LIMITS.bytes) throw invalid();
      buffer += decoder.decode(next.value, {stream: true});
    } else buffer += decoder.decode();
    while (true) {
      const at = buffer.search(/[\r\n]/); if (at < 0) break;
      if (!next.done && buffer[at] === "\r" && at === buffer.length - 1) break;
      const width = buffer[at] === "\r" && buffer[at + 1] === "\n" ? 2 : 1;
      const value = buffer.slice(0, at); buffer = buffer.slice(at + width);
      const result = line(value); if (result) yield result;
    }
    if (next.done) {
      if (buffer || data.length || event) throw invalid();
      return;
    }
  }
}
