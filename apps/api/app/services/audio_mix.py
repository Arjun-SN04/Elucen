"""Stitching spoken lines into one MP3 with ffmpeg, keeping each line's start and end time.

Every clip is decoded to 24 kHz mono 16-bit PCM, so durations come from sample counts and are
exact. Clips are joined with short pauses (longer when the speaker changes), then encoded once.
The ffmpeg binary comes from imageio-ffmpeg (a static build), so no system package is needed.
"""

import asyncio
from dataclasses import dataclass

import imageio_ffmpeg

RATE = 24000
BYTES_PER_MS = RATE * 2 // 1000
PAUSE_MS = 250
TURN_PAUSE_MS = 400


class MixError(Exception):
    pass


async def _ffmpeg(args: list[str], data: bytes) -> bytes:
    proc = await asyncio.create_subprocess_exec(
        imageio_ffmpeg.get_ffmpeg_exe(),
        "-hide_banner",
        "-loglevel",
        "error",
        *args,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    out, err = await proc.communicate(data)
    if proc.returncode != 0:
        raise MixError(err.decode(errors="replace")[:300] or "ffmpeg failed")
    return out


async def decode(audio: bytes) -> bytes:
    """Any audio to raw PCM (s16le, 24 kHz, mono)."""
    return await _ffmpeg(["-i", "pipe:0", "-f", "s16le", "-ac", "1", "-ar", str(RATE), "pipe:1"], audio)


async def encode_mp3(pcm: bytes) -> bytes:
    return await _ffmpeg(
        [
            "-f",
            "s16le",
            "-ar",
            str(RATE),
            "-ac",
            "1",
            "-i",
            "pipe:0",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "64k",
            "-f",
            "mp3",
            "pipe:1",
        ],
        pcm,
    )


@dataclass(frozen=True)
class Timing:
    start_ms: int
    end_ms: int


def join(clips: list[tuple[str, bytes]]) -> tuple[bytes, list[Timing]]:
    """PCM clips (speaker, pcm) joined with pauses. Returns the PCM and each clip's timing."""
    out = bytearray()
    timings: list[Timing] = []
    previous: str | None = None
    for speaker, pcm in clips:
        if previous is not None:
            pause = TURN_PAUSE_MS if speaker != previous else PAUSE_MS
            out.extend(b"\x00" * pause * BYTES_PER_MS)
        start = len(out) // BYTES_PER_MS
        out.extend(pcm[: len(pcm) - len(pcm) % 2])
        timings.append(Timing(start_ms=start, end_ms=len(out) // BYTES_PER_MS))
        previous = speaker
    return bytes(out), timings
