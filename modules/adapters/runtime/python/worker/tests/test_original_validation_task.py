"""Actual validation job/channel tests; generated metadata, no model execution."""
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import ExitStack
import copy
import json
from pathlib import Path
import struct
import tempfile
from threading import Event
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from .. import app as worker
from ..tasks import original_validation_task as original
from ..tasks import model_validation as validation

AUTH = "synthetic-original-validation-auth"
TOKEN = "33333333-3333-4333-8333-333333333333"


class OriginalValidationTaskTests(unittest.TestCase):
    def setUp(self):
        self.stack, self.executor = ExitStack(), ThreadPoolExecutor(max_workers=1)
        self.addCleanup(self.close)
        for name, value in (("RUNTIME_AUTH_TOKEN", AUTH), ("TASK_REGISTRY", {}),
                ("TASK_EXECUTOR", self.executor), ("MODEL_UNLOAD_IN_PROGRESS", False)):
            self.stack.enter_context(patch.object(worker, name, value))
        self.directory = self.stack.enter_context(tempfile.TemporaryDirectory())
        self.path = Path(self.directory)
        header = json.dumps({"layer.weight": {"dtype": "F32", "shape": [2], "data_offsets": [0, 8]}}).encode()
        header += b" " * ((-len(header)) % 8)
        (self.path / "model.safetensors").write_bytes(struct.pack("<Q", len(header)) + header + struct.pack("<ff", 1, 2))
        for name in ("config.json", "tokenizer.json"):
            (self.path / name).write_text("{}", encoding="utf-8")
        self.client = self.stack.enter_context(TestClient(worker.app, headers={"Authorization": "Bearer " + AUTH}))
        self.selection = {"version": original.VERSION, "token": TOKEN, "runtimeId": worker.RUNTIME_ID,
            "workerStartedAt": worker.WORKER_STARTED_AT}
        self.request = {"requestId": "original-validation:1", "taskType": "validate-model",
            "metadata": {"workspaceId": "workspace.1"}, "originalCompletion": self.selection,
            "payload": {"modelRecordId": "model.1", "modelPath": str(self.path), "validationStrictness": "publish"}}
        self.body = {**self.selection, "requestId": self.request["requestId"], "workspaceId": "workspace.1", "release": False}

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True)
        self.stack.close()

    def start(self):
        response = self.client.post("/tasks/start", json=self.request)
        self.assertEqual(response.status_code, 200, response.text)
        return worker.TASK_REGISTRY[self.request["requestId"]]

    def operation(self, operation="completion", body=None):
        return self.client.post("/tasks/original-validation:1/validation/" + operation,
            json=self.body if body is None else body)

    def test_real_metadata_reports_and_original_future_settle_before_release(self):
        record = self.start(); record["future"].result(timeout=5)
        self.assertEqual(record["status"], "succeeded")
        self.assertEqual(self.operation("read").json()["data"]["status"], "valid")
        self.assertTrue(self.operation().json()["settled"])
        self.assertTrue(record["_originalValidationOwner"].retains_record)
        self.assertTrue(self.operation(body={**self.body, "release": True}).json()["released"])
        self.assertTrue(self.operation(body={**self.body, "release": True}).json()["released"])
        self.assertFalse(record["_originalValidationOwner"].retains_record)
        # A retained mapping would prevent removal on Windows.
        (self.path / "model.safetensors").unlink()

    def test_terminal_status_and_finished_validator_do_not_replace_original_future(self):
        done, release = Event(), Event()
        self.addCleanup(release.set)
        submit = self.executor.submit
        def held(fn):
            def job():
                fn(); done.set(); self.assertTrue(release.wait(5))
            return submit(job)
        with patch.object(self.executor, "submit", side_effect=held):
            record = self.start()
        try:
            self.assertTrue(done.wait(3)); self.assertEqual(record["status"], "succeeded")
            self.assertFalse(self.operation().json()["settled"])
            self.assertFalse(self.operation(body={**self.body, "release": True}).json()["released"])
        finally:
            release.set(); record["future"].result(timeout=5)
        self.assertTrue(self.operation().json()["settled"])

    def test_held_actual_report_io_cannot_be_settled_by_status_or_cancel(self):
        entered, release = Event(), Event(); self.addCleanup(release.set)
        actual = validation._write_validation_text
        def held(path, value):
            entered.set(); self.assertTrue(release.wait(5)); return actual(path, value)
        with patch.object(validation, "_write_validation_text", side_effect=held):
            record = self.start()
            try:
                self.assertTrue(entered.wait(3)); record["status"] = "succeeded"
                self.assertFalse(self.operation().json()["settled"])
                self.assertFalse(self.operation("cancel").json()["cancelled"])
                self.assertFalse(self.operation().json()["settled"])
            finally:
                release.set(); record["future"].result(timeout=5)
        self.assertTrue(self.operation().json()["settled"])

    def test_exact_queued_cancellation_proves_no_validator_entry(self):
        release = Event(); self.addCleanup(release.set)
        first = self.executor.submit(lambda: release.wait(5))
        try:
            record = self.start()
            self.assertTrue(self.operation("cancel").json()["cancelled"])
            self.assertTrue(record["future"].cancelled())
            self.assertTrue(self.operation().json()["settled"])
            self.assertFalse((self.path / "model_validation_diff.json").exists())
        finally:
            release.set(); first.result(timeout=5)

    def test_unknown_producer_or_unsupported_reader_does_not_gain_proof_from_success(self):
        import safetensors
        for mode in ("bypassed-validator", "unsupported-reader"):
            with self.subTest(mode=mode):
                worker.TASK_REGISTRY.clear()
                context = (patch.object(worker, "validate_model_output", return_value={"status": "valid"})
                    if mode == "bypassed-validator" else patch.object(safetensors, "__version__", "unsupported"))
                with context:
                    record = self.start(); record["future"].result(timeout=5)
                self.assertEqual(record["status"], "succeeded")
                self.assertFalse(self.operation().json()["settled"])
                self.assertFalse(self.operation(body={**self.body, "release": True}).json()["released"])

    def test_unknown_open_and_close_do_not_disclose_errors_or_release_custody(self):
        for mode in ("open", "close"):
            with self.subTest(mode=mode):
                worker.TASK_REGISTRY.clear()
                class Reader:
                    def __enter__(self): return self
                    def keys(self): return []
                    def __exit__(self, *args): raise RuntimeError("PRIVATE_CLOSE_ERROR")
                def factory(*args, **kwargs):
                    if mode == "open": raise RuntimeError("PRIVATE_OPEN_ERROR")
                    return Reader()
                with patch.object(validation, "_safe_open_module", return_value=factory):
                    record = self.start(); record["future"].result(timeout=5)
                self.assertEqual(record["status"], "succeeded")
                self.assertFalse(self.operation().json()["settled"])
                self.assertNotIn("PRIVATE_", self.operation("read").text)
                self.assertTrue(record["_originalValidationOwner"].retains_record)

    def test_wrong_binding_purpose_or_release_shape_is_refused(self):
        record = self.start(); record["future"].result(timeout=5)
        for field, value in (("token", "44444444-4444-4444-8444-444444444444"),
                ("workspaceId", "workspace.2"), ("runtimeId", "other-runtime"),
                ("workerStartedAt", "2026-01-01T00:00:00+00:00"), ("requestId", "different"),
                ("version", "original-conversation-completion-v1"), ("release", 1)):
            with self.subTest(field=field):
                self.assertEqual(self.operation(body={**self.body, field: value}).status_code, 409)
        self.assertEqual(self.operation("read", {**self.body, "release": True}).status_code, 409)
        self.assertEqual(self.operation("adopt").status_code, 404)
        self.assertTrue(record["_originalValidationOwner"].retains_record)

    def test_launch_authentication_is_required_for_original_operations(self):
        record = self.start(); record["future"].result(timeout=5)
        response = self.client.post("/tasks/original-validation:1/validation/completion",
            json=self.body, headers={"Authorization": "Bearer wrong-synthetic-token"})
        self.assertEqual(response.status_code, 401)
        self.assertNotIn(TOKEN, response.text)
        self.assertTrue(record["_originalValidationOwner"].retains_record)

    def test_real_corrupt_reader_keeps_structural_failure_and_unconfirmed_custody(self):
        (self.path / "model.safetensors").write_bytes(b"synthetic truncated header")
        record = self.start(); record["future"].result(timeout=5)
        data = self.operation("read").json()["data"]
        self.assertEqual(data["status"], "invalid")
        self.assertFalse(data["tensorChecksCompleted"])
        self.assertNotIn(str(self.path), json.dumps(data["errors"]))
        self.assertFalse(self.operation().json()["settled"])
        self.assertTrue(record["_originalValidationOwner"].retains_record)

    def test_duplicate_oversized_or_unknown_completion_fields_are_refused(self):
        record = self.start(); record["future"].result(timeout=5)
        url = "/tasks/original-validation:1/validation/completion"
        for raw in (json.dumps(self.body)[:-1] + ',"release":false}',
                json.dumps({**self.body, "extra": "x"}), " " * 4097,
                json.dumps({**self.body, "token": "x" * 5000})):
            self.assertEqual(self.client.post(url, content=raw, headers={"Content-Type": "application/json"}).status_code, 409)
        self.assertTrue(record["_originalValidationOwner"].retains_record)

    def test_generic_status_cancel_update_and_duplicate_start_cannot_adopt(self):
        record = self.start(); record["future"].result(timeout=5)
        self.assertEqual(self.client.get("/tasks/original-validation:1").status_code, 409)
        self.assertEqual(self.client.post("/tasks/original-validation:1/cancel").status_code, 409)
        worker._update_task(self.request["requestId"], data={"foreign": True})
        self.assertNotIn("foreign", self.operation("read").json()["data"])
        with self.assertRaises(RuntimeError):
            worker._start_async_task(worker.StartPythonRuntimeTaskRequest.model_validate(self.request))
        with patch.object(worker, "TASK_MAX_RETAINED", 0):
            with worker.TASK_REGISTRY_LOCK: worker._prune_terminal_tasks_locked()
        self.assertIs(worker.TASK_REGISTRY[self.request["requestId"]], record)

    def test_replacement_future_or_row_and_post_await_changes_are_refused(self):
        record = self.start(); record["future"].result(timeout=5)
        actual, foreign = record["future"], Future()
        record["future"] = foreign
        self.assertEqual(self.operation("cancel").status_code, 409)
        self.assertFalse(foreign.cancelled())
        record["future"] = actual
        owner = record["_originalValidationOwner"]; completion = owner.completion
        def changed(incoming):
            result = completion(incoming); record["future"] = foreign; return result
        with patch.object(owner, "completion", side_effect=changed):
            self.assertEqual(self.operation(body={**self.body, "release": True}).status_code, 409)
        self.assertTrue(owner.retains_record)
        record["future"] = actual
        worker.TASK_REGISTRY[self.request["requestId"]] = {**record, "_originalValidationOwner": object()}
        self.assertEqual(self.operation().status_code, 409)

    def test_bad_start_selection_and_wrong_task_type_are_refused(self):
        for changes in ({"version": "original-context-completion-v1"}, {"extra": True},
                {"runtimeId": "other-runtime"}, {"workerStartedAt": "2026-01-01T00:00:00+00:00"}):
            request = copy.deepcopy(self.request); request["originalCompletion"].update(changes)
            self.assertEqual(self.client.post("/tasks/start", json=request).status_code, 400)
        request = {**self.request, "taskType": "conversation-text-generation"}
        self.assertEqual(self.client.post("/tasks/start", json=request).status_code, 400)
        self.assertFalse(worker.TASK_REGISTRY)

    def test_unknown_submit_or_callback_registration_never_becomes_done(self):
        selection = original.ValidationCompletionSelection.model_validate(self.selection)
        owner = original.OriginalValidationTask(self.request["requestId"], "workspace.1", selection)
        future = Future()
        with patch.object(Future, "add_done_callback", side_effect=RuntimeError("synthetic")):
            with self.assertRaises(worker.ConversationCompletionError): owner.bind_original_future(future)
        owner.enter(); owner.backend_finished(True); future.set_result(None)
        self.assertFalse(owner.settled)
        with patch.object(self.executor, "submit", side_effect=RuntimeError("PRIVATE_SUBMIT_ERROR")):
            self.assertEqual(self.client.post("/tasks/start", json=self.request).status_code, 400)
        record = worker.TASK_REGISTRY[self.request["requestId"]]
        self.assertTrue(record["_originalValidationOwner"].retains_record)
        self.assertEqual(self.operation().status_code, 409)

    def test_legacy_validation_keeps_ordinary_status_without_private_owner(self):
        request = {key: value for key, value in self.request.items() if key != "originalCompletion"}
        self.assertEqual(self.client.post("/tasks/start", json=request).status_code, 200)
        record = worker.TASK_REGISTRY[self.request["requestId"]]; record["future"].result(timeout=5)
        self.assertNotIn("_originalValidationOwner", record)
        self.assertEqual(self.client.get("/tasks/original-validation:1").json()["data"]["status"], "valid")
        self.assertEqual(self.operation().status_code, 409)


if __name__ == "__main__":
    unittest.main()
