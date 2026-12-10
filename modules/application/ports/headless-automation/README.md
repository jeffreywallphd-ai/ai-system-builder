> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`OriginalModelSettlementWitness` is a host-private original owner whose
`isSettled()` reads a permanent synchronous cache fact. It performs no IO,
observation, policy, cancellation or cleanup. It is never public task data.
`OriginalModelSettlementGroupPort` groups these owners for one original model
invocation. Trusted producers register before closing registration and must
refuse further work if registration fails. Neither closing registration nor
an empty group proves completion. This is not an admission or release grant.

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

The local lease's private `observeOriginalSettlement` observes only its original
closed call. A strict confirmed original fact permits retirement, including after
business revocation or cancellation. It never makes the uncertain lease callable,
redelivers a result or starts cleanup. Pending, absent or malformed facts keep
capacity owned. This local capability does not resolve durable metadata or
reconstruct custody after restart.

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

## Composed asynchronous admission

For a known acknowledged original background call, the same durable lease can
later observe original local completion and retire its matching saved reservation.
Keep the original call frame closed and admission exclusive while observing and
retiring. Only acknowledged original idle proof or the exact original completed
call can authorize this retirement. It grants no new call or old-result delivery.
Original completion confirmation checks passive unchanged host/identity custody,
independently of later business revocation. Reservation and issuance still need
current business permission. Consume the original confirmation attempt before
writing: an unknown acknowledgement stays occupied and is never retried or
reconstructed from saved identifiers. A new instance cannot adopt the call.

`DurableAutomationAdmissionPort` publishes a private lease only after local and
durable reservation succeed. It saves issued intent before invoking the original
work. Local invocation ownership and its separate original settlement observer
remain authoritative. An acknowledged tool reply alone cannot release capacity.
The coordinator passes only cached original proof to metadata confirmation.
When its exact invocation wrapper was never entered, it can confirm that no
dispatch occurred without calling a runtime observer or cleanup operation.

Unknown issuance, settlement or acknowledgement retains ownership. There is no
reset, adoption, transfer, retry or expiry. Idle retirement grants no new effect
and may finish after business revocation. Committed idle state is safe for a new
instance even if the old retirement acknowledgement is delayed. This private
composition is not host selection, physical readiness or complete recovery.

The accepted private training task optionally exposes `isSettled`. It observes
only the permanent flag established by its captured original session's worker/IO
settlement. Calling it performs no runtime/file read, cancellation, cleanup or
permission renewal. Missing or non-true proof cannot release capacity. This
private observation remains available after business permission ends, while
read/cancel/result/Save still require their original current controls. Both
closed training retention facades capture the method and its original receiver;
no public task DTO, lookup or status provides an alternative. Other background
owners, actual host admission and restart qualification remain separate.

The approved source-download task optionally exposes a private `isSettled`
observer. It reads only permanent original successful sender/receiver proof after
tracked local acquisition operations/handles close. Neither terminal status nor
cancellation ACK is proof. Retiring an empty failed/cancelled receiver does not
prove original DNS/transport closure; that observation stays false without a
distinct original proof. Capture preserves original receivers and invokes no IO
or permission renewal. No result/registration right follows. Global host binding,
other model owners and native/restart qualification remain separate.

Supported original download handles pair a passive `isSettled` cache with a
separate `refreshSettlement` physical-metadata driver. The driver grants no
business read, permission renewal, cleanup, retry or result rights. Only original
native job/IO proof plus finished local receiver/file work can establish the
permanent combined cache; terminal status or a successful refresh call is not
that proof. Legacy handles remain compatible and grant no missing physical
credit. Actual host-global admission and restart composition remain pending.

## Original task-control continuation

An invocation can expose an optional own `controlTask` method for its exact
existing task. Only the acknowledged dispatched original can supply this method;
a new request, task ID or client cannot replace it. Its source must validate a
closed status/cancel/ACK/review/revoke request and current business authority.
The method cannot start work, call another model/provider or acquire capacity.
The durable lease serializes this continuation with calls and retirement. Its
`settled` control result proves only that control frame closed. It supplies no
native/task completion, permission, retry or release proof. Unknown original
control IO stays occupied. Missing support denies controls without changing the
original call path. Source adapters and host/chat activation remain pending.
