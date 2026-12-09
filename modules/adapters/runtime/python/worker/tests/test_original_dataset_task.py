"""Original Dataset ASGI/executor ownership with real tiny provided data."""
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import ExitStack
import copy
import csv
import json
from pathlib import Path
import tempfile
from threading import Event
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from .. import app as worker
from ..tasks import original_dataset_task as original
from ..tasks import dataset_preparation_resource_completion as resources

TOKEN = "33333333-3333-4333-8333-333333333333"
AUTH = "synthetic-original-dataset-auth"


class OriginalDatasetTaskTests(unittest.TestCase):
    def setUp(self):
        self.stack, self.executor = ExitStack(), ThreadPoolExecutor(max_workers=1)
        self.addCleanup(self.close)
        parent = Path(__file__).resolve().parents[6] / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        directory = self.stack.enter_context(tempfile.TemporaryDirectory(prefix="original-dataset-r246-", dir=parent))
        self.root = Path(directory); self.output = self.root / "output"; self.output.mkdir()
        self.source = self.root / "source.csv"
        with self.source.open("w", encoding="utf-8", newline="") as stream:
            writer = csv.DictWriter(stream, fieldnames=["instruction", "output"])
            writer.writeheader(); writer.writerows([{"instruction": "First?", "output": "First answer"},
                {"instruction": "Second?", "output": "Second answer"}])
        self.stack.enter_context(patch.object(worker, "RUNTIME_AUTH_TOKEN", AUTH))
        self.stack.enter_context(patch.object(worker, "TASK_REGISTRY", {}))
        self.stack.enter_context(patch.object(worker, "TASK_EXECUTOR", self.executor))
        self.stack.enter_context(patch.object(worker, "MODEL_UNLOAD_IN_PROGRESS", False))
        self.client = self.stack.enter_context(TestClient(worker.app, headers={"Authorization": "Bearer " + AUTH}))
        self.selection = {"version": original.VERSION, "token": TOKEN, "runtimeId": worker.RUNTIME_ID,
            "workerStartedAt": worker.WORKER_STARTED_AT, "taskType": "prepare-training-dataset"}
        self.request = {"requestId": "original-dataset-1", "taskType": "prepare-training-dataset",
            "metadata": {"workspaceId": "workspace.1"}, "originalCompletion": self.selection,
            "payload": {"workspaceId": "workspace.1", "sourceInputs": [{"artifactId": "synthetic.rows",
                "localPath": str(self.source), "mediaType": "text/csv"}], "recipe": {"task": {
                "taskType": "llm-instruction", "textInputMode": "provided", "sourceContextPolicy": "omit",
                "providedRowMapping": {"instructionColumn": "instruction", "outputColumn": "output"}}},
                "split": {"trainRatio": 0.8, "testRatio": 0.2, "seed": 42},
                "output": {"format": "jsonl", "destinations": {"local": {"enabled": True}}},
                "runtime": {"runtimeWorkingDirectory": str(self.output)}}}
        self.body = {**self.selection, "requestId": self.request["requestId"], "workspaceId": "workspace.1", "release": False}

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True)
        self.stack.close()

    def start(self):
        result = self.client.post("/tasks/start", json=self.request)
        self.assertEqual(result.status_code, 200, result.text)
        return worker.TASK_REGISTRY[self.request["requestId"]]

    def operation(self, operation="completion", body=None):
        return self.client.post("/tasks/original-dataset-1/dataset/" + operation, json=body or self.body)

    def finish(self, record):
        record["future"].result(timeout=5)
        self.assertEqual(record["status"], "succeeded", record.get("error"))

    def test_actual_original_preparation_future_and_private_result(self):
        record = self.start(); self.finish(record)
        result = self.operation("read"); self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["data"]["summary"]["datasetRowCount"], 2)
        self.assertTrue(self.operation().json()["settled"])
        self.assertTrue(self.operation(body={**self.body, "release": True}).json()["released"])
        self.assertEqual(self.client.get("/tasks/original-dataset-1").status_code, 409)
        self.assertEqual(self.client.post("/tasks/original-dataset-1/cancel").status_code, 409)

    def test_fixed_dataset_capability_is_metadata_only_and_does_not_start_or_settle_a_task(self):
        from ..tasks import bounded_model_loader
        with patch.object(worker, "get_constrained_json_decoder_runtime_status", return_value=SimpleNamespace(available=False)), \
                patch.object(bounded_model_loader, "offload_runtime_available", return_value=False):
            response = self.client.get("/capabilities")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["runtimeId"], worker.RUNTIME_ID)
        self.assertIn(original.CAPABILITY, data["capabilities"])
        self.assertIn("prepare-training-dataset", data["capabilities"])
        self.assertEqual(len(data["capabilities"]), len(set(data["capabilities"])))
        self.assertEqual(worker.TASK_REGISTRY, {})

    def test_terminal_result_cannot_replace_a_pending_original_future(self):
        body_done, release = Event(), Event(); submit = self.executor.submit
        def held(fn):
            def job():
                fn(); body_done.set(); self.assertTrue(release.wait(5))
            return submit(job)
        self.stack.enter_context(patch.object(self.executor, "submit", side_effect=held))
        record = self.start()
        try:
            self.assertTrue(body_done.wait(3)); self.assertEqual(record["status"], "succeeded")
            self.assertFalse(self.operation().json()["settled"])
            self.assertFalse(self.operation(body={**self.body, "release": True}).json()["released"])
        finally:
            release.set(); record["future"].result(timeout=3)
        self.assertTrue(self.operation().json()["settled"])

    def test_unknown_source_resource_stays_owned_after_valid_result_and_done(self):
        resolve = worker._runtime_output_directory
        def unobserved(payload):
            resources.dataset_model_source_attempted()
            return resolve(payload)
        self.stack.enter_context(patch.object(worker, "_runtime_output_directory", side_effect=unobserved))
        record = self.start(); self.finish(record)
        self.assertEqual(self.operation("read").json()["data"]["summary"]["datasetRowCount"], 2)
        self.assertFalse(self.operation().json()["settled"])
        self.assertFalse(self.operation(body={**self.body, "release": True}).json()["released"])
        self.assertTrue(worker._task_retains_custody(record))

    def test_actual_queued_cancellation_proves_no_producer_entry(self):
        release = Event(); blocker = self.executor.submit(lambda: release.wait(5))
        record = self.start()
        try:
            result = self.operation("cancel"); self.assertEqual(result.status_code, 200)
            self.assertTrue(result.json()["cancelled"]); self.assertTrue(record["future"].cancelled())
            self.assertTrue(self.operation().json()["settled"])
            self.assertEqual(list(self.output.iterdir()), [])
        finally:
            release.set(); blocker.result(timeout=3)

    def test_running_stop_is_cooperative_and_retains_original_frame(self):
        entered, release = Event(), Event(); resolve = worker._runtime_output_directory
        def held(payload):
            entered.set(); self.assertTrue(release.wait(5)); return resolve(payload)
        self.stack.enter_context(patch.object(worker, "_runtime_output_directory", side_effect=held))
        record = self.start()
        try:
            self.assertTrue(entered.wait(3))
            self.assertFalse(self.operation("cancel").json()["cancelled"])
            self.assertTrue(record["cancellationRequested"]); self.assertFalse(self.operation().json()["settled"])
        finally:
            release.set(); record["future"].result(timeout=3)
        self.assertEqual(record["status"], "cancelled")
        self.assertTrue(self.operation().json()["settled"])
        self.assertEqual(list(self.output.iterdir()), [])

    def test_wrong_selection_family_workspace_incarnation_and_release_refuse(self):
        record = self.start(); self.finish(record)
        for key, value in (("token", "44444444-4444-4444-8444-444444444444"),
                ("version", "original-conversation-completion-v1"), ("taskType", "train-model"),
                ("workspaceId", "workspace.other"), ("runtimeId", "foreign"),
                ("workerStartedAt", "2026-01-01T00:00:00.000Z"), ("requestId", "foreign")):
            for operation in ("read", "cancel", "completion"):
                with self.subTest(key=key, operation=operation):
                    self.assertEqual(self.operation(operation, {**self.body, key: value}).status_code, 409)
        self.assertEqual(self.operation("read", {**self.body, "release": True}).status_code, 409)
        self.assertEqual(self.operation("cancel", {**self.body, "release": True}).status_code, 409)
        self.assertEqual(self.operation("other").status_code, 404)

    def test_replacement_record_future_and_generic_continuation_cannot_adopt(self):
        record = self.start(); self.finish(record)
        saved = copy.copy(record); future = record["future"]; foreign = Future()
        record["future"] = foreign
        for operation in ("read", "cancel", "completion"):
            self.assertEqual(self.operation(operation).status_code, 409)
        self.assertFalse(foreign.cancelled()); record["future"] = future
        worker._update_task("original-dataset-1", status="running", data={"substitute": True})
        self.assertEqual(record["status"], "succeeded"); self.assertNotIn("substitute", record["data"])
        worker.TASK_REGISTRY["original-dataset-1"] = saved
        self.assertEqual(self.operation().status_code, 409, "The same owner cannot adopt a copied record.")
        worker.TASK_REGISTRY["original-dataset-1"] = record
        self.assertTrue(self.operation().json()["settled"])

    def test_late_record_replacement_cannot_release_after_completion_await(self):
        record = self.start(); self.finish(record)
        owner = record["_originalDatasetOwner"]; completion = owner.completion
        def replaced(incoming):
            result = completion(incoming)
            worker.TASK_REGISTRY["original-dataset-1"] = {"status": "running"}
            return result
        with patch.object(owner, "completion", side_effect=replaced):
            self.assertEqual(self.operation(body={**self.body, "release": True}).status_code, 409)
        self.assertTrue(owner.retains_record)

    def test_duplicate_start_and_uncertain_submission_do_not_repeat_work(self):
        record = self.start(); self.finish(record)
        self.assertEqual(self.client.post("/tasks/start", json=self.request).status_code, 400)
        self.request["requestId"] = "original-dataset-unconfirmed"
        with patch.object(self.executor, "submit", side_effect=TimeoutError("PRIVATE")):
            result = self.client.post("/tasks/start", json=self.request)
        self.assertEqual(result.status_code, 400); self.assertNotIn("PRIVATE", result.text)
        uncertain = worker.TASK_REGISTRY["original-dataset-unconfirmed"]
        self.assertTrue(worker._task_retains_custody(uncertain))
        self.assertFalse(uncertain["_originalDatasetOwner"].settled)

    def test_bounded_private_messages_and_invalid_start_are_sanitized_before_effects(self):
        for raw in ('{"token":"PRIVATE","token":"duplicate"}', "x" * 4097,
                json.dumps({**self.body, "release": 1}), json.dumps({**self.body, "extra": "PRIVATE"})):
            result = self.client.post("/tasks/original-dataset-1/dataset/completion", content=raw)
            self.assertEqual(result.status_code, 409); self.assertNotIn("PRIVATE", result.text)
        for change in (None, {**self.selection, "extra": "PRIVATE"}, {**self.selection, "taskType": "train-model"}):
            result = self.client.post("/tasks/start", json={**self.request, "originalCompletion": change})
            self.assertIn(result.status_code, (400, 422)); self.assertNotIn("PRIVATE", result.text)
        bad = copy.deepcopy(self.request); bad["payload"]["workspaceId"] = "workspace.other"
        self.assertEqual(self.client.post("/tasks/start", json=bad).status_code, 400)
        self.assertEqual(worker.TASK_REGISTRY, {}); self.assertEqual(list(self.output.iterdir()), [])

    def test_private_channel_still_requires_worker_authentication(self):
        result = self.client.post("/tasks/start", json=self.request, headers={"Authorization": "Bearer foreign"})
        self.assertEqual(result.status_code, 401); self.assertEqual(worker.TASK_REGISTRY, {})
        self.assertEqual(self.client.post("/tasks/original-dataset-1/dataset/read", json=self.body,
            headers={"Authorization": "Bearer foreign"}).status_code, 401)

    def test_unknown_backend_refuses_without_substitute_dispatch_or_false_completion(self):
        effects = []
        with patch.object(worker, "prepare_training_dataset", lambda *_a, **_k: effects.append(True)):
            record = self.start(); record["future"].result(timeout=3)
        self.assertEqual(record["status"], "failed"); self.assertEqual(effects, [])
        self.assertFalse(self.operation().json()["settled"])
        self.assertEqual(list(self.output.iterdir()), [])

    def test_selected_request_detaches_payload_and_metadata_before_queued_execution(self):
        release = Event(); blocker = self.executor.submit(lambda: release.wait(5))
        incoming = worker.StartPythonRuntimeTaskRequest.model_validate(copy.deepcopy(self.request))
        try:
            worker._start_async_task(incoming)
            incoming.payload["sourceInputs"][0]["localPath"] = "foreign-path-must-not-be-read"
            incoming.metadata["workspaceId"] = "workspace.foreign"
        finally:
            release.set(); blocker.result(timeout=3)
        record = worker.TASK_REGISTRY["original-dataset-1"]; self.finish(record)
        result = self.operation("read").json()
        self.assertEqual(result["metadata"]["workspaceId"], "workspace.1")
        self.assertEqual(result["data"]["summary"]["datasetRowCount"], 2)
        self.assertTrue(self.operation().json()["settled"])

    def test_unselected_default_dataset_contract_remains_available(self):
        request = copy.deepcopy(self.request); request.pop("originalCompletion")
        response = self.client.post("/tasks/start", json=request)
        self.assertEqual(response.status_code, 200)
        record = worker.TASK_REGISTRY["original-dataset-1"]; self.finish(record)
        self.assertNotIn("_originalDatasetOwner", record)
        self.assertEqual(self.client.get("/tasks/original-dataset-1").json()["data"]["summary"]["datasetRowCount"], 2)
        self.assertEqual(self.operation().status_code, 409)
        # Discovery advertises the fixed channel; omission of originalCompletion
        # still selects the unchanged generic task and grants no original owner.
        self.assertIn(original.CAPABILITY, worker.capabilities().capabilities)


if __name__ == "__main__":
    unittest.main()
