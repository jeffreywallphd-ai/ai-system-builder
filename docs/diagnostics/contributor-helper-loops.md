> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Contributor helper loops

Background work must not open terminal windows or steal typing focus. Python
helpers use the shared Windows visibility options, including hidden startup
information for nested launchers; Node children use `windowsHide: true`. Keep
the original command, streams, exit status, process groups and shutdown limits.

For governed AI-assisted work, use the integrated
`docs/diagnostics/ai-development-control-plane.md` entry. Its bounded CLI owns
outcomes, claims, executed verification, review, recovery and the JSON review
site. The helpers below remain useful lower-level operations.

The portable helpers in `dev-tools/helpers/` group recurring repository work
into bounded processes. They are intended to reduce repeated approval prompts
without weakening the approval boundary or creating a general command runner.

These helpers are contributor infrastructure, not user-invoked agent skills.
Portable agent workflows live under `skills/`; see
`implementation-roadmap-skill.md`. Keep the roadmap state/report engine with
that skill, while generic snapshots, checks, and patch transport remain in
`dev-tools/helpers/`.

## Python test collection

If every affected path is a current source-owned, recognized non-AI executable
test file, the focused helper runs those complete files without collecting
unrelated siblings. It uses one fresh source snapshot and the existing runners
and limits. Mixed production, helper, configuration, documentation, unknown or
missing paths retain owner expansion. Markdown is not presumed inert. This
narrowing changes no registered feature check or final roadmap suite; an empty
collection, failure or timeout still cannot pass.
JavaScript and TypeScript filenames must end in `.test` followed by their script
extension. A name such as `shared.test.fixture.ts` retains owner expansion.

The fixed `collector-support` profile runs complete collector, packing, isolated
runner, environment, Work/receipt/review, deterministic coding/regression,
failure-diagnostic and checkpoint-copy modules. It uses the existing two-worker
runner, source/manifest validation, cleanup and output controls, with a 570-second
inner limit inside its 600-second check. It performs no model accuracy test.
Its new `collector-support-unit` check appears in the actual saved check plan.
Use the exact ten-file `COLLECTOR_SUPPORT_SCOPE` and explicitly request either
that check or both existing `controller-environment-unit` and
`scoped-roadmaps-view` checks. The latter supports bootstrapping the new check.
All scope and support files must be fresh, regular and contained. Unrelated
catalog code must match the pinned baseline after removing only the three marked
collector additions. Partial, duplicate, shared-only, unknown, mixed, missing or
nonregular scope/support retains full controller coverage. Explicit
`control-plane` or `focused-tests` also retains its original command. Requested
review-site checks are preserved. This is component qualification only; earlier
failed or unfinished full runs remain failed evidence for final qualification.

The controller's packing cohort retains portable and consumer storage tests
through local TestCase subclasses. A census checks every original class, method
and setup/cleanup function. These local case IDs satisfy the existing strict
module-ownership guard; they do not add distinct behavior coverage or permit
foreign sources in the runner.

The focused helper keeps standalone class-based `unittest` discovery. Class-based
files with relative imports run as their exact qualified module from the repository
root, preserving namespace packages and parent/sibling imports. Invalid module
paths fail explicitly. Both modes execute the whole selected file and retain
failure exit codes. The helper uses pytest for files with top-level test functions.
This includes fixture-based files that do
not import pytest themselves. The constrained-JSON and Context AI tests require
the explicit AI suite. The model-training task matrix requires its separate
`dev-tools/scripts/testing/run-model-training-e2e.mjs` entry point and authorized
model assets. All three files are excluded from generic focused checks and
non-AI profiles. These exclusions are not test passes. An empty collection or
failed test remains a failed check.

The complete collector/catalog/test change scope runs its full related collector,
training-worker, public-host-profile and runtime-controller regression modules.
Missing core or required files, unknown or mixed changes, and an explicit generic
test request keep the full control-plane fallback. Timeouts and model opt-ins do
not change. This routing is feature verification, not runtime or roadmap closure.

Install the developer test tools explicitly in the Python environment selected
for verification. Use `dev-tools/helpers/requirements-tests.txt`: pytest and its
complete conditional dependency set are pinned to reviewed original PyPI
universal wheels with SHA-256 hashes. The lock requires wheels and hashes; pip
must refuse a missing wheel or hash mismatch. These are contributor tools, not
worker or application runtime dependencies. The helper never installs packages.

For example, create an ignored virtual environment with
`python -m venv .local-codex/verification-python`, then use that environment's
Python to run `-m pip install -r dev-tools/helpers/requirements-tests.txt`.
Use the same Python for the control-plane CLI. Dependency downloads still need
the existing authorization and network controls; setup grants no extra authority.

Pytest execution uses one fixed file path after `--`, a neutral tracked config,
no conftest discovery, no cache provider and no automatic third-party plugins.
The helper removes inherited `PYTEST_*` controls and sets plugin autoload off.
It checks every applicable locked tool version before execution. Missing or
different versions fail with setup guidance. AST inspection selects the runner
without executing the test during planning. Syntax errors remain failures.
The helper refuses optimized Python and removes `PYTHONOPTIMIZE` from every
test child so plain assertions cannot be erased.
Ordinary test code still runs with the contributor's authority. This isolation
does not sandbox tests or qualify model accuracy, native offload or a roadmap.

Profile planning validates its fixed test paths and builds commands from one
full source snapshot for that call. Separate profile or direct planning calls
still take fresh snapshots; there is no persistent source cache or caller-supplied
source map. Command selection and controlled-AI exclusions are unchanged.

For the exact review-site profile, the helper sets the child PYTHON value to its
own selected interpreter. The fixed Node guard therefore runs the controller
tests with the same installed test tools, even if PYTHON is missing or names
another interpreter. Other profiles keep their existing environment behavior.
The caller environment and the existing test and catalog time limits stay intact.

The non-browser suite stages most Node tests as JavaScript. Its fixed
source-fixture list runs separately from the original paths so those tests can
read the real HTML, stylesheet, and host files beside their modules. Discovery,
suite selection, Vitest ownership and process isolation are the same in both
groups. The single suite report counts both groups and retains failures from either.

## Local configuration

Copy `dev-tools/helpers/helpers.example.json` to an ignored location such as
`.local-codex/helpers.json`. Keep executable paths and other machine-specific
values only in that ignored copy. All repository paths are relative to the
selected repository and are rejected if they escape it.

The configuration has three independent sections:

- `nativeApplyPatch`: optional Codex executable path. The command-line option,
  `CODEX_NATIVE_EXECUTABLE`, PATH, and installed-app discovery are also
  supported.
- `repositorySnapshot`: repository, recent commit count, and ignored paths to
  verify.
- `repositoryChecks`: formatting paths, focused tests, and enable/disable
  flags for Electron provisioning, documentation, architecture, deployment,
  agent support, and the full non-browser suite.

Command-line arguments override configuration. Review `--help` for all
options.

When selected, `--install-electron` runs the fixed official
`node node_modules/electron/install.js` command before focused tests. Dependency
resolution remains script-free. Electron 42 removes the old postinstall hook, so
`npm rebuild electron` cannot provision a missing binary; do not rely on an
implicit download during the first test import. The explicit installer retains
the pinned package's bundled checksum verification and existing approval boundary.

## Safe usage

```text
python dev-tools/helpers/repo_snapshot.py --config .local-codex/helpers.json --plan
python dev-tools/helpers/repo_snapshot.py --config .local-codex/helpers.json

python dev-tools/helpers/run_repository_checks.py --config .local-codex/helpers.json --plan
python dev-tools/helpers/run_repository_checks.py --config .local-codex/helpers.json

python dev-tools/helpers/native_apply_patch.py --config .local-codex/helpers.json --patch-file reviewed.patch --dry-run
python dev-tools/helpers/native_apply_patch.py --config .local-codex/helpers.json --patch-file reviewed.patch
```

The snapshot loop is read-only. The verification loop uses a fixed allowlist and
stops on the first failed gate. The patch helper accepts only framed UTF-8
patches and invokes only Codex native apply-patch mode.

These helpers do not authorize an action, bypass the sandbox, remove the initial
elevation request, install credentials, change Git history, or perform cleanup.
Do not persistently approve a mutable local wrapper as though it were an
immutable executable.

## Maintenance and extension

Configured verification paths cross the fixed-tool argument boundary. Planning
rejects option-like paths after normalization, absolute/drive-relative paths and
unsupported Node test targets before any tool executes. Node and Prettier receive
an explicit `--` option terminator before positional paths; containment remains
mandatory. Negative fixtures are inert and exercise planning only. Repository
test code still executes with the contributor's existing authority.
Prettier runs through the fixed installed Node CLI rather than a Windows command
script, so filename metacharacters remain literal arguments. Missing local
Prettier fails normally; the helper never fetches an implicit package.

When the same secure action causes repeated approvals or duplicated orchestration,
first determine whether it fits an existing bounded loop. Improve that loop when
possible. Add a new loop only when the operations share a clear authorization,
have stable scope, can validate all paths and inputs, and can expose a plan or
dry-run before execution.

Loop changes must include:

- portable configuration with no committed contributor, checkout, credential,
  or executable-version details;
- fail-fast behavior or explicit collection semantics appropriate to the loop;
- positive behavior and configuration tests;
- negative tests for path escape, malformed input, and arbitrary command
  injection where applicable;
- updates to this document, the helper README, and `AGENTS.md`.

Do not combine destructive cleanup, Git-history mutation, credential handling,
production changes, or unrelated external mutations merely to reduce prompts.
