# Managed assistant client

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Use the fixed same-origin assistant route through `secureFetch`. Capture the
original paired-identity generation, exact organization and volatile document
proof. The proof stays in its private header, outside chat/tool data, public
responses, storage and logs. Recheck identity before and after delivery.
Eight proof/unknown-open reservations and eight pending requests are bounded
together; a lost initial open cannot be silently repeated. Enforce existing
request/reply byte limits, finite time, strict UTF-8 and correlated DTOs before
publishing any view. Never follow a redirect or adopt a replacement identity.

The app root observes numeric pairing changes and replaces the client on an
actual identity/organization change. Existing browser plan clients supply
popup/chat approval controls. App 401/403 guidance remains distinct from provider
key failures. Local disposal aborts only delivery and clears private proof; it
does not Stop accepted work or assert physical settlement. Controlled Vite tests
exercise this ES-module client. Actual server/browser and live-provider checks
remain separate qualification.

## Questions from an external assistant

The drawer receives its question client from `useManagedBrowserTakeover` after
original registration. It reuses current tenant, bearer and private document
proof without delivery/plan flags, provider key or focus permission. Workspace,
organization, token or document retirement removes the old port. Private request
errors are replaced with fixed notification text.
