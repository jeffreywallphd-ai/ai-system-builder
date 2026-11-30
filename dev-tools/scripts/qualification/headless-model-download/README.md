# Controlled Model download qualification

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`public-model-download-feature.ts` exercises the original public task, transfer,
staging, cache, reference Save and queued cancellation code on controlled provider
bytes. Its original three-file input is intentionally not a loadable model.
Those results do not qualify real supplier acquisition or model execution.

## Valid Tiny input preparation

The existing test child `model_source_identity_fixture` can select the six
already-generated Tiny files through `AISB_MODEL_SOURCE_FIXTURE_PINNED_INPUT`.
Only the existing exact `owned-runtime-v1` host mode may use that setting. The
reader checks fixed sizes and hashes against the same pins used by public
training tests. It rejects remote or relative paths, aliases, reparse points,
hardlinks, unexpected entries, changed files and excessive bytes. It captures
bytes without changing original files or retaining read handles.

The default three-file and stdin fixtures stay unchanged. The production worker
does not read this test setting. The test child keeps its original transfer,
staging, recipient and cleanup owners; only its provider response bytes change.
Provider metadata and transport are still synthetic. Valid file bytes do not
establish authentic supplier provenance, a successful transfer, model execution
or host qualification. The public host journey must explicitly select and test
this input before any such outcome can be recorded. No model is loaded or scored
by input preparation.

The `headless-valid-model-transfer-inputs-unit` check runs the input-boundary and
related fixture modules with inert test content. Cross-language tests keep the
six Python pins equal to the existing TypeScript pins. Narrow routing requires
the complete known source set and support files; unknown or mixed changes,
missing support and explicit generic requests retain normal coverage. No actual
runtime, model, transfer or supplier check is automatically selected.

## Explicit valid-file public journey

`valid-tiny-model-download-feature.ts` registers the existing Desktop and
controlled Managed software journeys with the six captured Tiny files. It
requires the explicit `ASB_RUN_CONTROLLED_VALID_MODEL_DOWNLOAD=1` setting and
accepts no arguments. The entry and reusable workflow register nothing when
imported. The original direct entry retains its three synthetic files and
diagnostic schema. Each case captures its own contents, uses the pinned Python
for the valid profile, and restores the previous test input environment.

The shared controlled provider tree lists all supplied supplemental model files;
its three legacy names, order and default metadata remain unchanged. Valid-file
diagnostics have a distinct schema and record only profile, file count, byte
count and the existing bounded lifecycle facts. Their provider transport and
metadata are still synthetic, runtime readiness is not checked, and Save creates
only the original separately approved historical reference. Neither the valid
bytes nor the controlled Managed fixture prove authentic provider acquisition,
real Managed database qualification, paired views or model execution.

Source changes run helper, metadata, type and routing checks plus the existing
three-file controlled regression. The new `headless-valid-public-download-journeys`
check stays explicit-only and requires its own reviewed execution Work. The known
README uses its registered input owner instead of deriving all qualification
folder tests. Unknown, mixed, missing-support and explicit generic requests still
retain normal fallback. No supplier transfer or model accuracy test is granted.
