"""Fixed ordinary-download invocation and its synchronous backend frame."""
from contextlib import contextmanager
from contextvars import ContextVar
import json
from threading import Thread

from pydantic import Field, StrictBool

from .original_conversation_task import (
    BODY_LIMIT, ConversationCompletionError, ConversationCompletionSelection,
    OriginalConversationTask, _unique,
)

CAPABILITY = "ensure-model-download.original-completion-v1"
VERSION = "original-model-download-completion-v1"
_CURRENT = ContextVar("original_model_download_frame", default=None)
_THREAD_START = Thread.start
_THREAD_ALIVE = Thread.is_alive
_THREAD_IDENT = Thread.ident.fget


class ModelDownloadCompletionError(ConversationCompletionError):
    pass


class ModelDownloadCompletionSelection(ConversationCompletionSelection):
    version: str = Field(pattern=r"^original-model-download-completion-v1$")


class ModelDownloadCompletionRequest(ModelDownloadCompletionSelection):
    requestId: str = Field(pattern=r"^[A-Za-z0-9._:-]{1,128}$")
    workspaceId: str = Field(min_length=1, max_length=128)
    release: StrictBool


async def read_request(request):
    try:
        size = request.headers.get("content-length")
        if size is not None and (not size.isdigit() or len(size) > 10 or int(size) > BODY_LIMIT):
            raise ModelDownloadCompletionError()
        body = bytearray()
        async for chunk in request.stream():
            if len(chunk) > BODY_LIMIT - len(body):
                raise ModelDownloadCompletionError()
            body.extend(chunk)
        return ModelDownloadCompletionRequest.model_validate(json.loads(body.decode("utf-8"), object_pairs_hook=_unique))
    except Exception:
        raise ModelDownloadCompletionError() from None


class OriginalModelDownloadTask(OriginalConversationTask):
    def __init__(self, request_id, workspace_id, selection, record):
        if type(selection) is not ModelDownloadCompletionSelection or type(record) is not dict:
            raise ModelDownloadCompletionError()
        super().__init__(request_id, workspace_id, selection)
        self._record = record
        self._resources = None

    def owns_record(self, record):
        return record is self._record

    def bind_resources(self, resources):
        if type(resources) is not _DownloadFrame or self._resources is not None:
            raise ModelDownloadCompletionError()
        self._resources = resources

    @property
    def settled(self):
        # Native thread observation occurs outside owner and registry locks.
        resources = self._resources
        if resources is not None and resources.confirmed:
            self.backend_finished(True)
        return super().settled


class _Monitor:
    def __init__(self, scope, thread):
        self.scope, self.thread, self.state, self.ident = scope, thread, "reserved", None

    def current(self):
        return (type(self.thread) is Thread and Thread.start is _THREAD_START and
                Thread.is_alive is _THREAD_ALIVE and Thread.ident.fget is _THREAD_IDENT and
                "start" not in vars(self.thread) and "is_alive" not in vars(self.thread))

    def start(self):
        scope = self.scope
        if scope.sealed or scope.returned or self.state != "reserved":
            raise ModelDownloadCompletionError()
        self.state = "issuing"
        try:
            if not self.current() or _THREAD_IDENT(self.thread) is not None or _THREAD_ALIVE(self.thread):
                raise ModelDownloadCompletionError()
            if _THREAD_START(self.thread) is not None:
                raise ModelDownloadCompletionError()
            self.ident = _THREAD_IDENT(self.thread)
            if type(self.ident) is not int or not self.current():
                raise ModelDownloadCompletionError()
            self.state = "started"
        except BaseException:
            self.state = "unknown"
            scope.unknown = True
            raise

    @property
    def settled(self):
        try:
            return (self.state == "started" and self.current() and
                    _THREAD_IDENT(self.thread) == self.ident and _THREAD_ALIVE(self.thread) is False)
        except Exception:
            return False


class _DownloadFrame:
    def __init__(self, backend):
        self.backend = backend
        self.entered = self.returned = self.unknown = self.sealed = False
        self.monitors = []

    def seal(self):
        self.sealed = True

    @property
    def confirmed(self):
        return (self.sealed and self.entered and self.returned and not self.unknown and
                all(monitor.settled for monitor in self.monitors))


def register_model_download_monitor(thread):
    scope = _CURRENT.get()
    if scope is None:
        return None
    if scope.sealed or scope.returned:
        raise ModelDownloadCompletionError()
    if not scope.entered or type(thread) is not Thread or len(scope.monitors) >= 64:
        scope.unknown = True
        raise ModelDownloadCompletionError()
    resource = _Monitor(scope, thread)
    scope.monitors.append(resource)
    return resource


@contextmanager
def model_download_resource_scope(backend):
    scope = _DownloadFrame(backend)
    token = _CURRENT.set(scope)
    try:
        yield scope
    finally:
        scope.seal()
        _CURRENT.reset(token)


@contextmanager
def model_download_frame(backend):
    scope = _CURRENT.get()
    if scope is None:
        yield False
        return
    if scope.sealed or scope.entered or backend is not scope.backend:
        scope.unknown = True
        raise ModelDownloadCompletionError()
    scope.entered = True
    try:
        yield True
    except BaseException:
        scope.unknown = True
        raise
    else:
        scope.returned = True
