import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PostsealJewel } from "../components/BrandMark";
import { COLORS, FONTS, SPRINGS } from "../theme";

export const Scene2Hero: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoPop = spring({ frame: frame - 8, fps, config: SPRINGS.pop });
  const headline = spring({ frame: Math.max(0, frame - 32), fps, config: SPRINGS.snappy });
  const card1 = spring({ frame: Math.max(0, frame - 115), fps, config: SPRINGS.pop });
  const card2 = spring({ frame: Math.max(0, frame - 270), fps, config: SPRINGS.pop });

  return (
    <AbsoluteFill style={{ fontFamily: FONTS.sans, color: COLORS.ink }}>
      <SkyBackdrop variant="light" speed={1.2} />

      <div
        style={{
          position: "relative",
          zIndex: 10,
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "0 84px",
          textAlign: "center",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 16,
            background: "#FFFFFF",
            padding: "12px 26px 12px 14px",
            borderRadius: 9999,
            boxShadow: "0 16px 40px rgba(0,0,0,0.08)",
            marginBottom: 34,
            transform: `scale(${logoPop})`,
            opacity: logoPop,
          }}
        >
          <PostsealJewel size={48} />
          <span style={{ fontSize: 30, fontWeight: 900, letterSpacing: "-0.03em" }}>Postseal</span>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
            opacity: headline,
            transform: `translateY(${interpolate(headline, [0, 1], [34, 0])}px)`,
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              fontSize: 118,
              fontWeight: 900,
              lineHeight: 0.94,
              letterSpacing: "-0.045em",
            }}
          >
            PRIVATE SW
            <svg width="96" height="96" viewBox="0 0 64 64" fill="none" style={{ margin: "0 5px" }}>
              <rect x="6" y="6" width="52" height="52" rx="16" fill={COLORS.green} />
              <path d="M32 16L46 48H37.8L35 41H29L26.2 48H18L32 16ZM32 26.5L30 34H34L32 26.5Z" fill="#FFFFFF" />
            </svg>
            PS
          </div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              fontSize: 118,
              fontWeight: 900,
              lineHeight: 0.94,
              letterSpacing: "-0.045em",
            }}
          >
            T
            <svg width="92" height="92" viewBox="0 0 64 64" fill="none" style={{ margin: "0 5px" }}>
              <circle cx="32" cy="34" r="24" stroke={COLORS.ink} strokeWidth="11" />
              <rect x="27" y="25" width="10" height="16" rx="5" fill={COLORS.green} />
            </svg>
            &nbsp;ANY&nbsp;
            <svg width="96" height="96" viewBox="0 0 64 64" fill="none" style={{ margin: "0 5px" }}>
              <rect x="6" y="8" width="52" height="48" rx="15" fill={COLORS.green} />
              <path d="M21 20H44M21 32H39M21 44H44" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
              <path d="M21 20V44" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
            </svg>
            MAIL
          </div>
        </div>

        {/* TWO SOLUTION PILLARS SOLVING SCENE 1 */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 24,
            marginTop: 46,
            width: 1120,
            textAlign: "left",
          }}
        >
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: 26,
              padding: "26px 30px",
              border: `1.5px solid ${COLORS.greenBorder}`,
              boxShadow: "0 18px 46px rgba(0,0,0,0.06)",
              opacity: card1,
              transform: `translateY(${interpolate(card1, [0, 1], [24, 0])}px)`,
            }}
          >
            <div style={{ fontFamily: FONTS.mono, fontSize: 13, fontWeight: 700, color: COLORS.greenHover }}>
              SOLUTION 01 · ZAMA FHEVM
            </div>
            <div style={{ fontSize: 28, fontWeight: 900, marginTop: 8 }}>Encrypted End to End</div>
            <div style={{ fontSize: 19, color: COLORS.muted, fontWeight: 500, marginTop: 6 }}>
              Order amounts, price floors, and solver quotes stay encrypted on BNB Chain.
            </div>
          </div>

          <div
            style={{
              background: COLORS.obsidian,
              color: "#FFFFFF",
              borderRadius: 26,
              padding: "26px 30px",
              boxShadow: "0 18px 46px rgba(0,0,0,0.16)",
              opacity: card2,
              transform: `translateY(${interpolate(card2, [0, 1], [24, 0])}px)`,
            }}
          >
            <div style={{ fontFamily: FONTS.mono, fontSize: 13, fontWeight: 700, color: COLORS.green }}>
              SOLUTION 02 · CLOUDFLARE GO WASM
            </div>
            <div style={{ fontSize: 28, fontWeight: 900, marginTop: 8 }}>Claim to Any 0x · 0 Gas</div>
            <div style={{ fontSize: 19, color: "#D1D5DB", fontWeight: 500, marginTop: 6 }}>
              Recipients paste one claim link with no wallet connection or tBNB required.
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
