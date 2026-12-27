import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PostsealJewel } from "../components/BrandMark";
import { COLORS, FONTS, SPRINGS } from "../theme";

export const Scene2Hero: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoPop = spring({ frame: frame - 10, fps, config: SPRINGS.pop });
  const line1 = spring({ frame: Math.max(0, frame - 68), fps, config: SPRINGS.snappy });
  const line2 = spring({ frame: Math.max(0, frame - 135), fps, config: SPRINGS.snappy });
  const subFade = spring({ frame: Math.max(0, frame - 210), fps, config: SPRINGS.gentle });
  const badges = [
    { label: "BNB Chain · ID 97", at: 280, green: false },
    { label: "Zama fhEVM", at: 325, green: true },
    { label: "0-Gas Claim", at: 370, green: false },
  ];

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
          padding: "0 90px",
          textAlign: "center",
        }}
      >
        {/* Jewel Brand Header */}
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 18,
            background: "#FFFFFF",
            padding: "14px 28px 14px 16px",
            borderRadius: 9999,
            boxShadow: "0 18px 46px rgba(0,0,0,0.08)",
            marginBottom: 44,
            transform: `scale(${logoPop})`,
            opacity: logoPop,
          }}
        >
          <PostsealJewel size={56} />
          <span style={{ fontSize: 34, fontWeight: 900, letterSpacing: "-0.03em" }}>Postseal</span>
        </div>

        {/* Kinetic Hero Display Typography with Exact Icon Letters */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              fontSize: 132,
              fontWeight: 900,
              lineHeight: 0.94,
              letterSpacing: "-0.045em",
              opacity: line1,
              transform: `translateY(${interpolate(line1, [0, 1], [44, 0])}px)`,
            }}
          >
            PRIVATE SW
            <svg width="108" height="108" viewBox="0 0 64 64" fill="none" style={{ margin: "0 6px" }}>
              <rect x="6" y="6" width="52" height="52" rx="16" fill={COLORS.green} />
              <path
                d="M32 16L46 48H37.8L35 41H29L26.2 48H18L32 16ZM32 26.5L30 34H34L32 26.5Z"
                fill="#FFFFFF"
              />
            </svg>
            PS
          </div>

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              fontSize: 132,
              fontWeight: 900,
              lineHeight: 0.94,
              letterSpacing: "-0.045em",
              opacity: line2,
              transform: `translateY(${interpolate(line2, [0, 1], [44, 0])}px)`,
            }}
          >
            T
            <svg width="104" height="104" viewBox="0 0 64 64" fill="none" style={{ margin: "0 6px" }}>
              <circle cx="32" cy="34" r="24" stroke={COLORS.ink} strokeWidth="11" />
              <rect x="27" y="25" width="10" height="16" rx="5" fill={COLORS.green} />
            </svg>
            &nbsp;ANY&nbsp;
            <svg width="108" height="108" viewBox="0 0 64 64" fill="none" style={{ margin: "0 6px" }}>
              <rect x="6" y="8" width="52" height="48" rx="15" fill={COLORS.green} />
              <path d="M21 20H44M21 32H39M21 44H44" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
              <path d="M21 20V44" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
            </svg>
            MAIL
          </div>
        </div>

        <p
          style={{
            marginTop: 34,
            maxWidth: 900,
            fontSize: 32,
            fontWeight: 700,
            lineHeight: 1.38,
            color: "#374151",
            opacity: subFade,
            transform: `translateY(${interpolate(subFade, [0, 1], [18, 0])}px)`,
          }}
        >
          Private BNB Chain payments &amp; blind solver swaps — zero leaks onchain.
        </p>

        <div style={{ display: "flex", gap: 16, marginTop: 36 }}>
          {badges.map((b) => {
            const pop = spring({ frame: Math.max(0, frame - b.at), fps, config: SPRINGS.pop });
            return (
              <span
                key={b.label}
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 18,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  padding: "14px 26px",
                  borderRadius: 9999,
                  background: b.green ? COLORS.green : COLORS.ink,
                  color: "#FFFFFF",
                  boxShadow: "0 12px 30px rgba(0,0,0,0.10)",
                  transform: `scale(${pop})`,
                  opacity: pop,
                }}
              >
                {b.label}
              </span>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};
