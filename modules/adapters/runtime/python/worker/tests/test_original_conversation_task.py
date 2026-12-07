"""Real executor/ASGI ownership; synthetic backends, no model or provider."""
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import ExitStack
import json
import sys
from threading import Event
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from modules.adapters.runtime.python.worker import app as worker
from modules.adapters.runtime.python.worker.models import StartPythonRuntimeTaskRequest
from modules.adapters.runtime.python.worker.tasks import original_conversation_task as original
from modules.adapters.runtime.python.worker.tasks import local_text_generation as generation

TOKEN = "11111111-1111-4111-8111-111111111111"
AUTH = "synthetic-original-conversation-test-auth"


class OriginalConversationTaskTests(unittest.TestCase):
    def setUp(self):
        self.stack = ExitStack(); self.executor = ThreadPoolExecutor(max_workers=1)
        self.stack.enter_context(patch.object(worker, "RUNTIME_AUTH_TOKEN", AUTH))
        self.stack.enter_context(patch.object(worker, "TASK_REGISTRY", {}))
        self.stack.enter_context(patch.object(worker, "TASK_EXECUTOR", self.executor))
        self.stack.enter_context(patch.object(worker, "MODEL_UNLOAD_IN_PROGRESS", False))
        self.client = self.stack.enter_context(TestClient(worker.app, headers={"Authorization": "Bearer " + AUTH}))
        self.selection = {"version": original.VERSION, "token": TOKEN, "runtimeId": worker.RUNTIME_ID,
                          "workerStartedAt": worker.WORKER_STARTED_AT}
        self.request = {"requestId": "original-conversation-1", "taskType": "conversation-text-generation",
                        "payload": {"messages": [{"role": "user", "content": "synthetic"}], "selectedModelId": "fixture/model"},
                        "metadata": {"workspaceId": "workspace.1"}, "originalCompletion": self.selection}
        self.body = {**self.selection, "requestId": self.request["requestId"], "workspaceId": "workspace.1", "release": False}
        self.addCleanup(self.close)

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True); self.stack.close()

    def operation(self, name="completion", body=None):
        return self.client.post("/tasks/original-conversation-1/conversation/" + name, json=body or self.body)

    def fake_generation(self, completion=lambda: True, action=lambda: "synthetic reply", *, resident=True):
        self.stack.enter_context(patch.object(worker, "describe_loaded_generation_models", return_value=[{
            "provider": "transformers", "modelId": "fixture/model", "inferenceMode": "causal", "device": "cpu",
        }] if resident else []))
        self.stack.enter_context(patch.object(worker, "ensure_generation_model_is_available"))
        generator = SimpleNamespace(generate_text=lambda prompt: action())
        def selected(_config, **kwargs):
            setup = kwargs.get("_original_setup")
            if setup is not None:
                setup.resident_return(generator)
            return generator
        self.stack.enter_context(patch.object(worker, "get_or_create_local_text_generator", side_effect=selected))
        self.stack.enter_context(patch.object(worker, "capture_standard_generation_completion", return_value=completion))

    def test_fresh_source_setup_preserves_business_result_without_compute_only_proof(self):
        self.fake_generation(resident=False)
        record = self.start()
        record["future"].result(timeout=3)
        self.assertEqual(record["status"], "succeeded")
        self.assertFalse(self.operation().json()["settled"])
        self.assertEqual(self.client.get("/tasks/original-conversation-1").status_code, 409)

    def test_foreign_future_after_completion_await_cannot_release_original_hold(self):
        self.fake_generation()
        record = self.start()
        record["future"].result(timeout=3)
        owner = record["_originalConversationOwner"]
        actual = owner.completion
        def changed(incoming):
            result = actual(incoming)
            record["future"] = Future()
            return result
        with patch.object(owner, "completion", side_effect=changed):
            reply = self.operation(body={**self.body, "release": True})
        self.assertEqual(reply.status_code, 409)
        self.assertTrue(owner.retains_record)

    def start(self):
        result = self.client.post("/tasks/start", json=self.request)
        self.assertEqual(result.status_code, 200, result.text)
        return worker.TASK_REGISTRY[self.request["requestId"]]

    def test_native_future_remains_required_after_backend_and_terminal_status(self):
        complete, finish = Event(), Event()
        actual_submit = self.executor.submit
        def submit(fn):
            def wrapper():
                fn(); complete.set(); self.assertTrue(finish.wait(5))
            return actual_submit(wrapper)
        self.fake_generation(); self.stack.enter_context(patch.object(self.executor, "submit", side_effect=submit))
        record = self.start()
        try:
            self.assertTrue(complete.wait(3)); self.assertEqual(record["status"], "succeeded")
            self.assertFalse(self.operation().json()["settled"])
            self.assertTrue(worker._task_retains_custody(record))
            self.assertEqual(self.operation("read").json()["data"], {"assistantResponseText": "synthetic reply"})
        finally: finish.set(); record["future"].result(timeout=3)
        self.assertTrue(self.operation().json()["settled"])
        self.assertTrue(worker._task_retains_custody(record))
        self.assertTrue(self.operation(body={**self.body, "release": True}).json()["released"])
        self.assertFalse(worker._task_retains_custody(record))

    def test_original_generation_finally_waits_for_backend_on_success_and_error(self):
        for failed in (False, True):
            with self.subTest(failed=failed):
                entered, finish = Event(), Event()
                def settle(): entered.set(); self.assertTrue(finish.wait(5)); return True
                def action():
                    if failed: raise RuntimeError("PRIVATE-prompt")
                    return "synthetic reply"
                with ExitStack() as isolated:
                    isolated.enter_context(patch.object(worker, "TASK_REGISTRY", {}))
                    self.fake_generation(settle, action); record = self.start()
                    try:
                        self.assertTrue(entered.wait(3)); self.assertFalse(self.operation().json()["settled"])
                        self.assertFalse(self.operation("cancel").json()["cancelled"])
                        self.assertFalse(record["_originalConversationOwner"].settled)
                    finally: finish.set(); record["future"].result(timeout=3)
                    self.assertTrue(self.operation().json()["settled"])
                    self.assertEqual(record["status"], "failed" if failed else "succeeded")

    def test_unknown_setup_or_backend_never_earns_proof_from_done_or_failure(self):
        self.fake_generation(completion=lambda: False); record = self.start(); record["future"].result(timeout=3)
        self.assertEqual(record["status"], "succeeded"); self.assertFalse(self.operation().json()["settled"])
        self.assertTrue(worker._task_retains_custody(record))
        with patch.object(worker, "TASK_REGISTRY", {}), patch.object(worker, "get_or_create_local_text_generator", side_effect=ValueError("PRIVATE")):
            record = self.start(); record["future"].result(timeout=3)
            self.assertEqual(record["status"], "failed"); self.assertFalse(self.operation().json()["settled"])

    def test_exact_queued_cancellation_confirms_no_original_invocation_started(self):
        entered, finish = Event(), Event()
        blocker = self.executor.submit(lambda: (entered.set(), finish.wait(5)))
        self.assertTrue(entered.wait(3)); self.fake_generation(); record = self.start()
        try:
            self.assertFalse(self.operation().json()["settled"])
            self.assertEqual(self.client.post("/tasks/original-conversation-1/cancel").status_code, 409)
            self.assertTrue(self.operation("cancel").json()["cancelled"])
            self.assertTrue(self.operation().json()["settled"])
            self.assertFalse(record["_originalConversationOwner"]._entered)
        finally: finish.set(); blocker.result(timeout=3)

    def test_bound_operations_deny_foreign_tokens_workspace_incarnation_and_auth(self):
        self.fake_generation(); record = self.start(); record["future"].result(timeout=3)
        for name in ("read", "cancel", "completion"):
            for change in ({"token": "22222222-2222-4222-8222-222222222222"}, {"workspaceId": "foreign"},
                           {"runtimeId": "foreign"}, {"workerStartedAt": "2020-01-01T00:00:00.000Z"}, {"requestId": "foreign"}):
                self.assertEqual(self.operation(name, {**self.body, **change}).status_code, 409)
        self.assertEqual(self.client.post("/tasks/original-conversation-1/conversation/completion", json=self.body,
            headers={"Authorization": "Bearer wrong"}).status_code, 401)
        self.assertTrue(record["_originalConversationOwner"].retains_record)

    def test_duplicate_extra_oversize_and_malformed_metadata_are_closed(self):
        self.fake_generation(); record = self.start(); record["future"].result(timeout=3)
        for raw in ('{"token":"PRIVATE","token":"duplicate"}', json.dumps({**self.body, "extra": "PRIVATE"}),
                    json.dumps({**self.body, "release": 1}), "x" * 4097):
            result = self.client.post("/tasks/original-conversation-1/conversation/completion", content=raw)
            self.assertEqual(result.status_code, 409); self.assertNotIn("PRIVATE", result.text)
        for selection in (None, {**self.selection, "extra": "PRIVATE"}, {**self.selection, "token": "PRIVATE"}):
            result = self.client.post("/tasks/start", json={**self.request, "originalCompletion": selection})
            self.assertIn(result.status_code, (400, 422)); self.assertNotIn("PRIVATE", result.text)
        self.assertEqual(len(worker.TASK_REGISTRY), 1)

    def test_late_completion_cannot_release_replacement_record_after_await(self):
        self.fake_generation(); record = self.start(); record["future"].result(timeout=3)
        owner = record["_originalConversationOwner"]; original_completion = owner.completion
        def replace(incoming):
            value = original_completion(incoming)
            worker.TASK_REGISTRY[self.request["requestId"]] = {"status": "running"}
            return value
        with patch.object(owner, "completion", side_effect=replace):
            self.assertEqual(self.operation(body={**self.body, "release": True}).status_code, 409)
        self.assertTrue(owner.retains_record)

    def test_exact_future_and_sticky_registration_uncertainty(self):
        owner = original.OriginalConversationTask("id", "workspace.1", original.ConversationCompletionSelection(**self.selection))
        future = Future(); owner.enter(); owner.backend_finished(True)
        with patch.object(Future, "add_done_callback", side_effect=ValueError("PRIVATE")):
            with self.assertRaises(original.ConversationCompletionError): owner.bind_original_future(future)
        future.set_result(None); self.assertFalse(owner.settled)
        with self.assertRaises(original.ConversationCompletionError): owner.bind_original_future(Future())
        self.assertFalse(owner.settled)

    def test_bound_cancel_never_touches_a_replacement_metadata_future(self):
        entered, finish = Event(), Event()
        self.fake_generation(action=lambda: (entered.set(), finish.wait(5), "Synthetic reply")[-1])
        record = self.start(); actual = record["future"]
        foreign = Future()
        try:
            self.assertTrue(entered.wait(3)); record["future"] = foreign
            self.operation("cancel")
            self.assertFalse(foreign.cancelled(), "A metadata Future is not the original captured job.")
        finally:
            record["future"] = actual; finish.set(); actual.result(timeout=3)


class StandardGenerationCompletionTests(unittest.TestCase):
    def fixture(self, device="cpu", mapping=None, pipeline=False):
        class Device:
            def __init__(self, raw, index=None):
                if isinstance(raw, Device): self.type, self.index = raw.type, raw.index; return
                parts = str(raw).split(":"); self.type = parts[0]; self.index = index if index is not None else int(parts[1]) if len(parts) == 2 else None
        class Tensor:
            def __init__(self, device): self.device = Device(device)
        class Module:
            def __init__(self): self.parameters = []; self.buffers = []
            def modules(self): return iter((self,))
            def named_parameters(self): return iter(self.parameters)
            def named_buffers(self): return iter(self.buffers)
        calls = []
        torch = SimpleNamespace(device=Device, Tensor=Tensor, nn=SimpleNamespace(Module=Module),
                                cuda=SimpleNamespace(synchronize=lambda index: calls.append(index)))
        model = Module(); model.device = Device(device); model.hf_device_map = mapping
        cls = generation.TransformersText2TextGenerator if pipeline else generation.TransformersCausalGenerator
        generator = cls.__new__(cls)
        if pipeline: generator._pipeline = SimpleNamespace(model=model, device=Device(device), _execution_device=Device(device))
        else: generator._model = model
        return generator, model, torch, calls

    def test_original_cpu_and_all_original_sharded_cuda_devices(self):
        for device, mapping, expected, pipeline in [("cpu", None, [], False), ("cuda:0", {"a": 0, "b": "cuda:1", "c": "cpu"}, [0, 1], False),
                                                    ("cuda:2", None, [2], True)]:
            generator, _, torch, calls = self.fixture(device, mapping, pipeline)
            with patch.dict(sys.modules, {"torch": torch}):
                completion = generation.capture_standard_generation_completion(generator)
                self.assertEqual(calls, []); self.assertTrue(completion()); self.assertEqual(calls, expected)

    def test_unknown_disk_meta_ambiguous_and_device_drift_are_not_cpu_fallback(self):
        for device, mapping in [("meta", None), ("mps", None), ("cuda", None), ("cpu", {"a": "disk"}), ("cpu", ["cpu"])]:
            generator, _, torch, calls = self.fixture(device, mapping)
            with patch.dict(sys.modules, {"torch": torch}): self.assertFalse(generation.capture_standard_generation_completion(generator)())
            self.assertEqual(calls, [])
        generator, model, torch, _ = self.fixture("cuda:0")
        with patch.dict(sys.modules, {"torch": torch}):
            completion = generation.capture_standard_generation_completion(generator)
            model.device = torch.device("cuda:1"); self.assertFalse(completion())
            self.assertFalse(generation.capture_standard_generation_completion(SimpleNamespace())())

    def test_sync_error_or_model_replacement_keeps_unknown(self):
        generator, _, torch, _ = self.fixture("cuda:0")
        with patch.dict(sys.modules, {"torch": torch}):
            completion = generation.capture_standard_generation_completion(generator)
            torch.cuda.synchronize = lambda index: (_ for _ in ()).throw(RuntimeError("PRIVATE"))
            self.assertFalse(completion())
            generator._model = SimpleNamespace(device=torch.device("cpu"), hf_device_map=None)
            self.assertFalse(completion())

    def test_unmapped_tensor_or_unknown_execution_hook_cannot_supply_cpu_only_proof(self):
        for mode in ("tensor", "hook"):
            generator, model, torch, calls = self.fixture("cpu")
            tensor = torch.Tensor("cuda:1")
            if mode == "tensor": model.parameters = [("extra", tensor)]
            if mode == "hook": model._hf_hook = SimpleNamespace(execution_device="cuda:1")
            with patch.dict(sys.modules, {"torch": torch}):
                confirmed = generation.capture_standard_generation_completion(generator)()
            self.assertFalse(confirmed and calls == [], "Actual CUDA work was mistaken for synchronous CPU closure.")


if __name__ == "__main__": unittest.main()
