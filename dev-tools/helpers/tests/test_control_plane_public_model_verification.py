"""Three-attempt admission tests. All command/model effects are mocked."""
from contextlib import ExitStack, redirect_stdout
import copy
import importlib.util
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane.common import digest, now
from control_plane import catalog
spec = importlib.util.spec_from_file_location("model_verification_test", ROOT / catalog.PUBLIC_MODEL_VERIFICATION_GUARD)
guard = importlib.util.module_from_spec(spec); spec.loader.exec_module(guard)


class PublicModelVerificationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="public-verify-", dir=ROOT / ".local-codex/t")
        self.root = Path(self.temp.name).resolve(); self.identity = self.root.lstat()
        (self.root / guard.DIRECTORY).mkdir(parents=True)
        self.source = "a" * 64
        self.grant = {"schema_version": "public-model-verification-grant-v1", "authority_ref": guard.AUTHORITY_REF,
            "maximum_attempts": 3, "nonce": "b" * 32, "limits": dict(guard.LIMITS), "retained_receipts": list(guard.RETAINED)}
        self.auth = {"schema_version": "public-model-verification-authorization-v1", "grant_digest": digest(self.grant),
            "attempt": 1, "host": "desktop", "source_digest": self.source,
            "guard_work_id": "headless-public-model-verification-guard-r1", "trial_work_id": "headless-public-model-host-verification-desktop-r1", "fix_work_id": None}
        self.facts = {"schema_version": "public-model-host-observation-v1", "status": "passed", "stage": "complete",
            "observations": 1, "progressObservations": 0, "originalShutdownConfirmed": True, "freshFixtureRemoved": True,
            "errorKind": None, "publicCode": None, "modelQualityTested": False}
        self.directory(1)

    def tearDown(self):
        current = self.root.lstat()
        self.assertEqual(self.root.parent, (ROOT / ".local-codex/t").resolve()); self.assertFalse(self.root.is_symlink())
        self.assertEqual((current.st_dev, current.st_ino), (self.identity.st_dev, self.identity.st_ino)); self.temp.cleanup()

    def directory(self, number):
        directory = self.root / guard.slot(number); directory.mkdir(exist_ok=True); return directory

    def proof(self):
        receipt = {"source_digest": self.source, "receipt_digest": "c" * 64, "source_stable": True, "qualification": "passed",
            "plan": {"selected": [{"id": guard.UNIT_ID}]}}
        review = {"disposition": "accepted", "source_digest": self.source, "receipt_digest": receipt["receipt_digest"],
            "invocation_id": "independent-review", "reviewed_criteria": sorted(guard.CRITERIA)}
        review["review_digest"] = digest(review)
        work = {"status": "complete", "spec": {"work_id": self.auth["guard_work_id"], "authority_ref": guard.AUTHORITY_REF,
            "acceptance": [{"id": c} for c in sorted(guard.CRITERIA)]}, "contributors": ["author"], "reviews": [review],
            "completion": {"receipt_digest": receipt["receipt_digest"], "review_digest": review["review_digest"]}}
        return work, receipt

    def previous(self, number, facts=None):
        directory = self.directory(number); source = self.source if number == 1 else "d" * 64
        auth = {**self.auth, "attempt": number, "source_digest": source, "fix_work_id": None if number == 1 else "reviewed-fix-r1"}
        guard.durable_new(self.root, directory / "authorization.json", auth)
        marker = guard.consume(self.root, self.grant, auth, source, number, 1024 ** 3)
        result = {"schema_version": "public-model-verification-result-v1", "grant_digest": digest(self.grant), "at": now(),
            "attempt_number": number, "source_digest": source, "consumed_digest": digest(marker),
            "status": "failed", "model_quality_tested": False, "observation": self.facts if facts is None else facts,
            "source_stable": True, "prior_retirement": "unconfirmed", "prior_released_bytes": 0, "attempt": self.execution(number, False)}
        guard.durable_new(self.root, directory / "result.json", result)
        return marker

    def execution(self, number, passed):
        output = {"bytes": 0, "sha256": "e" * 64, "truncated": False}
        return {"check_id": guard.CHECK_PREFIX + str(number), "status": "passed" if passed else "failed", "exit_code": 0 if passed else 1,
            "duration_ms": 100, "command_digest": digest(["node", "--import", "tsx", guard.RUNNERS["desktop"]]),
            "output": {"stdout": dict(output), "stderr": dict(output)}}

    def test_closed_grant_and_authorization_deny_oversized_budget_profile_command_and_stale_source(self):
        guard.validate_authorization(self.auth, self.grant, self.source, 1)
        for changed in ({"maximum_attempts": 4}, {"maximum_attempts": True}, {"retained_receipts": []},
            {"limits": {**guard.LIMITS, "maximum_duration_ms": 690001}}, {"nonce": "bad"}, {"command": "untrusted"}):
            with self.subTest(changed=changed), self.assertRaises(guard.initial.AdmissionError): guard.validate_grant({**self.grant, **changed})
        for changed in ({"host": "external"}, {"host": ["desktop"]}, {"attempt": True}, {"attempt": 4},
            {"source_digest": "d" * 64}, {"grant_digest": "e" * 64}, {"trial_work_id": "unrelated"}, {"command": "untrusted"}):
            with self.subTest(changed=changed), self.assertRaises(guard.initial.AdmissionError):
                guard.validate_authorization({**self.auth, **changed}, self.grant, self.source, 1)
        for number in (True, 0, 4, "1"):
            with self.assertRaises(guard.initial.AdmissionError): guard.slot(number)

    def test_current_separate_guard_review_and_no_model_check_are_required(self):
        work, receipt = self.proof(); guard.reviewed_guard(work, receipt, self.source, self.auth["guard_work_id"])
        for change in (lambda w, r: w.update(status="active"), lambda w, r: r.update(source_stable=False),
            lambda w, r: w["contributors"].append("independent-review"), lambda w, r: r.update(source_digest="e" * 64),
            lambda w, r: r["plan"]["selected"].append({"id": guard.CHECK_PREFIX + "1"}),
            lambda w, r: w["reviews"][0].update(review_digest="f" * 64)):
            w, r = copy.deepcopy(work), copy.deepcopy(receipt); change(w, r)
            with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_guard(w, r, self.source, self.auth["guard_work_id"])

    def test_numbered_consumption_survives_interruption_and_does_not_rearm(self):
        marker = guard.consume(self.root, self.grant, self.auth, self.source, 1, 1024 ** 3)
        original = (self.directory(1) / "used.json").read_bytes()
        with self.assertRaises(FileExistsError): guard.consume(self.root, self.grant, self.auth, self.source, 1, 1024 ** 3)
        self.assertEqual(original, (self.directory(1) / "used.json").read_bytes())
        self.assertEqual(marker["retained_logical_bytes"], guard.RETAINED_BYTES); self.assertEqual(marker["prior_released_bytes"], 0)
        self.assertFalse(marker["physical_quota_asserted"])
        with self.assertRaises(Exception): guard.consume(self.root, self.grant, {**self.auth, "attempt": 2}, self.source, 2, 1024 ** 3)
        self.assertFalse((self.directory(2) / "used.json").exists())

    def test_next_slot_requires_original_predecessor_closure_but_preserves_failed_operation(self):
        failed = {**self.facts, "status": "failed", "stage": "candidate", "errorKind": "AssertionError"}
        self.previous(1, failed)
        guard.prior_slots(self.root, self.grant, 2)
        auth = {**self.auth, "attempt": 2, "source_digest": "d" * 64, "fix_work_id": "reviewed-fix-r1"}
        self.directory(2)
        marker = guard.consume(self.root, self.grant, auth, "d" * 64, 2, 1024 ** 3)
        self.assertEqual(marker["retained_logical_bytes"], guard.RETAINED_BYTES + guard.initial.FRESH_BYTES)
        self.assertEqual(json.loads((self.directory(1) / "result.json").read_text())["observation"], failed)

    def test_unknown_predecessor_cleanup_denies_new_slot(self):
        self.previous(1, {**self.facts, "status": "failed", "originalShutdownConfirmed": False, "freshFixtureRemoved": False})
        with self.assertRaises(guard.initial.AdmissionError):
            guard.consume(self.root, self.grant, {**self.auth, "attempt": 2, "fix_work_id": "reviewed-fix-r1", "source_digest": "d" * 64}, "d" * 64, 2, 1024 ** 3)
        self.assertFalse((self.directory(2) / "used.json").exists())

    def test_three_slots_are_finite_and_all_retained_charges_remain(self):
        self.previous(1); self.previous(2)
        self.directory(3); auth = {**self.auth, "attempt": 3, "source_digest": "e" * 64, "fix_work_id": "reviewed-fix-r2"}
        required = guard.initial.MINIMUM_FREE + guard.RETAINED_BYTES + 3 * guard.initial.FRESH_BYTES
        with self.assertRaises(guard.initial.AdmissionError): guard.consume(self.root, self.grant, auth, "e" * 64, 3, required - 1)
        marker = guard.consume(self.root, self.grant, auth, "e" * 64, 3, required)
        self.assertEqual(marker["retained_logical_bytes"], guard.RETAINED_BYTES + 2 * guard.initial.FRESH_BYTES)
        with self.assertRaises(guard.initial.AdmissionError): guard.slot(4)

    def test_success_and_unchanged_source_cannot_consume_retry_allowance(self):
        self.previous(1)
        auth = {**self.auth, "attempt": 2, "fix_work_id": "reviewed-fix-r1"}
        with self.assertRaises(guard.initial.AdmissionError): guard.consume(self.root, self.grant, auth, self.source, 2, 1024 ** 3)
        result_path = self.directory(1) / "result.json"
        result = json.loads(result_path.read_text()); result["status"] = "passed"; result_path.write_text(json.dumps(result))
        with self.assertRaises(guard.initial.AdmissionError):
            guard.consume(self.root, self.grant, {**auth, "source_digest": "d" * 64}, "d" * 64, 2, 1024 ** 3)
        self.assertFalse((self.directory(2) / "used.json").exists())

    def test_incomplete_unstable_wrong_execution_and_inconsistent_result_deny_retry(self):
        self.previous(1)
        result_path = self.directory(1) / "result.json"; original = json.loads(result_path.read_text())
        variants = [{k: v for k, v in original.items() if k != missing} for missing in ("attempt", "source_stable", "at")]
        variants += [{**original, "source_stable": False}, {**original, "attempt_number": True},
            {**original, "status": "passed"}, {**original, "private": "must-not-be-authority"},
            {**original, "attempt": {**original["attempt"], "check_id": guard.CHECK_PREFIX + "2"}},
            {**original, "attempt": {**original["attempt"], "exit_code": 0}},
            {**original, "attempt": {**original["attempt"], "command_digest": "d" * 64}},
            {**original, "attempt": {**original["attempt"], "duration_ms": True}},
            {**original, "attempt": {**original["attempt"], "output": {}}}]
        auth = {**self.auth, "attempt": 2, "source_digest": "d" * 64, "fix_work_id": "reviewed-fix-r1"}
        self.directory(2)
        for value in variants:
            with self.subTest(value=value):
                result_path.write_text(json.dumps(value))
                with self.assertRaises(guard.initial.AdmissionError): guard.consume(self.root, self.grant, auth, "d" * 64, 2, 1024 ** 3)
                self.assertFalse((self.directory(2) / "used.json").exists())
        result_path.write_text(json.dumps(original)); guard.prior_slots(self.root, self.grant, 2, "d" * 64)

    def test_exact_preserved_slot2_profile_keeps_false_facts_and_charges_and_never_applies_to_slot3(self):
        self.previous(1, {**self.facts, "status": "failed", "stage": "training-start", "errorKind": "Error",
            "publicCode": "headless.operation-unconfirmed", "originalShutdownConfirmed": False, "freshFixtureRemoved": False})
        directory = self.directory(1); old = {name: (directory / name).read_bytes() for name in ("authorization.json", "used.json", "result.json")}
        pins = {"grant": digest(self.grant), "authorization": digest(json.loads(old["authorization.json"])),
            "marker": digest(json.loads(old["used.json"])), "result": digest(json.loads(old["result.json"]))}
        auth = {**self.auth, "attempt": 2, "source_digest": "d" * 64, "fix_work_id": guard.RECOVERY_FIX_WORK, "guard_work_id": guard.RECOVERY_GUARD_WORK}
        self.directory(2)
        with patch.object(guard, "RECOVERY_PINS", pins):
            marker = guard.consume(self.root, self.grant, auth, "d" * 64, 2, 1024 ** 3)
            self.assertEqual(marker["retained_logical_bytes"], guard.RETAINED_BYTES + guard.initial.FRESH_BYTES)
            self.assertEqual(marker["prior_released_bytes"], 0)
            with self.assertRaises(FileExistsError): guard.consume(self.root, self.grant, auth, "d" * 64, 2, 1024 ** 3)
            with self.assertRaises(guard.initial.AdmissionError): guard.prior_slots(self.root, self.grant, 3, "e" * 64)
            for key in pins:
                with patch.dict(guard.RECOVERY_PINS, {key: "0" * 64}):
                    with self.assertRaises(guard.initial.AdmissionError): guard.prior_slots(self.root, self.grant, 2, "d" * 64)
        for name, raw in old.items(): self.assertEqual(raw, (directory / name).read_bytes())
        self.assertFalse(json.loads(old["result.json"])["observation"]["originalShutdownConfirmed"])

    def test_final_slot_preserves_both_exact_failed_envelopes_and_consumes_once(self):
        facts = {**self.facts, "status": "failed", "stage": "training-start", "errorKind": "Error",
            "publicCode": "headless.operation-unconfirmed", "originalShutdownConfirmed": False, "freshFixtureRemoved": False}
        self.previous(1, facts)
        # Fixture setup only: the test must build two consumed historical
        # envelopes before exercising final admission under its own exact pins.
        with patch.object(guard, "preserved_slot_one", return_value=True): self.previous(2, facts)
        old, pins = {}, {}
        for number in (1, 2):
            directory = self.directory(number)
            old[number] = {name: (directory / name).read_bytes() for name in ("authorization.json", "used.json", "result.json")}
            pins[number] = {"grant": digest(self.grant), **{key: digest(json.loads(old[number][name]))
                for key, name in (("authorization", "authorization.json"), ("marker", "used.json"), ("result", "result.json"))}}
        auth = {**self.auth, "attempt": 3, "source_digest": "e" * 64,
            "guard_work_id": guard.FINAL_GUARD_WORK, "fix_work_id": guard.FINAL_FIX_WORK}
        self.directory(3)
        with patch.object(guard, "FINAL_PINS", pins):
            for number in (1, 2):
                for key in pins[number]:
                    with patch.dict(pins[number], {key: "0" * 64}):
                        with self.assertRaises(guard.initial.AdmissionError): guard.prior_slots(self.root, self.grant, 3, "e" * 64)
            for field in ("guard_work_id", "fix_work_id"):
                with self.assertRaises(guard.initial.AdmissionError):
                    guard.consume(self.root, self.grant, {**auth, field: self.auth[field] if field == "guard_work_id" else "other-reviewed-fix"}, "e" * 64, 3, 1024 ** 3)
            required = guard.initial.MINIMUM_FREE + guard.RETAINED_BYTES + 3 * guard.initial.FRESH_BYTES
            with self.assertRaises(guard.initial.AdmissionError): guard.consume(self.root, self.grant, auth, "e" * 64, 3, required - 1)
            self.assertFalse((self.directory(3) / "used.json").exists())
            marker = guard.consume(self.root, self.grant, auth, "e" * 64, 3, required)
            self.assertEqual(marker["retained_logical_bytes"], guard.RETAINED_BYTES + 2 * guard.initial.FRESH_BYTES)
            self.assertEqual(marker["prior_retirement"], "unconfirmed"); self.assertEqual(marker["prior_released_bytes"], 0)
            with self.assertRaises(FileExistsError): guard.consume(self.root, self.grant, auth, "e" * 64, 3, required)
        for number, files in old.items():
            for name, raw in files.items(): self.assertEqual(raw, (self.directory(number) / name).read_bytes())

    def test_final_guard_requires_current_launch_and_storage_regressions(self):
        work, receipt = self.proof(); work["spec"]["work_id"] = guard.FINAL_GUARD_WORK
        with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_guard(work, receipt, self.source, guard.FINAL_GUARD_WORK)
        receipt["plan"]["selected"] += [{"id": value} for value in guard.FINAL_CHECKS]
        guard.reviewed_guard(work, receipt, self.source, guard.FINAL_GUARD_WORK)
        for value in guard.FINAL_CHECKS:
            changed = copy.deepcopy(receipt); changed["plan"]["selected"] = [r for r in changed["plan"]["selected"] if r["id"] != value]
            with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_guard(work, changed, self.source, guard.FINAL_GUARD_WORK)

    def test_final_fix_requires_both_reviews_failed_receipts_and_unchanged_product(self):
        state = {"work_items": {}}
        proofs = []
        for work_id in (guard.FINAL_FIX_WORK, guard.RECOVERY_FIX_WORK):
            work, receipt = self.proof(); work["spec"]["work_id"] = work_id
            receipt["receipt_digest"] = digest({k: v for k, v in receipt.items() if k != "receipt_digest"})
            review = work["reviews"][0]; review["receipt_digest"] = receipt["receipt_digest"]
            review["review_digest"] = digest({k: v for k, v in review.items() if k != "review_digest"})
            work["completion"].update(receipt_digest=receipt["receipt_digest"], review_digest=review["review_digest"])
            work["receipts"] = [receipt]; state["work_items"][work_id] = work; proofs.append((receipt, review))
        failures = {}
        for number, work_id in enumerate(guard.FINAL_FAILURES):
            failed = {"qualification": "failed", "source_stable": True, "attempt": number}
            failed["receipt_digest"] = digest(failed); failures[work_id] = failed["receipt_digest"]
            state["work_items"][work_id] = {"receipts": [failed]}
        source_path = self.root / "modules" / "inert.ts"; source_path.parent.mkdir(); source_path.write_bytes(b"inert fixed source")
        auth = {**self.auth, "attempt": 3, "guard_work_id": guard.FINAL_GUARD_WORK, "fix_work_id": guard.FINAL_FIX_WORK}
        with ExitStack() as stack:
            stack.enter_context(patch.object(guard, "ROOT", self.root))
            stack.enter_context(patch.object(guard, "FINAL_PINS", {1: {"grant": digest(self.grant)}}))
            for prefix, (receipt, review) in zip(("FINAL", "RECOVERY"), proofs):
                stack.enter_context(patch.object(guard, prefix + "_FIX_RECEIPT", receipt["receipt_digest"]))
                stack.enter_context(patch.object(guard, prefix + "_FIX_REVIEW", review["review_digest"]))
            stack.enter_context(patch.object(guard, "FINAL_FAILURES", failures))
            stack.enter_context(patch.object(guard, "FINAL_PRODUCT", {"modules/inert.ts": hashlib.sha256(source_path.read_bytes()).hexdigest()}))
            guard.reviewed_fix(state, None, auth, "e" * 64, 3, self.grant)
            for work_id in (guard.FINAL_FIX_WORK, guard.RECOVERY_FIX_WORK):
                work = state["work_items"][work_id]; work["status"] = "active"
                with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_fix(state, None, auth, "e" * 64, 3, self.grant)
                work["status"] = "complete"
                with patch.dict(work["completion"], {"review_digest": "0" * 64}):
                    with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_fix(state, None, auth, "e" * 64, 3, self.grant)
            for work_id in failures:
                with patch.dict(state["work_items"][work_id]["receipts"][0], {"source_stable": False}):
                    with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_fix(state, None, auth, "e" * 64, 3, self.grant)
            source_path.write_bytes(b"changed")
            with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_fix(state, None, auth, "e" * 64, 3, self.grant)

    def test_preserved_retry_requires_exact_completed_fix_review_unchanged_code_and_fresh_guard_checks(self):
        work, receipt = self.proof(); work["spec"]["work_id"] = guard.RECOVERY_FIX_WORK
        receipt["receipt_digest"] = digest({k: v for k, v in receipt.items() if k != "receipt_digest"})
        review = work["reviews"][0]; review["receipt_digest"] = receipt["receipt_digest"]
        review["review_digest"] = digest({k: v for k, v in review.items() if k != "review_digest"})
        work["completion"].update(receipt_digest=receipt["receipt_digest"], review_digest=review["review_digest"]); work["receipts"] = [receipt]
        failed = {"qualification": "failed", "source_stable": True}; failed["receipt_digest"] = digest(failed)
        state = {"work_items": {guard.RECOVERY_FIX_WORK: work, guard.RECOVERY_FAILED_WORK: {"receipts": [failed]}}}
        source_path = self.root / "modules" / "inert.ts"; source_path.parent.mkdir(); source_path.write_bytes(b"synthetic source only")
        auth = {**self.auth, "attempt": 2, "guard_work_id": guard.RECOVERY_GUARD_WORK, "fix_work_id": guard.RECOVERY_FIX_WORK}
        with ExitStack() as stack:
            stack.enter_context(patch.object(guard, "ROOT", self.root))
            stack.enter_context(patch.object(guard, "RECOVERY_PINS", {"grant": digest(self.grant)}))
            stack.enter_context(patch.object(guard, "RECOVERY_FIX_RECEIPT", receipt["receipt_digest"]))
            stack.enter_context(patch.object(guard, "RECOVERY_FIX_REVIEW", review["review_digest"]))
            stack.enter_context(patch.object(guard, "RECOVERY_FAILED_RECEIPT", failed["receipt_digest"]))
            stack.enter_context(patch.object(guard, "RECOVERY_PRODUCT", {"modules/inert.ts": hashlib.sha256(source_path.read_bytes()).hexdigest()}))
            guard.reviewed_fix(state, None, auth, "d" * 64, 2, self.grant)
            work["status"] = "active"
            with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_fix(state, None, auth, "d" * 64, 2, self.grant)
            work["status"] = "complete"; source_path.write_bytes(b"changed")
            with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_fix(state, None, auth, "d" * 64, 2, self.grant)
        owner, current = self.proof(); owner["spec"]["work_id"] = guard.RECOVERY_GUARD_WORK
        with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_guard(owner, current, self.source, guard.RECOVERY_GUARD_WORK)
        current["plan"]["selected"] += [{"id": value} for value in guard.RECOVERY_CHECKS]
        guard.reviewed_guard(owner, current, self.source, guard.RECOVERY_GUARD_WORK)

    def test_retry_requires_completed_tested_separately_reviewed_relevant_fix(self):
        work, receipt = self.proof(); receipt["plan"]["changed_paths"] = [guard.RUNNERS["desktop"]]
        work["spec"]["work_id"] = "reviewed-fix-r1"
        auth = {**self.auth, "attempt": 2, "fix_work_id": "reviewed-fix-r1"}
        class Manager:
            def current_receipt(inner, selected): return receipt
        state = {"work_items": {"reviewed-fix-r1": work}}
        guard.reviewed_fix(state, Manager(), auth, self.source, 2)
        for changes in (["docs/README.md"], [catalog.PUBLIC_MODEL_VERIFICATION_GUARD], ["modules/example.unit.test.ts"]):
            receipt["plan"]["changed_paths"] = changes
            with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_fix(state, Manager(), auth, self.source, 2)
        receipt["plan"]["changed_paths"] = [guard.RUNNERS["desktop"]]; work["status"] = "active"
        with self.assertRaises(guard.initial.AdmissionError): guard.reviewed_fix(state, Manager(), auth, self.source, 2)

    def test_fixed_main_dispatch_uses_one_original_driver_and_retains_terminal_evidence(self):
        (self.root / guard.DIRECTORY / "grant.json").write_text(json.dumps(self.grant))
        (self.directory(1) / "authorization.json").write_text(json.dumps(self.auth))
        worker = self.root / "python.exe"; worker.write_bytes(b"inert")
        model = self.root / "input"; model.mkdir()
        work, receipt = self.proof()
        trial = {"status": "active", "claim": {"id": "claim"}, "spec": {"work_id": self.auth["trial_work_id"], "authority_ref": guard.AUTHORITY_REF,
            "task_targets": [{"task_id": "qualify-model-workflows-on-hosts", "coverage": "partial-support"}]}}
        class Manager:
            def __init__(inner, root): pass
            def current_receipt(inner, selected): return receipt
            def context(inner, selected): return {"source_digest": self.source}, {"selected": [{"id": guard.CHECK_PREFIX + "1"}]}
        def effect(root, check):
            self.assertEqual(check["argv"], ["node", "--import", "tsx", guard.RUNNERS["desktop"]]); self.assertEqual(check["timeout"], 690)
            directory = root / guard.initial.DIAGNOSTICS; directory.mkdir(parents=True)
            (directory / ("f" * 32 + ".json")).write_text(json.dumps(self.facts))
            return self.execution(1, True)
        with ExitStack() as stack:
            stack.enter_context(patch.object(guard, "ROOT", self.root)); stack.enter_context(patch.object(guard.initial, "platform_supported", return_value=True))
            stack.enter_context(patch.object(guard.sys, "argv", ["guard", "1"]))
            stack.enter_context(patch.object(guard, "snapshot", return_value={"source_digest": self.source}))
            records = stack.enter_context(patch.object(guard, "Records")); records.return_value.load.return_value = {"work_items": {self.auth["guard_work_id"]: work, self.auth["trial_work_id"]: trial}}
            stack.enter_context(patch.object(guard, "Work", Manager)); stack.enter_context(patch.object(guard, "retained_history"))
            execute = stack.enter_context(patch.object(guard, "execute", side_effect=effect))
            stack.enter_context(patch.dict(guard.os.environ, {"ASB_HEADLESS_TRAINING_TEST_PYTHON": str(worker), "ASB_HEADLESS_TRAINING_TEST_INPUT": str(model)}))
            stack.enter_context(patch.object(guard.shutil, "disk_usage", return_value=type("Disk", (), {"free": 1024 ** 3})()))
            with redirect_stdout(io.StringIO()): self.assertEqual(guard.main(), 0); self.assertEqual(guard.main(), 1)
            self.assertEqual(execute.call_count, 1)
        result = json.loads((self.directory(1) / "result.json").read_text()); self.assertEqual(result["status"], "passed")
        self.assertFalse(result["model_quality_tested"]); self.assertEqual(result["prior_released_bytes"], 0)

    def test_all_actual_checks_remain_explicit_only(self):
        automatic = catalog.plan(ROOT, list(catalog.PUBLIC_MODEL_HOST_PROFILE_SCOPE), ["control-plane"], "a" * 64)
        ids = {r["id"] for r in automatic["selected"]}
        for number in range(1, 4):
            actual = next(r for r in catalog.definitions(ROOT) if r["id"] == guard.CHECK_PREFIX + str(number))
            self.assertNotIn(actual["id"], ids); self.assertEqual(actual["argv"][-1], str(number))


if __name__ == "__main__": unittest.main()
