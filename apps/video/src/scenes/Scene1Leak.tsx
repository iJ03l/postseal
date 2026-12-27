import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PersistentCornerMark, StepHeader } from "../components/BrandMark";
import { COLORS, FONTS, SPRINGS } from "../theme";

export const Scene1Leak: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const titleEnter = spring({ frame: frame - 8, fps, config: SPRINGS.snappy });
  const card1 = spring({ frame: Math.max(0, frame - 95), fps, config: SPRINGS.pop });
  const card2 = spring({ frame: Math.max(0, frame - 290), fps, config: SPRINGS.pop });
  const botScan = spring({ frame: Math.max(0, frame - 170), fps, config: SPRINGS.gentle });

  return (
    <AbsoluteFill style={{ fontFamily: FONTS.sans, color: "#FFFFFF" }}>
      <SkyBackdrop variant="obsidian" />
      <PersistentCornerMark dark />

      <div
        style={{
          position: "relative",
          zIndex: 10,
          width: "100%",
          height: "100%",
          padding: "130px 76px 76px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 64,
        }}
      >
        {/* LEFT PROBLEM STATEMENT */}
        <div
          style={{
            flex: 0.95,
            display: "flex",
            flexDirection: "column",
            gap: 28,
            transform: `translateY(${interpolate(titleEnter, [0, 1], [36, 0])}px)`,
            opacity: titleEnter,
          }}
        >
          <StepHeader dark step="THE REAL PROBLEM" pillColor={COLORS.danger} />
          <h1
            style={{
              margin: 0,
              fontSize: 92,
              fontWeight: 900,
              lineHeight: 0.94,
              letterSpacing: "-0.045em",
            }}
          >
            SENDING $500
            <br />
            <span style={{ color: COLORS.danger }}>EXPOSES BOTH SIDES.</span>
          </h1>
          <p
            style={{
              margin: 0,
              maxWidth: 620,
              fontSize: 28,
              fontWeight: 500,
              lineHeight: 1.42,
              color: "rgba(255,255,255,0.74)",
            }}
          >
            Public chains hand bots your size and price floor before clearing, while forcing your friend to set up a wallet and buy BNB gas just to receive funds.
          </p>
        </div>

        {/* RIGHT TWO-PART BREAKDOWN CARDS */}
        <div
          style={{
            width: 720,
            display: "flex",
            flexDirection: "column",
            gap: 22,
          }}
        >
          {/* PROBLEM 1: MEV & STRATEGY LEAK */}
          <div
            style={{
              background: COLORS.obsidianCard,
              borderRadius: 30,
              padding: "30px 34px",
              border: "1.5px solid rgba(255,59,48,0.42)",
              boxShadow: "0 24px 64px rgba(0,0,0,0.45)",
              display: "flex",
              flexDirection: "column",
              gap: 16,
              opacity: card1,
              transform: `translateY(${interpolate(card1, [0, 1], [28, 0])}px)`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 24, fontWeight: 900 }}>1. Mempool &amp; DEX Bots Watch Everything</span>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 13,
                  fontWeight: 700,
                  background: COLORS.dangerSoft,
                  color: "#FF6961",
                  padding: "7px 14px",
                  borderRadius: 9999,
                }}
              >
                FRONT-RUN RISK
              </span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <div
                style={{
                  background: "rgba(255,255,255,0.04)",
                  borderRadius: 16,
                  padding: "16px 18px",
                  display: "flex",
                  justifyContent: "space-between",
                  fontFamily: FONTS.mono,
                  fontSize: 16,
                }}
              >
                <span style={{ color: "#9CA3AF" }}>Size</span>
                <span style={{ color: "#FF6961", fontWeight: 700 }}>$500 Public</span>
              </div>
              <div
                style={{
                  background: "rgba(255,255,255,0.04)",
                  borderRadius: 16,
                  padding: "16px 18px",
                  display: "flex",
                  justifyContent: "space-between",
                  fontFamily: FONTS.mono,
                  fontSize: 16,
                }}
              >
                <span style={{ color: "#9CA3AF" }}>Floor</span>
                <span style={{ color: "#FF6961", fontWeight: 700 }}>480 Exposed</span>
              </div>
            </div>
            <div
              style={{
                fontFamily: FONTS.mono,
                fontSize: 14,
                color: "#FCA5A5",
                opacity: botScan,
              }}
            >
              MEV bots sandwich limits · Competitor solvers copy bids
            </div>
          </div>

          {/* PROBLEM 2: RECIPIENT WALLET & GAS WALL */}
          <div
            style={{
              background: COLORS.obsidianCard,
              borderRadius: 30,
              padding: "30px 34px",
              border: "1.5px solid rgba(255,59,48,0.42)",
              boxShadow: "0 24px 64px rgba(0,0,0,0.45)",
              display: "flex",
              flexDirection: "column",
              gap: 16,
              opacity: card2,
              transform: `translateY(${interpolate(card2, [0, 1], [28, 0])}px)`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 24, fontWeight: 900 }}>2. Receivers Hit a Wallet &amp; Gas Wall</span>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 13,
                  fontWeight: 700,
                  background: COLORS.dangerSoft,
                  color: "#FF6961",
                  padding: "7px 14px",
                  borderRadius: 9999,
                }}
              >
                ONBOARDING DEAD END
              </span>
            </div>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontFamily: FONTS.mono, fontSize: 15 }}>
              <span style={{ background: "rgba(255,255,255,0.05)", padding: "10px 16px", borderRadius: 12, color: "#E5E7EB" }}>
                Need MetaMask Setup
              </span>
              <span style={{ background: "rgba(255,255,255,0.05)", padding: "10px 16px", borderRadius: 12, color: "#E5E7EB" }}>
                Need BNB Gas First
              </span>
              <span style={{ background: "rgba(255,255,255,0.05)", padding: "10px 16px", borderRadius: 12, color: "#FCA5A5" }}>
                Email/Address Graph Leaked
              </span>
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
