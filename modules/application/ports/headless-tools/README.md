# Headless tool broker port

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Application orchestration consumes finite tool descriptions, selected public
guides and serialized JSON calls through `HeadlessToolBrokerPort`. A host supplies
the implementation. SDK, Zod, provider, connection and storage choices stay in
adapters or composition roots.

The caller supplies its captured authority check and cancellation signal. Neither
tool selection nor a successful schema check grants an action permission. Original
headless operation owners still check actor, workspace, revisions and approvals.
`unconfirmed` means dispatch occurred but its result cannot be confirmed. It grants
no retry or permission to release model/automation ownership. The caller must keep
that custody until its original owner settles it. `not-dispatched` describes only
this invocation; it says nothing about earlier uncertain work.

`headless.busy` is a known non-entry result from the original host admission.
It does not identify another owner or disclose their work. The client must wait
for the current automation to finish, or use that automation's original controls
to request Stop. Stop acknowledgement alone does not prove cleanup. Unknown
admission, lost replies, withdrawal and malformed records remain unavailable or
unconfirmed; they must not be described as known busy or automatically retried.

Public guides use fixed identifiers and host-provided public text. The broker
cannot load a model-selected file or resource. Provider disclosure, host admission,
background-task settlement and approval UI remain separate application concerns.

The application discovery ceiling permits the existing 34-tool catalog plus one
explicitly composed question tool, for 35 total. The 256KiB discovery bound stays
unchanged. Original MCP catalogs retain their 34-tool ceiling; this constant
does not enable a new external tool, model call, connection or production source.
The optional question decorator preserves original descriptions, schemas,
annotations, guides and ordinary outcomes. It accepts only host-defined form
templates. Actual waiting and provider continuation require their own original
lifetime and outbound approval composition.

