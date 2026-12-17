from hashlib import sha256
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT = Path(__file__).resolve().parents[3]


class TrainingPortfolioTrialRoutingTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for name in catalog.TRAINING_PORTFOLIO_TRIAL_SCOPE:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            if name in catalog.TRAINING_PORTFOLIO_TRIAL_PINS:
                path.write_bytes((ROOT / name).read_bytes())
            else:
                path.write_text("qualification fixture", encoding="utf-8")
        self.local = ["documentation", "architecture", "agent-support"]

    def select(self, paths, checks):
        plan = catalog.plan(self.root, list(paths), checks, "a" * 64)
        return {row["id"]: row for row in plan["selected"]}

    def test_current_unit_route_keeps_all_local_tests_and_does_not_start_hosts(self):
        checks = self.select(catalog.TRAINING_PORTFOLIO_TRIAL_SCOPE, self.local)
        self.assertEqual(set(checks), catalog.TRAINING_PORTFOLIO_TRIAL_LOCAL)
        self.assertIn(catalog.TRAINING_PORTFOLIO_TRIAL_CONTROLLER, checks["control-plane"]["argv"])
        self.assertEqual(checks[catalog.TRAINING_PORTFOLIO_TRIAL_NODE]["argv"][-len(catalog.TRAINING_PORTFOLIO_TRIAL_NODE_FILES):],
                         list(catalog.TRAINING_PORTFOLIO_TRIAL_NODE_FILES))
        self.assertNotIn(catalog.TRAINING_PORTFOLIO_TRIAL_PREPARE, checks)
        self.assertFalse(set(checks).intersection(catalog.TRAINING_PORTFOLIO_TRIAL_ACTUAL))

    def test_other_existing_checks_remain_selectable(self):
        requested = [*self.local, "focused-tests"]
        checks = self.select(catalog.TRAINING_PORTFOLIO_TRIAL_SCOPE, requested)
        self.assertIn("focused-tests", checks)
        for identity, host in catalog.TRAINING_PORTFOLIO_TRIAL_ACTUAL.items():
            checks = self.select([], [identity])
            self.assertEqual(checks[identity]["argv"][-2:], [catalog.TRAINING_PORTFOLIO_TRIAL_SCRIPT, host])

    def test_reviewed_training_additions_preserve_full_original_fixture_pins(self):
        for name in catalog.TRAINING_PORTFOLIO_TRIAL_PINS:
            target = self.root / name
            exact = target.read_text(encoding="utf-8")
            _, changes = catalog.TRAINING_PORTFOLIO_REFERENCE_REVERSALS[name]
            baseline = exact
            for new, old in changes:
                self.assertEqual(baseline.count(new), 1)
                baseline = baseline.replace(new, old, 1)
            guard = {name: (sha256(baseline.encode()).hexdigest(), ())}
            self.assertTrue(catalog._asset_bridge_only(self.root, [name], guard))
            target.write_text(exact + "\n// changed without a reviewed boundary\n", encoding="utf-8")
            self.assertFalse(catalog._asset_bridge_only(self.root, [name], guard))
            checks = self.select(catalog.TRAINING_PORTFOLIO_TRIAL_SCOPE, self.local)
            self.assertNotIn(catalog.TRAINING_PORTFOLIO_TRIAL_CONTROLLER, checks["control-plane"]["argv"])
            target.write_text(exact, encoding="utf-8")
