"""Exact original-credential cohort preserves host and provider consumers."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
REQUIRED=['documentation','agent-support','architecture']
IDS={'assistant-credential-owner-unit','assistant-credential-owner-host-types','assistant-credential-owner-provider-types','assistant-credential-owner-server-build'}
CONTROLLER='dev-tools.helpers.tests.test_control_plane_assistant_credential_owner'

def selected(paths=None,required=REQUIRED,root=ROOT):
 return {c['id']:c for c in catalog.plan(root,list(catalog.ASSISTANT_CREDENTIAL_OWNER_SCOPE if paths is None else paths),required,'a'*64)['selected']}

class AssistantCredentialOwnerRoutingTests(unittest.TestCase):
 def test_exact_cohort_keeps_every_original_consumer_and_build(self):
  checks=selected();self.assertEqual(set(checks),{*REQUIRED,'control-plane',*IDS})
  self.assertEqual(checks['assistant-credential-owner-unit']['argv'],['node','--import','tsx','--test','--test-concurrency=1','--',*catalog.ASSISTANT_CREDENTIAL_OWNER_TESTS])
  self.assertEqual(len(catalog.ASSISTANT_CREDENTIAL_OWNER_TESTS),36)
  for original in [catalog.FRONTIER_OUTBOUND_TESTS,catalog.ASSISTANT_DESKTOP_SETTINGS_TESTS,catalog.ASSISTANT_MANAGED_SETTINGS_TESTS,catalog.ASSISTANT_ORGANIZATION_CREDENTIAL_TESTS]:
   self.assertTrue(set(original)<=set(catalog.ASSISTANT_CREDENTIAL_OWNER_TESTS))
  host=checks['assistant-credential-owner-host-types']['argv'];provider=checks['assistant-credential-owner-provider-types']['argv']
  self.assertEqual(host[host.index('--moduleResolution')+1],'Bundler');self.assertEqual(provider[provider.index('--moduleResolution')+1],'NodeNext')
  for path in catalog.ASSISTANT_CREDENTIAL_OWNER_TYPES:self.assertIn(path,host)
  for path in catalog.FRONTIER_OUTBOUND_TYPES:self.assertIn(path,provider)
  self.assertEqual(checks['assistant-credential-owner-server-build']['argv'],['node','node_modules/typescript/bin/tsc','-p','apps/server/tsconfig.json'])
  for module in [CONTROLLER,'dev-tools.helpers.tests.test_control_plane_frontier_outbound_approval','dev-tools.helpers.tests.test_control_plane_assistant_desktop_settings','dev-tools.helpers.tests.test_control_plane_assistant_managed_settings','dev-tools.helpers.tests.test_control_plane_assistant_organization_credentials']:
   self.assertIn(module,checks['control-plane']['argv'])

 def test_partial_mixed_and_explicit_broad_requests_keep_normal_controller(self):
  scope=list(catalog.ASSISTANT_CREDENTIAL_OWNER_SCOPE)
  for paths,required in [(scope[:-1],REQUIRED),(scope+['modules/hosts/server/composition/composeServerHost.ts'],REQUIRED),(scope,REQUIRED+['control-plane']),(scope,REQUIRED+['focused-tests']),(scope,REQUIRED+['evaluation'])]:
   self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(paths,required)['control-plane']['argv'])

 def test_all_batched_support_files_must_be_present_and_regular(self):
  parent=ROOT/'.local-codex/t';parent.mkdir(parents=True,exist_ok=True)
  with tempfile.TemporaryDirectory(dir=parent) as directory:
   root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
   for name in catalog.ASSISTANT_CREDENTIAL_OWNER_REQUIRED:
    path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
   self.assertIn(CONTROLLER,selected(root=root)['control-plane']['argv'])
   for offset in (*range(0,len(catalog.ASSISTANT_CREDENTIAL_OWNER_REQUIRED),16),len(catalog.ASSISTANT_CREDENTIAL_OWNER_REQUIRED)-1):
    path=root/catalog.ASSISTANT_CREDENTIAL_OWNER_REQUIRED[offset];data=path.read_bytes();path.unlink()
    try:self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(root=root)['control-plane']['argv'])
    finally:path.write_bytes(data)
   path=root/catalog.ASSISTANT_CREDENTIAL_OWNER_REQUIRED[-1];data=path.read_bytes();path.unlink();path.mkdir()
   try:
    try:checks=selected(root=root)
    except OSError:checks=None
    if checks is not None:self.assertIn('dev-tools/helpers/run_control_plane_tests.py',checks['control-plane']['argv'])
   finally:path.rmdir();path.write_bytes(data)

 def test_older_settings_cohorts_require_the_new_original_credential_source(self):
  for required in [catalog.ASSISTANT_DESKTOP_SETTINGS_REQUIRED,catalog.ASSISTANT_MANAGED_SETTINGS_REQUIRED,catalog.ASSISTANT_ORGANIZATION_CREDENTIAL_REQUIRED]:
   self.assertIn(catalog.ASSISTANT_CREDENTIAL_OWNER_SCOPE[0],required)

 def test_inherited_broker_delta_keeps_all_original_programs_and_adds_exact_type_proof(self):
  base_required=REQUIRED+sorted(IDS)
  checks=selected(list(catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_SCOPE),base_required)
  sdk={'headless-shared-catalog-unit','headless-shared-catalog-compatibility','headless-shared-catalog-types'}
  self.assertEqual(set(checks),{*REQUIRED,'control-plane',*IDS,*sdk})
  proof='modules/adapters/transport/headless-mcp/tests/headless-catalog-forwarding.unit.test.ts'
  self.assertEqual(checks['assistant-credential-owner-unit']['argv'],selected()['assistant-credential-owner-unit']['argv']+[proof])
  self.assertEqual(checks['assistant-credential-owner-provider-types']['argv'],selected()['assistant-credential-owner-provider-types']['argv']+[proof])
  for identity in sdk:
   self.assertEqual(checks[identity]['argv'],['node',*catalog.PUBLISHED_FORM_CHECKS[identity]['command']])
  self.assertIn('dev-tools.helpers.tests.test_control_plane_headless_shared_catalog',checks['control-plane']['argv'])

 def test_broker_delta_preserves_guard_and_missing_partial_mixed_broad_fallbacks(self):
  scope=list(catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_SCOPE);required=REQUIRED+sorted(IDS)
  for paths,checks in [(scope[:-1],required),(scope+['modules/hosts/server/composition/composeServerHost.ts'],required),(scope,required+['control-plane']),(scope,required+['focused-tests'])]:
   self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(paths,checks)['control-plane']['argv'])
  parent=ROOT/'.local-codex/t';parent.mkdir(parents=True,exist_ok=True)
  with tempfile.TemporaryDirectory(dir=parent) as directory:
   root=Path(directory)
   for name in catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_REQUIRED:
    path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
   self.assertIn(CONTROLLER,selected(scope,required,root)['control-plane']['argv'])
   for offset in (*range(0,len(catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_REQUIRED),16),len(catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_REQUIRED)-1):
    path=root/catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_REQUIRED[offset];data=path.read_bytes();path.unlink()
    try:self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(scope,required,root)['control-plane']['argv'])
    finally:path.write_bytes(data)
   for name in catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_GUARDS:
    path=root/name;data=path.read_bytes();path.write_bytes(data+b'\n// source change outside the exact type-only candidate\n')
    try:self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(scope,required,root)['control-plane']['argv'])
    finally:path.write_bytes(data)
   name=next(iter(catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_GUARDS));path=root/name;data=path.read_bytes()
   path.write_bytes(data.decode().replace('\r\n','\n').replace('\n','\r\n').encode())
   try:self.assertIn(CONTROLLER,selected(scope,required,root)['control-plane']['argv'])
   finally:path.write_bytes(data)

 def test_all_previous_broker_provider_required_lists_include_the_plain_type_contract(self):
  for required in [catalog.ASSISTANT_CREDENTIAL_OWNER_REQUIRED,catalog.FRONTIER_OUTBOUND_REQUIRED,catalog.ASSISTANT_LOOP_REQUIRED,
                   catalog.GEMINI_FRONTIER_REQUIRED,catalog.ANTHROPIC_FRONTIER_REQUIRED,catalog.OPENAI_FRONTIER_REQUIRED,catalog.HEADLESS_SHARED_CATALOG_REQUIRED]:
   self.assertIn('modules/adapters/transport/headless-mcp/headlessCatalogForwarding.ts',required)

class BrokerLegacyCompatibilityTests(unittest.TestCase):
 def test_legacy_and_delta_routes_keep_every_original_owner_pin_and_new_support(self):
  parent=ROOT/'.local-codex/t';parent.mkdir(parents=True,exist_ok=True)
  with tempfile.TemporaryDirectory(dir=parent) as directory:
   root=Path(directory)
   support=set(catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_REQUIRED)|set(catalog.HEADLESS_SHARED_CATALOG_REQUIRED)
   for name in support:
    path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
   def legacy():return selected(catalog.HEADLESS_SHARED_CATALOG_SCOPE,REQUIRED,root)
   def delta():return selected(catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_SCOPE,REQUIRED+sorted(IDS),root)
   for planned in (legacy(),delta()):
    self.assertNotIn('dev-tools/helpers/run_control_plane_tests.py',planned['control-plane']['argv'])
    self.assertTrue(set(catalog.HEADLESS_SHARED_CATALOG_TESTS[:24])<=set(planned['headless-shared-catalog-unit']['argv']+planned['headless-shared-catalog-compatibility']['argv']))
    self.assertIn('modules/adapters/transport/headless-mcp/tests/headless-catalog-forwarding.unit.test.ts',planned['headless-shared-catalog-compatibility']['argv'])
    self.assertIn('modules/adapters/transport/headless-mcp/tests/headless-catalog-forwarding.unit.test.ts',planned['headless-shared-catalog-types']['argv'])
   pins={**catalog.HEADLESS_SHARED_CATALOG_GUARDS,**catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_GUARDS}
   self.assertEqual(len(pins),5)
   for name in pins:
    path=root/name;data=path.read_bytes();path.write_bytes(data+b'\n// unreviewed owner drift\n')
    try:
     for planned in (legacy(),delta()):self.assertIn('dev-tools/helpers/run_control_plane_tests.py',planned['control-plane']['argv'],name)
    finally:path.write_bytes(data)
   for name in ('modules/adapters/transport/headless-mcp/headlessCatalogForwarding.ts','modules/adapters/transport/headless-mcp/tests/headless-catalog-forwarding.unit.test.ts'):
    path=root/name;data=path.read_bytes();path.unlink()
    try:
     for planned in (legacy(),delta()):self.assertIn('dev-tools/helpers/run_control_plane_tests.py',planned['control-plane']['argv'],name)
    finally:path.write_bytes(data)

if __name__=='__main__':unittest.main()
