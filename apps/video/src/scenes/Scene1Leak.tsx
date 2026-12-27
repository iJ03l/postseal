import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PersistentCornerMark, StepHeader } from "../components/BrandMark";
import { COLORS, FONTS, SPRINGS } from "../theme";

const LEAK_ROWS = [
  { label: "Order Size", value: "500 cUSDT", at: 105 },
  { label: "Price Floor", value: "480 cBNB", at: 185 },
  { label: "Solver Bids", value: "EXPOSED", at: 255 },
  { label: "Recipient", value: "alice@gmail.com", at: 325 },
];

export const Scene1Leak: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const titleEnter = spring({ frame: frame - 8, fps, config: SPRINGS.snappy });
  const cardEnter = spring({ frame: frame - 18, fps, config: SPRINGS.gentle });
  const mevAlert = spring({ frame: Math.max(0, frame - 420), fps, config: SPRINGS.pop });
  const scanY = interpolate(frame, [420, 560], [-40, 440], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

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
        {/* LEFT KINETIC HEADLINE */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            gap: 28,
            transform: `translateY(${interpolate(titleEnter, [0, 1], [36, 0])}px)`,
            opacity: titleEnter,
          }}
        >
          <StepHeader dark step="THE ON-CHAIN THREAT" pillColor={COLORS.danger} />
          <h1
            style={{
              margin: 0,
              fontSize: 96,
              fontWeight: 900,
              lineHeight: 0.94,
              letterSpacing: "-0.045em",
            }}
          >
            PUBLIC INTENTS
            <br />
            <span style={{ color: COLORS.danger }}>LEAK EVERYTHING.</span>
          </h1>
          <p
            style={{
              margin: 0,
              maxWidth: 640,
              fontSize: 28,
              fontWeight: 500,
              lineHeight: 1.4,
              color: "rgba(255,255,255,0.72)",
            }}
          >
            Standard swaps and payment links broadcast sizes, reserve limits, solver quotes, and recipients directly onchain.
          </p>
        </div>

        {/* RIGHT OBSIDIAN LEAK MONITOR */}
        <div
          style={{
            width: 680,
            background: COLORS.obsidianCard,
            borderRadius: 34,
            padding: "36px 38px",
            border: `1.5px solid ${frame > 420 ? "rgba(255,59,48,0.55)" : "rgba(255,255,255,0.10)"}`,
            boxShadow: "0 32px 80px rgba(0,0,0,0.45)",
            position: "relative",
            overflow: "hidden",
            transform: `scale(${interpolate(cardEnter, [0, 1], [0.94, 1])})`,
            opacity: cardEnter,
          }}
        >
          {frame > 420 && frame < 570 && (
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: scanY,
                height: 3,
                background: `linear-gradient(90deg, transparent, ${COLORS.danger}, transparent)`,
                boxShadow: `0 0 24px ${COLORS.danger}`,
                pointerEvents: "none",
              }}
            />
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 24,
            }}
          >
            <span style={{ fontSize: 24, fontWeight: 900, letterSpacing: "-0.02em" }}>
              On-Chain Inspector
            </span>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 14,
                fontWeight: 700,
                padding: "8px 16px",
                borderRadius: 9999,
                background: COLORS.danger,
                color: "#FFFFFF",
                letterSpacing: "0.06em",
              }}
            >
              NORMAL DEX
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {LEAK_ROWS.map((row) => {
              const p = spring({ frame: Math.max(0, frame - row.at), fps, config: SPRINGS.pop });
              const active = frame >= row.at;
              return (
                <div
                  key={row.label}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    background: "rgba(255,255,255,0.04)",
                    padding: "18px 22px",
                    borderRadius: 18,
                    border: active ? "1px solid rgba(255,59,48,0.35)" : "1px solid transparent",
                    transform: `translateX(${interpolate(p, [0, 1], [18, 0])}px)`,
                    opacity: active ? Math.max(0.25, p) : 0.28,
                  }}
                >
                  <span style={{ fontSize: 20, fontWeight: 700, color: "#9AA1AC" }}>{row.label}</span>
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 17,
                      fontWeight: 700,
                      padding: "7px 15px",
                      borderRadius: 9999,
                      background: active ? COLORS.dangerSoft : "rgba(255,255,255,0.06)",
                      color: active ? "#FF6961" : "#6B7280",
                    }}
                  >
                    {active ? row.value : "SCANNING…"}
                  </span>
                </div>
              );
            })}
          </div>

          <div
            style={{
              marginTop: 22,
              padding: "16px 20px",
              borderRadius: 18,
              background: "rgba(255, 59, 48, 0.14)",
              border: "1px solid rgba(255, 59, 48, 0.4)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              fontFamily: FONTS.mono,
              fontSize: 15,
              fontWeight: 700,
              color: "#FF8A80",
              opacity: frame >= 420 ? mevAlert : 0,
              transform: `translateY(${interpolate(mevAlert, [0, 1], [10, 0])}px)`,
            }}
          >
            <span>MEV BOTS + WALLET GRAPH EXPOSED</span>
            <span>HIGH RISK</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
