"""Closed inert Managed persistence checks cannot start a database or model."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog


class ManagedModelPersistenceRoutingTests(unittest.TestCase):
    def selected(self, paths, required=("control-plane",)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_complete_known_source_runs_inert_unit_types_and_related_controller(self):
        rows = self.selected(list(catalog.MANAGED_MODEL_PERSISTENCE_SCOPE), ("architecture",))
        self.assertIn('headless-managed-model-persistence-unit', rows)
        self.assertIn('headless-managed-model-persistence-types', rows)
        self.assertNotIn('focused-tests', rows)
        command = rows['headless-managed-model-persistence-unit']['argv']
        self.assertEqual(command[-1], catalog.MANAGED_MODEL_PERSISTENCE_TEST)
        self.assertFalse(any(value.endswith('/managed-public-training-feature.ts') for value in command))
        self.assertIn('test_control_plane_managed_model_persistence.', rows['control-plane']['argv'])
        for identity in rows:
            self.assertFalse(identity.startswith(('headless-public-model-recheck-1', 'headless-public-model-recheck-2',
                'headless-public-model-recheck-3', 'headless-public-model-host-managed')))

    def test_unknown_partial_generic_or_missing_source_keeps_controller_fallback(self):
        paths = list(catalog.MANAGED_MODEL_PERSISTENCE_SCOPE)
        for changed, required in (
            (paths + ['modules/unknown.ts'], ('control-plane',)),
            ([catalog.MANAGED_MODEL_PERSISTENCE_CODE[0]], ('control-plane',)),
            (paths, ('control-plane', 'focused-tests')),
            (paths + ['modules/unknown.ts'], ('architecture',)),
            ([catalog.MANAGED_MODEL_PERSISTENCE_CODE[0]], ('architecture',)),
        ):
            selected = self.selected(changed, required)
            if 'control-plane' not in selected:
                self.assertNotIn('control-plane',required)
                self.assertEqual(changed,[catalog.MANAGED_MODEL_PERSISTENCE_CODE[0]])
                self.assertIn('headless-managed-model-persistence-unit',selected)
                continue
            self.assertNotIn('test_control_plane_managed_model_persistence.', selected['control-plane']['argv'])
            if changed != [catalog.MANAGED_MODEL_PERSISTENCE_CODE[0]]:
                self.assertIn('focused-tests', selected)
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            self.assertNotIn('test_control_plane_managed_model_persistence.', self.selected(paths)['control-plane']['argv'])

        with patch.object(catalog, '_automatic_files_available', return_value=False):
            self.assertNotIn('test_control_plane_managed_model_persistence.', self.selected(paths, required=('architecture',))['control-plane']['argv'])

    def test_database_probe_is_explicit_only_and_source_checks_are_inert(self):
        rows = self.selected(list(catalog.MANAGED_POSTGRES_FEATURE_SCOPE))
        self.assertIn('headless-managed-postgres-feature-unit', rows)
        self.assertIn('headless-managed-postgres-feature-types', rows)
        self.assertNotIn('headless-managed-postgres-feature', rows)
        self.assertNotIn('focused-tests', rows)
        self.assertEqual(rows['headless-managed-postgres-feature-unit']['argv'][-1], catalog.MANAGED_POSTGRES_FEATURE_TEST)
        actual = self.selected([], ('headless-managed-postgres-feature',))['headless-managed-postgres-feature']
        self.assertEqual(actual['argv'][-1], catalog.MANAGED_POSTGRES_FEATURE)
        for changed, required in (
            (list(catalog.MANAGED_POSTGRES_FEATURE_SCOPE) + ['modules/unknown.ts'], ('control-plane',)),
            ([catalog.MANAGED_POSTGRES_FEATURE], ('control-plane',)),
            (list(catalog.MANAGED_POSTGRES_FEATURE_SCOPE), ('control-plane', 'focused-tests')),
            (list(catalog.MANAGED_POSTGRES_FEATURE_SCOPE) + ['modules/unknown.ts'], ('architecture',)),
            ([catalog.MANAGED_POSTGRES_FEATURE], ('architecture',)),
        ):
            selected=self.selected(changed,required)
            if 'control-plane' not in selected:
                self.assertNotIn('control-plane',required)
                self.assertEqual(changed,[catalog.MANAGED_POSTGRES_FEATURE])
                self.assertIn('headless-managed-postgres-feature-unit',selected)
                continue
            self.assertNotIn('test_control_plane_managed_model_persistence.', selected['control-plane']['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            self.assertNotIn('test_control_plane_managed_model_persistence.',
                self.selected(list(catalog.MANAGED_POSTGRES_FEATURE_SCOPE))['control-plane']['argv'])

        with patch.object(catalog, '_automatic_files_available', return_value=False):
            self.assertNotIn('test_control_plane_managed_model_persistence.', self.selected(list(catalog.MANAGED_POSTGRES_FEATURE_SCOPE), required=('architecture',))['control-plane']['argv'])

    def test_shared_original_close_keeps_complete_scoped_checks_and_unknown_fallback(self):
        paths = list(catalog.MODEL_FIXTURE_EARLY_CLOSE_SCOPE)
        rows = self.selected(paths, ("architecture",))
        for identity in ('headless-managed-postgres-feature-unit', 'headless-managed-postgres-feature-types',
            'headless-managed-model-persistence-unit', 'headless-managed-model-persistence-types'):
            self.assertIn(identity, rows)
        self.assertNotIn('focused-tests', rows)
        self.assertNotIn('headless-managed-postgres-feature', rows)
        self.assertIn('test_control_plane_managed_model_persistence.', rows['control-plane']['argv'])
        for host in ('desktop', 'managed'):
            for kind in ('unit', 'ui', 'types'):
                self.assertIn(f'headless-training-public-{host}-{kind}', rows)
        for changed, required in (
            (paths + ['modules/unknown.ts'], ('control-plane',)),
            ([catalog.MANAGED_MODEL_PERSISTENCE_CODE[3]], ('control-plane',)),
            (paths, ('control-plane', 'focused-tests')),
            (paths + ['modules/unknown.ts'], ('architecture',)),
            ([catalog.MANAGED_MODEL_PERSISTENCE_CODE[3]], ('architecture',)),
        ):
            selected=self.selected(changed,required)
            if 'control-plane' not in selected:
                self.assertNotIn('control-plane',required)
                self.assertEqual(changed,[catalog.MANAGED_MODEL_PERSISTENCE_CODE[3]])
                self.assertIn('headless-managed-model-persistence-unit',selected)
                continue
            self.assertNotIn('test_control_plane_managed_model_persistence.', selected['control-plane']['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            self.assertNotIn('test_control_plane_managed_model_persistence.', self.selected(paths, ("architecture",))['control-plane']['argv'])


if __name__ == '__main__':
    unittest.main()
