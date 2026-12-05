"""Text to speech for audio overviews. Providers are pluggable; each returns audio bytes in any
format ffmpeg can read (the mixer decodes everything to PCM).

- Edge TTS: Microsoft Edge's online voices. No key needed; the default.
- OpenAI: `tts-1`, when OPENAI_API_KEY is set and TTS_PROVIDER is openai (or auto).
- Fake: silent WAV whose length follows the text, for tests and LLM_FAKE.
"""

import asyncio
import io
import wave
from typing import Protocol

import httpx
import structlog

log = structlog.get_logger(__name__)

# The Edge service drops the odd request; a short retry nearly always succeeds.
RETRY_DELAYS = (1.0, 3.0)


class TTSError(Exception):
    """Speech synthesis failed. The message is safe to show to users."""


class TTS(Protocol):
    name: str
    # Voices for host A and host B.
    voices: tuple[str, str]
    # Lines to synthesize at once (the free Edge service rate-limits bursts).
    max_parallel: int

    async def speak(self, text: str, voice: str) -> bytes: ...


class EdgeTTS:
    name = "edge"
    max_parallel = 2

    def __init__(self, voice_a: str, voice_b: str) -> None:
        self.voices = (voice_a, voice_b)

    async def speak(self, text: str, voice: str) -> bytes:
        for delay in (*RETRY_DELAYS, None):
            try:
                return await self._speak(text, voice)
            except Exception as exc:  # the library raises several unrelated exception types
                log.warning("tts_failed", provider=self.name, error=f"{type(exc).__name__}: {str(exc)[:200]}")
                if delay is None:
                    raise TTSError("The speech service failed. Please try again.") from exc
                await asyncio.sleep(delay)
        raise TTSError("The speech service failed. Please try again.")  # pragma: no cover

    async def _speak(self, text: str, voice: str) -> bytes:
        import edge_tts  # imported here: only the worker needs it

        audio = bytearray()
        async for chunk in edge_tts.Communicate(text, voice).stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                audio.extend(chunk["data"])
        if not audio:
            raise ValueError("no audio received")
        return bytes(audio)


class OpenAITTS:
    name = "openai"
    max_parallel = 4
    URL = "https://api.openai.com/v1/audio/speech"

    def __init__(self, api_key: str, voice_a: str, voice_b: str, model: str = "tts-1") -> None:
        self._key = api_key
        self._model = model
        self.voices = (voice_a, voice_b)

    async def speak(self, text: str, voice: str) -> bytes:
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                resp = await client.post(
                    self.URL,
                    headers={"Authorization": f"Bearer {self._key}"},
                    json={"model": self._model, "voice": voice, "input": text, "response_format": "mp3"},
                )
                resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise TTSError("The speech service failed. Please try again.") from exc
        return resp.content


class FakeTTS:
    """Silence, 60 ms per character (capped), at 24 kHz mono."""

    name = "fake"
    max_parallel = 4
    voices = ("fake-a", "fake-b")

    async def speak(self, text: str, voice: str) -> bytes:
        rate = 24000
        frames = rate * min(len(text) * 60, 8000) // 1000
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(rate)
            w.writeframes(b"\x00\x00" * frames)
        return buf.getvalue()
