"""Source-owned mixed Python collection must execute tests, never skip a style."""
from pathlib import Path
import os
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import run_focused_checks as focused
from control_plane import catalog
from windows_subprocess import background_process_options as _background_process_options


class FocusedPythonCollectionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def put(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return name

    def test_function_fixture_routes_to_exact_pytest_without_import_heuristic(self):
        name = self.put('modules/adapters/example/test_fixture.py', 'def test_value(tmp_path, monkeypatch):\n    assert tmp_path\n')
        command = focused.python_test_command(self.root, name)
        self.assertEqual(command[:4], [sys.executable, '-B', '-m', 'pytest'])
        self.assertEqual(command[-2:], ['--', name])
        self.assertIn('--noconftest', command)
        self.assertIn('no:cacheprovider', command)
        self.assertIn('dev-tools/config/pytest-focused.ini', command)

    def test_class_based_unittest_keeps_original_discovery(self):
        name = self.put('modules/adapters/example/test_class.py', 'import unittest\nclass Cases(unittest.TestCase):\n    def test_value(self): pass\n')
        self.assertEqual(focused.python_test_command(self.root, name), [sys.executable, '-B', '-m', 'unittest', 'discover', '-s', 'modules/adapters/example', '-p', 'test_class.py'])

    def test_namespace_relative_imports_execute_whole_module_and_propagate_failure(self):
        self.put('modules/adapters/example/helper.py', 'VALUE = 7\n')
        self.put('modules/adapters/example/tests/sibling.py', 'VALUE = 5\n')
        source = ('import unittest\nfrom ..helper import VALUE\n'
                  'class Checks(unittest.TestCase):\n'
                  '    def test_parent(self): self.assertEqual(VALUE, 7)\n'
                  '    def test_sibling(self):\n'
                  '        from .sibling import VALUE as sibling\n'
                  '        self.assertEqual(sibling, 5)\n')
        name = self.put('modules/adapters/example/tests/test_relative.py', source)
        command = focused.python_test_command(self.root, name)
        self.assertEqual(command, [sys.executable, '-B', '-m', 'unittest', 'modules.adapters.example.tests.test_relative'])
        env = {**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'}
        env.pop('PYTHONOPTIMIZE', None); env.pop('PYTHONPATH', None)
        passed = subprocess.run(command, cwd=self.root, env=env, capture_output=True, text=True, timeout=10, **_background_process_options())
        self.assertEqual(passed.returncode, 0, passed.stderr)
        self.assertIn('Ran 2 tests', passed.stderr)
        self.put(name, source.replace('self.assertEqual(VALUE, 7)', 'self.assertEqual(VALUE, 8)'))
        failed = subprocess.run(command, cwd=self.root, env=env, capture_output=True, text=True, timeout=10, **_background_process_options())
        self.assertEqual(failed.returncode, 1)
        self.assertIn('Ran 2 tests', failed.stderr); self.assertIn('failures=1', failed.stderr)

    def test_nested_relative_import_also_keeps_package_context(self):
        name = self.put('modules/adapters/example/test_nested.py',
                        'import unittest\nclass Checks(unittest.TestCase):\n'
                        '    def test_value(self):\n        from .helper import VALUE\n')
        self.assertEqual(focused.python_test_command(self.root, name)[-1], 'modules.adapters.example.test_nested')

    def test_unimportable_relative_test_paths_refuse_instead_of_losing_context(self):
        from control_plane.contracts import ControlError
        for name in ('dev-tools/helpers/tests/test_relative.py', 'modules/adapters/class/test_relative.py',
                     'modules/adapters/example/test_relative.extra.py'):
            self.put(name, 'import unittest\nfrom .helper import VALUE\nclass Checks(unittest.TestCase): pass\n')
            with self.subTest(name=name), self.assertRaises(ControlError) as error:
                focused.python_test_command(self.root, name)
            self.assertEqual(error.exception.code, 'verification.unittest-package')

    def test_pytest_import_alone_does_not_switch_unittest_collection(self):
        name = self.put('modules/adapters/example/test_class.py', 'import pytest\nimport unittest\nclass Cases(unittest.TestCase):\n    def test_value(self): pass\n')
        self.assertIn('unittest', focused.python_test_command(self.root, name))

    def test_full_training_worker_keeps_exact_command_and_its_measured_outer_bound(self):
        checks={row['id']:row for row in catalog.definitions(self.root)}
        selected=checks['model-training-worker-unit']
        self.assertEqual(selected['argv'],[sys.executable,'-B','dev-tools/helpers/run_focused_checks.py',
            '--regression-test','modules/adapters/runtime/python/worker/tests/test_train_model_task.py'])
        self.assertEqual(selected['timeout'],600)
        # No shorter selector or new runtime/model authorization follows from
        # allowing the complete inert feature batch to finish.
        self.assertNotIn('-k',selected['argv'])
        for name in ('headless-training-runtime-unit','headless-training-runtime-worker-unit','python-runtime-owned-worker'):
            self.assertEqual(checks[name]['timeout'],120)

    def test_first_failure_diagnostics_keep_the_complete_exact_text_file(self):
        target='modules/adapters/runtime/python/worker/tests/test_train_model_task.py'
        for name in (target, 'modules/adapters/other/test_train_model_task.py',
                     target+'.other', 'modules/adapters/runtime/python/worker/tests/test_train_model_multimodal.py'):
            self.put(name, 'def test_value():\n    assert True\n')
            command=focused.python_test_command(self.root,name)
            self.assertEqual(command[-2:],['--',name])
            self.assertEqual(command.count('--maxfail=1'),1 if name==target else 0)
            self.assertNotIn('-k',command)
            self.assertNotIn('--lf',command)

    def test_exact_training_bound_scope_executes_related_modules_and_preserves_fallback(self):
        root=Path(__file__).resolve().parents[3]
        scope=list(catalog.MODEL_TRAINING_BOUND_SCOPE)
        def controller(paths,required=("architecture",)):
            return next(row for row in catalog.plan(root,paths,list(required),'synthetic-training-bound')['selected'] if row['id']=='control-plane')
        selected=controller(scope)
        self.assertIn('test_control_plane_model_training_worker.',selected['argv'])
        self.assertIn('test_control_plane_focused.',selected['argv'])
        self.assertIn('test_control_plane_training_result_validation.',selected['argv'])
        self.assertEqual(selected['timeout'],1200)
        core=list(catalog.MODEL_TRAINING_ROUTING_SCOPE)
        owners=list(catalog.MODEL_TRAINING_OWNER_SCOPE)
        for paths in [core,core+owners,scope+owners,*[core+[name] for name in owners]]:
            with self.subTest(known_scope=paths):
                chosen=controller(paths)
                self.assertIn('test_control_plane_model_training_worker.',chosen['argv'])
                self.assertIn('test_control_plane_focused.',chosen['argv'])
                self.assertEqual(chosen['timeout'],1200)
        automatic={row['id'] for row in catalog.plan(root,core+[owners[0]],["architecture"],
            'synthetic-training-owner')['selected']}
        self.assertIn('model-training-worker-unit',automatic)
        # Shared-only, unknown mixed, incomplete and explicitly generic work
        # cannot borrow this closed known-source profile.
        for paths,required in [
            (scope + ['docs/unrelated.md'], ('control-plane',)),
            ([], ('control-plane',)),
            (core[:-1], ('control-plane',)),
            ([owners[0]], ('control-plane',)),
            (core + ['modules/adapters/runtime/python/createPythonRuntimePort.ts'], ('control-plane',)),
            (scope, ('control-plane', 'focused-tests')),
            (scope + ['docs/unrelated.md'], ('architecture',)),
            (core[:-1], ('architecture',)),
            ([owners[0]], ('architecture',)),
            (core + ['modules/adapters/runtime/python/createPythonRuntimePort.ts'], ('architecture',)),
        ]:
            if 'control-plane' not in required:
                automatic={row['id']:row for row in catalog.plan(root,paths,list(required),'synthetic-training-bound')['selected']}
                if 'control-plane' not in automatic:
                    self.assertEqual(paths,[owners[0]])
                    self.assertIn('model-training-worker-unit',automatic)
                    continue
            self.assertNotIn('-k',controller(paths,required)['argv'])
        with patch.object(catalog,'_automatic_files_available',return_value=False):
            self.assertNotIn('-k',controller(scope)['argv'])
        original=catalog._automatic_files_available
        support=(catalog.MODEL_TRAINING_BOUND_REQUIRED+
            catalog.PUBLISHED_FORM_CHECKS['headless-training-result-validation-unit']['automatic_required_files'])
        for missing in support:
            def without_fixture(repo,check):
                return False if missing in check.get('automatic_required_files',()) else original(repo,check)
            with self.subTest(missing_support=missing),patch.object(catalog,'_automatic_files_available',side_effect=without_fixture):
                self.assertNotIn('-k',controller(scope)['argv'])

    def test_invalid_source_is_not_guessed_or_executed(self):
        name = self.put('modules/adapters/example/test_invalid.py', 'def test_invalid(:\n')
        with self.assertRaises(SyntaxError): focused.python_test_command(self.root, name)

    def test_test_only_changes_select_whole_changed_files_without_siblings(self):
        selected = self.put('modules/adapters/example/owned.unit.test.ts', "import test from 'node:test';\n")
        sibling = self.put('modules/adapters/example/unrelated.unit.test.ts', "throw Error('must not execute');\n")
        with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys([selected, sibling], 'fixture')}) as snapshots:
            self.assertEqual(focused.commands(self.root, [selected]), [['node', '--import', 'tsx', '--test', '--', selected]])
            snapshots.assert_called_once_with(self.root)

    def test_test_only_mixed_runners_keep_each_complete_file(self):
        node = self.put('modules/adapters/example/owned.unit.test.mjs', "import test from 'node:test';\n")
        ui = self.put('apps/example/tests/owned.unit.test.tsx', "import {test} from 'vitest';\n")
        python = self.put('modules/adapters/other/test_owned.py', 'import unittest\nclass Cases(unittest.TestCase): pass\n')
        sibling = self.put('modules/adapters/other/test_sibling.py', 'raise RuntimeError("must not execute")\n')
        with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys([node, ui, python, sibling], 'fixture')}):
            self.assertEqual(focused.commands(self.root, [python, ui, node]), [
                ['node', '--test', '--', node],
                ['node', 'dev-tools/helpers/run_vitest_checks.mjs', '--', ui],
                focused.python_test_command(self.root, python),
            ])

    def test_production_helper_config_docs_and_unknown_inputs_keep_owner_expansion(self):
        node = self.put('modules/adapters/example/owned.unit.test.mjs', "import test from 'node:test';\n")
        sibling = self.put('modules/adapters/example/sibling.unit.test.mjs', "import test from 'node:test';\n")
        extras = [self.put(name, '\n') for name in (
            'modules/adapters/example/production.mjs',
            'dev-tools/helpers/collector.py',
            'dev-tools/config/example.json',
            'modules/adapters/example/README.md',
            'modules/adapters/example/fixture.md',
            'modules/adapters/example/unknown.test.json',
            'modules/adapters/example/shared.test.fixture.ts',
            'modules/adapters/example/vitest.test.config.mjs',
        )]
        files = dict.fromkeys([node, sibling, *extras], 'fixture')
        for extra in [*extras, 'modules/adapters/example/test_missing.py']:
            with self.subTest(extra=extra), patch.object(focused, 'snapshot', return_value={'files': files}):
                commands = focused.commands(self.root, [node, extra])
                self.assertTrue(any(node in command and sibling in command for command in commands))

    def test_duplicate_test_inputs_keep_original_owner_expansion(self):
        node = self.put('modules/adapters/example/owned.unit.test.mjs', "import test from 'node:test';\n")
        sibling = self.put('modules/adapters/example/sibling.unit.test.mjs', "import test from 'node:test';\n")
        with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys([node, sibling], 'fixture')}):
            self.assertEqual(focused.commands(self.root, [node, node]), [['node', '--test', '--', node, sibling]])

    def test_automatic_test_selection_keeps_ai_exclusion_and_empty_refusal(self):
        from control_plane.contracts import ControlError
        ordinary = self.put('modules/adapters/example/ordinary.unit.test.mjs', "import test from 'node:test';\n")
        ai = self.put('modules/adapters/example/model.ai.test.mjs', '// @test-suite ai\nthrow Error("must not execute");\n')
        controlled = self.put('modules/adapters/example/test_bounded_model_loader.py', 'def test_value(): raise RuntimeError("must not execute")\n')
        with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys([ordinary, ai, controlled], 'fixture')}):
            for target in (ai, controlled):
                self.assertEqual(focused.commands(self.root, [target]), [['node', '--test', '--', ordinary]])
        for target in (ai, controlled):
            with self.subTest(target=target), patch.object(focused, 'snapshot', return_value={'files': {target: 'fixture'}}):
                with self.assertRaises(ControlError): focused.commands(self.root, [target])

    def test_automatic_test_selection_refuses_escaping_paths_before_collection(self):
        from control_plane.contracts import ControlError
        with patch.object(focused, 'snapshot', return_value={'files': {'../escaped.unit.test.mjs': 'fixture'}}):
            with self.assertRaises(ControlError): focused.commands(self.root, ['../escaped.unit.test.mjs'])

    def test_test_only_selection_retains_the_three_hundred_file_bound(self):
        from control_plane.contracts import ControlError
        tests = [self.put(f'modules/adapters/example/{index:03d}.unit.test.mjs', "import test from 'node:test';\n") for index in range(301)]
        with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys(tests, 'fixture')}):
            commands = focused.commands(self.root, tests[:300])
            self.assertEqual(len(commands), 25)
            self.assertEqual({value for command in commands for value in command if value in tests}, set(tests[:300]))
            with self.assertRaises(ControlError): focused.commands(self.root, tests)

    def test_automatic_test_only_execution_runs_every_case_and_keeps_failure(self):
        source = ('import unittest\nclass Cases(unittest.TestCase):\n'
                  '    def test_one(self): self.assertEqual(1, 1)\n'
                  '    def test_two(self): self.assertEqual(2, 2)\n')
        selected = self.put('modules/adapters/example/test_owned.py', source)
        sibling = self.put('modules/adapters/example/test_unrelated.py', 'raise RuntimeError("must not execute")\n')
        env = {**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'}
        env.pop('PYTHONOPTIMIZE', None); env.pop('PYTHONPATH', None)
        for value, code in ((source, 0), (source.replace('self.assertEqual(2, 2)', 'self.assertEqual(2, 3)'), 1)):
            self.put(selected, value)
            with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys([selected, sibling], 'fixture')}):
                commands = focused.commands(self.root, [selected])
            self.assertEqual(len(commands), 1)
            result = subprocess.run(commands[0], cwd=self.root, env=env, capture_output=True, text=True, timeout=10,
                                    **_background_process_options())
            self.assertEqual(result.returncode, code, result.stderr)
            self.assertIn('Ran 2 tests', result.stderr)
            self.assertNotIn('must not execute', result.stderr)

    def test_bounded_owner_selection_keeps_all_controlled_python_files_excluded(self):
        names = [self.put('modules/adapters/example/' + name, 'def test_value(): pass\n') for name in (
            'test_normal.py', 'test_constrained_json_outlines_integration.py', 'test_context_generation_ai_e2e.py',
            'test_model_training_task_matrix_e2e.py', 'test_bounded_model_loader_native.py', 'test_bounded_model_loader.py')]
        foreign = self.put('modules/adapters/foreign/test_other.py', 'def test_value(): pass\n')
        with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys([*names, foreign], 'fixture')}):
            commands = focused.commands(self.root, [names[0]])
        self.assertEqual(len(commands), 1)
        self.assertEqual(commands[0][-1], names[0])

    def test_every_controlled_python_file_is_denied_by_exact_and_profile_selection(self):
        import json
        from control_plane.contracts import ControlError
        for name in ('test_constrained_json_outlines_integration.py', 'test_context_generation_ai_e2e.py',
                     'test_model_training_task_matrix_e2e.py', 'test_bounded_model_loader_native.py', 'test_bounded_model_loader.py'):
            path = self.put('modules/adapters/example/' + name, 'def test_value(): pass\n')
            self.put('dev-tools/config/contributor-check-profiles.json', json.dumps({
                'schema_version': 'contributor-check-profiles-v1',
                'profiles': {'owned': {'test_paths': [path], 'source_paths': [path]}}}))
            with self.subTest(name=name), patch.object(focused, 'snapshot', return_value={'files': {path: 'fixture'}}):
                with self.assertRaises(ControlError):
                    focused.commands(self.root, [path], exact=True)
                with self.assertRaises(ControlError):
                    focused.profile_commands(self.root, 'owned')

    def test_environment_removes_all_ambient_pytest_controls_without_mutating_input(self):
        source = {'PATH': 'fixture', 'PYTEST_ADDOPTS': '-p evil --pdb', 'PYTEST_PLUGINS': 'evil', 'PYTEST_CURRENT_TEST': 'foreign', 'pytest_debug': '1', 'PYTHONOPTIMIZE': '2'}
        result = focused.pytest_environment(source)
        self.assertEqual(result, {'PATH': 'fixture', 'PYTEST_DISABLE_PLUGIN_AUTOLOAD': '1'})
        self.assertIn('PYTEST_ADDOPTS', source)

    def test_registered_profiles_exclude_every_controlled_python_test(self):
        import json
        root = Path(__file__).resolve().parents[3]
        profiles = json.loads((root / 'dev-tools/config/contributor-check-profiles.json').read_bytes())['profiles']
        violations = [(name, path) for name, profile in profiles.items() for path in profile['test_paths']
                      if Path(path).name in focused.CONTROLLED_PYTHON_TESTS]
        self.assertEqual(violations, [])

    def test_model_file_listing_profile_runs_only_read_only_listing_tests(self):
        root = Path(__file__).resolve().parents[3]
        profile = 'model-file-listing'
        adapter = 'modules/adapters/model/local/createLocalModelFileListerAdapter.ts'
        tests = [
            'modules/adapters/model/local/tests/createLocalGeneratedModelStorageAdapter.unit.test.ts',
            'modules/adapters/model/local/tests/createLocalModelFileListerAdapter.unit.test.ts',
            'modules/application/use-cases/model/tests/list-model-files.use-case.unit.test.ts',
            'modules/application/use-cases/tests/train-model.use-case.unit.test.ts',
        ]
        with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys(tests, 'fixture')}):
            self.assertEqual(focused.profile_commands(root, profile), [['node', '--import', 'tsx', '--test', '--', *tests]])

        owned = [adapter, tests[0], 'dev-tools/config/contributor-check-profiles.json']
        plan = catalog.plan(root, owned, ['architecture'], 'synthetic')
        self.assertIn(profile, [check['id'] for check in plan['selected']])
        self.assertNotIn('focused-tests', [check['id'] for check in plan['selected']])

        unrelated = 'modules/adapters/model/local/createLocalModelFilesDeleteAdapter.ts'
        plan = catalog.plan(root, [*owned, unrelated], ['architecture'], 'synthetic')
        self.assertIn('focused-tests', [check['id'] for check in plan['selected']])

    def test_model_download_profile_runs_exact_ownership_and_real_cache_tests(self):
        import json
        root = Path(__file__).resolve().parents[3]
        profile = 'model-download-ownership'
        adapter = 'modules/adapters/runtime/python/createPythonRuntimeTaskRegistryAdapter.ts'
        tests = [
            'modules/adapters/runtime/python/tests/createPythonRuntimeTaskRegistryAdapter.unit.test.ts',
            'modules/application/use-cases/model/tests/model-download-tasks.use-case.unit.test.ts',
        ]
        tests.extend([
            'modules/contracts/runtime/python-runtime-startup-diagnostics.unit.test.ts',
            'modules/contracts/ipc/tests/desktop-python-runtime-contract.unit.test.ts',
            'modules/adapters/runtime/python/tests/pythonRuntimeStartupDiagnostics.unit.test.ts',
            'modules/adapters/runtime/python/tests/preparePythonRuntimeEnvironment.unit.test.ts',
            'modules/adapters/runtime/python/tests/ensurePythonRuntimeWorkerDependencies.unit.test.ts',
            'modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts',
            'modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts',
            'modules/hosts/desktop/composition/tests/desktopPythonStartupDiagnostics.unit.test.ts',
            'modules/hosts/desktop/composition/tests/desktopPythonRuntimeHelpers.unit.test.ts',
            'modules/adapters/transport/ipc-electron/tests/register-python-runtime-ipc.unit.test.ts',
        ])
        ui = [
            'apps/desktop/src/renderer/features/models/tests/desktop-model-download-preload.ui.test.tsx',
            'apps/desktop/src/renderer/features/python-runtime/tests/desktop-python-runtime-client.unit.test.ts',
            'apps/desktop/src/renderer/features/python-runtime/tests/python-runtime-controls.recovery.ui.test.tsx',
        ]
        worker = 'modules/adapters/runtime/python/worker/tests/test_local_text_generation.py'
        with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys([*tests, *ui, worker], 'fixture')}):
            self.assertEqual(focused.profile_commands(root, profile), [
                ['node', '--import', 'tsx', '--test', '--', *sorted(tests)],
                ['node', 'dev-tools/helpers/run_vitest_checks.mjs', '--', *ui],
                [sys.executable, '-B', '-m', 'unittest', 'discover', '-s', 'modules/adapters/runtime/python/worker/tests', '-p', 'test_local_text_generation.py'],
            ])

        config = 'dev-tools/config/contributor-check-profiles.json'
        owned = [adapter, config, tests[0], worker,
                 'modules/adapters/runtime/python/README.md',
                 'modules/adapters/runtime/python/worker/tasks/local_text_generation.py',
                 'modules/adapters/runtime/python/worker/README.md',
                 'docs/architecture/runtime-model.md']
        plan = catalog.plan(root, owned, [profile, 'architecture'], 'synthetic')
        self.assertIn(profile, [check['id'] for check in plan['selected']])
        self.assertNotIn('focused-tests', [check['id'] for check in plan['selected']])

        unrelated = 'modules/adapters/runtime/python/unowned-download-source.py'
        plan = catalog.plan(root, [*owned, unrelated], [profile], 'synthetic')
        self.assertIn('focused-tests', [check['id'] for check in plan['selected']])
        plan = catalog.plan(root, owned, [profile, 'focused-tests'], 'synthetic')
        self.assertIn('focused-tests', [check['id'] for check in plan['selected']])

        incomplete = json.loads((root / config).read_text(encoding='utf-8'))
        incomplete['profiles'][profile]['source_paths'].remove(adapter)
        self.put(config, json.dumps(incomplete))
        plan = catalog.plan(self.root, [adapter], [profile], 'synthetic')
        self.assertIn('focused-tests', [check['id'] for check in plan['selected']])

    def test_ingestion_profile_covers_bounded_provider_browse_without_waiving_unknown_sources(self):
        import json
        root = Path(__file__).resolve().parents[3]
        profile_id = 'ingestion-publication'
        config = 'dev-tools/config/contributor-check-profiles.json'
        owned = [
            'modules/adapters/storage/huggingface/createHuggingFaceArtifactRepoStorageAdapter.ts',
            'modules/adapters/storage/huggingface/tests/createHuggingFaceArtifactRepoStorageAdapter.unit.test.ts',
            'modules/adapters/storage/huggingface/datasetParquetBrowseSession.ts',
            'modules/adapters/storage/huggingface/tests/datasetParquetBrowseSession.unit.test.ts',
            'modules/adapters/storage/huggingface/README.md',
        ]
        data = json.loads((root / config).read_text(encoding='utf-8'))
        profile = data['profiles'][profile_id]
        self.assertTrue(set(owned).issubset(profile['source_paths']))
        self.assertTrue({owned[1], owned[3]}.issubset(profile['test_paths']))
        self.assertLessEqual(len(profile['source_paths']), 200)
        self.assertLessEqual(len(profile['test_paths']), 100)
        commands = focused.profile_commands(root, profile_id)
        self.assertTrue(any(argv[:4] == ['node', '--import', 'tsx', '--test'] and owned[1] in argv for argv in commands))
        self.assertTrue(any(argv[:2] == ['node', 'dev-tools/helpers/run_vitest_checks.mjs'] and owned[3] in argv for argv in commands))
        selected = lambda paths, required: {row['id'] for row in catalog.plan(root, paths, required, 'synthetic-provider-browse')['selected']}
        required = [profile_id, 'control-plane']
        self.assertIn(profile_id, selected(owned, required))
        self.assertNotIn('focused-tests', selected(owned, required))
        self.assertIn('focused-tests', selected(owned, ['control-plane']))
        self.assertIn('focused-tests', selected([*owned, 'modules/adapters/storage/huggingface/unowned-provider.ts'], required))
        self.assertIn('focused-tests', selected(owned, [*required, 'focused-tests']))
        profile['source_paths'].remove(owned[2])
        self.put(config, json.dumps(data))
        incomplete = catalog.plan(self.root, owned, [profile_id], 'synthetic-provider-browse')
        self.assertIn('focused-tests', {row['id'] for row in incomplete['selected']})

    def test_notification_dismiss_focus_profile_runs_only_notification_components(self):
        root = Path(__file__).resolve().parents[3]
        profile = 'notification-dismiss-focus'
        area = 'modules/ui/shared/notifications'
        timing = f'{area}/tests/NotificationCenter.interaction.ui.test.tsx'
        actions = f'{area}/tests/notification-center-actions.ui.test.tsx'
        focus = f'{area}/tests/notification-dismiss-focus.ui.test.tsx'
        state = f'{area}/tests/notificationState.unit.test.ts'
        with patch.object(focused, 'snapshot', return_value={'files': dict.fromkeys([timing, actions, focus, state], 'fixture')}):
            self.assertEqual(focused.profile_commands(root, profile), [
                ['node', '--import', 'tsx', '--test', '--', timing, state],
                ['node', 'dev-tools/helpers/run_vitest_checks.mjs', '--', actions, focus],
            ])
        owned = [f'{area}/NotificationCenter.tsx', focus, 'dev-tools/config/contributor-check-profiles.json']
        plan = catalog.plan(root, owned, ['architecture'], 'synthetic')
        self.assertIn(profile, [check['id'] for check in plan['selected']])
        self.assertNotIn('operational-ui', [check['id'] for check in plan['selected']])
        self.assertNotIn('focused-tests', [check['id'] for check in plan['selected']])
        plan = catalog.plan(root, [*owned, f'{area}/TaskObservationProvider.tsx'], ['architecture'], 'synthetic')
        self.assertIn('focused-tests', [check['id'] for check in plan['selected']])

    def test_functionality_profile_plans_fake_coverage_and_keeps_native_source_responsibility(self):
        import json
        root = Path(__file__).resolve().parents[3]
        profile = json.loads((root / 'dev-tools/config/contributor-check-profiles.json').read_bytes())['profiles']['functionality-outcomes']
        pure = 'dev-tools/scripts/qualification/tests/test_offload_supplier_boundary.py'
        native = ['modules/adapters/runtime/python/worker/tests/test_bounded_model_loader.py',
                  'modules/adapters/runtime/python/worker/tests/test_bounded_model_loader_native.py']
        self.assertIn(pure, profile['test_paths'])
        self.assertIn(pure, profile['source_paths'])
        for path in native:
            self.assertIn(path, profile['source_paths'])
            self.assertNotIn(path, profile['test_paths'])
        # Planning inspects source and returns commands; it does not execute them.
        commands = focused.profile_commands(root, 'functionality-outcomes')
        self.assertIn(focused.python_test_command(root, pure), commands)
        self.assertTrue(all(path not in command for command in commands for path in native))

    def test_functionality_profile_copies_the_actual_node_reader_dependency(self):
        import json
        import os
        import shutil
        import subprocess

        root = Path(__file__).resolve().parents[3]
        profile = json.loads((root / 'dev-tools/config/contributor-check-profiles.json').read_bytes())['profiles']['functionality-outcomes']
        core = 'dev-tools/scripts/qualification/functionality-qualification-core.mjs'
        reader = 'dev-tools/scripts/qualification/roadmap-record-storage.mjs'
        for name in (core, reader):
            self.assertIn(name, profile['source_paths'])
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((root / name).read_bytes())

        node = shutil.which('node')
        self.assertIsNotNone(node, 'The fixed Node import probe requires the existing Node runtime.')
        script = ('import {pathToFileURL} from "node:url"; '
                  'try { await import(pathToFileURL(process.argv[1]).href); '
                  'console.log(JSON.stringify({loaded:true})); } '
                  'catch (error) { console.log(JSON.stringify({loaded:false, '
                  'code:error.code === "ERR_MODULE_NOT_FOUND" ? error.code : "other"})); process.exitCode=1; }')
        env = dict(os.environ)
        env.pop('NODE_TEST_CONTEXT', None)

        def imported():
            result = subprocess.run([node, '--input-type=module', '--eval', script, str(self.root / core)],
                                    cwd=self.root, env=env, capture_output=True, text=True, timeout=10, **_background_process_options())
            self.assertLessEqual(len(result.stdout) + len(result.stderr), 8192)
            return result.returncode, json.loads(result.stdout)

        self.assertEqual(imported(), (0, {'loaded': True}))
        (self.root / reader).unlink()
        self.assertEqual(imported(), (1, {'loaded': False, 'code': 'ERR_MODULE_NOT_FOUND'}))

    def test_deterministic_support_route_requires_exact_scope_and_executes_both_modules(self):
        import os
        import subprocess

        for name in catalog.DETERMINISTIC_SUPPORT_REQUIRED:
            self.put(name, '\n')
        scope = list(catalog.DETERMINISTIC_SUPPORT_SCOPE)

        def controller(paths, required=None):
            plan = catalog.plan(self.root, paths, required or ['control-plane'], 'synthetic-support-candidate')
            return next(check['argv'] for check in plan['selected'] if check['id'] == 'control-plane')

        command = controller(scope, ['architecture'])
        self.assertEqual(command[-4:], ['-k', 'test_control_plane_deterministic_support.', '-k', 'test_control_plane_focused.'])
        full = next(check['argv'] for check in catalog.definitions(self.root) if check['id'] == 'control-plane')
        for paths in ([], scope[:-1], [scope[0]], [*scope, 'dev-tools/helpers/control_plane/common.py'],
                      [*scope, 'dev-tools/helpers/control_plane/unknown.py']):
            with self.subTest(paths=paths):
                self.assertEqual(controller(paths), full)
                if paths:self.assertEqual(controller(paths, ['architecture']), full)
                else:self.assertNotIn('control-plane', {check['id'] for check in
                    catalog.plan(self.root, paths, ['architecture'], 'synthetic-support-candidate')['selected']})
        self.assertEqual(controller(scope, ['control-plane']), full)
        self.assertEqual(controller(scope, ['control-plane', 'focused-tests']), full)
        dependency = self.root / 'dev-tools/helpers/run_focused_checks.py'
        dependency.unlink()
        self.assertEqual(controller(scope), full)
        self.assertEqual(controller(scope, ['architecture']), full)
        dependency.mkdir()
        self.assertEqual(controller(scope), full)
        self.assertEqual(controller(scope, ['architecture']), full)
        dependency.rmdir()
        dependency.write_text('\n')

        # Execute the exact planned command on controlled modules. The selected
        # tests need sibling imports, and an actual failing assertion must fail.
        self.put('dev-tools/helpers/tests/sibling.py', 'VALUE = True\n')
        source = ('import unittest\nfrom sibling import VALUE\nclass Checks(unittest.TestCase):\n'
                  '    def test_fixture(self): self.assertTrue(VALUE)\n')
        first = 'dev-tools/helpers/tests/test_control_plane_deterministic_support.py'
        second = 'dev-tools/helpers/tests/test_control_plane_focused.py'
        self.put(first, source)
        self.put(second, source)
        self.put('dev-tools/helpers/tests/test_control_plane_unselected.py',
                 'import unittest\nclass Excluded(unittest.TestCase):\n    def test_unselected(self): self.fail("must not execute")\n')
        env = {k: v for k, v in os.environ.items() if k != 'PYTHONOPTIMIZE'}
        positive = subprocess.run(command, cwd=self.root, env=env, capture_output=True, text=True, timeout=10, **_background_process_options())
        self.assertEqual(positive.returncode, 0)
        self.assertIn('Ran 2 tests', positive.stderr)
        self.put(second, source.replace('assertTrue(VALUE)', 'assertFalse(VALUE)'))
        negative = subprocess.run(command, cwd=self.root, env=env, capture_output=True, text=True, timeout=10, **_background_process_options())
        self.assertEqual(negative.returncode, 1)
        self.assertIn('FAILED (failures=1)', negative.stderr)

    def test_fake_supplier_suite_retains_every_legacy_pure_case_without_native_collection(self):
        import importlib.util
        root = Path(__file__).resolve().parents[3]
        spec = importlib.util.spec_from_file_location('fake_supplier_collection_probe',
            root / 'dev-tools/scripts/qualification/tests/test_offload_supplier_boundary.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        # Parent CLI selection must not filter this independent nested census.
        loader = unittest.TestLoader()
        expected = set(loader.getTestCaseNames(module.fixtures.GenerationBoundsTests))
        expected.update(loader.getTestCaseNames(module.fixtures.PinnedLoaderBoundaryTests))
        native = {'test_pinned_supplier_exact_alias_lookup_reads_the_canonical_tensor',
                  'test_meta_tie_sentinel_is_removed_without_touching_real_tied_storage'}
        expected.update(set(loader.getTestCaseNames(module.fixtures.SafeDiskAliasTests)) - native)
        def cases(suite):
            for item in suite:
                if isinstance(item, unittest.TestSuite): yield from cases(item)
                else: yield item._testMethodName
        actual = set(cases(loader.loadTestsFromModule(module)))
        self.assertEqual(len(expected), 19)
        self.assertTrue(expected <= actual, sorted(expected - actual))
        self.assertTrue(actual.isdisjoint(native))

    def test_optimized_parent_is_refused_before_planning_or_execution(self):
        with patch.object(focused.sys, 'flags', SimpleNamespace(optimize=1)), patch.object(focused, 'commands') as commands, patch.object(focused.subprocess, 'run') as run:
            self.assertEqual(focused.main(), 1)
            commands.assert_not_called()
            run.assert_not_called()

    def test_plain_unittest_child_does_not_inherit_optimization(self):
        with patch.object(focused.os, 'environ', {**focused.os.environ, 'PYTHONOPTIMIZE': '2'}), patch.object(sys, 'argv', ['focused', '--regression-test', 'modules/adapters/example/test.py']), patch.object(focused, 'commands', return_value=[[sys.executable, '-m', 'unittest']]), patch.object(focused.subprocess, 'run', return_value=SimpleNamespace(returncode=0)) as run:
            self.assertEqual(focused.main(), 0)
            self.assertNotIn('PYTHONOPTIMIZE', run.call_args.kwargs['env'])

    def test_main_preserves_failed_and_empty_collection_exit_codes(self):
        for code in (1, 5):
            with self.subTest(code=code), patch.object(sys, 'argv', ['focused', '--regression-test', 'modules/adapters/example/test.py']), patch.object(focused, 'commands', return_value=[[sys.executable, '-m', 'pytest']]), patch.object(focused, 'pytest_tooling_ready', return_value=True), patch.object(focused.subprocess, 'run', return_value=type('Result', (), {'returncode': code})()) as run:
                self.assertEqual(focused.main(), code)
                self.assertEqual(run.call_args.kwargs['env']['PYTEST_DISABLE_PLUGIN_AUTOLOAD'], '1')

    def test_missing_or_wrong_tooling_refuses_without_install_or_test_execution(self):
        with patch.object(sys, 'argv', ['focused', '--regression-test', 'modules/adapters/example/test.py']), patch.object(focused, 'commands', return_value=[[sys.executable, '-m', 'pytest']]), patch.object(focused, 'pytest_tooling_ready', return_value=False), patch.object(focused.subprocess, 'run') as run:
            self.assertEqual(focused.main(), 1)
            run.assert_not_called()

    def test_tooling_readiness_requires_hash_policy_exact_versions_and_known_markers(self):
        name = 'dev-tools/helpers/requirements-tests.txt'
        valid = '--only-binary=:all:\n--require-hashes\npytest==9.1.1 --hash=sha256:' + 'a' * 64 + '\n'
        self.put(name, valid)
        with patch.object(focused.importlib.metadata, 'version', return_value='9.1.1'):
            self.assertTrue(focused.pytest_tooling_ready(self.root))
        for value in (valid.replace('--require-hashes\n', ''), valid.replace('9.1.1', '9.1.2'), valid + valid.splitlines()[-1] + '\n', valid.replace(' --hash', '; unknown == "yes" --hash'), valid.replace(' --hash', '; python_version < "3.11" --hash')):
            self.put(name, value)
            with patch.object(focused.importlib.metadata, 'version', return_value='9.1.1'):
                self.assertFalse(focused.pytest_tooling_ready(self.root))
        self.put(name, valid)
        for result in ('wrong', focused.importlib.metadata.PackageNotFoundError('pytest')):
            with patch.object(focused.importlib.metadata, 'version', side_effect=result if isinstance(result, Exception) else None, return_value=result):
                self.assertFalse(focused.pytest_tooling_ready(self.root))

    def test_fixed_config_and_lock_are_controller_inputs_without_waiving_other_owners(self):
        plan = catalog.plan(self.root, ['dev-tools/config/pytest-focused.ini', 'dev-tools/helpers/requirements-tests.txt'], ['control-plane'], 'fixture')
        self.assertEqual(plan['coverage']['dev-tools/config/pytest-focused.ini'], ['control-plane'])
        self.assertIn('dependencies', plan['coverage']['dev-tools/helpers/requirements-tests.txt'])
        self.assertNotIn('focused-tests', [row['id'] for row in plan['selected']])
        other = catalog.plan(self.root, ['dev-tools/config/other.ini'], ['control-plane'], 'fixture')
        self.assertIn('focused-tests', other['coverage']['dev-tools/config/other.ini'])

    def test_semantic_curation_profile_covers_only_its_declared_runtime_paths(self):
        import json
        root = Path(__file__).resolve().parents[3]
        data = json.loads((root / 'dev-tools/config/contributor-check-profiles.json').read_bytes())
        profile = data['profiles']['dataset-semantic-curation']
        tests = {
            'modules/adapters/runtime/python/worker/tests/test_semantic_curation.py',
            'modules/adapters/runtime/python/worker/tests/test_advanced_dataset_preparation.py',
            'modules/adapters/runtime/python/worker/tests/test_dataset_quality.py',
        }
        self.assertEqual(set(profile['test_paths']), tests)
        owned = [
            'modules/adapters/runtime/python/worker/tasks/semantic_curation.py',
            'modules/adapters/runtime/python/worker/tests/test_semantic_curation.py',
            'modules/adapters/runtime/python/worker/README.md',
        ]
        self.assertTrue(set(owned).issubset(profile['source_paths']))
        plan = catalog.plan(root, owned, ['control-plane'], 'fixture')
        self.assertIn('dataset-semantic-curation', [row['id'] for row in plan['selected']])
        self.assertNotIn('focused-tests', [row['id'] for row in plan['selected']])
        other = catalog.plan(root, [*owned,
            'modules/adapters/runtime/python/worker/tasks/unowned_task.py'],
            ['control-plane'], 'fixture')
        self.assertIn('focused-tests', [row['id'] for row in other['selected']])

    def test_profile_reuses_one_source_view_and_preserves_exact_commands(self):
        import json
        node = self.put('modules/adapters/example/owned.unit.test.mjs', "import test from 'node:test';\n")
        python = self.put('modules/adapters/example/test_owned.py', 'import unittest\nclass Cases(unittest.TestCase): pass\n')
        files = {node: 'fixture', python: 'fixture'}
        self.put('dev-tools/config/contributor-check-profiles.json', json.dumps({
            'schema_version': 'contributor-check-profiles-v1',
            'profiles': {'owned': {'test_paths': [python, node], 'source_paths': [python, node]}}}))
        with patch.object(focused, 'snapshot', return_value={'files': files}) as snapshots:
            direct = focused.commands(self.root, [python, node], exact=True)
            snapshots.assert_called_once_with(self.root)
        with patch.object(focused, 'snapshot', return_value={'files': files}) as snapshots:
            self.assertEqual(focused.profile_commands(self.root, 'owned'), direct)
            snapshots.assert_called_once_with(self.root)

    def test_profile_and_direct_planning_do_not_cache_across_calls(self):
        import json
        from control_plane.contracts import ControlError
        node = self.put('modules/adapters/example/owned.unit.test.mjs', "import test from 'node:test';\n")
        self.put('dev-tools/config/contributor-check-profiles.json', json.dumps({
            'schema_version': 'contributor-check-profiles-v1',
            'profiles': {'owned': {'test_paths': [node], 'source_paths': [node]}}}))
        with patch.object(focused, 'snapshot', side_effect=[{'files': {node: 'fixture'}}, {'files': {}}, {'files': {}}]) as snapshots:
            self.assertEqual(focused.profile_commands(self.root, 'owned'), [['node', '--test', '--', node]])
            with self.assertRaises(ControlError): focused.profile_commands(self.root, 'owned')
            with self.assertRaises(ControlError): focused.commands(self.root, [node], exact=True)
            self.assertEqual(snapshots.call_args_list, [unittest.mock.call(self.root)] * 3)

    def test_profile_single_view_still_rejects_ai_missing_and_escaping_tests(self):
        import json
        from control_plane.contracts import ControlError
        ai = self.put('modules/adapters/example/ai.unit.test.mjs', '// @test-suite ai\n')
        cases = [(ai, {ai: 'fixture'}), ('modules/adapters/example/missing.unit.test.mjs', {}),
                 ('../escape.unit.test.mjs', {'../escape.unit.test.mjs': 'fixture'})]
        for name, files in cases:
            self.put('dev-tools/config/contributor-check-profiles.json', json.dumps({
                'schema_version': 'contributor-check-profiles-v1',
                'profiles': {'owned': {'test_paths': [name], 'source_paths': [name]}}}))
            with self.subTest(name=name), patch.object(focused, 'snapshot', return_value={'files': files}) as snapshots:
                with self.assertRaises(ControlError): focused.profile_commands(self.root, 'owned')
                snapshots.assert_called_once_with(self.root)

    def test_only_review_site_binds_nested_python_without_mutating_caller(self):
        for profile in ('review-site', 'functionality-outcomes'):
            for ambient in (None, 'synthetic-never-executed-python'):
                source = {'PATH': 'synthetic-path', 'PYTHONOPTIMIZE': '2'}
                if ambient is not None: source['PYTHON'] = ambient
                command = ['node', '--test', '--', 'fixed.unit.test.mjs']
                with self.subTest(profile=profile, ambient=ambient), patch.object(focused.os, 'environ', dict(source)), patch.object(sys, 'argv', ['focused', '--profile', profile]), patch.object(focused, 'profile_commands', return_value=[command]), patch.object(focused.subprocess, 'run', return_value=SimpleNamespace(returncode=0)) as run:
                    self.assertEqual(focused.main(), 0)
                    self.assertEqual(dict(focused.os.environ), source)
                    self.assertEqual(run.call_args.args[0], command)
                    child = run.call_args.kwargs['env']
                    self.assertNotIn('PYTHONOPTIMIZE', child)
                    self.assertEqual(child.get('PYTHON'), sys.executable if profile == 'review-site' else ambient)
                    self.assertEqual(run.call_args.kwargs['timeout'], 270)

    def test_only_the_exact_text_regression_gets_the_calibrated_child_budget(self):
        target='modules/adapters/runtime/python/worker/tests/test_train_model_task.py'
        self.assertEqual(focused.profile_command_timeout(None,regression_test=target),570)
        for profile in (None,'functionality-outcomes','review-site'):
            self.assertEqual(focused.profile_command_timeout(profile),270)
            for path in (None,'modules/adapters/other/test_train_model_task.py',target+'.other'):
                self.assertEqual(focused.profile_command_timeout(profile,regression_test=path),270)
        self.assertEqual(focused.profile_command_timeout('functionality-outcomes',regression_test=target),270)
        command=[sys.executable,'-m','unittest']
        with patch.object(sys,'argv',['focused','--regression-test',target]), \
                patch.object(focused,'commands',return_value=[command]) as commands, \
                patch.object(focused.subprocess,'run',return_value=SimpleNamespace(returncode=0)) as run:
            self.assertEqual(focused.main(),0)
            commands.assert_called_once_with(Path(focused.__file__).resolve().parents[2],[target],exact=True)
            self.assertEqual(run.call_args.args[0],command)
            self.assertEqual(run.call_args.kwargs['timeout'],570)
        outer=next(row for row in catalog.definitions(Path(__file__).resolve().parents[3])
            if row['id']=='model-training-worker-unit')['timeout']
        self.assertEqual(outer,600);self.assertEqual(outer-570,30)

    def test_child_timeout_reports_only_a_fixed_diagnostic_type(self):
        import io
        command=[sys.executable,'-m','unittest']
        error=focused.subprocess.TimeoutExpired(['synthetic-private-command'],270,
            output='synthetic-private-output',stderr='synthetic-private-error')
        with patch.object(sys,'argv',['focused','--regression-test','modules/adapters/example/test.py']), \
                patch.object(focused,'commands',return_value=[command]), \
                patch.object(focused.subprocess,'run',side_effect=error), \
                patch.object(sys,'stderr',new_callable=io.StringIO) as stderr:
            self.assertEqual(focused.main(),1)
            self.assertEqual(stderr.getvalue(),'Focused verification exceeded its fixed child limit (TimeoutExpired).\n')

    def test_output_retirement_exact_child_limit_leaves_outer_diagnostic_grace(self):
        target='modules/adapters/runtime/python/worker/tests/test_original_training_output_retirement.py'
        self.assertEqual(focused.profile_command_timeout(None,regression_test=target),90)
        for profile,path in ((None,target+'.other'),('functionality-outcomes',target),(None,target.replace('/worker/','/other/'))):
            self.assertEqual(focused.profile_command_timeout(profile,regression_test=path),270)
        command=[sys.executable,'-m','unittest']
        with patch.object(sys,'argv',['focused','--regression-test',target]), \
                patch.object(focused,'commands',return_value=[command]) as commands, \
                patch.object(focused.subprocess,'run',return_value=SimpleNamespace(returncode=0)) as run:
            self.assertEqual(focused.main(),0)
            commands.assert_called_once_with(Path(focused.__file__).resolve().parents[2],[target],exact=True)
            self.assertEqual(run.call_args.kwargs['timeout'],90)
        outer=next(row for row in catalog.definitions(Path(__file__).resolve().parents[3])
            if row['id']=='headless-training-output-retirement-unit')['timeout']
        self.assertEqual(outer,120);self.assertEqual(outer-90,30)

    def test_original_file_owner_exact_child_limit_leaves_outer_diagnostic_grace(self):
        target='modules/adapters/runtime/python/worker/tests/test_original_training_files.py'
        self.assertEqual(focused.profile_command_timeout(None,regression_test=target),90)
        for profile,path in ((None,target+'.other'),('functionality-outcomes',target),(None,target.replace('/worker/','/other/'))):
            self.assertEqual(focused.profile_command_timeout(profile,regression_test=path),270)
        command=[sys.executable,'-m','unittest']
        with patch.object(sys,'argv',['focused','--regression-test',target]), \
                patch.object(focused,'commands',return_value=[command]) as commands, \
                patch.object(focused.subprocess,'run',return_value=SimpleNamespace(returncode=0)) as run:
            self.assertEqual(focused.main(),0)
            commands.assert_called_once_with(Path(focused.__file__).resolve().parents[2],[target],exact=True)
            self.assertEqual(run.call_args.kwargs['timeout'],90)
        outer=next(row for row in catalog.definitions(Path(__file__).resolve().parents[3])
            if row['id']=='headless-original-training-files-unit')['timeout']
        self.assertEqual(outer,120);self.assertEqual(outer-90,30)

    def test_protected_workflow_exact_file_uses_bounded_child_and_outer_grace(self):
        target='modules/adapters/runtime/python/worker/tests/test_protected_training_workflow.py'
        self.assertEqual(focused.profile_command_timeout(None,regression_test=target),240)
        for profile,path in ((None,target+'.other'),('functionality-outcomes',target),(None,target.replace('/worker/','/other/'))):
            self.assertEqual(focused.profile_command_timeout(profile,regression_test=path),270)
        command=[sys.executable,'-m','unittest']
        with patch.object(sys,'argv',['focused','--regression-test',target]), \
                patch.object(focused,'commands',return_value=[command]) as commands, \
                patch.object(focused.subprocess,'run',return_value=SimpleNamespace(returncode=0)) as run:
            self.assertEqual(focused.main(),0)
            commands.assert_called_once_with(Path(focused.__file__).resolve().parents[2],[target],exact=True)
            self.assertEqual(run.call_args.kwargs['timeout'],240)
        outer=next(row for row in catalog.definitions(Path(__file__).resolve().parents[3])
            if row['id']=='headless-protected-training-workflow-unit')['timeout']
        self.assertEqual(outer,270);self.assertEqual(outer-240,30)

    def test_review_site_python_binding_keeps_failure_exit_and_timeouts(self):
        for code in (1, 5):
            with self.subTest(code=code), patch.object(sys, 'argv', ['focused', '--profile', 'review-site']), patch.object(focused, 'profile_commands', return_value=[['node', '--test', '--', 'fixed.unit.test.mjs']]), patch.object(focused.subprocess, 'run', return_value=SimpleNamespace(returncode=code)) as run:
                self.assertEqual(focused.main(), code)
                self.assertEqual(run.call_args.kwargs['env']['PYTHON'], sys.executable)
                self.assertEqual(run.call_args.kwargs['timeout'], 270)


    def test_review_site_pytest_environment_keeps_selected_python_and_controls(self):
        source = {'PYTHON': 'synthetic-never-executed-python', 'PYTHONOPTIMIZE': '2',
                  'PYTEST_ADDOPTS': '-p synthetic', 'PYTEST_PLUGINS': 'synthetic'}
        command = [sys.executable, '-B', '-m', 'pytest', '--', 'fixed_test.py']
        with patch.object(focused.os, 'environ', dict(source)), patch.object(sys, 'argv', ['focused', '--profile', 'review-site']), patch.object(focused, 'profile_commands', return_value=[command]), patch.object(focused, 'pytest_tooling_ready', return_value=True), patch.object(focused.subprocess, 'run', return_value=SimpleNamespace(returncode=0)) as run:
            self.assertEqual(focused.main(), 0)
            self.assertEqual(run.call_args.args[0], command)
            self.assertEqual(dict(focused.os.environ), source)
            self.assertEqual(run.call_args.kwargs['env'], {'PYTHON': sys.executable, 'PYTEST_DISABLE_PLUGIN_AUTOLOAD': '1'})
            self.assertEqual(run.call_args.kwargs['timeout'], 270)



class FocusedPackageContextRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def selected(self, paths, required=('control-plane',)):
        return {row['id']: row for row in catalog.plan(self.root, paths, list(required), 'synthetic-package-context')['selected']}

    def test_complete_known_scope_runs_all_related_modules_without_model_or_completion_checks(self):
        expected = ['test_control_plane_focused.', 'test_control_plane_model_training_worker.',
                    'test_control_plane_public_model_host_profile.', 'test_control_plane_headless_training_runtime.']
        for paths in (list(catalog.FOCUSED_PACKAGE_CONTEXT_CORE), list(catalog.FOCUSED_PACKAGE_CONTEXT_SCOPE)):
            checks = self.selected(paths, ("architecture",))
            command = checks['control-plane']['argv']
            self.assertEqual(command[-8:], [part for name in expected for part in ('-k', name)])
            self.assertEqual(checks['control-plane']['timeout'], 1200)
            self.assertFalse(any(name.startswith(('completion-', 'headless-public-model-verification-')) for name in checks))

    def test_unknown_mixed_missing_shared_and_explicit_generic_keep_full_fallback(self):
        core = list(catalog.FOCUSED_PACKAGE_CONTEXT_CORE)
        for paths, required in [
            ([], ('control-plane',)),
            (core[:-1], ('control-plane',)),
            ([core[0]], ('control-plane',)),
            (core + ['docs/unrelated.md'], ('control-plane',)),
            (core + ['modules/adapters/runtime/python/createPythonRuntimePort.ts'], ('control-plane',)),
            (core, ('control-plane', 'focused-tests')),
            (core[:-1], ('architecture',)),
            ([core[0]], ('architecture',)),
            (core + ['docs/unrelated.md'], ('architecture',)),
            (core + ['modules/adapters/runtime/python/createPythonRuntimePort.ts'], ('architecture',)),
        ]:
            with self.subTest(paths=paths, required=required):
                self.assertNotIn('test_control_plane_public_model_host_profile.', self.selected(paths, required)['control-plane']['argv'])
        original = catalog._automatic_files_available
        for missing in catalog.FOCUSED_PACKAGE_CONTEXT_REQUIRED:
            def available(root, check):
                return False if missing in check.get('automatic_required_files', ()) else original(root, check)
            with self.subTest(missing=missing), patch.object(catalog, '_automatic_files_available', side_effect=available):
                self.assertNotIn('test_control_plane_public_model_host_profile.', self.selected(core)['control-plane']['argv'])

        for missing in catalog.FOCUSED_PACKAGE_CONTEXT_REQUIRED:

            def available(root, check):
                return False if missing in check.get('automatic_required_files', ()) else original(root, check)
            with self.subTest(missing=missing), patch.object(catalog, '_automatic_files_available', side_effect=available):
                self.assertNotIn('test_control_plane_public_model_host_profile.', self.selected(core, required=('architecture',))['control-plane']['argv'])


class TokenUsageRoutingTests(unittest.TestCase):
    def test_exact_phase_scope_runs_owned_migration_lifecycle_ui_and_portable_guidance(self):
        root = Path(__file__).resolve().parents[3]
        required = ["architecture", 'review-site', 'documentation', 'agent-support']
        selected = {row['id']: row for row in catalog.plan(root, list(catalog.TOKEN_PHASE_SCOPE), required, 'phase-fixture')['selected']}
        for name in ('usage', 'phases', 'capture', 'local_usage', 'delivery', 'evaluations'):
            self.assertIn('test_control_plane_' + name + '.', selected['control-plane']['argv'])
        self.assertEqual(selected['roadmap']['argv'][-2:], ['-k', 'usage_phase'])
        self.assertNotIn('focused-tests', selected)
        for extra, checks in [(['docs/unknown.md'], required), ([], [*required, 'focused-tests'])]:
            result = {row['id']: row for row in catalog.plan(root, [*catalog.TOKEN_PHASE_SCOPE, *extra], checks, 'phase-fixture')['selected']}
            self.assertNotIn('-k', result['control-plane']['argv'])
            self.assertNotIn('-k', result['roadmap']['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            result = {row['id']: row for row in catalog.plan(root, list(catalog.TOKEN_PHASE_SCOPE), required, 'phase-fixture')['selected']}
            self.assertNotIn('-k', result['control-plane']['argv'])
            self.assertNotIn('-k', result['roadmap']['argv'])

    def test_exact_local_scope_covers_capture_work_boundaries_and_preserves_generic_fallback(self):
        root = Path(__file__).resolve().parents[3]
        required = ["architecture", 'review-site', 'documentation', 'agent-support']
        selected = {row['id']: row for row in catalog.plan(root, list(catalog.TOKEN_LOCAL_SCOPE), required, 'synthetic-local')['selected']}
        for module in ('local_usage', 'capture', 'usage', 'delivery', 'evaluations'):
            self.assertIn('test_control_plane_' + module + '.', selected['control-plane']['argv'])
        self.assertIn('documentation', selected); self.assertIn('agent-support', selected)
        self.assertNotIn('focused-tests', selected)
        for extra, checks in [(['docs/unknown.md'], required), ([], required + ['focused-tests'])]:
            result = catalog.plan(root, [*catalog.TOKEN_LOCAL_SCOPE, *extra], checks, 'synthetic-local')
            self.assertNotIn('-k', next(row for row in result['selected'] if row['id'] == 'control-plane')['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            result = catalog.plan(root, list(catalog.TOKEN_LOCAL_SCOPE), required, 'synthetic-local')
            self.assertNotIn('-k', next(row for row in result['selected'] if row['id'] == 'control-plane')['argv'])
        guide = (root / 'AGENTS.md').read_text(encoding='utf-8')
        self.assertIn('Work start/verify/complete', guide); self.assertIn('owning checkout', guide)
        self.assertIn('selected local response capture', (root / 'docs/context/prompt-routing.md').read_text(encoding='utf-8'))

    def test_exact_capture_scope_checks_receiver_and_startup_guidance_with_conservative_fallback(self):
        root = Path(__file__).resolve().parents[3]
        required = ["architecture", 'review-site', 'documentation', 'agent-support']
        selected = {row['id']: row for row in catalog.plan(root, list(catalog.TOKEN_CAPTURE_SCOPE), required, 'synthetic-capture')['selected']}
        self.assertIn('test_control_plane_capture.', selected['control-plane']['argv'])
        self.assertIn('test_control_plane_usage.', selected['control-plane']['argv'])
        self.assertIn('documentation', selected)
        self.assertIn('agent-support', selected)
        self.assertNotIn('focused-tests', selected)
        for extra, checks in [(['docs/unknown.md'], required), ([], required + ['focused-tests'])]:
            value = catalog.plan(root, [*catalog.TOKEN_CAPTURE_SCOPE, *extra], checks, 'synthetic-capture')
            self.assertNotIn('-k', next(row for row in value['selected'] if row['id'] == 'control-plane')['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            value = catalog.plan(root, list(catalog.TOKEN_CAPTURE_SCOPE), required, 'synthetic-capture')
            self.assertNotIn('-k', next(row for row in value['selected'] if row['id'] == 'control-plane')['argv'])
        guidance = (root / 'AGENTS.md').read_text(encoding='utf-8')
        self.assertIn('usage session-start', guidance)
        self.assertIn('adapter_ready', guidance)
        self.assertIn('continue work', guidance)
        self.assertIn('numeric host bridge', (root / 'docs/context/prompt-routing.md').read_text(encoding='utf-8'))

    def test_exact_dashboard_scope_preserves_feature_gates_and_generic_fallback(self):
        root = Path(__file__).resolve().parents[3]
        selected = {row['id']:row for row in catalog.plan(root,list(catalog.TOKEN_DASHBOARD_SCOPE),["architecture",'review-site','documentation','agent-support'],'synthetic-dashboard')['selected']}
        self.assertIn('test_control_plane_usage.', selected['control-plane']['argv'])
        self.assertIn('test_control_plane_site.', selected['control-plane']['argv'])
        self.assertIn('--test-skip-pattern=^contributor control plane passes focused behavioral qualification$',selected['review-site']['argv'])
        for extra,required in [
            (['docs/unrelated.md'], ['control-plane', 'review-site']),
            ([], ['control-plane', 'review-site', 'focused-tests']),
            (['docs/unrelated.md'], ['architecture', 'review-site']),
        ]:
            selected = {row['id']:row for row in catalog.plan(root,[*catalog.TOKEN_DASHBOARD_SCOPE,*extra],required,'synthetic-dashboard')['selected']}
            self.assertNotIn('-k',selected['control-plane']['argv'])
        with patch.object(catalog,'_automatic_files_available',return_value=False):
            selected = {row['id']:row for row in catalog.plan(root,list(catalog.TOKEN_DASHBOARD_SCOPE),["architecture",'review-site'],'synthetic-dashboard')['selected']}
        self.assertNotIn('-k',selected['control-plane']['argv'])

    def test_exact_usage_scope_executes_owned_and_related_cases_without_whole_controller(self):
        root = Path(__file__).resolve().parents[3]
        value = catalog.plan(root, list(catalog.TOKEN_USAGE_SCOPE), ["architecture", 'review-site', 'documentation', 'agent-support'], 'synthetic-candidate')
        selected = {row['id']: row for row in value['selected']}
        command = selected['control-plane']['argv']
        for name in catalog.TOKEN_USAGE_TEST_MODULES:
            self.assertIn('test_control_plane_' + name + '.', command)
        self.assertNotIn('focused-tests', selected)
        self.assertIn('--test-skip-pattern=^contributor control plane passes focused behavioral qualification$', selected['review-site']['argv'])
        self.assertIn('dev-tools/scripts/testing/control-plane-guard.unit.test.mjs', selected['review-site']['argv'])

    def test_unknown_mixed_missing_and_explicit_generic_scope_preserve_fallback(self):
        root = Path(__file__).resolve().parents[3]
        cases = [
            (list(catalog.TOKEN_USAGE_SCOPE) + ['docs/unrelated.md'], ['control-plane', 'review-site']),
            (list(catalog.TOKEN_USAGE_SCOPE) + ['docs/unrelated.md'], ['architecture', 'review-site']),
            (list(catalog.TOKEN_USAGE_SCOPE), ['control-plane', 'review-site', 'focused-tests']),
            ([], ['control-plane', 'review-site']),
        ]
        for paths, required in cases:
            selected = {row['id']: row for row in catalog.plan(root, paths, required, 'synthetic-candidate')['selected']}
            self.assertNotIn('-k', selected['control-plane']['argv'])
            self.assertIn('--profile', selected['review-site']['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            selected = {row['id']: row for row in catalog.plan(root, list(catalog.TOKEN_USAGE_SCOPE), ['control-plane', 'review-site'], 'synthetic-candidate')['selected']}
        self.assertNotIn('-k', selected['control-plane']['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            selected = {row['id']: row for row in catalog.plan(root, list(catalog.TOKEN_USAGE_SCOPE), ['architecture', 'review-site'], 'synthetic-candidate')['selected']}
        self.assertNotIn('-k', selected['control-plane']['argv'])


if __name__ == '__main__':
    unittest.main()
