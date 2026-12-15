> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Frontier assistant provider adapters

The OpenAI adapter implements the approved Responses protocol behind the private
application port. It sends only to `https://api.openai.com/v1/responses`, with normal
TLS verification, header-only credentials, redirect refusal and no cookies/cache.
Explicit global TLS-verification disablement refuses before credential/network use.
Factories bind original methods and perform no I/O. The original credential
service remains responsible for current organization/provider use permission.
The host must also authorize source disclosure, spending and global admission.
Configured app hosts select these adapters through the shared assistant controller.

Requests use explicit model/output/deadline choices, function tools only,
`parallel_tool_calls:false`, `store:false`, `background:false` and disabled truncation.
There is no endpoint override, hosted tool, model/provider fallback or hidden retry.
Passive descriptor inspection rejects proxy/accessor/custom-array tools without
executing their hooks. Original headless schemas stay unchanged; the broker owns
full schema/action authorization after one complete validated suggestion returns.

The decoder binds response/item/call identities and increasing sequence numbers,
assembles argument fragments, checks final items, refuses multiple/hosted calls
and preserves exact pending-call/result correlation. Required provider-encrypted
reasoning continuity stays inside the process-local history. Only explicit public
output-text events reach the synchronous observer. Keys cannot enter request
history, public text or returned actions; a withheld text tail catches a key split
across deltas. Refusal, provider errors and private reasoning never become raw
diagnostics. Returned failures use fixed codes.

## Bounds and original ownership

Requests and history are limited to 256 KiB, with at most 128 history items and
32 admitted reply attempts. The original catalog retains its 34-tool ceiling.
The app can add its existing user-input tool, for at most 35 tools, as defined by
the shared application port. All provider adapters use that same bound; a
36-tool definition is refused before any credential or network use. Adding the
question tool grants no action permission, approval or additional model lane.
User text/instructions are limited to 32 KiB, output text to 64 KiB, function
arguments to 16 KiB and tool results to 128 KiB. The host explicitly selects
1–8192 output tokens and a 1000–180000 ms deadline within this adapter's ceilings.
These private bounds are not a spending approval or a new active host policy.

SSE framing permits at most 1 MiB, 4096 events, 16384 chunks and 256 fields per
frame. UTF-8 and CRLF may split across chunks. Invalid encoding, incomplete
events, malformed lifecycles and unknown actions refuse without executing tools.
No history is silently truncated to make a request fit.

The original request/reader promise remains observed after timeout/cancellation.
Unknown HTTP delivery, missing terminal proof or failed reader/listener cleanup
cannot grant settlement or retry credit. Reader locks are released even when
cancellation fails, while cleanup stays unconfirmed. Caller listener methods are
captured and guarded; registration/removal failures cannot leak exceptions.
The session stays busy through listener cleanup and its final currentness check.
An exact failed registration may return to idle only after known no-dispatch
and successful original listener removal. Failed removal retains uncertainty.
An asynchronous registration also retains uncertainty: immediate removal cannot
prove that a late original callback will not register a listener. Recovery never
reopens a conversation that an original callback already closed.

Tests use synthetic keys, in-memory HTTP/streams and the original broker/credential
fixtures. They cover split framing, protocol/correlation, private continuity,
size/turn/deadline limits, late callers, held I/O, listener failures and key leaks.
They make no real provider request, train/download no model and repeat no accuracy
test. Real authorized provider checks, production/global/background binding and
complete assistant qualification remain pending.

## Primary protocol references

Checked on 2026-12-06: [Responses creation](https://developers.openai.com/api/reference/resources/responses/methods/create),
[streaming](https://developers.openai.com/api/docs/guides/streaming-responses),
[function calling](https://developers.openai.com/api/docs/guides/function-calling)
and [stream event reference](https://developers.openai.com/api/reference/resources/responses/streaming-events).
These specify stateless encrypted-reasoning replay, streamed argument completion
and serial function requests. The local broker still owns app permissions.

## Shared ownership and Anthropic Messages

`createFrontierAssistantProviderAdapter` owns the reviewed passive configuration,
credential/currentness, request/deadline, key filtering and original reader/listener
lifecycle for all three providers. Protocol methods are captured once. Endpoints and
header/revision choices come from a closed source-defined provider table; no model
or caller selects a URL. OpenAI keeps its existing public factory/constants and
the full original regression coverage. The shared application port is unchanged.

Anthropic uses `https://api.anthropic.com/v1/messages`, a header-only API key and
revision `2023-06-01`. It sends the documented `auto` tool choice with nested
`disable_parallel_tool_use:true`, ordinary function schemas and explicit token
limits. Ordered content blocks and final stop reasons validate before one complete
tool suggestion returns. Exact `tool_use_id` and `is_error` bind each result.
Signed thinking and redacted thinking stay private in bounded original message
history; neither becomes public text or app authority. Server/programmatic tools,
fallback models, parallel calls and unknown blocks refuse before app actions.
The prior block must stop before the next begins, so streamed public text and
accepted message/history retain the same order. Interleaved blocks are refused.
The Messages API uses explicit client message history, not a remote conversation
store; this adapter does not claim to change the provider's service-retention policy.

The shared no-dispatch path reports credential authority failure as unavailable,
without inventing a provider response. A normal token stop may end tool JSON or
thinking before it is usable. The decoder waits for the original terminal reason
and cleanup, returns a fixed limit failure and supplies no action or history.
Normal completed tool responses still require a valid complete object; normal
thinking continuity still requires its original signature. Lost terminal proof,
forbidden actions and unknown cleanup retain uncertainty without retry credit.

Anthropic references checked on 2026-12-06: [Messages](https://platform.claude.com/docs/en/api/messages),
[streaming](https://platform.claude.com/docs/en/build-with-claude/streaming),
[single-tool requests](https://platform.claude.com/docs/en/agents-and-tools/tool-use/parallel-tool-use)
and [thinking continuity](https://platform.claude.com/docs/en/build-with-claude/thinking).
Synthetic cross-provider lifecycle and Anthropic protocol fixtures run alongside
all original OpenAI/SSE, credential, broker and settings tests. Actual provider,
production/global/background, drawer/approval and roadmap qualification stay pending.

## Gemini Interactions

Gemini reuses that same provider port and original lifecycle. The documented REST
profile is `https://generativelanguage.googleapis.com/v1beta/interactions`, with a
header-only `x-goog-api-key`. Requests use `store:false`, `background:false`, explicit
output limits, client-owned step history and function tools only. They request no
thought summaries, agent, hosted tool, media or remote conversation reuse. The
profile has no verified parallel-disable field; multiple function calls are refused
locally instead of inventing a request option.

The decoder correlates `event_type`, the original interaction ID, ordered stopped
steps, terminal status and the documented final done frame. Public output consists
only of model-output text. Opaque thought signatures remain private continuity.
The exact pending function ID and name are retained privately; the caller supplies
only the matching ID and original JSON result. Named function results retain the
original error flag. Full bounded user/model/thought/function history is replayed
without a provider conversation ID. Hosted tools, media, parallel calls, unknown
frames and incomplete arguments never become app actions.

An authentic completed interaction with unusable JSON returns a fixed invalid-response
failure after original cleanup. It does not invent a token-stop reason from usage
counts. Documented `incomplete`, `failed` and `cancelled` terminals yield fixed
failures without publishing actions or replaying partial steps; an incomplete
terminal reports a limit. Status updates alone never settle a request or consume
a continuation token. Optional final steps must match assembled original content;
optional resource-type metadata may be absent but cannot identify another type.
Missing terminal proof or failed custody remains unconfirmed. These tests
qualify the protocol component only. Live provider behavior, supported real-model
selection, host/global/background admission, turn owner and UI remain pending.

Primary Gemini references checked on 2026-12-06: [Interactions creation](https://aistudio.google.com/api-reference/interactions-api/create-interaction),
[streaming](https://aistudio.google.com/docs/streaming) and
[stateless function-result continuity](https://aistudio.google.com/docs/function-calling).
The focused cohort adds Gemini protocol and shared lifecycle cases while retaining
all original OpenAI/Anthropic/SSE, credential, broker and settings fixtures.
