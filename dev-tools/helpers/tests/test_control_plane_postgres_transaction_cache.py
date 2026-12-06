"""Exact ordinary-owned memo changes preserve broad fallback and native opt-in."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class PostgresTransactionCacheRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    required = ("managed-saved-state-postgres-migration", "headless-managed-system-workflow-types", "architecture")

    def select(self, root=None, paths=None, required=None):
        plan = catalog.plan(root or self.root,
            list(catalog.POSTGRES_OWNED_READ_CACHE_SCOPE if paths is None else paths),
            list(self.required if required is None else required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def test_exact_cache_change_runs_store_types_and_controller_without_native(self):
        checks = self.select()
        self.assertEqual(set(checks), set(self.required) | {"documentation", "agent-support", "control-plane"})
        self.assertIn("modules/adapters/persistence/postgres/tests/postgres-database.unit.test.ts",
                      checks["managed-saved-state-postgres-migration"]["argv"])
        self.assertIn("modules/adapters/persistence/postgres/tests/postgres-database.unit.test.ts",
                      checks["headless-managed-system-workflow-types"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_postgres_transaction_cache", checks["control-plane"]["argv"])
        self.assertNotIn("headless-managed-system-workflow-journey", checks)
        self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_explicit_broad_or_unrelated_changes_keep_full_controller(self):
        checks = self.select(required=(*self.required, "control-plane"))
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        checks = self.select(paths=[*catalog.POSTGRES_OWNED_READ_CACHE_SCOPE, "modules/domain/unrelated.ts"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_unknown_bytes_nonregular_guard_and_missing_support_cannot_borrow_scope(self):
        support = tuple(dict.fromkeys(catalog.POSTGRES_OWNED_READ_CACHE_SCOPE + catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED))
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for name in (*support, "dev-tools/config/contributor-check-profiles.json"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])
            for name in catalog.POSTGRES_OWNED_READ_CACHE_GUARDS:
                target = root / name; retained = target.read_bytes()
                target.write_bytes(retained + b"\n// Unknown edit\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])
                target.write_bytes(retained)
            helper = root / "modules/adapters/persistence/postgres/transaction-document-cache.ts"
            retained = helper.read_bytes(); helper.unlink(); helper.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])
            helper.rmdir(); helper.write_bytes(retained)
            beyond_cap = next(name for name in catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED
                              if name not in catalog.MANAGED_SYSTEM_WORKFLOW_AUTOMATIC_REQUIRED)
            (root / beyond_cap).unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
