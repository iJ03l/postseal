#!/usr/bin/env python3
"""Generate per-scene Edge TTS voiceovers using AvaMultilingualNeural and probe exact frame timings."""
import asyncio
import json
import math
import subprocess
from pathlib import Path
import edge_tts

VOICE = "en-US-AvaMultilingualNeural"
RATE = "+3%"
FPS = 60
TRANSITION_FRAMES = 20

SCENES = [
    {
        "id": "scene1",
        "title": "The Problem",
        "text": (
            "Imagine sending five hundred dollars onchain today. "
            "Automated bots spot your trade size and your price floor before it clears, "
            "and your friend still needs a funded wallet just to open the payout."
        ),
        "padSec": 0.55,
    },
    {
        "id": "scene2",
        "title": "The Solution",
        "text": (
            "Postseal solves both. "
            "Using Zama F H E on BNB Chain, your amounts and quotes stay encrypted end to end, "
            "and your recipient claims to any address with zero gas."
        ),
        "padSec": 0.55,
    },
    {
        "id": "scene3",
        "title": "Walkthrough: Pay",
        "text": (
            "Here it is running live on BSC Testnet. "
            "Tap the faucet for test funds, choose C U S D T or C B N B, and enter any email. "
            "Your browser encrypts everything locally, leaving zero plaintext onchain."
        ),
        "padSec": 0.60,
    },
    {
        "id": "scene4",
        "title": "Blind Solvers",
        "text": (
            "Next, competing solvers submit encrypted bids blindly. "
            "The smart contract picks the winning quote inside F H E, "
            "keeping your floor and every losing bid completely sealed."
        ),
        "padSec": 0.55,
    },
    {
        "id": "scene5",
        "title": "Walkthrough: Claim",
        "text": (
            "Now switch to the receiver. "
            "In a fresh browser with no MetaMask and zero BNB, they paste one claim link and any zero x wallet, "
            "and our Cloudflare Go relayer delivers straight onchain with zero email bytes leaked."
        ),
        "padSec": 0.60,
    },
    {
        "id": "scene6",
        "title": "Walkthrough: Swap & Mainnet",
        "text": (
            "Need a private swap back to yourself? "
            "Flip pairs on Swap in one click, embed checkout with slash embed dot J S, "
            "or drop in real wrapped U S D T and BNB on mainnet. Try Postseal live today."
        ),
        "padSec": 1.05,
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
            "highpass=f=80,acompressor=threshold=-20dB:ratio=2.8:attack=5:release=60,loudnorm=I=-16:TP=-1.5:LRA=11",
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
