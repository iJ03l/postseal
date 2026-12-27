import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PersistentCornerMark, PostsealJewel } from "../components/BrandMark";
import { BrowserFrame } from "../components/BrowserFrame";
import { COLORS, FONTS, SPRINGS } from "../theme";

// Syncs 17.0s live Swap walkthrough into ~11.97s inside 886 frames (14.77s),
// completing on Swapped (1252 cBNB) cleanly as the finale CTA pulses.
const SWAP_PLAYBACK_RATE = 1.42;

export const Scene6Finale: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftEnter = spring({ frame: Math.max(0, frame - 8), fps, config: SPRINGS.snappy });
  const frameEnter = spring({ frame: Math.max(0, frame - 16), fps, config: SPRINGS.gentle });
  const chip1 = spring({ frame: Math.max(0, frame - 240), fps, config: SPRINGS.pop });
  const chip2 = spring({ frame: Math.max(0, frame - 410), fps, config: SPRINGS.pop });
  const ctaIn = spring({ frame: Math.max(0, frame - 45), fps, config: SPRINGS.snappy });
  const ctaPulse = spring({ frame: Math.max(0, frame - 630), fps, config: SPRINGS.pop });
  const pulseScale = frame >= 630 ? 1 + Math.sin(ctaPulse * Math.PI) * 0.045 : 1;

  const chips = [
    {
      title: "Drop-In Checkout · /embed.js",
      detail: '<script src=".../embed.js" data-amount="500"></script>',
      tag: "2-LINE INTEGRATIONS",
      prog: chip1,
    },
    {
      title: "Mainnet Ready · ERC-7984 Wrapper",
      detail: "Wrap real BEP-20 USDT & WBNB · Non-custodial Zama fhEVM",
      tag: "BSC MAINNET PATH",
      prog: chip2,
    },
  ];

  return (
    <AbsoluteFill style={{ fontFamily: FONTS.sans, color: COLORS.ink }}>
      <SkyBackdrop variant="light" speed={1.1} />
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
        {/* LEFT BRAND, EMBED + MAINNET CHIPS, CTA */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 18,
            opacity: leftEnter,
            transform: `translateY(${interpolate(leftEnter, [0, 1], [28, 0])}px)`,
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 12,
              alignSelf: "flex-start",
              background: "#FFFFFF",
              padding: "8px 20px 8px 10px",
              borderRadius: 9999,
              boxShadow: "0 12px 30px rgba(0,0,0,0.06)",
            }}
          >
            <PostsealJewel size={38} />
            <span style={{ fontSize: 23, fontWeight: 900, letterSpacing: "-0.03em" }}>Postseal</span>
          </div>

          <h1
            style={{
              margin: 0,
              fontSize: 64,
              fontWeight: 900,
              lineHeight: 0.96,
              letterSpacing: "-0.04em",
            }}
          >
            <span style={{ display: "block", whiteSpace: "nowrap" }}>SWAP, EMBED,</span>
            <span style={{ display: "block", whiteSpace: "nowrap", color: COLORS.green }}>
              SHIP MAINNET.
            </span>
          </h1>

          <p
            style={{
              margin: 0,
              fontSize: 21,
              fontWeight: 500,
              lineHeight: 1.4,
              color: "#374151",
            }}
          >
            Flip cUSDT ↔ cBNB in one click on Swap, embed private checkout in two lines, or deploy with real ERC-7984 wrapped assets on mainnet.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 2 }}>
            {chips.map((item) => (
              <div
                key={item.title}
                style={{
                  background: "#FFFFFF",
                  borderRadius: 20,
                  padding: "16px 20px",
                  border: "1px solid rgba(0,0,0,0.06)",
                  boxShadow: "0 12px 28px rgba(0,0,0,0.06)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  opacity: item.prog,
                  transform: `translateY(${interpolate(item.prog, [0, 1], [14, 0])}px)`,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 18.5, fontWeight: 900, letterSpacing: "-0.02em" }}>{item.title}</span>
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 11.5,
                      fontWeight: 700,
                      background: COLORS.greenSoft,
                      color: COLORS.greenHover,
                      padding: "4px 10px",
                      borderRadius: 9999,
                      flexShrink: 0,
                    }}
                  >
                    {item.tag}
                  </span>
                </div>
                <div
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 13.5,
                    color: "#4B5563",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {item.detail}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              alignSelf: "flex-start",
              marginTop: 4,
              background: COLORS.ink,
              color: "#FFFFFF",
              borderRadius: 9999,
              padding: "17px 26px",
              display: "inline-flex",
              alignItems: "center",
              gap: 12,
              boxShadow:
                frame >= 630
                  ? "0 0 0 6px rgba(0, 214, 50, 0.38), 0 18px 42px rgba(0,0,0,0.18)"
                  : "0 18px 42px rgba(0,0,0,0.16)",
              transform: `scale(${interpolate(ctaIn, [0, 1], [0.92, 1]) * pulseScale})`,
              opacity: ctaIn,
            }}
          >
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: "50%",
                background: COLORS.green,
                display: "inline-block",
                flexShrink: 0,
              }}
            />
            <span style={{ fontFamily: FONTS.mono, fontSize: 16.5, fontWeight: 700, whiteSpace: "nowrap" }}>
              postseal-sealed-intents.idahorjoel.workers.dev
            </span>
          </div>
        </div>

        {/* RIGHT LIVE SWAP WALKTHROUGH */}
        <div
          style={{
            flexShrink: 0,
            opacity: frameEnter,
            transform: `translateY(${interpolate(frameEnter, [0, 1], [24, 0])}px) scale(${interpolate(frameEnter, [0, 1], [0.97, 1])})`,
          }}
        >
          <BrowserFrame
            videoSrc="walkthrough/swap_walkthrough.mp4"
            width={1100}
            height={688}
            playbackRate={SWAP_PLAYBACK_RATE}
            badgeText="LIVE · 1-CLICK SWAP"
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};
