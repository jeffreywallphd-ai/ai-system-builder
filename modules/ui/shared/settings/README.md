# Shared Settings Fields

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

These React components render supported application setting values for desktop
and thin-client callers. They depend on public settings contracts and shared
glossary UI. They contain no host client, storage, provider or runtime access.
Desktop's previous component paths are compatible reexports.

Labels bind to their actual input or select with stable React IDs. Interactive
help is outside each label and keeps keyboard/Escape behavior. Clear remains
available for configured string, select, boolean, folder and object values.
Secret drafts use password inputs, never prefill a stored value, and clear only
after their current callback returns true. A newer draft survives an older result.
Blank or nonfinite number drafts cannot accidentally save zero.

Hosts own loading, mutation permission, readback and notification outcomes.

`AssistantModelSettingField` edits a separate atomic API-provider/model pair.
Its initial state requires an explicit choice, and invalid or extra model data
cannot be saved. It uses the shared field's existing Clear behavior. Provider
keys reuse the labelled password control and never prefill a saved value.
These controls make no provider request and grant no transfer, spending or app
action permission. The local-model defaults continue through their own contract.
Thin client omits folder selection; folder text addresses the server's setting.
Model-default fields edit the existing object contract and do not resolve,
download, train or load models. No new backend capability follows from reuse.

Automation training preferences reuse the existing numeric field, Save and Clear
callbacks. Four declared settings provide RAM, Model-copy, result and duration
limits; zero is automatic. The instructions distinguish a ceiling from an
upfront reservation and tell users to restart after changing training limits.
Field tests exercise all four real definitions, numeric saves, help and Clear.
Host approval/enforcement of the active policy remains separate wiring work;
settings controls themselves grant no training permission or worker capability.

## Assistant Settings handoff

The user can open **Settings** from the assistant drawer. The original app
navigation check runs before the page opens. The Settings page focuses its
existing **AI assistant** section when that section becomes available.
The handoff checks the current app and takeover state again before moving
focus. If consent or takeover has begun, it consumes the request and leaves
the current focus in place.
Ordinary Settings navigation keeps its usual focus.
