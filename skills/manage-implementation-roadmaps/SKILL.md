---
name: manage-implementation-roadmaps
description: Prepare, review, resume, and execute implementation roadmaps as economically cohesive, approval-gated increments with research, high-level options, concise temporary Markdown progress reports, feedback reconciliation, tests, documentation, and evidence. Use when a user asks for an implementation roadmap; asks to implement, continue, review, or resume roadmap increments; requests a skill for roadmap work without naming one; or wants systematic progress tracking across a long coding task.
---

# Manage Implementation Roadmaps

Use this skill to turn a substantial change into an explicitly approved sequence of
increments and to preserve enough repository state for another contributor or AI to
resume faithfully without committing verbose progress reports.

## Start

When the target repository provides optional token phase telemetry, use its
`usage phase --from` protocol at the existing `review-start` handoff and
`correction-resume` boundary. Keep explicit Work/thread association; do not infer
host IDs from invocation names. New Work uses `pre_review` unless explicitly
linked to a predecessor correction. Review/tests/planning/bookkeeping remain
separate; legacy and ambiguous attribution stay unknown. This is optional
telemetry, never an approval gate or a reason to delay approved work.
Portable repositories without that adapter retain their existing workflow.
These token phases do not rename roadmap increments or add execution stages.

If the repository adapter supports optional scoped usage, keep its
`usage enable-scopes` deployment explicit until all shared-store readers are
compatible. `usage scope-summary` may report known story/increment/roadmap
lineage from exact Work targets; unknown historical usage remains unassigned.
Installing or executing this portable skill does not migrate a store or start
time capture. Missing optional metrics never postpone approved implementation.
Where available, `usage activity-import` accepts closed numeric estimates or
unknown durations. Measured effort needs a qualified host source; never derive
it from Work/check elapsed time or claim unsupported live capture.
Optional Roadmaps time/token summaries are read-only views of exact exclusive
scope observations. Unknowns and review fixes stay separate; metrics never grant
technical qualification. Missing or oversized reports cannot remove planned work.
Reporting may read one validated same-repository usage-only destination; keep
Work/source ownership local, never inspect sessions and never start capture.

When the target repository provides the development control plane linked from
`AGENTS.md`, read that guide, start or safely reuse its JSON-backed review site,
and provide the verified link on workflow work requests. Keep this skill's
planning authority; the repository helper owns bounded execution and review.
New governed roadmaps require current receipts and a separate-invocation review
covering each increment criterion. Historical state remains explicitly
declarative; never manufacture qualifying evidence or a second reviewer identity.
For this adapter, initialize AI-related roadmaps with `completionSuite: all`
(otherwise `standardande2e`). After all implementation chunks are recorded, use the guide's `overall` work
binding for current aggregate qualification. The final increment may be verifying
while all predecessors are implemented. Pending controlled qualification never
becomes a pass and still prevents final roadmap closure.

Approved work that has not started is pending (`ready`), and active work is in
progress (`executing`). Use `blocked` only when a human must take a specific action.
Name the responsible role, action, location and proof that the action is done.
Missing coding, an unrun technical check or a future user start order is agent work,
not a human blocker. New `blocker-recorded` events require human action details.
Use `blocker-reclassified` to assign saved unresolved work to `agent` or `human`.
It archives the exact earlier record and authority/reason; agent work stays open.
Unclassified legacy records retain their execution guard until explicitly reviewed.
Agent work permits approved execution and checks, but unresolved technical work
still prevents increment, target and final completion. Use `resumed` only when the
recorded action or technical work is actually done, not to change a status label.
Approval, ordered increments, dependencies and every technical criterion remain.

Write user descriptions with ASD-STE100 principles: short sentences, familiar
words, one clear action and an explicit actor. State what the user must do, where
to do it and how completion is checked. For agent work say "No action needed" and
use "In progress" or "Technical check pending". Do not ask for saved credentials
or repeat authority already granted. Keep technical facts and history internally.
Bind separate user descriptions to the current source; do not replace technical
requirements or expose a technical accordion in the user view. Do not claim full
ASD-STE100 conformance from these writing principles alone.

For this repository, maintain `docs/operations/roadmap-user-descriptions.json`
with current criterion/qualification and heading hashes. Review the complete
meaning of every bullet, action and scope limit separately from syntax/hash checks.
Include current and inspectable merged history. A display rewrite never removes
an obligation or supplies a test pass. Do not publish a technical fallback when
plain copy is stale; the agent must update it. Keep the technical CLI available
for implementation and preserve exact qualification outcomes and support limits.

Use the fixed `contextual-form-scope-aligned` event only for the accepted Asset
Experience Form clarification. Preserve the original definition, plan and evidence.
See `references/events.md` for admission and fresh verification.

For the expressly authorized Asset Experience exclusion, use only the exact
`asset-legacy-assessment-excluded` event in `references/events.md`. Keep the
unperformed assessment in the Security roadmap and preserve original evidence.
Reapprove the exact revised Asset scope and obtain a fresh, separate technical
review of the retained checks. This event does not qualify the release profile
and is not a general way to remove technical acceptance.

For an explicit user request to move unfinished technical work to a later increment,
use `technical-scope-deferred` in `references/events.md`. Preserve all requirements
in a real pending recipient, completed tasks, security criteria and evidence.
Review the complete transfer semantics separately; record narrow reapproval and
obtain fresh checks for the retained scope. A deferral is never a test pass.

For an explicitly authorized change to a pending technical acceptance policy,
use `technical-acceptance-revised` as documented in `references/events.md`.
This governed replacement-only event preserves criterion identity/qualification,
archives the prior definition/plan/approval and invalidates old approval/bindings.
It cannot remove criteria, amend security criteria, qualify a measurement or clear
a blocker. Independently review the exact superseded/retained requirements and
policy digest. Record the actual narrowly authorized reapproval; an earlier explicit
user instruction may supply that authority without another question. Obtain fresh
current checks/review for technical closure. Human-only scope events cannot revise
model accuracy or other technical policy. Keep real resource/native/runtime gaps.

The event also has the closed `headless-i9-existing-rag-capability-scope` profile
for the explicitly approved separation of existing RAG creation/query from built
Systems. Use its exact policy, archive, metadata ownership and reapproval procedure
in `references/events.md`. Preserve completed tasks and every remaining technical
requirement; qualify the existing RAG workflow separately.

The same event has the closed `headless-i7-workflow-only-tests` restriction profile
for the user's explicit exclusion of real model-quality tests from the active
Headless Model increment. See `references/events.md` and the versioned
`docs/operations/headless-workflow-testing-policy.json`. This profile requires the
exact original approval, criterion, plan, nine completed chunks, accepted feedback
and pending requirement review. It archives the original and fixed revised plan,
changes no completed chunk or evidence, and retains actual download, training,
generation, permissions, resources, native ownership and cleanup qualification.
Later tracking additions must follow the exact history-bound chunk refinement
chain. Keep the fixed restriction archive, all original chunk definitions/order
and nonchunk plan requirements unchanged. See `references/events.md`.
Test evaluation software with controlled metrics; never claim those metrics are
a real model score. Apply the actual narrow user-directed reapproval and obtain
fresh checks and separate review. This exception cannot amend another active
roadmap or remove arbitrary tests, security controls or qualification.

When the human explicitly takes human acceptance testing offline, use
`human-acceptance-transferred` as documented in `references/events.md`. Close only
legacy implemented increments whose sole remaining criteria are human acceptance.
This metadata handoff refuses receipt-governed roadmaps; those retain their
candidate-bound completion policy and require separately qualified scope changes.
Archive the original criteria and approval, preserve evidence and chunk history,
and record the human's narrow scope approval through `roadmap-approved` afterward.
Offline acceptance is user-owned, never a passing test. Mixed performance,
hardware, provider, runtime and security checks remain technical qualification.
Review the classification independently; the event's human-only attestation is
operator supplied and cannot infer the meaning of arbitrary criterion prose.

For technical roadmaps, define agent-executable acceptance, including automated UI
tests where relevant; human studies/manual acceptance belong offline. For a started
receipt-governed roadmap, use `acceptance-scope-revised` to remove purely human
criteria or revise mixed descriptions under their existing IDs/qualification.
Archive originals and explicitly supersede human portions of historical plans;
retain automated accessibility, zero-data-loss/authority invariants and all
performance, model, hardware, native and security checks. This event never closes
an increment, changes evidence or qualifies a test. Independently review the exact
classification, record actual narrow user reapproval, then obtain fresh current
receipts/review for technical closure. Unavailable technical checks stay pending.
For legacy mixed criteria, use the separate `legacy-acceptance-scope-revised`
event with the same current-approval, complete-chunk and pending-controlled guards.
It archives to `legacyAcceptanceScopeRevisions`, retains the legacy evidence
policy and every technical status/evidence/blocker, invalidates approval, and
never closes an increment. Do not use the human-only closure event for mixed
criteria. Product human review/approval controls are separate from human acceptance
testing and must remain intact.
Governed evidence declarations never auto-complete an implemented-pending
increment, even when an overall review exists. After actual technical checks pass,
record the exact evidence/reports, create fresh work bound to that pending target
with every criterion, verify and independently review it, then use
`increment-qualified` with its exact work/receipt/review references. This path
requires all implementation complete and preserves any other active increment.
Evidence, report or plan changes invalidate qualification work. Do not fabricate
an active implementation or bypass target review with overall evidence.

1. Read the repository agent instructions, root README, documentation entry point,
   current worktree status, affected code, nearest README files, tests, architecture
   decisions, change-impact guidance, and
   `docs/standards/security-by-design-standards.md` before proposing work.
2. Read [workflow.md](references/workflow.md) and
   [events.md](references/events.md) completely.
3. Locate an existing roadmap, temporary report, and state file for the requested
   work. Resume those artifacts when they exist; do not silently create a competing
   roadmap.
4. Apply the repository's mandatory security impact screen before planning. Record
   `not-security-relevant` with a concrete rationale or `security-relevant` with
   protected assets, actors/authority, trust boundaries, abuse/failure cases,
   controls, verification, and residual risk.
5. Treat user feedback, CI output, interrupted work, and uncommitted changes as
   inputs to reconcile before making new edits.
6. Use the term **increment**. Do not rename increments to phases.

Resolve all script and reference paths from the directory containing this
`SKILL.md`. Do not assume an agent-specific skill environment variable.

## Choose the workflow

- **Prepare** when the user needs options or a new roadmap.
- **Execute** when an approved roadmap exists and implementation is requested.
- **Resume** when work or a prior task stopped, the worktree is dirty, a blocker was
  cleared, or feedback arrived after planning.
- **Review** when the user asks for diagnosis, status, or roadmap quality without
  authorizing implementation. Do not mutate product code during review.

The preparation and execution workflows may occur in one task, but never infer an
approval from a request to draft or inspect a roadmap.

## Prepare a roadmap

1. Research the repository and relevant primary sources. Record a concise discovery
   summary, constraints, and source links; never copy private chat transcripts or
   machine-specific paths into tracked artifacts.
2. Record the security impact disposition and sources in discovery. Load the
   repository security pack and applicable canonical threat models for
   `security-relevant` work. Re-run the screen if scope changes.
   The state engine rejects discovery without this structured disposition.
3. Identify decisions that materially affect architecture, scope, compatibility,
   security, data, operations, or user experience.
4. For each high-level decision, present two or three mutually exclusive options.
   Mark exactly one as recommended and explain tradeoffs and consequences.
5. Stop for explicit user approval of the high-level option. Record
   `decision-approved` only after the user actually selects or accepts an option.
6. Define the fewest ordered, contiguous increments that provide sensible approval,
   rollback, and verification boundaries. Each increment must include dependencies,
   an objective, deliverables, acceptance criteria, verification, rollback, and
   exclusions. Every increment includes `security-impact-reviewed` or a more
   specific security acceptance criterion, even when the expected evidence is a
   concise `not-security-relevant` review. Keep closely coupled work as chunks
   inside one cohesive vertical slice.
   The state engine rejects new or revised increments that omit this criterion.
7. Publish the complete unapproved draft through `roadmap-defined` or the
   applicable `roadmap-revised` event, then render and validate its canonical
   roadmap/state. In repositories with the control-plane adapter, start or reuse
   the review site and verify its live JSON projection matches the draft: the
   expected nonzero increments, objectives, dependencies, work packages,
   deliverables, criterion IDs/counts/descriptions/qualification, verification,
   rollback and exclusions must be reviewable. A discovery-only 0/0 shell or an
   ignored-only proposal is not a published draft. Repair missing, stale or
   incomplete projection before asking. Implementation chunk plans follow
   approval and increment research; they are not required to publish a draft.
8. Share the verified review-site link and canonical full-roadmap reference before
   requesting roadmap approval. Keep the draft unapproved; publication is neither
   approval nor implementation authority. Record `roadmap-approved` only after
   the user actually approves that published proposal.

Do not start implementation while an option or roadmap approval is missing or stale.

Security is a non-functional constraint and cannot be excluded as a whole. A
roadmap may exclude a specific threat or hardening item only when it names the
boundary, explains why it is outside approved scope, records residual risk, and
identifies the decision or successor work required. Never use compatibility,
rollback, or availability as a reason to restore an insecure path.

## Size increments economically

Treat an increment as a substantial integration and approval boundary, not as a
component, layer, tab, test category, or planning theme. Every increment pays the
fixed cost of research, planning, reporting, verification, and user review, so use
the fewest increments that still control material risk.

Create a separate increment only when at least one of these is true:

- it delivers independently useful or releasable behavior;
- it crosses a real approval, architecture, compatibility, migration, security,
  operational, or controlled-qualification boundary;
- a dependency must land first to unblock meaningful work outside the roadmap;
- it needs an independent rollback because failure should not roll back adjacent
  work;
- combining it would create an unreasonably large review across genuinely
  independent subsystems.

Do not split increments merely because work uses different files, UI components,
layers, hosts, tests, or documentation. In particular, keep a shared UI primitive
with its first consumers, and group closely related page changes such as tabs,
cards, filters, modals, labels, instructions, and responsive behavior into one
user-visible experience increment. Use work packages and planned chunks for those
internal outcomes.

Before presenting a roadmap, perform an adjacent-increment cohesion audit. Merge
neighbors when neither is independently valuable, they touch the same behavior or
verification surface, or the later increment exists mainly to consume foundations
from the earlier one. If an increment would contain only a small UI adjustment,
rename, helper, documentation update, test-only step, or shared primitive, merge it
unless an explicit risk boundary above justifies separation.

## Keep stories fixed and refine tasks

Use the hierarchy roadmap, increment, story and task. Approved increment
`workPackages` are fixed story intent. A task is a coherent implementation,
focused verification, documentation and review/checkpoint outcome beneath one
story. Say **stories** and **tasks** in user explanations. The existing JSON
`chunks`, `completedChunks` and chunk event names are compatibility contracts;
do not rename saved IDs, completed definitions, archives or evidence.

After ordered start, research and formal planning, explicitly adopt task owners
with `story-tasks-assigned` in [events.md](references/events.md). Each task has
one known primary story. Inspect all obligations before assigning them; labels
and digests cannot prove semantic coverage. Finish current candidate review and
release source candidate claims before publishing ownership changes. An explicit
exact-target metadata Work may remain active before its checks/review; see the
strict `metadataWork` allowance in the event reference. Adoption records no
implementation, test pass or approval. Unadopted history remains explicitly
unassigned rather than guessed.

Keep story boundaries and outcomes stable. Add or split unfinished tasks within
their story through `work-chunks-reconfigured`, supplying the complete
`storyAssignments` and current `expectedTrackingDigest` atomically. Existing
tasks retain their owner; completed tasks retain their exact definitions/order.
New story outcomes or materially changed scope require governed scope approval.
Task counts describe implementation tracking, separately from technical
qualification. An empty or unplanned story is not complete.

With the repository adapter, optional `development-work-v2` specs bind exact
task/story IDs and task-definition/tracking hashes separately from the unchanged
increment binding. Each target selects actual scoped Work acceptance IDs with
`work_criteria`, explicit `coverage` (`task-outcome` or `partial-support`), `scope`
and `limitations`. Parent criterion links remain support, not a claim of parent
qualification. Only task-outcome coverage can complete a task. A
governed adopted task records `workProof` only after that exact Work, current
receipt and separate review are complete. Never retag old v1 Work or reuse
completed task IDs. Several tasks may share one Work without duplicating effort
or tokens; task-targeted Work cannot qualify the whole increment. Increment and
overall qualification still need their own exact scope.
Install compatible story projection, plain-copy and UI readers before live
ownership adoption. Source installation performs no migration. The exact
pre-check metadata writer may include the fixed task-description companion with
state/roadmap paths; arbitrary files, source and directory scopes remain denied.

Use a chunk for one coherent outcome that can be implemented, feature-tested,
independently reviewed and committed before the entire increment closes. Include
its relevant denial tests and documentation. Split independent outcomes such as
inspection, approved execution, task controls and reviewed saving when each has
its own useful verification boundary. Do not split by file, layer or test count.
Keep closely coupled changes together; do not invent completion percentages or
fixed time quotas. Titles and outcomes should explain the result in plain language.

Size tasks around a feature outcome with an observable success and refusal path.
A task should be finishable without completing unrelated producer families or
waiting for whole-host qualification. Each family task owns its original source
lifetime, normal entry point, relevant controls and focused checks together;
shared ownership rules and host-wide selection remain separate outcomes when
independently verifiable. Do not split one family into file or layer chores.
When support checkpoints repeatedly land under one unfinished task, inspect the
remaining obligations and expose useful peer outcomes under the same fixed story.
Existing support stays historical; new task completion needs fresh exact-target
checks and review. A planning split never converts support into completion.

The status command includes optional `taskSizingAdvice`: mixed local/controlled
qualification and named workflow actions are prompts for semantic review, not
proof that work must split. It also lists future increments without task outlines.
Use judgment about independently feature-testable, reviewable and committable
outcomes. There is no target task count, time quota or required improvement loop.

Revisit an oversized chunk when several completed reviewed checkpoints remain
hidden beneath it. Use `work-chunks-reconfigured` in
[events.md](references/events.md) to archive and refine tracking without changing
scope, acceptance, approval or completed history. Publish pending chunk outlines
when useful for review; they remain pending and require their own ordered start,
research and formal implementation plan. A plan refinement records no test pass.
Checkpoint current source work before changing its plan; never invalidate a
candidate that is still under verification or review. See the workflow reference
for refinement and the existing owned-change commit procedure.

Refine tracking only in the current researched, formally planned increment. A
verifying increment may return to implementation when a pending in-scope task is
added. Preserve all completed tasks, technical criteria and evidence. This is no
qualification pass. For a user-directed move between roadmaps, publish and check
the pending recipient task first, then remove only the unfinished source task
through its own audited refinement. Keep both parent qualification duties intact.

## Preserve plan continuity across approval turns

An approval checkpoint ends a conversation turn, not the larger roadmap task. Never
let asking for approval discard the active working plan or its pending increments.

1. Before asking for approval, persist the current discovery, decision proposal, or
   roadmap definition in the state engine and render the roadmap plus concise
   temporary report. Keep an explicit post-approval step in the active working plan.
2. When the user responds, first reload and validate the durable roadmap state and
   reconcile the response with the plan that was active before the checkpoint.
3. Continue the existing plan by marking the approval step complete and advancing
   the next pending step when the response accepts the proposal unchanged.
4. Replace the working plan only when the response changes the decision, scope,
   ordering, or acceptance criteria. Explain the reconciliation and preserve every
   still-valid pending step in the replacement.
5. If the host-side conversational planning tool was cleared between turns,
   reconstruct it from the roadmap state and report before doing more work. Do not
   proceed with an empty or unrelated plan.
6. Record the approval event only after this reconciliation, then report the next
   checkpoint. Never treat a short approval reply as a new standalone request that
   supersedes the larger roadmap objective.

## Execute each increment

When the user explicitly requests implementation and approves the roadmap, default
to continuous end-to-end execution through every approved increment. A successful
increment boundary, research step, plan, report update, or focused verification is
not another approval gate. Continue directly into the next increment until the
roadmap is production-ready and complete.

Pause only when approval becomes stale because scope or a high-level decision
changed, the next action needs authority not granted by the roadmap, a destructive
or production action needs confirmation, credentials or external coordination are
required, a security policy choice is unresolved, controlled-environment evidence
is genuinely unavailable, or the user explicitly requests an increment checkpoint.
Continuous execution never infers initial implementation approval and never broadens
the approved scope or authority. The explicit final overall approval remains
required after `roadmap-completed`.
A technical gap alone remains pending, not Blocked. Continue feasible approved
work. If a human decision is actually needed, first prepare the concrete choice
and record its role, action, location and completion condition. Do not invent a
credential request, privilege requirement or test pass to change a status.

For every approved increment, repeat this loop:

1. Inspect all current uncommitted changes and reconcile them with the roadmap.
2. Start only the next pending increment; do not skip dependencies.
3. Conduct increment-specific repository and primary-source research and refresh
   the security impact screen against the current scope and implementation.
4. Write the increment implementation plan before editing. Map every acceptance
   criterion to at least one coherent work chunk. Separately name focused tests
   for internal chunks and completion tests for the whole increment, plus
   documentation, assumptions, and rollback. Map the increment's security criterion
   to the chunks, threat-model or design notes, focused denial/failure-path tests,
   applicable completion gates, and a rollback at least as secure as the forward
   path.
5. Implement one coherent chunk at a time. A chunk is a reviewable outcome, not an
   individual file write.
6. Add or update tests and documentation with the behavior. For security-relevant
   work, cover relevant denial, malformed-input, isolation, bounds,
   non-disclosure, and adapter-failure behavior as well as the happy path. Run only
   the narrow tests for the current chunk while iterating. After every planned chunk
   in an increment is implemented, run only the completion tests and gates relevant
   to that increment's changes. Never run the complete standard suite, complete
   end-to-end suite, AI suite, aggregate suite, or unrelated repository-wide gates
   while roadmap increments remain. After all increments are implemented and their
   relevant checks pass, run combined standard and end-to-end coverage plus
   repository-wide completion gates once for a non-AI roadmap. For an AI-related
   roadmap, run the repository all-suite command once so the AI suite is included.
   Never run the AI or all-suite command for non-AI work unless the user explicitly
   requests it.
   Do not use risk or convenience as an exception to run broad suites early; add a
   focused risk test instead.
7. Record completed chunks and update the generated Markdown report in meaningful
   batches. Keep the report minimally verbose: status, increment progress, current
   or next work, recent chunks, unresolved feedback, and blockers only. Full history
   remains in JSON state and the roadmap. Provide the user a clickable report link
   after a user-visible slice or natural checkpoint, not after every file change or
   minor internal chunk.
   Commit a coherent completed, tested and independently reviewed chunk before
   continuing to the next chunk, following the owned-change checkpoint procedure
   in `references/workflow.md`. Pending parent work, increment or roadmap
   qualification does not defer a safe local commit; a chunk checkpoint does not
   qualify its parent. Do not wait for whole-roadmap completion.
8. Attach evidence to every acceptance criterion, including the security impact
   criterion. A `not-security-relevant` criterion uses review evidence with its
   concrete rationale; a `security-relevant` criterion cites implemented controls,
   tests, documentation, residual risk, and any controlled-environment gap.
   Distinguish local passes from controlled-environment qualification; never
   describe pending external evidence as passed.
9. Complete the increment only when all planned chunks and required evidence are
   accounted for. Then begin research and planning for the next increment.

## Reconcile feedback and interruptions

- Classify feedback as a clarification, defect, scope change, decision, environment
  issue, or verification issue.
- Keep in-scope defects within the current increment when its approved objective is
  unchanged.
- Invalidate approval and stop when feedback changes a high-level decision or scope.
- Re-run the security impact screen for feedback that changes scope, data flow,
  authority, side effects, dependencies, rollback, or an implementation boundary.
- Record human blockers with a responsible role, action, location and completion
  condition. Keep unfinished agent implementation and checks pending.
- Reclassify old mixed records explicitly; preserve their original text and reason.
  Never mark unfinished technical work resolved to change a status label.
- On resume, inspect worktree and artifact drift, resolve the blocker, document the
  reconciliation, re-run affected checks, and continue from the last proven state.
- After every user approval response, perform the plan-continuity reconciliation
  above before research, implementation, or another approval request.
- Treat direct edits to generated roadmap or report Markdown as drift. Review the
  diff, update state with a valid event, or restore generated files with `render`.

## Use the state engine

Every state, recovery journal and companion file must fit the same one-MiB read limit. The engine keeps
small state files indented and uses complete compact JSON for larger records,
including LF/CRLF byte accounting. When repeated full plans exceed that encoding,
the fixed sibling `scripts/roadmap_storage.py` can store the same logical record
as bounded `roadmap-record-tree-v1` JSON. Install that sibling with the engine.
If v1 alone exceeds the physical bound, the codec may use the compatible v2
string-value pool. Both versions retain every logical value, limit and approval
fingerprint. Install current Python/JavaScript readers before any v2 publication;
do not downgrade a reader beneath the stored version.
Use `load_state` or the adapter's canonical state reader, not raw JSON parsing,
for state inspection. Configs and events remain ordinary JSON. Parsed history and
approval fingerprints stay unchanged. Dry-run checks the publication it would
perform; an oversized state or whole recovery envelope is refused before
persistent publication. This format adds no workflow step or approval. Do not raise
the cap, trim history or manually adopt an oversized record to bypass refusal.
Preserve the failed output and use a separately reviewed bounded recovery.

When the complete record outgrows v2, compatible readers can use
`roadmap-record-parts-v1`: a small index and at most eight digest-named JSON
files in the original state's sibling `record-parts/` directory. The complete
record and complete publication/recovery set retain their eight-MiB bounds.
All history and logical fingerprints remain intact. A byte-only decoder cannot
resolve parts; use the canonical state reader with its original repository path.
Install all readers and restart the review server before publishing this format.
Missing, changed or unsafe parts must refuse the read, not omit records. Preserve
referenced and interrupted-publication parts; this format grants no cleanup or
history-removal authority. See the installation and workflow references.

The standard-library Python engine does not execute commands. It validates workflow
events and renders deterministic repository artifacts.

```text
python <skill-root>/scripts/roadmap.py init --repo <repo> --config <config.json>
python <skill-root>/scripts/roadmap.py apply --repo <repo> --state <state.json> --event-file <event.json>
python <skill-root>/scripts/roadmap.py validate --repo <repo> --state <state.json>
python <skill-root>/scripts/roadmap.py status --repo <repo> --state <state.json>
```

Start from [roadmap-config.example.json](assets/roadmap-config.example.json). Keep
the state and roadmap repository-relative and tracked. Keep the concise report under
ignored `docs/tmp/`; it is a temporary progress view, not a release artifact. Use
`report-relocated` to migrate a legacy active report. Use temporary event files and
do not commit reports, secrets, raw private conversations, credentials, protected
prompts, raw sensitive payloads, exploitable production details, personal data, or
local absolute paths. Security evidence uses synthetic fixtures and sanitized
summaries.

## Close

Before claiming completion:

1. Confirm every increment is complete and no controlled-environment evidence is
   pending.
2. Run the repository's combined standard and end-to-end coverage and applicable
   repository-wide gates once. For AI-related work, run the all-suite command instead
   so standard, end-to-end, and AI coverage execute together. Then validate generated
   artifacts.
3. Reconcile documentation, feedback, blockers, assumptions, excluded work, the
   final security impact disposition, security evidence, residual risk, and any
   controlled-environment qualification.
4. Record roadmap completion, provide the temporary report link, and ask for
   explicit final approval of the completed overall work.
5. Only after the user gives that final approval, record
   `final-approval-recorded`. The engine removes only the generated temporary
   report and retains the roadmap and canonical JSON state. Status stays
   `completed`; `finalApproval` separately records final approval and makes the
   record immutable. For user-authorized legacy `final-approved` conversion,
   use `completion-status-normalized` as documented in the event reference;
   never rewrite history or treat normalization as new qualification.
6. Provide permanent roadmap/state references and report commands run, failures,
   evidence that remains external, and work not done.

Read [installation.md](references/installation.md) when installing or publishing the
skill for Codex, Claude Code, GitHub Copilot, or another Agent Skills-compatible
host.
