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

    def enqueue_research(self, run_id: uuid.UUID) -> None: ...

    def enqueue_audio(self, overview_id: uuid.UUID) -> None: ...

    def enqueue_study(self, set_id: uuid.UUID, count: int) -> None: ...

    def enqueue_eval(self, run_id: uuid.UUID) -> None: ...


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

    def enqueue_research(self, run_id: uuid.UUID) -> None:
        from app.worker.tasks.studio import run_research

        run_research.delay(str(run_id))

    def enqueue_audio(self, overview_id: uuid.UUID) -> None:
        from app.worker.tasks.studio import make_audio_overview

        make_audio_overview.delay(str(overview_id))

    def enqueue_study(self, set_id: uuid.UUID, count: int) -> None:
        from app.worker.tasks.studio import make_study_set

        make_study_set.delay(str(set_id), count)

    def enqueue_eval(self, run_id: uuid.UUID) -> None:
        from app.worker.tasks.evals import run_eval

        run_eval.delay(str(run_id))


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
        self.research: list[uuid.UUID] = []
        self.audio: list[uuid.UUID] = []
        self.study: list[tuple[uuid.UUID, int]] = []
        self.evals: list[uuid.UUID] = []

    def enqueue_research(self, run_id: uuid.UUID) -> None:
        self.research.append(run_id)

    def enqueue_audio(self, overview_id: uuid.UUID) -> None:
        self.audio.append(overview_id)

    def enqueue_study(self, set_id: uuid.UUID, count: int) -> None:
        self.study.append((set_id, count))

    def enqueue_eval(self, run_id: uuid.UUID) -> None:
        self.evals.append(run_id)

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
