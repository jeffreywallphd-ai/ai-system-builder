# Pending original questions

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The private service retains at most eight original turn owners and one current
question per owner. It copies safe proposals through the neutral Headless codec,
mints request IDs, increments revisions and replaces only that original pending
question. Copied owners and different keys cannot alias an active original turn.
The original actor fields, plan coordinates and methods remain pinned.

Currentness and the original remaining deadline are checked before publication
and every read. Clock failure, backward time, changed identity, reentry, expiry
or withdrawal withholds data. Expired state is reclaimed on access or admission;
retention stays bounded even without further access. Retired keys cannot resume.
Accepted question data is detached and frozen. Node ingress rejects nested
proxies before descriptor reflection. The original host still authorizes before
entry and outward delivery; this service does not authenticate a human.

Closing or withdrawing removes question presentation state only. It does not
cancel, stop, settle or release original backend work. There are no timers,
providers, logs, storage writes, answer records or public host registration.
The answer owner, app transport, drawer, A2UI and original broker continuation
remain pending. See [the port](../../ports/headless-user-input/README.md) and the
[owning threat model](../../../../docs/security/headless-system-builder-threat-model.md).
