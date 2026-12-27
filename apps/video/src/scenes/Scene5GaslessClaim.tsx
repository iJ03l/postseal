import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PersistentCornerMark, StepHeader } from "../components/BrandMark";
import { BrowserFrame } from "../components/BrowserFrame";
import { COLORS, FONTS, SPRINGS } from "../theme";

// Syncs 10.083s zero-wallet Claim walkthrough cleanly across ~11.46s inside
// 860 frames (14.33s), holding on Delivered to 0x1111...dEaD (0 gas).
const CLAIM_PLAYBACK_RATE = 0.88;

export const Scene5GaslessClaim: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftEnter = spring({ frame: Math.max(0, frame - 8), fps, config: SPRINGS.snappy });
  const frameEnter = spring({ frame: Math.max(0, frame - 16), fps, config: SPRINGS.gentle });
  const relayActive = spring({ frame: Math.max(0, frame - 270), fps, config: SPRINGS.pop });
  const zeroLeakStamp = spring({ frame: Math.max(0, frame - 480), fps, config: SPRINGS.pop });

  return (
    <AbsoluteFill style={{ fontFamily: FONTS.sans, color: COLORS.ink }}>
      <SkyBackdrop variant="light" speed={0.9} />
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
        {/* LEFT ZERO-WALLET COPY + RELAYER PROOF */}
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
          <StepHeader step="STEP 03 · ZERO-WALLET CLAIM" />
          <h1
            style={{
              margin: 0,
              fontSize: 64,
              fontWeight: 900,
              lineHeight: 0.96,
              letterSpacing: "-0.04em",
            }}
          >
            <span style={{ display: "block", whiteSpace: "nowrap" }}>ONE LINK.</span>
            <span style={{ display: "block", whiteSpace: "nowrap", color: COLORS.green }}>
              ANY 0X. 0 GAS.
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
            In a fresh browser with no MetaMask and zero tBNB, paste the claim link and any 0x payout address — Cloudflare Go WASM delivers onchain.
          </p>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 13.5,
                fontWeight: 700,
                background: COLORS.greenSoft,
                color: COLORS.greenHover,
                border: `1px solid ${COLORS.greenBorder}`,
                padding: "8px 14px",
                borderRadius: 9999,
              }}
            >
              0 METAMASK POPUPS
            </span>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 13.5,
                fontWeight: 700,
                background: "#FFFFFF",
                color: COLORS.ink,
                border: "1px solid rgba(0,0,0,0.08)",
                padding: "8px 14px",
                borderRadius: 9999,
              }}
            >
              0 tBNB REQUIRED
            </span>
          </div>

          <div
            style={{
              marginTop: 4,
              background: COLORS.obsidian,
              color: "#FFFFFF",
              borderRadius: 24,
              padding: "20px 24px",
              display: "flex",
              flexDirection: "column",
              gap: 10,
              boxShadow: "0 20px 44px rgba(0,0,0,0.14)",
              opacity: relayActive,
              transform: `translateY(${interpolate(relayActive, [0, 1], [16, 0])}px)`,
            }}
          >
            <div style={{ fontFamily: FONTS.mono, fontSize: 14, fontWeight: 700, color: COLORS.green }}>
              CLOUDFLARE GO WASM · /api/claim/relay
            </div>
            <div style={{ fontFamily: FONTS.mono, fontSize: 14.5, color: "#E5E7EB", lineHeight: 1.45 }}>
              Verifies preimage / Google RS256 JWT → signs EIP-191 attestation → claimWithAttestation()
            </div>
            <div
              style={{
                marginTop: 2,
                fontFamily: FONTS.mono,
                fontSize: 14.5,
                fontWeight: 700,
                color: "#86EFAC",
                opacity: zeroLeakStamp,
                transform: `scale(${interpolate(zeroLeakStamp, [0, 1], [0.95, 1])})`,
                transformOrigin: "left center",
              }}
            >
              BSCSCAN CALLDATA: 0 BYTES EMAIL · 0 BYTES SALT ✓
            </div>
          </div>
        </div>

        {/* RIGHT ZERO-WALLET BROWSER RECORDING */}
        <div
          style={{
            flexShrink: 0,
            opacity: frameEnter,
            transform: `translateY(${interpolate(frameEnter, [0, 1], [24, 0])}px) scale(${interpolate(frameEnter, [0, 1], [0.97, 1])})`,
          }}
        >
          <BrowserFrame
            videoSrc="walkthrough/claim_walkthrough.mp4"
            width={1100}
            height={688}
            playbackRate={CLAIM_PLAYBACK_RATE}
            badgeText="0 METAMASK · 0 TBNB"
            urlText="https://postseal-sealed-intents.idahorjoel.workers.dev/#intent=10…"
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};
