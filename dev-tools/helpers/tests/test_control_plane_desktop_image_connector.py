"""Current Desktop image connector programs keep original consumers and fallback."""
from pathlib import Path
import os
import subprocess
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from windows_subprocess import background_process_options

ROOT=Path(__file__).resolve().parents[3]
GATES=["documentation","agent-support","architecture"]
PROFILE="headless-desktop-image-connector-unit"

def selected(paths=None,required=GATES):
    return {row["id"]:row for row in catalog.plan(ROOT,list(catalog.DESKTOP_IMAGE_CONNECTOR_SCOPE if paths is None else paths),required,"a"*64)["selected"]}

class DesktopImageConnectorTests(unittest.TestCase):
    def test_current_connector_keeps_complete_original_app_source_root_transport_and_guidance_programs(self):
        rows=selected();self.assertEqual(set(rows),catalog.DESKTOP_IMAGE_ASSISTANT_CHECKS)
        for name in catalog.DESKTOP_IMAGE_CONNECTOR_NODE_TESTS:self.assertIn(name,rows[PROFILE]["argv"])
        for name in catalog.DESKTOP_IMAGE_CONNECTOR_MTS_TYPES:self.assertIn(name,rows["headless-desktop-image-connector-types"]["argv"])
        self.assertIn("nodenext",rows["headless-desktop-image-connector-types"]["argv"])
        self.assertIn("headless-root-image-entry-unit",rows)
        for name in catalog.DESKTOP_IMAGE_ASSISTANT_VITEST_TESTS:
            self.assertIn(name,rows["headless-desktop-image-assistant-vitest"]["argv"])
            self.assertNotIn(name,rows[PROFILE]["argv"])
        self.assertIn("test_control_plane_desktop_image_connector.",rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_desktop_image_sources.DesktopImageSourcesTests.test_exact_successor_keeps_full_programs_and_requires_every_inherited_source",rows["control-plane"]["argv"])
        self.assertFalse(any("--test-name-pattern" in value or "test:all" in value for row in rows.values() for value in row["argv"]))

    def test_new_source_and_transport_subsets_cannot_shorten_the_fixed_programs(self):
        baseline=selected()
        for name in ("modules/hosts/shared/composition/composeHeadlessImageExternalEntry.ts",
          "modules/hosts/desktop/composition/composeDesktopHeadlessImageConnection.ts",
          "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts"):
            with self.subTest(name=name):
                rows=selected([name]);self.assertEqual(set(rows),set(baseline))
                for identity in (PROFILE,"headless-desktop-image-connector-types","headless-desktop-image-assistant-vitest"):
                    self.assertEqual(rows[identity]["argv"],baseline[identity]["argv"])

    def test_unknown_duplicate_and_explicit_broader_requests_cannot_narrow(self):
        scope=list(catalog.DESKTOP_IMAGE_CONNECTOR_SCOPE)
        for paths,required in ((scope+["apps/server/src/server.ts"],GATES),(scope+[scope[0]],GATES),
          (scope,GATES+["control-plane"]),(scope,GATES+["focused-tests"])):
            rows=selected(paths,required);self.assertIn("dev-tools/helpers/run_control_plane_tests.py",rows["control-plane"]["argv"])

    def test_complete_fixed_node_program_really_executes(self):
        row=selected()[PROFILE];environment=dict(os.environ);environment.pop("NODE_TEST_CONTEXT",None)
        result=subprocess.run(row["argv"],cwd=ROOT,env=environment,capture_output=True,timeout=row["timeout"],**background_process_options())
        output=(result.stdout+result.stderr).decode("utf8",errors="replace");lines=output.splitlines();failures=[]
        for index,line in enumerate(lines):
            if line.strip().startswith("not ok") and len(failures)<120:
                failures.extend(detail[:600] for detail in lines[index:index+30])
        self.assertEqual(result.returncode,0,"\n".join(failures)+"\n"+output[-1800:])
        self.assertIn(b"# fail 0",result.stdout);self.assertNotIn(b"# tests 0",result.stdout)

if __name__=="__main__":unittest.main()
