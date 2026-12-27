import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PersistentCornerMark, StepHeader } from "../components/BrandMark";
import { BrowserFrame } from "../components/BrowserFrame";
import { COLORS, FONTS, SPRINGS } from "../theme";

// Syncs 26.033s live Pay walkthrough cleanly into 929 frames (15.48s),
// finishing on the sealed Postseal view ~1.4s before the transition.
const PAY_PLAYBACK_RATE = 1.85;

export const Scene3PayEncrypt: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftEnter = spring({ frame: Math.max(0, frame - 8), fps, config: SPRINGS.snappy });
  const frameEnter = spring({ frame: Math.max(0, frame - 16), fps, config: SPRINGS.gentle });

  const s1Active = frame >= 85 && frame < 285;
  const s2Active = frame >= 285 && frame < 555;
  const s3Active = frame >= 555;

  const steps = [
    {
      num: "01",
      title: "Faucet Test Funds",
      detail: "Mints tBNB + 1,000 cUSDT + 1,000 cBNB to built-in Temp Wallet",
      active: s1Active,
      done: frame >= 285,
      prog: spring({ frame: Math.max(0, frame - 65), fps, config: SPRINGS.snappy }),
    },
    {
      num: "02",
      title: "Pick Token & Encrypt Locally",
      detail: "Switch cUSDT ↔ cBNB, then @zama-fhe/sdk seals euint64 in browser",
      active: s2Active,
      done: frame >= 555,
      prog: spring({ frame: Math.max(0, frame - 210), fps, config: SPRINGS.snappy }),
    },
    {
      num: "03",
      title: "Verify On-Chain Privacy",
      detail: "Paid #10 on BSC Testnet · Toggle Normal DEX vs Postseal live",
      active: s3Active,
      done: frame >= 815,
      prog: spring({ frame: Math.max(0, frame - 420), fps, config: SPRINGS.snappy }),
    },
  ];

  return (
    <AbsoluteFill style={{ fontFamily: FONTS.sans, color: COLORS.ink }}>
      <SkyBackdrop variant="light" speed={0.8} />
      <PersistentCornerMark />

      <div
        style={{
          position: "relative",
          zIndex: 10,
          width: "100%",
          height: "100%",
          padding: "116px 64px 56px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 48,
        }}
      >
        {/* LEFT WALKTHROUGH GUIDE */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 20,
            opacity: leftEnter,
            transform: `translateY(${interpolate(leftEnter, [0, 1], [28, 0])}px)`,
          }}
        >
          <StepHeader step="STEP 01 · LIVE BSC WALKTHROUGH" />
          <h1
            style={{
              margin: 0,
              fontSize: 64,
              fontWeight: 900,
              lineHeight: 0.96,
              letterSpacing: "-0.04em",
            }}
          >
            <span style={{ display: "block", whiteSpace: "nowrap" }}>PICK TOKEN.</span>
            <span style={{ display: "block", whiteSpace: "nowrap", color: COLORS.green }}>
              PAY ANY EMAIL.
            </span>
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: 22,
              fontWeight: 500,
              lineHeight: 1.42,
              color: "#374151",
            }}
          >
            Tap Faucet for test funds, choose cUSDT or cBNB, and enter any recipient. Browser FHE locks amounts before touching BSC Testnet.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 6 }}>
            {steps.map((st) => {
              const highlighted = st.active || st.done;
              return (
                <div
                  key={st.num}
                  style={{
                    background: st.active ? "#FFFFFF" : "rgba(255,255,255,0.82)",
                    borderRadius: 20,
                    padding: "15px 20px",
                    border: st.active
                      ? `2px solid ${COLORS.green}`
                      : highlighted
                        ? `1.5px solid ${COLORS.greenBorder}`
                        : "1.5px solid rgba(0,0,0,0.06)",
                    boxShadow: st.active ? "0 16px 36px rgba(0, 214, 50, 0.14)" : "0 8px 20px rgba(0,0,0,0.04)",
                    display: "flex",
                    alignItems: "center",
                    gap: 14,
                    opacity: interpolate(st.prog, [0, 1], [0.45, 1]),
                    transform: `translateX(${interpolate(st.prog, [0, 1], [14, 0])}px)`,
                  }}
                >
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 13,
                      fontWeight: 700,
                      padding: "6px 11px",
                      borderRadius: 9999,
                      background: highlighted ? COLORS.green : COLORS.surface,
                      color: highlighted ? "#FFFFFF" : COLORS.muted,
                      flexShrink: 0,
                    }}
                  >
                    {st.done ? "✓" : st.num}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: "-0.02em" }}>{st.title}</div>
                    <div style={{ fontSize: 14.5, fontWeight: 500, color: COLORS.muted, marginTop: 2 }}>
                      {st.detail}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT LIVE BROWSER RECORDING */}
        <div
          style={{
            flexShrink: 0,
            opacity: frameEnter,
            transform: `translateY(${interpolate(frameEnter, [0, 1], [24, 0])}px) scale(${interpolate(frameEnter, [0, 1], [0.97, 1])})`,
          }}
        >
          <BrowserFrame
            videoSrc="walkthrough/pay_walkthrough.mp4"
            width={1100}
            height={688}
            playbackRate={PAY_PLAYBACK_RATE}
            badgeText="LIVE · PAY & SPY"
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};
