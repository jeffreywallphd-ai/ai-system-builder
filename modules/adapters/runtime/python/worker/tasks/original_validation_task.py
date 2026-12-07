"""Fixed validation identity and original synchronous file-resource facts."""
from contextlib import contextmanager
from contextvars import ContextVar
import json

from pydantic import Field, StrictBool

from .original_conversation_task import (
    BODY_LIMIT, ConversationCompletionError, ConversationCompletionSelection,
    OriginalConversationTask, _unique,
)

CAPABILITY = "validate-model.original-completion-v1"
VERSION = "original-validation-completion-v1"
_CURRENT = ContextVar("original_validation_resources", default=None)


class ValidationCompletionError(ConversationCompletionError):
    pass


class ValidationCompletionSelection(ConversationCompletionSelection):
    version: str = Field(pattern=r"^original-validation-completion-v1$")


class ValidationCompletionRequest(ValidationCompletionSelection):
    requestId: str = Field(pattern=r"^[A-Za-z0-9._:-]{1,128}$")
    workspaceId: str = Field(min_length=1, max_length=128)
    release: StrictBool


async def read_request(request):
    try:
        size = request.headers.get("content-length")
        if size is not None and (not size.isdigit() or len(size) > 10 or int(size) > BODY_LIMIT):
            raise ValidationCompletionError()
        body = bytearray()
        async for chunk in request.stream():
            if len(chunk) > BODY_LIMIT - len(body):
                raise ValidationCompletionError()
            body.extend(chunk)
        return ValidationCompletionRequest.model_validate(json.loads(body.decode("utf-8"), object_pairs_hook=_unique))
    except Exception:
        raise ValidationCompletionError() from None


class OriginalValidationTask(OriginalConversationTask):
    def __init__(self, request_id, workspace_id, selection):
        if type(selection) is not ValidationCompletionSelection:
            raise ValidationCompletionError()
        super().__init__(request_id, workspace_id, selection)


class _Resource:
    def __init__(self, scope):
        self._scope = scope
        scope._pending.add(self)

    def finish(self, confirmed):
        scope = self._scope
        if scope._sealed or self not in scope._pending:
            raise ValidationCompletionError()
        scope._unknown = scope._unknown or confirmed is not True
        scope._pending.remove(self)


class _ValidationResources:
    def __init__(self):
        self._pending = set()
        self._entered = self._exited = self._unknown = self._sealed = False
        self.confirmed = False

    def seal(self):
        if not self._sealed:
            self.confirmed = self._entered and self._exited and not self._pending and not self._unknown
            self._sealed = True


@contextmanager
def validation_resource_scope():
    # Used only by the fixed native validation dispatcher, not request JSON.
    scope = _ValidationResources()
    token = _CURRENT.set(scope)
    try:
        yield scope
    finally:
        scope.seal()
        _CURRENT.reset(token)


@contextmanager
def validation_frame():
    scope = _CURRENT.get()
    if scope is None:
        yield
        return
    if scope._sealed or scope._entered:
        scope._unknown = True
        raise ValidationCompletionError()
    scope._entered = True
    try:
        yield
    finally:
        scope._exited = True


def validation_file_resource():
    scope = _CURRENT.get()
    if scope is None:
        return None
    if scope._sealed or not scope._entered or len(scope._pending) >= 64:
        scope._unknown = True
        raise ValidationCompletionError()
    return _Resource(scope)
