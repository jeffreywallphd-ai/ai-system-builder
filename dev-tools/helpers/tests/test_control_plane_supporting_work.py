"""A complete frozen handoff folds history, never hides incomplete requirements."""
import copy
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

from control_plane.common import digest
from control_plane.projection import project
from control_plane.supporting_work import (CONSOLIDATION, RETIREMENT, criterion_definitions, enrich,
    load_support_registry, MAX_LINK_PART_BYTES, MAX_SUPPORT_LINKS)

ENGINE_PATH = 'skills/manage-implementation-roadmaps/scripts/roadmap.py'
ENGINE_SOURCE = Path(__file__).resolve().parents[3] / ENGINE_PATH
ENGINE_SPEC = importlib.util.spec_from_file_location('consolidation_fixture_authority', ENGINE_SOURCE)
engine = importlib.util.module_from_spec(ENGINE_SPEC)
ENGINE_SPEC.loader.exec_module(engine)


class ConsolidationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='consolidation-')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        increment = lambda identity, status: {'id': identity, 'number': 1, 'title': identity, 'objective': 'Retain technical work',
            'status': status, 'acceptanceCriteria': [{'id': 'check', 'description': 'Actual native boundary', 'qualification': 'controlled-environment'}],
            'completedChunks': [], 'plan': {'chunks': [{'id': 'chunk', 'title': 'Technical work', 'outcome': 'Qualified result', 'criteriaIds': ['check']}]}}
        self.source = {'schemaVersion': 1, 'slug': 'legacy', 'name': '<img src=x>', 'objective': 'Historical work', 'createdAt': '2026-01-01T00:00:00Z',
            'status': 'blocked', 'increments': [increment('old', 'blocked')], 'evidence': [],
            'blockers': [{'id': 'approved-successor-handoff', 'status': 'open'}]}
        self.target = {'schemaVersion': 1, 'slug': 'owner', 'name': 'Current work', 'objective': 'One owner', 'createdAt': '2026-10-22T00:00:00Z',
            'status': 'blocked', 'increments': [increment('new', 'pending')], 'evidence': [], 'evidencePolicy': 'control-plane-v1',
            'completionSuite': 'all',
            'roadmapApproval': None, 'blockers': []}
        self.target.update({'updatedAt': self.target['createdAt'], 'paths': {
            'state': '.implementation-roadmaps/owner/state.json', 'roadmap': 'docs/owner-implementation-roadmap.md',
            'report': 'docs/tmp/owner-implementation-report.md'}, 'discovery': None, 'decisions': [], 'chunks': [],
            'feedback': [], 'resumeAudits': [], 'history': [], 'completion': None, 'finalApproval': None,
            'currentIncrementId': None})
        self.target['roadmapApproval'] = {'fingerprint': engine.roadmap_fingerprint(self.target)}
        engine.validate_state_shape(self.root, self.target)
        self.config = {'schema_version': 'roadmap-supporting-work-v1', 'agent_only_roadmaps': [], 'criterion_labels': [], 'links': [],
            'successors': [{'roadmap_id': 'legacy', 'successor_roadmap_id': 'owner', 'summary': 'One execution owner', 'consolidation_path': CONSOLIDATION}]}
        self.value = {'schema_version': 'security-roadmap-consolidation-v1', 'source_roadmap_id': 'legacy', 'target_roadmap_id': 'owner',
            'source_digest': digest(self.source), 'target_criteria_digest': digest(criterion_definitions(self.target)),
            'authority_ref': 'user-merge', 'summary': 'Preserve unfinished native qualification',
            'legacy_criteria': [{'increment_id': 'old', 'criterion_id': 'check', 'owner_increment_id': 'new', 'owner_criterion_id': 'check',
                'related_owners': [], 'disposition': 'merged-existing-owner', 'summary': 'Native proof remains pending', 'evidence_paths': ['modules/example.ts']}],
            'current_criteria': [{'increment_id': 'new', 'criterion_id': 'check', 'disposition': 'qualification-required',
                'summary': 'Actual qualification remains required', 'evidence_paths': ['modules/example.ts']}],
            'finding_inventories': {'legacy_count': 78, 'csv_count': 88, 'legacy_register': 'docs/register.md', 'csv_assessment': 'docs/assessment.json'},
            'overall_qualification': {'completion_suite': 'all', 'procedure': ['Current exact candidate all-suite and release checks'], 'limits': 'No pass from consolidation'}}
        self.put('modules/example.ts', 'export const implemented = true;')
        self.put(ENGINE_PATH, ENGINE_SOURCE.read_text(encoding='utf-8'))
        self.put('docs/register.md', '\n'.join(f'| F{n:02} | preserve |' for n in range(1, 79)))
        self.put('docs/assessment.json', {'findings': [{'id': f'R{n:02}'} for n in range(1, 89)]})
        self.save()

    def put(self, name, value):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value) if isinstance(value, (dict, list)) else value, encoding='utf-8')

    def save(self):
        self.put('.implementation-roadmaps/legacy/state.json', self.source)
        self.put('.implementation-roadmaps/owner/state.json', self.target)
        self.put('docs/operations/roadmap-supporting-work.json', self.config)
        self.put(CONSOLIDATION, self.value)

    def test_complete_handoff_keeps_one_backlog_and_all_history_without_a_pass(self):
        data = project(self.root)
        self.assertEqual([r['id'] for r in data['roadmaps']], ['owner'])
        self.assertEqual([w['roadmap_id'] for w in data['work_items']], ['owner'])
        owner = data['roadmaps'][0]
        self.assertEqual(owner['status'], 'blocked')
        history = owner['merged_history'][0]
        self.assertEqual(history['id'], 'legacy')
        self.assertEqual(history['status'], 'blocked')
        self.assertEqual(history['increments'][0]['criteria'][0]['outcome'], 'missing')
        self.assertEqual(history['increments'][0]['chunks'][0]['status'], 'planned')
        self.assertEqual(history['criterion_owners'][0]['owner_increment_id'], 'new')
        self.assertEqual(json.loads((self.root/'.implementation-roadmaps/legacy/state.json').read_text()), self.source)
        self.assertEqual(data['diagnostics'], [])

    def test_bad_mapping_keeps_both_roadmaps_visible_with_safe_diagnostic(self):
        original = copy.deepcopy(self.value)
        for mode in ['missing-legacy', 'duplicate-legacy', 'unknown-owner', 'missing-current', 'stale-source', 'stale-target',
                     'bad-path', 'missing-file', 'unknown-field', 'duplicate-companion', 'wrong-identity', 'dropped-finding']:
            self.value = copy.deepcopy(original)
            if mode == 'missing-legacy': self.value['legacy_criteria'] = []
            if mode == 'duplicate-legacy': self.value['legacy_criteria'] *= 2
            if mode == 'unknown-owner': self.value['legacy_criteria'][0]['owner_criterion_id'] = 'unknown'
            if mode == 'missing-current': self.value['current_criteria'] = []
            if mode == 'stale-source': self.value['source_digest'] = 'old'
            if mode == 'stale-target': self.value['target_criteria_digest'] = 'old'
            if mode == 'bad-path': self.value['current_criteria'][0]['evidence_paths'] = ['../private']
            if mode == 'missing-file': self.value['current_criteria'][0]['evidence_paths'] = ['modules/missing.ts']
            if mode == 'unknown-field': self.value['approve'] = True
            if mode == 'duplicate-companion': self.value['legacy_criteria'][0]['related_owners'] = [{'increment_id': 'new', 'criterion_id': 'check'}]
            if mode == 'wrong-identity': self.value['source_roadmap_id'] = 'owner'
            if mode == 'dropped-finding': self.put('docs/assessment.json', {'findings': []})
            self.save()
            with self.subTest(mode=mode):
                data = project(self.root)
                self.assertEqual({r['id'] for r in data['roadmaps']}, {'owner', 'legacy'})
                self.assertTrue(all('merged_history' not in r for r in data['roadmaps']))
                self.assertIn({'code': 'projection.supporting-work-unavailable'}, data['diagnostics'])

    def test_unfrozen_legacy_or_ungoverned_target_cannot_be_hidden(self):
        for mode in ['unfrozen', 'unapproved', 'legacy-target']:
            source, target = copy.deepcopy(self.source), copy.deepcopy(self.target)
            if mode == 'unfrozen': source['blockers'] = []
            if mode == 'unapproved': target['roadmapApproval'] = None
            if mode == 'legacy-target': target.pop('evidencePolicy')
            self.value['source_digest'] = digest(source)
            self.save()
            self.put('.implementation-roadmaps/legacy/state.json', source)
            self.put('.implementation-roadmaps/owner/state.json', target)
            with self.subTest(mode=mode):
                data = project(self.root)
                self.assertEqual(len(data['roadmaps']), 2)
                self.assertIn({'code': 'projection.supporting-work-unavailable'}, data['diagnostics'])

    def test_successor_progress_and_completion_never_reopen_the_legacy_backlog(self):
        self.target['status'] = 'completed'
        self.target['increments'][0]['status'] = 'completed'
        self.target['increments'][0]['completedChunks'] = ['chunk']
        self.save()
        data = project(self.root)
        self.assertEqual([r['id'] for r in data['roadmaps']], ['owner'])
        self.assertEqual(data['roadmaps'][0]['merged_history'][0]['status'], 'blocked')

    def test_stale_or_malformed_canonical_approval_keeps_both_backlogs_visible(self):
        original = copy.deepcopy(self.target)
        for mode in ['stale', 'malformed', 'changed-objective', 'changed-decision', 'wrong-state-path', 'wrong-slug', 'missing-engine']:
            self.target = copy.deepcopy(original)
            if mode == 'stale': self.target['roadmapApproval']['fingerprint'] = 'unapproved'
            if mode == 'malformed': self.target['roadmapApproval'] = ['not-an-approval']
            if mode == 'changed-objective': self.target['objective'] = 'Unapproved changed scope'
            if mode == 'changed-decision': self.target['decisions'] = [{'id': 'changed', 'status': 'proposed', 'proposalFingerprint': 'new'}]
            if mode == 'wrong-state-path': self.target['paths']['state'] = '.implementation-roadmaps/other/state.json'
            if mode == 'wrong-slug': self.target['slug'] = 'other'
            if mode == 'missing-engine': (self.root / ENGINE_PATH).unlink()
            self.save()
            with self.subTest(mode=mode):
                data = project(self.root)
                self.assertEqual({r['id'] for r in data['roadmaps']}, {'other' if mode == 'wrong-slug' else 'owner', 'legacy'})
                self.assertTrue(all('merged_history' not in r for r in data['roadmaps']))
                self.assertIn({'code': 'projection.supporting-work-unavailable'}, data['diagnostics'])

    def test_mixed_successor_cycles_chains_and_duplicate_owners_fail_visible(self):
        ordinary = lambda a, b: {'roadmap_id': a, 'successor_roadmap_id': b, 'summary': 'Retained successor'}
        canonical = copy.deepcopy(self.config['successors'][0])
        third = copy.deepcopy(self.source)
        third['slug'], third['name'] = 'third', 'Another historical record'
        self.put('.implementation-roadmaps/third/state.json', third)
        cases = [
            [canonical, ordinary('owner', 'legacy')],
            [canonical, ordinary('owner', 'third')],
            [canonical, ordinary('third', 'legacy')],
            [canonical, ordinary('legacy', 'third')],
            [canonical, ordinary('owner', 'third'), ordinary('third', 'owner')],
        ]
        for successors in cases:
            self.config['successors'] = successors
            self.save()
            with self.subTest(successors=successors):
                data = project(self.root)
                self.assertEqual({r['id'] for r in data['roadmaps']}, {'owner', 'legacy', 'third'})
                self.assertTrue(all('merged_history' not in r for r in data['roadmaps']))
                self.assertIn({'code': 'projection.supporting-work-unavailable'}, data['diagnostics'])

    def retirement(self):
        old, owner = 'systems-run-workflow-active-source', 'systems-publish-runtime-lifecycle'
        for slug in ('legacy', 'owner'):
            (self.root / f'.implementation-roadmaps/{slug}/state.json').unlink()
        self.source['slug'] = old
        self.source['blockers'] = [{'id': 'superseded-by-publish-lifecycle', 'status': 'open'}]
        self.source['roadmapApproval'] = None
        self.source['increments'][0].update(status='pending', plan=None)
        self.target.update(slug=owner, status='completed')
        self.target['paths']['state'] = f'.implementation-roadmaps/{owner}/state.json'
        self.target.pop('evidencePolicy')
        self.target['increments'][0].update(status='completed', completedChunks=['chunk'])
        self.target['roadmapApproval'] = {'fingerprint': engine.roadmap_fingerprint(self.target)}
        self.config['successors'] = [{'roadmap_id': old, 'successor_roadmap_id': owner,
            'summary': 'The completed Publish workflow absorbed the obsolete unstarted Run and Test proposal.', 'consolidation_path': RETIREMENT}]
        self.value.update(schema_version='retired-run-test-roadmap-v1', source_roadmap_id=old, target_roadmap_id=owner,
            source_digest=digest(self.source), target_criteria_digest=digest(criterion_definitions(self.target)), finding_inventories={})
        self.value['overall_qualification']['completion_suite'] = 'preserved-completed-successor'
        return old, owner

    def save_retirement(self):
        for state in (self.source, self.target):
            self.put(f".implementation-roadmaps/{state['slug']}/state.json", state)
        self.put('docs/operations/roadmap-supporting-work.json', self.config)
        self.put(RETIREMENT, self.value)

    def test_fixed_unstarted_retirement_keeps_complete_successor_and_original_unpassed_history(self):
        old, owner = self.retirement()
        self.save_retirement()
        data = project(self.root)
        self.assertEqual(data['diagnostics'], [])
        self.assertEqual([r['id'] for r in data['roadmaps']], [owner])
        self.assertEqual(data['roadmaps'][0]['status'], 'completed')
        history = data['roadmaps'][0]['merged_history'][0]
        self.assertEqual(history['id'], old)
        self.assertEqual(history['status'], 'blocked')
        self.assertEqual(history['increments'][0]['criteria'][0]['outcome'], 'missing')
        self.assertEqual([w['roadmap_id'] for w in data['work_items']], [owner])

    def test_retirement_cannot_hide_started_approved_unmapped_or_unfinished_replacement(self):
        old, owner = self.retirement()
        source, target, value = copy.deepcopy(self.source), copy.deepcopy(self.target), copy.deepcopy(self.value)
        for mode in ['started', 'plan', 'approved', 'evidence', 'incomplete-owner', 'owner-increment', 'missing-mapping', 'inventories', 'stale-approval']:
            self.source, self.target, self.value = copy.deepcopy(source), copy.deepcopy(target), copy.deepcopy(value)
            if mode == 'started': self.source['increments'][0]['startedAt'] = '2026-10-22T00:00:00Z'
            if mode == 'plan': self.source['increments'][0]['plan'] = {'chunks': []}
            if mode == 'approved': self.source['roadmapApproval'] = {'fingerprint': 'not-unstarted'}
            if mode == 'evidence': self.source['evidence'] = [{'incrementId': 'old', 'criterionId': 'check', 'outcome': 'passed'}]
            if mode == 'incomplete-owner': self.target['status'] = 'executing'
            if mode == 'owner-increment': self.target['increments'][0]['status'] = 'verifying'
            if mode == 'missing-mapping': self.value['legacy_criteria'] = []
            if mode == 'inventories': self.value['finding_inventories'] = {'approve': True}
            if mode == 'stale-approval': self.target['roadmapApproval']['fingerprint'] = 'stale'
            self.value['source_digest'] = digest(self.source)
            self.save_retirement()
            with self.subTest(mode=mode):
                data = project(self.root)
                self.assertEqual({r['id'] for r in data['roadmaps']}, {old, owner})
                self.assertIn({'code': 'projection.supporting-work-unavailable'}, data['diagnostics'])

    def test_legacy_offline_scope_keeps_technical_pending_criteria_and_chunk_links(self):
        self.config['successors'] = []
        original = copy.deepcopy(self.target['increments'][0]['acceptanceCriteria'][0])
        technical = {**original, 'description': 'Automated keyboard and measured resource qualification'}
        self.target['increments'][0]['acceptanceCriteria'] = [technical]
        self.target['evidence'] = [{'incrementId': 'new', 'criterionId': 'check', 'outcome': 'pending', 'summary': 'Actual technical qualification remains pending'}]
        self.target['legacyAcceptanceScopeRevisions'] = [{'incrementId': 'new', 'removedCriteria': [],
            'replacedCriteria': [{'original': original, 'revised': technical, 'humanScope': 'Participant acceptance only'}]}]
        self.save()
        data = project(self.root)
        owner = next(r for r in data['roadmaps'] if r['id'] == 'owner')
        increment = owner['increments'][0]
        self.assertEqual(increment['criteria'][0]['description'], technical['description'])
        self.assertEqual(increment['criteria'][0]['outcome'], 'pending')
        self.assertEqual(increment['chunks'][0]['criteria_ids'], ['check'])
        self.assertEqual(increment['offline_acceptance'][0]['status'], 'offline-user-owned')
        self.assertIn('Participant acceptance only', increment['offline_acceptance'][0]['criteria'][0]['description'])
        self.assertEqual(owner['status'], 'blocked')


class SupportRegistryCapacityTests(unittest.TestCase):
    """Growing valid history stays visible without relaxing document/row checks."""
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='support-capacity-')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / 'docs/operations/roadmap-supporting-work.json'
        self.path.parent.mkdir(parents=True)
        self.roadmaps = [{'id':'owner','status':'executing','increments':[{
            'id':'increment','criteria':[{'id':'check','outcome':'pending'}]}]}]
        self.original = copy.deepcopy(self.roadmaps)
        self.document = {'schema_version':'roadmap-supporting-work-v1',
            'agent_only_roadmaps':['owner'],'criterion_labels':[],'successors':[],'links':[]}

    def links(self, count):
        self.document['links'] = [{'roadmap_id':'owner','increment_id':'increment',
            'criterion_id':'check','work_id':f'component-{i:04d}','work_criteria':['source'],
            'receipt_digest':'a'*64,'review_digest':'b'*64,
            'scope':'Reviewed source component only.',
            'limitations':['No actual runtime or parent qualification.']} for i in range(count)]

    def run_projection(self, records=None):
        self.path.write_text(json.dumps(self.document),encoding='utf8')
        diagnostics=[]
        enrich(self.root,self.roadmaps,records or {'work_items':{}},diagnostics)
        return diagnostics

    def assert_rejected_without_prefix_decoration(self):
        self.assertEqual(self.run_projection(),[{'code':'projection.supporting-work-unavailable'}])
        self.assertEqual(self.roadmaps,self.original)

    def test_valid_history_grows_past500_without_hiding_old_links(self):
        self.links(504)
        self.assertEqual(self.run_projection(),[])
        criterion=self.roadmaps[0]['increments'][0]['criteria'][0]
        rows=criterion['supporting_work']
        self.assertEqual([v['work_id'] for v in rows],[v['work_id'] for v in self.document['links']])
        self.assertTrue(all(v['status']=='record-unavailable' and v['current_qualification']=='not-asserted' for v in rows))
        self.assertEqual(criterion['outcome'],'pending')
        self.assertEqual(self.roadmaps[0]['status'],'executing')

    def test_inclusive500_501_and1000_link_boundaries(self):
        for count in (500,501,1000):
            with self.subTest(count=count):
                self.roadmaps=copy.deepcopy(self.original);self.links(count)
                self.assertEqual(self.run_projection(),[])
                self.assertEqual(len(self.roadmaps[0]['increments'][0]['criteria'][0]['supporting_work']),count)
                self.assertLessEqual(self.path.stat().st_size,1024*1024)

    def test1001_links_still_deny_the_whole_configuration(self):
        self.links(1001)
        self.assert_rejected_without_prefix_decoration()
        self.assertLess(self.path.stat().st_size,1024*1024)

    def test_existing1MiB_document_limit_denies_large_valid_shaped_rows(self):
        self.links(500)
        for row in self.document['links']:
            row['scope']='s'*500
            row['limitations']=['l'*1500,'m'*1500]
        self.assert_rejected_without_prefix_decoration()
        self.assertGreater(self.path.stat().st_size,1024*1024)

    def test_duplicate_after500_does_not_publish_an_accepted_prefix(self):
        self.links(504);self.document['links'][-1]=copy.deepcopy(self.document['links'][0])
        self.assert_rejected_without_prefix_decoration()

    def test_unknown_target_after500_does_not_publish_a_prefix(self):
        self.links(504);self.document['links'][-1]['criterion_id']='foreign'
        self.assert_rejected_without_prefix_decoration()

    def test_malformed_tail_keeps_full_admission_and_field_bounds(self):
        for key,value in [('receipt_digest','z'*64),('work_criteria',[]),('work_criteria',['source']*101),
                          ('scope','s'*501),('limitations',['limit']*13),('current_qualification','passed')]:
            with self.subTest(field=key,value_size=len(value)):
                self.links(504);self.document['links'][-1][key]=value
                self.assert_rejected_without_prefix_decoration()

    def test_unverified_lineage_never_completes_a_criterion_at_new_capacity(self):
        self.links(504)
        records={'work_items':{row['work_id']:{'status':'active'} for row in self.document['links']}}
        self.assertEqual(self.run_projection(records),[])
        criterion=self.roadmaps[0]['increments'][0]['criteria'][0]
        self.assertTrue(all(row['status']=='unverified-support' for row in criterion['supporting_work']))
        self.assertEqual(criterion['outcome'],'pending')
        self.assertEqual(self.roadmaps[0]['status'],'executing')


class MultipartSupportRegistryTests(unittest.TestCase):
    setUp = SupportRegistryCapacityTests.setUp
    links = SupportRegistryCapacityTests.links
    run_projection = SupportRegistryCapacityTests.run_projection
    assert_rejected_without_prefix_decoration = SupportRegistryCapacityTests.assert_rejected_without_prefix_decoration

    def parts(self, count=204, chunk=100):
        self.links(count); rows = copy.deepcopy(self.document['links'])
        self.document = {key: value for key, value in self.document.items() if key != 'links'}
        self.document.update(schema_version='roadmap-supporting-work-v2', link_files=[])
        for start in range(0, len(rows), chunk):
            relative = f'docs/operations/roadmap-supporting-work/links-{len(self.document["link_files"])+1:04d}.json'
            part = {'schema_version':'roadmap-supporting-work-links-v1','links':rows[start:start+chunk]}
            target = self.root / relative; target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(json.dumps(part), encoding='utf8')
            self.document['link_files'].append({'path':relative,'content_digest':digest(part)})
        return rows

    def test_v1_and_v2_preserve_complete_ordered_projection_without_qualification(self):
        self.links(916); self.assertEqual(self.run_projection(),[])
        expected = copy.deepcopy(self.roadmaps); self.roadmaps = copy.deepcopy(self.original)
        rows = self.parts(916); self.assertEqual(self.run_projection(),[])
        self.assertEqual(self.roadmaps, expected)
        self.assertEqual(load_support_registry(self.root)['links'], rows)
        self.assertEqual(self.roadmaps[0]['status'],'executing')
        self.assertEqual(self.roadmaps[0]['increments'][0]['criteria'][0]['outcome'],'pending')

    def test_content_digest_accepts_only_equivalent_json_across_checkout_whitespace(self):
        self.parts(3)
        part_path = self.root / self.document['link_files'][0]['path']
        original = json.loads(part_path.read_text())
        part_path.write_bytes((json.dumps(original, indent=2)+'\n').replace('\n','\r\n').encode('utf8'))
        self.assertEqual(self.run_projection(),[])
        self.roadmaps = copy.deepcopy(self.original)
        original['links'][0]['scope'] = 'Different reviewed claim.'
        part_path.write_text(json.dumps(original),encoding='utf8')
        self.assert_rejected_without_prefix_decoration()

    def test_missing_wrong_digest_and_unknown_or_reordered_parts_refuse_the_whole_view(self):
        for mode in ('missing','digest','relative','absolute','out-of-order','repeated-path','unknown-field','empty'):
            with self.subTest(mode=mode):
                self.roadmaps=copy.deepcopy(self.original); self.parts()
                ref=self.document['link_files'][-1]
                if mode=='missing': (self.root/ref['path']).unlink()
                if mode=='digest': ref['content_digest']='f'*64
                if mode=='relative': ref['path']='../untrusted.json'
                if mode=='absolute': ref['path']='C:/untrusted.json'
                if mode=='out-of-order': self.document['link_files'].reverse()
                if mode=='repeated-path': ref['path']=self.document['link_files'][0]['path']
                if mode=='unknown-field': ref['ready']=True
                if mode=='empty': self.document['link_files']=[]
                self.assert_rejected_without_prefix_decoration()

    def test_duplicate_and_unknown_tail_with_matching_digest_never_publish_a_prefix(self):
        for mode in ('duplicate','unknown-target','extra-field','empty','wrong-version','too-many-rows'):
            with self.subTest(mode=mode):
                self.roadmaps=copy.deepcopy(self.original); rows=self.parts()
                ref=self.document['link_files'][-1]; target=self.root/ref['path'];part=json.loads(target.read_text())
                if mode=='duplicate':part['links'][-1]=rows[0]
                if mode=='unknown-target':part['links'][-1]['criterion_id']='foreign'
                if mode=='extra-field':part['approved']=True
                if mode=='empty':part['links']=[]
                if mode=='wrong-version':part['schema_version']='untrusted-v1'
                if mode=='too-many-rows':part['links']*=26
                target.write_text(json.dumps(part),encoding='utf8');ref['content_digest']=digest(part)
                self.assert_rejected_without_prefix_decoration()

    def test_raw_root_and_part_byte_bounds_cannot_be_bypassed_by_whitespace(self):
        self.parts(1); ref=self.document['link_files'][0];target=self.root/ref['path']
        target.write_bytes(b' '*MAX_LINK_PART_BYTES+target.read_bytes())
        self.assert_rejected_without_prefix_decoration()
        self.parts(1); self.path.write_bytes(b' '*MAX_LINK_PART_BYTES+json.dumps(self.document).encode())
        with self.assertRaises(ValueError):load_support_registry(self.root)

    def test_approved_multipart_capacity_preserves_every_row_and_legacy_limits(self):
        self.assertEqual(MAX_SUPPORT_LINKS,3200)
        for count in (1000,1001,1599,1600,1601,3199,3200):
            with self.subTest(count=count):
                self.roadmaps=copy.deepcopy(self.original);rows=self.parts(count)
                self.assertEqual(self.run_projection(),[])
                self.assertEqual(load_support_registry(self.root)['links'],rows)
                criterion=self.roadmaps[0]['increments'][0]['criteria'][0]
                self.assertEqual([row['work_id'] for row in criterion['supporting_work']],
                                 [row['work_id'] for row in rows])
                self.assertEqual(criterion['outcome'],'pending')
                self.assertEqual(self.roadmaps[0]['status'],'executing')
        self.roadmaps=copy.deepcopy(self.original);self.parts(3201);self.assert_rejected_without_prefix_decoration()
        self.roadmaps=copy.deepcopy(self.original);self.parts(32,1);self.assertEqual(self.run_projection(),[])
        self.roadmaps=copy.deepcopy(self.original);self.parts(33,1);self.assert_rejected_without_prefix_decoration()

    def test_invalid_tail_at3200_never_publishes_a_prefix(self):
        for mode in ('duplicate','unknown-target','invalid-digest'):
            with self.subTest(mode=mode):
                self.roadmaps=copy.deepcopy(self.original);rows=self.parts(3200)
                ref=self.document['link_files'][-1];target=self.root/ref['path'];part=json.loads(target.read_text())
                if mode=='duplicate':part['links'][-1]=rows[0]
                if mode=='unknown-target':part['links'][-1]['criterion_id']='foreign'
                if mode=='invalid-digest':part['links'][-1]['receipt_digest']='untrusted'
                target.write_text(json.dumps(part),encoding='utf8');ref['content_digest']=digest(part)
                self.assert_rejected_without_prefix_decoration()

    def test_duplicate_json_keys_nonfinite_and_invalid_objects_are_rejected_before_decoration(self):
        for payload in (b'{"schema_version":"x","schema_version":"y"}',b'{"links":NaN}',b'[]'):
            with self.subTest(payload=payload):
                self.path.write_bytes(payload)
                with self.assertRaises(ValueError):
                    load_support_registry(self.root)
        self.parts(1);ref=self.document['link_files'][0];target=self.root/ref['path']
        target.write_bytes(b'{"schema_version":"roadmap-supporting-work-links-v1","links":[],"links":[]}')
        self.assert_rejected_without_prefix_decoration()


if __name__ == '__main__':
    unittest.main()
