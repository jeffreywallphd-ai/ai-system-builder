"""Keep shared image-tool verification executable, bounded and source-complete."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class ImageToolActionsRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    profiles = {"headless-image-tool-actions-unit", "headless-image-tool-actions-types", "headless-image-tool-actions-controller"}
    required = ("headless-image-plan-approval-unit", "headless-image-plan-approval-types", "architecture")
    retained = {"headless-image-import-owner-unit", "headless-image-import-owner-types", "headless-image-plan-approval-legacy-unit",
        "headless-image-plan-approval-server-types", "headless-image-plan-approval-desktop-types",
        "headless-public-approved-build-unit", "headless-public-approved-build-types", "headless-public-approved-build-mcp-types",
        "headless-public-approved-build-server-build", "headless-public-approved-build-thin-build", "headless-public-approved-build-transport",
        "headless-system-build-public-unit", "headless-system-build-public-types", "headless-system-build-public-mcp-types",
        "headless-system-build-public-server-build", "headless-system-build-public-thin-build"}

    def select(self, paths, root=None, required=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths),
            list(self.required if required is None else required), "a" * 64)["selected"]}

    def test_complete_scope_keeps_the_whole_feature_and_original_consumers(self):
        rows = self.select(catalog.IMAGE_TOOL_ACTIONS_SCOPE)
        self.assertLessEqual(self.profiles | self.retained | set(self.required) | {"documentation", "agent-support"}, set(rows))
        self.assertNotIn("control-plane", rows); self.assertNotIn("focused-tests", rows)
        unit = rows["headless-image-tool-actions-unit"]["argv"]
        for path in catalog.IMAGE_TOOL_ACTIONS_TESTS: self.assertIn(path, unit)
        self.assertIn("--test-concurrency=1", unit); self.assertIn("--test-timeout=15000", unit)
        self.assertFalse(any(part.startswith("--test-name-pattern") for part in unit))
        strict = rows["headless-image-tool-actions-types"]["argv"]
        for path in (*catalog.IMAGE_TOOL_ACTIONS_REQUIRED, *[p for p in catalog.IMAGE_TOOL_ACTIONS_TRANSPORT if p.endswith(".ts")]):
            self.assertIn(path, strict)
        self.assertIn("--strict", strict)
        self.assertIn("modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts", rows["headless-public-approved-build-mcp-types"]["argv"])
        self.assertFalse(any("test:all" in part or "completion-" in part for row in rows.values() for part in row["argv"]))

    def test_each_source_and_test_selects_the_complete_feature(self):
        for path in (*catalog.IMAGE_TOOL_ACTIONS_REQUIRED, *catalog.IMAGE_TOOL_ACTIONS_TRANSPORT):
            with self.subTest(path=path): self.assertLessEqual(self.profiles, set(self.select([path])))

    def test_successor_source_adoption_keeps_whole_feature_checks_without_cosmetic_edits(self):
        # Earlier claimed source can already be present in a successor's
        # baseline. Its full fixed source/test cohort must still be checked.
        rows = self.select(catalog.IMAGE_TOOL_ACTIONS_TRIGGER)
        self.assertLessEqual(self.profiles | {"headless-image-import-owner-unit", "headless-image-import-owner-types"}, set(rows))
        self.assertNotIn("control-plane", rows)

    def test_unknown_duplicate_and_explicit_generic_work_preserves_fallback(self):
        scope = catalog.IMAGE_TOOL_ACTIONS_SCOPE
        for paths, required in (([*scope, "modules/hosts/shared/composition/unknown.ts"], self.required),
            ([*scope, scope[0]], self.required), (scope, (*self.required, "control-plane")), (scope, (*self.required, "focused-tests"))):
            rows = self.select(paths, required=required); self.assertIn("control-plane", rows)
            for identity in required: self.assertIn(identity, rows)

    def test_missing_or_nonregular_original_support_denies_scope_narrowing(self):
        groups = (catalog.IMAGE_TOOL_ACTIONS_SUPPORT, catalog.IMAGE_TOOL_ACTIONS_TRANSPORT, catalog.IMAGE_TOOL_ACTIONS_TESTS,
            catalog.IMAGE_IMPORT_OWNER_SUPPORT, catalog.IMAGE_IMPORT_OWNER_ORIGINALS, catalog.IMAGE_IMPORT_APPROVAL_SUPPORT,
            catalog.IMAGE_PLAN_APPROVAL_SUPPORT, catalog.IMAGE_PLAN_APPROVAL_LEGACY_SUPPORT,
            catalog.GENERATED_IMAGE_PUBLICATION_SUPPORT, catalog.IMAGE_CREATE_ONLY_SUPPORT)
        self.assertTrue(all(len(group) <= 16 for group in groups))
        support = {path for group in (*groups, catalog.HEADLESS_BUILD_PLAN_OWNER_REQUIRED, catalog.HEADLESS_APPROVED_BUILD_EXECUTION_REQUIRED,
            catalog.HEADLESS_PUBLIC_APPROVED_BUILD_REQUIRED, catalog.HEADLESS_SYSTEM_BUILD_PUBLIC_REQUIRED) for path in group}
        # Keep Windows fixture paths below MAX_PATH even when the shell's
        # sandbox TEMP path already consumes most of that platform limit.
        temporary = self.root / ".local-codex" / "t"; temporary.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="ita-", dir=temporary) as directory:
            root = Path(directory)
            for name in support:
                p = root / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.select(catalog.IMAGE_TOOL_ACTIONS_SCOPE, root))
            for name in support:
                p = root / name; p.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, nonregular=nonregular):
                        if nonregular: p.mkdir()
                        try:
                            if nonregular and name.startswith("dev-tools/helpers/tests/") and name.endswith(".py"):
                                with self.assertRaises(OSError): self.select(catalog.IMAGE_TOOL_ACTIONS_SCOPE, root)
                            else: self.assertIn("control-plane", self.select(catalog.IMAGE_TOOL_ACTIONS_SCOPE, root))
                        finally:
                            if nonregular: p.rmdir()
                p.write_text("// inert\n", encoding="utf8")


if __name__ == "__main__": unittest.main()
