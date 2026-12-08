"""Training lifetime primitives; no model, training or resource qualification."""
from concurrent.futures import Future, ThreadPoolExecutor
import json
from threading import Event
import unittest

from pydantic import ValidationError

from ..tasks import original_training_task as original
from ..tasks.original_conversation_task import ConversationCompletionError, ConversationCompletionSelection

SELECTION = {"version": original.VERSION, "taskType": "train-model",
    "token": "55555555-5555-4555-8555-555555555555", "runtimeId": "synthetic-runtime",
    "workerStartedAt": "2026-12-07T00:00:00.000Z"}
BODY = {**SELECTION, "requestId": "training.original-1", "workspaceId": "workspace.synthetic", "release": False}


def fixture():
    record = {"status": "running"}
    owner = original.OriginalTrainingTask(BODY["requestId"], BODY["workspaceId"],
        original.TrainingCompletionSelection.model_validate(SELECTION), record)
    return owner, record, original.TrainingCompletionRequest.model_validate(BODY)


class OriginalTrainingLifetimeTests(unittest.TestCase):
    def test_original_future_and_separate_backend_fact_are_both_required(self):
        owner, record, request = fixture()
        future = Future(); owner.bind_original_future(future); owner.enter()
        record["status"] = "succeeded"; future.set_result({"status": "succeeded", "resourcesClosed": True})
        self.assertFalse(owner.completion(request)["settled"])
        with self.assertRaises(ConversationCompletionError):
            owner.release(request.model_copy(update={"release": True}))
        # Controlled internal fact only: this does not qualify an actual backend.
        owner.backend_finished(True)
        self.assertTrue(owner.completion(request)["settled"])
        self.assertTrue(owner.retains_record)
        owner.release(request.model_copy(update={"release": True}))
        self.assertFalse(owner.retains_record)
        self.assertTrue(owner.completion(request)["settled"])

    def test_backend_fact_cannot_retire_a_still_running_original_future(self):
        owner, _, request = fixture(); entered, finish = Event(), Event()
        def job():
            owner.enter(); owner.backend_finished(True); entered.set()
            if not finish.wait(3):
                raise AssertionError("Controlled Future was not released.")
        with ThreadPoolExecutor(max_workers=1) as executor:
            future = executor.submit(job); owner.bind_original_future(future)
            try:
                self.assertTrue(entered.wait(3)); self.assertFalse(owner.completion(request)["settled"])
            finally:
                finish.set(); future.result(timeout=3)
        self.assertTrue(owner.completion(request)["settled"])

    def test_pre_entry_original_queued_cancellation_is_distinct_from_started_work(self):
        owner, _, request = fixture(); future = Future(); owner.bind_original_future(future)
        self.assertTrue(future.cancel()); self.assertTrue(owner.completion(request)["settled"])
        with self.assertRaises(ConversationCompletionError): owner.enter()
        other, _, other_request = fixture(); running = Future(); other.bind_original_future(running)
        self.assertTrue(running.set_running_or_notify_cancel()); other.enter()
        self.assertFalse(running.cancel()); running.set_result(None)
        self.assertFalse(other.completion(other_request)["settled"])

    def test_truthy_data_and_foreign_future_types_never_supply_completion(self):
        owner, _, request = fixture(); future = Future(); owner.bind_original_future(future); owner.enter(); future.set_result(None)
        for value in (1, "true", {}, {"settled": True}):
            owner.backend_finished(value)
            self.assertFalse(owner.completion(request)["settled"])
        class OtherFuture(Future): pass
        for value in (OtherFuture(), {"done": True}, None):
            other, _, _ = fixture()
            with self.assertRaises(ConversationCompletionError): other.bind_original_future(value)
            self.assertFalse(other.settled)

    def test_one_original_record_and_future_cannot_be_replaced(self):
        owner, record, _ = fixture(); first = Future(); owner.bind_original_future(first)
        self.assertIs(owner.original_future, first)
        self.assertTrue(owner.owns_record(record)); self.assertFalse(owner.owns_record(dict(record)))
        with self.assertRaises(ConversationCompletionError): owner.bind_original_future(Future())
        self.assertFalse(owner.settled)

    def test_scope_nonce_worker_and_purpose_mismatches_cannot_read_or_release(self):
        owner, _, request = fixture(); future = Future(); owner.bind_original_future(future); owner.enter()
        owner.backend_finished(True); future.set_result(None); self.assertTrue(owner.settled)
        for key, value in (("requestId", "foreign"), ("workspaceId", "workspace.other"),
                ("token", "66666666-6666-4666-8666-666666666666"), ("runtimeId", "other-runtime"),
                ("workerStartedAt", "2026-12-06T00:00:00.000Z")):
            incoming = request.model_copy(update={key: value, "release": True})
            with self.assertRaises(ConversationCompletionError): owner.completion(incoming)
            with self.assertRaises(ConversationCompletionError): owner.release(incoming)
        self.assertTrue(owner.retains_record)

    def test_selection_is_a_fixed_training_identity_not_a_generic_or_subclass_value(self):
        base = ConversationCompletionSelection.model_validate({k: v for k, v in SELECTION.items() if k != "taskType"} | {"version": "original-conversation-completion-v1"})
        class OtherSelection(original.TrainingCompletionSelection): pass
        class OtherRecord(dict): pass
        for selection, record in ((base, {}), (OtherSelection.model_validate(SELECTION), {}),
                (original.TrainingCompletionSelection.model_validate(SELECTION), OtherRecord())):
            with self.assertRaises(original.TrainingCompletionError): original.OriginalTrainingTask("id", "workspace", selection, record)
        for value in ("conversation-text-generation", "generate-context-artifact", "ensure-model-download"):
            with self.assertRaises(ValidationError): original.TrainingCompletionSelection.model_validate({**SELECTION, "taskType": value})

    def test_invalid_training_payload_never_queues_original_work(self):
        from .. import app as worker
        request = worker.StartPythonRuntimeTaskRequest.model_validate({"requestId": BODY["requestId"],
            "taskType": "train-model", "metadata": {"workspaceId": BODY["workspaceId"]},
            "payload": {}, "originalCompletion": SELECTION})
        before = dict(worker.TASK_REGISTRY)
        with self.assertRaises(ConversationCompletionError):
            worker._start_async_task(request)
        self.assertEqual(worker.TASK_REGISTRY, before)


class Request:
    def __init__(self, chunks, length=None):
        self.headers = {} if length is None else {"content-length": length}
        self.chunks, self.reads = chunks, 0
    async def stream(self):
        for chunk in self.chunks:
            self.reads += 1; yield chunk


class OriginalTrainingRequestTests(unittest.IsolatedAsyncioTestCase):
    async def test_bounded_split_stream_preserves_the_exact_selection(self):
        body = json.dumps(BODY).encode(); request = Request([body[:10], body[10:]], str(len(body)))
        parsed = await original.read_request(request)
        self.assertEqual(parsed.model_dump(), BODY); self.assertEqual(request.reads, 2)

    async def test_caller_flags_duplicate_fields_wrong_purpose_and_nonboolean_release_are_denied(self):
        invalid = [json.dumps({**BODY, key: True}).encode() for key in ("settled", "backendFinished", "resourcesClosed", "approved")]
        invalid += [json.dumps({**BODY, "release": value}).encode() for value in (0, 1, "true", None)]
        invalid += [json.dumps({**BODY, "taskType": "ensure-model-download"}).encode(),
            json.dumps(BODY).replace('"release": false', '"release": false, "release": true').encode(), b"\xff", b"[]"]
        for body in invalid:
            with self.subTest(body=body[:40]):
                with self.assertRaises(original.TrainingCompletionError): await original.read_request(Request([body]))

    async def test_declared_and_actual_limits_fail_without_unbounded_reads(self):
        for length in (str(original.BODY_LIMIT + 1), "-1", "invalid", "9" * 11):
            request = Request([b"{}"], length)
            with self.assertRaises(original.TrainingCompletionError): await original.read_request(request)
            self.assertEqual(request.reads, 0)
        request = Request([b"x" * original.BODY_LIMIT, b"x", b"never-read"])
        with self.assertRaises(original.TrainingCompletionError): await original.read_request(request)
        self.assertEqual(request.reads, 2)


if __name__ == "__main__": unittest.main()
