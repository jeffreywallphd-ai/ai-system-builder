"""Ordinary training original-job controls; inert backend, no model execution."""
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import ExitStack
import json
from pathlib import Path
import tempfile
from threading import Event
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from .. import app as worker
from ..models import TrainModelTaskResult
from ..tasks import original_training_task as original

AUTH = "synthetic-original-ordinary-training-auth"


class OriginalTrainingRoutesTests(unittest.TestCase):
    def setUp(self):
        self.stack, self.executor = ExitStack(), ThreadPoolExecutor(max_workers=1)
        self.addCleanup(self.close)
        for name, value in (("RUNTIME_AUTH_TOKEN", AUTH), ("TASK_REGISTRY", {}),
                ("TASK_EXECUTOR", self.executor), ("MODEL_UNLOAD_IN_PROGRESS", False)):
            self.stack.enter_context(patch.object(worker, name, value))
        self.calls = []
        def backend(payload, *, on_progress):
            self.calls.append(payload.model_dump(mode="json"))
            on_progress({"stage": "training", "batch": 1})
            return TrainModelTaskResult(runId="synthetic-run", status="succeeded")
        self.backend = backend
        self.stack.enter_context(patch.object(worker, "train_model", backend))
        self.client = self.stack.enter_context(TestClient(worker.app, headers={"Authorization": "Bearer " + AUTH}))
        self.selection = {"version": original.VERSION, "taskType": "train-model",
            "token": "55555555-5555-4555-8555-555555555555", "runtimeId": worker.RUNTIME_ID,
            "workerStartedAt": worker.WORKER_STARTED_AT}
        self.request = {"requestId": "original-training:1", "taskType": "train-model",
            "metadata": {"workspaceId": "workspace.synthetic"}, "originalCompletion": self.selection,
            "payload": {"trainingTask": "text-causal-lm", "baseModel": {"modelId": "synthetic-model"},
                "datasets": [], "method": "full-finetune", "output": {"outputModelName": "Synthetic"}}}
        self.body = {**self.selection, "requestId": self.request["requestId"], "workspaceId": "workspace.synthetic", "release": False}

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True)
        self.stack.close()

    def start(self):
        response = self.client.post("/tasks/start", json=self.request)
        self.assertEqual(response.status_code, 200, response.text)
        return worker.TASK_REGISTRY[self.request["requestId"]]

    def operation(self, operation="completion", body=None):
        return self.client.post("/tasks/original-training:1/training/" + operation,
            json=self.body if body is None else body)

    def hold_executor(self):
        entered, release = Event(), Event()
        self.addCleanup(release.set)
        def held():
            entered.set()
            if not release.wait(5): raise AssertionError("Controlled queue not released.")
        future = self.executor.submit(held); self.assertTrue(entered.wait(5))
        return release, future

    def test_terminal_result_and_original_future_never_supply_unqualified_backend_proof(self):
        record = self.start(); record["future"].result(timeout=5)
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(record["progress"]["stage"], "training")
        self.assertEqual(self.operation("read").json()["data"]["status"], "succeeded")
        for _ in range(2):
            result = self.operation(body={**self.body, "release": True}).json()
            self.assertFalse(result["settled"]); self.assertFalse(result["released"])
        self.assertTrue(record["_originalOrdinaryTrainingOwner"].retains_record)
        self.assertTrue(worker._task_execution_active(record))
        worker._update_task(self.request["requestId"], status="failed", data={"foreign": True})
        self.assertEqual(record["status"], "succeeded")

    def test_actual_pre_entry_queued_cancellation_settles_and_releases_idempotently(self):
        release, held = self.hold_executor(); record = self.start()
        self.assertTrue(self.operation("cancel").json()["cancelled"])
        self.assertTrue(record["future"].cancelled())
        for _ in range(2):
            self.assertTrue(self.operation(body={**self.body, "release": True}).json()["released"])
        self.assertFalse(worker._task_execution_active(record)); self.assertEqual(self.calls, [])
        release.set(); held.result(timeout=5)

    def test_running_cancel_and_early_status_cannot_release_original_job(self):
        entered, release = Event(), Event(); self.addCleanup(release.set)
        def backend(payload, *, on_progress):
            entered.set(); self.assertTrue(release.wait(5)); return self.backend(payload, on_progress=on_progress)
        with patch.object(worker, "train_model", backend):
            record = self.start(); self.assertTrue(entered.wait(5))
            self.assertFalse(self.operation("cancel").json()["cancelled"])
            record["status"] = "succeeded"
            self.assertFalse(self.operation(body={**self.body, "release": True}).json()["settled"])
            release.set(); record["future"].result(timeout=5)
        self.assertEqual(record["status"], "cancelled")
        self.assertFalse(self.operation().json()["settled"])

    def test_original_backend_is_captured_before_queued_work_and_default_recipes_are_preserved(self):
        release, held = self.hold_executor(); record = self.start()
        with patch.object(worker, "train_model", side_effect=AssertionError("Replacement backend")):
            release.set(); held.result(timeout=5); record["future"].result(timeout=5)
        self.assertEqual(self.calls[0]["trainingTask"], "text-causal-lm")
        self.assertEqual(self.calls[0]["method"], "full-finetune")
        self.assertEqual(record["status"], "succeeded")

    def test_ordinary_unselected_training_keeps_existing_routes_and_recipes(self):
        for method in ("full-finetune", "lora", "qlora"):
            with self.subTest(method=method):
                request = {k: v for k, v in self.request.items() if k != "originalCompletion"}
                request.update(requestId="legacy-training:" + method,
                    payload={**self.request["payload"], "method": method})
                response = self.client.post("/tasks/start", json=request)
                self.assertEqual(response.status_code, 200, response.text)
                record = worker.TASK_REGISTRY[request["requestId"]]; record["future"].result(timeout=5)
                self.assertEqual(record["status"], "succeeded")
                self.assertNotIn("_originalOrdinaryTrainingOwner", record)
                self.assertEqual(self.client.get("/tasks/" + request["requestId"]).status_code, 200)
                self.assertEqual(self.calls[-1]["method"], method)

    def test_generic_controls_duplicate_start_and_caller_flags_are_denied(self):
        record = self.start(); record["future"].result(timeout=5)
        self.assertEqual(self.client.get("/tasks/original-training:1").status_code, 409)
        self.assertEqual(self.client.post("/tasks/original-training:1/cancel").status_code, 409)
        self.assertEqual(self.client.post("/tasks/start", json=self.request).status_code, 400)
        for flag in ("settled", "resourcesClosed", "approved", "backendFinished"):
            response = self.operation(body={**self.body, flag: True})
            self.assertEqual(response.status_code, 409)
        self.assertIs(worker.TASK_REGISTRY[self.request["requestId"]], record)
        self.assertEqual(len(self.calls), 1)

    def test_foreign_scope_nonce_incarnation_future_and_record_are_denied(self):
        record = self.start(); record["future"].result(timeout=5)
        for key, value in (("requestId", "foreign"), ("workspaceId", "foreign"), ("runtimeId", "foreign"),
                ("workerStartedAt", "2026-12-01T00:00:00.000Z"),
                ("token", "66666666-6666-4666-8666-666666666666"), ("taskType", "ensure-model-download")):
            for operation in ("read", "cancel", "completion"):
                self.assertEqual(self.operation(operation, {**self.body, key: value}).status_code, 409)
        original_future = record["future"]; record["future"] = Future()
        for operation in ("read", "cancel", "completion"):
            self.assertEqual(self.operation(operation).status_code, 409)
        record["future"] = original_future
        worker.TASK_REGISTRY[self.request["requestId"]] = dict(record)
        self.assertEqual(self.operation("read").status_code, 409)
        self.assertTrue(record["_originalOrdinaryTrainingOwner"].retains_record)

    def test_old_progress_cannot_write_a_same_id_replacement(self):
        entered, release = Event(), Event(); self.addCleanup(release.set)
        def backend(payload, *, on_progress):
            entered.set(); self.assertTrue(release.wait(5)); return self.backend(payload, on_progress=on_progress)
        with patch.object(worker, "train_model", backend):
            record = self.start(); self.assertTrue(entered.wait(5))
            replacement = {**record, "status": "queued", "progress": {"stage": "replacement"}}
            worker.TASK_REGISTRY[self.request["requestId"]] = replacement
            release.set(); record["future"].result(timeout=5)
        self.assertEqual(replacement["status"], "queued")
        self.assertEqual(replacement["progress"], {"stage": "replacement"})
        self.assertFalse(record["_originalOrdinaryTrainingOwner"].settled)

    def test_auth_bounded_duplicate_json_and_nonboolean_release_are_denied(self):
        record = self.start(); record["future"].result(timeout=5)
        response = self.client.post("/tasks/original-training:1/training/read", json=self.body,
            headers={"Authorization": "Bearer foreign"})
        self.assertEqual(response.status_code, 401)
        for body in (b"x" * (original.BODY_LIMIT + 1),
                json.dumps(self.body).replace('"release": false', '"release": false, "release": true').encode(),
                json.dumps({**self.body, "release": 1}).encode()):
            response = self.client.post("/tasks/original-training:1/training/read", content=body)
            self.assertEqual(response.status_code, 409)
        self.assertEqual(self.operation("unknown").status_code, 404)
        self.assertEqual(self.operation("read", {**self.body, "release": True}).status_code, 409)

    def test_failed_submit_retains_unconfirmed_record_and_no_generic_adoption(self):
        with patch.object(self.executor, "submit", side_effect=RuntimeError("synthetic-submit-failure")):
            self.assertEqual(self.client.post("/tasks/start", json=self.request).status_code, 400)
        record = worker.TASK_REGISTRY[self.request["requestId"]]
        self.assertTrue(worker._task_retains_custody(record)); self.assertEqual(self.calls, [])
        self.assertEqual(self.operation().status_code, 409)

    def test_unknown_terminal_owner_survives_pruning_and_keeps_existing_capacity(self):
        record = self.start(); record["future"].result(timeout=5)
        with patch.object(worker, "TASK_MAX_RETAINED", 0), patch.object(worker, "TASK_MAX_ACTIVE", 1):
            with worker.TASK_REGISTRY_LOCK: worker._prune_terminal_tasks_locked()
            self.assertIs(worker.TASK_REGISTRY[self.request["requestId"]], record)
            request = worker.StartPythonRuntimeTaskRequest.model_validate({**self.request, "requestId": "original-training:2"})
            with self.assertRaisesRegex(RuntimeError, "capacity"):
                worker._start_async_task(request)
        self.assertEqual(len(self.calls), 1)

    def test_bad_start_identity_and_failed_backend_do_not_grant_cleanup_or_leak_errors(self):
        for key, value in (("runtimeId", "foreign"), ("workerStartedAt", "2026-12-01T00:00:00.000Z"),
                ("taskType", "ensure-model-download"), ("approved", True)):
            response = self.client.post("/tasks/start", json={**self.request, "originalCompletion": {**self.selection, key: value}})
            self.assertEqual(response.status_code, 400)
        self.assertEqual(worker.TASK_REGISTRY, {})
        with patch.object(worker, "train_model", side_effect=RuntimeError("PRIVATE-TRAINING-ERROR")):
            record = self.start(); record["future"].result(timeout=5)
        self.assertEqual(record["status"], "failed")
        self.assertNotIn("PRIVATE-TRAINING-ERROR", self.operation("read").text)
        self.assertFalse(self.operation().json()["settled"])

    def test_original_protocol_is_advertised_without_replacing_existing_training(self):
        with patch.object(worker, "get_constrained_json_decoder_runtime_status", return_value=SimpleNamespace(available=False)):
            capabilities = worker.capabilities().capabilities
        self.assertIn("train-model", capabilities)
        self.assertEqual(capabilities.count(original.CAPABILITY), 1)

    def test_actual_original_pipeline_can_settle_and_release_only_after_original_future(self):
        from .test_ordinary_training_pipeline import sdk_fixture, request, training
        parent = Path.cwd() / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory, sdk_fixture(directory), patch.object(worker, "train_model", training.train_model):
            self.request["payload"] = request(directory).model_dump(mode="json")
            record = self.start()
            record["future"].result(timeout=10)
            result = self.operation().json()
            self.assertTrue(result["settled"])
            self.assertFalse(result["released"])
            self.assertTrue(worker._task_execution_active(record))
            self.assertEqual(self.operation("read").json()["data"]["status"], "succeeded")
            released = self.operation(body={**self.body, "release": True}).json()
            self.assertTrue(released["released"])
            self.assertFalse(worker._task_execution_active(record))
            self.assertTrue((Path(directory) / "output/training-run.json").is_file())

    def test_dot_segment_ids_refuse_before_issue_and_embedded_dots_remain_reachable(self):
        for identity in (".", ".."):
            with self.subTest(identity=identity):
                response = self.client.post("/tasks/start", json={**self.request, "requestId": identity})
                self.assertEqual(response.status_code, 400)
                self.assertNotIn(identity, worker.TASK_REGISTRY)
        self.assertEqual(self.calls, [])
        identity = "normal..training:1"
        response = self.client.post("/tasks/start", json={**self.request, "requestId": identity})
        self.assertEqual(response.status_code, 200, response.text)
        worker.TASK_REGISTRY[identity]["future"].result(timeout=5)
        response = self.client.post("/tasks/" + identity + "/training/read", json={**self.body, "requestId": identity})
        self.assertEqual(response.status_code, 200, response.text)


if __name__ == "__main__": unittest.main()
