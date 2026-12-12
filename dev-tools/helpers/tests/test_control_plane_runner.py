"""Exercise the bounded runner on fresh inert modules, never the real suite."""
import ctypes
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from types import SimpleNamespace
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from windows_subprocess import background_process_options as _background_process_options

ROOT = Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("bounded_controller_runner", ROOT / "dev-tools/helpers/run_control_plane_tests.py")
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class ControllerRunnerMetadataTests(unittest.TestCase):
    def test_work_deadline_precedes_the_same_total_retirement_deadline_for_both_owners(self):
        observed=[]
        name='test_control_plane_clock'
        manifest={name:{'file':name+'.py','sha256':'a'*64,'ids':[name+'.Cases.test_case']}}
        def collect(root,profile,temporary,deadline,*,retirement_deadline=None):
            observed.append(('collection',deadline,retirement_deadline));return manifest
        def execute(root,name,expected,temporary,deadline,stop,*,retirement_deadline=None):
            observed.append(('module',deadline,retirement_deadline))
            return {'module':name,'status':'passed','collected':1,'executed':1,'skipped':0,
                    'failed':[],'failure_codes':[],'duration_seconds':0,'cleanup_confirmed':True},''
        with tempfile.TemporaryDirectory(prefix='cr-') as directory, \
                patch.object(runner,'time',SimpleNamespace(monotonic=lambda:100)), \
                patch.object(runner,'_manifest',side_effect=collect),patch.object(runner,'_module',side_effect=execute):
            result=runner.run(Path(directory),seconds=4,emit=lambda _:None)
        self.assertEqual(result['status'],'passed')
        self.assertEqual([row[0] for row in observed],['collection','module'])
        for _,work_deadline,retirement_deadline in observed:
            self.assertEqual(retirement_deadline,104)
            self.assertAlmostEqual(work_deadline,104-4/3)
            self.assertLess(work_deadline,retirement_deadline)

    def test_repair_profile_is_a_fixed_whole_module_cohort_with_no_model_worker_or_owner_change(self):
        from control_plane import catalog
        names=runner._profile_modules("controller-repair")
        self.assertEqual(names,catalog.CONTROLLER_REPAIR_MODULES)
        self.assertIn("test_control_plane",names)
        self.assertTrue(1<len(names)<=100);self.assertEqual(len(names),len(set(names)))
        self.assertTrue(all(runner.MODULE_NAME.fullmatch(name) for name in names))
        for required in ("runner","automatic_coverage","user_presentation","controller_environment","focused"):
            self.assertIn("test_control_plane_"+required,names)
        self.assertNotIn("test_control_plane_model_training_worker",names)
        self.assertNotIn("modules/adapters/runtime/python/worker/models.py",catalog.CONTROLLER_REPAIR_SCOPE)
        self.assertNotIn("modules/adapters/runtime/python/worker/tests/test_train_model_task.py",catalog.CONTROLLER_REPAIR_SCOPE)
        self.assertIsNone(runner._profile_modules("full"))
        self.assertEqual(catalog.PUBLISHED_FORM_CHECKS["controller-repair-unit"]["automatic_sources"],())
    def test_fixed_inner_limits_leave_enclosing_startup_grace_without_changing_portable_or_metrics_caps(self):
        from control_plane import catalog
        limits={row["id"]:row["timeout"] for row in catalog.definitions(ROOT)}
        self.assertEqual(runner.FULL_SECONDS+30,limits["control-plane"])
        self.assertEqual(runner.METRICS_SECONDS+30,limits["scoped-metrics"])
        self.assertEqual((limits["control-plane"],limits["scoped-metrics"],runner.LEGACY_FULL_SECONDS),(1500,300,600))
        self.assertEqual(runner.CONTROLLER_REPAIR_SECONDS+30,limits["controller-repair-unit"])
    def test_scoped_metrics_registry_preserves_the_existing_eight_complete_modules(self):
        from control_plane import catalog
        self.assertEqual(set(runner.PROFILES["scoped-metrics"]),
                         {"test_control_plane_" + name for name in catalog.SCOPED_METRICS_MODULES})
        self.assertEqual(len(runner.PROFILES["scoped-metrics"]), 8)

    def test_collector_profile_keeps_complete_consumers_and_existing_runner_limits(self):
        from control_plane import catalog
        names = runner._profile_modules("collector-support")
        self.assertEqual(names, (
            "test_control_plane_collector_support", "test_control_plane_focused",
            "test_control_plane_roadmap_packing", "test_control_plane_runner",
            "test_control_plane_controller_environment", "test_control_plane_delivery",
            "test_control_plane_evaluations", "test_control_plane_failure_diagnostics",
            "test_control_plane_checkpoint_copy",
        ))
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(catalog.PUBLISHED_FORM_CHECKS["collector-support-unit"]["timeout"], runner.COLLECTOR_SECONDS + 30)
        command = runner.legacy_command("collector-support")
        self.assertEqual(command[:9], runner.legacy_command("full"))
        self.assertEqual(command[9:], [item for name in names for item in ("-k", name + ".")])
        self.assertIsNone(runner._profile_modules("full"))
        self.assertEqual((runner.MAX_WORKERS, runner.FULL_SECONDS, runner.CONTROLLER_REPAIR_SECONDS,
                          runner.METRICS_SECONDS, runner.LEGACY_FULL_SECONDS), (2,1470,1170,270,600))

    def test_original_portable_commands_keep_complete_discovery_and_each_metrics_selector(self):
        full = [sys.executable,"-B","-m","unittest","discover","-s",str(runner.TEST_DIRECTORY),"-p","test_control_plane*.py"]
        self.assertEqual(runner.legacy_command("full"), full)
        self.assertEqual(runner.legacy_command("scoped-metrics"), full +
                         [item for name in runner.PROFILES["scoped-metrics"] for item in ("-k",name+".")])
        with self.assertRaises(ValueError):runner.legacy_command("../foreign")
        with patch.object(sys,"argv",["runner","--profile","scoped-metrics"]), \
                patch.object(runner.os,"name","posix"), \
                patch.object(runner.subprocess,"run",return_value=SimpleNamespace(returncode=3)) as execute, \
                patch.object(runner,"run",side_effect=AssertionError("No Windows runner on POSIX")):
            self.assertEqual(runner.main(),3)
        self.assertEqual(execute.call_args.args[0],runner.legacy_command("scoped-metrics"))
        self.assertEqual(execute.call_args.kwargs,{"cwd":runner.ROOT,"timeout":300})

    def test_progress_flushes_and_replaced_ordinary_directory_is_never_adopted(self):
        with patch("builtins.print") as output:runner._emit("progress")
        output.assert_called_once_with("progress",flush=True)
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            base = Path(directory);fresh = base/"fresh";fresh.mkdir()
            info=fresh.lstat();identity=(info.st_dev,info.st_ino,fresh.resolve())
            original=base/"retained";fresh.rename(original);fresh.mkdir()
            (fresh/"do-not-adopt").write_text("replacement")
            with self.assertRaises(ValueError):runner._cleanup_owned(fresh,base,identity)
            self.assertTrue(original.is_dir());self.assertEqual((fresh/"do-not-adopt").read_text(),"replacement")

    def test_failure_diagnostic_is_bounded_atomic_and_never_overwrites_an_existing_record(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root=Path(directory);(root/".local-codex").mkdir()
            value={"status":"failed","profile":"full","workers":2,"limit_seconds":1170,
                "modules":[],"collected":1,"executed":0,"cleanup_confirmed":True,
                "duration_seconds":1,"collection_digest":"0"*64,"raw_payload":"do not persist"}
            record=runner._failure_diagnostic(root,value);path=root/record["path"]
            self.assertNotIn(b"do not persist",path.read_bytes())
            self.assertEqual(json.loads(path.read_bytes())["collection_digest"],"0"*64)
            link=runner.os.link;collided=[]
            def collision(source,target):
                target.write_bytes(b"preserved prior record");collided.append(target)
                return link(source,target)
            with patch.object(runner.os,"link",side_effect=collision):
                with self.assertRaises(FileExistsError):runner._failure_diagnostic(root,value)
            self.assertEqual(collided[0].read_bytes(),b"preserved prior record")
            self.assertEqual(list(path.parent.glob("*.tmp")),[])
            with patch.object(runner,"MAX_DIAGNOSTIC_BYTES",2):
                with self.assertRaises(ValueError):runner._failure_diagnostic(root,value)


@unittest.skipUnless(os.name == "nt", "Windows process-lifecycle acceleration; POSIX retains original sequential runner")
class ControllerRunnerTests(unittest.TestCase):
    def waitable(self, pid):
        if os.name != "nt":return None
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.OpenProcess.argtypes = [ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32]
        kernel.OpenProcess.restype = ctypes.c_void_p
        kernel.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        kernel.WaitForSingleObject.restype = ctypes.c_uint32
        kernel.CloseHandle.argtypes = [ctypes.c_void_p]
        handle = kernel.OpenProcess(0x100000, False, pid)
        self.assertTrue(handle)
        self.addCleanup(kernel.CloseHandle, handle)
        return kernel, handle

    def exited(self, pid, handle):
        if handle:return handle[0].WaitForSingleObject(handle[1], 0) == 0
        if os.name == "nt":return False
        path = Path(f"/proc/{pid}/stat")
        return not path.exists() or path.read_text().split()[2] == "Z"

    def test_missing_windows_handle_cannot_supply_child_exit_or_cleanup_proof(self):
        self.assertFalse(self.exited(os.getpid(),None))

    def fixture(self, root, name, body):
        folder = root / runner.TEST_DIRECTORY
        folder.mkdir(parents=True, exist_ok=True)
        (folder / (name + ".py")).write_text(body, encoding="utf-8")

    def execute(self, root, **options):
        messages = []
        result = runner.run(root, emit=messages.append, **options)
        return result, messages

    def collection_child(self,root):
        self.fixture(root,"test_control_plane_collection","""import os,subprocess,sys,time,unittest
from pathlib import Path
child=subprocess.Popen([sys.executable,'-B','-c','import time;time.sleep(30)'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
Path('collection-pids.tmp').write_text(str(os.getpid())+' '+str(child.pid))
Path('collection-pids.tmp').replace('collection-pids')
time.sleep(30)
class Cases(unittest.TestCase):
 def test_case(self):pass
""")

    def test_collection_interrupt_retires_the_exact_collector_and_import_child(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root=Path(directory);self.collection_child(root);owned=[];sleep=time.sleep
            def interrupt(seconds):
                if (root/"collection-pids").exists():
                    for raw in (root/"collection-pids").read_text().split():
                        pid=int(raw);owned.append((pid,self.waitable(pid)))
                    raise KeyboardInterrupt
                sleep(seconds)
            # The enclosing module owner also has a watchdog using time.sleep.
            # Redirect only this imported runner's binding, never global time.
            with patch.object(runner,"time",SimpleNamespace(monotonic=time.monotonic,sleep=interrupt)):
                with self.assertRaises(KeyboardInterrupt):self.execute(root,seconds=12)
            self.assertEqual(len(owned),2)
            self.assertTrue(all(self.exited(pid,handle) for pid,handle in owned))
            record=json.loads(next((root/".local-codex/controller-tests").glob("*.json")).read_bytes())
            self.assertEqual(record["stage"],"collection");self.assertEqual(record["error_code"],"KeyboardInterrupt")
            self.assertFalse(record["cleanup_confirmed"])
            self.assertTrue(list((root/".local-codex/t").iterdir()))

    def test_collection_owner_exit_watchdog_stops_collector_and_import_child(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root=Path(directory);self.collection_child(root)
            code="import importlib.util,pathlib,sys;s=importlib.util.spec_from_file_location('runner',sys.argv[1]);r=importlib.util.module_from_spec(s);s.loader.exec_module(r);r.run(pathlib.Path(sys.argv[2]),seconds=12)"
            owner=subprocess.Popen([sys.executable,"-B","-c",code,str(ROOT/"dev-tools/helpers/run_control_plane_tests.py"),str(root)],
                stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL, **_background_process_options())
            try:
                until=time.monotonic()+5
                while not (root/"collection-pids").exists() and time.monotonic()<until:time.sleep(.02)
                self.assertTrue((root/"collection-pids").exists())
                pids=[int(raw) for raw in (root/"collection-pids").read_text().split()]
                handles=[self.waitable(pid) for pid in pids]
                owner.terminate();owner.wait(timeout=5)
                until=time.monotonic()+5
                while not all(self.exited(pid,handle) for pid,handle in zip(pids,handles)) and time.monotonic()<until:time.sleep(.02)
                self.assertTrue(all(self.exited(pid,handle) for pid,handle in zip(pids,handles)))
                self.assertTrue(list((root/".local-codex/t").iterdir()))
                self.assertFalse((root/".local-codex/controller-tests").exists())
            finally:
                if owner.poll() is None:owner.terminate();owner.wait(timeout=5)

    def test_fixed_repair_collection_conserves_every_case_from_each_whole_original_module(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            base=Path(directory);complete=base/"complete";complete.mkdir();scoped=base/"scoped";scoped.mkdir()
            full=runner._manifest(ROOT,"full",complete,time.monotonic()+40)
            repair=runner._manifest(ROOT,"controller-repair",scoped,time.monotonic()+40)
            self.assertEqual(set(repair),set(runner._profile_modules("controller-repair")))
            self.assertEqual(repair,{name:full[name] for name in repair})
            self.assertGreater(sum(len(row["ids"]) for row in full.values()),sum(len(row["ids"]) for row in repair.values()))

    def test_management_exception_records_stage_and_known_code_without_raw_payload_or_claiming_cleanup(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root=Path(directory)
            self.fixture(root,"test_control_plane_a","import unittest\nclass Cases(unittest.TestCase):\n def test_case(self):pass\n")
            with patch.object(runner,"_module",side_effect=ValueError("synthetic private payload")):
                with self.assertRaises(ValueError):self.execute(root,seconds=12)
            data=next((root/".local-codex/controller-tests").glob("*.json")).read_bytes();record=json.loads(data)
            self.assertEqual(record["stage"],"module-execution")
            self.assertEqual(record["modules"][0]["failure_codes"],["ValueError"])
            self.assertFalse(record["modules"][0]["execution_count_confirmed"])
            self.assertFalse(record["cleanup_confirmed"])
            self.assertNotIn(b"synthetic private payload",data)

    def test_complete_collection_and_skips_are_counted_once_with_private_module_globals(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            self.fixture(root, "test_control_plane_alpha", """import os,unittest
class Cases(unittest.TestCase):
 def test_mutate(self):os.environ['CONTROLLER_FIXTURE_GLOBAL']='private'
 @unittest.skip('synthetic qualification remains separate')
 def test_skip(self):raise AssertionError('not executable')
""")
            self.fixture(root, "test_control_plane_beta", """import os,unittest
class Cases(unittest.TestCase):
 def test_clean(self):
  self.assertNotIn('CONTROLLER_FIXTURE_GLOBAL',os.environ)
  self.assertNotIn('NODE_TEST_CONTEXT',os.environ)
""")
            # Replacing the mapping preserves native empty Windows Git values;
            # patch.dict restoration can delete them from the real environment.
            with patch.object(runner.os,"environ",{**os.environ,"NODE_TEST_CONTEXT":"child-v8"}):
                result, _ = self.execute(root, seconds=20)
            self.assertEqual(result["status"], "passed", result)
            self.assertEqual((result["collected"], result["executed"]), (3, 3))
            self.assertEqual(sum(row["skipped"] for row in result["modules"]), 1)
            self.assertTrue(result["cleanup_confirmed"])
            self.assertEqual(list((root / ".local-codex/t").iterdir()), [])
            self.assertNotIn("failure_diagnostic",result)
            self.assertFalse((root/".local-codex/controller-tests").exists())

    def test_two_modules_really_overlap_and_a_shared_output_writer_runs_alone(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            for own, other in (("a", "b"), ("b", "a")):
                self.fixture(root, "test_control_plane_" + own, f"""import time,unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_overlap(self):
  Path('{own}.started').write_text('ready')
  until=time.monotonic()+4
  while not Path('{other}.started').exists() and time.monotonic()<until:time.sleep(.01)
  self.assertTrue(Path('{other}.started').exists())
  Path('{own}.done').write_text('done')
""")
            self.fixture(root, "test_control_plane_headless_training_host_approval", """import unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_serial(self):
  self.assertTrue(Path('a.done').exists())
  self.assertTrue(Path('b.done').exists())
""")
            result, _ = self.execute(root, seconds=20)
            self.assertEqual(result["status"], "passed", result)
            self.assertEqual(result["collected"], 3)

    def test_process_lifecycle_module_runs_after_both_busy_lanes(self):
        self.assertIn('test_control_plane_headless_training_runtime',runner.EXCLUSIVE_PROCESS_MODULES)
        self.assertNotIn('test_control_plane_user_presentation',runner.MEMORY_MODULES)
        self.assertNotIn('test_control_plane_user_presentation',runner.EXCLUSIVE_PROCESS_MODULES)
        self.assertNotIn('test_control_plane_user_presentation',runner.SHARED_OUTPUT_MODULES)
        self.assertIn('test_control_plane_user_presentation',runner.PRIORITY_MODULES)
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root=Path(directory)
            self.fixture(root,"test_control_plane_a","""import time,unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_ordinary(self):
  self.assertFalse(Path('lifecycle.started').exists())
  time.sleep(.1)
  Path('ordinary.done').write_text('done')
""")
            self.fixture(root,"test_control_plane_protected_training_workflow","""import time,unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_memory(self):
  self.assertFalse(Path('lifecycle.started').exists())
  time.sleep(.1)
  Path('memory.done').write_text('done')
""")
            self.fixture(root,"test_control_plane_headless_training_runtime","""import unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_bounded_runtime(self):
  self.assertTrue(Path('ordinary.done').exists())
  self.assertTrue(Path('memory.done').exists())
  Path('runtime.done').write_text('done')
""")
            self.fixture(root,"test_control_plane_runner","""import unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_lifecycle(self):
  self.assertTrue(Path('ordinary.done').exists())
  self.assertTrue(Path('memory.done').exists())
  self.assertTrue(Path('runtime.done').exists())
  Path('lifecycle.started').write_text('started')
""")
            result,_=self.execute(root,seconds=20)
            self.assertEqual(result['status'],'passed',result)
            self.assertEqual(result['collected'],4)

    def test_one_memory_lane_overlaps_ordinary_work_without_overlapping_heavy_or_shared_writers(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root=Path(directory)
            self.fixture(root,"test_control_plane_protected_training_workflow","""import time,unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_heavy(self):
  Path('heavy.started').write_text('ready')
  until=time.monotonic()+4
  while not Path('ordinary.done').exists() and time.monotonic()<until:time.sleep(.01)
  self.assertTrue(Path('ordinary.done').exists())
  self.assertFalse(Path('second.started').exists())
  Path('heavy.done').write_text('done')
""")
            self.fixture(root,"test_control_plane_training_output_channel","""import unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_heavy(self):
  self.assertTrue(Path('heavy.done').exists())
  Path('second.started').write_text('ready')
  Path('second.done').write_text('done')
""")
            self.fixture(root,"test_control_plane_user_presentation","""import time,unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_overlap(self):
  until=time.monotonic()+4
  while not Path('heavy.started').exists() and time.monotonic()<until:time.sleep(.01)
  self.assertTrue(Path('heavy.started').exists())
  self.assertFalse(Path('heavy.done').exists())
  self.assertFalse(Path('second.started').exists())
  Path('ordinary.done').write_text('done')
""")
            self.fixture(root,"test_control_plane_a","""import unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_long_ordinary_ran_before_alphabetic_tail(self):
  self.assertTrue(Path('ordinary.done').exists())
""")
            self.fixture(root,"test_control_plane_headless_training_host_approval","""import unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_exclusive_writer(self):
  self.assertTrue(Path('ordinary.done').exists())
  self.assertTrue(Path('heavy.done').exists())
  self.assertTrue(Path('second.done').exists())
""")
            result, _ = self.execute(root, seconds=20)
            self.assertEqual(result["status"], "passed", result)
            self.assertEqual(result["collected"], 5)

    def test_assertion_failure_is_not_a_pass_and_other_modules_are_not_omitted(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            for name, assertion in (("a", "self.fail('synthetic failure')"), ("b", "self.assertTrue(True)")):
                self.fixture(root, "test_control_plane_" + name, f"import unittest\nclass Cases(unittest.TestCase):\n def test_case(self):{assertion}\n")
            result, messages = self.execute(root, seconds=20)
            self.assertEqual(result["status"], "failed")
            self.assertEqual((result["collected"], result["executed"]), (2, 2))
            self.assertTrue(result["cleanup_confirmed"])
            self.assertTrue(any("synthetic failure" in text for text in messages))
            diagnostic=result["failure_diagnostic"];path=root/diagnostic["path"]
            data=path.read_bytes();saved=json.loads(data)
            self.assertLessEqual(len(data),runner.MAX_DIAGNOSTIC_BYTES)
            self.assertEqual(diagnostic["bytes"],len(data))
            self.assertEqual(diagnostic["sha256"],runner.hashlib.sha256(data).hexdigest())
            self.assertEqual(saved["status"],"failed")
            self.assertEqual(saved["modules"][0]["failure_codes"],["AssertionError"])
            self.assertEqual(saved["modules"][0]["failed"],["test_control_plane_a.Cases.test_case"])
            self.assertNotIn(b"synthetic failure",data)
            self.assertEqual(list((root/".local-codex/t").iterdir()),[])

    def test_missing_execution_cannot_be_hidden_by_a_successful_result(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            self.fixture(root, "test_control_plane_a", "import unittest\nclass Cases(unittest.TestCase):\n def test_case(self):self.assertTrue(True)\n")
            altered = runner.WORKER_PROGRAM.replace("executed.append(test.id());", "")
            self.assertNotEqual(altered, runner.WORKER_PROGRAM)
            with patch.object(runner, "WORKER_PROGRAM", altered):
                result, _ = self.execute(root, seconds=20)
            self.assertEqual(result["status"], "failed")

    def test_unknown_profiles_worker_counts_and_limits_refuse_before_starting_any_process(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory, patch.object(runner.subprocess, "Popen") as spawn:
            root = Path(directory)
            for options in ({"profile": "../foreign"}, {"workers": 3}, {"workers": True},
                            {"seconds": runner.FULL_SECONDS+1}, {"seconds": float("nan")}, {"seconds": True},
                            {"profile": "controller-repair", "seconds": runner.CONTROLLER_REPAIR_SECONDS+1},
                            {"profile": "collector-support", "seconds": runner.COLLECTOR_SECONDS+1},
                            {"profile": "scoped-metrics", "seconds": runner.METRICS_SECONDS+1}):
                with self.assertRaises(ValueError):self.execute(root, **options)
            spawn.assert_not_called()

    def test_unexpected_worker_exit_is_not_cleanup_proof_and_retains_only_its_fresh_directory(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            self.fixture(root, "test_control_plane_a", "import os,unittest\nclass Cases(unittest.TestCase):\n def test_case(self):os._exit(7)\n")
            result, _ = self.execute(root, seconds=20)
            self.assertEqual(result["status"], "failed")
            self.assertFalse(result["cleanup_confirmed"])
            self.assertEqual(result["modules"][0]["status"], "cleanup-unconfirmed")
            retained = list((root / ".local-codex/t").iterdir())
            self.assertEqual(len(retained), 1)
            self.assertTrue(retained[0].is_dir())

    def test_whole_module_setup_skip_is_unexecuted_qualification(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root=Path(directory)
            self.fixture(root,"test_control_plane_a","import unittest\ndef setUpModule():raise unittest.SkipTest('synthetic setup unavailable')\nclass Cases(unittest.TestCase):\n def test_case(self):pass\n")
            result,_=self.execute(root,seconds=20)
            self.assertEqual(result["status"],"failed")
            self.assertEqual((result["collected"],result["executed"]),(1,0))
            self.assertTrue(result["cleanup_confirmed"])

    def test_cleanup_duration_is_included_and_a_late_cleanup_cannot_pass(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root=Path(directory)
            self.fixture(root,"test_control_plane_a","import unittest\nclass Cases(unittest.TestCase):\n def test_case(self):pass\n")
            cleanup=runner._cleanup_owned
            def slow_cleanup(*args):
                cleanup(*args);time.sleep(2)
            with patch.object(runner,"_cleanup_owned",side_effect=slow_cleanup):
                result,_=self.execute(root,seconds=2)
            self.assertEqual(result["status"],"failed")
            self.assertGreaterEqual(result["duration_seconds"],2)
            self.assertTrue(result["cleanup_confirmed"])

    def test_owner_exit_watchdog_stops_its_worker_and_descendant_without_claiming_cleanup(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            self.fixture(root, "test_control_plane_a", """import os,subprocess,sys,time,unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_child(self):
  child=subprocess.Popen([sys.executable,'-B','-c','import time;time.sleep(30)'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  Path('owned-pids').write_text(str(os.getpid())+' '+str(child.pid))
  time.sleep(30)
""")
            code = "import importlib.util,pathlib,sys; s=importlib.util.spec_from_file_location('runner',sys.argv[1]);r=importlib.util.module_from_spec(s);s.loader.exec_module(r);r.run(pathlib.Path(sys.argv[2]),seconds=12)"
            parent = subprocess.Popen([sys.executable, "-B", "-c", code, str(ROOT / "dev-tools/helpers/run_control_plane_tests.py"), str(root)],
                                      stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **_background_process_options())
            try:
                until = time.monotonic()+5
                while not (root / "owned-pids").exists() and time.monotonic() < until:time.sleep(.02)
                self.assertTrue((root / "owned-pids").exists())
                pids = [int(value) for value in (root / "owned-pids").read_text().split()]
                handles = [self.waitable(pid) for pid in pids]
                parent.terminate();parent.wait(timeout=5)
                until = time.monotonic()+5
                while not all(self.exited(pid, handle) for pid, handle in zip(pids, handles)) and time.monotonic() < until:time.sleep(.02)
                self.assertTrue(all(self.exited(pid, handle) for pid, handle in zip(pids, handles)))
                # A crashed owner never publishes a success or deletes evidence.
                self.assertTrue(list((root / ".local-codex/t").iterdir()))
            finally:
                if parent.poll() is None:parent.terminate();parent.wait(timeout=5)

    def test_graceful_exclusive_interruption_retires_children_and_retains_incomplete_evidence(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root=Path(directory)
            self.fixture(root,"test_control_plane_model_training_worker","""import os,subprocess,sys,unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_child(self):
  child=subprocess.Popen([sys.executable,'-B','-c','import time;time.sleep(30)'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  Path('owned-pids').write_text(str(os.getpid())+' '+str(child.pid))
""")
            original=runner._json;owned=[]
            def interrupt(report):
                value=original(report)
                if report.name=="result.json":
                    for raw in (root/"owned-pids").read_text().split():
                        pid=int(raw);owned.append((pid,self.waitable(pid)))
                    raise KeyboardInterrupt
                return value
            with patch.object(runner,"_json",side_effect=interrupt):
                with self.assertRaises(KeyboardInterrupt):self.execute(root,seconds=20)
            self.assertEqual(len(owned),2)
            self.assertTrue(all(self.exited(pid,handle) for pid,handle in owned))
            self.assertTrue(list((root/".local-codex/t").iterdir()))

    def test_no_cases_and_duplicate_cases_cannot_supply_a_success(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            self.fixture(root, "test_control_plane_a", "# no cases\n")
            with self.assertRaises(ValueError):self.execute(root, seconds=20)
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            self.fixture(root, "test_control_plane_a", "import unittest\nclass Cases(unittest.TestCase):\n def test_case(self):pass\n")
            self.fixture(root, "test_control_plane_b", "from test_control_plane_a import Cases\n")
            with self.assertRaises(ValueError):self.execute(root, seconds=20)

    def test_output_overflow_fails_and_stops_owned_workers(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            self.fixture(root, "test_control_plane_a", "import unittest\nclass Cases(unittest.TestCase):\n def test_case(self):print('x'*200000)\n")
            with patch.object(runner, "MAX_OUTPUT_BYTES", 65536):
                result, _ = self.execute(root, seconds=20)
            self.assertEqual(result["status"], "failed")
            self.assertTrue(result["cleanup_confirmed"])
            self.assertEqual(list((root / ".local-codex/t").iterdir()), [])

    def test_timeout_remains_failure_and_cleans_only_new_owned_test_directory(self):
        with tempfile.TemporaryDirectory(prefix="cr-") as directory:
            root = Path(directory)
            self.fixture(root, "test_control_plane_a", "import time,unittest\nclass Cases(unittest.TestCase):\n def test_case(self):time.sleep(30)\n")
            old = root / ".local-codex/t/retained-history"
            old.mkdir(parents=True)
            (old / "keep.txt").write_text("history", encoding="utf-8")
            result, _ = self.execute(root, seconds=2)
            self.assertEqual(result["status"], "failed")
            self.assertTrue(result["cleanup_confirmed"])
            self.assertEqual(list((root / ".local-codex/t").iterdir()), [old])
            self.assertEqual((old / "keep.txt").read_text(encoding="utf-8"), "history")

    def test_a_result_after_work_deadline_cannot_use_the_reserved_retirement_window(self):
        with tempfile.TemporaryDirectory(prefix='cr-') as directory:
            root=Path(directory)
            self.fixture(root,'test_control_plane_late',
                'import time,unittest\nclass Cases(unittest.TestCase):\n def test_case(self):time.sleep(4.2)\n')
            result,_=self.execute(root,seconds=6)
            self.assertEqual(result['status'],'failed')
            self.assertTrue(result['cleanup_confirmed'])
            self.assertEqual(result['modules'][0]['status'],'timed-out')

    def test_timeout_stops_the_exact_worker_descendant(self):
        root = Path(tempfile.mkdtemp(prefix="cr-")).resolve()
        original = root.stat();identity=(original.st_dev,original.st_ino,root)
        self.fixture(root, "test_control_plane_a", """import subprocess,sys,time,unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_child(self):
  child=subprocess.Popen([sys.executable,'-B','-c','import time;time.sleep(30)'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  Path('child.pid.tmp').write_text(str(child.pid))
  Path('child.pid.tmp').replace('child.pid')
  time.sleep(30)
""")
        values = []
        worker = threading.Thread(target=lambda: values.append(self.execute(root, seconds=4)[0]))
        worker.start()
        handle = None;pid = None
        try:
            until = time.monotonic()+3
            while not (root / "child.pid").exists() and time.monotonic() < until:time.sleep(.01)
            self.assertTrue((root / "child.pid").exists())
            pid = int((root / "child.pid").read_text(encoding="utf-8"))
            handle = self.waitable(pid)
        finally:
            # A readiness/handle assertion must never remove the fixture while
            # its background runner still owns the working directory. Retain a
            # fresh tree unless original shutdown and exact child exit confirm.
            worker.join(timeout=12)
            if (not worker.is_alive() and values and values[0]["cleanup_confirmed"]
                    and pid is not None and self.exited(pid,handle)):
                runner._cleanup_owned(root,root.parent,identity)
        self.assertFalse(worker.is_alive())
        self.assertEqual(values[0]["status"], "failed")
        self.assertTrue(values[0]["cleanup_confirmed"],values[0])
        self.assertTrue(self.exited(pid,handle))


if __name__ == "__main__":
    unittest.main()
