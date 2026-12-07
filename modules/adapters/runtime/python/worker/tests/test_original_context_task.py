"""Actual executor/ASGI Context ownership with synthetic synchronous producers."""
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import ExitStack
import copy
import json
from threading import Event
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from .. import app as worker
from ..tasks import original_context_task as original
from ..tasks import context_resource_completion as resources

TOKEN = "22222222-2222-4222-8222-222222222222"
AUTH = "synthetic-original-context-auth"


class OriginalContextTaskTests(unittest.TestCase):
    def setUp(self):
        self.stack, self.executor = ExitStack(), ThreadPoolExecutor(max_workers=1)
        self.stack.enter_context(patch.object(worker, "RUNTIME_AUTH_TOKEN", AUTH))
        self.stack.enter_context(patch.object(worker, "TASK_REGISTRY", {}))
        self.stack.enter_context(patch.object(worker, "TASK_EXECUTOR", self.executor))
        self.stack.enter_context(patch.object(worker, "MODEL_UNLOAD_IN_PROGRESS", False))
        self.client = self.stack.enter_context(TestClient(worker.app, headers={"Authorization": "Bearer " + AUTH}))
        self.selection = {"version": original.VERSION, "token": TOKEN, "runtimeId": worker.RUNTIME_ID,
            "workerStartedAt": worker.WORKER_STARTED_AT, "taskType": "generate-context-artifact", "operation": "generate"}
        self.request = {"requestId": "original-context-1", "taskType": "generate-context-artifact",
            "metadata": {"workspaceId": "workspace.1"}, "originalCompletion": self.selection,
            "payload": {"workspaceId": "workspace.1", "kind": "markdown-context-pack", "name": "Synthetic Context",
                "sources": [], "manualEntries": [{"id": "entry", "title": "Synthetic", "content": "Synthetic data only.", "digest": "sha256:" + "a" * 64}],
                "chunking": {"strategy": "fixed-length", "chunkCharacters": 128, "overlapCharacters": 0},
                "contextPack": {"inputMode": "manual", "method": "none"},
                "runtime": {"runtimeWorkingDirectory": "synthetic-not-accessed"}}}
        self.body = {**self.selection, "requestId": self.request["requestId"], "workspaceId": "workspace.1", "release": False}
        self.addCleanup(self.close)

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True)
        self.stack.close()

    def producer(self, action=lambda _payload, _kwargs: {"synthetic": "complete"}):
        self.stack.enter_context(patch.object(worker, "generate_context_artifact", side_effect=lambda payload, **kwargs: action(payload, kwargs)))

    def start(self):
        response = self.client.post("/tasks/start", json=self.request)
        self.assertEqual(response.status_code, 200, response.text)
        return worker.TASK_REGISTRY[self.request["requestId"]]

    def operation(self, operation="completion", body=None):
        return self.client.post("/tasks/original-context-1/context/" + operation, json=body or self.body)

    def test_actual_original_future_required_after_scope_and_terminal_status(self):
        body_done, release = Event(), Event()
        submit = self.executor.submit
        def held(fn):
            def job():
                fn(); body_done.set(); self.assertTrue(release.wait(5))
            return submit(job)
        self.producer()
        self.stack.enter_context(patch.object(self.executor, "submit", side_effect=held))
        record = self.start()
        try:
            self.assertTrue(body_done.wait(3))
            self.assertEqual(record["status"], "succeeded")
            self.assertFalse(self.operation().json()["settled"])
        finally:
            release.set(); record["future"].result(timeout=3)
        self.assertTrue(self.operation().json()["settled"])
        self.assertTrue(self.operation(body={**self.body, "release": True}).json()["released"])

    def test_unknown_original_resource_cannot_gain_proof_from_done_or_success(self):
        def unknown(_payload, _kwargs):
            resources.context_model_resource()
            return {"synthetic": "complete"}
        self.producer(unknown)
        record = self.start(); record["future"].result(timeout=3)
        self.assertEqual(record["status"], "succeeded")
        self.assertFalse(self.operation().json()["settled"])
        self.assertFalse(self.operation(body={**self.body, "release": True}).json()["released"])

    def test_artifact_operation_read_and_query_use_their_exact_original_suboperation(self):
        for operation in ("inspect-source", "inspect-artifact", "query"):
            with self.subTest(operation=operation):
                selection = {**self.selection, "taskType": "context-artifact-operation", "operation": operation}
                request = {**self.request, "taskType": selection["taskType"], "originalCompletion": selection,
                    "payload": {"workspaceId": "workspace.1", "operation": operation, "artifactId": "artifact.synthetic",
                        "localPath": "synthetic-no-access.zip", "mediaType": "application/vnd.ai-system-builder.rag-database+lancedb+zip",
                        "digest": "sha256:" + "a" * 64, "sizeBytes": 1, "runtime": {"runtimeWorkingDirectory": "synthetic-no-access"}}}
                with patch.object(worker, "operate_on_context_artifact", return_value={"operation": operation, "synthetic": True}):
                    response = self.client.post("/tasks/start", json=request)
                    if response.status_code == 200:
                        worker.TASK_REGISTRY["original-context-1"]["future"].result(timeout=3)
                self.assertEqual(response.status_code, 200, response.text)
                record = worker.TASK_REGISTRY["original-context-1"]
                body = {**self.body, **selection}
                self.assertEqual(self.operation("read", body).json()["data"]["operation"], operation)
                self.assertTrue(self.operation(body=body).json()["settled"])
                self.assertEqual(self.operation(body={**body, "operation": "generate"}).status_code, 409)
                self.assertTrue(self.operation(body={**body, "release": True}).json()["released"])
                with worker.TASK_REGISTRY_LOCK:
                    worker._prune_terminal_tasks_locked()
                # A released original hold may remain under the ordinary TTL.
                worker.TASK_REGISTRY.pop("original-context-1", None)

    def test_actual_queued_cancellation_is_no_entry_proof(self):
        release = Event()
        blocker = self.executor.submit(lambda: release.wait(5))
        self.producer(lambda *_args: self.fail("Cancelled queued work entered."))
        try:
            record = self.start()
            self.assertTrue(self.operation("cancel").json()["cancelled"])
            self.assertTrue(record["future"].cancelled())
            self.assertTrue(self.operation().json()["settled"])
        finally:
            release.set(); blocker.result(timeout=3)

    def test_running_cancel_is_cooperative_and_never_physical_proof(self):
        entered, release = Event(), Event()
        def running(_payload, kwargs):
            entered.set(); self.assertTrue(release.wait(5)); kwargs["cancellation_check"]()
        self.producer(running)
        record = self.start()
        try:
            self.assertTrue(entered.wait(3))
            self.assertFalse(self.operation("cancel").json()["cancelled"])
            self.assertTrue(record["cancellationRequested"])
            self.assertFalse(self.operation().json()["settled"])
        finally:
            release.set(); record["future"].result(timeout=3)
        self.assertEqual(record["status"], "cancelled")
        self.assertTrue(self.operation().json()["settled"])

    def test_fixed_metadata_denies_foreign_family_type_operation_workspace_and_incarnation(self):
        self.producer(); record = self.start(); record["future"].result(timeout=3)
        for key, value in [("token", "33333333-3333-4333-8333-333333333333"), ("version", "original-conversation-completion-v1"),
            ("taskType", "context-artifact-operation"), ("operation", "query"), ("workspaceId", "workspace.2"),
            ("runtimeId", "foreign"), ("workerStartedAt", "2026-01-01T00:00:00.000Z"), ("requestId", "foreign")]:
            for operation in ("read", "cancel", "completion"):
                with self.subTest(key=key, operation=operation):
                    self.assertEqual(self.operation(operation, {**self.body, key: value}).status_code, 409)
        self.assertEqual(self.client.post("/tasks/original-context-1/conversation/completion", json=self.body).status_code, 409)
        self.assertEqual(self.client.get("/tasks/original-context-1").status_code, 409)
        self.assertEqual(self.client.post("/tasks/original-context-1/cancel").status_code, 409)
        self.assertEqual(self.operation("read", {**self.body, "release": True}).status_code, 409)

    def test_malformed_duplicate_extra_and_oversized_bodies_fail_closed(self):
        self.producer(); record = self.start(); record["future"].result(timeout=3)
        valid = json.dumps(self.body)
        for raw in (valid[:-1] + ',"release":false}', json.dumps({**self.body, "extra": True}),
                    json.dumps({**self.body, "release": "false"}), "{" + " " * 4096 + "}", "[]", "{"):
            response = self.client.post("/tasks/original-context-1/context/completion", content=raw)
            self.assertEqual(response.status_code, 409)
        self.assertEqual(self.operation("invented").status_code, 404)
        self.assertEqual(self.client.post("/tasks/original-context-1/context/completion", json=self.body,
            headers={"Authorization": "Bearer foreign"}).status_code, 401)

    def test_start_requires_exact_type_operation_workspace_and_runtime(self):
        self.producer(lambda *_args: self.fail("Invalid selection started effects."))
        for key, value in [("version", "original-conversation-completion-v1"), ("taskType", "context-artifact-operation"),
            ("operation", "query"), ("runtimeId", "foreign")]:
            request = copy.deepcopy(self.request); request["originalCompletion"][key] = value
            self.assertEqual(self.client.post("/tasks/start", json=request).status_code, 400)
        request = copy.deepcopy(self.request); request["payload"]["workspaceId"] = "workspace.2"
        self.assertEqual(self.client.post("/tasks/start", json=request).status_code, 400)
        self.assertEqual(worker.TASK_REGISTRY, {})

    def test_late_original_progress_and_cancel_never_touch_replaced_row(self):
        entered, release = Event(), Event()
        callbacks = {}
        def body(_payload, kwargs):
            callbacks.update(kwargs); entered.set(); self.assertTrue(release.wait(5))
        self.producer(body)
        record = self.start(); future = record["future"]
        try:
            self.assertTrue(entered.wait(3))
            foreign = {"status": "running", "progress": {"owned": "foreign"}, "cancellationRequested": False}
            worker.TASK_REGISTRY["original-context-1"] = foreign
            with self.assertRaises(worker.ContextGenerationCancellationRequested):
                callbacks["on_progress"]({"processedChunkCount": 1})
            with self.assertRaises(worker.ContextGenerationCancellationRequested):
                callbacks["cancellation_check"]()
            worker._update_task("original-context-1", progress={"legacy": "owned"})
            self.assertEqual(foreign["progress"], {"legacy": "owned"})
            self.assertFalse(foreign["cancellationRequested"])
        finally:
            release.set(); future.result(timeout=3)

    def test_generic_legacy_progress_cannot_write_private_context_successor(self):
        self.producer(); record = self.start(); record["future"].result(timeout=3)
        before = record["progress"]
        worker._update_task("original-context-1", progress={"legacy": "foreign"})
        self.assertIs(record["progress"], before)
        with worker.TASK_REGISTRY_LOCK:
            worker._prune_terminal_tasks_locked()
        self.assertIs(worker.TASK_REGISTRY["original-context-1"], record)

    def test_replaced_future_before_or_after_await_cannot_release_or_cancel(self):
        self.producer(); record = self.start(); actual = record["future"]; actual.result(timeout=3)
        owner = record["_originalContextOwner"]; foreign = Future()
        record["future"] = foreign
        self.assertEqual(self.operation("cancel").status_code, 409)
        self.assertFalse(foreign.cancelled())
        record["future"] = actual
        original_completion = owner.completion
        def changed(incoming):
            result = original_completion(incoming); record["future"] = foreign; return result
        with patch.object(owner, "completion", side_effect=changed):
            self.assertEqual(self.operation(body={**self.body, "release": True}).status_code, 409)
        self.assertTrue(owner.retains_record)

    def test_callback_registration_uncertainty_is_sticky(self):
        selection = original.ContextCompletionSelection.model_validate(self.selection)
        owner = original.OriginalContextTask("original-context-1", "workspace.1", selection)
        future = Future()
        with patch.object(Future, "add_done_callback", side_effect=RuntimeError("synthetic")):
            with self.assertRaises(worker.ConversationCompletionError):
                owner.bind_original_future(future)
        owner.enter(); owner.backend_finished(True); future.set_result(None)
        self.assertFalse(owner.settled)


if __name__ == "__main__":
    unittest.main()
