#!/usr/bin/env python3
"""Record live Chromium walkthrough clips of https://postseal-sealed-intents.idahorjoel.workers.dev
at 1440x900 using Chrome DevTools Page.startScreencast + /usr/bin/ffmpeg."""
import asyncio
import base64
import json
import shutil
import subprocess
import time
from pathlib import Path
from playwright.async_api import async_playwright

LIVE_URL = "https://postseal-sealed-intents.idahorjoel.workers.dev"
TARGET_WALLET = "0x111111111111111111111111111111111111dEaD"
CHROME_PATH = "/usr/bin/google-chrome-stable"
VIEW_W = 1440
VIEW_H = 900
SCRATCH_DIR = Path("/home/x-5194/.gemini/antigravity/brain/5465406a-3e77-4a35-848a-ad1ee0d756bb/scratch")
ZAMA_S3_PREFIX = "https://zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com"
ZAMA_PK_PATH = SCRATCH_DIR / "zama_pubkey.bin"
ZAMA_CRS_PATH = SCRATCH_DIR / "zama_crs.bin"

CURSOR_INIT_JS = """
(() => {
  if (document.getElementById('postseal-demo-cursor')) return;
  const cur = document.createElement('div');
  cur.id = 'postseal-demo-cursor';
  cur.style.cssText = [
    'position:fixed',
    'left:-40px',
    'top:-40px',
    'width:32px',
    'height:32px',
    'pointer-events:none',
    'z-index:999999',
    'transform:translate(-4px,-3px)',
  ].join(';');
  cur.innerHTML = `<svg width="32" height="32" viewBox="0 0 28 28" fill="none">
    <path d="M4 3L23 12.5L14.5 15.5L11.5 24L4 3Z" fill="#090A0C" stroke="#FFFFFF" stroke-width="2.2" stroke-linejoin="round"/>
  </svg>`;
  document.documentElement.appendChild(cur);

  const ring = document.createElement('div');
  ring.id = 'postseal-demo-ring';
  ring.style.cssText = [
    'position:fixed',
    'left:-40px',
    'top:-40px',
    'width:40px',
    'height:40px',
    'border-radius:9999px',
    'border:3.5px solid #00D632',
    'opacity:0',
    'pointer-events:none',
    'z-index:999998',
    'transform:translate(-50%,-50%) scale(0.5)',
    'transition:transform 0.25s ease-out, opacity 0.25s ease-out',
  ].join(';');
  document.documentElement.appendChild(ring);

  document.addEventListener('mousemove', (e) => {
    cur.style.left = e.clientX + 'px';
    cur.style.top = e.clientY + 'px';
  });
  document.addEventListener('mousedown', (e) => {
    ring.style.left = e.clientX + 'px';
    ring.style.top = e.clientY + 'px';
    ring.style.opacity = '0.95';
    ring.style.transform = 'translate(-50%,-50%) scale(1.25)';
    setTimeout(() => {
      ring.style.opacity = '0';
      ring.style.transform = 'translate(-50%,-50%) scale(1.8)';
    }, 180);
  });
})();
"""


class ScreencastRecorder:
    def __init__(self, frame_dir: Path) -> None:
        self.frame_dir = frame_dir
        self.frame_dir.mkdir(parents=True, exist_ok=True)
        self.t0 = time.monotonic()
        self.frames: list[tuple[float, Path]] = []
        self.cdp = None
        self.active = False

    async def start(self, page) -> None:
        self.t0 = time.monotonic()
        self.cdp = await page.context.new_cdp_session(page)

        def on_frame(ev):
            if not self.active:
                return
            t_rel = time.monotonic() - self.t0
            idx = len(self.frames)
            fp = self.frame_dir / f"f_{idx:05d}.jpg"
            fp.write_bytes(base64.b64decode(ev["data"]))
            self.frames.append((t_rel, fp))
            asyncio.create_task(
                self.cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
            )

        self.cdp.on("Page.screencastFrame", on_frame)
        self.active = True
        await self.cdp.send(
            "Page.startScreencast",
            {"format": "jpeg", "quality": 92, "maxWidth": VIEW_W, "maxHeight": VIEW_H, "everyNthFrame": 4},
        )

    def now(self) -> float:
        return time.monotonic() - self.t0

    async def stop(self) -> None:
        self.active = False
        if self.cdp:
            try:
                await self.cdp.send("Page.stopScreencast")
            except Exception:
                pass


def build_clip_from_frames(
    frames: list[tuple[float, Path]],
    end_time: float,
    segments: list[tuple[float, float, float]],
    dst_mp4: Path,
    work_dir: Path,
) -> float:
    if not frames:
        raise RuntimeError(f"No screencast frames captured for {dst_mp4.name}")

    spans = []
    for i, (t_i, fp) in enumerate(frames):
        t_next = frames[i + 1][0] if i + 1 < len(frames) else end_time
        spans.append((t_i, max(t_next, t_i + 0.03), fp))

    concat_lines: list[str] = []
    last_path: Path | None = None
    for s_start, s_end, spd in segments:
        for t_i, t_next, fp in spans:
            ov_start = max(t_i, s_start)
            ov_end = min(t_next, s_end)
            if ov_end <= ov_start:
                continue
            dur = (ov_end - ov_start) / spd
            if dur < 0.004:
                continue
            concat_lines.append(f"file '{fp.as_posix()}'")
            concat_lines.append(f"duration {dur:.4f}")
            last_path = fp

    if not concat_lines or last_path is None:
        raise RuntimeError(f"No overlapping segments for {dst_mp4.name}")
    concat_lines.append(f"file '{last_path.as_posix()}'")

    list_file = work_dir / f"{dst_mp4.stem}_concat.txt"
    list_file.write_text("\n".join(concat_lines) + "\n")

    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-vf",
            "fps=60,scale=1280:800:flags=lanczos",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-crf",
            "17",
            str(dst_mp4),
        ],
        check=True,
    )
    out_dur = float(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(dst_mp4),
            ],
            text=True,
        ).strip()
    )
    print(f"Built {dst_mp4.name}: {out_dur:.2f}s ({len(frames)} captured raw frames)")
    return out_dur


async def install_cursor(page) -> None:
    await page.evaluate(CURSOR_INIT_JS)


async def attach_zama_cache(ctx) -> None:
    if not (ZAMA_PK_PATH.exists() and ZAMA_CRS_PATH.exists()):
        return
    zama_pk = ZAMA_PK_PATH.read_bytes()
    zama_crs = ZAMA_CRS_PATH.read_bytes()

    async def handle_zama(route):
        url = route.request.url
        data = zama_pk if "/PublicKey/" in url else zama_crs if "/CRS/" in url else None
        if data is None:
            await route.continue_()
            return
        body = b"" if route.request.method == "HEAD" else data
        await route.fulfill(
            status=200,
            headers={
                "Content-Type": "application/octet-stream",
                "Content-Length": str(len(data)),
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, HEAD",
                "Access-Control-Expose-Headers": "Access-Control-Allow-Origin",
            },
            body=body,
        )

    await ctx.route(f"{ZAMA_S3_PREFIX}/**", handle_zama)


async def glide_to(page, selector: str, steps: int = 20) -> tuple[float, float]:
    loc = page.locator(selector).first
    box = await loc.bounding_box()
    if not box:
        raise RuntimeError(f"Missing bounding box for {selector}")
    cx = box["x"] + box["width"] / 2
    cy = box["y"] + box["height"] / 2
    await page.mouse.move(cx, cy, steps=steps)
    return cx, cy


async def glide_click(page, selector: str, pause: float = 0.30) -> None:
    cx, cy = await glide_to(page, selector)
    await asyncio.sleep(pause)
    await page.mouse.click(cx, cy)


async def glide_type(page, selector: str, text: str, delay_ms: int = 34) -> None:
    await glide_click(page, selector, pause=0.22)
    loc = page.locator(selector).first
    await loc.fill("")
    await page.keyboard.type(text, delay=delay_ms)


async def wait_status(page, selector: str, prefix: str, timeout_s: int = 160) -> str:
    last = ""
    start = time.monotonic()
    while time.monotonic() - start < timeout_s:
        txt = (await page.locator(selector).inner_text()).strip()
        if txt and txt != last:
            print(f"   [{selector} +{time.monotonic() - start:5.1f}s] {txt}")
            last = txt
        if txt.startswith(prefix):
            return txt
        if "Error" in txt or "failed" in txt.lower() or "reverted" in txt.lower():
            raise RuntimeError(f"UI error in {selector}: {txt}")
        await asyncio.sleep(1.2)
    raise TimeoutError(f"Timed out waiting for {selector} starting with {prefix!r} (last={last!r})")


async def run_capture() -> None:
    base = Path(__file__).resolve().parent.parent
    raw_dir = base / "out" / "raw_walkthrough"
    out_dir = base / "public" / "walkthrough"
    shutil.rmtree(raw_dir, ignore_errors=True)
    raw_dir.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            executable_path=CHROME_PATH,
            headless=True,
            args=[
                "--headless=new",
                "--font-render-hinting=none",
                "--disable-quic",
                "--disable-features=AsyncDns",
                "--disable-background-timer-throttling",
                "--disable-renderer-backgrounding",
            ],
        )

        def attach_debug(pg, tag: str) -> None:
            pg.on("pageerror", lambda err: print(f"   [{tag}:pageerror] {err}"))
            pg.on(
                "requestfailed",
                lambda req: print(f"   [{tag}:reqfail] {req.method} {req.url} -> {req.failure}"),
            )

        # =====================================================================
        # SESSION 1: PAY + TOKEN PICKER + FAUCET + PRIVACY TOGGLE + SWAP
        # =====================================================================
        ctx1 = await browser.new_context(viewport={"width": VIEW_W, "height": VIEW_H})
        await attach_zama_cache(ctx1)
        page1 = await ctx1.new_page()
        page1.set_default_timeout(120000)
        attach_debug(page1, "p1")
        for attempt in range(3):
            try:
                await page1.goto(LIVE_URL, wait_until="domcontentloaded")
                await page1.wait_for_function(
                    "() => document.querySelector('#tempLabel')?.textContent?.includes('Temp · 0x')",
                    timeout=30000,
                )
                break
            except Exception as exc:
                print(f"   [p1 goto retry {attempt + 1}/3] {exc}")
                if attempt == 2:
                    raise
                await asyncio.sleep(3.0)
        await page1.evaluate("() => document.fonts.ready")
        await install_cursor(page1)
        # Frame hero pill + full cards + CTA + Share Link box cleanly inside 1440x900
        await page1.evaluate("window.scrollTo({ top: 185, behavior: 'instant' })")

        rec1 = ScreencastRecorder(raw_dir / "session1")
        await rec1.start(page1)
        marks_pay = {"start": rec1.now()}
        await asyncio.sleep(0.7)

        print("1. Clicking Faucet...")
        await glide_click(page1, "#btnFundTemp")
        marks_pay["faucet_clicked"] = rec1.now()
        await wait_status(page1, "#payStatus", "Funded 1,000", timeout_s=150)
        marks_pay["faucet_done"] = rec1.now()
        await asyncio.sleep(0.6)

        for pay_attempt in range(2):
            print("2. Switching Pay token cUSDT -> cBNB -> cUSDT...")
            await glide_to(page1, "#payTokenIn")
            await page1.locator("#payTokenIn").select_option("cBNB")
            await asyncio.sleep(0.75)
            await page1.locator("#payTokenIn").select_option("cUSDT")
            await asyncio.sleep(0.45)

            await glide_type(page1, "#recipientEmail", "alice@gmail.com", delay_ms=30)
            await asyncio.sleep(0.35)
            print("3. Clicking Pay & Convert Privately...")
            await glide_click(page1, "#btnPay")
            marks_pay["pay_clicked"] = rec1.now()
            try:
                await wait_status(page1, "#payStatus", "Paid #", timeout_s=300)
                break
            except Exception as exc:
                print(f"   [pay retry {pay_attempt + 1}/2] {exc}")
                if pay_attempt == 1:
                    raise
                await asyncio.sleep(3.0)
                marks_pay["faucet_done"] = rec1.now()
        marks_pay["pay_done"] = rec1.now()
        share_url = (await page1.locator("#shareUrl").inner_text()).strip()
        print("   Share URL:", share_url)
        await asyncio.sleep(0.9)

        print("4. Toggling On-Chain Privacy Normal DEX vs Postseal...")
        await glide_click(page1, "#modePublic")
        await asyncio.sleep(1.3)
        await glide_click(page1, "#modeSealed")
        await asyncio.sleep(1.2)
        marks_pay["pay_end"] = rec1.now()

        pay_dur = build_clip_from_frames(
            list(rec1.frames),
            marks_pay["pay_end"],
            [
                (marks_pay["start"], marks_pay["faucet_clicked"] + 0.5, 1.0),
                (marks_pay["faucet_clicked"] + 0.5, marks_pay["faucet_done"] - 0.2, 7.0),
                (marks_pay["faucet_done"] - 0.2, marks_pay["pay_clicked"] + 0.7, 1.0),
                (marks_pay["pay_clicked"] + 0.7, marks_pay["pay_done"] - 0.3, 8.0),
                (marks_pay["pay_done"] - 0.3, marks_pay["pay_end"], 1.0),
            ],
            out_dir / "pay_walkthrough.mp4",
            raw_dir,
        )

        print("5. Switching to Swap tab...")
        await glide_click(page1, 'button[data-tab="swap"]')
        marks_swap: dict[str, float] = {}
        for attempt in range(3):
            marks_swap = {"start": rec1.now()}
            await asyncio.sleep(0.6)
            await glide_click(page1, "#btnSwapFlip")
            await asyncio.sleep(0.7)
            await glide_click(page1, "#btnSwapFlip")
            await asyncio.sleep(0.45)
            await glide_click(page1, "#btnSwap")
            marks_swap["swap_clicked"] = rec1.now()
            try:
                await wait_status(page1, "#swapStatus", "Swapped", timeout_s=300)
                break
            except Exception as exc:
                print(f"   [swap retry {attempt + 1}/3] {exc}")
                if attempt == 2:
                    raise
                await asyncio.sleep(3.0)

        marks_swap["swap_done"] = rec1.now()
        await asyncio.sleep(2.0)
        marks_swap["end"] = rec1.now()
        await rec1.stop()
        await ctx1.close()

        swap_dur = build_clip_from_frames(
            list(rec1.frames),
            marks_swap["end"],
            [
                (marks_swap["start"] - 0.2, marks_swap["swap_clicked"] + 0.7, 1.0),
                (marks_swap["swap_clicked"] + 0.7, marks_swap["swap_done"] - 0.3, 9.0),
                (marks_swap["swap_done"] - 0.3, marks_swap["end"], 1.0),
            ],
            out_dir / "swap_walkthrough.mp4",
            raw_dir,
        )

        # =====================================================================
        # SESSION 2: ZERO-WALLET CLAIM TAB -> PASTE LINK -> 0-GAS DELIVERY
        # =====================================================================
        ctx2 = await browser.new_context(viewport={"width": VIEW_W, "height": VIEW_H})
        await attach_zama_cache(ctx2)
        page2 = await ctx2.new_page()
        page2.set_default_timeout(120000)
        attach_debug(page2, "p2")
        for attempt in range(3):
            try:
                await page2.goto(LIVE_URL, wait_until="domcontentloaded")
                await page2.wait_for_function(
                    "() => document.querySelector('#tempLabel')?.textContent?.includes('Temp · 0x')",
                    timeout=30000,
                )
                break
            except Exception as exc:
                print(f"   [p2 goto retry {attempt + 1}/3] {exc}")
                if attempt == 2:
                    raise
                await asyncio.sleep(3.0)
        await page2.evaluate("() => document.fonts.ready")
        await install_cursor(page2)
        await page2.evaluate("window.scrollTo({ top: 185, behavior: 'instant' })")

        rec2 = ScreencastRecorder(raw_dir / "session2")
        await rec2.start(page2)
        marks_claim: dict[str, float] = {}
        print("6. Opening Claim tab in zero-wallet browser & pasting Claim Link...")
        await glide_click(page2, 'button[data-tab="claim"]')
        for attempt in range(3):
            marks_claim = {"start": rec2.now()}
            await asyncio.sleep(0.5)
            await glide_click(page2, "#claimLinkInput")
            await page2.locator("#claimLinkInput").fill(share_url)
            await asyncio.sleep(0.7)
            await glide_type(page2, "#payoutAddr", TARGET_WALLET, delay_ms=22)
            await asyncio.sleep(0.6)
            await glide_click(page2, "#btnClaim")
            marks_claim["claim_clicked"] = rec2.now()
            try:
                await wait_status(page2, "#claimStatus", "Delivered to", timeout_s=180)
                break
            except Exception as exc:
                print(f"   [claim retry {attempt + 1}/3] {exc}")
                if attempt == 2:
                    raise
                await asyncio.sleep(3.0)

        marks_claim["claim_done"] = rec2.now()
        await asyncio.sleep(2.2)
        marks_claim["end"] = rec2.now()
        await rec2.stop()
        await ctx2.close()
        await browser.close()

    claim_dur = build_clip_from_frames(
        list(rec2.frames),
        marks_claim["end"],
        [
            (marks_claim["start"], marks_claim["claim_clicked"] + 0.7, 1.0),
            (marks_claim["claim_clicked"] + 0.7, marks_claim["claim_done"] - 0.2, 3.0),
            (marks_claim["claim_done"] - 0.2, marks_claim["end"], 1.0),
        ],
        out_dir / "claim_walkthrough.mp4",
        raw_dir,
    )

    shutil.rmtree(raw_dir, ignore_errors=True)
    meta = {
        "payDurationSec": round(pay_dur, 3),
        "swapDurationSec": round(swap_dur, 3),
        "claimDurationSec": round(claim_dur, 3),
    }
    (out_dir / "capture_meta.json").write_text(json.dumps(meta, indent=2) + "\n")
    print("Walkthrough clips ready:", meta)


if __name__ == "__main__":
    asyncio.run(run_capture())
