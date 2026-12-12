#!/usr/bin/env python3
"""Run fixed controller modules in two isolated, bounded Python processes.

This is a cooperative repository test runner, not a model/native execution
authority or an adversarial-code sandbox. It never accepts a command or path.
"""
from __future__ import annotations

import argparse
from collections import Counter
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
# Keep the fixed sibling helper available when this runner is loaded by
# importlib rather than invoked as a script.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from windows_subprocess import background_process_options as _background_process_options

ROOT = Path(__file__).resolve().parents[2]
TEST_DIRECTORY = Path("dev-tools/helpers/tests")
MAX_WORKERS = 2
MAX_OUTPUT_BYTES = 1024 * 1024
CLEANUP_SECONDS = 30
# Leave30s for interpreter startup/result draining inside the catalog/Node's
#1500s exact full-command QA bound. Each value includes the cleanup reserve.
FULL_SECONDS = 1470
CONTROLLER_REPAIR_SECONDS = 1170
METRICS_SECONDS = 270
COLLECTOR_SECONDS = 570
LEGACY_FULL_SECONDS = 600
PROFILES = {
    "full": None,
    "controller-repair": (),
    "collector-support": (
        "test_control_plane_collector_support", "test_control_plane_focused",
        "test_control_plane_roadmap_packing", "test_control_plane_runner",
        "test_control_plane_controller_environment", "test_control_plane_delivery",
        "test_control_plane_evaluations", "test_control_plane_failure_diagnostics",
        "test_control_plane_checkpoint_copy",
    ),
    "scoped-metrics": (
        "test_control_plane_scoped_metrics", "test_control_plane_activity",
        "test_control_plane_usage_scopes", "test_control_plane_planning_scopes",
        "test_control_plane_usage", "test_control_plane_phases",
        "test_control_plane_local_usage", "test_control_plane_capture",
    ),
}
PRIORITY_MODULES = (
    "test_control_plane_headless_training_runtime",
    "test_control_plane_model_training_worker",
    "test_control_plane_headless_training_host_approval",
    # This measured ordinary fixture is long. Start it early to avoid leaving
    # one slow projection after the other lane has drained.
    "test_control_plane_user_presentation",
)
# This module actually emits server/dist and incremental compiler state. Other
# controller modules currently execute only units or --noEmit types. Keep it
# alone; adding another shared-output writer requires this same serialization.
SHARED_OUTPUT_MODULES = frozenset(("test_control_plane_headless_training_host_approval",))
# These tests deliberately exercise tight real process startup/shutdown clocks.
# The fixed inert runtime profile also approaches its existing90s bound alone.
# Keep these complete modules outside both busy lanes; limits stay unchanged.
EXCLUSIVE_PROCESS_MODULES = frozenset((
    "test_control_plane_headless_training_runtime", "test_control_plane_runner",
))
# Existing inert worker fixtures hold large Python graphs. Only one may run at
# a time, alongside at most one ordinary conflict-free module. The presentation
# module is ordinary after synchronous codec-buffer retirement; its complete
# 19-case measurement peaked below 89 MiB working set and 79 MiB committed.
MEMORY_MODULES = frozenset((
    "test_control_plane_model_training_worker",
    "test_control_plane_protected_training_workflow",
    "test_control_plane_original_training_files",
    "test_control_plane_training_local_loader_fixture",
    "test_control_plane_training_output_channel",
    "test_control_plane_training_output_delivery",
    "test_control_plane_training_output_retirement",
))
MODULE_NAME = re.compile(r"test_control_plane[A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*\Z")
FAILURE_CODES = ("AssertionError", "MemoryError", "FileNotFoundError", "PermissionError",
                 "TimeoutError", "TimeoutExpired", "ImportError", "ModuleNotFoundError",
                 "ValueError", "RuntimeError", "OSError", "KeyboardInterrupt", "TypeError", "KeyError")
MAX_DIAGNOSTIC_BYTES = 256 * 1024

OWNER_WATCHDOG_PROGRAM = r'''
import os, signal, subprocess, sys, threading, time
parent=int(sys.argv[-2]);retirement_deadline=float(sys.argv[-1])
def stop_self():
 if os.name=='nt':
  startup=subprocess.STARTUPINFO();startup.dwFlags|=subprocess.STARTF_USESHOWWINDOW;startup.wShowWindow=subprocess.SW_HIDE
  subprocess.run(['taskkill','/PID',str(os.getpid()),'/T','/F'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=10,creationflags=subprocess.CREATE_NO_WINDOW,startupinfo=startup)
 else:os.killpg(os.getpgrp(),signal.SIGKILL)
 os._exit(97)
def watch():
 handle=None
 if os.name=='nt':
  import ctypes as c
  k=c.WinDLL('kernel32',use_last_error=True)
  k.OpenProcess.argtypes=[c.c_uint32,c.c_int,c.c_uint32];k.OpenProcess.restype=c.c_void_p
  k.WaitForSingleObject.argtypes=[c.c_void_p,c.c_uint32];k.WaitForSingleObject.restype=c.c_uint32
  k.CloseHandle.argtypes=[c.c_void_p];k.CloseHandle.restype=c.c_int
  handle=k.OpenProcess(0x100000,False,parent)
  if not handle:stop_self()
 try:
  while True:
   gone=k.WaitForSingleObject(handle,0)!=258 if os.name=='nt' else os.getppid()!=parent
   if gone or time.monotonic()>=retirement_deadline:stop_self()
   time.sleep(.1)
 finally:
  if handle:k.CloseHandle(handle)
threading.Thread(target=watch,daemon=True).start()
'''

MANIFEST_PROGRAM = OWNER_WATCHDOG_PROGRAM + r'''
import hashlib, json, sys, unittest
from pathlib import Path
root=Path.cwd();directory=root/'dev-tools/helpers/tests'
sys.path.insert(0,str(directory));sys.path.insert(0,str(root/'dev-tools/helpers'))
names=json.loads(sys.argv[1]);loader=unittest.TestLoader()
suite=loader.discover(str(directory),pattern='test_control_plane*.py') if names is None else loader.loadTestsFromNames(names)
def flatten(group):
 for test in group:
  if isinstance(test,unittest.TestSuite):yield from flatten(test)
  else:yield test
rows={}
for test in flatten(suite):
 identity=test.id();name=type(test).__module__
 if name=='unittest.loader':raise RuntimeError('Controller collection failed')
 source=Path(sys.modules[name].__file__).resolve();relative=source.relative_to(directory.resolve())
 row=rows.setdefault(name,{'file':relative.as_posix(),'sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'ids':[]})
 row['ids'].append(identity)
if loader.errors:raise RuntimeError('Controller import failed')
report=Path(sys.argv[2]);temporary=report.with_suffix('.tmp')
with temporary.open('x',encoding='utf-8') as stream:
 json.dump(rows,stream,separators=(',',':'));stream.flush();os.fsync(stream.fileno())
os.replace(temporary,report)
while True:time.sleep(.1)
'''

WORKER_PROGRAM = OWNER_WATCHDOG_PROGRAM + r'''
import hashlib, json, os, signal, subprocess, sys, threading, time, unittest
from pathlib import Path
name,report_name,parent_text,seconds_text=sys.argv[1:]
root=Path.cwd();directory=root/'dev-tools/helpers/tests'
sys.path.insert(0,str(directory));sys.path.insert(0,str(root/'dev-tools/helpers'))
loader=unittest.TestLoader();suite=loader.loadTestsFromName(name)
def flatten(group):
 for test in group:
  if isinstance(test,unittest.TestSuite):yield from flatten(test)
  else:yield test
ids=[test.id() for test in flatten(suite)];executed=[]
class Result(unittest.TextTestResult):
 def startTest(self,test):executed.append(test.id());super().startTest(test)
result=unittest.TextTestRunner(verbosity=2,resultclass=Result).run(suite)
source=Path(sys.modules[name].__file__).resolve();relative=source.relative_to(directory.resolve())
value={'module':name,'file':relative.as_posix(),'sha256':hashlib.sha256(source.read_bytes()).hexdigest(),
 'collected':ids,'executed':executed,'tests_run':result.testsRun,'successful':result.wasSuccessful() and not loader.errors,
 'failed':[test.id() for test,_ in result.failures+result.errors],
 'skipped':[test.id() for test,_ in result.skipped]}
report=Path(report_name);temporary=report.with_suffix('.tmp')
with temporary.open('x',encoding='utf-8') as stream:
 json.dump(value,stream,separators=(',',':'));stream.flush();os.fsync(stream.fileno())
os.replace(temporary,report)
# Stay alive after completion so the owner can stop this exact tree, including
# an accidentally retained test child. The watchdog bounds owner-crash lifetime.
while True:time.sleep(.1)
'''


def _original(path: Path, *, directory=False):
    info = path.lstat()
    if (stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400
            or not (stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode))):
        raise ValueError("Original regular test entries are required")


def _json(path: Path):
    _original(path)
    with path.open("rb") as stream:
        data = stream.read(MAX_OUTPUT_BYTES + 1)
    if len(data) > MAX_OUTPUT_BYTES:
        raise ValueError("Controller report exceeds output limit")
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:raise ValueError("Duplicate report field")
            result[key] = value
        return result
    return json.loads(data, object_pairs_hook=unique,
                      parse_constant=lambda _: (_ for _ in ()).throw(ValueError("Nonfinite report")))


def _stop(process):
    # Root workers deliberately remain alive after publishing results. Never
    # adopt a PID or claim cleanup after an unexpected root-process exit.
    if process.poll() is not None:
        return False
    try:
        if os.name == "nt":
            stopped = subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"],
                stdin=subprocess.DEVNULL, capture_output=True, timeout=10, **_background_process_options())
            if stopped.returncode != 0:return False
        else:return False
        process.wait(timeout=10)
        return True
    except (OSError, subprocess.SubprocessError):
        return False


def _environment(temporary: Path):
    value = dict(os.environ)
    value.pop("NODE_TEST_CONTEXT", None)
    value.update(PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8", PYTHONUTF8="1", TEMP=str(temporary), TMP=str(temporary))
    return value


def _options():
    return _background_process_options(subprocess.CREATE_NEW_PROCESS_GROUP) if os.name == "nt" else {"start_new_session": True}


def _profile_modules(profile):
    if profile == "controller-repair":
        from control_plane.catalog import CONTROLLER_REPAIR_MODULES
        return CONTROLLER_REPAIR_MODULES
    return PROFILES[profile]


def _manifest(root: Path, profile: str, temporary: Path, deadline: float, *, retirement_deadline=None):
    source = root / TEST_DIRECTORY
    for directory, children, files in os.walk(source, followlinks=False):
        _original(Path(directory), directory=True)
        for child in children:_original(Path(directory) / child, directory=True)
        for child in files:
            if child.startswith("test_control_plane") and child.endswith(".py"):
                _original(Path(directory) / child)
    report = temporary / "manifest.json"
    log = temporary / "manifest-output.log"
    error = temporary / "manifest-error.log"
    with log.open("xb") as output, error.open("xb") as errors:
        process = subprocess.Popen([sys.executable, "-B", "-c", MANIFEST_PROGRAM, json.dumps(_profile_modules(profile)),
                str(report),str(os.getpid()),str(deadline if retirement_deadline is None else retirement_deadline)],
            cwd=root, stdin=subprocess.DEVNULL, stdout=output, stderr=errors,
            env=_environment(temporary), **_options())
        try:
            while True:
                if time.monotonic() >= deadline or log.stat().st_size + error.stat().st_size > MAX_OUTPUT_BYTES:
                    raise ValueError("Controller collection exceeded its bound")
                if report.exists():
                    value = _json(report);break
                if process.poll() is not None:raise ValueError("Controller collection failed")
                time.sleep(.02)
        finally:
            if not _stop(process):raise ValueError("Controller collection shutdown is unconfirmed")
    if not isinstance(value, dict) or not value:raise ValueError("No controller modules collected")
    all_ids = []
    for name, row in value.items():
        if not MODULE_NAME.fullmatch(name) or not isinstance(row, dict) or set(row) != {"file", "sha256", "ids"}:
            raise ValueError("Invalid controller module manifest")
        if (not isinstance(row["file"], str) or not isinstance(row["sha256"], str)
                or not re.fullmatch(r"[0-9a-f]{64}", row["sha256"])):
            raise ValueError("Invalid controller source identity")
        path = root / TEST_DIRECTORY / row["file"]
        if not path.resolve().is_relative_to((root / TEST_DIRECTORY).resolve()) or path.suffix != ".py":
            raise ValueError("Foreign controller module")
        for ancestor in [path, *path.parents]:
            _original(ancestor, directory=ancestor != path)
            if ancestor == root:break
        if (not isinstance(row["ids"], list) or not row["ids"] or
                any(not isinstance(item, str) or not item.startswith(name + ".") for item in row["ids"])):
            raise ValueError("Invalid controller case collection")
        all_ids.extend(row["ids"])
    if len(set(all_ids)) != len(all_ids):raise ValueError("Duplicate controller case collection")
    return value


def _module(root: Path, name: str, expected: dict, temporary: Path, deadline: float, stop: threading.Event, *, retirement_deadline=None):
    if stop.is_set() or time.monotonic() >= deadline:
        return {"module": name, "status": "not-run", "collected": len(expected["ids"]),
                "executed": 0, "skipped": 0, "failed": [], "duration_seconds": 0,
                "failure_codes": [], "cleanup_confirmed": True}, ""
    directory = Path(tempfile.mkdtemp(prefix="", dir=temporary))
    report = directory / "result.json"
    log = directory / "output.log"
    started = time.monotonic()
    outcome, result, cleaned = "failed", None, False
    overflow = threading.Event()
    drain_failed = threading.Event()
    with log.open("xb") as output:
        process = subprocess.Popen([sys.executable, "-B", "-c", WORKER_PROGRAM, name, str(report),
                str(os.getpid()), str(deadline if retirement_deadline is None else retirement_deadline)], cwd=root, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=_environment(directory), **_options())
        reader = None
        try:
            def drain():
                count = 0
                try:
                    while chunk := process.stdout.read(8192):
                        output.write(chunk[:max(0, MAX_OUTPUT_BYTES-count)])
                        count += len(chunk)
                        if count > MAX_OUTPUT_BYTES:overflow.set();stop.set()
                except Exception:
                    drain_failed.set();stop.set()
                finally:
                    try:
                        process.stdout.close();output.flush()
                    except (OSError, ValueError):drain_failed.set();stop.set()
            reader = threading.Thread(target=drain, daemon=True)
            reader.start()
            while True:
                if overflow.is_set():
                    outcome = "output-limit";stop.set();break
                if stop.is_set() or time.monotonic() >= deadline:
                    outcome = "timed-out";stop.set();break
                if report.exists():
                    try:
                        result = _json(report)
                        if (not isinstance(result, dict) or set(result) != {"module", "file", "sha256", "collected", "executed", "tests_run", "successful", "failed", "skipped"}
                                or type(result["successful"]) is not bool or type(result["tests_run"]) is not int
                                or not all(isinstance(result[key], list) and all(isinstance(item, str) for item in result[key])
                                    for key in ("collected", "executed", "failed", "skipped"))):
                            raise ValueError("Invalid controller result fields")
                        valid = (result["module"] == name and result["file"] == expected["file"] and
                            result["sha256"] == expected["sha256"] and Counter(result["collected"]) == Counter(expected["ids"]) and
                            Counter(result["executed"]) == Counter(expected["ids"]) and
                            result["tests_run"] == len(result["executed"]) and
                            set(result["failed"]) <= set(expected["ids"]) and
                            set(result["skipped"]) <= set(expected["ids"]))
                        outcome = "passed" if valid and result["successful"] else "failed"
                    except (OSError, ValueError, KeyError, TypeError):
                        outcome = "invalid-result"
                    break
                if process.poll() is not None:
                    outcome = "unexpected-worker-exit";break
                time.sleep(.02)
        finally:
            # Graceful interruption and unexpected exceptions retire this same
            # owned tree before its log closes, even when the caller continues.
            cleaned = _stop(process)
            if reader is not None and reader.ident is not None:
                reader.join(timeout=2)
                if reader.is_alive():cleaned = False
            if not cleaned:stop.set()
        if drain_failed.is_set():outcome = "output-error"
    if not cleaned:outcome = "cleanup-unconfirmed";stop.set()
    _original(log)
    text = log.read_bytes()[:MAX_OUTPUT_BYTES].decode("utf-8", errors="replace")
    return {"module": name, "status": outcome, "collected": len(expected["ids"]),
            "executed": result.get("tests_run", 0) if isinstance(result, dict) else 0,
            "skipped": len(result.get("skipped", [])) if isinstance(result, dict) else 0,
            "failed": [item for item in result.get("failed", []) if item in expected["ids"]][:20] if isinstance(result, dict) else [],
            "failure_codes": [code for code in FAILURE_CODES if code in text],
            "duration_seconds": round(time.monotonic()-started, 3), "cleanup_confirmed": cleaned}, text


def _emit(value):
    print(value, flush=True)


def legacy_command(profile):
    if profile not in PROFILES:raise ValueError("Use a fixed controller profile")
    command = [sys.executable, "-B", "-m", "unittest", "discover", "-s", str(TEST_DIRECTORY), "-p", "test_control_plane*.py"]
    names = _profile_modules(profile)
    if names is not None:
        command.extend(item for name in names for item in ("-k", name + "."))
    return command


def _cleanup_owned(temporary, base, identity):
    _original(temporary, directory=True)
    info = temporary.lstat()
    if (temporary.parent != base or temporary.resolve() != identity[2]
            or not temporary.resolve().is_relative_to(base.resolve())
            or (info.st_dev, info.st_ino) != identity[:2]):
        raise ValueError("Owned controller cleanup identity changed")
    shutil.rmtree(temporary)


def _failure_diagnostic(root, result):
    """Publish only bounded structured QA facts; never preserve worker payloads."""
    base = root / ".local-codex" / "controller-tests"
    base.mkdir(exist_ok=True)
    _original(base.parent, directory=True);_original(base, directory=True)
    payload = {"schema_version": "controller-test-failure-v1", "stage": result.get("stage", "module-execution-and-cleanup"),
               **{key: result[key] for key in ("status", "profile", "workers", "limit_seconds", "modules",
                   "collected", "executed", "cleanup_confirmed", "duration_seconds", "collection_digest")},
               **({"error_code": result["error_code"]} if result.get("error_code") in FAILURE_CODES else {})}
    data = json.dumps(payload, separators=(",", ":"), allow_nan=False).encode("utf-8")
    if len(data) > MAX_DIAGNOSTIC_BYTES:raise ValueError("Controller failure diagnostic exceeds its bound")
    descriptor, name = tempfile.mkstemp(prefix="failed-", suffix=".tmp", dir=base)
    temporary = Path(name);target = temporary.with_suffix(".json")
    try:
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(data);stream.flush();os.fsync(stream.fileno())
        _original(temporary);_original(base, directory=True)
        # Hard-link publication is atomic and refuses an existing target on
        # both supported filesystems. The unique original temporary is ours.
        os.link(temporary, target)
    finally:
        temporary.unlink()
    return {"path": target.relative_to(root).as_posix(), "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest()}


def run(root: Path, profile="full", *, seconds=None, workers=MAX_WORKERS, emit=_emit):
    if profile not in PROFILES or type(workers) is not int or workers not in (1, 2):raise ValueError("Use a fixed controller profile and at most two workers")
    budget = (COLLECTOR_SECONDS if profile == "collector-support" else
              METRICS_SECONDS if profile == "scoped-metrics" else
              CONTROLLER_REPAIR_SECONDS if profile == "controller-repair" else FULL_SECONDS)
    limit = budget if seconds is None else seconds
    if type(limit) not in (int, float) or not math.isfinite(limit) or not 0 < limit <= budget:raise ValueError("Invalid controller deadline")
    if os.name != "nt":raise ValueError("Module isolation requires Windows owned-tree retirement; the CLI retains sequential POSIX execution")
    started = time.monotonic();retirement_deadline = started + limit
    deadline = retirement_deadline - min(CLEANUP_SECONDS, limit / 3)
    root = root.resolve();_original(root, directory=True)
    base = root / ".local-codex" / "t"
    for directory in (root / ".local-codex", base):
        directory.mkdir(exist_ok=True);_original(directory, directory=True)
    temporary = Path(tempfile.mkdtemp(prefix="c", dir=base))
    info = temporary.lstat();identity = (info.st_dev, info.st_ino, temporary.resolve())
    rows, completed, cleanup, result = [], False, False, None
    manifest = {};stage = "collection"
    stop = threading.Event()
    try:
        manifest = _manifest(root, profile, temporary, deadline, retirement_deadline=retirement_deadline)
        stage = "module-execution"
        emit(f"collected: {len(manifest)} modules, {sum(len(row['ids']) for row in manifest.values())} cases")
        cleanup = True
        names = [name for name in PRIORITY_MODULES if name in manifest]
        names += sorted(set(manifest) - set(names))
        exclusive = SHARED_OUTPUT_MODULES | EXCLUSIVE_PROCESS_MODULES
        ordinary = [name for name in names if name not in MEMORY_MODULES | exclusive]
        memory = [name for name in names if name in MEMORY_MODULES and name not in exclusive]
        serial = [name for name in names if name in exclusive]
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = {}
            failures = []
            try:
                while ordinary or memory or futures:
                    while len(futures) < workers and (ordinary or memory):
                        heavy_active = any(name in MEMORY_MODULES for name in futures.values())
                        queue = memory if memory and not heavy_active else ordinary
                        if not queue:break
                        name = queue.pop(0)
                        futures[pool.submit(_module, root, name, manifest[name], temporary, deadline, stop,
                            retirement_deadline=retirement_deadline)] = name
                    finished, _ = wait(futures, return_when=FIRST_COMPLETED)
                    for future in finished:
                        name = futures.pop(future)
                        try:
                            row, output = future.result()
                        except Exception as error:
                            cleanup = False;stop.set();failures.append(name)
                            rows.append({"module":name,"status":"worker-management-error",
                                "collected":len(manifest[name]["ids"]),"executed":0,"skipped":0,"failed":[],
                                "execution_count_confirmed":False,"duration_seconds":None,"cleanup_confirmed":False,
                                "failure_codes":[type(error).__name__] if type(error).__name__ in FAILURE_CODES else []})
                            emit(f"worker-management-error: {name}")
                            continue
                        rows.append(row);cleanup &= row["cleanup_confirmed"]
                        emit(f"{row['status']}: {row['module']} ({row['executed']}/{row['collected']} cases, {row['duration_seconds']:.2f}s)")
                        if row["status"] != "passed":emit(output[-8192:])
            except BaseException:
                cleanup = False;stop.set();raise
        if failures:raise ValueError("Controller worker management failed")
        stage = "shared-output-execution"
        for name in serial:
            row, output = _module(root, name, manifest[name], temporary, deadline, stop, retirement_deadline=retirement_deadline)
            rows.append(row);cleanup &= row["cleanup_confirmed"]
            emit(f"{row['status']}: {row['module']} ({row['executed']}/{row['collected']} cases, {row['duration_seconds']:.2f}s)")
            if row["status"] != "passed":emit(output[-8192:])
        completed = (Counter(row["module"] for row in rows) == Counter(manifest.keys()) and
                     all(row["status"] == "passed" for row in rows))
        result = {"status": "passed" if completed else "failed", "profile": profile,
                "workers": workers, "limit_seconds": budget, "modules": sorted(rows, key=lambda row: row["module"]),
                "collected": sum(len(row["ids"]) for row in manifest.values()),
                "executed": sum(row["executed"] for row in rows), "cleanup_confirmed": cleanup,
                "collection_digest": hashlib.sha256(json.dumps(manifest,sort_keys=True,separators=(",", ":")).encode()).hexdigest(),
                "duration_seconds": None}
    except BaseException as error:
        # Never remove a tree after an incomplete/exceptional module transition.
        cleanup = False;stop.set()
        failure = {"status":"failed","stage":stage,"error_code":type(error).__name__,"profile":profile,
            "workers":workers,"limit_seconds":budget,"modules":sorted(rows,key=lambda row:row["module"]),
            "collected":sum(len(row["ids"]) for row in manifest.values()),"executed":sum(row["executed"] for row in rows),
            "cleanup_confirmed":False,"duration_seconds":round(time.monotonic()-started,3),
            "collection_digest":hashlib.sha256(json.dumps(manifest,sort_keys=True,separators=(",", ":")).encode()).hexdigest()}
        diagnostic = _failure_diagnostic(root,failure)
        emit(json.dumps({"status":"failed","failure_diagnostic":diagnostic},separators=(",", ":")))
        raise
    finally:
        if cleanup:
            try:_cleanup_owned(temporary, base, identity)
            except (OSError, ValueError):cleanup = False
    elapsed = time.monotonic()-started
    result["cleanup_confirmed"] = cleanup
    result["duration_seconds"] = round(elapsed, 3)
    if not cleanup or elapsed > limit:result["status"] = "failed"
    if result["status"] != "passed":
        result["failure_diagnostic"] = _failure_diagnostic(root, result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", choices=PROFILES, default="full")
    args = parser.parse_args()
    try:
        if os.name != "nt":
            # Preserve the original portable sequential command and its enclosing
            # execution contracts; do not assert a new POSIX subtree boundary.
            return subprocess.run(legacy_command(args.profile), cwd=ROOT, timeout=300 if args.profile == "scoped-metrics" else LEGACY_FULL_SECONDS, **_background_process_options()).returncode
        result = run(ROOT, args.profile)
        print(json.dumps(result, separators=(",", ":")))
        return 0 if result["status"] == "passed" else 1
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(json.dumps({"status": "failed", "error_type": type(error).__name__}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
