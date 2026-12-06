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
Retirement requires the same reserved lease, with no active or uncertain call.

This service starts no runtime, provider, host, timer or scheduler and stores no
durable state. It does not replace `OwnedTaskReconcilerService`, original model
task/worker owners, approval ledgers or request authorization. The host must bind
those owners and restore durable admission before its required readiness gate can
admit work. A Boolean witness is trusted composition, never model-supplied proof.
Private unit tests do not qualify production host selection, background settlement,
restart recovery, provider calls or the complete Task4/assistant outcome.
