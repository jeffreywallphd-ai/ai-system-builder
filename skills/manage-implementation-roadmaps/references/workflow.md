# Implementation roadmap workflow

Where the target repository provides optional token attribution, use its
`usage phase --from` `review-start` marker at the existing substantive review
handoff and `correction-resume` before genuine fixes. Bind actual Work/source/
review or declared advisory refs and known threads. New Work is `pre_review`
unless explicitly linked to predecessor corrections. Unknown intervals stay
unknown; review/tests/bookkeeping remain separate. This optional telemetry adds
no approval gate or model call and cannot mutate Work during concurrent checks.
Repositories without that adapter retain their existing workflow.

Where the repository adapter provides `usage enable-scopes`, deploy compatible
shared-store readers before its explicit opt-in migration. Optional
`usage scope-summary` follows exact Work task/story ancestry prospectively;
unassigned history and unavailable implementation time remain unknown. This
workflow never estimates time from receipt duration or activates capture itself.
Optional `usage activity-import` preserves estimates and unknown durations;
measured effort requires a qualified host source. Unsupported live capture stays
unavailable, and inclusive parent reports never add to child own effort.
Optional Roadmaps time/token summaries preserve exact exclusive scope and unknowns.
Read them separately from elapsed Work delivery and actual technical qualification;
unavailable reports do not delay approved implementation.
Where configured, reports read one validated same-repository usage-only store;
Work/source ownership stays local and reporting never reads sessions or captures.

Publication retains the complete JSON state under the existing one-MiB reader
limit. Small records use indentation; larger records use canonical compact JSON
with LF/CRLF headroom. The actual complete recovery journal must also fit before
it is written. If repeated containers make compact JSON too large, the fixed
`scripts/roadmap_storage.py` sibling can encode the complete state or whole journal
as `roadmap-record-tree-v1`. It retains all values, numeric types and history;
decoded containers are independent. The physical limit stays one MiB. Expansion
has separate byte, container and depth limits, not a claim about process RAM.
Apply and its dry-run use the same admission. Render and recovery
check the state they actually publish, without inventing another journal.
Refusal preserves existing managed files and any original recovery journal.
Formatting supplies no approval, evidence or completion authority. Never remove
history or expand the read limit to conceal a publication failure.
Use the engine's `load_state` or the repository's canonical reader. A missing or
corrupt codec refuses encoded records while legacy plain records remain readable.
Keep compatible readers when reverting code; do not manually unpack a record that
cannot fit the plain publication limit. Restore compatibility before mutation.

When publishing user descriptions, compare the complete technical meaning first,
then bind the reviewed copy to current source hashes and qualification types.
Cover inspectable historical criteria as history; preserve their results and
superseding owners. Plain purpose, bullet requirements, agent action and completion
proof must not create new scope or authority. Failed copy admission needs an agent
description update, not a human blocker. Use the technical CLI/canonical JSON for
implementation. Check display bounds, redaction, stale/duplicate/foreign refusal,
inert HTML and unchanged outcomes with automated tests before completion.

User-directed agent-only acceptance uses `acceptance-scope-revised` for governed
state and the separate `legacy-acceptance-scope-revised` event for mixed legacy
criteria. Both archive exact human scope without technical closure. Preserve
automated UI/accessibility, model, hardware, provider, performance and security
checks, and all product human-approval controls. Independently review the semantic
classification and record actual narrow user reapproval. A legacy human-only
transfer may close only when every retained technical criterion already passes.

Explicit technical deferral uses `technical-scope-deferred`; it is not human
acceptance transfer. Archive source definition/plan/approval, map removed clauses
to a complete pending recipient before final qualification, preserve completed
tasks and security, and review actual meaning. Release source claims before
publication, record the user-directed narrow reapproval, and start fresh Work
against the new authority. Old Work is historical support, never retagged.

## Invariants

- Repository instructions and implemented behavior remain authoritative.
- The user approves high-level product or architecture options and the roadmap.
- A request to draft, inspect, research, or review is not implementation approval.
- Implementation proceeds in ordered increments. Each increment is researched and
  planned immediately before its code changes.
- Once implementation is explicitly requested and the roadmap is approved,
  execution continues automatically through all approved increments. Routine
  increment boundaries are not approval gates.
- Durable roadmap/state artifacts and a temporary local report supplement
  conversation state; they do not replace user communication.
- Evidence describes what actually ran. Pending, skipped, and controlled-environment
  checks remain visibly distinct from passes.
- Every roadmap and increment records a security impact disposition. Security is a
  universal, proportional design constraint, not an optional final gate or a concern
  limited to security-named work.
- The state engine records workflow facts but never runs implementation or test
  commands.
- Approved not-started work is pending (`ready`); active work is in progress
  (`executing`). Use `blocked` only for a specific action a human must take.
  Record the role, action, location and completion condition. A future start order,
  missing implementation or unrun check is not a human blocker.
- New increments refuse unresolved human actions and unclassified legacy records.
  Explicitly reclassified agent work remains open and permits approved execution.
  It still prevents technical completion. Use `resumed` only after actual completion;
  use `blocker-reclassified` for responsibility changes. Preserve approval, order,
  dependencies, criteria, chunks and evidence. Neither event creates a test pass.

Write separate source-bound user descriptions with short sentences, familiar words
and one clear action, following ASD-STE100 principles. Name the actor. Give the
location and completion proof. For agent work say "No action needed" and display
In progress or Technical check pending. Keep technical detail and original history
internally; do not expose a technical accordion in the user view. These principles
do not certify full ASD-STE100 conformance.

## Artifact model

The planning hierarchy is roadmap, increment, fixed story and expandable task.
Stories reuse approved `workPackages`; tasks retain the canonical chunk IDs and
completion ledger for compatibility. `storyTaskTracking` stores only audited
ownership relationships and exact definition/plan hashes. It is not another
backlog or a copied set of acceptance criteria. Every adopted task belongs to one
story, while shared technical criteria remain authoritative at increment scope.
Task completion and story task counts never supply parent qualification.

When the repository provides the adapter, exact scoped task implementation may
use `development-work-v2` with separate `task_targets`. The legacy increment
binding remains unchanged. Bind current task definitions and ownership revision,
select actual scoped Work criteria, explicit outcome/support coverage and
scope/limitations, and complete actual checks/separate review. Parent criterion
links remain support; controlled parent evidence can stay pending. Partial
support cannot complete a task, and targeted Work cannot qualify an increment. Adopted
governed task records consume `workProof` with exact completed Work/receipt/review
references. Reusing one Work for several declared targets supplies no timing or
token allocation and no whole-increment pass. Portable/legacy declarative history
keeps its existing evidence policy; installing a skill does not create receipts.

Use `story-tasks-assigned` after formal active planning and independently review
the mapping. The CLI refuses unrelated/source candidate claims. Its own exact
metadata writer may publish before checks/review with explicit `metadataWork`
ownership. Exact target state/roadmap paths, a closed metadata-only file scope,
current spec/context and unexpired claim are required. No other claim may exist.
The closed metadata-file list includes the fixed task-description companion;
it never permits an operations directory or an arbitrary new file.
The Records mutation lock stays held through publication. Lock order is roadmap
publication then Records; Work state reads never acquire the publication lock,
and this guard calls no recursive Records mutation. Dry-run and deterministic
previews stay data-only. Later task refinement
must provide ownership in the same event. Keep completed task owners/definitions
and all earlier plan/evidence history. Unadopted legacy records remain readable
without invented owners; finalized roadmaps stay immutable.

Maintain three repository-relative files:

1. A Markdown roadmap for approved intent, increment definitions, acceptance
   criteria, verification, rollback, and exclusions.
2. A concise Markdown implementation report under ignored `docs/tmp/` for current
   status, increment progress, current or next work, recent chunks, unresolved
   feedback, blockers, and the next checkpoint.
3. A JSON state file as the canonical input for deterministic rendering.

The roadmap and state are durable; the report is local-only, intentionally minimal,
and temporary. Never duplicate the full roadmap, evidence ledger, event history, or
all completed chunk detail into it. The engine adds a generated notice to both
Markdown files. Do not edit them directly. Use an event to change state. Use
`report-relocated` for a legacy report outside `docs/tmp/`, and use `render` only
to repair drift or finish an interrupted multi-file write after reviewing the
difference.

Never store secrets, credentials, protected prompts, private payloads, exploitable
production details, personal data, or raw retrieved content in any roadmap artifact,
event, evidence summary, report, or test fixture.

## Preparation loop

### 1. Discover

Inspect:

- all uncommitted changes and current branch status;
- repository and area-level agent instructions;
- the repository and documentation entry points;
- affected code, tests, adapters, hosts, and user interfaces;
- accepted architecture decisions and explicit open decisions;
- relevant issue, review, CI, and prior roadmap evidence supplied by the user;
- primary external sources when behavior is current, specialized, or high risk.

Record summaries and source links, not raw retrieved content. Make code/documentation
conflicts visible under repository policy.

Apply `docs/standards/security-by-design-standards.md` during discovery and record one
of these dispositions in the structured `securityImpact` field:

- `not-security-relevant` with a concrete reason the work changes no trust,
  authority, sensitive-data, execution, dependency, side-effect, or public
  diagnostic boundary;
- `security-relevant` with protected assets/data, actors and authority, entry
  points/trust boundaries, abuse/failure cases, controls, verification, rollback,
  and residual risk.

Load the security pack and applicable canonical threat models for
`security-relevant` work. Uncertainty or a material identity, tenancy, secret,
sandbox, public exposure, encryption, retention, audit, or trust choice is a
decision gate, not permission to assume a permissive default.

### 2. Decide

A high-level decision is one whose alternatives materially change architecture,
public behavior, persisted data, migration, compatibility, security boundaries,
operational ownership, scope, or roadmap shape.

Present two or three options. Exactly one must be recommended. For each option state:

- the outcome;
- tradeoffs;
- foreseeable consequences;
- why the recommendation best fits the discovered constraints.

Wait for a real user response. If the response modifies an option, update the
proposal and ask again rather than recording an approval for stale text.

### 3. Define economically cohesive increments

Use the fewest substantial vertical slices that remain independently useful,
reviewable, reversible, and verifiable. An increment is a high-value integration
boundary with fixed research, planning, reporting, test, and approval cost; it is
not a synonym for component, layer, page section, or work package. Every increment
contains:

- a stable id and contiguous number;
- objective and dependencies;
- work packages and deliverables;
- acceptance criteria with local or controlled-environment qualification;
- `security-impact-reviewed` or a more specific security acceptance criterion;
- verification methods;
- rollback strategy;
- explicit exclusions.

Dependencies may point only to earlier increments. Make deferred work and external
qualification visible.

Security cannot be excluded as a whole. A specific deferred threat or hardening
item names the boundary, rationale, residual risk, and successor decision/work.
Rollback, migration, recovery, compatibility, and legacy paths must remain at
least as secure as the forward path.

Audit every boundary between adjacent increments before requesting approval:

1. State the independently useful outcome on each side.
2. State why separate approval, dependency ordering, rollback, migration, security,
   operations, or controlled qualification is necessary.
3. Merge the increments when that rationale is absent, when they touch the same
   user behavior and verification surface, or when one mainly creates foundations
   consumed only by the next.

Use work packages and per-increment chunks for closely coupled internal outcomes.
Shared UI primitives and their first page consumers normally belong together.
Related tabs, cards, grids, filters, modals, labels, import instructions, and
responsive work on one experience normally belong in one increment. Different
files, layers, hosts, tests, or documentation do not alone justify another
increment.

### 4. Obtain roadmap approval

Publish the complete unapproved proposal through `roadmap-defined`, or the
applicable `roadmap-revised` event, and render/validate the canonical state and
roadmap before requesting roadmap approval. An ignored draft or discovery-only
0/0 record is insufficient. Preserve the existing high-level option decisions.

When the repository provides the control-plane review site, start or safely reuse
its server and inspect the actual live JSON projection for this roadmap identity.
Compare the expected nonzero increment and criterion counts/IDs, objectives,
dependencies, work packages, deliverables, acceptance descriptions/qualification,
verification, rollback and exclusions with the canonical draft. Make these
proposal details reviewable on the site, with the canonical full-roadmap reference
available. Implementation chunk plans follow approval and increment research;
their absence does not make a complete proposal empty. Repair missing,
stale, incomplete, truncated or malformed projection before asking. Share the
verified review-site link and full-roadmap reference first, then present the
recommendation and assumptions and request approval.

Publication remains unapproved and read-only; neither a server link nor a
populated draft grants implementation authority. Wait for explicit approval
before recording the approval event or editing implementation code. Approval is
fingerprinted; changed decisions or increment definitions require new approval.

### 5. Reconcile plan continuity after approval

Approval boundaries may split the interaction into multiple conversation turns, but
they do not reset the roadmap task.

Before requesting approval:

- persist the proposal and render the roadmap/concise temporary report;
- leave the active working plan with a specific post-approval continuation step;
- make the durable report link available to the user.

Immediately after the user responds:

1. Load status, validate generated artifacts, and inspect any worktree changes.
2. Compare the response with the exact proposal that was presented.
3. Continue the prior working plan when the proposal was accepted unchanged: mark
   the approval gate complete and make the next pending step active.
4. Replace the plan only when the response changes scope, ordering, decisions, or
   acceptance criteria. State why replacement is required and carry forward all
   still-valid work.
5. Reconstruct a missing host-side conversational plan from the JSON state and
   generated report before any further task action.
6. Apply the approval event and confirm the next checkpoint.

Never drop the broader objective or remaining increments merely because the user
approval reply is short. Never proceed with no active plan when the larger request
still has pending work.

## Per-increment execution loop

When integrated contributor helpers are present, create a bounded work record
for the active approved increment, copying every acceptance ID into its work
contract. Execute the planned fixed checks, obtain a real separate-invocation
review through an authorized host/operator, and complete that work record before
closing a new governed increment. `evidencePolicy: control-plane-v1` makes the
engine check this evidence. Existing roadmaps without that field retain their
legacy qualification; use a successor roadmap to adopt the current policy.

The JSON-backed review site follows state changes automatically. Keep its
verified link available and use the same guide/CLI for lightweight fixes.

For this repository adapter, select `completionSuite: all` at initialization
for AI-related work, otherwise `standardande2e`. After all implementation chunks are recorded,
create the guide's `overall` work item with acceptance `overall-validation` and
the matching `completion-all` or `completion-standardande2e` check. Verify,
obtain separate review and complete it before `roadmap-completed`. Aggregate
checks are refused earlier, and source edits invalidate final qualification.
The final active increment may be verifying when every predecessor is implemented
and every nonempty planned chunk set matches its completed set. Approval must be
current and no human action or unclassified legacy record may prevent execution.
Open agent work permits checks but still prevents completion. Release its source claim before starting the
serial overall claim, then recover it to record evidence. External qualification
remains pending; final closure still requires every controlled criterion to pass.
Publication uses exclusive unpredictable temporary files; parent-directory native
identity and ACL race qualification remains separate.

### 1. Reconcile

Before starting or resuming an increment:

- inspect the current worktree;
- compare existing changes with the approved intent;
- check outstanding feedback, failures, and blockers;
- verify the roadmap approval is current;
- run narrow diagnostics needed to establish the baseline.

Do not delete or rewrite unrelated work. If reconciliation requires new scope or a
high-level choice, record feedback, invalidate approval, and ask the user.

### 2. Research

Research the specific increment even when roadmap-level research exists. Inspect the
nearest implementation, tests, documentation, contracts, boundaries, and current
primary sources. Record conclusions, risks, and links. Research must precede the
increment plan.

Refresh the security impact screen against current code and scope. For
`security-relevant` work, record the abuse/failure cases and control owners that the
increment must prove. If the disposition changes, reconcile scope and approval
before editing.

### 3. Plan

Write an implementation plan with:

- ordered steps;
- coherent work chunks;
- acceptance criteria covered by each chunk;
- focused tests mapped to internal chunks;
- completion tests and gates limited to the completed increment's changed surfaces;
- combined standard and end-to-end coverage plus repository-wide gates reserved
  until every roadmap increment is implemented, with the AI suite added only for
  AI-related roadmaps or an explicit request;
- documentation updates;
- assumptions;
- rollback.

Map the security criterion to at least one chunk, focused denial/failure-path
checks, applicable completion gates, documentation or threat-model updates, and a
safe rollback. Positive-only testing is insufficient for a changed security
boundary.

Every criterion belongs to at least one chunk. A chunk should be reviewable and
produce an observable outcome, commonly a contract/use-case slice, adapter/host
slice, UI slice, migration slice, or verification/documentation slice. Do not make
each file its own chunk.

### 4. Implement and report

After a meaningful chunk or a useful batch of closely related chunks:

1. Run its narrow checks.
2. Record files or areas changed, tests, documentation, and feedback addressed.
3. Update state so the concise Markdown report is regenerated.
4. Give the user a clickable report link and a concise outcome/update.

Reasonable report checkpoints include completion of a vertical slice, a resolved
defect, a host integration, a significant UI outcome, or a gate/review boundary.
Batch minor internal chunks into the next such checkpoint. While any planned chunk
remains unimplemented, run only the focused tests for the chunk being changed. Once
an increment is implemented, run only tests and gates relevant to its changed
surfaces. Do not run the complete standard suite, complete end-to-end suite, AI
suite, or aggregate matrix while roadmap increments remain; add or run a focused
regression instead.

#### Refine work-chunk tracking

Choose independently testable outcomes with useful review and commit boundaries.
A chunk includes implementation, focused regression checks and affected documents.
Several unrelated behaviors under one long-running chunk hide progress; one file
or one test per chunk creates noise. Keep security and lifecycle changes with the
behavior they protect. A completed component can be a chunk while real host or
parent qualification remains pending; describe that boundary explicitly.

Before refining, compare each unfinished task with its actual support and remaining
feature obligations. Give an independently useful producer family one finishable
outcome spanning original lifetime, normal entry, controls and focused tests.
Keep shared ownership semantics, whole-host selection, restart recovery and actual
host/provider qualification with their own outcomes when those can be verified
separately. Preserve the full original obligation across the peer tasks; do not
turn the original task into a new catch-all. Leave completed IDs, order and proofs
unchanged. Fresh exact-target Work must qualify any new task completion.

`status.taskSizingAdvice` supplies read-only cues for mixed local/controlled checks,
several named workflow actions and unplanned future stories. Cues can be false
positives: save/review steps may be one cohesive feature. Absence of a cue is not a
sizing approval. Review meaning and checkpoint history, without quotas or a new
mandatory loop. The normal refinement event retains authority and history.

Use `work-chunks-reconfigured` for approved granularity-only changes. Complete the
current candidate's verification, review and owned-change checkpoint first. The
event checks the digest of the entire stored plan, archives exact old/new plans,
and preserves all other existing plan fields and every completed chunk definition
and order. It cannot change product scope, criteria, approval, evidence, status,
dependencies or completion gates. Use the normal scope/approval workflow for those.

Untouched pending increments may receive visible chunk outlines through the same
event. An outline is planning information, not an execution plan: ordered start,
increment research and `increment-plan-recorded` are still required. Reconcile the
outline with that research. Record completed chunks only from real implementation,
focused checks and independent review, never from a split or a commit alone.

A current researched verifying increment can receive additional pending tasks
within its approved scope. Audited refinement returns it to implementation; prior
passes, failures and pending evidence do not change. For an authorized tracking
move between roadmaps, first publish the recipient task and verify its complete
requirements, then refine the source plan. If either step fails, retain the source
task and report the incomplete transfer. Do not move acceptance or completion
claims through this tracking-only procedure.

#### Commit reviewed chunks

Commit a coherent completed, tested and independently reviewed chunk before
continuing to the next chunk on the authorized branch. Pending parent work,
increment or roadmap qualification does not defer an otherwise safe checkpoint.
A separate scoped local component receipt/review can establish that boundary;
parent work need not be complete. A recorded chunk or status alone proves neither
successful execution nor review.

1. Inspect the actual diff, unrelated staged/unstaged changes, and the chunk's
   dependency closure. Include its behavior, focused tests and documentation.
   Use exact paths or reviewed selected hunks for mixed files; never stage the
   whole dirty worktree. If a dependency is unfinished or unreviewed, isolate and
   qualify a coherent patch or retain that specific chunk as uncommitted.
2. Run the chunk's focused checks and obtain its required independent scoped
   review. Keep the actual receipt/review references and pending parent criteria.
   Do not rerun model accuracy or aggregate suites merely to create a commit.
3. Finish the candidate's check/review recording and release every live source
   claim in the checkout before staging or committing. A commit changes HEAD and
   source identity. Never mutate Git during another writer's candidate review.
4. Stage only the owned changes, inspect the staged diff and paths, then create
   the local checkpoint commit. Preserve unrelated staged/unstaged work; isolate
   the index when needed. Include no ignored reports, raw evidence or secrets.
5. Report the real commit identity, covered chunks, verification and remaining
   qualification. Begin subsequent work from a fresh source baseline; retain old
   receipts as historical evidence rather than treating them as current.

A checkpoint supplies no parent pass and grants no push, history rewrite, main
advancement or release authority. Those actions retain their separate user and
repository gates. The roadmap state engine records facts; it does not execute Git.

### 5. Verify and complete

Only after every planned chunk is implemented and its focused tests pass, run the
plan's increment-relevant completion tests and gates. Record their results as
increment evidence before applying `increment-completed`. If an increment check
fails, return to focused diagnosis and focused regression tests; rerun only the
relevant completion set after the repair is ready for another increment
qualification.

Record evidence separately for each acceptance criterion. The latest evidence is
authoritative. A controlled-environment criterion may remain pending only when the
increment explicitly permits it; the increment then becomes
`implemented-pending-qualification`, not complete. Legacy passing evidence can
promote it. Governed targets require fresh exact-target checks and independent
review after all implementation is complete, then `increment-qualified` with exact
work/receipt/review references. Record passing evidence and immutable reports
before starting that work. Plan/evidence/report changes invalidate qualification.
Other active increments remain intact; overall-only evidence cannot qualify a target.

Security evidence states the disposition and uses sanitized summaries. A
`not-security-relevant` criterion records review evidence and rationale. A
`security-relevant` criterion identifies controls, denial/failure-path results,
residual risk, and any controlled-environment evidence without copying secrets,
private content, provider-native payloads, paths, or exploitable production detail.

After every increment is implemented and its relevant checks pass, run the
repository-defined combined standard and end-to-end coverage, followed by the
applicable repository-wide gates, once for a non-AI roadmap. For an AI-related
roadmap, run the all-suite command instead so the AI suite is included. Do not run
AI or all-suite coverage for non-AI work unless explicitly requested. Record these
overall results before `roadmap-completed`; do not infer controlled-environment
passes from them.

An increment closes only when every planned chunk is recorded and every criterion
has passing or explicitly permitted pending evidence. A roadmap closes only when all
criteria, including controlled-environment qualification, pass.

After an increment closes, start the next approved increment without asking for
routine confirmation. Pause only for stale approval caused by changed scope or a
high-level decision, newly required authority, destructive or production action,
credentials or external coordination, an unresolved security policy choice, a
genuine blocker or controlled-environment gap, or an explicit user-requested
checkpoint. This continuation rule does not infer initial implementation approval,
expand scope, or remove final overall approval.
A technical gap without a specific human action stays pending. Continue other
feasible approved work. Prepare actual decision options before requesting human
intervention; do not ask for existing authority or infer a pass from reclassification.

After recording `roadmap-completed`, present the concise temporary report and wait
for explicit user approval of the overall completed work. Record
`final-approval-recorded` only after that response. That transition removes the
generated report from `docs/tmp/` while retaining the durable roadmap and JSON
state. New scope after final approval requires a successor roadmap.
The canonical completion status stays `completed` after final approval. The separate
`finalApproval` fact governs immutability and report removal. Explicit legacy
conversion uses `completion-status-normalized`; preserve every original approval,
evidence record and history entry, and never infer a new qualification pass.

## Feedback loop

For the accepted contextual Form clarification in Asset Experience, use the
fixed `contextual-form-scope-aligned` event in `events.md`. Independently review
the exact archived scope and retained obligations, then verify the two revised
local checks. Keep unrelated qualification and all earlier outcomes.

The exact Asset Experience legacy assessment has its own one-time
`asset-legacy-assessment-excluded` event. Preserve its Security owner, its
unperformed evidence and the existing release qualification profile; independently
review the scope revision and reapprove it before fresh Asset security evidence.

Explicit technical policy changes use `technical-acceptance-revised`, not the
human-only scope events. It replaces one pending governed controlled nonsecurity
criterion under the same identity/qualification after all chunks are implemented.
Archive the exact old/new definitions, original plan/approval, actual policy
identity/digest and superseded/retained requirements. Independently review the user
authority and semantic limits, record the actual narrow reapproval and obtain fresh
checks/review. Preserve evidence, blockers, resource/native/runtime requirements
and completion policy; no test pass follows from changing an expectation.

Technical acceptance uses agent-executable tests, including automated UI journeys.
User-owned human acceptance stays offline. For approved started governed work,
`acceptance-scope-revised` archives pure human criteria or human portions of mixed
criteria without changing technical status/evidence. Explicitly mark human portions
of original plans historical/superseded; retain all technical checks and obtain
fresh candidate receipts/review after actual user narrow reapproval. See the event
reference for strict admission and independent classification review.

Explicit offline human acceptance uses `human-acceptance-transferred` followed by
the actual human-authorized narrow `roadmap-approved` event. Only completed
implementation with solely human acceptance outstanding qualifies. Preserve the
archived criteria, evidence and approval, keep mixed technical qualification open,
and never record the handoff as a passed test. See `events.md` for admission rules.
This metadata event is legacy-only; receipt-governed roadmaps retain their separate
current-candidate completion requirements and cannot use it.

Classify each feedback item:

| Category      | Typical handling                                                      |
| ------------- | --------------------------------------------------------------------- |
| clarification | Apply within the increment if approved intent is unchanged.           |
| defect        | Fix in the current or targeted increment and add regression evidence. |
| verification  | Update checks or evidence without rewriting product scope.            |
| environment   | Keep agent checks pending; record a blocker only for a human action.   |
| decision      | Stop and obtain a new high-level option approval.                     |
| scope         | Stop, revise or replace the roadmap, and obtain roadmap approval.     |

When scope feedback changes only roadmap granularity, preserve completed increments
and evidence, replace the still-pending suffix with fewer cohesive increments through
`roadmap-revised`, render the proposal, and obtain renewed roadmap approval.

Record a disposition of accepted, deferred, needs-decision, or blocked plus a
specific next action. A high-level or scope-changing item invalidates roadmap
approval.

## Block and resume loop

Record a blocker only for a required human action. State the responsible role,
action, location and completion condition. Missing agent work remains pending.
For an old mixed record use `blocker-reclassified`: archive its exact prior record,
authority and reason, keep it open and retain all technical requirements. Do not
use `resumed` to pretend unfinished work is resolved. When the actual action or
technical work is done:

1. Inspect worktree and generated artifact drift.
2. State what changed while work was stopped.
3. Reconcile partial changes against the current plan.
4. Re-check approval fingerprints and unresolved feedback.
5. Restore or reconcile the active working plan from durable state when the host-side
   plan is missing, stale, or unrelated.
6. Record a resume audit and rerun affected baseline checks.
7. Continue at research, planning, implementation, or verification according to the
   last proven state.

Never treat a cleared operating-system or sandbox issue as evidence that product
checks now pass.

## State recovery

- `validate` detects state errors and generated Markdown drift.
- `status` identifies the next checkpoint without changing files.
- `apply --dry-run` validates a proposed event without changing files.
- `render --dry-run` previews whether state can render.
- `render` restores generated Markdown from canonical JSON state.
- After final approval, a missing temporary report is expected and `render` must
  not recreate it.

If a write is interrupted, inspect state and Markdown diffs before choosing the
canonical version. Do not overwrite hand-authored content unless the generated
notice proves the file belongs to this workflow.

The engine retries the same atomic replacement briefly when Windows reports a
file sharing error. A persistent denial leaves the previous file and the
publication recovery record available.

For bounded encoded records, retain v1 when it fits. The v2 fallback pools only
beneficial repeated string values after object/array interning; keys and numeric
tags remain inline. Every reference pays the full escaped logical string cost.
It changes no limits, history, approvals or results. Install compatible Python
and JavaScript readers, including the running review-server reader, before a v2
write. Test actual successor and whole journal admission, interrupted recovery
and malformed-input denial. A version mismatch needs a compatible reader, never
manual expansion beyond the existing file bound or history removal.

For larger records, `roadmap-record-parts-v1` keeps the original node graph in
at most eight immutable, hash-named JSON files beside the original state. Each
file remains within one MiB; a record and the complete publication/recovery set
remain within eight MiB. The expanded logical limit and all workflow authority
checks remain unchanged. Install every reader and restart the review server
before publishing the index. Use canonical readers for inspection.

Prepare and validate the complete successor and actual recovery journal before
any write. Publish immutable parts before indexes. Never replace an occupied part
unless it already contains the exact expected bytes. Recovery uses the original
state's part store, verifies the actual saved journal and admits the whole set
before replacing managed files. A failure preserves the original managed state
and recovery evidence. Newly written orphan parts remain available; deleting or
collecting them requires separate authority. Storage success never supplies an
acceptance pass, new approval or permission to discard history.
