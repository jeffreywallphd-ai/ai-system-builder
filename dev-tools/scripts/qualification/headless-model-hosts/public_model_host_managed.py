"""Managed-only finite admission; preparation is not a model execution grant."""
from __future__ import annotations
import hashlib
import importlib.util
import os
from pathlib import Path
import re


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    return module


desktop = load("closed_desktop_tiny_recheck", "public_model_host_recheck.py")
profile = load("managed_tiny_verification", "public_model_host_verification.py")
PREPARATION_AUTHORITY = "approved-headless-i7-task79-managed-test-preparation"
profile.AUTHORITY_REF = "user-approved-managed-tiny-workflow-20261129-r1"
profile.DIRECTORY = ".local-codex/headless-managed-model-verifications-20261129-r1"
profile.UNIT_ID = "headless-public-model-managed-unit"
profile.CHECK_PREFIX = "headless-public-model-managed-"
RUNNER = "dev-tools/scripts/qualification/headless-model-hosts/managed-owned-training-feature.ts"
# The inherited execution-envelope verifier has a legacy desktop lookup. This
# internal compatibility alias names the SAME fixed Managed wrapper; the stricter
# authorization decoder below rejects desktop as an actual host selection.
profile.RUNNERS = {"managed": RUNNER, "desktop": RUNNER}
profile.RETAINED = [*desktop.profile.RETAINED, "cd4cae9e02d6efb68165b54a025f35fd79ea2feb1a0e593a484960e1fd5ff43a"]
profile.RETAINED_BYTES = desktop.profile.RETAINED_BYTES + profile.initial.FRESH_BYTES
PAIRED = ".local-codex/headless-managed-model-database-outcomes"
PINS = {"grant": "7931eed491fda8ff26b4aea012ab172401666b1ee86551103dc1bc9e717ac1f3",
    "authorization": "5cf9a9e937a29f0ac9713694218c4ee872c416857f73cb053bae1dcfa45ff634",
    "marker": "4e24f1c06ea04f8b51b5e4fc419338333914b51622bbeab4387d968c0df80612",
    "result": "2a500b1f02ce0176088b332c2998393e23d29b26e9e03a631a3cbf0f839ea63a"}
REQUIRED = {profile.UNIT_ID, "headless-managed-owned-training-unit", "headless-managed-owned-training-types",
    "headless-public-model-recheck-unit", "headless-managed-model-persistence-unit", "headless-managed-model-persistence-types",
    "headless-public-model-host-inputs-unit", "headless-public-model-host-types", "headless-training-runtime-unit",
    "headless-training-runtime-types", "headless-training-io-retirement-unit", "headless-training-io-retirement-types"}
SOURCE_ONLY = REQUIRED | {"documentation", "control-plane", "agent-support", "architecture", "focused-tests",
    "headless-training-public-managed-unit", "headless-training-public-managed-ui", "headless-training-public-managed-types",
    "headless-training-public-desktop-unit", "headless-training-public-desktop-ui", "headless-training-public-desktop-types",
    "headless-training-public-desktop-mcp-types"}
PROOFS = [
    ("headless-managed-postgres-feature-actual-20261129-r1", "735ec8e93cee31419cd435b886c0495cc4fe708d48973bdb76e78242e01944d4",
     "a2ea14e272e6496d25a9f46aef875bd031bcf27a4d9c883d390e6955e13cf249"),
    ("headless-model-fixture-early-close-20261129-r1", "0a675b7b6d5afb58c7e18fdc86ab22e14d428eebe112b16f121746810fd3742f",
     "1a187660ad3dc3fdf8fb20ea86c33e84e99c338829dc88d2924ccfab8f0714b3")]
PRODUCT = {"modules/hosts/shared/composition/tests/headless-model-training-public-fixture.ts":
    "29e28f45560630cfecd744a533cf1ad7f716f93260b5bef75dcb14e84523f9d5",
    "dev-tools/scripts/qualification/headless-model-hosts/managed-training-postgres-fixture.ts":
    "339006d1f4aa842f52d95996cfde37751f11449d16e6dcf78ba3160b65709bd4"}
need, digest, read_record, plain = profile.need, profile.digest, profile.read_record, profile.plain
_prior, _fix, _execute = profile.prior_slots, profile.reviewed_fix, profile.execute


def checked_proof(work, receipt, review):
    need(work["status"] == "complete" and work["spec_digest"] == digest(work["spec"]) == receipt["spec_digest"]
        and receipt["qualification"] == "passed" and receipt["source_stable"] is True
        and digest({k: v for k, v in receipt.items() if k != "receipt_digest"}) == receipt["receipt_digest"]
        and work["completion"]["receipt_digest"] == receipt["receipt_digest"]
        and work["completion"]["review_digest"] == review["review_digest"]
        and review["disposition"] == "accepted" and review["receipt_digest"] == receipt["receipt_digest"]
        and review["source_digest"] == receipt["source_digest"] == work["completion"]["source_digest"]
        and review["invocation_id"] not in work["contributors"]
        and set(review["reviewed_criteria"]) == {row["id"] for row in work["spec"]["acceptance"]}
        and digest({k: v for k, v in review.items() if k != "review_digest"}) == review["review_digest"],
        "managed-model-trial.reviewed-proof")


def validate_authorization(value, grant, source, number):
    profile.validate_grant(grant); profile.slot(number)
    need(isinstance(value, dict) and set(value) == {"schema_version", "grant_digest", "attempt", "host", "source_digest",
        "guard_work_id", "trial_work_id", "fix_work_id"}, "managed-model-trial.authorization-schema")
    need(value["schema_version"] == "public-model-verification-authorization-v1" and value["grant_digest"] == digest(grant)
        and type(value["attempt"]) is int and value["attempt"] == number and value["host"] == "managed", "managed-model-trial.authorization")
    need(isinstance(source, str) and re.fullmatch(r"[a-f0-9]{64}", source) and value["source_digest"] == source,
        "managed-model-trial.source")
    for key, pattern in (("guard_work_id", r"headless-managed-model-verification-(?:preparation|readiness)-[a-z0-9-]{1,24}"),
        ("trial_work_id", r"headless-public-model-host-verification-managed-[a-z0-9-]{1,30}")):
        need(isinstance(value[key], str) and re.fullmatch(pattern, value[key]) is not None, "managed-model-trial.work-identity")
    need(value["fix_work_id"] is None if number == 1 else isinstance(value["fix_work_id"], str)
        and re.fullmatch(r"[a-z0-9][a-z0-9-]{1,79}", value["fix_work_id"]) is not None, "managed-model-trial.fix-reference")
    return value


def reviewed_guard(work, receipt, source, work_id):
    review = next(row for row in work["reviews"] if row["review_digest"] == work["completion"]["review_digest"])
    checked_proof(work, receipt, review)
    selected = {row["id"] for row in receipt["plan"]["selected"]}
    need(work["spec"]["work_id"] == work_id and work["spec"]["authority_ref"] == PREPARATION_AUTHORITY
        and {row["id"] for row in work["spec"]["acceptance"]} == profile.CRITERIA
        and receipt["source_digest"] == source and REQUIRED <= selected <= SOURCE_ONLY,
        "managed-model-trial.current-source-only-proof")


def retained_history(state):
    desktop.profile.retained_history(state)
    root = profile.ROOT; old = root / desktop.profile.DIRECTORY
    grant = desktop.profile.validate_grant(read_record(root, old / "grant.json"))
    values = {"grant": grant, **{key: read_record(root, old / "attempt-1" / filename) for key, filename in
        [("authorization", "authorization.json"), ("marker", "used.json"), ("result", "result.json")]}}
    need(all(digest(value) == PINS[key] for key, value in values.items()), "managed-model-trial.closed-desktop-history")
    work = state["work_items"]["headless-public-model-host-verification-recheck-20261129-r2"]
    receipt = next(row for row in work["receipts"] if row["receipt_digest"] == profile.RETAINED[-1])
    review = next(row for row in work["reviews"] if row["review_digest"] == work["completion"]["review_digest"])
    checked_proof(work, receipt, review)
    need(values["result"]["status"] == "passed" and values["result"]["source_stable"] is True
        and values["result"]["source_digest"] == receipt["source_digest"]
        and profile.initial.qualified_result(values["result"]["attempt"], True, values["result"]["observation"]),
        "managed-model-trial.closed-desktop-proof")


def paired_outcome(root, marker, expected_primary=None):
    key = digest(marker); row = read_record(root, root / PAIRED / (key + ".json"), 2048)
    need(set(row) == {"schema_version", "attempt_digest", "status", "databaseAcquired", "databaseStopped", "modelInvoked",
        "primary_record_id", "primary_digest", "modelQualityTested", "errorKind"}, "managed-model-trial.paired-schema")
    need(row["schema_version"] == "managed-model-database-outcome-v1" and row["attempt_digest"] == key
        and row["status"] in {"passed", "failed"} and row["modelQualityTested"] is False
        and all(row[name] is True for name in ("databaseAcquired", "databaseStopped", "modelInvoked"))
        and isinstance(row["primary_record_id"], str) and re.fullmatch(r"[a-f0-9]{32}", row["primary_record_id"])
        and row["errorKind"] == (None if row["status"] == "passed" else "Error"), "managed-model-trial.database-close")
    primary = profile.initial.observation(read_record(root, root / profile.initial.DIAGNOSTICS / (row["primary_record_id"] + ".json"), 2048))
    need(row["primary_digest"] == digest(primary) and (expected_primary is None or primary == expected_primary),
        "managed-model-trial.paired-primary")
    need((row["status"] == "passed") == (primary["status"] == "passed"), "managed-model-trial.paired-status")
    return row


def prior_slots(root, grant, number, current_source=None):
    _prior(root, grant, number, current_source)
    for previous in range(1, number):
        directory = root / profile.slot(previous)
        marker = read_record(root, directory / "used.json"); result = read_record(root, directory / "result.json")
        paired_outcome(root, marker, result["observation"])


def reviewed_fix(state, manager, authorization, source, number, grant=None):
    for identity, receipt_id, review_id in PROOFS:
        work = state["work_items"][identity]
        checked_proof(work, next(row for row in work["receipts"] if row["receipt_digest"] == receipt_id),
            next(row for row in work["reviews"] if row["review_digest"] == review_id))
    for name, expected in PRODUCT.items():
        with plain(profile.ROOT, profile.ROOT / name, False).open("rb") as stream: raw = stream.read(512 * 1024 + 1)
        need(len(raw) <= 512 * 1024 and hashlib.sha256(raw).hexdigest() == expected, "managed-model-trial.original-fix-code")
    _fix(state, manager, authorization, source, number, grant)
    if number > 1:
        receipt = manager.current_receipt(state["work_items"][authorization["fix_work_id"]])
        need(any(desktop.product_path(name) for name in receipt["plan"].get("changed_paths", [])), "managed-model-trial.causal-fix")


def execute(root, check):
    need(check["id"].startswith(profile.CHECK_PREFIX), "managed-model-trial.execution")
    need(check["argv"] == ["node", "--import", "tsx", RUNNER] and check["timeout"] == 690,
        "managed-model-trial.fixed-command")
    number = int(check["id"][len(profile.CHECK_PREFIX):]); profile.slot(number)
    marker = read_record(root, root / profile.slot(number) / "used.json")
    old = os.environ.get("ASB_MANAGED_MODEL_TRIAL_MARKER"); os.environ["ASB_MANAGED_MODEL_TRIAL_MARKER"] = digest(marker)
    try: attempt = _execute(root, check)
    finally:
        if old is None: os.environ.pop("ASB_MANAGED_MODEL_TRIAL_MARKER", None)
        else: os.environ["ASB_MANAGED_MODEL_TRIAL_MARKER"] = old
    # Absence/uncertainty leaves the consumed attempt unconfirmed, never passed
    # or rearmed. A failed model needs original model AND database closure.
    paired_outcome(root, marker)
    return attempt


profile.validate_authorization = validate_authorization
profile.reviewed_guard = reviewed_guard
profile.retained_history = retained_history
profile.prior_slots = prior_slots
profile.reviewed_fix = reviewed_fix
profile.execute = execute
profile.preserved_slot_one = lambda *_: False

if __name__ == "__main__": raise SystemExit(profile.main())
