"""Question profiles prove only exact current source; future cohorts are not readiness."""
from pathlib import Path
import copy
import hashlib
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog, user_input_checks as feature
from control_plane.contracts import ControlError


class QuestionCheckTests(unittest.TestCase):
    def definitions(self):
        return {c["id"]: c for c in catalog.definitions(ROOT)}

    def normal_plan(self, paths, required):
        with patch.object(feature, "refine", side_effect=lambda root, paths, required, checks, selected, covered: (selected, covered)):
            return catalog.plan(ROOT, paths, sorted(required), "a" * 64)

    def refine(self, paths=None, required=None):
        checks = catalog.definitions(ROOT)
        original = [c for c in checks if c["id"] in {"documentation", "control-plane", "focused-tests", "system-window-transport-server-build"}]
        coverage = {p: ["control-plane", "focused-tests"] for p in (paths or feature.CONTRACT_SCOPE)}
        return feature.refine(ROOT, list(feature.CONTRACT_SCOPE if paths is None else paths),
            set({"documentation", "architecture", "agent-support"} if required is None else required), checks, original, coverage), original, coverage

    def test_current_shared_additions_preserve_all_original_content_and_routing(self):
        self.assertTrue(feature._shared_only(ROOT))
        restored = "".join(feature.legacy_catalog_lines((ROOT / feature.CATALOG).read_text(encoding="utf-8").splitlines(keepends=True)))
        self.assertEqual(hashlib.sha256(restored.encode()).hexdigest(), feature.BASE_CATALOG_SHA256)
        self.assertTrue(catalog._collector_catalog_only(ROOT), "Keep the pre-existing collector profile guard intact.")

    def test_inventory_is_finite_whole_file_and_contains_no_execution_filters(self):
        definitions = feature.definitions(ROOT)
        self.assertEqual(len(definitions), 31)
        self.assertEqual(len({c["id"] for c in definitions}), 31)
        for family, tests in feature.COHORTS.items():
            for suffix in ("unit", "types"):
                check = next(c for c in definitions if c["id"] == f"user-input-{family}-{suffix}")
                roots = (feature.MCP_TYPE_ROOTS if family == "mcp" else feature.APP_NODE_TYPE_ROOTS if family == "app-node" else
                    feature.DESKTOP_QUESTION_TYPE_ROOTS if family == "desktop-host" else
                    feature.MANAGED_QUESTION_TYPE_ROOTS if family == "managed-host" else tests) if suffix == "types" else tests
                self.assertEqual(check["automatic_required_files"], list(roots))
                self.assertEqual(check["argv"][-len(roots):], list(roots))
                self.assertEqual(check["patterns"], [])
                self.assertFalse(any("test-name" in arg or "test-skip" in arg or "grep" in arg for arg in check["argv"]))
                self.assertTrue(all(t.endswith((".unit.test.ts", ".unit.test.mjs", ".ui.test.tsx", ".integration.test.ts", ".integration.test.mts")) for t in tests))
                self.assertEqual(check["timeout"], 180)
        unit = next(c for c in definitions if c["id"] == "user-input-controller-unit")
        self.assertEqual(unit["argv"][4:], ["dev-tools.helpers.tests.test_control_plane_user_input_checks",
            "dev-tools.helpers.tests.test_control_plane_focused", "dev-tools.helpers.tests.test_control_plane_collector_support"])

    def test_schema_and_combined_scopes_select_only_complete_owned_checks(self):
        for paths in [feature.CONTRACT_SCOPE, (feature.CONTRACT,), feature.CONTRACT_SCOPE + feature.SUPPORT_SCOPE]:
            (selected, coverage), _, _ = self.refine(paths)
            ids = {c["id"] for c in selected}
            expected = {"documentation", "agent-support", "architecture", "user-input-contract-unit", "user-input-contract-types"}
            if set(paths).intersection(feature.SUPPORT_SCOPE):
                expected.add("user-input-controller-unit")
            self.assertEqual(ids, expected)
            self.assertEqual(set(coverage), set(paths))
            for path, owners in coverage.items():
                self.assertTrue(owners and set(owners) <= expected, path)

    def test_current_host_templates_keep_original_owner_and_host_gates(self):
        paths = feature.TEMPLATE_SCOPE
        (selected, coverage), _, _ = self.refine(paths, {"user-input-contract-unit", "user-input-contract-types",
            "user-input-codex-unit", "user-input-codex-types", "user-input-controller-unit", *feature.TEMPLATE_BUILDS,
            "documentation", "agent-support", "architecture"})
        expected = {"documentation", "agent-support", "architecture", "user-input-controller-unit", *feature.TEMPLATE_BUILDS}
        expected |= {f"user-input-{family}-{suffix}" for family in ("contract", "owner", "broker", "wait", "codex", "external", "templates") for suffix in ("unit", "types")}
        self.assertEqual({c["id"] for c in selected}, expected)
        self.assertEqual(set(coverage), set(paths))
        (broad, _), original, _ = self.refine(paths, {"focused-tests"})
        self.assertEqual(broad, original)
        (mixed, _), original, _ = self.refine((*paths, "modules/domain/unrelated.ts"))
        self.assertEqual(mixed, original)
        with patch.object(feature, "_text", side_effect=FileNotFoundError("Synthetic missing current templates")):
            (missing, _), original, _ = self.refine(paths)
            self.assertEqual(missing, original)

    def test_codex_codec_keeps_neutral_and_original_boundary_checks_without_product_trials(self):
        paths = (*feature.CODEX_FILES, *feature.SUPPORT_SCOPE, *feature.CODEX_DOC_SECTIONS)
        (selected, coverage), _, _ = self.refine(paths)
        expected = {"documentation", "agent-support", "architecture", "user-input-contract-unit", "user-input-contract-types",
                    "user-input-codex-unit", "user-input-codex-types", "user-input-controller-unit"}
        self.assertEqual({c["id"] for c in selected}, expected)
        self.assertEqual(set(coverage), set(paths))
        unit = next(c for c in selected if c["id"] == "user-input-codex-unit")
        self.assertEqual(unit["argv"][-3:], list(feature.COHORTS["codex"]))
        self.assertTrue(all(c["timeout"] <= 300 for c in selected if c["id"].startswith("user-input-")))

    def test_codex_missing_support_unknown_scope_or_explicit_broad_checks_retain_original_gates(self):
        paths = (*feature.CODEX_FILES, *feature.SUPPORT_SCOPE, *feature.CODEX_DOC_SECTIONS)
        read = feature._text
        for missing in (*feature.CODEX_FILES, feature.CONTRACT_TEST):
            def source(root, name):
                if name == missing:
                    raise OSError("Synthetic missing codec support")
                return read(root, name)
            with patch.object(feature, "_text", side_effect=source):
                (selected, coverage), original, before = self.refine(paths)
            self.assertEqual(selected, original); self.assertEqual(coverage, before)

        for scope, required in [(paths + ("modules/domain/unrelated.ts",), None),
                                (paths, {"completion-all"}), (paths, {"focused-tests"})]:
            (selected, coverage), original, before = self.refine(scope, required)
            self.assertEqual(selected, original); self.assertEqual(coverage, before)

    def test_mcp_scope_keeps_whole_sdk_stdio_original_owner_and_portable_guidance(self):
        (selected, coverage), _, _ = self.refine(feature.MCP_SCOPE)
        expected = {"documentation", "agent-support", "architecture", "user-input-contract-unit", "user-input-contract-types",
            "user-input-codex-unit", "user-input-codex-types", "user-input-mcp-unit", "user-input-mcp-types", "user-input-controller-unit"}
        self.assertEqual({c["id"] for c in selected}, expected)
        self.assertEqual(set(coverage), set(feature.MCP_SCOPE))
        types = next(c for c in selected if c["id"] == "user-input-mcp-types")
        self.assertEqual(types["argv"][types["argv"].index("--module") + 1], "NodeNext")
        self.assertEqual(types["argv"][-len(feature.MCP_TYPE_ROOTS):], list(feature.MCP_TYPE_ROOTS))
        self.assertTrue(all("completion" not in c["id"] for c in selected))

    def test_mcp_missing_support_or_unknown_scope_never_removes_original_gates(self):
        read = feature._text
        for missing in (*feature.MCP_FILES, *feature.MCP_TYPE_ROOTS, *feature.CODEX_FILES):
            def source(root, name):
                if name == missing:
                    raise OSError("Synthetic missing MCP support")
                return read(root, name)
            with patch.object(feature, "_text", side_effect=source):
                (selected, coverage), original, before = self.refine(feature.MCP_SCOPE)
            self.assertEqual(selected, original); self.assertEqual(coverage, before)
        for paths, required in [(feature.MCP_SCOPE + ("modules/domain/unrelated.ts",), None),
                                (feature.MCP_SCOPE, {"completion-all"}), (feature.MCP_SCOPE, {"focused-tests"})]:
            (selected, coverage), original, before = self.refine(paths, required)
            self.assertEqual(selected, original); self.assertEqual(coverage, before)

    def test_explicit_broad_or_unrelated_requested_checks_are_never_removed(self):
        for required in [{"control-plane"}, {"focused-tests"}, {"completion-all"}, {"system-window-transport-server-build"},
            {"user-input-owner-unit"}, {"user-input-renderer-unit"}, {"contract-family-surface-unit"}]:
            (selected, coverage), original, before = self.refine(required=required)
            self.assertEqual(selected, original); self.assertEqual(coverage, before)

    def test_mixed_unknown_empty_and_duplicate_scopes_retain_original_selection(self):
        for paths in [(), (*feature.CONTRACT_SCOPE, "modules/domain/unrelated.ts"),
            (*feature.CONTRACT_SCOPE, feature.CONTRACT), ("modules/ui/shared/assistant/assistantClient.ts",)]:
            (selected, coverage), original, before = self.refine(paths)
            self.assertEqual(selected, original); self.assertEqual(coverage, before)

    def test_missing_changed_or_aliased_support_cannot_narrow(self):
        source = feature._text
        for missing in (*feature.CONTRACT_SCOPE, *feature.SUPPORT_SCOPE, *feature.ORIGINAL_CONTROLLERS):
            def read(root, name):
                if name == missing:
                    raise OSError("Synthetic missing support")
                return source(root, name)
            with patch.object(feature, "_text", side_effect=read):
                (selected, coverage), original, before = self.refine()
            self.assertEqual(selected, original); self.assertEqual(coverage, before)
        for name in [feature.CATALOG, *feature.SHARED_ADDITIONS]:
            def read(root, current):
                text = source(root, current)
                return "# changed base\n" + text if current == name else text
            with patch.object(feature, "_text", side_effect=read):
                self.assertFalse(feature._shared_only(ROOT), name)
        for name in [feature.HELPER_README, "docs/adr/ADR-0047-headless-system-builder-delegation.md",
            "docs/security/headless-system-builder-threat-model.md"]:
            def read(root, current):
                text = source(root, current)
                return text + "\n## Unrelated new feature\n" if current == name else text
            with patch.object(feature, "_text", side_effect=read):
                self.assertFalse(feature._shared_only(ROOT), name)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder); (root / "file.py").write_text("pass\n", encoding="utf-8")
            self.assertEqual(feature._text(root, "file.py"), "pass\n")
            (root / "directory.py").mkdir()
            with self.assertRaises(ValueError): feature._text(root, "directory.py")
            try: (root / "alias.py").symlink_to(root / "file.py")
            except OSError: pass
            else:
                with self.assertRaises((ValueError, ControlError)): feature._text(root, "alias.py")

    def test_incomplete_or_duplicate_markers_refuse_legacy_compatibility(self):
        original = (ROOT / feature.CATALOG).read_text(encoding="utf-8")
        for region in feature.REGIONS:
            first = f"# BEGIN USER INPUT PROFILE {region}\n"
            last = f"# END USER INPUT PROFILE {region}\n"
            for changed in [original.replace(first, "", 1), original.replace(last, "", 1),
                original + first, original.replace(first, last, 1).replace(last, first, 1)]:
                # The last permutation can leave the original unchanged; only
                # malformed permutations must refuse.
                if changed == original: continue
                with self.assertRaises(ValueError): feature.legacy_catalog_lines(changed.splitlines(keepends=True))
                with patch.object(feature, "legacy_catalog_lines", side_effect=ValueError("Synthetic invalid markers")):
                    self.assertFalse(catalog._collector_catalog_only(ROOT))

    def test_future_and_missing_cohorts_do_not_supply_current_readiness(self):
        checks = self.definitions()
        for family in ("owner", "transport", "renderer"):
            check = checks[f"user-input-{family}-unit"]
            with tempfile.TemporaryDirectory() as folder:
                self.assertFalse(catalog._automatic_files_available(Path(folder), check))
            (selected, _), _, _ = self.refine()
            self.assertNotIn(check["id"], {c["id"] for c in selected})
        current = checks["user-input-contract-unit"]
        self.assertTrue(catalog._automatic_files_available(ROOT, current))
        modified = copy.deepcopy(current); modified["automatic_required_files"].append("missing.test.ts")
        self.assertFalse(catalog._automatic_files_available(ROOT, modified))

    def test_actual_catalog_admits_feature_and_preserves_explicit_full_requests(self):
        paths = list(feature.CONTRACT_SCOPE + feature.SUPPORT_SCOPE)
        plan = catalog.plan(ROOT, paths, ["documentation", "agent-support", "architecture"], "a" * 64)
        self.assertEqual({c["id"] for c in plan["selected"]}, {"documentation", "agent-support", "architecture",
            "user-input-contract-unit", "user-input-contract-types", "user-input-controller-unit"})
        self.assertEqual(set(plan["coverage"]), set(paths))
        full = catalog.plan(ROOT, paths, ["control-plane"], "a" * 64)
        original = self.definitions()["control-plane"]
        self.assertEqual(next(c for c in full["selected"] if c["id"] == "control-plane")["argv"], original["argv"])
        self.assertNotIn("completion-all", {c["id"] for c in full["selected"]})

    def test_installed_owner_uses_current_whole_source_and_contract_checks(self):
        paths = list(feature.OWNER_SCOPE) + [feature.SELF, feature.CONTROLLER_TEST, feature.HELPER_README]
        required = ["documentation", "agent-support", "architecture", "user-input-owner-unit", "user-input-owner-types", "user-input-controller-unit"]
        plan = catalog.plan(ROOT, paths, required, "a" * 64)
        self.assertEqual({c["id"] for c in plan["selected"]}, {"documentation", "agent-support", "architecture",
            "user-input-contract-unit", "user-input-contract-types", "user-input-owner-unit", "user-input-owner-types", "user-input-controller-unit"})
        owner = next(c for c in plan["selected"] if c["id"] == "user-input-owner-unit")
        self.assertEqual(owner["argv"][-1], feature.COHORTS["owner"][0])
        self.assertEqual(len(feature.COHORTS["owner"]), 1, "Do not require unimplemented future answer files.")
        self.assertEqual(set(plan["coverage"]), set(paths))

    def test_broker_uses_whole_related_modules_and_the_existing_contract_owner_guards(self):
        paths = list(dict.fromkeys(feature.BROKER_SCOPE))
        required = {"documentation", "agent-support", "architecture", "user-input-contract-unit", "user-input-contract-types",
            "user-input-owner-unit", "user-input-owner-types", "user-input-controller-unit"}
        plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
        expected = required | {"user-input-broker-unit", "user-input-broker-types"}
        self.assertEqual({c["id"] for c in plan["selected"]}, expected)
        self.assertEqual(set(plan["coverage"]), set(paths))
        self.assertEqual(len(feature.COHORTS["broker"]), 6)
        self.assertIn("modules/hosts/shared/composition/tests/frontier-assistant-controller.unit.test.ts", feature.COHORTS["broker"])
        self.assertIn("dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts", feature.COHORTS["broker"])
        unit = next(c for c in plan["selected"] if c["id"] == "user-input-broker-unit")
        self.assertEqual(unit["argv"][-6:], list(feature.COHORTS["broker"]))
        self.assertTrue(feature._shared_only(ROOT))

    def test_broker_unavailable_support_or_broader_scope_keeps_original_selection(self):
        paths = list(dict.fromkeys(feature.BROKER_SCOPE)); checks = catalog.definitions(ROOT)
        required = {"user-input-contract-unit", "user-input-contract-types", "user-input-owner-unit", "user-input-owner-types"}
        original = [c for c in checks if c["id"] == "control-plane"]; source = feature._text
        for missing in (*feature.OWNER_FILES, *feature.BROKER_FILES, *feature.COHORTS["broker"]):
            def read(root, name):
                if name == missing: raise OSError("Synthetic missing question-broker support")
                return source(root, name)
            with patch.object(feature, "_text", side_effect=read):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original, missing)
        for changed_paths, changed_required in [(paths + ["modules/domain/unrelated.ts"], required), (paths + [paths[0]], required),
            (paths, required | {"completion-all"}), (paths, required | {"control-plane"}), (paths, required | {"focused-tests"}),
            (paths, required | {"contract-family-surface-unit"})]:
            selected, _ = feature.refine(ROOT, changed_paths, changed_required, checks, original, {})
            self.assertEqual(selected, original)

    def test_owner_missing_support_mixed_scope_and_explicit_full_requests_keep_fallback(self):
        checks = catalog.definitions(ROOT); original = [c for c in checks if c["id"] == "control-plane"]
        paths = list(feature.OWNER_SCOPE) + [feature.SELF]
        required = {"user-input-owner-unit", "user-input-owner-types"}
        source = feature._text
        for missing in feature.OWNER_FILES:
            def read(root, name):
                if name == missing: raise OSError("Synthetic missing owner support")
                return source(root, name)
            with patch.object(feature, "_text", side_effect=read):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original)
        for changed_paths, changed_required in [(paths + ["modules/domain/unrelated.ts"], required),
            (paths, required | {"focused-tests"}), (paths, required | {"control-plane"}),
            (paths, required | {"contract-family-surface-unit"})]:
            selected, _ = feature.refine(ROOT, changed_paths, changed_required, checks, original, {})
            self.assertEqual(selected, original)

    def test_transport_uses_all_actual_related_files_and_conservative_fallbacks(self):
        paths = list(dict.fromkeys(feature.TRANSPORT_SCOPE))
        required = {"user-input-transport-unit", "user-input-transport-types", "user-input-controller-unit",
            "documentation", "agent-support", "architecture"}
        plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
        self.assertEqual({c["id"] for c in plan["selected"]}, required | feature.TRANSPORT_BUILDS)
        self.assertEqual(set(plan["coverage"]), set(paths))
        self.assertEqual(len(feature.COHORTS["transport"]), 8)
        for name in feature.COHORTS["transport"]:
            self.assertTrue((ROOT / name).is_file(), name)
        checks = catalog.definitions(ROOT); original = [c for c in checks if c["id"] == "control-plane"]
        source = feature._text
        for missing in (*feature.OWNER_FILES, *feature.TRANSPORT_FILES):
            def read(root, name):
                if name == missing: raise OSError("Synthetic missing transport support")
                return source(root, name)
            with patch.object(feature, "_text", side_effect=read):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original, missing)
        for changed_paths, changed_required in [(paths + ["modules/domain/unrelated.ts"], required),
            (paths, required | {"completion-all"}), (paths, required | {"focused-tests"}),
            (paths, required | {"control-plane"}), (paths, required | {"contract-family-surface-unit"})]:
            selected, _ = feature.refine(ROOT, changed_paths, changed_required, checks, original, {})
            self.assertEqual(selected, original)

    def test_drawer_uses_whole_installed_component_and_original_controller_consumer_checks(self):
        paths = list(dict.fromkeys(feature.RENDERER_SCOPE))
        required = {"user-input-renderer-unit", "user-input-renderer-types", "user-input-controller-unit",
            "documentation", "agent-support", "architecture", *feature.DRAWER_CHECKS, *feature.PERMISSION_CHECKS}
        plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
        self.assertEqual({c["id"] for c in plan["selected"]}, required)
        self.assertEqual(set(plan["coverage"]), set(paths))
        self.assertEqual(len(feature.COHORTS["renderer"]), 3, "Native controls, complete A2UI protocol and renderer parity execute together.")
        by_id = self.definitions()
        for name in feature.DRAWER_CHECKS | feature.PERMISSION_CHECKS:
            self.assertEqual(next(c for c in plan["selected"] if c["id"] == name)["argv"], by_id[name]["argv"])
        checks = catalog.definitions(ROOT); original = [c for c in checks if c["id"] == "control-plane"]
        source = feature._text
        for missing in (*feature.RENDERER_FILES, *feature.PERMISSION_FILES, "modules/ui/shared/components/tests/ModalDialog.unit.test.tsx",
            "modules/contracts/headless/headless-training-resource-policy.ts",
            "apps/thin-client/src/features/assistant/tests/assistant-shell.ui.test.tsx"):
            def read(root, name):
                if name == missing: raise OSError("Synthetic missing drawer support")
                return source(root, name)
            with patch.object(feature, "_text", side_effect=read):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original, missing)
        for changed_paths, changed_required in [(paths + ["modules/domain/unrelated.ts"], required),
            (paths, required | {"completion-all"}), (paths, required | {"focused-tests"}),
            (paths, required | {"control-plane"}), (paths, required | {"contract-family-surface-unit"})]:
            selected, _ = feature.refine(ROOT, changed_paths, changed_required, checks, original, {})
            self.assertEqual(selected, original)

    def test_native_permission_consumers_require_the_explicit_renderer_and_native_type_opt_in(self):
        required = {"documentation", "agent-support", "architecture", *feature.PERMISSION_OPT_IN}
        paths = [feature.PERMISSION_FILES[0], feature.RENDERER_FILES[2]]
        (selected, _), _, _ = self.refine(paths, required)
        self.assertEqual({check["id"] for check in selected}, required | set(feature.DRAWER_CHECKS))
        for missing in feature.PERMISSION_OPT_IN:
            (selected, coverage), original, before = self.refine(paths, required - {missing})
            self.assertEqual(selected, original); self.assertEqual(coverage, before)
        for extra in ("completion-all", "completion-standardande2e", "control-plane", "focused-tests"):
            (selected, coverage), original, before = self.refine(paths, required | {extra})
            self.assertEqual(selected, original); self.assertEqual(coverage, before)

    def test_ordinary_renderer_changes_do_not_borrow_permission_checks(self):
        required = {"documentation", "agent-support", "architecture", "user-input-renderer-unit", "user-input-renderer-types"}
        (selected, _), _, _ = self.refine([feature.RENDERER_FILES[2]], required)
        self.assertEqual({check["id"] for check in selected}, required | set(feature.DRAWER_CHECKS))
        self.assertTrue(set(feature.PERMISSION_CHECKS).isdisjoint(check["id"] for check in selected))

    def test_connected_app_keeps_whole_original_drawer_permission_and_host_checks(self):
        paths = list(feature.APP_SCOPE)
        required = {"documentation", "agent-support", "architecture", "user-input-controller-unit"}
        expected = required | feature.APP_CHECKS | {"user-input-contract-unit", "user-input-contract-types"}
        plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
        self.assertEqual({c["id"] for c in plan["selected"]}, expected)
        self.assertEqual(set(plan["coverage"]), set(paths))
        by_id = self.definitions()
        for name in feature.DRAWER_CHECKS | feature.PERMISSION_CHECKS:
            self.assertEqual(next(c for c in plan["selected"] if c["id"] == name)["argv"], by_id[name]["argv"])
        self.assertIn("apps/desktop/src/preload/tests/exposedApi.unit.test.ts", feature.COHORTS["app-node"])
        self.assertIn("apps/desktop/src/preload/exposedApi.ts", feature.APP_NODE_TYPE_ROOTS)
        self.assertEqual(by_id["user-input-app-ui-unit"]["argv"][1:3], ["dev-tools/helpers/run_vitest_checks.mjs", "--"])
        checks = catalog.definitions(ROOT); original = [c for c in checks if c["id"] == "control-plane"]
        source = feature._text
        for missing in set((*feature.APP_FILES, *feature.COHORTS["app-node"], *feature.COHORTS["app-ui"],
            "modules/contracts/headless/headless-training-resource-policy.ts")):
            def read(root, name):
                if name == missing: raise OSError("Synthetic missing connected-app support")
                return source(root, name)
            with patch.object(feature, "_text", side_effect=read):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original, missing)
        for changed, requested in [(paths + ["modules/domain/unrelated.ts"], required), (paths + [paths[0]], required),
            (paths, required | {"completion-all"}), (paths, required | {"focused-tests"}), (paths, required | {"control-plane"})]:
            selected, _ = feature.refine(ROOT, changed, requested, checks, original, {})
            self.assertEqual(selected, original)

    def test_desktop_question_profile_keeps_real_host_and_original_client_coverage(self):
        paths = list(dict.fromkeys(feature.DESKTOP_QUESTION_SCOPE)); required = {"documentation", "agent-support", "architecture", "user-input-controller-unit"}
        plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
        expected = required | feature.APP_CHECKS | feature.DESKTOP_QUESTION_CHECKS | {"user-input-contract-unit", "user-input-contract-types"}
        self.assertEqual({c["id"] for c in plan["selected"]}, expected)
        real = next(c for c in plan["selected"] if c["id"] == "user-input-desktop-host-journey")
        self.assertEqual(real["timeout"], 900)
        self.assertIn("--workers=1", real["argv"]); self.assertIn("--retries=0", real["argv"])
        self.assertEqual(real["argv"][-1], "packaged-desktop-questions.e2e.spec.ts")
        checks = catalog.definitions(ROOT); original = [c for c in checks if c["id"] == "control-plane"]; source = feature._text
        for missing in (*feature.DESKTOP_QUESTION_TYPE_ROOTS, feature.MCP_TYPE_ROOTS[0],
            "modules/contracts/headless/headless-training-resource-policy.ts", "modules/ui/shared/assistant/AssistantDrawer.tsx"):
            def read(root, name):
                if name == missing: raise OSError("Synthetic missing Desktop question support")
                return source(root, name)
            with patch.object(feature, "_text", side_effect=read):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original, missing)
        for scope, requested in [(paths + [paths[0]], required), (paths + ["modules/domain/unrelated.ts"], required),
            (paths, required | {"completion-all"}), (paths, required | {"control-plane"}), (paths, required | {"focused-tests"})]:
            selected, _ = feature.refine(ROOT, scope, requested, checks, original, {})
            self.assertEqual(selected, original)

    def test_managed_question_profile_keeps_both_real_hosts_and_all_original_checks(self):
        paths = list(dict.fromkeys(feature.MANAGED_QUESTION_SCOPE))
        required = {"documentation", "agent-support", "architecture", "user-input-controller-unit"}
        plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
        expected = required | feature.APP_CHECKS | feature.DESKTOP_QUESTION_CHECKS | feature.MANAGED_QUESTION_CHECKS | {
            "user-input-contract-unit", "user-input-contract-types"}
        self.assertEqual({c["id"] for c in plan["selected"]}, expected)
        by_id = self.definitions()
        for check in plan["selected"]:
            self.assertEqual(check["argv"], by_id[check["id"]]["argv"])
        actual = by_id["user-input-managed-host-journey"]
        self.assertEqual(actual["argv"], ["node", "--import", "tsx", feature.MANAGED_QUESTION_FILES[0]])
        self.assertEqual(actual["timeout"], 900)
        self.assertIn("--allowJs", by_id["user-input-managed-host-types"]["argv"])
        self.assertNotIn("--allowJs", by_id["user-input-desktop-host-types"]["argv"])
        self.assertEqual(set(plan["coverage"]), set(paths))

    def test_managed_question_unknown_scope_missing_or_changed_original_owners_keep_normal_gates(self):
        paths = list(dict.fromkeys(feature.MANAGED_QUESTION_SCOPE)); required = {"documentation", "agent-support", "architecture"}
        checks = catalog.definitions(ROOT); original = [c for c in checks if c["id"] == "control-plane"]; source = feature._text
        for missing in (*feature.MANAGED_QUESTION_TYPE_ROOTS, *feature.MANAGED_QUESTION_GUARDS,
            "modules/ui/shared/assistant/AssistantDrawer.tsx", "modules/contracts/headless/headless-training-resource-policy.ts"):
            def read(root, name):
                if name == missing: raise OSError("Synthetic missing Managed support")
                return source(root, name)
            with patch.object(feature, "_text", side_effect=read):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original, missing)
        for changed in feature.MANAGED_QUESTION_GUARDS:
            def read(root, name): return source(root, name) + ("\n// changed original owner\n" if name == changed else "")
            with patch.object(feature, "_text", side_effect=read):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original, changed)
        for scope, requested in [(paths + [paths[0]], required), (paths + ["modules/domain/unrelated.ts"], required),
            (paths, required | {"focused-tests"}), (paths, required | {"completion-all"}), (paths, required | {"control-plane"})]:
            selected, _ = feature.refine(ROOT, scope, requested, checks, original, {})
            self.assertEqual(selected, original)

    def test_managed_support_opt_in_retains_exact_full_qualification_commands(self):
        paths = [feature.SELF, feature.CONTROLLER_TEST, feature.HELPER_README]
        supplements = {f"user-input-{family}-{suffix}" for family in ("owner", "broker", "wait", "transport") for suffix in ("unit", "types")}
        supplements |= {"original-source-fixture-unit", "headless-context-desktop-fixture"}
        base = {"documentation", "agent-support", "architecture", "user-input-controller-unit", *feature.MANAGED_QUESTION_CHECKS}
        expected = base | feature.APP_CHECKS | feature.DESKTOP_QUESTION_CHECKS | {
            "user-input-contract-unit", "user-input-contract-types"} | supplements
        self.assertEqual(len(expected), 43)
        by_id = self.definitions()
        for scope in (paths, [feature.MANAGED_QUESTION_FILES[0], "docs/diagnostics/headless-client-skill.md"]):
            plan = catalog.plan(ROOT, scope, sorted(base | supplements), "a" * 64)
            self.assertEqual({c["id"] for c in plan["selected"]}, expected)
            for check in plan["selected"]:
                self.assertEqual(check, by_id[check["id"]])
            self.assertEqual(set(plan["coverage"]), set(scope))
        for extra in sorted(supplements):
            plan = catalog.plan(ROOT, paths, sorted(base | {extra}), "a" * 64)
            self.assertEqual({c["id"] for c in plan["selected"]}, expected - supplements | {extra})

    def test_managed_support_opt_in_never_removes_requested_broad_or_unknown_checks(self):
        paths = [feature.SELF, feature.CONTROLLER_TEST, feature.HELPER_README]
        base = {"documentation", "agent-support", "architecture", "user-input-controller-unit", *feature.MANAGED_QUESTION_CHECKS}
        for extra in ("focused-tests", "control-plane", "completion-all", "user-input-templates-unit"):
            with self.subTest(extra=extra):
                plan = catalog.plan(ROOT, paths, sorted(base | {extra}), "a" * 64)
                self.assertIn(extra, {c["id"] for c in plan["selected"]})
                self.assertEqual(plan["selected"], self.normal_plan(paths, base | {extra})["selected"])
        for missing in feature.MANAGED_QUESTION_CHECKS:
            plan = catalog.plan(ROOT, paths, sorted(base - {missing}), "a" * 64)
            self.assertEqual(plan["selected"], self.normal_plan(paths, base - {missing})["selected"])
        for scope in (paths + ["modules/domain/README.md"], paths + [paths[0]]):
            (selected, _), original, _ = self.refine(scope, base)
            self.assertEqual(selected, original)

    def test_managed_supplements_require_original_dependencies_and_definitions(self):
        paths = [feature.SELF, feature.CONTROLLER_TEST, feature.HELPER_README]
        required = {"documentation", "agent-support", "architecture", "user-input-controller-unit",
            *feature.MANAGED_QUESTION_CHECKS, "user-input-owner-unit", "original-source-fixture-unit", "headless-context-desktop-fixture"}
        read = feature._text
        for missing in (feature.COHORTS["owner"][0], "dev-tools/scripts/qualification/tests/headless-context-fixture.unit.test.ts"):
            def source(root, name):
                if name == missing: raise OSError("Synthetic missing supplemental source")
                return read(root, name)
            with patch.object(feature, "_text", side_effect=source):
                plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
            self.assertEqual(plan["selected"], self.normal_plan(paths, required)["selected"], missing)
        checks = catalog.definitions(ROOT)
        original = [c for c in checks if c["id"] == "focused-tests"]
        selected, _ = feature.refine(ROOT, paths, required,
            [c for c in checks if c["id"] != "original-source-fixture-unit"], original, {})
        self.assertEqual(selected, original)
        for changed in feature.MANAGED_QUESTION_GUARDS:
            def source(root, name): return read(root, name) + ("\n// changed original owner\n" if name == changed else "")
            with patch.object(feature, "_text", side_effect=source):
                plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
            self.assertEqual(plan["selected"], self.normal_plan(paths, required)["selected"], changed)

    def test_area_readme_clarifications_select_documentation_and_whole_controller_checks(self):
        docs = ["modules/application/services/headless-user-input/README.md", "modules/application/ports/headless-user-input/README.md",
            "modules/hosts/shared/composition/README.md", "modules/ui/shared/assistant/README.md", "modules/ui/shared/assistant/a2ui/README.md"]
        base = {"documentation", "agent-support", "architecture"}
        support = [feature.SELF, feature.CONTROLLER_TEST, feature.HELPER_README]
        definitions = self.definitions()
        for paths, required, expected in [(docs, base, base), (docs + support, base, base | {"user-input-controller-unit"}),
            (docs, base | {"user-input-controller-unit"}, base | {"user-input-controller-unit"})]:
            plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
            self.assertEqual({c["id"] for c in plan["selected"]}, expected)
            self.assertEqual(set(plan["coverage"]), set(paths))
            for check in plan["selected"]: self.assertEqual(check, definitions[check["id"]])

    def test_area_readme_profile_preserves_unknown_source_missing_support_and_broad_requests(self):
        docs = ["modules/application/services/headless-user-input/README.md", "modules/application/ports/headless-user-input/README.md",
            "modules/hosts/shared/composition/README.md", "modules/ui/shared/assistant/README.md", "modules/ui/shared/assistant/a2ui/README.md"]
        paths = docs + [feature.SELF, feature.CONTROLLER_TEST, feature.HELPER_README]
        base = {"documentation", "agent-support", "architecture", "user-input-controller-unit"}
        for extra in ("focused-tests", "control-plane", "completion-all", "user-input-managed-host-journey", "user-input-owner-unit"):
            plan = catalog.plan(ROOT, paths, sorted(base | {extra}), "a" * 64)
            self.assertEqual(plan["selected"], self.normal_plan(paths, base | {extra})["selected"])
            self.assertIn(extra, {c["id"] for c in plan["selected"]})
        for scope in (paths + [paths[0]], paths + ["modules/ui/shared/assistant/connectedQuestionController.ts"], paths + ["modules/domain/README.md"]):
            (selected, _), original, _ = self.refine(scope, base)
            self.assertEqual(selected, original)
        read = feature._text
        for missing in (*docs, *feature.SUPPORT_SCOPE, *feature.ORIGINAL_CONTROLLERS):
            def source(root, name):
                if name == missing: raise OSError("Synthetic missing documentation support")
                return read(root, name)
            with patch.object(feature, "_text", side_effect=source):
                plan = catalog.plan(ROOT, paths, sorted(base), "a" * 64)
            self.assertEqual(plan["selected"], self.normal_plan(paths, base)["selected"], missing)
        with patch.object(feature, "_shared_only", return_value=False):
            plan = catalog.plan(ROOT, paths, sorted(base), "a" * 64)
        self.assertEqual(plan["selected"], self.normal_plan(paths, base)["selected"])


    def test_original_wait_uses_whole_current_source_and_independent_completion_checks(self):
        paths = list(dict.fromkeys(feature.WAIT_SCOPE))
        required = {"user-input-contract-unit", "user-input-contract-types", "user-input-owner-unit", "user-input-owner-types",
            "user-input-broker-unit", "user-input-broker-types", "user-input-controller-unit", "documentation", "agent-support", "architecture"}
        plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
        self.assertEqual({c["id"] for c in plan["selected"]}, required | {"user-input-wait-unit", "user-input-wait-types"})
        self.assertEqual(set(plan["coverage"]), set(paths))
        self.assertEqual(len(feature.COHORTS["wait"]), 6)
        check = next(c for c in plan["selected"] if c["id"] == "user-input-wait-unit")
        self.assertEqual(check["argv"][-6:], list(feature.COHORTS["wait"]))

    def test_original_wait_never_hides_broader_or_unavailable_support(self):
        paths = list(dict.fromkeys(feature.WAIT_SCOPE)); checks = catalog.definitions(ROOT)
        required = {"user-input-contract-unit", "user-input-contract-types", "user-input-owner-unit", "user-input-owner-types"}
        original = [c for c in checks if c["id"] == "control-plane"]; source = feature._text
        for missing in (*feature.WAIT_FILES, *feature.COHORTS["wait"]):
            def read(root, name):
                if name == missing: raise OSError("Synthetic missing original-wait support")
                return source(root, name)
            with patch.object(feature, "_text", side_effect=read):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original, missing)
        for changed_paths, changed_required in [(paths + ["modules/domain/unrelated.ts"], required), (paths + [paths[0]], required),
            (paths, required | {"completion-all"}), (paths, required | {"control-plane"}), (paths, required | {"focused-tests"}),
            (paths, required | {"contract-family-surface-unit"})]:
            selected, _ = feature.refine(ROOT, changed_paths, changed_required, checks, original, {})
            self.assertEqual(selected, original)

    def test_external_channel_requires_whole_original_owner_wait_and_real_boundary_files(self):
        paths = list(dict.fromkeys(feature.EXTERNAL_SCOPE))
        required = {"user-input-contract-unit", "user-input-contract-types", "user-input-controller-unit",
            "headless-original-system-desktop-types", "assistant-managed-settings-server-build", "documentation", "agent-support", "architecture"}
        plan = catalog.plan(ROOT, paths, sorted(required), "a" * 64)
        expected = required | {"user-input-external-unit", "user-input-external-types", "user-input-owner-unit", "user-input-owner-types",
            "user-input-broker-unit", "user-input-broker-types", "user-input-wait-unit", "user-input-wait-types"}
        self.assertEqual({check["id"] for check in plan["selected"]}, expected)
        self.assertEqual(set(plan["coverage"]), set(paths))
        self.assertEqual(len(feature.COHORTS["external"]), 9)
        checks = catalog.definitions(ROOT); original = [check for check in checks if check["id"] == "control-plane"]
        read = feature._text
        for missing in (*feature.EXTERNAL_FILES, *feature.COHORTS["wait"], *feature.COHORTS["broker"]):
            def source(root, name):
                if name == missing: raise OSError("Synthetic missing original-channel support")
                return read(root, name)
            with patch.object(feature, "_text", side_effect=source):
                selected, _ = feature.refine(ROOT, paths, required, checks, original, {})
            self.assertEqual(selected, original, missing)
        for scope, requested in [(paths + ["modules/domain/unrelated.ts"], required), (paths + [paths[0]], required),
            (paths, required | {"completion-all"}), (paths, required | {"focused-tests"}), (paths, required | {"control-plane"})]:
            selected, _ = feature.refine(ROOT, scope, requested, checks, original, {})
            self.assertEqual(selected, original)


if __name__ == "__main__":
    unittest.main()
