"""Explicit three-slot user grant. No automatic retry or caller command/profile."""
from __future__ import annotations
import importlib.util
import hashlib
import json
import math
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

_spec = importlib.util.spec_from_file_location("initial_public_model_verification", Path(__file__).with_name("public_model_host_trial.py"))
initial = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(initial)
need, plain, read_record, durable_new = initial.need, initial.plain, initial.read_record, initial.durable_new
AUTHORITY_REF = "user-approved-three-guarded-verifications-20261128"
DIRECTORY = ".local-codex/headless-public-model-verifications-20261128-r1"
UNIT_ID = "headless-public-model-verification-unit"
CHECK_PREFIX = "headless-public-model-verification-"
LIMITS = initial.LIMITS
RETAINED_PUBLIC_RECEIPT = "213273458c207b8b36c610d54169719aad61ff43506d47ccd5f2d9745ff68598"
RETAINED = [*initial._previous.PRIOR, RETAINED_PUBLIC_RECEIPT]
RETAINED_BYTES = initial.RETAINED_BYTES + initial.FRESH_BYTES
RUNNERS = {"desktop": initial.RUNNER}
CRITERIA = {"single-current-source-trial", "bounded-terminal-evidence", "security-impact-reviewed"}
RECOVERY_GUARD_WORK = "headless-public-model-verification-guard-recovery-20261129-r1"
RECOVERY_FIX_WORK = "headless-training-storage-boundary-fix-20261129-r1"
RECOVERY_FIX_RECEIPT = "8d537b5db42f56398ec9e35663bd3ac6f55978691728115567d60b33d8d663fe"
RECOVERY_FIX_REVIEW = "b893d33c7cbd435c1516bf62c6b62c5a3a316931650353ba9589baa2c869f6de"
RECOVERY_FAILED_RECEIPT = "b4d1b06477b3b8ef87a76f21cb52e7e68d374b92ee5b4f53044efe6240692f43"
RECOVERY_FAILED_WORK = "headless-public-model-host-verification-desktop-20261129-r1"
RECOVERY_PINS = {
    "grant": "4d6f7fe64a71f52938935e059d44c03932cab731567e0371e51c9ea499571bf2",
    "authorization": "e50f80fdcde16fa4414cedc5264c441eed65cf14cf50863e7b61b524bf50755f",
    "marker": "944bfa9a5f33c0da416770f4d1808f6d7a2f10ef03348509963ad8caa0ec6133",
    "result": "f936214a2565d746f83899c1f3b1c0e52710ad6237f971257df086ff12ce17d5",
}
RECOVERY_PRODUCT = {
    "modules/hosts/shared/composition/composeBoundedLocalHeadlessTrainingConfiguration.ts": "ae3af7af9a016e69b585a1233bae5d68b54dd8cf113385c8fdaae69304c116e2",
    "modules/hosts/desktop/composition/composeDesktopHost.ts": "bc80b5d737a06f9e7df26b96dbf60f5ded6caaf4ff54c0ad8459f23f7e5a24c6",
}
RECOVERY_CHECKS = {"headless-training-storage-boundary-unit", "headless-training-storage-boundary-ui", "headless-training-storage-boundary-types"}
FINAL_GUARD_WORK = "headless-public-model-verification-guard-final-20261129-r1"
FINAL_FIX_WORK = "headless-public-model-launch-contract-fix-20261129-r1"
FINAL_FIX_RECEIPT = "3ea66a41e0dbdb3951a91152f60c7ff63278c5edbf119333e1420f148d1a2bac"
FINAL_FIX_REVIEW = "ec75c1d9fdafb26e579fa8f946c1cf20fefa8ed85a45023a619f6c1256afd22d"
FINAL_PINS = {
    1: dict(RECOVERY_PINS),
    2: {"grant": RECOVERY_PINS["grant"],
        "authorization": "42f8d49dcec75669309638de7ad98c8b9fd8a1893c9cf173f7fecf65d5c7f5c9",
        "marker": "18cd1525c80395a13437a9985a94dacc074fdec899b7cc96b7ad98846e04084d",
        "result": "da70c5a302befcad90bf1de26395560e84dc04e72d255691cdba150d827c6b9a"},
}
FINAL_FAILURES = {
    RECOVERY_FAILED_WORK: RECOVERY_FAILED_RECEIPT,
    "headless-public-model-host-verification-desktop-retry-20261129-r1": "c17ebefd569798567894af43d9cbc6cee434d124df54f8ead51ff2466253c530",
}
FINAL_PRODUCT = {**RECOVERY_PRODUCT,
    "dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.ts": "2383831563056768556499038bdffbca408d16c257ace3eb46fca6ae394723b3",
    "dev-tools/scripts/qualification/headless-model-hosts/desktop-public-training-feature.ts": "60363c5ac0c10dcaaab1e7a2afbba8ef2691fbc38a82dbc67fa2574a1ddcd3e9",
    "dev-tools/scripts/qualification/headless-model-hosts/managed-public-training-feature.ts": "1061a5d34afd12aad8192df7a0a7ca53ce2964bef1d442c25c4b60d15dca0be1",
}
FINAL_CHECKS = RECOVERY_CHECKS | {"headless-public-model-host-inputs-unit", "headless-public-model-host-types"}


def slot(value):
    need(type(value) is int and 1 <= value <= 3, "public-model-verification.slot")
    return Path(DIRECTORY) / ("attempt-" + str(value))


def validate_grant(value):
    need(isinstance(value, dict) and set(value) == {"schema_version", "authority_ref", "maximum_attempts", "nonce", "limits", "retained_receipts"},
        "public-model-verification.grant-schema")
    need(value["schema_version"] == "public-model-verification-grant-v1" and value["authority_ref"] == AUTHORITY_REF and
        type(value["maximum_attempts"]) is int and value["maximum_attempts"] == 3 and
        isinstance(value["nonce"], str) and re.fullmatch(r"[a-f0-9]{32}", value["nonce"]) is not None,
        "public-model-verification.grant-authority")
    need(value["limits"] == LIMITS and all(type(n) is int for n in value["limits"].values()) and value["retained_receipts"] == RETAINED,
        "public-model-verification.grant-limits")
    return value


def validate_authorization(value, grant, source, number):
    validate_grant(grant); slot(number)
    need(isinstance(value, dict) and set(value) == {"schema_version", "grant_digest", "attempt", "host", "source_digest", "guard_work_id", "trial_work_id", "fix_work_id"},
        "public-model-verification.authorization-schema")
    need(value["schema_version"] == "public-model-verification-authorization-v1" and value["grant_digest"] == digest(grant) and
        type(value["attempt"]) is int and value["attempt"] == number and isinstance(value["host"], str) and value["host"] in RUNNERS,
        "public-model-verification.authorization")
    need(isinstance(source, str) and re.fullmatch(r"[a-f0-9]{64}", source) is not None and value["source_digest"] == source,
        "public-model-verification.source")
    for key, pattern in (("guard_work_id", r"headless-public-model-verification-(?:guard|readiness)-[a-z0-9-]{1,34}"),
                         ("trial_work_id", r"headless-public-model-host-verification-[a-z0-9-]{1,38}")):
        need(isinstance(value[key], str) and re.fullmatch(pattern, value[key]) is not None, "public-model-verification.work-identity")
    need(value["fix_work_id"] is None if number == 1 else isinstance(value["fix_work_id"], str) and
        re.fullmatch(r"[a-z0-9][a-z0-9-]{1,79}", value["fix_work_id"]) is not None, "public-model-verification.fix-reference")
    return value


def reviewed_guard(work, receipt, source, work_id):
    need(work["status"] == "complete" and work["spec"]["work_id"] == work_id and work["spec"]["authority_ref"] == AUTHORITY_REF and
        {c["id"] for c in work["spec"]["acceptance"]} == CRITERIA and receipt["qualification"] == "passed" and
        receipt["source_stable"] is True and receipt["source_digest"] == source and
        work["completion"]["receipt_digest"] == receipt["receipt_digest"], "public-model-verification.guard")
    review = next((r for r in work["reviews"] if r["review_digest"] == work["completion"]["review_digest"]), None)
    need(review is not None and review["disposition"] == "accepted" and review["source_digest"] == source and
        review["receipt_digest"] == receipt["receipt_digest"] and review["invocation_id"] not in work["contributors"] and
        set(review["reviewed_criteria"]) == CRITERIA and review["review_digest"] == digest({k: v for k, v in review.items() if k != "review_digest"}),
        "public-model-verification.review")
    selected = {r["id"] for r in receipt["plan"]["selected"]}
    need(UNIT_ID in selected and initial.CHECK_ID not in selected and not any(CHECK_PREFIX + str(n) in selected for n in range(1, 4)),
        "public-model-verification.guard-scope")
    if work_id == RECOVERY_GUARD_WORK:
        need(RECOVERY_CHECKS <= selected, "public-model-verification.current-fix-checks")
    if work_id == FINAL_GUARD_WORK:
        need(FINAL_CHECKS <= selected, "public-model-verification.current-final-fix-checks")


def retained_history(state):
    initial._previous.validate_prior_receipts(state)
    work = state["work_items"][initial.TRIAL_WORK]
    receipt = next(r for r in work["receipts"] if r["receipt_digest"] == RETAINED_PUBLIC_RECEIPT)
    need(receipt["receipt_digest"] == digest({k: v for k, v in receipt.items() if k != "receipt_digest"}) and
        receipt["qualification"] == "failed" and any(a["check_id"] == initial.CHECK_ID and a["status"] == "failed" for a in receipt["attempts"]),
        "public-model-verification.retained-history")


def prior_slots(root, grant, number, current_source=None):
    """Read only owned ledger records, never a retained runtime or model tree."""
    slot(number)
    for previous in range(1, number):
        directory = root / slot(previous)
        auth = read_record(root, directory / "authorization.json")
        validate_authorization(auth, grant, auth.get("source_digest"), previous)
        marker = read_record(root, directory / "used.json")
        need(set(marker) == {"schema_version", "at", "attempt", "grant_digest", "authorization_digest", "source_digest",
            "retained_logical_bytes", "new_logical_reservation_bytes", "prior_released_bytes", "prior_retirement", "physical_quota_asserted"} and
            marker["schema_version"] == "public-model-verification-consumed-v1" and timestamp(marker["at"]) and
            marker["grant_digest"] == digest(grant) and marker["authorization_digest"] == digest(auth) and marker["source_digest"] == auth["source_digest"] and
            type(marker["attempt"]) is int and marker["attempt"] == previous and
            type(marker["retained_logical_bytes"]) is int and marker["retained_logical_bytes"] == RETAINED_BYTES + (previous - 1) * initial.FRESH_BYTES and
            type(marker["new_logical_reservation_bytes"]) is int and marker["new_logical_reservation_bytes"] == initial.FRESH_BYTES and
            type(marker["prior_released_bytes"]) is int and marker["prior_released_bytes"] == 0 and
            marker["prior_retirement"] == "unconfirmed" and marker["physical_quota_asserted"] is False, "public-model-verification.prior-marker")
        result = read_record(root, directory / "result.json")
        need(set(result) == {"schema_version", "at", "grant_digest", "attempt_number", "source_digest", "consumed_digest", "attempt", "source_stable",
            "observation", "prior_retirement", "prior_released_bytes", "model_quality_tested", "status"}, "public-model-verification.prior-result-schema")
        facts = initial.observation(result.get("observation"))
        need(result.get("schema_version") == "public-model-verification-result-v1" and result.get("grant_digest") == digest(grant) and
            result.get("consumed_digest") == digest(marker) and result.get("source_digest") == auth["source_digest"] and
            result["source_stable"] is True and timestamp(result["at"]) and
            type(result["attempt_number"]) is int and result["attempt_number"] == previous and result["model_quality_tested"] is False and
            type(result["prior_released_bytes"]) is int and result["prior_released_bytes"] == 0 and result["prior_retirement"] == "unconfirmed",
            "public-model-verification.prior-closure")
        executed_attempt(result["attempt"], previous)
        expected = "passed" if initial.qualified_result(result["attempt"], True, facts) else "failed"
        need(result["status"] == expected, "public-model-verification.prior-outcome")
        need(result.get("status") == "failed", "public-model-verification.no-repeat-after-success")
        closed = facts["originalShutdownConfirmed"] is True and facts["freshFixtureRemoved"] is True
        if number == 3 and digest(grant) == FINAL_PINS[1]["grant"]:
            # Both old envelopes must match, even if a later edit changes a
            # false historical closure field to true. No old credit is granted.
            values = {"grant": grant, "authorization": auth, "marker": marker, "result": result}
            need(all(digest(value) == FINAL_PINS[previous][name] for name, value in values.items()),
                "public-model-verification.final-history")
        else:
            need(closed or previous == 1 and preserved_slot_one(grant, auth, marker, result, number),
                "public-model-verification.prior-closure")
        if previous == number - 1 and current_source is not None:
            need(current_source != auth["source_digest"], "public-model-verification.fix-source-required")


def preserved_slot_one(grant, authorization, marker, result, number):
    """One reviewed admission policy, never a historical retirement finding."""
    if number != 2: return False
    values = {"grant": grant, "authorization": authorization, "marker": marker, "result": result}
    return all(digest(value) == RECOVERY_PINS[name] for name, value in values.items())


def timestamp(value):
    return isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", value) is not None


def executed_attempt(value, number):
    required = {"check_id", "status", "exit_code", "duration_ms", "output", "command_digest"}
    need(isinstance(value, dict) and required <= set(value) <= required | {"failure_diagnostics"}, "public-model-verification.prior-execution-schema")
    need(value["check_id"] == CHECK_PREFIX + str(number) and value["command_digest"] == digest(["node", "--import", "tsx", RUNNERS["desktop"]]) and
        value["status"] in {"passed", "failed"} and type(value["exit_code"]) is int and -2147483648 <= value["exit_code"] <= 4294967295 and
        (value["status"] == "passed") == (value["exit_code"] == 0) and type(value["duration_ms"]) in {int, float} and
        math.isfinite(value["duration_ms"]) and 0 <= value["duration_ms"] <= LIMITS["maximum_duration_ms"], "public-model-verification.prior-execution")
    need(isinstance(value["output"], dict) and set(value["output"]) == {"stdout", "stderr"}, "public-model-verification.prior-output")
    for row in value["output"].values():
        need(isinstance(row, dict) and set(row) == {"bytes", "sha256", "truncated"} and type(row["bytes"]) is int and
            0 <= row["bytes"] <= 2 * 1024 ** 2 and row["truncated"] is False and isinstance(row["sha256"], str) and
            re.fullmatch(r"[a-f0-9]{64}", row["sha256"]) is not None, "public-model-verification.prior-output")


def consume(root, grant, authorization, source, number, free_bytes):
    validate_authorization(authorization, grant, source, number)
    if number == 3 and digest(grant) == FINAL_PINS[1]["grant"]:
        need(authorization["guard_work_id"] == FINAL_GUARD_WORK and authorization["fix_work_id"] == FINAL_FIX_WORK,
            "public-model-verification.final-owner")
    prior_slots(root, grant, number, source)
    retained = RETAINED_BYTES + (number - 1) * initial.FRESH_BYTES
    need(type(free_bytes) is int and free_bytes >= initial.MINIMUM_FREE + retained + initial.FRESH_BYTES,
        "public-model-verification.headroom")
    marker = {"schema_version": "public-model-verification-consumed-v1", "at": now(), "attempt": number,
        "grant_digest": digest(grant), "authorization_digest": digest(authorization), "source_digest": source,
        "retained_logical_bytes": retained, "new_logical_reservation_bytes": initial.FRESH_BYTES,
        "prior_released_bytes": 0, "prior_retirement": "unconfirmed", "physical_quota_asserted": False}
    durable_new(root, root / slot(number) / "used.json", marker)
    return marker


def validate_trial(trial, authorization, source, number, current, plan):
    need(trial["status"] != "complete" and bool(trial.get("claim")) and trial["spec"]["work_id"] == authorization["trial_work_id"] and
        trial["spec"]["authority_ref"] == AUTHORITY_REF and len(trial["spec"]["task_targets"]) == 1 and
        trial["spec"]["task_targets"][0]["task_id"] == "qualify-model-workflows-on-hosts" and
        trial["spec"]["task_targets"][0]["coverage"] == "partial-support" and current["source_digest"] == source and
        CHECK_PREFIX + str(number) in {r["id"] for r in plan["selected"]}, "public-model-verification.trial-owner")


def reviewed_fix(state, manager, authorization, source, number, grant=None):
    if number == 1: return
    if number == 3 and grant is not None and digest(grant) == FINAL_PINS[1]["grant"]:
        need(authorization["guard_work_id"] == FINAL_GUARD_WORK and authorization["fix_work_id"] == FINAL_FIX_WORK,
            "public-model-verification.final-fix-owner")
        for work_id, receipt_id, review_id in ((FINAL_FIX_WORK, FINAL_FIX_RECEIPT, FINAL_FIX_REVIEW),
                (RECOVERY_FIX_WORK, RECOVERY_FIX_RECEIPT, RECOVERY_FIX_REVIEW)):
            work = state["work_items"][work_id]
            receipt = next(r for r in work["receipts"] if r["receipt_digest"] == receipt_id)
            review = next(r for r in work["reviews"] if r["review_digest"] == review_id)
            need(work["status"] == "complete" and work["spec"]["authority_ref"] == AUTHORITY_REF and
                work["completion"]["receipt_digest"] == receipt_id and work["completion"]["review_digest"] == review_id and
                receipt["qualification"] == "passed" and receipt["source_stable"] is True and
                digest({k: v for k, v in receipt.items() if k != "receipt_digest"}) == receipt_id and
                review["disposition"] == "accepted" and review["receipt_digest"] == receipt_id and
                review["source_digest"] == receipt["source_digest"] and review["invocation_id"] not in work["contributors"] and
                set(review["reviewed_criteria"]) == {c["id"] for c in work["spec"]["acceptance"]} and
                digest({k: v for k, v in review.items() if k != "review_digest"}) == review_id,
                "public-model-verification.final-fix-proof")
        for work_id, receipt_id in FINAL_FAILURES.items():
            failed = next(r for r in state["work_items"][work_id]["receipts"] if r["receipt_digest"] == receipt_id)
            need(failed["qualification"] == "failed" and failed["source_stable"] is True and
                digest({k: v for k, v in failed.items() if k != "receipt_digest"}) == receipt_id,
                "public-model-verification.final-failure-proof")
        for name, expected in FINAL_PRODUCT.items():
            with plain(ROOT, ROOT / name, False).open("rb") as stream: raw = stream.read(512 * 1024 + 1)
            need(len(raw) <= 512 * 1024 and hashlib.sha256(raw).hexdigest() == expected,
                "public-model-verification.final-fix-code")
        return
    if number == 2 and grant is not None and digest(grant) == RECOVERY_PINS["grant"]:
        need(authorization["guard_work_id"] == RECOVERY_GUARD_WORK and authorization["fix_work_id"] == RECOVERY_FIX_WORK,
            "public-model-verification.preserved-fix-owner")
        work = state["work_items"][RECOVERY_FIX_WORK]
        receipt = next(r for r in work["receipts"] if r["receipt_digest"] == RECOVERY_FIX_RECEIPT)
        review = next(r for r in work["reviews"] if r["review_digest"] == RECOVERY_FIX_REVIEW)
        need(work["status"] == "complete" and work["completion"]["receipt_digest"] == RECOVERY_FIX_RECEIPT and
            work["completion"]["review_digest"] == RECOVERY_FIX_REVIEW and receipt["qualification"] == "passed" and receipt["source_stable"] is True and
            digest({k: v for k, v in receipt.items() if k != "receipt_digest"}) == RECOVERY_FIX_RECEIPT and
            review["disposition"] == "accepted" and review["receipt_digest"] == RECOVERY_FIX_RECEIPT and
            review["source_digest"] == receipt["source_digest"] and review["invocation_id"] not in work["contributors"] and
            set(review["reviewed_criteria"]) == {c["id"] for c in work["spec"]["acceptance"]} and
            digest({k: v for k, v in review.items() if k != "review_digest"}) == RECOVERY_FIX_REVIEW,
            "public-model-verification.preserved-fix-proof")
        failed = state["work_items"][RECOVERY_FAILED_WORK]
        original = next(r for r in failed["receipts"] if r["receipt_digest"] == RECOVERY_FAILED_RECEIPT)
        need(original["qualification"] == "failed" and original["source_stable"] is True and
            digest({k: v for k, v in original.items() if k != "receipt_digest"}) == RECOVERY_FAILED_RECEIPT,
            "public-model-verification.preserved-failure-proof")
        for name, expected in RECOVERY_PRODUCT.items():
            with plain(ROOT, ROOT / name, False).open("rb") as stream: raw = stream.read(512 * 1024 + 1)
            need(len(raw) <= 512 * 1024 and hashlib.sha256(raw).hexdigest() == expected,
                "public-model-verification.preserved-fix-code")
        return
    work = state["work_items"][authorization["fix_work_id"]]
    receipt = manager.current_receipt(work)
    review = next((r for r in work["reviews"] if r["review_digest"] == work["completion"]["review_digest"]), None)
    changed = receipt["plan"].get("changed_paths", [])
    need(work["status"] == "complete" and receipt["qualification"] == "passed" and receipt["source_stable"] is True and
        receipt["source_digest"] == source and work["completion"]["receipt_digest"] == receipt["receipt_digest"] and
        any(path.startswith(("modules/", "dev-tools/scripts/qualification/headless-model-hosts/")) and
            path.endswith((".ts", ".mts", ".py")) and ".test." not in path and
            not path.endswith(("public_model_host_trial.py", "public_model_host_verification.py")) for path in changed) and
        review is not None and review["disposition"] == "accepted" and review["receipt_digest"] == receipt["receipt_digest"] and
        review["source_digest"] == source and review["invocation_id"] not in work["contributors"] and
        set(review["reviewed_criteria"]) == {c["id"] for c in work["spec"]["acceptance"]} and
        review["review_digest"] == digest({k: v for k, v in review.items() if k != "review_digest"}),
        "public-model-verification.reviewed-fix-required")


def main():
    try:
        need(initial.platform_supported() and len(sys.argv) == 2 and sys.argv[1] in {"1", "2", "3"}, "public-model-verification.arguments")
        number = int(sys.argv[1]); root = ROOT
        directory = plain(root, root / slot(number), True)
        source = snapshot(root)["source_digest"]
        grant = validate_grant(read_record(root, root / DIRECTORY / "grant.json"))
        authorization = validate_authorization(read_record(root, directory / "authorization.json"), grant, source, number)
        state = Records(root).load(); manager = Work(root)
        guard = state["work_items"][authorization["guard_work_id"]]
        reviewed_guard(guard, manager.current_receipt(guard), source, authorization["guard_work_id"])
        retained_history(state)
        trial = state["work_items"][authorization["trial_work_id"]]
        current, plan = manager.context(trial); validate_trial(trial, authorization, source, number, current, plan)
        reviewed_fix(state, manager, authorization, source, number, grant)
        for name, is_directory in (("ASB_HEADLESS_TRAINING_TEST_PYTHON", False), ("ASB_HEADLESS_TRAINING_TEST_INPUT", True)):
            raw = os.environ.get(name)
            need(bool(raw) and len(raw) <= 2048 and Path(raw).is_absolute(), "public-model-verification.settings")
            need(Path(raw).is_dir() if is_directory else Path(raw).is_file(), "public-model-verification.settings")
        before = set()
        if (root / initial.DIAGNOSTICS).exists(): before = {p.name for p in plain(root, root / initial.DIAGNOSTICS, True).iterdir()}
        need(len(before) < 64, "public-model-verification.observation-capacity")
        marker = consume(root, grant, authorization, source, number, shutil.disk_usage(root).free)
        old = os.environ.get("ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION"); os.environ["ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION"] = "1"
        try: attempt = execute(root, {"id": CHECK_PREFIX + str(number), "argv": ["node", "--import", "tsx", RUNNERS[authorization["host"]]], "timeout": 690})
        finally:
            if old is None: os.environ.pop("ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION", None)
            else: os.environ["ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION"] = old
        stable = snapshot(root)["source_digest"] == source
        facts = None
        try: facts = initial.new_observation(root, before)
        except Exception: pass
        result = {"schema_version": "public-model-verification-result-v1", "at": now(), "grant_digest": digest(grant), "attempt_number": number,
            "source_digest": source, "consumed_digest": digest(marker), "attempt": attempt, "source_stable": stable, "observation": facts,
            "prior_retirement": "unconfirmed", "prior_released_bytes": 0, "model_quality_tested": False,
            "status": "passed" if initial.qualified_result(attempt, stable, facts) else "failed"}
        durable_new(root, directory / "result.json", result); print(json.dumps(result)); return 0 if result["status"] == "passed" else 1
    except Exception as error:
        code = str(error) if isinstance(error, initial.AdmissionError) else "public-model-verification.unavailable"
        print(json.dumps({"status": "denied-or-unconfirmed", "code": code, "model_quality_tested": False})); return 1


if __name__ == "__main__": raise SystemExit(main())
