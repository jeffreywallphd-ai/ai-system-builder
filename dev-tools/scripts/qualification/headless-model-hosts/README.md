# Public Model host qualification

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

This developer fixture prepares actual Model workflow checks through the original
production host and official MCP. It reuses the existing generated Tiny model and
installed Python. It downloads nothing and never scores model answers.

`public-model-host-inputs.ts` imports inert shared pins, not executable model tests.
The exact six file sizes/hashes and Python executable hash are unchanged. Reads
reject unexpected files, hard links, directory aliases, active metadata, excessive
bytes and changed identities/content. The descriptor's contents supply no runtime
authority. These are bounded cooperative filesystem checks under ADR49, not a
hostile same-account fence or protected-service guarantee.

`desktop-public-training-feature.ts` is outside automatic test discovery. Its
accidental-execution switch, `ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION=1`, is not
authorization. Do not run the script until a separate current-source execution
Work, independent review and the applicable bounded attempt admission are in
place. No real-execution check is registered by this source-only change. Source
and type checks cannot start a model, worker or dependency installer.

The prospective driver runs the production Desktop composition in a Node-owned
test process. It restores native runtime transport after the shared supplier
fixture, denies supplier IO, copies only verified generated inputs into a fresh
cache, and records exact local Model/Dataset metadata. Runtime temporary files
also use that original fresh root. Execution admission must select a short,
verified temporary parent before fixture allocation to preserve Windows path
budgets; this is cooperative storage, not operating-system isolation. The app captures its own
resource policy: at most 2 GiB per process, 4 GiB aggregate and 600 seconds for the
worker, within the approved 690-second ceiling. It uses the real original runtime;
there is no simulated successful training reply or ordinary-start fallback.

The official MCP path reviews inputs and limits, requests a plan, records separate
synthetic-user approval through the original app approval owner, polls retained
progress, reads the current candidate and requests a new approval for Model Save.
This internal approval driver exercises the original consent service. It does not
claim an actual popup click, headed training journey or authenticated external-chat
decision. The separate completed window journeys cover real Electron/browser
display and revocation using saved test Model references.

Known outcomes retain their original IDs; uncertain operations grant no retry.
Success requires original host shutdown and new-only fixture cleanup. Each explicit
invocation writes one create-only terminal JSON record under the ignored
`.local-codex/headless-public-model-host-feature/` directory. Both success and
failure records retain fixed stage, bounded error kind/public code, observation
counts and original shutdown/root-removal facts. Records contain no prompts,
training rows, keys, paths, raw worker logs or model output. The directory has a
64-record ceiling; each record is at most 2 KiB. Timeout, partial or missing records
stay unknown and grant no retry. An earlier failure stage remains visible if
cleanup also fails. Failed/unknown ownership must be retained rather than adopted
or credited as cleanup.

Implementation, types and inert-unit results are preparation only. Actual public
training/current-result/Save execution, real generated text, download, Managed
PostgreSQL/model isolation and paired model-result journeys remain pending under
Task79. Existing Model accuracy results stay closed. Final whole-system testing
remains after all roadmap increments are implemented.
