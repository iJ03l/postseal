import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PersistentCornerMark, StepHeader } from "../components/BrandMark";
import { COLORS, FONTS, SPRINGS } from "../theme";

export const Scene5GaslessClaim: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftEnter = spring({ frame: frame - 8, fps, config: SPRINGS.snappy });
  const cardEnter = spring({ frame: frame - 18, fps, config: SPRINGS.gentle });
  const linkTyped = frame >= 210;
  const addrTyped = frame >= 315;
  const relayActive = spring({ frame: Math.max(0, frame - 425), fps, config: SPRINGS.pop });
  const zeroLeakStamp = spring({ frame: Math.max(0, frame - 545), fps, config: SPRINGS.pop });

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
            flex: 0.95,
            display: "flex",
            flexDirection: "column",
            gap: 24,
            opacity: leftEnter,
            transform: `translateY(${interpolate(leftEnter, [0, 1], [34, 0])}px)`,
          }}
        >
          <StepHeader step="STEP 03 · ZERO-WALLET CLAIM" />
          <h1
            style={{
              margin: 0,
              fontSize: 88,
              fontWeight: 900,
              lineHeight: 0.94,
              letterSpacing: "-0.045em",
            }}
          >
            ONE LINK.
            <br />
            <span style={{ color: COLORS.green }}>ZERO GAS.</span>
          </h1>
          <p
            style={{
              margin: 0,
              maxWidth: 610,
              fontSize: 27,
              fontWeight: 500,
              lineHeight: 1.4,
              color: "#374151",
            }}
          >
            Recipients never connect a wallet or hold tBNB. Paste the claim link and any 0x address — the Go WASM relayer handles verification and gas.
          </p>

          <div
            style={{
              background: COLORS.obsidian,
              color: "#FFFFFF",
              borderRadius: 24,
              padding: "22px 26px",
              display: "flex",
              flexDirection: "column",
              gap: 10,
              opacity: relayActive,
              transform: `translateY(${interpolate(relayActive, [0, 1], [16, 0])}px)`,
            }}
          >
            <div style={{ fontFamily: FONTS.mono, fontSize: 15, fontWeight: 700, color: COLORS.green }}>
              CLOUDFLARE GO WASM · /api/claim/relay
            </div>
            <div style={{ fontFamily: FONTS.mono, fontSize: 15, color: "#E5E7EB" }}>
              Verifies preimage / Google RS256 JWKS → signs EIP-191 attestation
            </div>
            <div
              style={{
                marginTop: 4,
                fontFamily: FONTS.mono,
                fontSize: 16,
                fontWeight: 700,
                color: "#86EFAC",
                opacity: zeroLeakStamp,
              }}
            >
              BSCSCAN CALLDATA: 0 BYTES EMAIL · 0 BYTES SALT ✓
            </div>
          </div>
        </div>

        {/* RIGHT MINIMAL CLAIM CARD */}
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
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 22, fontWeight: 900 }}>Claim Payout</span>
            <div style={{ display: "flex", gap: 8 }}>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 13,
                  fontWeight: 700,
                  background: COLORS.greenSoft,
                  color: COLORS.greenHover,
                  padding: "7px 14px",
                  borderRadius: 9999,
                }}
              >
                0 tBNB NEEDED
              </span>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 13,
                  fontWeight: 700,
                  background: COLORS.surface,
                  color: COLORS.ink,
                  padding: "7px 14px",
                  borderRadius: 9999,
                }}
              >
                NO METAMASK
              </span>
            </div>
          </div>

          <div
            style={{
              background: COLORS.greenSoft,
              border: `1.5px solid ${COLORS.greenBorder}`,
              borderRadius: 16,
              padding: "13px 18px",
              textAlign: "center",
              fontSize: 16,
              fontWeight: 700,
            }}
          >
            From Escrow #6 <span style={{ color: COLORS.greenHover }}>→</span> 0-Gas Relayer{" "}
            <span style={{ color: COLORS.greenHover }}>→</span> Deliver to{" "}
            <strong>{addrTyped ? "0x1111…dEaD" : "Any 0x"}</strong>
          </div>

          <div
            style={{
              background: COLORS.surface,
              borderRadius: 18,
              padding: "18px 22px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 16,
              border: linkTyped ? `1.5px solid ${COLORS.green}` : "1.5px solid transparent",
            }}
          >
            <span style={{ fontSize: 17, fontWeight: 700, color: COLORS.muted, whiteSpace: "nowrap" }}>
              Claim Link
            </span>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 15,
                fontWeight: 700,
                color: linkTyped ? COLORS.ink : "#9CA3AF",
              }}
            >
              {linkTyped ? "https://…/#intent=6&salt=0x8dcb…" : "Paste claim link…"}
            </span>
          </div>

          <div
            style={{
              background: COLORS.surface,
              borderRadius: 18,
              padding: "18px 22px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 16,
              border: addrTyped ? `1.5px solid ${COLORS.green}` : "1.5px solid transparent",
            }}
          >
            <span style={{ fontSize: 17, fontWeight: 700, color: COLORS.muted, whiteSpace: "nowrap" }}>
              Deliver To
            </span>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 16,
                fontWeight: 700,
                color: addrTyped ? COLORS.ink : "#9CA3AF",
              }}
            >
              {addrTyped ? "0x1111…1111dEaD" : "Any 0x address"}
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
              boxShadow: frame >= 425 ? "0 16px 38px rgba(0, 214, 50, 0.35)" : "none",
            }}
          >
            {frame >= 545 ? "Delivered to 0x1111…dEaD (0 Gas) ✓" : "Claim Privately (0 Gas)"}
          </div>

          <div
            style={{
              background: "#E8FAEC",
              border: `1.5px solid ${COLORS.green}`,
              borderRadius: 18,
              padding: "14px 18px",
              fontFamily: FONTS.mono,
              fontSize: 15,
              fontWeight: 700,
              color: "#008A20",
              textAlign: "center",
              opacity: zeroLeakStamp,
              transform: `scale(${interpolate(zeroLeakStamp, [0, 1], [0.92, 1])})`,
            }}
          >
            tx 0xe6ab8426014e… · claimWithAttestation()
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
