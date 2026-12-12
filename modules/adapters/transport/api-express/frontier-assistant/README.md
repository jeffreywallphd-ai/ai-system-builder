# In-app assistant HTTP

Question read and `answer-question` reuse this route, the original private
browser document proof and current actor/organization/workspace authorization.
No answer can mint document proof, approve a transfer or start another turn.
Before copying a private source response, the Node boundary rejects nested
proxies/accessors in question and receipt fields. Closed contract readers still
enforce all correlation and byte limits. Values do not appear in public receipts.
Focused tests compose the actual application/question owners through loopback
HTTP with synthetic trusted sources; they do not qualify production broker waits.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Register exact `POST /api/assistant` after existing TLS, authentication and organization middleware. The Root resolves the original authenticated browser document. A bearer token, organization or workspace selection alone does not supply this capability. No global caller fallback is allowed. The service repeats business authorization.

Raw JSON, content type, bytes, eight active responses and the existing 12-second delivery deadline are bounded. Replies are correlated, validated and noncacheable. Original handler and caller permission fences run after waits. Exceptions and raw provider bodies never become public errors. Closing a response ends delivery without proving the accepted job settled. The host owns Stop and independent cleanup. This adapter is not selected by default startup; Root/document/action and central route policy must be composed and qualified before activation.

## Managed browser document transport

The server bootstrap registers this authenticated route after security and
organization context, before the general JSON parser. It requires the configured
exact browser Origin and original issuer-verified browser client. The route
retains its own strict raw-body limit and rejects pre-parsed, compressed,
oversized or malformed input.

A successful fresh open can return x-aisb-assistant-document in the response
headers. The browser retains that private proof for this app document and sends
it with later assistant requests. It is not a tool field, permission grant,
persisted secret or bearer replacement. The same verified credential, actor and
workspace must remain current. A missing or foreign proof cannot adopt an old
session. The adapter publishes proof only with a valid current response.

Task read/Stop uses the same finite assistant command contract and original
document proof. The Root resolves the same browser/actor/workspace owner and
the application selects an issued task ID/revision. Reject arbitrary tool data,
foreign proof and withdrawn publication permission. A task request cannot mint
or return a new proof, invoke a provider or establish physical cleanup.
