"""The full QA envelope never widens unrelated execution authority."""
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog
import run_control_plane_tests as runner
import run_focused_checks as focused
from windows_subprocess import background_process_options as _background_process_options


class FullQaBoundaryTests(unittest.TestCase):
    def definitions(self):
        return {row["id"]: row for row in catalog.definitions(ROOT)}

    def test_exact_node_guard_and_composed_full_envelopes(self):
        # Inspect the actual call with the existing TS parser; do not execute it.
        program = """import fs from 'node:fs'; import ts from 'typescript';
const name='dev-tools/scripts/testing/control-plane-guard.unit.test.mjs';
const tree=ts.createSourceFile(name,fs.readFileSync(name,'utf8'),ts.ScriptTarget.Latest,true);
const rows=[];function visit(n){
 if(ts.isCallExpression(n)&&ts.isIdentifier(n.expression)&&n.expression.text==='spawnSync'){
  const [owner,args,options]=n.arguments;
  if(ts.isArrayLiteralExpression(args)&&args.elements.length===2&&args.elements.every(ts.isStringLiteral)&&args.elements[1].text==='dev-tools/helpers/run_control_plane_tests.py'){
   if(!ts.isIdentifier(owner)||owner.text!=='python'||!ts.isObjectLiteralExpression(options))throw Error('Unexpected owner');
   const timeout=options.properties.find(p=>ts.isPropertyAssignment(p)&&p.name.getText(tree)==='timeout');
   if(!timeout||!ts.isNumericLiteral(timeout.initializer))throw Error('Unexpected arguments');
   rows.push({argv:args.elements.map(x=>x.text),timeout:Number(timeout.initializer.text)});
  }
 }ts.forEachChild(n,visit);
}visit(tree);console.log(JSON.stringify(rows));"""
        result = subprocess.run(["node", "--input-type=module", "--eval", program],
                                cwd=ROOT, capture_output=True, text=True, timeout=15, **_background_process_options())
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), [{"argv": ["-B", "dev-tools/helpers/run_control_plane_tests.py"], "timeout": 1500000}])
        rows = self.definitions()
        self.assertEqual(rows["control-plane"]["argv"], [sys.executable, "-B", "dev-tools/helpers/run_control_plane_tests.py"])
        self.assertEqual((rows["control-plane"]["timeout"], runner.FULL_SECONDS,
                          runner.FULL_SECONDS-runner.CLEANUP_SECONDS), (1500, 1470, 1440))
        self.assertEqual(rows["review-site"]["argv"], [sys.executable, "-B", "dev-tools/helpers/run_focused_checks.py", "--profile", "review-site"])
        self.assertEqual(focused.profile_command_timeout("review-site", argv=list(focused.REVIEW_SITE_FULL_COMMAND)), 1530)
        self.assertEqual(rows["review-site"]["timeout"], 1560)
        self.assertEqual(rows["completion-standardande2e"]["timeout"], 2100)
        self.assertEqual(rows["completion-standardande2e"]["argv"],
                         ["node", "dev-tools/scripts/testing/run-test-suite.mjs", "--suite=standardande2e"])
        self.assertEqual(rows["completion-all"]["timeout"], 1800)

    def test_filtered_commands_never_borrow_the_full_allowance(self):
        paths = list(catalog.ASSET_PLAN_PUBLIC_SCOPE)
        generic = self.definitions()["control-plane"]
        for changed, required, expected in ((paths, ["architecture"], 1200),
                (paths, ["control-plane"], 1500),
                (paths+["modules/unknown.ts"], ["architecture"], 1500)):
            selected = {row["id"]: row for row in catalog.plan(ROOT, changed, required, "a"*64)["selected"]}
            actual = selected["control-plane"]
            self.assertEqual(actual["timeout"], expected)
            if expected == 1500:
                self.assertEqual(actual["argv"], generic["argv"])
            else:
                self.assertNotEqual(actual["argv"], generic["argv"])
                self.assertIn("-k", actual["argv"])

    def test_review_wrapper_requires_exact_source_owned_command(self):
        actual = focused.profile_commands(ROOT, "review-site")
        command = list(focused.REVIEW_SITE_FULL_COMMAND)
        self.assertEqual(actual, [command])
        config = json.loads((ROOT/"dev-tools/config/contributor-check-profiles.json").read_text())
        profile = config["profiles"]["review-site"]
        self.assertEqual(sorted(profile["test_paths"]), command[5:])
        self.assertTrue(set(profile["test_paths"]) <= set(profile["source_paths"]))
        with patch.object(sys, "argv", ["focused", "--profile", "review-site"]), \
                patch.object(focused, "profile_commands", return_value=[command]), \
                patch.object(focused.subprocess, "run", return_value=type("Result", (), {"returncode": 0})()) as run:
            self.assertEqual(focused.main(), 0)
            self.assertEqual(run.call_args.kwargs["timeout"], 1530)
            self.assertEqual(run.call_args.args[0], command)

    def test_direct_dom_wrappers_keep_their_original_catalog_limit(self):
        generic = self.definitions()["review-site"]
        for paths, required in ((list(catalog.SCOPED_METRICS_SCOPE), ["scoped-metrics", "review-site"]),
                (list(catalog.STORY_VIEW_SCOPE), ["story-task-view", "review-site"]),
                (list(catalog.TOKEN_PHASE_SCOPE), ["architecture", "review-site"])):
            selected = {row["id"]: row for row in catalog.plan(ROOT, paths, required, "a"*64)["selected"]}
            actual = selected["review-site"]
            self.assertEqual(actual["timeout"], 1260)
            self.assertNotEqual(actual["argv"], generic["argv"])
            self.assertTrue(any(arg.startswith("--test-skip-pattern=") for arg in actual["argv"]))
        for paths in ([], ["modules/unknown.ts"]):
            selected = {row["id"]: row for row in catalog.plan(ROOT, paths, ["review-site"], "a"*64)["selected"]}
            self.assertEqual(selected["review-site"]["argv"], generic["argv"])
            self.assertEqual(selected["review-site"]["timeout"], 1560)

    def test_names_unknown_argv_and_mixed_selection_keep_generic_bounds(self):
        command = list(focused.REVIEW_SITE_FULL_COMMAND)
        for argv in (None, " ".join(command), [], command[:-1], command+["foreign.test.mjs"],
                     ["node", "--test", "--", command[-1]], [*command[:-1], "dev-tools/foreign.test.mjs"],
                     [True, *command[1:]]):
            self.assertEqual(focused.profile_command_timeout("review-site", argv=argv), 270)
        self.assertEqual(focused.profile_command_timeout("review-site.other", argv=command), 270)
        self.assertEqual(focused.profile_command_timeout("functionality-outcomes", argv=command), 270)
        self.assertEqual(focused.profile_command_timeout("review-site", argv=command, regression_test=command[-1]), 270)
        self.assertEqual(focused.profile_command_timeout(None, regression_test="modules/adapters/runtime/python/worker/tests/test_train_model_task.py"), 570)

    def test_repair_metrics_portable_and_worker_limits_stay_fixed(self):
        rows = self.definitions()
        self.assertEqual((runner.CONTROLLER_REPAIR_SECONDS, rows["controller-repair-unit"]["timeout"]), (1170, 1200))
        self.assertEqual((runner.METRICS_SECONDS, rows["scoped-metrics"]["timeout"]), (270, 300))
        self.assertEqual(runner.LEGACY_FULL_SECONDS, 600)
        self.assertEqual(rows["model-training-worker-unit"]["timeout"], 600)
        self.assertIsNone(runner._profile_modules("full"))
        with patch.object(runner.subprocess, "Popen") as spawn:
            for profile, seconds in (("full", 1471), ("controller-repair", 1171), ("scoped-metrics", 271)):
                with self.assertRaises(ValueError):
                    runner.run(ROOT, profile, seconds=seconds)
            spawn.assert_not_called()

    def test_explicit_boundary_check_runs_whole_modules_without_shared_credit(self):
        name = "controller-qa-boundaries-unit"
        profile = catalog.PUBLISHED_FORM_CHECKS[name]
        self.assertEqual(profile["automatic_sources"], ())
        self.assertEqual(catalog._profile_coverage_sources(name, set()), ())
        self.assertEqual(catalog._profile_coverage_sources(name, {name}), profile["sources"])
        command = self.definitions()[name]["argv"]
        self.assertEqual(command[:5], [sys.executable, "-B", "-m", "unittest", "discover"])
        modules = [command[index+1] for index, value in enumerate(command) if value == "-k"]
        self.assertEqual(modules, ["test_control_plane_qa_bounds.", "test_control_plane_runner.",
                                  "test_control_plane_focused.", "test_control_plane_automatic_coverage.",
                                  "test_control_plane_controller_environment.", "test_control_plane_training_storage_budget.",
                                  "test_control_plane_security_status_profile.", "test_control_plane_roadmap_storage.",
                                  "test_control_plane_headless_training_runtime."])
        self.assertEqual(self.definitions()[name]["timeout"], 300)


if __name__ == "__main__":
    unittest.main()
