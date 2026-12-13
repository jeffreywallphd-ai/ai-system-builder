# Shared question transport boundary

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

This Node-only adapter helper rejects proxies and active nested data in the new
structured-question fields before the browser-neutral codecs inspect them. HTTP
and Electron IPC reuse it. Ordinary chat retains its existing text limits; this
helper is not a new global message codec.

`isPassiveHeadlessQuestionData` exposes the same existing bounded Node fence for
the optional MCP form codec. It rejects proxies before reflection and rejects
accessors, exotic objects, cycles, excessive depth and counts. The HTTP/IPC
wrappers keep their original behavior and limits. The guard checks passive shape
only; it does not make ordinary client values trusted or authorize disclosure.

The codecs and original application owner still enforce schema, identity,
currentness, authorization and expiry. A successful guard grants no permission,
human provenance, execution or physical settlement.
