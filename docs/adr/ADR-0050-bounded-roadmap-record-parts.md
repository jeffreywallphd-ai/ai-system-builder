# ADR-0050: Bounded companion JSON for roadmap history

- Status: accepted
- Date: 2026-12-10
- Authority: The user selected bounded companion JSON files to preserve all
  roadmap history within existing limits.

## Context

The Headless roadmap reached the one-MiB physical JSON limit while its complete
logical record remained below eight MiB. Existing tree and string-pool encodings
cannot accommodate continued work. Trimming history or raising limits would
change the evidence contract. The control plane remains a cooperative local
workflow under ADR-0042, not a hostile-process storage service.

## Decision

Keep successful plain, tree-v1 and tree-v2 encodings unchanged. For larger
records, use a closed `roadmap-record-parts-v1` index and at most eight
`roadmap-record-nodes-v1` JSON parts. Part names are lowercase SHA-256 digests in
the original state's fixed sibling `record-parts/` directory. Serialized input
cannot supply a path or resolver. Each part contains complete original graph
nodes, canonical ASCII bytes and no final newline.

Validate all declared hashes, byte counts, node counts, versions and aggregate
bounds before reading parts. Verify every actual part, then validate the complete
graph and logical hash before reconstruction. Preserve independent JSON values,
original fingerprints and all existing node, container and depth bounds. A
byte-only reader without a trusted original state resolver refuses this format.
Reject linked or replaced parent directories and nonregular or changed files.

Retain one MiB per file and eight MiB for each complete record, complete
publication/recovery set and expanded logical record. Preflight the successor
and complete actual recovery record before writes. Publish immutable parts
before indexes under the existing publication and ownership guards. Reuse an
occupied name only for exactly matching bytes. Recovery revalidates the actual
journal and uses the original state's store. Preserve interrupted evidence and
orphan parts; this decision authorizes no garbage collection or history removal.

## Consequences and qualification

Install compatible engine, Python adapter and JavaScript readers together.
Restart persistent readers before the first index is published. A checkout or
copy must include every referenced part; missing or corrupt parts refuse the
record rather than silently reducing the roadmap. Older readers cannot consume
the new format. Existing records need no migration.

Focused tests cover exact legacy compatibility, Python/JavaScript equivalence,
graph and resource limits, malformed declarations, missing and corrupt parts,
path and Windows reparse denial, occupied identities, interrupted publication
and complete recovery accounting. Separate review is required before use.
The encoding confers no approval, technical pass, release authority or stronger
native storage boundary. Current candidate-bound qualification remains required.
