"""Fixed-window rate limiting in Redis (per user, per action).

Used for chat and other AI endpoints. Auth endpoints are rate limited per IP by Better Auth.
"""

import time
from collections import defaultdict
from typing import Protocol

import redis.asyncio as aioredis

from app.core.errors import AppError


class RateLimited(AppError):
    status_code = 429
    code = "rate_limited"


class RateLimiter(Protocol):
    async def hit(self, key: str, *, limit: int, window_seconds: int) -> int:
        """Record one hit; return seconds until the window resets if over the limit, else 0."""
        ...


class RedisRateLimiter:
    def __init__(self, redis: aioredis.Redis) -> None:
        self._redis = redis

    async def hit(self, key: str, *, limit: int, window_seconds: int) -> int:
        window = int(time.time()) // window_seconds
        redis_key = f"rl:{key}:{window}"
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.incr(redis_key)
            pipe.expire(redis_key, window_seconds + 1)
            count, _ = await pipe.execute()
        if int(count) > limit:
            return window_seconds - int(time.time()) % window_seconds
        return 0


class MemoryRateLimiter:
    def __init__(self) -> None:
        self._counts: dict[str, int] = defaultdict(int)

    async def hit(self, key: str, *, limit: int, window_seconds: int) -> int:
        bucket = f"{key}:{int(time.time()) // window_seconds}"
        self._counts[bucket] += 1
        return window_seconds if self._counts[bucket] > limit else 0


async def enforce(limiter: RateLimiter, key: str, *, limit: int, window_seconds: int = 60) -> None:
    retry_after = await limiter.hit(key, limit=limit, window_seconds=window_seconds)
    if retry_after:
        raise RateLimited(
            f"You're sending requests too quickly. Try again in {retry_after} seconds.",
            details={"retry_after": retry_after},
        )
