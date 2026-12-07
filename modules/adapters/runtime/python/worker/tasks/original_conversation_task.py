"""Original conversation invocation facts, independent of results and permission."""
from __future__ import annotations

from concurrent.futures import Future
import json
from threading import Lock

from pydantic import BaseModel, ConfigDict, Field, StrictBool

CAPABILITY = "conversation-text-generation.original-completion-v1"
VERSION = "original-conversation-completion-v1"
BODY_LIMIT = 4096


class ConversationCompletionError(Exception):
    pass


class ConversationCompletionSelection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    version: str = Field(pattern=r"^original-conversation-completion-v1$")
    token: str = Field(pattern=r"^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")
    runtimeId: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
    workerStartedAt: str = Field(min_length=20, max_length=48)


class ConversationCompletionRequest(ConversationCompletionSelection):
    requestId: str = Field(pattern=r"^[A-Za-z0-9._:-]{1,128}$")
    workspaceId: str = Field(min_length=1, max_length=128)
    release: StrictBool


def _unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ConversationCompletionError()
        result[key] = value
    return result


async def read_request(request):
    try:
        size = request.headers.get("content-length")
        if size is not None and (not size.isdigit() or len(size) > 10 or int(size) > BODY_LIMIT):
            raise ConversationCompletionError()
        body = bytearray()
        async for chunk in request.stream():
            if len(chunk) > BODY_LIMIT - len(body):
                raise ConversationCompletionError()
            body.extend(chunk)
        return ConversationCompletionRequest.model_validate(json.loads(body.decode("utf-8"), object_pairs_hook=_unique))
    except Exception:
        raise ConversationCompletionError() from None


class OriginalConversationTask:
    def __init__(self, request_id, workspace_id, selection):
        self.request_id, self.workspace_id = request_id, workspace_id
        self.selection = selection
        self._lock = Lock()
        self._future = None
        self._binding = "unbound"
        self._job_done = self._job_cancelled = False
        self._entered = self._backend_done = self._settled = self._released = False

    def enter(self):
        with self._lock:
            if self._entered or self._settled or self._job_cancelled:
                raise ConversationCompletionError()
            self._entered = True

    def backend_finished(self, confirmed):
        with self._lock:
            # Only the original known backend continuation supplies this fact.
            if self._entered and confirmed is True:
                self._backend_done = True

    def issue_unconfirmed(self):
        with self._lock:
            self._binding = "unconfirmed"

    def bind_original_future(self, future):
        if type(future) is not Future:
            self.issue_unconfirmed()
            raise ConversationCompletionError()
        with self._lock:
            if self._binding != "unbound":
                raise ConversationCompletionError()
            self._binding, self._future = "binding", future

        def done(completed):
            if completed is not future or Future.done(future) is not True:
                return
            cancelled = Future.cancelled(future) is True
            with self._lock:
                if self._future is future:
                    self._job_done, self._job_cancelled = True, cancelled
        try:
            # Immediate callbacks must run outside owner and registry locks.
            Future.add_done_callback(future, done)
        except Exception:
            self.issue_unconfirmed()
            raise ConversationCompletionError() from None
        with self._lock:
            self._binding = "bound"

    @property
    def settled(self):
        with self._lock:
            if (self._binding == "bound" and self._job_done and
                    (self._backend_done or self._job_cancelled and not self._entered)):
                self._settled = True
            return self._settled

    @property
    def retains_record(self):
        # Called inside the registry lock; no callbacks, IO or device work.
        return not self._released

    @property
    def original_future(self):
        with self._lock:
            if self._binding != "bound" or type(self._future) is not Future:
                raise ConversationCompletionError()
            return self._future

    def matches(self, incoming):
        return (incoming.requestId == self.request_id and incoming.workspaceId == self.workspace_id and
                all(getattr(incoming, key) == value for key, value in self.selection.model_dump().items()))

    def completion(self, incoming):
        if not self.matches(incoming):
            raise ConversationCompletionError()
        return {**incoming.model_dump(exclude={"release"}), "settled": self.settled, "released": self._released}

    def release(self, incoming):
        with self._lock:
            if incoming.release is not True or not self._settled or not self.matches(incoming):
                raise ConversationCompletionError()
            self._released = True
