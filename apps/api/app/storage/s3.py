"""Object storage over the S3 API: MinIO locally, Cloudflare R2 in production.

boto3 is synchronous, so calls run in a worker thread. Presigned URLs are signed against
the public endpoint, because the signature covers the host the browser will use.
"""

import asyncio
from typing import TYPE_CHECKING, Protocol

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from app.core.config import Settings

if TYPE_CHECKING:
    from mypy_boto3_s3 import S3Client


class ObjectStorage(Protocol):
    async def presigned_put(self, key: str, *, content_type: str, content_length: int) -> str: ...
    async def presigned_get(self, key: str, *, filename: str | None = None) -> str: ...
    async def get(self, key: str) -> bytes: ...
    async def put(self, key: str, data: bytes, *, content_type: str) -> None: ...
    async def size(self, key: str) -> int | None: ...
    async def delete(self, key: str) -> None: ...


def _client(settings: Settings, endpoint: str) -> "S3Client":
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=settings.s3_access_key_id or None,
        aws_secret_access_key=settings.s3_secret_access_key or None,
        region_name=settings.s3_region,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


class S3Storage:
    def __init__(self, settings: Settings) -> None:
        self._bucket = settings.s3_bucket
        self._ttl = settings.presigned_url_ttl_seconds
        self._client = _client(settings, settings.s3_endpoint_url)
        self._public = _client(settings, settings.s3_public_endpoint_url or settings.s3_endpoint_url)

    async def presigned_put(self, key: str, *, content_type: str, content_length: int) -> str:
        # Content-Type and Content-Length are signed, so the upload must match what was declared
        # (and therefore the size limit checked when the URL was issued).
        return await asyncio.to_thread(
            self._public.generate_presigned_url,
            "put_object",
            Params={
                "Bucket": self._bucket,
                "Key": key,
                "ContentType": content_type,
                "ContentLength": content_length,
            },
            ExpiresIn=self._ttl,
        )

    async def presigned_get(self, key: str, *, filename: str | None = None) -> str:
        params: dict[str, str] = {"Bucket": self._bucket, "Key": key}
        if filename:
            safe = filename.replace('"', "").replace("\n", " ")
            params["ResponseContentDisposition"] = f'inline; filename="{safe}"'
        return await asyncio.to_thread(
            self._public.generate_presigned_url, "get_object", Params=params, ExpiresIn=self._ttl
        )

    async def get(self, key: str) -> bytes:
        def _get() -> bytes:
            body = self._client.get_object(Bucket=self._bucket, Key=key)["Body"]
            data: bytes = body.read()
            return data

        return await asyncio.to_thread(_get)

    async def put(self, key: str, data: bytes, *, content_type: str) -> None:
        await asyncio.to_thread(
            self._client.put_object, Bucket=self._bucket, Key=key, Body=data, ContentType=content_type
        )

    async def size(self, key: str) -> int | None:
        def _head() -> int | None:
            try:
                return int(self._client.head_object(Bucket=self._bucket, Key=key)["ContentLength"])
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
                    return None
                raise

        return await asyncio.to_thread(_head)

    async def delete(self, key: str) -> None:
        await asyncio.to_thread(self._client.delete_object, Bucket=self._bucket, Key=key)
