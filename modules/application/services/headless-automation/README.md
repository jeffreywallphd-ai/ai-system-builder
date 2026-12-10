> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Exclusive automation admission service

`ExclusiveAutomationAdmissionService` captures its host and readiness callback,
then reserves one exact trusted owner with a frozen private lease. A synchronous
slot comparison follows all admission callbacks, so reentrancy cannot overwrite
a reservation. The same rule admits one call after all pre-dispatch callbacks;
duplicate, competing and parallel work runs no invocation.

Owner fields and the original currentness method stay bound across waits.
Invocation and original settlement methods are captured once. The service waits
for the original invocation and its separate completion check. Failure, cancellation,
identity/currentness loss or uncertain completion keeps the slot unconfirmed and
withholds the result. There is no implicit timeout release or automatic retry.
Ordinary retirement requires the same reserved lease with no active call.

An uncertain local lease can explicitly observe its original completion later.
Retain the original receiver/method before invocation, close the original call
frame before observation and attach only to a safely validated native Promise.
Require literal true. Coalesce outside observers; direct observation reentry
returns false instead of waiting on itself. A positive permanent fact permits
retirement only. The lease remains unconfirmed for every business call and never
redelivers its old result. Unknown or failed proof retains capacity; an old lease
cannot retire or observe a later owner. No polling, runtime cleanup, timeout,
reset, adoption, metadata resolution or production activation is supplied here.

This service starts no runtime, provider, host, timer or scheduler and stores no
durable state. It does not replace `OwnedTaskReconcilerService`, original model
task/worker owners, approval ledgers or request authorization. The host must bind
those owners and restore durable admission before its required readiness gate can
admit work. A Boolean witness is trusted composition, never model-supplied proof.
Private unit tests do not qualify production host selection, background settlement,
restart recovery, provider calls or the complete Task4/assistant outcome.

## Original background completion group

`OriginalModelSettlementGroupService` captures original cache methods and their
receivers, including the existing normal-training session's private fact. Trusted
composition registers original jobs before closing the invocation's registration.
A closed nonempty group confirms only when every original method remains bound
and returns literal true. False means pending. Missing, throwing, async, replaced,
getter/Proxy or reentrant witnesses cannot qualify the group. Retain at most 256
originals, matching existing owned-task capacity; overflow refuses without
discarding a witness. Repeating the same original registration is idempotent.
After the last callback, recheck every original method descriptor and the group
generation without invoking callbacks again before caching confirmation.

After confirmation, the cached historical fact admits no additional registration
or work. The service has no IO, timer, task lookup, Cancel, cleanup or policy
dependency. It does not itself acquire or release model capacity. Host producers
must still bind actual jobs before native issue and close registration only
after the original invocation exits. This component does not activate those
Root/broker bindings, global admission or restart recovery. Controlled original
training/admission tests do not qualify native execution or the parent task.

## Durable application coordinator

Retain the acknowledged original issued-call capability when background work
outlives the first tool response. Later retirement waits until the original
coordinator call frame closes, then observes the same local original completion.
Forward the original observer's return directly to the local validator. An async
adapter must not turn scalars or thenables into apparent native-Promise proof.
Only the same private local owner's confirmed outcome supplies cached proof to
the matching metadata confirmation; a public tool reply supplies none.
Keep the lease exclusive through proof, saved confirmation and saved/local
retirement. False proof can be observed again without repeating execution;
uncertain metadata acknowledgements cannot be retried. Acknowledged original
idle proof can also retire after business revocation without releasing a result.
Consume confirmation/retirement authority before its awaited metadata write.
Missing originals, restart, conflicts, failed proof or unknown writes stay owned.
No business call resumes on the uncertain lease. Actual assistant/Root/global
producer binding, native/restart and Task5/parent qualification remain pending.

`DurableAutomationAdmissionService` composes this local owner with the semantic
state port. It captures original owner identity/currentness, state methods and
invocation/settlement methods. Local reservation precedes awaited persistence;
saved issuance precedes invocation. A private phase fence serializes issuance,
calls and retirement, including reentrant callbacks. Original local admission
rechecks actor, readiness and cancellation immediately before physical dispatch.

Only original confirmed settlement, or the exact wrapper's known absence of
dispatch, can confirm saved completion. Unknown acknowledgements retain local
custody; false/failed completion and uncertain effects keep saved state occupied.
Public continuations withhold stale capabilities and values. Idle retirement
uses the original state owner independently of revoked business permission.
Its own resumed continuation repeats host readiness before acknowledging retirement;
late readiness loss withholds success without undoing an already committed idle row.

Focused tests compose the real memory state adapter and native SQLite reopen,
hold each asynchronous boundary, and exercise conflict, abort, identity/method
changes, lost acknowledgements and independent original completion. Tiny owned
database files are removed after handles close. Production host entry points,
headed/background model witnesses and complete recovery remain pending; no
provider or model runs and no Task4/Task6 or parent pass follow from these tests.

## Scheduling controls for the original task

The durable coordinator captures an optional own source `controlTask` method
before issue and retains it only when that exact original invocation enters.
It accepts no replacement executor and services controls only after that issued
call closes with retained custody. It fences control before liveness callbacks;
concurrent controls, new calls and retirement cannot cross its whole frame.
Current control authority is checked independently of the expired start caller.
The original source still owns closed request validation, exact-task matching
and business permission. No new reservation or issued call is written.
Unsupported/rejected control returns or changed source methods leave custody
unconfirmed. Results are boxed inside a validated original Promise consumer;
no supplied then hook is invoked. A revoked caller receives no private result.
Physical retirement still needs the independent original task/native proof.
This private scheduling seam activates no source-family, host or chat route.
