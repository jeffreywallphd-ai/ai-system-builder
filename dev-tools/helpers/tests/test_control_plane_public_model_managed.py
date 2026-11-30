"""Managed finite protocol tests: command, Docker and model effects stay inert."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog
from control_plane.common import digest, now

spec = importlib.util.spec_from_file_location('managed_model_subject', ROOT / 'dev-tools/scripts/qualification/headless-model-hosts/public_model_host_managed.py')
subject = importlib.util.module_from_spec(spec); spec.loader.exec_module(subject)
guard = subject.profile


class ManagedModelVerificationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='managed-verify-', dir=ROOT / '.local-codex/t')
        self.root = Path(self.temp.name).resolve(); self.identity = self.root.lstat(); self.source = 'a' * 64
        (self.root / guard.DIRECTORY).mkdir(parents=True)
        self.grant = {'schema_version': 'public-model-verification-grant-v1', 'authority_ref': guard.AUTHORITY_REF,
            'maximum_attempts': 3, 'nonce': 'b' * 32, 'limits': dict(guard.LIMITS), 'retained_receipts': list(guard.RETAINED)}
        self.auth = {'schema_version': 'public-model-verification-authorization-v1', 'grant_digest': digest(self.grant),
            'attempt': 1, 'host': 'managed', 'source_digest': self.source, 'guard_work_id': 'headless-managed-model-verification-preparation-inert',
            'trial_work_id': 'headless-public-model-host-verification-managed-inert', 'fix_work_id': None}
        self.facts = {'schema_version': 'public-model-host-observation-v1', 'status': 'failed', 'stage': 'candidate',
            'observations': 3, 'progressObservations': 1, 'originalShutdownConfirmed': True, 'freshFixtureRemoved': True,
            'errorKind': 'Error', 'publicCode': None, 'modelQualityTested': False}
        self.slot(1)

    def tearDown(self):
        current = self.root.lstat(); self.assertFalse(self.root.is_symlink())
        self.assertEqual(self.root.parent, (ROOT / '.local-codex/t').resolve())
        self.assertEqual((current.st_dev, current.st_ino), (self.identity.st_dev, self.identity.st_ino)); self.temp.cleanup()

    def slot(self, number):
        value = self.root / guard.slot(number); value.mkdir(exist_ok=True); return value

    def write(self, target, value):
        target.parent.mkdir(parents=True, exist_ok=True); guard.durable_new(self.root, target, value)

    def execution(self, number, passed=False):
        output = {'bytes': 0, 'sha256': 'e' * 64, 'truncated': False}
        return {'check_id': guard.CHECK_PREFIX + str(number), 'status': 'passed' if passed else 'failed',
            'exit_code': 0 if passed else 1, 'duration_ms': 10, 'command_digest': digest(['node', '--import', 'tsx', subject.RUNNER]),
            'output': {'stdout': output, 'stderr': dict(output)}}

    def pair(self, marker, facts, number=1):
        identity = str(number).zfill(32)
        self.write(self.root / guard.initial.DIAGNOSTICS / (identity + '.json'), facts)
        value = {'schema_version': 'managed-model-database-outcome-v1', 'attempt_digest': digest(marker),
            'status': facts['status'], 'databaseAcquired': True, 'databaseStopped': True, 'modelInvoked': True,
            'primary_record_id': identity, 'primary_digest': digest(facts), 'modelQualityTested': False,
            'errorKind': None if facts['status'] == 'passed' else 'Error'}
        target = self.root / subject.PAIRED / (digest(marker) + '.json'); self.write(target, value); return target

    def previous(self, number=1, facts=None):
        facts = self.facts if facts is None else facts; source = self.source if number == 1 else 'd' * 64
        auth = {**self.auth, 'attempt': number, 'source_digest': source, 'fix_work_id': None if number == 1 else 'reviewed-inert-fix'}
        directory = self.slot(number); self.write(directory / 'authorization.json', auth)
        marker = guard.consume(self.root, self.grant, auth, source, number, 1024 ** 3)
        result = {'schema_version': 'public-model-verification-result-v1', 'at': now(), 'grant_digest': digest(self.grant),
            'attempt_number': number, 'source_digest': source, 'consumed_digest': digest(marker), 'source_stable': True,
            'observation': facts, 'prior_retirement': 'unconfirmed', 'prior_released_bytes': 0,
            'model_quality_tested': False, 'status': facts['status'], 'attempt': self.execution(number, facts['status'] == 'passed')}
        self.write(directory / 'result.json', result); self.pair(marker, facts, number); return marker

    def proof(self, identity=None):
        spec = {'work_id': identity or self.auth['guard_work_id'], 'authority_ref': subject.PREPARATION_AUTHORITY,
            'acceptance': [{'id': value} for value in sorted(guard.CRITERIA)]}
        receipt = {'source_digest': self.source, 'spec_digest': digest(spec), 'source_stable': True, 'qualification': 'passed',
            'plan': {'selected': [{'id': value} for value in sorted(subject.REQUIRED)]}}
        receipt['receipt_digest'] = digest(receipt)
        review = {'source_digest': self.source, 'receipt_digest': receipt['receipt_digest'], 'disposition': 'accepted',
            'invocation_id': 'inert-independent-review', 'reviewed_criteria': sorted(guard.CRITERIA)}
        review['review_digest'] = digest(review)
        work = {'status': 'complete', 'spec': spec, 'spec_digest': digest(spec), 'contributors': ['inert-author'],
            'receipts': [receipt], 'reviews': [review], 'completion': {'source_digest': self.source,
            'receipt_digest': receipt['receipt_digest'], 'review_digest': review['review_digest']}}
        return work, receipt, review

    def test_host_authority_and_finite_limits_cannot_reuse_desktop_permission(self):
        guard.validate_authorization(self.auth, self.grant, self.source, 1)
        self.assertNotEqual(guard.AUTHORITY_REF, subject.desktop.profile.AUTHORITY_REF)
        self.assertEqual(guard.RETAINED_BYTES, 15 * 32 * 1024 ** 2)
        self.assertEqual(guard.RETAINED_BYTES + guard.initial.FRESH_BYTES + guard.initial.MINIMUM_FREE, 640 * 1024 ** 2)
        for change in ({'host': 'desktop'}, {'host': 'external'}, {'command': 'untrusted'}, {'source_digest': 'd' * 64}, {'attempt': True}):
            with self.assertRaises(Exception): guard.validate_authorization({**self.auth, **change}, self.grant, self.source, 1)
        with self.assertRaises(Exception): subject.desktop.profile.validate_grant(self.grant)
        for change in ({'maximum_attempts': 4}, {'maximum_attempts': True}, {'retained_receipts': []}, {'authority_ref': subject.PREPARATION_AUTHORITY}):
            with self.assertRaises(Exception): guard.validate_grant({**self.grant, **change})

    def test_consumption_is_create_only_survives_interruption_and_preserves_headroom(self):
        minimum = guard.RETAINED_BYTES + guard.initial.FRESH_BYTES + guard.initial.MINIMUM_FREE
        with self.assertRaises(Exception): guard.consume(self.root, self.grant, self.auth, self.source, 1, minimum - 1)
        marker = guard.consume(self.root, self.grant, self.auth, self.source, 1, minimum)
        raw = (self.slot(1) / 'used.json').read_bytes()
        with self.assertRaises(FileExistsError): guard.consume(self.root, self.grant, self.auth, self.source, 1, minimum)
        self.assertEqual(raw, (self.slot(1) / 'used.json').read_bytes())
        self.assertEqual(marker['prior_released_bytes'], 0); self.assertFalse(marker['physical_quota_asserted'])
        for value in (0, 4, True, '1'):
            with self.assertRaises(Exception): guard.slot(value)

    def test_retry_requires_original_model_and_paired_database_closure(self):
        marker = self.previous(); guard.prior_slots(self.root, self.grant, 2)
        target = self.root / subject.PAIRED / (digest(marker) + '.json'); raw = target.read_bytes(); original = json.loads(raw)
        for change in ({'databaseStopped': False}, {'modelQualityTested': True}, {'primary_digest': 'f' * 64}, {'attempt_digest': 'f' * 64}):
            target.write_text(json.dumps({**original, **change}), encoding='utf8')
            with self.assertRaises(Exception): guard.prior_slots(self.root, self.grant, 2)
        target.write_bytes(raw)
        auth = {**self.auth, 'attempt': 2, 'source_digest': 'd' * 64, 'fix_work_id': 'reviewed-inert-fix'}; self.slot(2)
        guard.consume(self.root, self.grant, auth, 'd' * 64, 2, 1024 ** 3)

    def test_success_stops_conditional_slots_and_unknown_model_cleanup_stays_denied(self):
        passed = {**self.facts, 'status': 'passed', 'stage': 'complete', 'errorKind': None}
        self.previous(facts=passed)
        with self.assertRaises(Exception): guard.prior_slots(self.root, self.grant, 2)
        self.assertFalse(guard.preserved_slot_one({}, {}, {}, {}, 2))

    def test_unknown_model_shutdown_cannot_be_fixed_by_a_database_stop(self):
        self.previous(facts={**self.facts, 'originalShutdownConfirmed': False, 'freshFixtureRemoved': False})
        with self.assertRaises(Exception): guard.prior_slots(self.root, self.grant, 2)

    def test_preparation_review_is_separate_from_runtime_authority_and_requires_current_source_checks(self):
        work, receipt, review = self.proof(); guard.reviewed_guard(work, receipt, self.source, self.auth['guard_work_id'])
        for change in (lambda w, r: w['contributors'].append('inert-independent-review'),
            lambda w, r: r.update(source_digest='d' * 64), lambda w, r: r['plan']['selected'].append({'id': guard.CHECK_PREFIX + '1'}),
            lambda w, r: w['spec'].update(authority_ref=guard.AUTHORITY_REF)):
            w, r = copy.deepcopy(work), copy.deepcopy(receipt); change(w, r)
            with self.assertRaises(Exception): guard.reviewed_guard(w, r, self.source, self.auth['guard_work_id'])

    def test_dispatch_has_one_fixed_managed_command_and_restores_outer_marker(self):
        marker = guard.consume(self.root, self.grant, self.auth, self.source, 1, 1024 ** 3); self.pair(marker, self.facts)
        check = {'id': guard.CHECK_PREFIX + '1', 'argv': ['node', '--import', 'tsx', subject.RUNNER], 'timeout': 690}
        def fake(root, selected):
            self.assertEqual(root, self.root); self.assertEqual(selected, check)
            self.assertEqual(os.environ['ASB_MANAGED_MODEL_TRIAL_MARKER'], digest(marker)); return self.execution(1)
        with patch.dict(os.environ, {'ASB_MANAGED_MODEL_TRIAL_MARKER': 'inert-outer'}), patch.object(subject, '_execute', fake):
            guard.execute(self.root, check); self.assertEqual(os.environ['ASB_MANAGED_MODEL_TRIAL_MARKER'], 'inert-outer')
            for change in ({'argv': ['arbitrary']}, {'timeout': 691}):
                with self.assertRaises(Exception): guard.execute(self.root, {**check, **change})

    def test_source_routing_never_selects_actual_model_checks(self):
        rows = {row['id']: row for row in catalog.plan(ROOT, list(catalog.PUBLIC_MODEL_MANAGED_SCOPE), ["architecture"], self.source)['selected']}
        self.assertIn(guard.UNIT_ID, rows); self.assertIn('headless-managed-owned-training-unit', rows)
        self.assertNotIn('focused-tests', rows)
        self.assertIn('test_control_plane_public_model_managed.', rows['control-plane']['argv'])
        for number in range(1, 4):
            identity = guard.CHECK_PREFIX + str(number); self.assertNotIn(identity, rows)
            actual = {row['id']: row for row in catalog.plan(ROOT, [], [identity], self.source)['selected']}
            self.assertEqual(actual[identity]['argv'][-2:], [catalog.PUBLIC_MODEL_MANAGED_GUARD, str(number)])
        paths = list(catalog.PUBLIC_MODEL_MANAGED_SCOPE)
        for changed, required in (
            (paths + ['modules/unknown.ts'], ['control-plane']),
            ([catalog.PUBLIC_MODEL_MANAGED_GUARD], ['control-plane']),
            (paths, ['control-plane', 'focused-tests']),
            (paths + ['modules/unknown.ts'], ('architecture',)),
            ([catalog.PUBLIC_MODEL_MANAGED_GUARD], ('architecture',)),
            (paths + ['modules/unknown.ts'], ['architecture']),
            ([catalog.PUBLIC_MODEL_MANAGED_GUARD], ['architecture']),
        ):
            fallback = {row['id']: row for row in catalog.plan(ROOT, changed, required, self.source)['selected']}
            if 'control-plane' not in fallback:
                self.assertNotIn('control-plane',required)
                self.assertEqual(changed,[catalog.PUBLIC_MODEL_MANAGED_GUARD])
                self.assertIn(guard.UNIT_ID,fallback)
                continue
            self.assertNotIn('test_control_plane_public_model_managed.', fallback['control-plane']['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            fallback = {row['id']: row for row in catalog.plan(ROOT, list(catalog.PUBLIC_MODEL_MANAGED_SCOPE), ["architecture"], self.source)['selected']}
            self.assertNotIn('test_control_plane_public_model_managed.', fallback['control-plane']['argv'])

    def test_retained_desktop_success_is_immutable_and_never_releases_its_charge(self):
        identity = 'headless-public-model-host-verification-recheck-20261129-r2'
        work, receipt, review = self.proof(identity)
        old = subject.desktop.profile
        grant = {**self.grant, 'authority_ref': old.AUTHORITY_REF, 'retained_receipts': list(old.RETAINED)}
        passed = {**self.facts, 'status': 'passed', 'stage': 'complete', 'errorKind': None}
        values = {'grant': grant, 'authorization': {'inert': 'authorization'}, 'marker': {'inert': 'marker'},
            'result': {'status': 'passed', 'source_stable': True, 'source_digest': self.source,
                'attempt': self.execution(1, True), 'observation': passed}}
        base = self.root / old.DIRECTORY
        self.write(base / 'grant.json', grant)
        for key, filename in [('authorization', 'authorization.json'), ('marker', 'used.json'), ('result', 'result.json')]:
            self.write(base / 'attempt-1' / filename, values[key])
        state = {'work_items': {identity: work}}
        with patch.object(guard, 'ROOT', self.root), patch.object(old, 'retained_history') as preceding, \
            patch.object(subject, 'PINS', {key: digest(value) for key, value in values.items()}), \
            patch.object(guard, 'RETAINED', [*old.RETAINED, receipt['receipt_digest']]):
            subject.retained_history(state); preceding.assert_called_once_with(state)
            result = base / 'attempt-1/result.json'; result.write_text(json.dumps({**values['result'], 'status': 'failed'}), encoding='utf8')
            with self.assertRaises(Exception): subject.retained_history(state)
        self.assertEqual(guard.RETAINED_BYTES, 15 * 32 * 1024 ** 2)

    def test_original_database_and_shared_cleanup_proofs_and_current_code_are_required(self):
        work, receipt, review = self.proof('inert-original-database-proof')
        source = 'modules/owned-fixture.ts'; target = self.root / source
        target.parent.mkdir(); target.write_bytes(b'inert original fixture')
        import hashlib
        state = {'work_items': {'inert-original-database-proof': work}}
        with patch.object(guard, 'ROOT', self.root), \
            patch.object(subject, 'PROOFS', [('inert-original-database-proof', receipt['receipt_digest'], review['review_digest'])]), \
            patch.object(subject, 'PRODUCT', {source: hashlib.sha256(target.read_bytes()).hexdigest()}):
            subject.reviewed_fix(state, None, self.auth, self.source, 1)
            target.write_bytes(b'changed fixture')
            with self.assertRaises(Exception): subject.reviewed_fix(state, None, self.auth, self.source, 1)

    def test_three_slots_remain_finite_and_each_keeps_every_previous_reservation(self):
        self.previous(1); self.previous(2); self.slot(3)
        auth = {**self.auth, 'attempt': 3, 'source_digest': 'e' * 64, 'fix_work_id': 'reviewed-inert-fix-2'}
        required = guard.RETAINED_BYTES + 3 * guard.initial.FRESH_BYTES + guard.initial.MINIMUM_FREE
        with self.assertRaises(Exception): guard.consume(self.root, self.grant, auth, 'e' * 64, 3, required - 1)
        marker = guard.consume(self.root, self.grant, auth, 'e' * 64, 3, required)
        self.assertEqual(marker['retained_logical_bytes'], guard.RETAINED_BYTES + 2 * guard.initial.FRESH_BYTES)
        self.assertEqual(marker['new_logical_reservation_bytes'], guard.initial.FRESH_BYTES)
        self.assertFalse(marker['physical_quota_asserted']); self.assertEqual(marker['prior_released_bytes'], 0)

    def test_fresh_approval_document_source_uses_original_lifetime_checks_without_models(self):
        def select(paths, required=("architecture",)):
            return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), self.source)['selected']}
        paths = list(catalog.MANAGED_PUBLIC_APPROVAL_SCOPE); rows = select(paths)
        self.assertIn('headless-managed-public-approval-unit', rows); self.assertIn('headless-managed-public-approval-types', rows)
        self.assertNotIn('focused-tests', rows)
        self.assertEqual(rows['headless-managed-public-approval-unit']['argv'][-3:], list(catalog.MANAGED_PUBLIC_APPROVAL_NODE_TESTS))
        self.assertIn('test_control_plane_public_model_managed.', rows['control-plane']['argv'])
        for number in range(1, 4): self.assertNotIn(guard.CHECK_PREFIX + str(number), rows)
        for changed, required in (
            (paths + ['modules/unknown.ts'], ('control-plane',)),
            ([catalog.MANAGED_PUBLIC_APPROVAL_CODE], ('control-plane',)),
            (paths, ('control-plane', 'focused-tests')),
            (paths + ['modules/unknown.ts'], ('architecture',)),
            ([catalog.MANAGED_PUBLIC_APPROVAL_CODE], ('architecture',)),
        ):
            selected=select(changed,required)
            if 'control-plane' not in selected:
                self.assertNotIn('control-plane',required)
                self.assertEqual(changed,[catalog.MANAGED_PUBLIC_APPROVAL_CODE])
                self.assertIn('headless-managed-public-approval-unit',selected)
                continue
            self.assertNotIn('test_control_plane_public_model_managed.', selected['control-plane']['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            self.assertNotIn('test_control_plane_public_model_managed.', select(paths)['control-plane']['argv'])


if __name__ == '__main__': unittest.main()
