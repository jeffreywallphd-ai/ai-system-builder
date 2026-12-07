"""Actual ordinary-download job/channel mechanics with synthetic backend IO only."""
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import ExitStack, nullcontext
import copy
import json
import sys
from types import SimpleNamespace
from threading import Event, Thread, current_thread
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from .. import app as worker
from ..tasks import original_model_download_task as original
from ..tasks import local_text_generation as download

AUTH = "synthetic-original-model-download-auth"
TOKEN = "44444444-4444-4444-8444-444444444444"


class OriginalModelDownloadTaskTests(unittest.TestCase):
    def setUp(self):
        self.stack, self.executor = ExitStack(), ThreadPoolExecutor(max_workers=1)
        self.addCleanup(self.close)
        for name, value in (("RUNTIME_AUTH_TOKEN", AUTH), ("TASK_REGISTRY", {}),
                ("TASK_EXECUTOR", self.executor), ("MODEL_UNLOAD_IN_PROGRESS", False)):
            self.stack.enter_context(patch.object(worker, name, value))
        self.calls = []
        def backend(config, **kwargs):
            self.calls.append(config.modelId)
            return worker.GenerationModelAvailability(provider="transformers", model_id=config.modelId,
                downloaded=False, from_cache=True, cache_handle="synthetic-cache-handle")
        self.backend = backend
        self.stack.enter_context(patch.object(worker, "ensure_generation_model_downloaded", backend))
        self.client = self.stack.enter_context(TestClient(worker.app, headers={"Authorization": "Bearer " + AUTH}))
        self.selection = {"version": original.VERSION, "token": TOKEN, "runtimeId": worker.RUNTIME_ID,
            "workerStartedAt": worker.WORKER_STARTED_AT}
        self.request = {"requestId": "original-download:1", "taskType": "ensure-model-download",
            "metadata": {"workspaceId": "workspace.1"}, "originalCompletion": self.selection,
            "payload": {"provider": "transformers", "modelId": "org/synthetic"}}
        self.body = {**self.selection, "requestId": self.request["requestId"], "workspaceId": "workspace.1", "release": False}

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True)
        self.stack.close()

    def start(self):
        response = self.client.post("/tasks/start", json=self.request)
        self.assertEqual(response.status_code, 200, response.text)
        return worker.TASK_REGISTRY[self.request["requestId"]]

    def operation(self, operation="completion", body=None):
        return self.client.post("/tasks/original-download:1/download/" + operation,
            json=self.body if body is None else body)

    def test_original_backend_and_future_finish_before_idempotent_release(self):
        record = self.start(); record["future"].result(timeout=5)
        self.assertEqual(self.calls, ["org/synthetic"])
        self.assertEqual(self.operation("read").json()["data"]["modelId"], "org/synthetic")
        self.assertTrue(self.operation().json()["settled"])
        self.assertTrue(record["_originalModelDownloadOwner"].retains_record)
        for _ in range(2):
            self.assertTrue(self.operation(body={**self.body, "release": True}).json()["released"])
        self.assertFalse(record["_originalModelDownloadOwner"].retains_record)

    def test_early_terminal_status_and_running_cancel_ack_do_not_settle_the_job(self):
        entered, held = Event(), Event(); self.addCleanup(held.set)
        def backend(*args, **kwargs):
            entered.set(); held.wait(5); return self.backend(*args, **kwargs)
        with patch.object(worker, "ensure_generation_model_downloaded", backend):
            record = self.start(); self.assertTrue(entered.wait(5))
            cancelled = self.operation("cancel").json(); self.assertFalse(cancelled["cancelled"])
            record["status"] = "succeeded"
            self.assertFalse(self.operation(body={**self.body, "release": True}).json()["settled"])
            self.assertTrue(record["_originalModelDownloadOwner"].retains_record)
            held.set(); record["future"].result(timeout=5)
            self.assertTrue(self.operation().json()["settled"])

    def test_finished_backend_does_not_replace_original_job_exit(self):
        entered, held = Event(), Event(); self.addCleanup(held.set)
        operation = worker._ensure_model_download_data
        def delayed(*args, **kwargs):
            value = operation(*args, **kwargs); entered.set(); held.wait(5); return value
        with patch.object(worker, "_ensure_model_download_data", delayed):
            record = self.start(); self.assertTrue(entered.wait(5)); record["status"] = "succeeded"
            self.assertFalse(self.operation().json()["settled"])
            held.set(); record["future"].result(timeout=5)
            self.assertTrue(self.operation().json()["settled"])

    def test_queued_original_cancel_proves_unused_without_backend_execution(self):
        held = Event(); self.addCleanup(held.set)
        blocker = self.executor.submit(held.wait, 5)
        record = self.start()
        self.assertTrue(self.operation("cancel").json()["cancelled"])
        self.assertTrue(record["future"].cancelled()); self.assertEqual(self.calls, [])
        self.assertTrue(self.operation(body={**self.body, "release": True}).json()["released"])
        held.set(); blocker.result(timeout=5)

    def test_failed_or_missing_backend_frame_remains_unconfirmed_after_future_exit(self):
        for mode in ("failure", "missing"):
            self.request["requestId"] = "original-download:" + mode
            with patch.object(worker, "ensure_generation_model_downloaded", side_effect=RuntimeError("Synthetic backend failure")) if mode == "failure" else patch.object(worker, "_ensure_model_download_data", return_value={"modelId": "org/synthetic"}):
                record = self.start(); record["future"].result(timeout=5)
                owner = record["_originalModelDownloadOwner"]
                self.assertFalse(owner.settled); self.assertTrue(owner.retains_record)

    def test_backend_substitution_while_queued_cannot_execute_or_supply_completion(self):
        held = Event(); self.addCleanup(held.set)
        blocker = self.executor.submit(held.wait, 5)
        record = self.start()
        calls = []
        with patch.object(worker, "ensure_generation_model_downloaded", side_effect=lambda *a, **k: calls.append(True)):
            held.set(); blocker.result(timeout=5); record["future"].result(timeout=5)
        self.assertEqual(calls, []); self.assertFalse(self.operation().json()["settled"])

    def test_foreign_backend_or_pending_async_result_cannot_supply_completion(self):
        for number, value in enumerate((Future(), worker.GenerationModelAvailability(provider="transformers",
                model_id="org/foreign", downloaded=False, from_cache=True))):
            self.request["requestId"] = "original-download:unsupported:" + str(number)
            with patch.object(worker, "ensure_generation_model_downloaded", return_value=value):
                record = self.start(); record["future"].result(timeout=5)
            self.assertEqual(record["status"], "failed")
            self.assertFalse(record["_originalModelDownloadOwner"].settled)

    def test_original_record_and_future_cannot_be_replaced_or_adopted(self):
        record = self.start(); record["future"].result(timeout=5)
        copied = dict(record); worker.TASK_REGISTRY[self.request["requestId"]] = copied
        self.assertEqual(self.operation().status_code, 409)
        worker.TASK_REGISTRY[self.request["requestId"]] = record
        original_future = record["future"]; record["future"] = Future(); record["future"].set_result(None)
        self.assertEqual(self.operation().status_code, 409)
        record["future"] = original_future
        self.assertTrue(self.operation().json()["settled"])
        duplicate = self.client.post("/tasks/start", json=self.request)
        self.assertNotEqual(duplicate.status_code, 200)
        self.assertIs(worker.TASK_REGISTRY[self.request["requestId"]], record)

    def test_wrong_identity_purpose_authority_and_source_crossover_deny_without_dispatch(self):
        for mutate in (lambda b: b["originalCompletion"].update(version="original-validation-completion-v1"),
                lambda b: b["originalCompletion"].update(runtimeId="foreign-runtime"),
                lambda b: b["originalCompletion"].update(workerStartedAt="2020-01-01T00:00:00Z"),
                lambda b: b["metadata"].update(workspaceId=""),
                lambda b: b["payload"].update(sourceTransfer=None), lambda b: b["payload"].update(sourceManifest=None)):
            incoming = copy.deepcopy(self.request); mutate(incoming)
            response = self.client.post("/tasks/start", json=incoming)
            self.assertEqual(response.status_code, 400, response.text)
        self.assertEqual(self.calls, []); self.assertEqual(worker.TASK_REGISTRY, {})
        record = self.start(); record["future"].result(timeout=5)
        for key, value in (("token", "55555555-5555-4555-8555-555555555555"), ("workspaceId", "foreign.workspace"),
                ("runtimeId", "foreign-runtime"), ("workerStartedAt", "2020-01-01T00:00:00Z"), ("requestId", "different")):
            self.assertEqual(self.operation(body={**self.body, key: value}).status_code, 409)
        for suffix in ("", "/cancel"):
            response = self.client.get("/tasks/original-download:1") if not suffix else self.client.post("/tasks/original-download:1/cancel")
            self.assertEqual(response.status_code, 409)
        self.assertEqual(self.operation("read", {**self.body, "release": True}).status_code, 409)

    def test_legacy_download_without_private_selector_keeps_its_existing_path(self):
        incoming = copy.deepcopy(self.request); incoming.pop("originalCompletion")
        response = self.client.post("/tasks/start", json=incoming); self.assertEqual(response.status_code, 200)
        record = worker.TASK_REGISTRY[incoming["requestId"]]; record["future"].result(timeout=5)
        self.assertNotIn("_originalModelDownloadOwner", record)
        self.assertEqual(self.client.get("/tasks/original-download:1").json()["status"], "succeeded")

    def test_private_channel_authentication_bounds_and_strict_json_never_echo_the_token(self):
        record = self.start(); record["future"].result(timeout=5)
        for raw in (json.dumps({**self.body, "settled": True}), json.dumps({**self.body, "release": "yes"}),
                json.dumps(self.body)[:-1] + ',"token":"other"}', " " * 4097):
            response = self.client.post("/tasks/original-download:1/download/completion", content=raw,
                headers={"Content-Type": "application/json"})
            self.assertEqual(response.status_code, 409)
            self.assertNotIn(TOKEN, response.text)
            self.assertNotIn("org/synthetic", response.text)
        response = self.client.post("/tasks/original-download:1/download/completion", json=self.body,
            headers={"Authorization": "Bearer synthetic-wrong-token"})
        self.assertEqual(response.status_code, 401)
        self.assertNotIn(TOKEN, response.text)

    def test_lost_submit_binding_cannot_be_recovered_from_a_terminal_status(self):
        submitted = []
        class LostReply:
            def submit(_self, callback):
                submitted.append(self.executor.submit(callback))
                raise RuntimeError("Synthetic submit reply lost")
        with patch.object(worker, "TASK_EXECUTOR", LostReply()):
            response = self.client.post("/tasks/start", json=self.request)
        self.assertEqual(response.status_code, 400)
        submitted[0].result(timeout=5)
        record = worker.TASK_REGISTRY[self.request["requestId"]]
        self.assertEqual(record["status"], "succeeded")
        self.assertFalse(record["_originalModelDownloadOwner"].settled)
        self.assertTrue(record["_originalModelDownloadOwner"].retains_record)
        self.assertEqual(self.operation().status_code, 409)


class OriginalDownloadMonitorLifetimeTests(unittest.TestCase):
    def test_original_future_exit_cannot_settle_held_original_monitor(self):
        entered, release = Event(), Event()
        threads = []
        def owned_thread(*args, **kwargs):
            thread = Thread(*args, **kwargs)
            threads.append(thread)
            return thread
        def stats(_path):
            if current_thread().name == 'hf-cache-progress':
                entered.set()
                if not release.wait(8):
                    raise RuntimeError('Synthetic monitor bound expired')
            return {'fileCount': 1, 'totalBytes': 1}
        def snapshot_download(**kwargs):
            if kwargs['local_files_only']:
                raise RuntimeError('Synthetic cache miss')
            if not entered.wait(2):
                raise RuntimeError('Original monitor did not enter')
            return '/synthetic/snapshot'
        executor = ThreadPoolExecutor(max_workers=1)
        try:
            with ExitStack() as stack:
                for name, value in (('TASK_REGISTRY', {}), ('TASK_EXECUTOR', executor),
                    ('MODEL_UNLOAD_IN_PROGRESS', False),
                    ('ensure_generation_model_downloaded', download.ensure_generation_model_downloaded)):
                    stack.enter_context(patch.object(worker, name, value))
                replacements = {
                    'Thread': owned_thread,
                    'configure_huggingface_download_environment': lambda: None,
                    '_resolve_snapshot_download_profile': lambda *_: SimpleNamespace(name='synthetic', allow_patterns=(), ignore_patterns=()),
                    '_snapshot_download_kwargs': lambda *_: {},
                    '_resolve_huggingface_environment_diagnostics': lambda: {},
                    '_emit_model_download_event': lambda *a, **k: None,
                    '_report_model_download_progress': lambda *a, **k: None,
                    '_validate_requested_model_snapshot': lambda *a: None,
                    '_validate_huggingface_snapshot_path': lambda *a: None,
                    '_validate_snapshot_profile_result': lambda *a: None,
                    '_to_huggingface_snapshot_handle': lambda *_: 'synthetic-snapshot',
                    '_structured_huggingface_file_progress': lambda *a: nullcontext(),
                    '_create_structured_snapshot_tqdm': lambda *a: object,
                    '_resolve_huggingface_repo_cache_directory': lambda *_: SimpleNamespace(exists=lambda: True),
                    '_resolve_huggingface_xet_cache_root': lambda: None,
                    '_parse_cache_progress_interval_seconds': lambda: 0.001,
                    '_snapshot_file_stats': stats,
                    '_RESOLVED_MODEL_REFERENCES': {},
                }
                for name, value in replacements.items():
                    stack.enter_context(patch.object(download, name, value))
                stack.enter_context(patch.dict(sys.modules, {'huggingface_hub': SimpleNamespace(snapshot_download=snapshot_download)}))
                selection = {'version': original.VERSION,
                    'token': '44444444-4444-4444-8444-444444444444',
                    'runtimeId': worker.RUNTIME_ID, 'workerStartedAt': worker.WORKER_STARTED_AT}
                request = worker.StartPythonRuntimeTaskRequest.model_validate({
                    'requestId': 'original-monitor:1', 'taskType': 'ensure-model-download',
                    'metadata': {'workspaceId': 'workspace.1'}, 'originalCompletion': selection,
                    'payload': {'provider': 'transformers', 'modelId': 'org/synthetic'}})
                worker._start_async_task(request)
                record = worker.TASK_REGISTRY['original-monitor:1']
                record['future'].result(timeout=5)
                self.assertEqual(record['status'], 'succeeded')
                self.assertEqual(len(threads), 1)
                self.assertTrue(threads[0].is_alive(), 'Counterexample requires original monitor still active')
                self.assertTrue(record['future'].done())
                self.assertFalse(record['_originalModelDownloadOwner'].settled,
                    'Original monitor IO remains active after helper/Future normal return')
                release.set(); threads[0].join(timeout=2)
                self.assertFalse(threads[0].is_alive())
                self.assertTrue(record['_originalModelDownloadOwner'].settled,
                    'The same original owner can observe actual later monitor exit')
        finally:
            release.set()
            for thread in threads:
                thread.join(timeout=2)
            executor.shutdown(wait=True, cancel_futures=True)
            if any(thread.is_alive() for thread in threads):
                raise RuntimeError('Owned synthetic monitor cleanup failed')

class OriginalDownloadMonitorResourceTests(unittest.TestCase):
    def test_only_started_original_thread_exit_can_complete_and_sealed_resources_cannot_restart(self):
        held = Event(); thread = Thread(target=held.wait, args=(5,), daemon=True); self.addCleanup(held.set)
        backend = object()
        try:
            with original.model_download_resource_scope(backend) as scope:
                with original.model_download_frame(backend):
                    resource = original.register_model_download_monitor(thread)
                    self.assertFalse(resource.settled)
                    resource.start()
                    self.assertFalse(resource.settled)
                with self.assertRaises(original.ModelDownloadCompletionError):
                    original.register_model_download_monitor(Thread(target=lambda: None))
            self.assertFalse(scope.confirmed)
            held.set(); thread.join(timeout=2)
            self.assertTrue(scope.confirmed)
            with self.assertRaises(original.ModelDownloadCompletionError):
                resource.start()
            self.assertTrue(scope.confirmed)
        finally:
            held.set()
            if thread.ident is not None:
                thread.join(timeout=2)
            self.assertFalse(thread.is_alive())

    def test_substituted_start_and_nonstandard_thread_leave_sticky_unknown_without_dispatch(self):
        backend = object(); thread = Thread(target=lambda: None)
        with original.model_download_resource_scope(backend) as scope:
            with original.model_download_frame(backend):
                resource = original.register_model_download_monitor(thread)
                thread.start = lambda: None
                try:
                    with self.assertRaises(original.ModelDownloadCompletionError):
                        resource.start()
                finally:
                    del thread.start
        self.assertIsNone(thread.ident); self.assertFalse(scope.confirmed)
        class ForeignThread(Thread):
            pass
        with original.model_download_resource_scope(backend) as scope:
            with original.model_download_frame(backend):
                with self.assertRaises(original.ModelDownloadCompletionError):
                    original.register_model_download_monitor(ForeignThread(target=lambda: None))
        self.assertFalse(scope.confirmed)

    def test_reserved_unstarted_monitor_cannot_gain_credit_or_start_after_frame_return(self):
        backend = object(); thread = Thread(target=lambda: None)
        with original.model_download_resource_scope(backend) as scope:
            with original.model_download_frame(backend):
                resource = original.register_model_download_monitor(thread)
            with self.assertRaises(original.ModelDownloadCompletionError):
                resource.start()
        self.assertIsNone(thread.ident); self.assertFalse(scope.confirmed)


if __name__ == "__main__":
    unittest.main()
