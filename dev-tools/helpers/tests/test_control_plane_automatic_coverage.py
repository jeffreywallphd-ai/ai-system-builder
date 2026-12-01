"""Conservative shared-root coverage and fresh deferred support checks."""
from pathlib import Path
import stat
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog
from control_plane.contracts import ControlError


class AutomaticCoverageTests(unittest.TestCase):
    def selected(self, paths, required=("architecture",)):
        return {row["id"]: row for row in catalog.plan(ROOT, list(paths), list(required), "a" * 64)["selected"]}

    def test_explicit_finite_repair_checkpoint_never_replaces_generic_or_unknown_final_coverage(self):
        paths=list(catalog.CONTROLLER_REPAIR_SCOPE)
        required=("controller-repair-unit","scoped-roadmaps-view","documentation","agent-support")
        rows=self.selected(paths,required)
        self.assertEqual(rows["controller-repair-unit"]["argv"],[catalog.sys.executable,"-B",
            "dev-tools/helpers/run_control_plane_tests.py","--profile","controller-repair"])
        self.assertEqual(rows["controller-repair-unit"]["timeout"],1200)
        for name in ("control-plane","focused-tests","review-site"):self.assertNotIn(name,rows)
        self.assertNotIn("controller-repair-unit",self.selected(paths))
        default=next(row["argv"] for row in catalog.definitions(ROOT) if row["id"]=="control-plane")
        for changed,checks in ((paths,(*required,"control-plane")),(paths,(*required,"focused-tests")),
                (paths+["modules/unknown.ts"],required),
                ([path for path in paths if path!=catalog.AUTOMATIC_COVERAGE_REPAIR_SCOPE[1]],required)):
            self.assertEqual(self.selected(changed,checks)["control-plane"]["argv"],default)
        self.assertIn("review-site",self.selected(paths,(*required,"review-site")))
        with patch.object(catalog,"_automatic_files_available",return_value=False):
            self.assertEqual(self.selected(paths,required)["control-plane"]["argv"],default)

    def test_shared_controller_only_source_cannot_borrow_an_unrelated_feature_program(self):
        default=next(row["argv"] for row in catalog.definitions(ROOT) if row["id"]=="control-plane")
        for source in ("catalog","work","candidate","records","storage","execution"):
            path="dev-tools/helpers/control_plane/"+source+".py"
            self.assertEqual(self.selected([path])["control-plane"]["argv"],default)
            self.assertEqual(self.selected([path,"dev-tools/README.md"])["control-plane"]["argv"],default)

    def test_shared_support_does_not_silently_own_a_host_barrel_wire_or_journey(self):
        for path in (
                "modules/hosts/desktop/composition/composeDesktopHost.ts",
                "modules/hosts/server/composition/composeServerHost.ts",
                "modules/contracts/headless/index.ts",
                "modules/contracts/headless/headless-plan-step-wire.ts",
                "modules/hosts/shared/composition/headlessTrainingPlanInputs.ts",
                "modules/adapters/runtime/python/worker/app.py",
                "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
                "modules/hosts/shared/composition/headlessModelTrainingExecution.ts",
                "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts"):
            with self.subTest(path=path):
                self.assertIn("focused-tests", self.selected([path]))
        paired = ["apps/desktop/src/main/desktopHeadlessPairingIpc.ts",
                  "modules/hosts/desktop/composition/composeDesktopHost.ts"]
        self.assertIn("focused-tests", self.selected(paired))
        self.assertNotIn("focused-tests", self.selected(paired, ("architecture", "headless-desktop-activation")))

    def test_dedicated_asset_still_gets_its_full_real_regressions_and_explicit_scope_is_preserved(self):
        source = "modules/hosts/shared/composition/headlessAssetPlanInputs.ts"
        check = "headless-asset-plan-inputs-public-unit"
        rows = self.selected([source])
        self.assertIn(check, rows)
        self.assertNotIn("focused-tests", rows)
        self.assertIn("modules/adapters/transport/headless-mcp/tests/headless-asset-plan-inputs.unit.test.ts", rows[check]["argv"])
        root = "modules/hosts/desktop/composition/composeDesktopHost.ts"
        self.assertNotIn(root, catalog._profile_coverage_sources(check, set()))
        self.assertIn(root, catalog._profile_coverage_sources(check, {check}))
        self.assertIn("focused-tests", self.selected([source], ("architecture", "focused-tests")))
        self.assertIn("focused-tests", self.selected([source, "modules/hosts/shared/composition/unknown.ts"]))

    def test_malformed_automatic_metadata_never_expands_explicit_or_automatic_credit(self):
        name = "headless-asset-plan-inputs-public-unit"
        original = catalog.PUBLISHED_FORM_CHECKS[name]
        for bad in (None, True, "not-a-list", ("modules/unknown.ts",), (original["sources"][0],) * 2, ({},)):
            with self.subTest(bad=repr(bad)), patch.dict(catalog.PUBLISHED_FORM_CHECKS,
                    {name: {**original, "automatic_coverage_sources": bad}}):
                for explicit in (set(), {name}):
                    with self.assertRaises(ControlError):
                        catalog._profile_coverage_sources(name, explicit)

    def test_deferred_support_is_not_a_cache_and_keeps_every_original_bounded_batch(self):
        names = [f"support/{i}.py" for i in range(17)]
        predicate = catalog._DeferredSupport(ROOT, names)
        names.append("foreign.py")
        observed = []
        available = True
        def inspect(root, check):
            self.assertEqual(root, ROOT)
            batch = check["automatic_required_files"]
            self.assertLessEqual(len(batch), 16)
            observed.extend(batch)
            return available
        with patch.object(catalog, "_automatic_files_available", side_effect=inspect):
            self.assertEqual(observed, [])
            self.assertTrue(bool(predicate))
            self.assertEqual(observed, [f"support/{i}.py" for i in range(17)])
            observed.clear()
            available = False
            self.assertFalse(bool(predicate))
            self.assertEqual(len(observed), 16)
            available = True
            observed.clear()
            self.assertTrue(bool(predicate))
            self.assertEqual(len(observed), 17)

    def test_deferred_real_files_observe_removal_recreation_and_nonregular_leaf(self):
        with tempfile.TemporaryDirectory(prefix="deferred-support-") as directory:
            root = Path(directory)
            names = tuple(f"support/{i}.py" for i in range(17))
            (root / "support").mkdir()
            for name in names:
                (root / name).write_text("# inert\n", encoding="utf-8")
            predicate = catalog._DeferredSupport(root, names)
            self.assertTrue(bool(predicate))
            target = root / names[-1]
            target.unlink()
            self.assertFalse(bool(predicate))
            target.mkdir()
            self.assertFalse(bool(predicate))
            target.rmdir()
            target.write_text("# new inert file\n", encoding="utf-8")
            self.assertTrue(bool(predicate))

    def test_unrelated_plan_does_not_read_unused_support_trees(self):
        original = catalog._automatic_files_available
        with patch.object(catalog, "_automatic_files_available", wraps=original) as inspect:
            self.assertIn("focused-tests", self.selected(["modules/unknown.ts"]))
        # The unrelated existing two-file archive readiness check is unchanged.
        for call in inspect.call_args_list:
            self.assertEqual(call.args[1]["automatic_required_files"], (
                "dev-tools/helpers/tests/test_control_plane_archives.py",
                "dev-tools/helpers/tests/test_control_plane_journal_capacity.py"))

    def test_repair_runs_whole_controller_without_masking_unknown_or_explicit_checks(self):
        self.assertEqual(catalog.AUTOMATIC_COVERAGE_REPAIR_SCOPE[:2],(
            'dev-tools/helpers/control_plane/catalog.py',
            'dev-tools/helpers/tests/test_control_plane_automatic_coverage.py'))
        paths = list(catalog.AUTOMATIC_COVERAGE_REPAIR_SCOPE)
        required = ("control-plane", "scoped-roadmaps-view", "documentation", "agent-support")
        rows = self.selected(paths, required)
        self.assertNotIn("focused-tests", rows)
        self.assertNotIn("review-site", rows)
        self.assertNotIn("-k", rows["control-plane"]["argv"])
        self.assertEqual(rows["control-plane"]["timeout"], 1500)
        self.assertIn("focused-tests", self.selected(paths, (*required, "focused-tests")))
        self.assertIn("review-site", self.selected(paths, (*required, "review-site")))
        self.assertIn("focused-tests", self.selected(paths + ["modules/unknown.ts"], required))
        with patch.object(catalog, "_automatic_files_available", return_value=False):
            fallback = self.selected(paths, required)
        self.assertIn("review-site", fallback)
        self.assertNotIn("-k", fallback["control-plane"]["argv"])
        self.assertEqual(fallback["control-plane"]["timeout"], 1500)

    def test_repair_support_requires_the_final_bounded_batch(self):
        support=catalog.AUTOMATIC_COVERAGE_REPAIR_SUPPORT+(
            'dev-tools/helpers/control_plane/usage_local.py','dev-tools/helpers/control_plane/storage.py')
        self.assertEqual(len(support),17)
        paths=list(catalog.AUTOMATIC_COVERAGE_REPAIR_SCOPE)
        required=('control-plane','scoped-roadmaps-view','documentation','agent-support')
        original=catalog._automatic_files_available
        with patch.object(catalog,'AUTOMATIC_COVERAGE_REPAIR_SUPPORT',support):
            with patch.object(catalog,'_automatic_files_available',wraps=original) as observed:
                rows=self.selected(paths,required)
            self.assertNotIn('focused-tests',rows);self.assertNotIn('review-site',rows)
            batches=[call.args[1]['automatic_required_files'] for call in observed.call_args_list]
            self.assertTrue(all(len(batch)<=16 for batch in batches))
            self.assertIn(support[:16],batches);self.assertIn(support[16:],batches)
            real_lstat=Path.lstat;target=ROOT/support[-1]
            for kind in ('missing','nonregular'):
                def unavailable(item,*args,**kwargs):
                    if item==target:
                        if kind=='missing':raise FileNotFoundError('Synthetic final support entry.')
                        return SimpleNamespace(st_mode=stat.S_IFDIR,st_file_attributes=0)
                    return real_lstat(item,*args,**kwargs)
                with self.subTest(kind=kind),patch.object(Path,'lstat',new=unavailable):
                    fallback=self.selected(paths,required)
                # Another independent owner may remove focused-tests; this
                # unavailable support must retain the complete review wrapper.
                self.assertIn('review-site',fallback)
                self.assertEqual(fallback['control-plane']['argv'],rows['control-plane']['argv'])


if __name__ == "__main__":
    unittest.main()
