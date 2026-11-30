"""Inert continuation tests; commands and model effects are always mocked."""
import copy
import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog
from control_plane.common import digest


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    return module


continuation = load("continuation_test_subject", ROOT / catalog.PUBLIC_MODEL_CONTINUATION_GUARD)
guard = continuation.profile
# Reuse inert fixture builders and core protocol cases against a separate module
# instance. This does not modify the original test module or historical guard.
fixtures = load("continuation_protocol_fixtures", Path(__file__).with_name("test_control_plane_public_model_verification.py"))
fixtures.guard = guard
base = fixtures.PublicModelVerificationTests


class PublicModelContinuationTests(unittest.TestCase):
    setUp, tearDown = base.setUp, base.tearDown
    directory, previous, execution = base.directory, base.previous, base.execution
    test_closed_grant = base.test_closed_grant_and_authorization_deny_oversized_budget_profile_command_and_stale_source
    test_interruption = base.test_numbered_consumption_survives_interruption_and_does_not_rearm
    test_failure_then_clean_retry = base.test_next_slot_requires_original_predecessor_closure_but_preserves_failed_operation
    test_unknown_cleanup = base.test_unknown_predecessor_cleanup_denies_new_slot
    test_finite_budget = base.test_three_slots_are_finite_and_all_retained_charges_remain
    test_no_repeat_after_success = base.test_success_and_unchanged_source_cannot_consume_retry_allowance
    test_malformed_terminal = base.test_incomplete_unstable_wrong_execution_and_inconsistent_result_deny_retry
    test_fixed_main = base.test_fixed_main_dispatch_uses_one_original_driver_and_retains_terminal_evidence

    def proof(self):
        work, receipt = fixtures.PublicModelVerificationTests.proof(self)
        receipt["plan"]["selected"] = [{"id": value} for value in sorted(continuation.REQUIRED_CHECKS)]
        receipt["receipt_digest"] = digest({k: v for k, v in receipt.items() if k != "receipt_digest"})
        review = work["reviews"][0]; review["receipt_digest"] = receipt["receipt_digest"]
        review["review_digest"] = digest({k: v for k, v in review.items() if k != "review_digest"})
        work["completion"].update(receipt_digest=receipt["receipt_digest"], review_digest=review["review_digest"])
        return work, receipt

    def test_separate_current_integral_source_proof_excludes_all_effects(self):
        work, receipt = self.proof()
        guard.reviewed_guard(work, receipt, self.source, self.auth["guard_work_id"])
        for change in (lambda w, r: w.update(status="active"), lambda w, r: r.update(source_stable=False),
            lambda w, r: w["contributors"].append("independent-review"), lambda w, r: r.update(source_digest="e" * 64),
            lambda w, r: r["plan"]["selected"].pop(),
            lambda w, r: r["plan"]["selected"].append({"id": "headless-native-controller-ack"}),
            lambda w, r: r.update(receipt_digest="f" * 64)):
            w, r = copy.deepcopy(work), copy.deepcopy(receipt); change(w, r)
            with self.assertRaises(Exception): guard.reviewed_guard(w, r, self.source, self.auth["guard_work_id"])

    def test_original_authority_namespace_and_unknown_closure_are_unchanged(self):
        old = continuation.historical
        self.assertNotEqual(old.DIRECTORY, guard.DIRECTORY)
        self.assertNotEqual(old.AUTHORITY_REF, guard.AUTHORITY_REF)
        self.assertEqual(guard.RETAINED_BYTES, 11 * 32 * 1024 ** 2)
        self.assertEqual(guard.initial.MINIMUM_FREE + guard.RETAINED_BYTES + guard.initial.FRESH_BYTES, 512 * 1024 ** 2)
        with self.assertRaises(Exception): old.validate_grant(self.grant)
        self.assertFalse(guard.preserved_slot_one(self.grant, self.auth, {}, {}, 2))

    def history_fixture(self):
        old = continuation.historical; grant = {"old": True}; state = {"work_items": {}}
        records = {str(guard.ROOT / old.DIRECTORY / "grant.json"): grant}; pins = {}; failures = {}
        for number in range(1, 4):
            work_id = "retained-" + str(number)
            auth, marker = {"trial_work_id": work_id}, {"attempt": number}
            attempt = {"status": "failed", "check_id": old.CHECK_PREFIX + str(number)}
            result = {"source_digest": "c" * 64, "status": "failed", "attempt": attempt,
                "observation": {"originalShutdownConfirmed": False, "freshFixtureRemoved": False}}
            values = {"grant": grant, "authorization": auth, "marker": marker, "result": result}
            pins[number] = {key: digest(value) for key, value in values.items()}
            for name, value in (("authorization.json", auth), ("used.json", marker), ("result.json", result)):
                records[str(guard.ROOT / old.slot(number) / name)] = value
            # Outer Python-guard execution differs from the inner Node driver.
            outer = {**attempt, "command_digest": "d" * 64}
            receipt = {"source_digest": "c" * 64, "qualification": "failed", "source_stable": True, "attempts": [outer]}
            receipt["receipt_digest"] = digest(receipt); failures[work_id] = receipt["receipt_digest"]
            state["work_items"][work_id] = {"receipts": [receipt]}
        return state, records, pins, failures

    def test_each_old_audit_record_and_canonical_failed_receipt_is_preserved(self):
        state, records, pins, failures = self.history_fixture(); old = continuation.historical
        with patch.object(old, "retained_history") as prior, patch.object(old, "validate_grant", side_effect=lambda v: v), \
            patch.object(guard, "read_record", side_effect=lambda root, p: records[str(p)]), \
            patch.object(continuation, "OLD_PINS", pins), patch.object(continuation, "OLD_FAILURES", failures):
            guard.retained_history(state); prior.assert_called_once_with(state)
            for number in pins:
                for key in pins[number]:
                    with patch.dict(pins[number], {key: "0" * 64}), self.assertRaises(Exception): guard.retained_history(state)
            result = records[str(guard.ROOT / old.slot(3) / "result.json")]
            result["observation"]["originalShutdownConfirmed"] = True
            with self.assertRaises(Exception): guard.retained_history(state)
            result["observation"]["originalShutdownConfirmed"] = False
            state["work_items"]["retained-3"]["receipts"][0]["qualification"] = "passed"
            with self.assertRaises(Exception): guard.retained_history(state)

    def test_grant_only_change_is_not_a_causal_retry_fix(self):
        state = {"work_items": {"fix": {}}}; authorization = {"fix_work_id": "fix"}
        manager = unittest.mock.Mock()
        with patch.object(continuation, "_reviewed_fix"):
            for paths, accepted in (([catalog.PUBLIC_MODEL_CONTINUATION_GUARD], False),
                (["modules/runtime.test.ts"], False), (["modules/x/tests/test_owner.py"], False),
                (["modules/x/owner_test.py"], False), (["modules/x/fixtures/inert.ts"], False),
                (["modules/x/tests/owner.unit.ts"], False), (["modules/runtime.ts"], True)):
                manager.current_receipt.return_value = {"plan": {"changed_paths": paths}}
                if accepted: guard.reviewed_fix(state, manager, authorization, self.source, 2)
                else:
                    with self.assertRaises(Exception): guard.reviewed_fix(state, manager, authorization, self.source, 2)

    def test_routing_is_source_only_and_unknown_partial_explicit_or_missing_keeps_fallback(self):
        def select(paths, required=("architecture",)):
            return {c["id"]: c for c in catalog.plan(ROOT, paths, list(required), self.source)["selected"]}
        paths = list(catalog.PUBLIC_MODEL_CONTINUATION_SCOPE)
        rows = select(paths)
        self.assertIn(guard.UNIT_ID, rows)
        self.assertIn("test_control_plane_public_model_continuation.", rows["control-plane"]["argv"])
        for number in range(1, 4):
            self.assertNotIn(guard.CHECK_PREFIX + str(number), rows)
            actual = select([], (guard.CHECK_PREFIX + str(number),))
            self.assertEqual(actual[guard.CHECK_PREFIX + str(number)]["argv"][-2:], [catalog.PUBLIC_MODEL_CONTINUATION_GUARD, str(number)])
        for changed, required in (
            (paths + ['modules/unknown.ts'], ('control-plane',)),
            ([catalog.PUBLIC_MODEL_CONTINUATION_GUARD], ('control-plane',)),
            (paths, ('control-plane', 'focused-tests')),
            (paths + ['modules/unknown.ts'], ('architecture',)),
            ([catalog.PUBLIC_MODEL_CONTINUATION_GUARD], ('architecture',)),
        ):
            selected=select(changed,required)
            if 'control-plane' not in selected:
                self.assertNotIn('control-plane',required)
                self.assertEqual(changed,[catalog.PUBLIC_MODEL_CONTINUATION_GUARD])
                self.assertIn(guard.UNIT_ID,selected)
                continue
            self.assertNotIn("test_control_plane_public_model_continuation.", selected["control-plane"]["argv"])
        with patch.object(catalog, "_automatic_files_available", return_value=False):
            self.assertNotIn("test_control_plane_public_model_continuation.", select(paths)["control-plane"]["argv"])


del base  # unittest must not discover the historical TestCase as a second suite.

if __name__ == "__main__":
    unittest.main()
