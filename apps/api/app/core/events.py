"""Job progress events over Redis pub/sub, channel `ws:{workspace_id}:jobs`.

The worker publishes; the API relays to browsers over SSE (`GET /workspaces/{wid}/events`).
`MemoryEventBus` is the in-process equivalent used by tests.
"""

import asyncio
import json
import uuid
from collections import defaultdict
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from typing import Any, Protocol

import redis.asyncio as aioredis


def jobs_channel(workspace_id: uuid.UUID | str) -> str:
    return f"ws:{workspace_id}:jobs"


class EventSubscription(Protocol):
    async def next(self, wait_seconds: float) -> dict[str, Any] | None:
        """The next event, or None if none arrived within `wait_seconds`."""
        ...


class EventBus(Protocol):
    async def publish(self, workspace_id: uuid.UUID, event: dict[str, Any]) -> None: ...

    def subscribe(self, workspace_id: uuid.UUID) -> AbstractAsyncContextManager[EventSubscription]: ...


class _RedisSubscription:
    def __init__(self, pubsub: aioredis.client.PubSub) -> None:
        self._pubsub = pubsub

    async def next(self, wait_seconds: float) -> dict[str, Any] | None:
        message = await self._pubsub.get_message(ignore_subscribe_messages=True, timeout=wait_seconds)
        if message is None or message.get("type") != "message":
            return None
        data = message["data"]
        parsed: dict[str, Any] = json.loads(data if isinstance(data, str) else data.decode())
        return parsed


class RedisEventBus:
    def __init__(self, redis: aioredis.Redis) -> None:
        self._redis = redis

    async def publish(self, workspace_id: uuid.UUID, event: dict[str, Any]) -> None:
        await self._redis.publish(jobs_channel(workspace_id), json.dumps(event, default=str))

    @asynccontextmanager
    async def subscribe(self, workspace_id: uuid.UUID) -> AsyncIterator[EventSubscription]:
        pubsub = self._redis.pubsub()
        await pubsub.subscribe(jobs_channel(workspace_id))
        try:
            yield _RedisSubscription(pubsub)
        finally:
            await pubsub.unsubscribe()
            await pubsub.aclose()


class _MemorySubscription:
    def __init__(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._queue = queue

    async def next(self, wait_seconds: float) -> dict[str, Any] | None:
        try:
            return await asyncio.wait_for(self._queue.get(), wait_seconds)
        except TimeoutError:
            return None


class MemoryEventBus:
    def __init__(self) -> None:
        self._queues: dict[str, list[asyncio.Queue[dict[str, Any]]]] = defaultdict(list)
        self.published: list[tuple[uuid.UUID, dict[str, Any]]] = []

    async def publish(self, workspace_id: uuid.UUID, event: dict[str, Any]) -> None:
        self.published.append((workspace_id, event))
        for queue in self._queues[jobs_channel(workspace_id)]:
            queue.put_nowait(event)

    @asynccontextmanager
    async def subscribe(self, workspace_id: uuid.UUID) -> AsyncIterator[EventSubscription]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        key = jobs_channel(workspace_id)
        self._queues[key].append(queue)
        try:
            yield _MemorySubscription(queue)
        finally:
            self._queues[key].remove(queue)
