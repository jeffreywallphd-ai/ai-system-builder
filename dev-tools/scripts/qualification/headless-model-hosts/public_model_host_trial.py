"""Initial public Desktop qualification; never reuse a historical training slot."""
from __future__ import annotations
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import sys

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane.candidate import snapshot
from control_plane.common import digest, now
from control_plane.execution import execute
from control_plane.records import Records
from control_plane.work import Work

_spec = importlib.util.spec_from_file_location("retained_internal_training_records",
    ROOT / "dev-tools/scripts/qualification/headless-training/fresh_training_trial.py")
_previous = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_previous)
plain, read_record, durable_new = _previous.plain, _previous.read_record, _previous.durable_new

GUARD_WORK = "headless-public-model-host-trial-admission-20261128-r1"
TRIAL_WORK = "headless-public-model-host-desktop-qualification-20261128-r1"
AUTHORITY_REF = "approved-headless-i7-task79-original-public-model-workflows-no-quality-tests"
DIRECTORY = ".local-codex/headless-public-model-host-desktop-20261128-r1"
DIAGNOSTICS = ".local-codex/headless-public-model-host-feature"
RUNNER = "dev-tools/scripts/qualification/headless-model-hosts/desktop-public-training-feature.ts"
CHECK_ID = "headless-public-model-host-desktop"
UNIT_ID = "headless-public-model-host-trial-unit"
LIMITS = {"process_memory_bytes": 2 * 1024**3, "maximum_job_memory_bytes": 4 * 1024**3,
    "maximum_duration_ms": 690000, "task_duration_seconds": 600,
    "model_copy_bytes": 8 * 1024**2, "output_bytes": 8 * 1024**2}
RETAINED_BYTES = len(_previous.PRIOR) * _previous.RETAINED_DECLARATION
FRESH_BYTES = 32 * 1024**2
MINIMUM_FREE = 128 * 1024**2
STAGES = frozenset({"admission", "input-check", "fixture", "root", "pair", "review", "training-approval", "training-start",
    "training", "candidate", "save", "save-approval", "save-start", "saved-record", "shutdown", "complete"})


class AdmissionError(ValueError):
    pass


def need(value, code):
    if value is not True:
        raise AdmissionError(code)


def platform_supported():
    return os.name == "nt"


def validate_authorization(value, source):
    need(isinstance(value, dict) and set(value) == {"schema_version", "authority_ref", "source_digest", "guard_work_id",
        "attempts", "nonce", "limits", "retained_receipts"}, "public-model-trial.schema")
    need(value["schema_version"] == "public-model-host-authorization-v1" and value["authority_ref"] == AUTHORITY_REF and
        value["guard_work_id"] == GUARD_WORK and type(value["attempts"]) is int and value["attempts"] == 1,
        "public-model-trial.authority")
    need(isinstance(source, str) and re.fullmatch(r"[a-f0-9]{64}", source) is not None and value["source_digest"] == source,
        "public-model-trial.source")
    need(isinstance(value["nonce"], str) and re.fullmatch(r"[a-f0-9]{32}", value["nonce"]) is not None,
        "public-model-trial.nonce")
    need(value["limits"] == LIMITS and all(type(n) is int for n in value["limits"].values()) and
        value["retained_receipts"] == _previous.PRIOR, "public-model-trial.limits-or-history")
    return value


def reviewed_guard(guard, receipt, source):
    need(guard["status"] == "complete" and guard["spec"]["work_id"] == GUARD_WORK and receipt["qualification"] == "passed" and
        receipt["source_digest"] == source and guard["completion"]["receipt_digest"] == receipt["receipt_digest"],
        "public-model-trial.guard")
    review = next((r for r in guard["reviews"] if r["review_digest"] == guard["completion"]["review_digest"]), None)
    need(review is not None and review["disposition"] == "accepted" and review["source_digest"] == source and
        review["receipt_digest"] == receipt["receipt_digest"] and review["invocation_id"] not in guard["contributors"] and
        review["review_digest"] == digest({k: v for k, v in review.items() if k != "review_digest"}),
        "public-model-trial.review")
    selected = {row["id"] for row in receipt["plan"]["selected"]}
    need(UNIT_ID in selected and CHECK_ID not in selected, "public-model-trial.guard-scope")


def consume(root, authorization, source, free_bytes):
    validate_authorization(authorization, source)
    need(type(free_bytes) is int and free_bytes >= MINIMUM_FREE + RETAINED_BYTES + FRESH_BYTES,
        "public-model-trial.headroom")
    marker = {"schema_version": "public-model-host-consumed-v1", "at": now(), "authorization_digest": digest(authorization),
        "source_digest": source, "nonce": authorization["nonce"], "retained_logical_bytes": RETAINED_BYTES,
        "new_logical_reservation_bytes": FRESH_BYTES, "prior_released_bytes": 0,
        "prior_retirement": "unconfirmed", "physical_quota_asserted": False}
    durable_new(root, root / DIRECTORY / "used.json", marker)
    return marker


def observation(value):
    need(isinstance(value, dict) and set(value) == {"schema_version", "status", "stage", "observations", "progressObservations",
        "originalShutdownConfirmed", "freshFixtureRemoved", "errorKind", "publicCode", "modelQualityTested"},
        "public-model-trial.observation-schema")
    need(value["schema_version"] == "public-model-host-observation-v1" and isinstance(value["status"], str) and value["status"] in {"passed", "failed"} and
        isinstance(value["stage"], str) and value["stage"] in STAGES and value["modelQualityTested"] is False, "public-model-trial.observation-state")
    need(type(value["observations"]) is int and 0 <= value["observations"] <= 10000 and
        type(value["progressObservations"]) is int and 0 <= value["progressObservations"] <= value["observations"],
        "public-model-trial.observation-counts")
    need(all(type(value[key]) is bool for key in ("originalShutdownConfirmed", "freshFixtureRemoved")) and
        (value["errorKind"] is None or isinstance(value["errorKind"], str) and value["errorKind"] in {"Error", "AssertionError", "TypeError", "RangeError"}) and
        (value["publicCode"] is None or isinstance(value["publicCode"], str) and
            re.fullmatch(r"headless\.[a-z-]{1,64}", value["publicCode"]) is not None), "public-model-trial.observation-facts")
    return value


def new_observation(root, before):
    directory = plain(root, root / DIAGNOSTICS, True)
    names = {p.name for p in directory.iterdir()}
    need(len(names) <= 64 and len(names - before) == 1, "public-model-trial.observation-count")
    name = (names - before).pop()
    need(re.fullmatch(r"[a-f0-9]{32}\.json", name) is not None, "public-model-trial.observation-name")
    return observation(read_record(root, directory / name, 2048))


def qualified_result(attempt, stable, facts):
    return stable is True and attempt["status"] == "passed" and facts is not None and facts["status"] == "passed" and \
        facts["stage"] == "complete" and facts["errorKind"] is None and facts["publicCode"] is None and \
        facts["originalShutdownConfirmed"] is True and facts["freshFixtureRemoved"] is True and facts["modelQualityTested"] is False


def main():
    try:
        need(platform_supported() and len(sys.argv) == 1, "public-model-trial.platform-or-arguments")
        root = ROOT
        directory = plain(root, root / DIRECTORY, True)
        source = snapshot(root)["source_digest"]
        authority = validate_authorization(read_record(root, directory / "authorization.json"), source)
        state = Records(root).load()
        guard = state["work_items"][GUARD_WORK]
        reviewed_guard(guard, Work(root).current_receipt(guard), source)
        _previous.validate_prior_receipts(state)
        trial = state["work_items"][TRIAL_WORK]
        need(trial["status"] != "complete" and bool(trial.get("claim")) and
            any(t["task_id"] == "qualify-model-workflows-on-hosts" and t["coverage"] == "partial-support" for t in trial["spec"]["task_targets"]),
            "public-model-trial.task-owner")
        current, plan = Work(root).context(trial)
        need(current["source_digest"] == source and CHECK_ID in {row["id"] for row in plan["selected"]}, "public-model-trial.task-source")
        for name, directory_input in (("ASB_HEADLESS_TRAINING_TEST_PYTHON", False), ("ASB_HEADLESS_TRAINING_TEST_INPUT", True)):
            raw = os.environ.get(name)
            need(bool(raw) and len(raw) <= 2048 and Path(raw).is_absolute(), "public-model-trial.settings")
            need(Path(raw).is_dir() if directory_input else Path(raw).is_file(), "public-model-trial.settings")
        before = set()
        if (root / DIAGNOSTICS).exists():
            before = {p.name for p in plain(root, root / DIAGNOSTICS, True).iterdir()}
        need(len(before) < 64, "public-model-trial.observation-capacity")
        marker = consume(root, authority, source, shutil.disk_usage(root).free)
        # The original product worker retains its native memory/process/time Job.
        # The outer controller additionally bounds command lifetime and output.
        old = os.environ.get("ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION")
        os.environ["ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION"] = "1"
        try:
            attempt = execute(root, {"id": CHECK_ID, "argv": ["node", "--import", "tsx", RUNNER], "timeout": 690})
        finally:
            if old is None: os.environ.pop("ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION", None)
            else: os.environ["ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION"] = old
        stable = snapshot(root)["source_digest"] == source
        facts = None
        try: facts = new_observation(root, before)
        except Exception: pass  # Missing/malformed/partial evidence remains unknown.
        result = {"schema_version": "public-model-host-result-v1", "at": now(), "source_digest": source,
            "consumed_digest": digest(marker), "attempt": attempt, "source_stable": stable, "observation": facts,
            "prior_retirement": "unconfirmed", "prior_released_bytes": 0, "model_quality_tested": False,
            "status": "passed" if qualified_result(attempt, stable, facts) else "failed"}
        durable_new(root, directory / "result.json", result)
        print(json.dumps(result))
        return 0 if result["status"] == "passed" else 1
    except Exception as error:
        code = str(error) if isinstance(error, AdmissionError) else "public-model-trial.unavailable"
        print(json.dumps({"status": "denied-or-unconfirmed", "code": code, "model_quality_tested": False}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
