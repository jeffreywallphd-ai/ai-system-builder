"""Explicit Tiny recheck grant; all older finite permissions remain spent.

Reuse the original fixed validator in an isolated instance. Trusted Source pins
the previous audit envelopes and the reviewed missing-directory fix. Only a
numbered slot is caller input; no command, profile or renewal input is accepted.
"""
from __future__ import annotations
import hashlib
import importlib.util
from pathlib import Path


def _load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    return module


previous = _load("previous_tiny_continuation", "public_model_host_continuation.py")
historical = previous.profile
profile = _load("rechecked_tiny_workflow", "public_model_host_verification.py")
profile.AUTHORITY_REF = "user-approved-tiny-workflow-recheck-20261129-r2"
profile.DIRECTORY = ".local-codex/headless-public-model-recheck-20261129-r2"
profile.UNIT_ID = "headless-public-model-recheck-unit"
profile.CHECK_PREFIX = "headless-public-model-recheck-"
OLD_PINS = {
    1: {"grant": "13dc551b1490629fc0c347d87bc1f3ad994140548c909dbbc5d1e61072158a85",
        "authorization": "2a1709900604d0dcfdcae637f566383c85276588dd1b16fbb384e388cfbff469",
        "marker": "cf1655088b7b7e146bf19adcb2be0c6ad9551764a27ec865c2508cb5a5fc6cf3",
        "result": "401112ff682f3e65a25677facd5fb9caeb0818d694aa6ee8ece447d900c6e32d"},
    2: {"grant": "13dc551b1490629fc0c347d87bc1f3ad994140548c909dbbc5d1e61072158a85",
        "authorization": "dc5c78e8b6c283c20a67a2ae495bb577329c607e36cece5c853621d031a099d6",
        "marker": "3d6dd13a53b2ded9d68e44d9bbe4afcbfa9fab8dff719579a4122c4742f1c6db",
        "result": "2a0e16123ee9f8a39d06f2553f400df5c9e7686167854655e49ef8bc49350e63"},
    3: {"grant": "13dc551b1490629fc0c347d87bc1f3ad994140548c909dbbc5d1e61072158a85",
        "authorization": "82a9c1e1af9df741f67ef56c51683e9e871071aa5fe912485e3ed0909b51043f",
        "marker": "16718ec8a20e573afcbb8d354062bf8d858f518af9e6dbdc35867efe259e0e3c",
        "result": "1ee861a685b18f445a6d1f41ffaeecb6875fc9906a3483f23a49f223abfefc32"},
}
OLD_FAILURES = {
    "headless-public-model-host-verification-cont-20261129-r1": "4480e5511b92e30d7248497506139476340f13202ead17570ec380a6385975d3",
    "headless-public-model-host-verification-cont-retry-20261129-r1": "0cfc9fa05eac9a6a278d94661b7c97ff8a93643faf89ea6aab765bbf0e639e93",
    "headless-public-model-host-verification-cont-final-20261129-r1": "6d3b60e9e3220504009eb4c0fdae2c3449034ad7f659dbdfa6f137e74ca7de88",
}
profile.RETAINED = [*historical.RETAINED, *OLD_FAILURES.values()]
profile.RETAINED_BYTES = historical.RETAINED_BYTES + 3 * profile.initial.FRESH_BYTES
REQUIRED_CHECKS = {profile.UNIT_ID, historical.UNIT_ID, previous.historical.UNIT_ID,
    "headless-public-model-host-inputs-unit", "headless-public-model-host-types",
    "headless-training-runtime-unit", "headless-training-io-retirement-unit", "headless-training-io-retirement-types"}
SOURCE_CHECKS = REQUIRED_CHECKS | {"documentation", "control-plane", "agent-support", "architecture", "focused-tests",
    "headless-training-runtime-types"}
FIX_WORK = "headless-training-new-publication-volume-fix-20261129-r1"
FIX_RECEIPT = "3be1454cf8be990c72fc648a72b34fb41e07149dec4ea9c264689fb1dd903a4e"
FIX_REVIEW = "82895d3819088ee5a8951a4efe44bbeaef58ee54c2e5e473f4f94c29e5bc0e5e"
FIX_PRODUCT = {"modules/adapters/storage/filesystem/artifact-store/createFilesystemTrainingResultFileByteStorageAdapter.ts":
    "eb7d84d8366406144155767c182ce4d1cfca6e699095705d005533aafed83ff2"}
_reviewed_guard, _reviewed_fix = profile.reviewed_guard, profile.reviewed_fix
product_path = previous.product_path


def retained_history(state):
    historical.retained_history(state)
    root = profile.ROOT
    old_grant = historical.validate_grant(profile.read_record(root, root / historical.DIRECTORY / "grant.json"))
    for number, pins in OLD_PINS.items():
        directory = root / historical.slot(number)
        auth = profile.read_record(root, directory / "authorization.json")
        marker = profile.read_record(root, directory / "used.json")
        result = profile.read_record(root, directory / "result.json")
        values = {"grant": old_grant, "authorization": auth, "marker": marker, "result": result}
        profile.need(all(profile.digest(value) == pins[key] for key, value in values.items()), "public-model-recheck.history-pins")
        work_id = auth["trial_work_id"]; profile.need(work_id in OLD_FAILURES, "public-model-recheck.history-owner")
        receipt = next(r for r in state["work_items"][work_id]["receipts"] if r["receipt_digest"] == OLD_FAILURES[work_id])
        profile.need(profile.digest({k: v for k, v in receipt.items() if k != "receipt_digest"}) == OLD_FAILURES[work_id]
            and receipt["qualification"] == "failed" and receipt["source_stable"] is True
            and receipt["source_digest"] == result["source_digest"] and result["status"] == "failed"
            and any(row["check_id"] == historical.CHECK_PREFIX + str(number) and row["status"] == "failed"
                for row in receipt["attempts"]), "public-model-recheck.history-receipt")


def reviewed_guard(work, receipt, source, work_id):
    _reviewed_guard(work, receipt, source, work_id)
    selected = {row["id"] for row in receipt["plan"]["selected"]}
    profile.need(REQUIRED_CHECKS <= selected <= SOURCE_CHECKS, "public-model-recheck.source-only-proof")
    profile.need(profile.digest({k: v for k, v in receipt.items() if k != "receipt_digest"}) == receipt["receipt_digest"],
        "public-model-recheck.receipt-integrity")


def reviewed_storage_fix(state):
    work = state["work_items"][FIX_WORK]
    receipt = next(r for r in work["receipts"] if r["receipt_digest"] == FIX_RECEIPT)
    review = next(r for r in work["reviews"] if r["review_digest"] == FIX_REVIEW)
    profile.need(work["status"] == "complete" and work["completion"]["receipt_digest"] == FIX_RECEIPT
        and work["completion"]["review_digest"] == FIX_REVIEW and receipt["qualification"] == "passed"
        and receipt["source_stable"] is True and profile.digest({k: v for k, v in receipt.items() if k != "receipt_digest"}) == FIX_RECEIPT
        and review["disposition"] == "accepted" and review["receipt_digest"] == FIX_RECEIPT
        and review["source_digest"] == receipt["source_digest"] == work["completion"]["source_digest"]
        and review["invocation_id"] not in work["contributors"]
        and set(review["reviewed_criteria"]) == {c["id"] for c in work["spec"]["acceptance"]}
        and profile.digest({k: v for k, v in review.items() if k != "review_digest"}) == FIX_REVIEW,
        "public-model-recheck.storage-fix-proof")
    for name, expected in FIX_PRODUCT.items():
        with profile.plain(profile.ROOT, profile.ROOT / name, False).open("rb") as stream: raw = stream.read(512 * 1024 + 1)
        profile.need(len(raw) <= 512 * 1024 and hashlib.sha256(raw).hexdigest() == expected, "public-model-recheck.storage-fix-code")


def reviewed_fix(state, manager, authorization, source, number, grant=None):
    _reviewed_fix(state, manager, authorization, source, number, grant)
    if number == 1:
        reviewed_storage_fix(state); return
    receipt = manager.current_receipt(state["work_items"][authorization["fix_work_id"]])
    profile.need(any(product_path(path) for path in receipt["plan"].get("changed_paths", [])),
        "public-model-recheck.product-fix-required")


profile.retained_history = retained_history
profile.reviewed_guard = reviewed_guard
profile.reviewed_fix = reviewed_fix


if __name__ == "__main__":
    raise SystemExit(profile.main())
