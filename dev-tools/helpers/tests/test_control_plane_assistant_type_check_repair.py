"""Check the Assistant source-only type repair's exact admission and fallback."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


ROOT = Path(__file__).resolve().parents[3]
TYPE_CHECKS = sorted(catalog.ASSISTANT_TYPE_CHECK_REPAIR_IDS)
SCOPE = sorted(catalog.ASSISTANT_TYPE_CHECK_REPAIR_SCOPE)
TEST_MODULE = "dev-tools.helpers.tests.test_control_plane_assistant_type_check_repair"


def selected(root=ROOT, paths=SCOPE, required=TYPE_CHECKS):
    return {row["id"]: row for row in catalog.plan(root, list(paths), list(required), "0" * 64)["selected"]}


class AssistantTypeCheckRepairRoutingTests(unittest.TestCase):
    def test_exact_scope_checks_original_strict_programs_and_both_test_owners(self):
        # Exercise the admitted path without binding this regression to a
        # historical snapshot of the full live catalog.
        with patch.object(catalog, "_assistant_type_check_repair_only", return_value=True):
            checks = selected()
        self.assertEqual(set(checks), {*TYPE_CHECKS, "control-plane", "architecture", "agent-support", "documentation",
            *(owner for _, owner, _ in catalog.ASSISTANT_TYPE_CHECK_REPAIR_FIXTURES.values())})
        for check in TYPE_CHECKS:
            for option in ("--noEmit", "--strict", "--resolveJsonModule"):
                self.assertEqual(checks[check]["argv"].count(option), 1)
        for source, (compiler, owner, _) in catalog.ASSISTANT_TYPE_CHECK_REPAIR_FIXTURES.items():
            self.assertIn(source, checks[compiler]["argv"])
            self.assertIn(source, checks[owner]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][-1], TEST_MODULE)

    def test_mixed_partial_or_explicit_generic_scope_cannot_use_the_repair(self):
        cases = (
            (SCOPE[:-1], TYPE_CHECKS),
            (SCOPE + [SCOPE[0]], TYPE_CHECKS),
            (SCOPE + ["apps/desktop/src/main/index.ts"], TYPE_CHECKS),
            (SCOPE, TYPE_CHECKS[:1]),
            (SCOPE, TYPE_CHECKS + ["control-plane"]),
            (SCOPE, TYPE_CHECKS + ["focused-tests"]),
            (SCOPE, TYPE_CHECKS + ["managed-assistant-journey-actual"]),
        )
        for paths, checks in cases:
            with self.subTest(paths=paths, checks=checks):
                with patch.object(catalog, "_assistant_type_check_repair_only") as support:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=checks)["control-plane"]["argv"])
                    support.assert_not_called()

    def test_a_different_catalog_keeps_the_regular_controller(self):
        with patch.object(catalog, "_assistant_type_check_repair_only", return_value=False) as support:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])
            support.assert_called_once_with(ROOT)

    def test_source_guard_rejects_a_missing_fixture_or_an_unrelated_catalog_change(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="assistant-type-repair-", dir=parent) as directory:
            copy = Path(directory)
            for path in SCOPE:
                target = copy / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("fixture\n", encoding="utf-8")
            target = copy / catalog.ASSISTANT_TYPE_CHECK_REPAIR_CATALOG
            original = b"catalog outside the fences\n"
            for label in ("MAINTENANCE", "ROUTING"):
                original += f"# BEGIN ASSISTANT TYPE CHECK {label}\ninside the fence\n# END ASSISTANT TYPE CHECK {label}\n".encode()
            target.write_bytes(original)
            fixture_hash = hashlib.sha256(b"fixture\n").hexdigest()
            catalog_hash = hashlib.sha256(b"catalog outside the fences\n").hexdigest()
            test_fixtures = {name: (compiler, owner, fixture_hash)
                for name, (compiler, owner, _) in catalog.ASSISTANT_TYPE_CHECK_REPAIR_FIXTURES.items()}
            with (patch.object(catalog, "ASSISTANT_TYPE_CHECK_REPAIR_CATALOG_DIGEST", catalog_hash),
                    patch.object(catalog, "ASSISTANT_TYPE_CHECK_REPAIR_FIXTURES", test_fixtures)):
                self.assertTrue(catalog._assistant_type_check_repair_only(copy))
                target.write_bytes(original + b"# unrelated catalog edit\n")
                self.assertFalse(catalog._assistant_type_check_repair_only(copy))
                target.write_bytes(original.replace(b"# END ASSISTANT TYPE CHECK ROUTING\n", b""))
                self.assertFalse(catalog._assistant_type_check_repair_only(copy))
                target.write_bytes(original + b"# BEGIN ASSISTANT TYPE CHECK ROUTING\n")
                self.assertFalse(catalog._assistant_type_check_repair_only(copy))
                target.write_bytes(original)
                fixture = copy / next(iter(test_fixtures))
                fixture.write_bytes(b"changed fixture\n")
                self.assertFalse(catalog._assistant_type_check_repair_only(copy))
                fixture.unlink()
                self.assertFalse(catalog._assistant_type_check_repair_only(copy))
                fixture.mkdir()
                self.assertFalse(catalog._assistant_type_check_repair_only(copy))
