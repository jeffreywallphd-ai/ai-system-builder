"""Inert tests: no model, original worker or command is started."""
from contextlib import redirect_stdout, ExitStack
import copy
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog
from control_plane.common import digest
spec = importlib.util.spec_from_file_location("public_model_trial", ROOT / catalog.PUBLIC_MODEL_HOST_TRIAL_GUARD)
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)


class PublicModelHostTrialTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="public-trial-", dir=ROOT / ".local-codex/t")
        self.root = Path(self.temporary.name).resolve()
        self.identity = self.root.lstat()
        self.directory = self.root / guard.DIRECTORY
        self.directory.mkdir(parents=True)
        self.source = "a" * 64
        self.authorization = {"schema_version": "public-model-host-authorization-v1", "authority_ref": guard.AUTHORITY_REF,
            "source_digest": self.source, "guard_work_id": guard.GUARD_WORK, "attempts": 1, "nonce": "b" * 32,
            "limits": dict(guard.LIMITS), "retained_receipts": list(guard._previous.PRIOR)}
        self.facts = {"schema_version": "public-model-host-observation-v1", "status": "passed", "stage": "complete", "observations": 2,
            "progressObservations": 1, "originalShutdownConfirmed": True, "freshFixtureRemoved": True,
            "errorKind": None, "publicCode": None, "modelQualityTested": False}

    def tearDown(self):
        current = self.root.lstat()
        self.assertEqual(self.root.parent, (ROOT / ".local-codex/t").resolve())
        self.assertFalse(self.root.is_symlink())
        self.assertEqual((current.st_dev, current.st_ino), (self.identity.st_dev, self.identity.st_ino))
        self.temporary.cleanup()

    def proof(self):
        receipt = {"source_digest": self.source, "receipt_digest": "c" * 64, "qualification": "passed",
            "plan": {"selected": [{"id": guard.UNIT_ID}]}}
        review = {"disposition": "accepted", "source_digest": self.source, "receipt_digest": receipt["receipt_digest"],
            "invocation_id": "independent-review"}
        review["review_digest"] = digest(review)
        work = {"spec": {"work_id": guard.GUARD_WORK}, "status": "complete", "contributors": ["author"], "reviews": [review],
            "completion": {"receipt_digest": receipt["receipt_digest"], "review_digest": review["review_digest"]}}
        return work, receipt

    def test_authority_cannot_change_source_limits_attempts_history_or_command(self):
        guard.validate_authorization(self.authorization, self.source)
        variants = [{**self.authorization, "attempts": value} for value in (True, 0, 2)]
        variants += [{**self.authorization, key: value} for key, value in (("authority_ref", "other"), ("source_digest", "d" * 64),
            ("guard_work_id", "historical-guard"), ("nonce", "invalid"), ("retained_receipts", []),
            ("limits", {**guard.LIMITS, "maximum_duration_ms": 690001}))]
        variants.append({**self.authorization, "command": "must not run"})
        for value in variants:
            with self.subTest(value=value), self.assertRaises(guard.AdmissionError):
                guard.validate_authorization(value, self.source)
        self.assertFalse((self.directory / "used.json").exists())

    def test_consumed_admission_survives_missing_result_and_never_releases_old_charges(self):
        required = guard.MINIMUM_FREE + guard.RETAINED_BYTES + guard.FRESH_BYTES
        with self.assertRaises(guard.AdmissionError): guard.consume(self.root, self.authorization, self.source, required - 1)
        guard.consume(self.root, self.authorization, self.source, required)
        selected = self.directory / "used.json"
        original = selected.read_bytes()
        with self.assertRaises(FileExistsError): guard.consume(self.root, self.authorization, self.source, required)
        self.assertEqual(selected.read_bytes(), original)
        row = json.loads(original)
        self.assertEqual(row["prior_retirement"], "unconfirmed")
        self.assertEqual(row["prior_released_bytes"], 0)
        self.assertEqual(row["retained_logical_bytes"], guard.RETAINED_BYTES)
        self.assertFalse(row["physical_quota_asserted"])
        self.assertFalse((self.directory / "result.json").exists())

    def test_current_separate_guard_review_is_required_and_cannot_contain_execution(self):
        work, receipt = self.proof()
        guard.reviewed_guard(work, receipt, self.source)
        variants = []
        for mutate in (lambda w, r: w.update(status="active"), lambda w, r: r.update(source_digest="d" * 64),
            lambda w, r: w["contributors"].append("independent-review"), lambda w, r: r.update(qualification="failed"),
            lambda w, r: r["plan"]["selected"].append({"id": guard.CHECK_ID}),
            lambda w, r: w["reviews"][0].update(review_digest="e" * 64)):
            current, candidate = copy.deepcopy(work), copy.deepcopy(receipt)
            mutate(current, candidate)
            variants.append((current, candidate))
        for current, candidate in variants:
            with self.assertRaises(guard.AdmissionError): guard.reviewed_guard(current, candidate, self.source)

    def test_closed_terminal_facts_preserve_false_cleanup_and_deny_private_or_malformed_data(self):
        self.assertEqual(guard.observation(self.facts), self.facts)
        for changed in ({"rawError": "private"}, {"observations": True}, {"observations": 10001}, {"stage": "foreign"},
            {"progressObservations": 3}, {"publicCode": "raw private text"}, {"errorKind": "OSError details"}, {"modelQualityTested": True}):
            with self.subTest(changed=changed), self.assertRaises(guard.AdmissionError): guard.observation({**self.facts, **changed})
        failed = guard.observation({**self.facts, "status": "failed", "originalShutdownConfirmed": False, "freshFixtureRemoved": False})
        self.assertFalse(guard.qualified_result({"status": "passed"}, True, failed))
        for facts in (None, {**self.facts, "originalShutdownConfirmed": False}, {**self.facts, "freshFixtureRemoved": False}):
            self.assertFalse(guard.qualified_result({"status": "passed"}, True, facts))
        self.assertFalse(guard.qualified_result({"status": "timed-out"}, True, self.facts))
        self.assertFalse(guard.qualified_result({"status": "passed"}, False, self.facts))

    def test_only_one_new_regular_bounded_observation_is_read(self):
        directory = self.root / guard.DIAGNOSTICS
        directory.mkdir(parents=True)
        with self.assertRaises(guard.AdmissionError): guard.new_observation(self.root, set())
        selected = directory / ("f" * 32 + ".json")
        selected.write_text(json.dumps(self.facts), encoding="utf8")
        self.assertEqual(guard.new_observation(self.root, set()), self.facts)
        with self.assertRaises(guard.AdmissionError): guard.new_observation(self.root, {selected.name})
        (directory / ("e" * 32 + ".json")).write_text("{}", encoding="utf8")
        with self.assertRaises(guard.AdmissionError): guard.new_observation(self.root, set())

    def test_catalog_keeps_actual_model_execution_explicit_only(self):
        checks = catalog.definitions(ROOT)
        actual = next(row for row in checks if row["id"] == guard.CHECK_ID)
        self.assertNotIn("automatic_sources", actual)
        self.assertEqual(actual["argv"][1:], ["-B", catalog.PUBLIC_MODEL_HOST_TRIAL_GUARD])
        selected = {row["id"] for row in catalog.plan(ROOT, list(catalog.PUBLIC_MODEL_HOST_PROFILE_SCOPE), ["control-plane"], "a" * 64)["selected"]}
        self.assertIn(guard.UNIT_ID, selected)
        self.assertNotIn(guard.CHECK_ID, selected)

    def test_complete_admission_calls_one_fixed_command_with_mocked_effects(self):
        work, receipt = self.proof()
        (self.directory / "authorization.json").write_text(json.dumps(self.authorization), encoding="utf8")
        python = self.root / "python.exe"
        python.write_text("inert", encoding="utf8")
        model = self.root / "model"
        model.mkdir()
        trial = {"status": "active", "claim": {"claim_id": "test-only"},
            "spec": {"task_targets": [{"task_id": "qualify-model-workflows-on-hosts", "coverage": "partial-support"}]}}
        def fixed_effect(root, check):
            self.assertEqual(root, self.root)
            self.assertEqual(check, {"id": guard.CHECK_ID, "argv": ["node", "--import", "tsx", guard.RUNNER], "timeout": 690})
            self.assertEqual(os.environ["ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION"], "1")
            directory = self.root / guard.DIAGNOSTICS
            directory.mkdir(parents=True)
            (directory / ("f" * 32 + ".json")).write_text(json.dumps(self.facts), encoding="utf8")
            return {"status": "passed"}
        with ExitStack() as stack:
            stack.enter_context(patch.object(guard, "ROOT", self.root))
            stack.enter_context(patch.object(guard, "platform_supported", return_value=True))
            stack.enter_context(patch.object(guard.sys, "argv", ["fixed-guard"]))
            stack.enter_context(patch.object(guard, "snapshot", return_value={"source_digest": self.source}))
            records = stack.enter_context(patch.object(guard, "Records"))
            records.return_value.load.return_value = {"work_items": {guard.GUARD_WORK: work, guard.TRIAL_WORK: trial}}
            owner = stack.enter_context(patch.object(guard, "Work"))
            owner.return_value.current_receipt.return_value = receipt
            owner.return_value.context.return_value = ({"source_digest": self.source}, {"selected": [{"id": guard.CHECK_ID}]})
            stack.enter_context(patch.object(guard._previous, "validate_prior_receipts"))
            stack.enter_context(patch.dict(os.environ, {"ASB_HEADLESS_TRAINING_TEST_PYTHON": str(python), "ASB_HEADLESS_TRAINING_TEST_INPUT": str(model)}))
            effect = stack.enter_context(patch.object(guard, "execute", side_effect=fixed_effect))
            with redirect_stdout(io.StringIO()): self.assertEqual(guard.main(), 0)
            self.assertEqual(effect.call_count, 1)
            result = json.loads((self.directory / "result.json").read_text(encoding="utf8"))
            self.assertEqual(result["status"], "passed")
            self.assertFalse(result["model_quality_tested"])
            with redirect_stdout(io.StringIO()): self.assertEqual(guard.main(), 1)
            self.assertEqual(effect.call_count, 1, "A saved result cannot rearm the consumed marker.")


if __name__ == "__main__":
    unittest.main()
