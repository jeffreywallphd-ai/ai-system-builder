# Workspace persistence

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The private headless action store uses the original Workspace creator and
selection repository inside a structured transaction. The approval owner
supplies the exact plan step, active authority, and approval check. Creation
saves the Workspace record and its selected System Foundation reference.
Selection saves one explicit existing workspace. Each change and its receipt
commit together. A repeat returns the matching saved result after current
authorization and checks the receipt again before return. Expired or mismatched
receipts refuse a repeat. Withdrawal after commit keeps the receipt and withholds
the result until a later authorized replay.

The store expects an organization partition supplied by the transaction owner.
It reads the same exact action draft that the preparation owner produced.
Saved result references must match its approved action and workspace.
The separate Desktop and Managed connections own approval lookup, route
activation, and release of the result.
