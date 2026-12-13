> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Original session settlement may finish its retained original reservation after
background work ends. It observes physical provider/task history and grants no
business permission or old-result access. A closed or uncertain session cannot
submit again after settlement becomes true. Missing/unbound originals and
unknown acknowledgements remain pending; no status or saved ID can replace them.

# Private frontier assistant provider port

The host selects a provider and binds the original authorized credential resolver.
`createConversation` captures the exact model, instructions, public tool descriptions,
output/deadline limits and original lifetime. Construction performs no credential
lookup or network request. Conversation history is private, bounded and ephemeral.

`reply` accepts a user message or the result of its exact pending function call.
It returns public text, one complete function suggestion, or a fixed failure code.
Model text and arguments are untrusted. The original headless broker must validate
and authorize any suggested action; this port never executes it. The original
application owner must approve disclosure/spending and select shared admission.
Saved credentials, tool descriptions and a model response grant no such authority.

Only output text reaches the guarded synchronous text observer. Private reasoning,
provider-native objects, headers and errors stay out of public responses. Providers
retain required protocol continuity privately; it is not caller-supplied permission.
The UI must render public model text as text, never executable markup.

`isSettled` observes already confirmed original request, reader and listener cleanup.
A reply, timeout, abort, task row or empty UI cannot substitute for this witness.
Unknown work remains unavailable for automatic retry. Closing a conversation fences
future use and requests original cancellation; it does not assert remote completion.
Production hosts, global/background admission, approvals, drawer and live-provider
qualification remain separate from protocol component tests.

OpenAI, Anthropic and Gemini implement this same private port through one shared original
request/reader/listener owner. Each source-defined protocol retains its exact
tool/result and required reasoning continuity internally. A confirmed normal
output-token stop is a limit failure, not permission to return a partial action
and not an invented lost connection. Original terminal and cleanup proof remains
required; uncertain delivery or forbidden protocol work cannot grant retry credit.

Gemini retains private ordered Interactions steps and original function ID/name
for stateless result replay. Public inputs remain provider-neutral. The adapter
does not execute tools, infer token-stop reasons from usage, or expose thought
signatures. Synthetic protocol evidence does not qualify actual provider service.

## Private application sessions

The optional private session `controlTask` continues only its acknowledged
original task through the same lease/source. Hosts supply fixed current task
authority separately from the expired provider key/turn and fresh caller
authority for each control. Stop does not restart the provider protocol.
No new lease, provider request, outbound transfer or task-ID adoption occurs.
Absent support refuses controls and preserves ordinary session calls. The whole
control return stays fenced against settlement; original job/native completion
and every registered IO participant remain independently necessary.

The session port adds bounded written-request orchestration without provider or
transport types. The outbound binding holds original lineage, provider/model and
opaque credential/grant revisions. Its mandatory host-owned projector sees the
fixed context and each exact input; source reads and tool results cannot authorize
external disclosure. A concrete projector must deny secrets, system-private and
unapproved source content before production use. The port itself supplies no pass.

The tool-invocation port prepares only the same original broker invocation and
independent completion observer. Preparation is synchronous and inert. Background
workers and original transport/reader cleanup cannot be inferred from returned
values. Durable admission remains separate. Session limits bound calls, steps,
allocated output tokens and duration; allocation is not measured billing.
Close fences presentation and requests cancellation without declaring settlement.
Original generation/pending checks surround awaited cleanup observations.
Concrete projection, host/key binding, original background/global owners and
actual UI/provider checks remain pending after component tests.

The in-app host port owns a private session ledger. Caller keys are original frame/document capabilities supplied by the host, never IDs from request bodies. Selection and source preparation stay host-owned. Requests can open, submit, read, stop and decide the original outbound review. Display or form answers grant no provider or tool permission. Original settlement remains separate after delivery or authority ends.

Paired optional `readQuestion`/`submitQuestion` methods belong to that same
prepared source. The app captures the receiver and both methods; a partial or
replaced pair is unavailable. Preparation receives the original app session ID
minted before the factory is called. Question data cannot select another owner
or deadline. The original private question owner still checks currentness,
actual fields and expiry. A source without the pair preserves ordinary chat and
refuses answer commands. A controlled Root can compose an original question wait
behind that pair. It retains the same turn signal, deadline and admission and
supplies no other native completion proof. Private answer results return through
the same provider conversation and original outbound projection. The existing
call/token/time budgets and sharing decisions still apply; an ordinary answer
grants no permission. Production host templates and host qualification remain
separate.

An original source may supply paired `readTasks` and `controlTask` methods. The
application captures both methods and their receiver before use. Every read or
Stop needs current business authority and an exact issued task/revision. Its
fresh control signal is independent of the expired provider turn or key. No
renderer tool name, arbitrary arguments, new job, Save or provider call crosses
this port. Physical observation retains all original native and read IO.
