"""Real-host Asset infrastructure cannot silently stand in for a host run."""
from pathlib import Path
from contextlib import ExitStack
from functools import wraps
import hashlib
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


def known_asset_guard_fixture(method):
    """Test historical routing against explicit fixture bytes, not moving HEAD.

    Real production pins deliberately stay historical and fail conservatively
    when later work changes their original owners. These scoped test-only pins
    let the existing positive and mutation/missing-file cases exercise both
    branches. Nothing updates the production dictionaries or source files.
    """
    @wraps(method)
    def run(self):
        with ExitStack() as stack:
            for name in ("ASSET_APPROVAL_PUBLICATION_GUARDS", "ASSET_OWNED_ARTIFACT_GUARDS"):
                fixture = {path: (hashlib.sha256((self.root / path).read_text(encoding="utf-8").encode()).hexdigest(), ())
                           for path in getattr(catalog, name)}
                stack.enter_context(mock.patch.object(catalog, name, fixture))
            store = catalog.ASSET_REVIEW_ORDER_REQUIRED[0]
            store_fixture = {store: (hashlib.sha256((self.root / store).read_text(encoding="utf-8").encode()).hexdigest(), ())}
            # A complete fixed store is sufficient for these routing cases;
            # unrelated-byte mutations must still fail the real file guard.
            stack.enter_context(mock.patch.object(catalog, "_asset_review_order_only",
                lambda root, paths: catalog._asset_bridge_only(root, paths, store_fixture)))
            return method(self)
    return run


class AssetWorkflowRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {check["id"]: check for check in catalog.plan(root or self.root, list(paths), list(required), "c" * 64)["selected"]}

    def test_infrastructure_runs_helpers_types_and_original_cleanup_tests_only(self):
        for name in catalog.ASSET_WORKFLOW_REQUIRED[:3]:
            checks = self.select([name])
            unit = checks["headless-asset-workflow-journey-unit"]
            self.assertEqual(unit["argv"][1:], ["--import", "tsx", "--test", "--test-concurrency=1", "--",
                catalog.ASSET_WORKFLOW_REQUIRED[2], *catalog.ASSET_WORKFLOW_REQUIRED[-2:]])
            self.assertIn("headless-asset-workflow-journey-types", checks)
            runner = checks["headless-asset-workflow-runner-types"]
            self.assertIn("--strict", runner["argv"])
            self.assertIn(catalog.ASSET_WORKFLOW_REQUIRED[1], runner["argv"])
            self.assertNotIn("headless-managed-asset-workflow-journey", checks)
            for broad in ("completion-all", "headless-model-window-desktop-journey", "headless-bounded-text-feature"):
                self.assertNotIn(broad, checks)

    @known_asset_guard_fixture
    def test_owned_artifact_scope_retains_original_suites_and_guards_broad_host_edits(self):
        checks=self.select(catalog.ASSET_OWNED_ARTIFACT_SCOPE)
        self.assertEqual(checks["headless-owned-asset-artifacts-unit"]["argv"][1:],
            ["--import","tsx","--test","--test-concurrency=1","--",*catalog.ASSET_OWNED_ARTIFACT_TESTS])
        self.assertIn("-B",checks["control-plane"]["argv"])
        self.assertNotIn("discover",checks["control-plane"]["argv"])
        self.assertIn(catalog.ASSET_WORKFLOW_CONTROLLER,checks["control-plane"]["argv"])
        for name in ("headless-asset-draft-public-unit","headless-asset-draft-transition-unit"):
            self.assertIn(name,checks)
        self.assertNotIn("headless-managed-asset-workflow-journey",checks)
        for required in (("control-plane",),("focused-tests",)):
            self.assertNotIn(catalog.ASSET_WORKFLOW_CONTROLLER,self.select(catalog.ASSET_OWNED_ARTIFACT_SCOPE,required)["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="owned-artifact-routing-") as temporary:
            root=Path(temporary)
            names=set(catalog.ASSET_OWNED_ARTIFACT_CODE+catalog.ASSET_OWNED_ARTIFACT_TESTS+catalog.ASSET_WORKFLOW_REQUIRED+
                (catalog.ASSET_WORKFLOW_CONTROLLER,"dev-tools/helpers/tests/test_control_plane_focused.py",
                 "dev-tools/helpers/tests/test_control_plane_managed_model_window.py","dev-tools/config/contributor-check-profiles.json"))
            for name in names:
                target=root/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes((self.root/name).read_bytes())
            self.assertNotIn("discover",self.select(catalog.ASSET_OWNED_ARTIFACT_SCOPE,root=root)["control-plane"]["argv"])
            for name in (catalog.ASSET_OWNED_ARTIFACT_CODE[6], *catalog.ASSET_OWNED_ARTIFACT_CODE[8:]):
                target=root/name; original=target.read_bytes()
                with target.open("a") as out:out.write("\n// unrelated host/authority change\n")
                self.assertNotIn(catalog.ASSET_WORKFLOW_CONTROLLER,self.select(catalog.ASSET_OWNED_ARTIFACT_SCOPE,root=root)["control-plane"]["argv"])
                target.write_bytes(original)
            missing=root/catalog.ASSET_OWNED_ARTIFACT_TESTS[0];missing.unlink()
            self.assertNotIn(catalog.ASSET_WORKFLOW_CONTROLLER,self.select(catalog.ASSET_OWNED_ARTIFACT_SCOPE,root=root)["control-plane"]["argv"])

    def test_desktop_owned_scope_includes_real_sqlite_and_cannot_auto_start_a_host(self):
        checks=self.select(catalog.ASSET_OWNED_ARTIFACT_SCOPE)
        runtime=checks["headless-owned-asset-artifacts-unit"]["argv"]
        types=checks["headless-owned-asset-artifacts-types"]["argv"]
        self.assertIn(catalog.ASSET_OWNED_ARTIFACT_TESTS[-1],runtime)
        self.assertIn(catalog.ASSET_OWNED_ARTIFACT_TESTS[-1],types)
        for name in catalog.ASSET_OWNED_ARTIFACT_CODE[7:]:
            self.assertIn(name,types)
        for name in ("headless-desktop-asset-workflow-journey","headless-managed-asset-workflow-journey","completion-all"):
            self.assertNotIn(name,checks)
        with tempfile.TemporaryDirectory(prefix="desktop-owned-routing-") as temporary:
            root=Path(temporary)
            names=set(catalog.ASSET_OWNED_ARTIFACT_CODE+catalog.ASSET_OWNED_ARTIFACT_TESTS+catalog.ASSET_WORKFLOW_REQUIRED+
                (catalog.ASSET_WORKFLOW_CONTROLLER,"dev-tools/helpers/tests/test_control_plane_focused.py",
                 "dev-tools/helpers/tests/test_control_plane_managed_model_window.py","dev-tools/config/contributor-check-profiles.json"))
            for name in names:
                target=root/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes((self.root/name).read_bytes())
            missing=root/catalog.ASSET_OWNED_ARTIFACT_CODE[7];original=missing.read_bytes();missing.unlink()
            for directory in (False,True):
                if directory:missing.mkdir()
                self.assertNotIn(catalog.ASSET_WORKFLOW_CONTROLLER,self.select(catalog.ASSET_OWNED_ARTIFACT_SCOPE,root=root)["control-plane"]["argv"])
                if directory:missing.rmdir()
            missing.write_bytes(original)

    def test_actual_host_case_requires_explicit_selection_and_keeps_deadline(self):
        case = self.select(catalog.ASSET_WORKFLOW_SCOPE, ("headless-managed-asset-workflow-journey",))["headless-managed-asset-workflow-journey"]
        self.assertEqual(case["argv"][1:], ["--import", "tsx", catalog.ASSET_WORKFLOW_REQUIRED[1]])
        self.assertEqual(case["timeout"], 900)

    def test_desktop_fixture_preparation_cannot_start_an_actual_focused_app(self):
        checks=self.select(catalog.ASSET_DESKTOP_WORKFLOW_SCOPE)
        self.assertEqual(checks["headless-desktop-asset-workflow-profile-unit"]["argv"][1:],
            ["--import","tsx","--test","--test-concurrency=1","--",catalog.ASSET_DESKTOP_WORKFLOW_REQUIRED[3],catalog.ASSET_DESKTOP_WORKFLOW_REQUIRED[7]])
        self.assertIn("headless-desktop-asset-workflow-profile-types",checks)
        self.assertIn(catalog.ASSET_WORKFLOW_CONTROLLER,checks["control-plane"]["argv"])
        for case in ("headless-desktop-asset-workflow-journey","headless-managed-asset-workflow-journey","headless-model-window-desktop-journey","completion-all"):
            self.assertNotIn(case,checks)
        actual=self.select(catalog.ASSET_DESKTOP_WORKFLOW_SCOPE,("headless-desktop-asset-workflow-journey",))["headless-desktop-asset-workflow-journey"]
        self.assertEqual(actual["argv"][1:],["--import","tsx",catalog.ASSET_DESKTOP_WORKFLOW_REQUIRED[0]])
        self.assertEqual(actual["timeout"],900)
        for required in (("control-plane",),("focused-tests",)):
            self.assertNotIn(catalog.ASSET_WORKFLOW_CONTROLLER,self.select(catalog.ASSET_DESKTOP_WORKFLOW_SCOPE,required)["control-plane"]["argv"])

    def test_desktop_profile_unknown_or_missing_support_keeps_generic_checks(self):
        checks=self.select([*catalog.ASSET_DESKTOP_WORKFLOW_SCOPE,"modules/hosts/desktop/composition/composeDesktopHost.ts"])
        self.assertNotIn(catalog.ASSET_WORKFLOW_CONTROLLER,checks["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="desktop-asset-routing-") as temporary:
            root=Path(temporary)
            names=set(catalog.ASSET_DESKTOP_WORKFLOW_REQUIRED+(catalog.ASSET_WORKFLOW_CONTROLLER,
                "dev-tools/helpers/tests/test_control_plane_focused.py","dev-tools/helpers/tests/test_control_plane_managed_model_window.py",
                "dev-tools/config/contributor-check-profiles.json"))
            for name in names:
                target=root/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes((self.root/name).read_bytes())
            self.assertIn(catalog.ASSET_WORKFLOW_CONTROLLER,self.select(catalog.ASSET_DESKTOP_WORKFLOW_SCOPE,root=root)["control-plane"]["argv"])
            (root/catalog.ASSET_DESKTOP_WORKFLOW_REQUIRED[3]).unlink()
            self.assertNotIn(catalog.ASSET_WORKFLOW_CONTROLLER,self.select(catalog.ASSET_DESKTOP_WORKFLOW_SCOPE,root=root)["control-plane"]["argv"])

    def test_explicit_related_controller_case_is_fixed_and_never_replaces_generic_requests(self):
        identity = "headless-asset-workflow-control-unit"
        self.assertNotIn(identity, self.select(catalog.ASSET_WORKFLOW_SCOPE))
        checks = self.select(catalog.ASSET_REVIEW_ORDER_SCOPE, (identity,))
        self.assertEqual(checks[identity]["argv"], [sys.executable, "-B", "-m", "unittest", catalog.ASSET_WORKFLOW_CONTROLLER,
            "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_managed_model_window.py"])
        self.assertNotIn("headless-managed-asset-workflow-journey", checks)
        generic = self.select(catalog.ASSET_REVIEW_ORDER_SCOPE, (identity, "control-plane"))
        self.assertNotIn("-k", generic["control-plane"]["argv"])

    def test_controller_narrowing_requires_the_exact_known_complete_scope(self):
        self.assertIn("-k", self.select(catalog.ASSET_WORKFLOW_SCOPE)["control-plane"]["argv"])
        for paths, required in (([*catalog.ASSET_WORKFLOW_SCOPE, "modules/ui/shared/unknown.ts"], ("architecture",)),
                                (catalog.ASSET_WORKFLOW_SCOPE, ("focused-tests",)),
                                (catalog.ASSET_WORKFLOW_SCOPE, ("control-plane",))):
            checks = self.select(paths, required)
            self.assertNotIn("-k", checks["control-plane"]["argv"])

    def test_missing_nonregular_dependencies_keep_conservative_coverage(self):
        with tempfile.TemporaryDirectory(prefix="asset-workflow-routing-") as temporary:
            root = Path(temporary)
            configuration = "dev-tools/config/contributor-check-profiles.json"
            target = root / configuration; target.parent.mkdir(parents=True)
            target.write_bytes((self.root / configuration).read_bytes())
            for name in (*catalog.ASSET_WORKFLOW_REQUIRED, catalog.ASSET_WORKFLOW_CONTROLLER,
                         "dev-tools/helpers/tests/test_control_plane_focused.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n")
            for name in catalog.ASSET_WORKFLOW_REQUIRED:
                target = root / name; target.unlink()
                for directory in (False, True):
                    if directory: target.mkdir()
                    checks = self.select(catalog.ASSET_WORKFLOW_SCOPE, root=root)
                    self.assertNotIn("headless-asset-workflow-journey-unit", checks)
                    self.assertNotIn("-k", checks["control-plane"]["argv"])
                    if directory: target.rmdir()
                target.write_text("// inert\n")

    def test_other_fixture_changes_cannot_borrow_the_bounded_extension(self):
        with tempfile.TemporaryDirectory(prefix="asset-workflow-fixture-routing-") as temporary:
            root = Path(temporary)
            configuration = "dev-tools/config/contributor-check-profiles.json"
            target = root / configuration; target.parent.mkdir(parents=True)
            target.write_bytes((self.root / configuration).read_bytes())
            for name in (*catalog.ASSET_WORKFLOW_REQUIRED, catalog.ASSET_WORKFLOW_CONTROLLER,
                         "dev-tools/helpers/tests/test_control_plane_focused.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n")
            target = root / catalog.ASSET_WORKFLOW_REQUIRED[3]
            target.write_bytes((self.root / catalog.ASSET_WORKFLOW_REQUIRED[3]).read_bytes())
            self.assertIn("-k", self.select(catalog.ASSET_WORKFLOW_SCOPE, root=root)["control-plane"]["argv"])
            with target.open("a") as stream: stream.write("\n// another fixture change\n")
            self.assertNotIn("-k", self.select(catalog.ASSET_WORKFLOW_SCOPE, root=root)["control-plane"]["argv"])

    @known_asset_guard_fixture
    def test_asset_storage_fix_runs_related_original_suites_and_strict_types(self):
        checks = self.select(catalog.ASSET_REVIEW_ORDER_SCOPE)
        unit = checks["headless-asset-review-order-unit"]
        self.assertEqual(unit["argv"][1:], ["--import", "tsx", "--test", "--test-concurrency=1", "--",
            *catalog.ASSET_REVIEW_ORDER_REQUIRED[1:], catalog.ASSET_WORKFLOW_REQUIRED[2],
            *catalog.ASSET_WORKFLOW_REQUIRED[-2:], *catalog.ASSET_APPROVAL_PUBLICATION_REQUIRED[1:]])
        types = checks["headless-asset-review-order-types"]["argv"]
        self.assertIn("--strict", types)
        for name in catalog.ASSET_REVIEW_ORDER_REQUIRED[:2] + catalog.ASSET_WORKFLOW_REQUIRED[:3] + catalog.ASSET_APPROVAL_PUBLICATION_REQUIRED:
            self.assertIn(name, types)
        self.assertIn("-k", checks["control-plane"]["argv"])
        for broad in ("completion-all", "headless-managed-asset-workflow-journey", "headless-bounded-text-feature"):
            self.assertNotIn(broad, checks)
        for required in (("control-plane",), ("focused-tests",)):
            self.assertNotIn("-k", self.select(catalog.ASSET_REVIEW_ORDER_SCOPE, required)["control-plane"]["argv"])

    @known_asset_guard_fixture
    def test_missing_storage_support_or_unrelated_gate_edits_restore_conservative_coverage(self):
        with tempfile.TemporaryDirectory(prefix="asset-review-order-routing-") as temporary:
            root = Path(temporary)
            names = set(catalog.ASSET_REVIEW_ORDER_REQUIRED + catalog.ASSET_WORKFLOW_REQUIRED + catalog.ASSET_APPROVAL_PUBLICATION_REQUIRED +
                (catalog.ASSET_WORKFLOW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py",
                 "dev-tools/config/contributor-check-profiles.json"))
            for name in names:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            self.assertIn("-k", self.select(catalog.ASSET_REVIEW_ORDER_SCOPE, root=root)["control-plane"]["argv"])
            store = root / catalog.ASSET_REVIEW_ORDER_REQUIRED[0]
            original = store.read_bytes()
            store.write_bytes(original + b"\n// unrelated original authorization change\n")
            self.assertNotIn("-k", self.select(catalog.ASSET_REVIEW_ORDER_SCOPE, root=root)["control-plane"]["argv"])
            store.write_bytes(original)
            owner = root / catalog.ASSET_APPROVAL_PUBLICATION_REQUIRED[0]
            untouched = owner.read_bytes()
            owner.write_bytes(untouched + b"\n// another unrelated approval gate change\n")
            self.assertNotIn("-k", self.select(catalog.ASSET_REVIEW_ORDER_SCOPE, root=root)["control-plane"]["argv"])
            owner.write_bytes(untouched)
            for name in catalog.ASSET_REVIEW_ORDER_REQUIRED + catalog.ASSET_APPROVAL_PUBLICATION_REQUIRED:
                target = root / name; original = target.read_bytes(); target.unlink()
                for directory in (False, True):
                    if directory: target.mkdir()
                    checks = self.select(catalog.ASSET_REVIEW_ORDER_SCOPE, root=root)
                    self.assertNotIn("headless-asset-review-order-unit", checks)
                    self.assertNotIn("-k", checks["control-plane"]["argv"])
                    if directory: target.rmdir()
                target.write_bytes(original)

    def test_fixture_guard_baselines_restore_real_production_pins_even_after_failure(self):
        names = ("ASSET_APPROVAL_PUBLICATION_GUARDS", "ASSET_OWNED_ARTIFACT_GUARDS")
        original = {name: getattr(catalog, name) for name in names}
        outcomes = {name: catalog._asset_bridge_only(self.root, list(guard), guard) for name, guard in original.items()}
        original_store_guard = catalog._asset_review_order_only
        store_outcome = original_store_guard(self.root, list(catalog.ASSET_REVIEW_ORDER_SCOPE))

        @known_asset_guard_fixture
        def exercise(owner):
            for name in names:
                guard = getattr(catalog, name)
                owner.assertIsNot(guard, original[name])
                owner.assertTrue(catalog._asset_bridge_only(owner.root, list(guard), guard))
            owner.assertTrue(catalog._asset_review_order_only(owner.root, list(catalog.ASSET_REVIEW_ORDER_SCOPE)))
            raise RuntimeError("Synthetic fixture failure")

        with self.assertRaisesRegex(RuntimeError, "^Synthetic fixture failure$"):
            exercise(self)
        for name in names:
            self.assertIs(getattr(catalog, name), original[name])
            self.assertEqual(catalog._asset_bridge_only(self.root, list(original[name]), original[name]), outcomes[name])
        self.assertIs(catalog._asset_review_order_only, original_store_guard)
        self.assertEqual(original_store_guard(self.root, list(catalog.ASSET_REVIEW_ORDER_SCOPE)), store_outcome)


if __name__ == "__main__":
    unittest.main()
