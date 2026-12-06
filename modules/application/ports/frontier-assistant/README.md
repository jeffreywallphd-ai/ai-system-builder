> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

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
