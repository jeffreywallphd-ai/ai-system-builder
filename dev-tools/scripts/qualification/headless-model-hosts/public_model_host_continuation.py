"""Closed renewal of explicit Tiny workflow authority; old grants stay spent.

Reuse the existing validator in a private module instance. Configuration below is
trusted Source, never caller data. Only the numbered slot is a CLI argument.
"""
from __future__ import annotations
import importlib.util
from pathlib import Path


def _load(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name("public_model_host_verification.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


historical = _load("historical_public_model_grant")
profile = _load("continued_public_model_grant")
profile.AUTHORITY_REF = "user-approved-tiny-workflow-verifications-20261129"
profile.DIRECTORY = ".local-codex/headless-public-model-continuation-20261129-r1"
profile.UNIT_ID = "headless-public-model-continuation-unit"
profile.CHECK_PREFIX = "headless-public-model-continuation-"
OLD_PINS = {
    1: dict(historical.RECOVERY_PINS),
    2: dict(historical.FINAL_PINS[2]),
    3: {"grant": historical.RECOVERY_PINS["grant"],
        "authorization": "aaa864265362b9dbd53888d74881d678bb4e24175ee6c9422b83bcab33a035bd",
        "marker": "93c289989d2c3de301f6e48c526a0f9778eb276e11f253d35aba78e36672dd7f",
        "result": "54798be5c9e9fa8f3afec393c68d9e41617b1008bc07fa05f2ccc419d1b9f8a8"},
}
OLD_FAILURES = {**historical.FINAL_FAILURES,
    "headless-public-model-host-verification-desktop-final-20261129-r1":
        "790dee96d79903a6b8226f4a2a3be35ed9fbafff5fb16ce36e76079d2600613b"}
profile.RETAINED = [*historical.RETAINED, *OLD_FAILURES.values()]
profile.RETAINED_BYTES = historical.RETAINED_BYTES + 3 * profile.initial.FRESH_BYTES
REQUIRED_CHECKS = {profile.UNIT_ID, historical.UNIT_ID,
    "headless-public-model-host-inputs-unit", "headless-public-model-host-types"}
SOURCE_CHECKS = REQUIRED_CHECKS | {"documentation", "control-plane", "agent-support", "architecture", "focused-tests"}
_reviewed_guard, _reviewed_fix = profile.reviewed_guard, profile.reviewed_fix


def retained_history(state):
    """Read fixed audit records only. Never open any old runtime tree or PID."""
    historical.retained_history(state)
    root = profile.ROOT
    old_grant = historical.validate_grant(profile.read_record(root, root / historical.DIRECTORY / "grant.json"))
    for number, pins in OLD_PINS.items():
        directory = root / historical.slot(number)
        auth = profile.read_record(root, directory / "authorization.json")
        marker = profile.read_record(root, directory / "used.json")
        result = profile.read_record(root, directory / "result.json")
        values = {"grant": old_grant, "authorization": auth, "marker": marker, "result": result}
        profile.need(all(profile.digest(value) == pins[key] for key, value in values.items()),
            "public-model-continuation.history-pins")
        work_id = auth["trial_work_id"]
        profile.need(work_id in OLD_FAILURES, "public-model-continuation.history-owner")
        receipt = next(r for r in state["work_items"][work_id]["receipts"] if r["receipt_digest"] == OLD_FAILURES[work_id])
        profile.need(profile.digest({k: v for k, v in receipt.items() if k != "receipt_digest"}) == OLD_FAILURES[work_id]
            and receipt["qualification"] == "failed" and receipt["source_stable"] is True
            and receipt["source_digest"] == result["source_digest"] and result["status"] == "failed"
            and any(row["check_id"] == historical.CHECK_PREFIX + str(number) and row["status"] == "failed"
                for row in receipt["attempts"]), "public-model-continuation.history-receipt")


def reviewed_guard(work, receipt, source, work_id):
    _reviewed_guard(work, receipt, source, work_id)
    selected = {row["id"] for row in receipt["plan"]["selected"]}
    profile.need(REQUIRED_CHECKS <= selected <= SOURCE_CHECKS, "public-model-continuation.source-only-proof")
    profile.need(profile.digest({k: v for k, v in receipt.items() if k != "receipt_digest"}) == receipt["receipt_digest"],
        "public-model-continuation.receipt-integrity")


def reviewed_fix(state, manager, authorization, source, number, grant=None):
    _reviewed_fix(state, manager, authorization, source, number, grant)
    if number == 1:
        return
    receipt = manager.current_receipt(state["work_items"][authorization["fix_work_id"]])
    # Changing only this grant, tests or documentation is not a causal fix.
    changed = receipt["plan"].get("changed_paths", [])
    profile.need(any(product_path(path) for path in changed),
        "public-model-continuation.product-fix-required")


def product_path(path):
    parts = Path(path).parts
    name = Path(path).name
    return (path.startswith(("modules/", "dev-tools/scripts/qualification/headless-model-hosts/"))
        and path.endswith((".ts", ".mts", ".py"))
        and not {"tests", "test", "__tests__", "fixtures", "__fixtures__"}.intersection(parts)
        and not any(marker in name for marker in (".test.", ".unit.", ".integration.", ".spec."))
        and not name.startswith(("test_", "public_model_host_")) and not name.endswith("_test.py"))


profile.retained_history = retained_history
profile.reviewed_guard = reviewed_guard
profile.reviewed_fix = reviewed_fix


if __name__ == "__main__":
    raise SystemExit(profile.main())
