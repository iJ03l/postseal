import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PersistentCornerMark, StepHeader } from "../components/BrandMark";
import { COLORS, FONTS, SPRINGS } from "../theme";

export const Scene3PayEncrypt: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftEnter = spring({ frame: frame - 8, fps, config: SPRINGS.snappy });
  const cardEnter = spring({ frame: frame - 18, fps, config: SPRINGS.gentle });
  const switchToBnb = frame >= 95 && frame < 190;
  const inSym = switchToBnb ? "cBNB" : "cUSDT";
  const outSym = switchToBnb ? "cUSDT" : "cBNB";

  const encryptProgress = spring({ frame: Math.max(0, frame - 350), fps, config: SPRINGS.snappy });
  const commitProgress = spring({ frame: Math.max(0, frame - 495), fps, config: SPRINGS.snappy });
  const encrypted = frame >= 365;
  const committed = frame >= 505;

  const amountVal = Math.round(
    interpolate(frame, [45, 220], [100, 500], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  );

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
          padding: "130px 76px 76px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 64,
        }}
      >
        {/* LEFT COPY */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            gap: 24,
            opacity: leftEnter,
            transform: `translateY(${interpolate(leftEnter, [0, 1], [32, 0])}px)`,
          }}
        >
          <StepHeader step="STEP 01 · PICK & ENCRYPT" />
          <h1
            style={{
              margin: 0,
              fontSize: 88,
              fontWeight: 900,
              lineHeight: 0.94,
              letterSpacing: "-0.045em",
            }}
          >
            CLIENT-SIDE FHE.
            <br />
            <span style={{ color: COLORS.green }}>ZERO PLAINTEXT.</span>
          </h1>
          <p
            style={{
              margin: 0,
              maxWidth: 620,
              fontSize: 27,
              fontWeight: 500,
              lineHeight: 1.4,
              color: "#374151",
            }}
          >
            Select cUSDT or cBNB, set your floor, and enter any recipient. Handles encrypt inside your browser via @zama-fhe/sdk before hitting BSC.
          </p>

          <div
            style={{
              marginTop: 8,
              background: COLORS.obsidian,
              color: "#FFFFFF",
              borderRadius: 22,
              padding: "20px 26px",
              display: "flex",
              flexDirection: "column",
              gap: 10,
              fontFamily: FONTS.mono,
              fontSize: 16,
              opacity: encryptProgress,
              transform: `translateY(${interpolate(encryptProgress, [0, 1], [16, 0])}px)`,
            }}
          >
            <div style={{ color: COLORS.green, fontWeight: 700 }}>
              ZAMA FHEVM HANDLES LOCKED ONCHAIN
            </div>
            <div style={{ color: "#D1D5DB" }}>amountIn: euint64 0x05f9da89ef6e8acf…</div>
            <div style={{ color: "#D1D5DB" }}>minOut:   euint64 0x19d4000b3165fe8b…</div>
            <div style={{ color: committed ? "#00D632" : "#6B7280" }}>
              commit:   sha256("postseal-email-v1" || salt || email)
            </div>
          </div>
        </div>

        {/* RIGHT ANIMATED CASH APP PAY CARD */}
        <div
          style={{
            width: 660,
            background: "#FFFFFF",
            borderRadius: 34,
            padding: "36px 38px",
            border: "1px solid rgba(0,0,0,0.06)",
            boxShadow: "0 28px 72px rgba(0,0,0,0.09)",
            display: "flex",
            flexDirection: "column",
            gap: 20,
            transform: `scale(${interpolate(cardEnter, [0, 1], [0.94, 1])})`,
            opacity: cardEnter,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              background: COLORS.surface,
              padding: "12px 18px",
              borderRadius: 18,
              fontSize: 16,
              fontWeight: 700,
              color: COLORS.muted,
            }}
          >
            <span>
              {inSym} Bal <strong style={{ color: COLORS.ink, fontWeight: 900, marginLeft: 6 }}>1,000</strong>
            </span>
            <span
              style={{
                background: COLORS.white,
                padding: "6px 14px",
                borderRadius: 9999,
                color: COLORS.ink,
                fontSize: 14,
              }}
            >
              Temp Wallet · 0xF932…
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 18,
              padding: "14px 0 4px",
            }}
          >
            <span
              style={{
                fontSize: encrypted ? 38 : 84,
                fontWeight: 900,
                letterSpacing: "-0.04em",
                fontFamily: encrypted ? FONTS.mono : FONTS.sans,
                color: encrypted ? COLORS.greenHover : COLORS.ink,
                background: encrypted ? COLORS.greenSoft : "transparent",
                padding: encrypted ? "12px 22px" : 0,
                borderRadius: 18,
              }}
            >
              {encrypted ? "euint64 0x05f9…" : amountVal}
            </span>
            <span
              style={{
                background: switchToBnb ? COLORS.green : COLORS.surface,
                color: switchToBnb ? "#FFFFFF" : COLORS.ink,
                padding: "12px 22px",
                borderRadius: 9999,
                fontSize: 22,
                fontWeight: 900,
                border: "1px solid rgba(0,0,0,0.08)",
              }}
            >
              {inSym} ▾
            </span>
          </div>

          <div
            style={{
              background: COLORS.greenSoft,
              border: `1.5px solid ${COLORS.greenBorder}`,
              borderRadius: 16,
              padding: "12px 18px",
              textAlign: "center",
              fontSize: 16,
              fontWeight: 700,
              color: COLORS.ink,
            }}
          >
            From Temp ({inSym}) <span style={{ color: COLORS.greenHover }}>→</span> Sealed Escrow{" "}
            <span style={{ color: COLORS.greenHover }}>→</span> To alice@gmail.com ({outSym})
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              background: COLORS.surface,
              padding: "16px 20px",
              borderRadius: 18,
              fontSize: 18,
              fontWeight: 700,
            }}
          >
            <span style={{ color: COLORS.muted }}>Min Receive ({outSym})</span>
            <span
              style={{
                fontFamily: encrypted ? FONTS.mono : FONTS.sans,
                color: encrypted ? COLORS.greenHover : COLORS.ink,
              }}
            >
              {encrypted ? "euint64 0x19d4…" : "480"}
            </span>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              background: COLORS.surface,
              padding: "16px 20px",
              borderRadius: 18,
              fontSize: 18,
              fontWeight: 700,
            }}
          >
            <span style={{ color: COLORS.muted }}>Send To</span>
            <span
              style={{
                fontFamily: committed ? FONTS.mono : FONTS.sans,
                color: committed ? COLORS.greenHover : COLORS.ink,
              }}
            >
              {committed ? "sha256 0x16997bc0…" : "alice@gmail.com"}
            </span>
          </div>

          <div
            style={{
              background: COLORS.green,
              color: "#FFFFFF",
              borderRadius: 9999,
              padding: "20px",
              textAlign: "center",
              fontSize: 22,
              fontWeight: 900,
            }}
          >
            {committed ? "Intent #6 Sealed Onchain ✓" : "Pay & Convert Privately"}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
