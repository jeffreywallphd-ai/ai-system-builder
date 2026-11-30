"""Inert recheck cases reuse the complete finite protocol; never start a model."""
import copy
import hashlib
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog
from control_plane.common import digest
import importlib.util


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    return module


renewal = load("recheck_subject", ROOT / catalog.PUBLIC_MODEL_RECHECK_GUARD)
guard = renewal.profile
fixtures = load("recheck_inert_protocol", Path(__file__).with_name("test_control_plane_public_model_continuation.py"))
fixtures.continuation = renewal; fixtures.guard = guard; fixtures.fixtures.guard = guard
base = fixtures.PublicModelContinuationTests


class PublicModelRecheckTests(base):
    def test_fixed_main(self):
        # The existing finite-driver fixture supplies inert grant/trial owners.
        # The separately tested pinned-storage proof is another inert owner here.
        with patch.object(renewal, "reviewed_storage_fix"):
            fixtures.fixtures.PublicModelVerificationTests.test_fixed_main_dispatch_uses_one_original_driver_and_retains_terminal_evidence(self)

    def test_original_authority_namespace_and_unknown_closure_are_unchanged(self):
        old = renewal.historical
        self.assertNotEqual(old.DIRECTORY, guard.DIRECTORY); self.assertNotEqual(old.AUTHORITY_REF, guard.AUTHORITY_REF)
        self.assertEqual(guard.RETAINED_BYTES, 14 * 32 * 1024 ** 2)
        self.assertEqual(guard.initial.MINIMUM_FREE + guard.RETAINED_BYTES + guard.initial.FRESH_BYTES, 608 * 1024 ** 2)
        with self.assertRaises(Exception): old.validate_grant(self.grant)
        self.assertFalse(guard.preserved_slot_one(self.grant, self.auth, {}, {}, 2))

    def test_routing_is_source_only_and_unknown_partial_explicit_or_missing_keeps_fallback(self):
        def select(paths, required=("architecture",)):
            return {c["id"]: c for c in catalog.plan(ROOT, paths, list(required), self.source)["selected"]}
        paths = list(catalog.PUBLIC_MODEL_RECHECK_SCOPE); rows = select(paths)
        self.assertIn(guard.UNIT_ID, rows)
        self.assertIn("test_control_plane_public_model_recheck.", rows["control-plane"]["argv"])
        for number in range(1, 4):
            self.assertNotIn(guard.CHECK_PREFIX + str(number), rows)
            actual = select([], (guard.CHECK_PREFIX + str(number),))
            self.assertEqual(actual[guard.CHECK_PREFIX + str(number)]["argv"][-2:], [catalog.PUBLIC_MODEL_RECHECK_GUARD, str(number)])
        for changed, required in (
            (paths + ['modules/unknown.ts'], ('control-plane',)),
            ([catalog.PUBLIC_MODEL_RECHECK_GUARD], ('control-plane',)),
            (paths, ('control-plane', 'focused-tests')),
            (paths + ['modules/unknown.ts'], ('architecture',)),
            ([catalog.PUBLIC_MODEL_RECHECK_GUARD], ('architecture',)),
        ):
            selected=select(changed,required)
            if 'control-plane' not in selected:
                self.assertNotIn('control-plane',required)
                self.assertEqual(changed,[catalog.PUBLIC_MODEL_RECHECK_GUARD])
                self.assertIn(guard.UNIT_ID,selected)
                continue
            self.assertNotIn("test_control_plane_public_model_recheck.", selected["control-plane"]["argv"])
        with patch.object(catalog, "_automatic_files_available", return_value=False):
            self.assertNotIn("test_control_plane_public_model_recheck.", select(paths)["control-plane"]["argv"])

    def test_exact_reviewed_storage_fix_and_current_product_are_required(self):
        work, receipt = self.proof()
        work["spec"]["work_id"] = renewal.FIX_WORK
        work["completion"]["source_digest"] = self.source
        name = "modules/inert-storage.ts"; target = self.root / name; target.parent.mkdir(); target.write_bytes(b"inert original fix")
        state = {"work_items": {renewal.FIX_WORK: work}}
        # Source proof fixtures have the same integral receipt/review shape as
        # the real records; no local contributor state is read by these tests.
        work["receipts"] = [receipt]
        with patch.object(guard, "ROOT", self.root), patch.object(renewal, "FIX_RECEIPT", receipt["receipt_digest"]), \
            patch.object(renewal, "FIX_REVIEW", work["reviews"][0]["review_digest"]), \
            patch.object(renewal, "FIX_PRODUCT", {name: hashlib.sha256(target.read_bytes()).hexdigest()}):
            renewal.reviewed_storage_fix(state)
            with patch.object(renewal, "reviewed_storage_fix") as proof, patch.object(renewal, "_reviewed_fix"):
                guard.reviewed_fix(state, unittest.mock.Mock(), self.auth, self.source, 1, self.grant)
                proof.assert_called_once_with(state)
            with patch.object(renewal, "reviewed_storage_fix", side_effect=ValueError("Absent fix proof")), \
                patch.object(renewal, "_reviewed_fix"), self.assertRaises(ValueError):
                guard.reviewed_fix(state, unittest.mock.Mock(), self.auth, self.source, 1, self.grant)
            for change in (lambda w: w.update(status="active"), lambda w: w["receipts"][0].update(qualification="failed"),
                lambda w: w["contributors"].append("independent-review"),
                lambda w: w["completion"].update(source_digest="f" * 64),
                lambda w: w["reviews"][0].update(disposition="changes-required")):
                changed = copy.deepcopy(work); change(changed)
                with self.assertRaises(Exception): renewal.reviewed_storage_fix({"work_items": {renewal.FIX_WORK: changed}})
            target.write_bytes(b"different code")
            with self.assertRaises(Exception): renewal.reviewed_storage_fix(state)


del base

if __name__ == "__main__":
    unittest.main()
