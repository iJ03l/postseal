#!/usr/bin/env python3
"""Generate per-scene Edge TTS voiceovers and exact frame timings for Remotion."""
import asyncio
import json
import math
import subprocess
from pathlib import Path
import edge_tts

VOICE = "en-US-AndrewNeural"
RATE = "+2%"
FPS = 60
TRANSITION_FRAMES = 20

SCENES = [
    {
        "id": "scene1",
        "title": "The Leak",
        "text": (
            "Every public swap and payment link onchain broadcasts your trade size, "
            "your price floor, your solver bids, and who gets paid, handing MEV bots a live target."
        ),
        "padSec": 0.60,
    },
    {
        "id": "scene2",
        "title": "Postseal",
        "text": (
            "Meet Postseal. Private swaps and cash payouts to any email or wallet on BNB Chain, "
            "powered by Zama F H E."
        ),
        "padSec": 0.65,
    },
    {
        "id": "scene3",
        "title": "Pay & Encrypt",
        "text": (
            "Choose C U S D T or C B N B, set your minimum payout, and enter any email. "
            "Your browser encrypts both numbers and locks a salted commitment, keeping plaintext off chain."
        ),
        "padSec": 0.60,
    },
    {
        "id": "scene4",
        "title": "Blind Solvers",
        "text": (
            "Autonomous solvers submit encrypted quotes blindly. Inside F H E, settle intent "
            "picks the highest quote without ever decrypting losing bids or your hidden limit."
        ),
        "padSec": 0.60,
    },
    {
        "id": "scene5",
        "title": "Zero-Gas Claim",
        "text": (
            "Your recipient needs zero gas and zero wallet popups. They paste one claim link and "
            "any zero x address, and our Cloudflare Go worker delivers straight onchain with zero bytes of email leaked."
        ),
        "padSec": 0.65,
    },
    {
        "id": "scene6",
        "title": "Live Now",
        "text": (
            "Live today on B S C Testnet Chain 97, embeddable via slash embed dot J S, and built "
            "to wrap real U S D T and BNB on mainnet. Try Postseal now."
        ),
        "padSec": 1.15,
    },
]


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def normalize_audio(raw_path: Path, final_path: Path) -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-i",
            str(raw_path),
            "-af",
            "highpass=f=75,acompressor=threshold=-20dB:ratio=3:attack=5:release=60,loudnorm=I=-16:TP=-1.5:LRA=11",
            "-ar",
            "48000",
            "-b:a",
            "192k",
            str(final_path),
        ],
        check=True,
    )


async def synth_with_retry(text: str, out_raw: Path) -> None:
    last_err = None
    for attempt in range(4):
        try:
            comm = edge_tts.Communicate(text, VOICE, rate=RATE)
            await comm.save(str(out_raw))
            if out_raw.exists() and out_raw.stat().st_size > 1000:
                return
        except Exception as err:
            last_err = err
            await asyncio.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Edge TTS failed after retries: {last_err}")


async def build_all() -> None:
    base = Path(__file__).resolve().parent.parent
    audio_dir = base / "public" / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    timings = {"fps": FPS, "transitionFrames": TRANSITION_FRAMES, "scenes": {}}

    for idx, sc in enumerate(SCENES):
        raw_mp3 = audio_dir / f"{sc['id']}_raw.mp3"
        out_mp3 = audio_dir / f"{sc['id']}.mp3"
        await synth_with_retry(sc["text"], raw_mp3)
        normalize_audio(raw_mp3, out_mp3)
        raw_mp3.unlink(missing_ok=True)
        dur = probe_duration(out_mp3)
        overlap_pad = (TRANSITION_FRAMES / FPS) if idx < len(SCENES) - 1 else 0.0
        total_sec = dur + sc["padSec"] + overlap_pad
        frames = math.ceil(total_sec * FPS)
        timings["scenes"][sc["id"]] = {
            "audio": f"audio/{sc['id']}.mp3",
            "speechSec": round(dur, 3),
            "durationInFrames": frames,
            "audioDelayFrames": 12,
        }
        print(f"{sc['id']}: speech={dur:.2f}s -> {frames} frames ({frames/FPS:.2f}s)")
        await asyncio.sleep(0.8)

    timings_path = base / "src" / "timings.json"
    timings_path.write_text(json.dumps(timings, indent=2) + "\n")
    print(f"Wrote timings to {timings_path}")


if __name__ == "__main__":
    asyncio.run(build_all())
