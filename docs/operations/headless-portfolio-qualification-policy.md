# Headless portfolio qualification

Use the fixed [qualification policy](headless-portfolio-qualification-policy.json)
for the last Headless roadmap increment. Each journey starts with a synthetic
written goal and ends with a saved result that the user can inspect. Check both
the authorized path and the cases that must deny a change.

| Goal | Expected saved result | Original runtime | Maximum tool actions |
| --- | --- | --- | ---: |
| Build and query local RAG | A saved database with exact source lineage and two expected cited results | The existing installed, pinned MiniLM fixture | 128 |
| Train and save a local model | Progress for the accepted task, a reviewable candidate, and a separately approved Model record | The existing bounded Tiny training fixture | 96 |
| Build, test and publish a system | Reused declarative assets, a tested saved build, and an approved release in the active workspace | The existing fixed System test profile | 256 |

## Run on each host

- Use the current packaged Desktop app and the current server-based app with
  its isolated PostgreSQL fixture. Open one host at a time.
- Run two separate official MCP client journeys on each host. Run the written
  goal and bounded input cases through the existing local provider protocol
  fixture on each host. Keep protocol evidence separate from native runtime
  evidence.
- Use the app's original approval, task observation, cancellation, and review
  controls. Verify the completed change in the owning app. Exercise withdrawal,
  missing or incompatible resources, and a request that would exceed the scope.
  Check for any unintended saved effect or provider request.
- For RAG, verify the existing failed-build fallback. The accepted task fails,
  Save is refused, and the previous saved database still answers the next
  question. Test withdrawal of Context permission separately from window revoke.
- Use only the existing installed models and scoped test runners. Use the
  current memory, disk, and time guards. A denied memory check or missing
  environment stays visible as unavailable. An owned worker that fails to close
  stays a failure. Training checks the worker, artifact and Save behavior.
  Model scoring and live paid services are outside this run.

## Record the result

Start the elapsed clock at the first goal-related tool action, after the isolated
host is ready. Stop at the last accepted result or terminal refusal. Keep
packaging, runtime setup, and qualified cleanup recorded separately in their
owning test evidence. The limits are measured against these times. Tests use the
original feature fixtures' resource guards.

Count each plan, effect or read action once. Count repeated status observations
as polls. The existing RAG case has 98 non-poll calls before setup. The higher
asset and release limit covers the combined asset, Compose, Build, Test, and
publish cases. These limits measure test scope and leave the runtime limits in
place. A complete request needs no additional input. An incomplete request
may ask one question for the missing input and must wait before acting. Record
a false clarification check if the workflow asks for information it can already
read, guesses an essential answer, or skips approval.

For each run, bind the same source fingerprint, the existing host and test
profile, the original evidence digest, and a unique run ID. Record elapsed
milliseconds, action and poll counts, clarification count, peak observed memory
in MiB for the owning app or server, the original resource guard, and boolean
outcome and refusal checks. Keep original worker limits and exit evidence in
the referenced host result. Use `null` for a metric when evidence is absent.
Keep prompts, query text, paths, credentials, and raw tool or provider responses
out of the summary.

A complete Asset publication trial records zero clarifications only after
observing a call through the original tool client. If the trial observes a
question or has no tool call evidence, the clarification count stays unavailable.
The separate protocol test covers a request that needs a destination. It verifies
that an answer can return to the local provider and that publication still needs
separate approval.

The app-owned assistant fixtures can also run the Asset publication case. Use
`VISUAL_COMPOSER_ASSISTANT_ASSET_PORTFOLIO=1` only with the existing isolated
Desktop or Managed assistant test. Begin with the fixed written goal. Use the
original app controls to approve separate actions, observe the tested release,
and verify its lifecycle and withdrawal. For the inventory label edit, finish
the approval chat and start a new chat to check the same saved approval and run
the edit once. Keep each chat within the app's existing limits. Record the elapsed time, tool actions and status reads from
the goal through the final refusal. Keep the original local provider and cleanup
records with that run.

On the reference PC, the Managed Asset assistant has up to 15 minutes from
the first goal action to the final refusal. In the prior run, the app took
about seven minutes just to continue between assistant calls and reached
approval withdrawal near the original 12-minute dispatch stop. The new
Asset-only check stops new dispatches 18 minutes after launch and has a
20-minute outer cap so the app and test database have time to close. Keep the earlier failed run
and its original limits. All approval, withdrawal, saved-result and cleanup
checks still apply.

The reference Desktop's in-app Asset test reached real Build and Test but
hit its original 450-second case timeout before publication and its shutdown
report. The new explicit Desktop Asset check gives the goal 15 minutes and
stops new assistant dispatches 17 minutes after the test starts. It allows
20 minutes for the case, including its original shutdown checks. A 26-minute
outer limit includes the existing five-minute package build allowance. The
ordinary Desktop assistant and the official-client cases retain their existing
timing. Preserve the failed Desktop run and report its shutdown as unconfirmed.

The native Asset trials read the release list through the original owner. They
verify that the destination stays empty before approval and after a request to
publish elsewhere. They verify that only the exact approved release exists after
an attempt to reuse withdrawn approval. Require a successful inventory read for
each assertion. The isolated Asset runners also refuse and observe provider fetches in
the original app processes. The Managed runner still permits its original local
identity check. These observations cover the measured provider transport, and
contain no URLs, credentials, or request data.

The deterministic scorer requires current independent host repetitions and the
protocol evidence for every supported host. An observation with denied startup
cannot substitute for a run that reached its expected result. A failed required
check on the current source keeps qualification pending. Earlier failures stay
in their original records. The owning checks and an independent review still
decide whether to mark the roadmap criterion complete.

For final review, `summarizePortfolio` in the existing policy script takes the
validated policy, observation lists keyed by journey ID, and the source
fingerprint from the candidate under review. It applies the same journey checks
to each list. An omitted journey remains pending. Each original run and evidence
digest can contribute to only one journey. Each required check must be recorded
on the observation itself. Keep the original host reports and review each
evidence digest against its report before using the summary.

The [reference PC training scope](headless-i13-training-capacity-scope.json)
records the approved exception for the four training repetitions the memory
check refused. Final qualification still requires current Desktop and server
training software and local provider protocol results. Keep the earlier real
training and Save reports with their original source. Record the unavailable
repetitions and their dependent measurements separately. RAG and Asset both
still require the original scored journey results on the same current source.
The generic aggregate continues to evaluate the original three-journey policy.

## Prepare the bounded training runs

Use the focused training portfolio checks to test admission, metrics,
file ownership and refusal paths without starting an app. The preparation
check builds the Desktop package and Managed browser app from the same
candidate. It records a digest for each build. The agent must review the
preparation receipt before requesting authority to run either app.
The build check prints the digest of the canonical preparation record. The
admission guard compares that output before an attempt can start.

The approved attempt set binds that receipt, both build outputs, and four
unique attempt IDs to the exact source. Run the two Desktop attempts before
the two Managed attempts. The Desktop test opens and focuses only its own
window. The Managed test uses a hidden browser and an isolated local database.
Each attempt keeps the existing Tiny input, model resource limits and a
690-second runner deadline. The runner records a timeout or missing original
process exit as unconfirmed. Only an accepted terminal result with verified
cleanup allows the next scheduled attempt. Preserve all earlier records.
If the source changes, use fresh reviewed Work records for the same focused
guard checks and the new build. Save any separately approved successor under
its own approval digest. The runner refuses a successor while an earlier
attempt lacks confirmed original closure.

A passed attempt verifies its saved original training task, progress, candidate
and separate Save approval. It also verifies the refusal before each approval,
the refusal after scope withdrawal, and cleanup. The preparation and focused
source checks do not supply a host outcome. The final review must still
check both independent attempts from each host and the required protocol evidence.

