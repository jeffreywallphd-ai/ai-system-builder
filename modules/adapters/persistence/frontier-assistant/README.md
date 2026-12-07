# Assistant data-sharing approval

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`createStructuredFrontierOutboundApproval` is a private adapter over the existing
platform `StructuredDocumentStore` and its owned transactions. It implements the
original `HeadlessPlanReviewPort`; trusted hosts use the existing
`HeadlessBuildPlanReviewUseCase` for human identity, decision revisions, both
approval modes and both trusted channels. Assistant transfer permission has a
distinct record family. It never grants a System change, publication, window
takeover, model start, retry or original task settlement.

Construction performs no storage or provider I/O. A fresh opaque instance binds
host, actor, organization, workspace, client, automation, provider/model, key
revision, fixed instructions/tools and usage limits. It cannot adopt an earlier
instance's history. Production has not selected this adapter yet.

The original application loop passes tool name/arguments as separate metadata
after the original broker completes. The projector accepts messages or results
from selected original tools only. A trusted human can approve sharing these
contents, including authorized private workspace data, for the bounded session,
or approve each pending provider call. Read permission alone is insufficient.
The preview lists the recipient, workspace, messages/tool scope, call/output
allocation limits, input limit, duration and expiry. Allocation bounds requests;
it does not estimate a bill or approve paid work outside that scope.

The original protected-content/key owner must supply a synchronous fail-closed
filter, and the original current actor/key owner must supply the lifetime fence.
High-confidence credential patterns are also rejected. These are trusted private
capabilities, never fields accepted from model text or a public DTO. The filter
must cover protected instructions and the original credential; this component
does not enumerate secrets or guess classification from words such as “private”.
Inspect original text leaves and decoded schema/result/argument JSON as well as
their surrounding fields. JSON escaping must not hide protected newlines, quotes
or backslashes. Recheck fixed context and prior approved input/origin references
before a continuation and after review. An iterative descriptor-safe scan bounds
nodes and bytes; at most the original 32 bounded input/origin pairs remain only
in private memory. Existing provider request/history limits still apply.
Later Root integration must qualify those exact bindings and the original broker's
resource/result policy. No blanket public-data restriction replaces approved scope.

Prepare a pending input digest within the actual owned transaction; wait for the
trusted review UI outside it. Returning from that wait supplies no permission.
Recheck the stored decision, exact input/context, actor, key, policy, signal and
deadline, then reserve call/output allocation in an acknowledged commit before
returning input to the provider. Repeat protected-content checks after the final allocation
await, and original owner/human liveness in the review acknowledgement's own
continuation. A committed allocation or decision can remain saved even when its
public acknowledgement must be withheld. These failures grant no refund or retry.
Check the captured native cancellation signal after the final active caller and
owner callbacks, then publish without another await. A callback that aborts the
real signal cannot authorize disclosure with a stale earlier signal observation.
All decisions/revocation for an instance must use
the same original owner. Later hosts must not create a second approval owner or
claim distributed revocation from a local flag. Unknown commits retire the
projector; allocation is never refunded and there is no retry or history adoption.

Only metadata, hashes, counters and decision state are persisted. Prompts, tool
arguments/results, instructions and keys are not. Each instance expires after
the existing 15-minute review interval. The existing 2048-receipt per-client/
workspace ceiling also bounds new review records in this family; no records are
deleted. Native SQLite and in-memory fixtures exercise the original transactions,
decision use case and loop/broker with synthetic provider/completion witnesses.
Actual host/key/UI/provider/global/background and parent qualification remains
pending. No model, training, accuracy or whole-product test runs here.
