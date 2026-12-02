"""Background job enqueueing. The API depends on this protocol, not on Celery directly,
so tests can record jobs instead of running a broker."""

import uuid
from typing import Protocol


class JobQueue(Protocol):
    def enqueue_ingest(self, source_id: uuid.UUID, *, delay_seconds: int = 0) -> None: ...


class CeleryJobQueue:
    def enqueue_ingest(self, source_id: uuid.UUID, *, delay_seconds: int = 0) -> None:
        from app.worker.tasks.ingest import ingest_source

        ingest_source.apply_async((str(source_id),), countdown=delay_seconds or None)


class RecordingJobQueue:
    def __init__(self) -> None:
        self.ingest: list[uuid.UUID] = []

    def enqueue_ingest(self, source_id: uuid.UUID, *, delay_seconds: int = 0) -> None:
        self.ingest.append(source_id)
