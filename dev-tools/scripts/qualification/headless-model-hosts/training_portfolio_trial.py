"""Fixed-current-candidate Tiny training portfolio admission and reporting."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys

import public_model_host_trial as base
from control_plane.work import owned
from control_plane.storage import confined_path, exclusive_lock


ROOT = base.ROOT
DIRECTORY = ".local-codex/headless-training-portfolio-trials"
AUTHORITY_REF = "approved-i13-current-tiny-training-portfolio"
PREPARATION_AUTHORITY = "approved-headless-takeover-increment-13-bounded-tiny-training-test-preparation"
GUARD_WORK = "headless-i13-training-portfolio-trial-guard"
UNIT_CHECK = "headless-training-portfolio-trial-unit"
GUARD_CHECKS = {UNIT_CHECK, "headless-training-portfolio-trial-node", "headless-training-portfolio-trial-types"}
PREPARE_WORK = "headless-i13-training-portfolio-packages"
PREPARE_CHECK = "headless-training-portfolio-current-packages"
TASK_ID = "training-portfolio-journey"
DEADLINE_SECONDS = 690
HOST_COMMANDS = {
    "desktop": ("node", "node_modules/@playwright/test/cli.js", "test", "--config",
                "dev-tools/config/playwright.training-portfolio.config.ts", "--project", "packaged-desktop"),
    "managed": ("node", "--import", "tsx",
                "dev-tools/scripts/qualification/visual-composer/managed-owned-training-portfolio.ts"),
}
_hex = re.compile(r"[0-9a-f]{64}\Z")
_run = re.compile(r"[0-9a-f]{32}\Z")
_source = re.compile(r"source\.[0-9a-f]{64}\Z")
_HOST_ENV = frozenset({"SYSTEMROOT", "WINDIR", "COMSPEC", "PATH", "PATHEXT", "USERPROFILE", "LOCALAPPDATA",
    "APPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROCESSOR_ARCHITECTURE", "PROCESSOR_ARCHITEW6432",
    "ASB_HEADLESS_TRAINING_TEST_PYTHON", "ASB_HEADLESS_TRAINING_TEST_INPUT"})


def require(condition, code):
    base.need(condition, "training-portfolio." + code)


def hex_value(value, pattern=_hex):
    return type(value) is str and pattern.fullmatch(value) is not None


def read_grant(grant, expected_digest):
    require(type(grant) is dict and set(grant) == {"schema_version", "authority_ref", "source_digest",
        "source_revision", "package_digest", "managed_browser_digest", "preparation_receipt_digest", "preparation_id",
        "campaign_id", "guard_work_id", "guard_receipt_digest", "preparation_work_id", "limits", "attempts"},
        "approval-schema")
    require(hex_value(expected_digest) and base.digest(grant) == expected_digest, "approval-digest")
    require(grant["schema_version"] == "headless-training-portfolio-authorization-v2" and
        grant["authority_ref"] == AUTHORITY_REF, "approval-authority")
    require(hex_value(grant["source_digest"]) and hex_value(grant["source_revision"], _source)
        and all(hex_value(grant[key]) for key in ("package_digest", "managed_browser_digest", "preparation_receipt_digest",
            "guard_receipt_digest")),
        "approval-source")
    require(hex_value(grant["preparation_id"], _run), "approval-preparation")
    campaign = grant["campaign_id"]
    require(hex_value(campaign, _run), "approval-campaign")
    for field, prefix in (("guard_work_id", GUARD_WORK), ("preparation_work_id", PREPARE_WORK)):
        require(grant[field] in (prefix, f"{prefix}-{campaign}"), "approval-work-role")
    require(grant["limits"] == base.LIMITS and all(type(value) is int for value in grant["limits"].values()),
        "approval-limits")
    attempts = grant["attempts"]
    require(type(attempts) is list and len(attempts) == 4, "approval-attempts")
    prior = set()
    for position, entry in enumerate(attempts):
        host = "desktop" if position < 2 else "managed"
        require(type(entry) is dict and set(entry) == {"id", "host", "focus_allowed", "work_id"}
            and hex_value(entry["id"], _run) and entry["id"] not in prior and entry["host"] == host
            and entry["focus_allowed"] is (host == "desktop") and
            entry["work_id"] == f"headless-i13-training-portfolio-{host}-{position % 2 + 1}-{campaign}", "approval-attempt")
        prior.add(entry["id"])
    return grant


def marker_for(grant, attempt):
    return {
        "schema_version": "headless-training-portfolio-consumed-v2",
        "host": attempt["host"],
        "run_id": attempt["id"],
        "source_revision": grant["source_revision"],
        "control_plane_source_digest": grant["source_digest"],
        "focus_allowed": attempt["focus_allowed"],
        "package_digest": grant["package_digest"],
        "managed_browser_digest": grant["managed_browser_digest"],
        "campaign_id": grant["campaign_id"],
        "approval_digest": base.digest(grant),
    }


def child_environment(environment, attempt_id, marker_sha256):
    require(hex_value(attempt_id, _run) and hex_value(marker_sha256), "child-admission")
    result = {key: value for key, value in environment.items() if key.upper() in _HOST_ENV}
    result.update({"AISB_HEADLESS_TRAINING_PORTFOLIO_ATTEMPT": attempt_id,
        "AISB_HEADLESS_TRAINING_PORTFOLIO_MARKER_SHA256": marker_sha256, "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD": "1",
        "ELECTRON_SKIP_BINARY_DOWNLOAD": "1", "TSX_DISABLE_CACHE": "1", "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1",
        "HF_DATASETS_OFFLINE": "1", "PIP_NO_INDEX": "1", "DO_NOT_TRACK": "1"})
    return result


def marker_bytes(marker):
    return (json.dumps(marker, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def checked_outcome(value, grant, attempt):
    require(type(value) is dict, "outcome-schema")
    closure = {"candidate_read_withdrawn", "original_runtime_closed", "original_host_closed",
        "original_client_closed", "fresh_profile_removed"}
    require(set(value) == closure | {"schema_version", "host", "run_id", "source_revision", "status",
        "observation", "peak_host_mib", "training_progress_observations", "preapproval_denials",
        "managed_browser_closed", "managed_database_stopped", "model_quality_tested"}, "outcome-schema")
    require(value["schema_version"] == "headless-training-portfolio-outcome-v1" and value["status"] == "passed"
        and value["host"] == attempt["host"] and value["run_id"] == attempt["id"]
        and value["source_revision"] == grant["source_revision"], "outcome-identity")
    require(all(value[key] is True for key in closure) and value["model_quality_tested"] is False, "outcome-closure")
    expected = True if attempt["host"] == "managed" else None
    require(value["managed_browser_closed"] is expected and value["managed_database_stopped"] is expected, "outcome-host")
    metrics = value["observation"]
    require(type(metrics) is dict and set(metrics) == {"elapsedMs", "actionCalls", "statusPolls"}, "outcome-metrics")
    require(all(type(x) is int for x in [*metrics.values(), value["training_progress_observations"],
        value["preapproval_denials"], value["peak_host_mib"]]), "outcome-numeric")
    require(0 < metrics["elapsedMs"] <= DEADLINE_SECONDS * 1000 and 0 < metrics["actionCalls"] <= 96
        and 0 < value["training_progress_observations"] <= metrics["statusPolls"] <= 240
        and value["preapproval_denials"] == 2 and value["peak_host_mib"] > 0, "outcome-bounds")
    return value


def task_scope(work, authority):
    spec = work["spec"]
    return (spec["authority_ref"] == authority and spec["roadmap"] == {
        "state_path": ".implementation-roadmaps/headless-skills-ui-takeover/state.json",
        "increment_id": "workspace-controls-and-product-qualification"}
        and any(target["task_id"] == TASK_ID and target["coverage"] == "partial-support" for target in spec["task_targets"]))


def reviewed_work(guard, receipt, source, work_id, receipt_digest, required_checks):
    require(guard["status"] == "complete" and guard["spec"]["work_id"] == work_id
        and guard["completion"]["receipt_digest"] == receipt["receipt_digest"] == receipt_digest
        and receipt["source_digest"] == source and receipt["qualification"] == "passed" and receipt["source_stable"] is True
        and task_scope(guard, PREPARATION_AUTHORITY), "guard-not-current")
    review = next((row for row in guard["reviews"] if row["review_digest"] == guard["completion"]["review_digest"]), None)
    require(review is not None and review["disposition"] == "accepted" and review["source_digest"] == source
        and review["receipt_digest"] == receipt["receipt_digest"] and review["invocation_id"] not in guard["contributors"]
        and set(review["reviewed_criteria"]) == {item["id"] for item in guard["spec"]["acceptance"]}
        and base.digest({key: value for key, value in review.items() if key != "review_digest"}) == review["review_digest"],
        "guard-review")
    selected = {row["id"] for row in receipt["plan"]["selected"]}
    local = GUARD_CHECKS | {"architecture", "documentation", "agent-support", "control-plane"}
    require(required_checks <= selected <= (local if required_checks == GUARD_CHECKS else {PREPARE_CHECK}), "guard-scope")


def check_preparation(grant, manager, state, directory):
    identity = grant["preparation_work_id"]
    work = state["work_items"][identity]
    receipt = manager.current_receipt(work)
    reviewed_work(work, receipt, grant["source_digest"], identity, grant["preparation_receipt_digest"], {PREPARE_CHECK})
    identity = base.read_record(ROOT, directory / ("prepared-" + grant["preparation_id"]) / "prepared.json", 4096)
    require(identity == {"schema_version": "headless-training-portfolio-preparation-v1",
        **{key: grant[key] for key in ("source_digest", "source_revision", "preparation_id", "package_digest", "managed_browser_digest")}},
        "package-build-source")
    prepare = next(value for value in receipt["attempts"] if value["check_id"] == PREPARE_CHECK)
    expected_stdout = (base.digest(identity) + "\n").encode("ascii")
    require(prepare["status"] == "passed" and prepare["output"]["stdout"] == {
        "sha256": hashlib.sha256(expected_stdout).hexdigest(), "bytes": len(expected_stdout), "truncated": False},
        "package-build-output")


def read_run_proof(slot, grant, attempt, consumed):
    path = ROOT / "artifacts/qualification/visual-composer/runs" / attempt["id"]
    fields = {"host": attempt["host"], "run_id": attempt["id"], "source_revision": grant["source_revision"]}
    child = base.read_record(ROOT, slot / "child-started.json", 4096)
    require(child == {"schema_version": "headless-training-portfolio-child-v1",
        "marker_sha256": hashlib.sha256(marker_bytes(consumed)).hexdigest(), **fields}, "child-record")
    start = base.read_record(ROOT, path / (attempt["host"] + "-training-portfolio-started.json"), 4096)
    require(start == {"schema_version": "headless-training-portfolio-start-v1", **fields}, "host-start-record")
    return path / (attempt["host"] + "-training-portfolio-outcome.json")


def result_for(slot, grant, attempt, consumed, execution):
    report = None
    try:
        report = base.read_record(ROOT, read_run_proof(slot, grant, attempt, consumed))
        facts = checked_outcome(report, grant, attempt)
    except (OSError, ValueError, TypeError, KeyError):
        facts = None
    stable = base.snapshot(ROOT)["source_digest"] == grant["source_digest"]
    result = {
        "schema_version": "headless-training-portfolio-result-v1", "at": base.now(), "run_id": attempt["id"],
        "host": attempt["host"], "source_stable": stable, "source_digest": grant["source_digest"],
        "consumed_digest": base.digest(consumed), "attempt_status": execution["status"],
        "duration_ms": execution.get("duration_ms"), "original_result_digest": base.digest(report) if report is not None else None,
        "failure_stage": (report["failureStage"] if type(report) is dict and type(report.get("failureStage")) is str
                          and report["failureStage"] in base.STAGES else None),
        "model_quality_tested": False,
        "status": "passed" if execution["status"] == "passed" and facts and stable else "unconfirmed",
    }
    base.durable_new(ROOT, slot / "terminal.json", result)
    return result


def verify_prior_attempt(slot, grant, attempt, marker):
    result = base.read_record(ROOT, slot / "terminal.json", 4096)
    require(marker == marker_for(grant, attempt) and result["consumed_digest"] == base.digest(marker)
        and result["schema_version"] == "headless-training-portfolio-result-v1" and result["run_id"] == attempt["id"]
        and result["host"] == attempt["host"] and result["source_digest"] == grant["source_digest"]
        and result["source_stable"] is True and result["attempt_status"] == "passed" and result["status"] == "passed", "prior-attempt")
    outcome = read_run_proof(slot, grant, attempt, marker)
    report = checked_outcome(base.read_record(ROOT, outcome), grant, attempt)
    require(base.digest(report) == result["original_result_digest"], "prior-outcome-drift")


def prior_attempts_closed(directory, grant, attempt):
    for previous in grant["attempts"]:
        if previous == attempt:
            return
        slot = directory / previous["id"]
        marker = base.read_record(ROOT, slot / "consumed.json", 4096)
        verify_prior_attempt(slot, grant, previous, marker)
    require(False, "attempt-unavailable")


def approval_file(directory, digest):
    require(hex_value(digest), "approval-digest")
    return directory / "approvals" / (digest + ".json")


def other_campaigns_closed(directory, grant, selected):
    seen = 0
    current = {attempt["id"]: (index, attempt) for index, attempt in enumerate(grant["attempts"])}
    position = current[selected["id"]][0]
    for path in directory.iterdir():
        seen += 1
        require(seen <= 160, "prior-inventory-bound")
        if not hex_value(path.name, _run):
            continue
        base.plain(ROOT, path, True)
        try:
            marker = base.read_record(ROOT, path / "consumed.json", 4096)
        except FileNotFoundError:
            continue
        if path.name in current:
            index, attempt = current[path.name]
            require(index < position and marker == marker_for(grant, attempt), "attempt-id-already-consumed")
            # The scheduled pass checks this predecessor in full below.
            continue
        approval_digest = marker.get("approval_digest")
        previous = read_grant(base.read_record(ROOT, approval_file(directory, approval_digest)), approval_digest)
        attempt = next((row for row in previous["attempts"] if row["id"] == path.name), None)
        require(attempt is not None and previous["campaign_id"] != grant["campaign_id"], "prior-campaign")
        verify_prior_attempt(path, previous, attempt, marker)


def run(root, attempt_id, expected_grant_digest, expected_host):
    require(base.platform_supported() and hex_value(attempt_id, _run), "platform-or-attempt")
    directory = base.plain(root, root / DIRECTORY, True)
    lock = confined_path(root, DIRECTORY + "/active.lock")
    try:
        require(base.plain(root, lock, False).lstat().st_nlink == 1, "active-lock")
    except FileNotFoundError:
        pass
    with exclusive_lock(lock):
        return run_owned(root, directory, attempt_id, expected_grant_digest, expected_host)


def run_owned(root, directory, attempt_id, expected_grant_digest, expected_host):
    grant = read_grant(base.read_record(root, approval_file(directory, expected_grant_digest)), expected_grant_digest)
    current = base.snapshot(root)["source_digest"]
    require(current == grant["source_digest"], "source-drift")
    attempt = next((value for value in grant["attempts"] if value["id"] == attempt_id), None)
    require(attempt is not None and attempt["host"] == expected_host, "attempt-unavailable")
    manager, state = base.Work(root), base.Records(root).load()
    guard_id = grant["guard_work_id"]
    guard = state["work_items"][guard_id]
    reviewed_work(guard, manager.current_receipt(guard), current, guard_id, grant["guard_receipt_digest"], GUARD_CHECKS)
    check_preparation(grant, manager, state, directory)
    trial = state["work_items"][attempt["work_id"]]
    source, plan = manager.context(trial)
    check_id = "headless-training-portfolio-actual-" + attempt["host"]
    require(trial["status"] != "complete" and bool(trial.get("claim")) and task_scope(trial, AUTHORITY_REF)
        and source["source_digest"] == current and check_id in {row["id"] for row in plan["selected"]}, "task-source")
    claim = trial["claim"]
    owned(trial, claim["invocation_id"], claim["claim_id"])
    for key, is_directory in (("ASB_HEADLESS_TRAINING_TEST_PYTHON", False), ("ASB_HEADLESS_TRAINING_TEST_INPUT", True)):
        raw = os.environ.get(key)
        require(bool(raw) and len(raw) <= 2048 and Path(raw).is_absolute(), "fixed-input")
        require(Path(raw).is_dir() if is_directory else Path(raw).is_file(), "fixed-input")
    require(shutil.disk_usage(root).free >= base.MINIMUM_FREE + base.RETAINED_BYTES + 4 * 128 * 1024**2, "disk-headroom")
    other_campaigns_closed(directory, grant, attempt)
    prior_attempts_closed(directory, grant, attempt)
    slot = base.plain(root, directory / attempt_id, True)
    consumed = marker_for(grant, attempt)
    base.durable_new(root, slot / "consumed.json", consumed)
    previous = dict(os.environ)
    try:
        selected = child_environment(previous, attempt_id, hashlib.sha256(marker_bytes(consumed)).hexdigest())
        os.environ.clear()
        os.environ.update(selected)
        try:
            observation = base.execute(root, {"id": check_id, "argv": HOST_COMMANDS[attempt["host"]], "timeout": DEADLINE_SECONDS})
        except Exception:
            observation = {"status": "execution-unconfirmed"}
    finally:
        os.environ.clear()
        os.environ.update(previous)
    return result_for(slot, grant, attempt, consumed, observation)


def main():
    try:
        require(len(sys.argv) == 2 and sys.argv[1] in HOST_COMMANDS, "arguments")
        result = run(ROOT, os.environ.get("AISB_TRAINING_PORTFOLIO_APPROVED_ATTEMPT"),
            os.environ.get("AISB_TRAINING_PORTFOLIO_APPROVAL_SHA256"), sys.argv[1])
        print(json.dumps(result))
        return 0 if result["status"] == "passed" else 1
    except Exception as error:
        code = str(error) if isinstance(error, base.AdmissionError) else "training-portfolio.unavailable"
        print(json.dumps({"status": "denied-or-unconfirmed", "code": code, "model_quality_tested": False}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
