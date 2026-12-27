import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PostsealJewel } from "../components/BrandMark";
import { COLORS, FONTS, SPRINGS } from "../theme";

export const Scene6Finale: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftEnter = spring({ frame: frame - 8, fps, config: SPRINGS.snappy });
  const c1 = spring({ frame: Math.max(0, frame - 55), fps, config: SPRINGS.pop });
  const c2 = spring({ frame: Math.max(0, frame - 205), fps, config: SPRINGS.pop });
  const c3 = spring({ frame: Math.max(0, frame - 365), fps, config: SPRINGS.pop });
  const ctaIn = spring({ frame: Math.max(0, frame - 45), fps, config: SPRINGS.snappy });
  const ctaPulse = spring({ frame: Math.max(0, frame - 515), fps, config: SPRINGS.pop });
  const pulseScale = frame >= 515 ? 1 + Math.sin(ctaPulse * Math.PI) * 0.045 : 1;

  const pillars = [
    {
      title: "BSC Testnet Live · Chain 97",
      detail: "PostsealSealedIntents: 0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA",
      tag: "VERIFIED E2E",
      prog: c1,
    },
    {
      title: "Drop-In Checkout · /embed.js",
      detail: '<script src=".../embed.js" data-amount="500"></script>',
      tag: "2-LINE INTEGRATIONS",
      prog: c2,
    },
    {
      title: "Mainnet Ready · ERC-7984 Wrapper",
      detail: "Swap faucetMint → ERC7984ERC20Wrapper for real BEP-20 USDT & BNB",
      tag: "NON-CUSTODIAL",
      prog: c3,
    },
  ];

  return (
    <AbsoluteFill style={{ fontFamily: FONTS.sans, color: COLORS.ink }}>
      <SkyBackdrop variant="light" speed={1.1} />

      <div
        style={{
          position: "relative",
          zIndex: 10,
          width: "100%",
          height: "100%",
          padding: "86px 84px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 64,
        }}
      >
        {/* LEFT BRAND + CTA */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            gap: 28,
            opacity: leftEnter,
            transform: `translateY(${interpolate(leftEnter, [0, 1], [32, 0])}px)`,
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 14,
              alignSelf: "flex-start",
              background: "#FFFFFF",
              padding: "10px 22px 10px 12px",
              borderRadius: 9999,
              boxShadow: "0 12px 30px rgba(0,0,0,0.06)",
            }}
          >
            <PostsealJewel size={44} />
            <span style={{ fontSize: 26, fontWeight: 900, letterSpacing: "-0.03em" }}>Postseal</span>
          </div>

          <h1
            style={{
              margin: 0,
              fontSize: 96,
              fontWeight: 900,
              lineHeight: 0.93,
              letterSpacing: "-0.045em",
            }}
          >
            PRIVATE SWAPS.
            <br />
            <span style={{ color: COLORS.green }}>BUILT FOR BNB.</span>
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
            Encrypted orders, blind solver auctions, and zero-gas payouts running today on Zama fhEVM and Free Cloudflare Workers.
          </p>

          <div
            style={{
              alignSelf: "flex-start",
              marginTop: 8,
              background: COLORS.ink,
              color: "#FFFFFF",
              borderRadius: 9999,
              padding: "20px 34px",
              display: "inline-flex",
              alignItems: "center",
              gap: 16,
              boxShadow:
                frame >= 515
                  ? "0 0 0 6px rgba(0, 214, 50, 0.35), 0 20px 48px rgba(0,0,0,0.18)"
                  : "0 20px 48px rgba(0,0,0,0.16)",
              transform: `scale(${interpolate(ctaIn, [0, 1], [0.92, 1]) * pulseScale})`,
              opacity: ctaIn,
            }}
          >
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: "50%",
                background: COLORS.green,
                display: "inline-block",
              }}
            />
            <span style={{ fontFamily: FONTS.mono, fontSize: 21, fontWeight: 700 }}>
              postseal-sealed-intents.idahorjoel.workers.dev
            </span>
          </div>
        </div>

        {/* RIGHT PROOF STACK */}
        <div
          style={{
            width: 680,
            display: "flex",
            flexDirection: "column",
            gap: 20,
          }}
        >
          {pillars.map((item) => (
            <div
              key={item.title}
              style={{
                background: "#FFFFFF",
                borderRadius: 28,
                padding: "28px 32px",
                border: "1px solid rgba(0,0,0,0.06)",
                boxShadow: "0 20px 54px rgba(0,0,0,0.07)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
                opacity: item.prog,
                transform: `translateX(${interpolate(item.prog, [0, 1], [36, 0])}px)`,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 25, fontWeight: 900, letterSpacing: "-0.02em" }}>{item.title}</span>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 13,
                    fontWeight: 700,
                    background: COLORS.greenSoft,
                    color: COLORS.greenHover,
                    padding: "6px 14px",
                    borderRadius: 9999,
                  }}
                >
                  {item.tag}
                </span>
              </div>
              <div
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 15.5,
                  color: "#4B5563",
                  wordBreak: "break-all",
                }}
              >
                {item.detail}
              </div>
            </div>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};
