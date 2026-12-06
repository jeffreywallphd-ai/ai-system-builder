> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Private automation admission

Hosts supply one `HeadlessAutomationAdmissionPort` for their supported running
app. Its owner context comes from original authenticated host/application lineage,
never a model label or serialized command. A lease is an opaque process-local
capability; it grants no business permission. The original authorization, approval,
actor, workspace and exact resource checks remain mandatory.

The invocation and its independent original settlement callback are private
capabilities. A reply, passive task status, timer, abort or renderer shutdown cannot
substitute for that callback. If dispatch becomes uncertain, capacity stays owned;
no public retry, reset, transfer or expiry is provided. Known idle lease retirement
may run after revocation because it grants no effect and cannot retire a later
owner. No owner identifiers or private error bodies appear in inspection results.

The current implementation is a private application component. It is not selected
by production hosts. Durable restore, exact headed/background task ownership,
host entry-point enforcement and assistant wiring must qualify before activation.
Its required host readiness gate must not return true before those prerequisites.

## Durable state port

`AutomationAdmissionStatePort` describes fixed phase/revision observations and
opaque acknowledged reservation/call capabilities. Stored identifiers are data,
never original-owner authority. The private original settlement observer reads
already confirmed invocation/cleanup; it cannot perform runtime work and is not
called inside a retriable metadata transaction. Only its own matching original
capability may resolve an uncertain call. A new instance cannot adopt saved work.
Known idle retirement is separate from revoked business permission, but cannot
erase an issued/uncertain call. This port grants no readiness, business effect,
automatic recovery or production activation. Application policy and original
host/model owners remain responsible for those prerequisites.
