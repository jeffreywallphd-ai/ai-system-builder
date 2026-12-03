# System data persistence adapters

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The ordinary structured repository stores release-bound records through its
existing storage owner. It remains separate from test data.

`createEphemeralSystemDataTestAllocation` creates fresh in-memory data for fixed
reference checks. It accepts no repository, path, process or runtime port. Its
private `system-test.<UUID>` source key uses the existing data namespace field;
it is never a registered or approved production release.

Require explicit captured limits and synchronous currentness. The hard maxima
are 64 records, 512 audit entries and 4 MiB of serialized stored JSON, with
64 KiB per entry. These counters do not describe process RAM. Validate passive
record/audit schemas before atomic writes, preserve original creation metadata
on updates, and reject foreign scope, duplicate events and stale revisions.
All reads return detached data. Currentness loss latches. Disposal permanently
retires the repository and clears only its own Maps; it proves no native cleanup.

The focused allocation tests cover scope, atomicity, quotas, active input,
detached replies and permanent retirement. Public test admission, actual build
verification, accepted backend custody and installed-host qualification belong
to their original owners and remain separate.
