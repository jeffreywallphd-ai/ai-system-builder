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

The same original owner records valid answer/cancel DTOs once. Required fields,
types, choices, exact context/revision and expiry use the neutral answer codec.
At most32 volatile reply records per original turn retain the original immutable
question and answer. Exact decoded JSON replay returns its original acknowledgement;
conflicts refuse. Superseded unanswered questions are stale. Historical retries
cannot replace a newer question. Full history refuses further publication rather
than evicting earlier replies; valid exact retries remain available. Public-style
question reads contain only question/status, while private result reads still
check the complete original target, currentness and deadline. Values carry no
permission and still need the original outbound consent before provider use.

Closing or withdrawing clears question and reply state only. It does not cancel,
stop, settle or release original backend work. There are no timers, providers,
general logs, storage writes or public host registration. The host must still
authenticate/authorize the actual submission channel. App transport, drawer,
A2UI and original broker continuation remain pending.
See [the port](../../ports/headless-user-input/README.md) and the
[owning threat model](../../../../docs/security/headless-system-builder-threat-model.md).
