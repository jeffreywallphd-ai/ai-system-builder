> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Private durable automation admission state

Only the same original issued-call capability can confirm matching saved
completion. This observation checks unchanged passive identity and current host
custody before and after the callback and transaction. Business revocation does
not erase physical completion; it still prevents reservation and issuance. Never
call a permission callback to grant completion or infer a fact from a saved row.
Unknown acknowledgements and restarted instances gain no confirmation capability.

The adapter uses one fixed record in the original unassigned platform partition.
Host-wide capacity metadata is platform state, not tenant business data. Tenant
stores and stores without original owned transactions are refused. Existing
SQLite/PostgreSQL transaction, revision and rollback guarantees remain authoritative.
No database schema, backend, file store or storage security profile is added.

Reservation and issuance commit before an opaque process-local capability is
returned. Unknown commit acknowledgements return no new capability or retry
credit. A reopened adapter can inspect the bounded phase/revision but cannot
adopt a saved owner, call or identifier. Corrupt, foreign or unavailable state
refuses without deletion or repair. The closed record is limited to 8 KiB and
contains no provider keys, prompts, result contents or physical paths.

Each public returning method repeats its owner/root fence in its own continuation
after awaiting the transaction helper. The helper's earlier guard cannot authorize
later capability or acknowledgement publication across that promise boundary.

Only the same acknowledged original call capability may confirm settlement,
using a captured observer of already confirmed original invocation/cleanup.
That observation runs outside retriable metadata transactions and cannot start,
cancel or close anything. False/failed proof retains uncertainty. A still-current
original capability may resolve its own matching uncertain call after genuine
completion; a new instance has no such capability. Old capabilities cannot alter
a later lease or call. Only a reserved lease without an issued/uncertain call can
retire, even after later business revocation. An unacknowledged retirement can
leave an already committed idle record: retirement was possible only after the
original work was known quiescent. It never clears an unfinished call.

This is a private persistence component, not production host activation. Empty or
idle metadata is not runtime readiness, original task ownership or native cleanup.
The application coordinator, original runtime owners and host authorization must
qualify before admission is enabled. No automatic unknown-history recovery, new
execution permission, provider request, model or parent qualification follows.

The combined restart feature tests use the existing WAL/full-sync SQLite opener,
both chat consumers and the shared host coordinator. They also reopen records
after a fixed test writer exits before cleanup. Reserved, issued and uncertain
rows remain occupied; a fresh host cannot recreate an original capability from
saved identity. Corrupt or unavailable storage receives no deletion or repair.
Known original retirement still works after new-work shutdown. This proves the
private seam and SQLite behavior, not an installed server or model runtime.
