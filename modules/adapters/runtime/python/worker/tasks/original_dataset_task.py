"""Unactivated Dataset preparation identity and original invocation lifetime.

The original Dataset resource scope supplies separate conservative facts.
This module does not advertise a capability, start training or infer those facts.
"""
from __future__ import annotations

import json
from typing import Literal

from pydantic import Field, StrictBool

from .original_conversation_task import (
    BODY_LIMIT, ConversationCompletionError, ConversationCompletionSelection,
    OriginalConversationTask, _unique,
)

CAPABILITY = "prepare-training-dataset.original-completion-v1"
VERSION = "original-dataset-completion-v1"


class DatasetCompletionError(ConversationCompletionError):
    pass


class DatasetCompletionSelection(ConversationCompletionSelection):
    version: str = Field(pattern=r"^original-dataset-completion-v1$")
    taskType: Literal["prepare-training-dataset"]


class DatasetCompletionRequest(DatasetCompletionSelection):
    requestId: str = Field(pattern=r"^[A-Za-z0-9._:-]{1,128}$")
    workspaceId: str = Field(min_length=1, max_length=128)
    release: StrictBool


async def read_request(request):
    try:
        size = request.headers.get("content-length")
        if size is not None and (not size.isdigit() or len(size) > 10 or int(size) > BODY_LIMIT):
            raise DatasetCompletionError()
        body = bytearray()
        async for chunk in request.stream():
            if len(chunk) > BODY_LIMIT - len(body):
                raise DatasetCompletionError()
            body.extend(chunk)
        return DatasetCompletionRequest.model_validate(json.loads(body.decode("utf-8"), object_pairs_hook=_unique))
    except Exception:
        raise DatasetCompletionError() from None


class OriginalDatasetTask(OriginalConversationTask):
    """Reuse exact Future/queued-cancel mechanics; result access stays separate.

    Future completion alone is insufficient. The inherited internal backend
    continuation must later receive qualified whole-pipeline resource facts;
    caller JSON, terminal status, device facts alone or result availability
    cannot provide them. Existing normal Dataset recipes remain unchanged.
    """
    def __init__(self, request_id, workspace_id, selection, record):
        if type(selection) is not DatasetCompletionSelection or type(record) is not dict:
            raise DatasetCompletionError()
        super().__init__(request_id, workspace_id, selection)
        self._record = record

    def owns_record(self, record):
        return record is self._record
