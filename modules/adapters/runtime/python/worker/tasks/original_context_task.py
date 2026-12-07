"""Original Context lifetime: fixed purpose, original Future and resource facts."""
from __future__ import annotations

import json
from typing import Literal

from pydantic import Field, StrictBool

from .original_conversation_task import (
    BODY_LIMIT, ConversationCompletionError, ConversationCompletionSelection,
    OriginalConversationTask, _unique,
)

CAPABILITY = "context.original-completion-v1"
VERSION = "original-context-completion-v1"


class ContextCompletionError(ConversationCompletionError):
    pass


class ContextCompletionSelection(ConversationCompletionSelection):
    version: str = Field(pattern=r"^original-context-completion-v1$")
    taskType: Literal["generate-context-artifact", "context-artifact-operation"]
    operation: Literal["generate", "inspect-source", "inspect-artifact", "query"]


class ContextCompletionRequest(ContextCompletionSelection):
    requestId: str = Field(pattern=r"^[A-Za-z0-9._:-]{1,128}$")
    workspaceId: str = Field(min_length=1, max_length=128)
    release: StrictBool


async def read_request(request):
    try:
        size = request.headers.get("content-length")
        if size is not None and (not size.isdigit() or len(size) > 10 or int(size) > BODY_LIMIT):
            raise ContextCompletionError()
        body = bytearray()
        async for chunk in request.stream():
            if len(chunk) > BODY_LIMIT - len(body):
                raise ContextCompletionError()
            body.extend(chunk)
        return ContextCompletionRequest.model_validate(json.loads(body.decode("utf-8"), object_pairs_hook=_unique))
    except Exception:
        raise ContextCompletionError() from None


class OriginalContextTask(OriginalConversationTask):
    """Reuse exact Future mechanics; retain a distinct Context identity type.

    Selection includes exact task/suboperation in addition to the original token,
    workspace and incarnation. The inherited lifetime grants no file/result or
    retry authority. A sealed resource bool alone is never job completion.
    """
    def __init__(self, request_id, workspace_id, selection):
        if type(selection) is not ContextCompletionSelection:
            raise ContextCompletionError()
        super().__init__(request_id, workspace_id, selection)
