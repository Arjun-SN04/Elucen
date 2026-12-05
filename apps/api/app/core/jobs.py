"""Background job enqueueing. The API depends on this protocol, not on Celery directly,
so tests can record jobs instead of running a broker."""

import uuid
from dataclasses import dataclass
from typing import Protocol


class JobQueue(Protocol):
    def enqueue_ingest(self, source_id: uuid.UUID, *, delay_seconds: int = 0) -> None: ...

    def enqueue_ai_fill(
        self,
        property_id: uuid.UUID,
        *,
        row_ids: list[uuid.UUID] | None = None,
        force: bool = False,
        delay_seconds: int = 0,
    ) -> None: ...


class CeleryJobQueue:
    def enqueue_ingest(self, source_id: uuid.UUID, *, delay_seconds: int = 0) -> None:
        from app.worker.tasks.ingest import ingest_source

        ingest_source.apply_async((str(source_id),), countdown=delay_seconds or None)

    def enqueue_ai_fill(
        self,
        property_id: uuid.UUID,
        *,
        row_ids: list[uuid.UUID] | None = None,
        force: bool = False,
        delay_seconds: int = 0,
    ) -> None:
        from app.worker.tasks.ai_column import fill_ai_column

        fill_ai_column.apply_async(
            (str(property_id), [str(r) for r in row_ids] if row_ids is not None else None, force),
            countdown=delay_seconds or None,
        )


@dataclass(frozen=True)
class AIFillJob:
    property_id: uuid.UUID
    row_ids: list[uuid.UUID] | None
    force: bool
    delay_seconds: int


class RecordingJobQueue:
    def __init__(self) -> None:
        self.ingest: list[uuid.UUID] = []
        self.ai_fills: list[AIFillJob] = []

    def enqueue_ai_fill(
        self,
        property_id: uuid.UUID,
        *,
        row_ids: list[uuid.UUID] | None = None,
        force: bool = False,
        delay_seconds: int = 0,
    ) -> None:
        self.ai_fills.append(AIFillJob(property_id, row_ids, force, delay_seconds))

    def enqueue_ingest(self, source_id: uuid.UUID, *, delay_seconds: int = 0) -> None:
        self.ingest.append(source_id)
