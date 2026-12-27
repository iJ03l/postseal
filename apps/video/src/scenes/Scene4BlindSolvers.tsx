import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SkyBackdrop } from "../components/SkyBackdrop";
import { PersistentCornerMark, StepHeader } from "../components/BrandMark";
import { COLORS, FONTS, SPRINGS } from "../theme";

export const Scene4BlindSolvers: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftEnter = spring({ frame: frame - 8, fps, config: SPRINGS.snappy });
  const solverA = spring({ frame: Math.max(0, frame - 65), fps, config: SPRINGS.snappy });
  const solverB = spring({ frame: Math.max(0, frame - 120), fps, config: SPRINGS.snappy });
  const compPop = spring({ frame: Math.max(0, frame - 220), fps, config: SPRINGS.pop });
  const settledPop = spring({ frame: Math.max(0, frame - 375), fps, config: SPRINGS.pop });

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
        {/* LEFT COPY */}
        <div
          style={{
            flex: 0.95,
            display: "flex",
            flexDirection: "column",
            gap: 26,
            opacity: leftEnter,
            transform: `translateY(${interpolate(leftEnter, [0, 1], [34, 0])}px)`,
          }}
        >
          <StepHeader dark step="STEP 02 · BLIND SOLVERS" />
          <h1
            style={{
              margin: 0,
              fontSize: 88,
              fontWeight: 900,
              lineHeight: 0.94,
              letterSpacing: "-0.045em",
            }}
          >
            BLIND QUOTES.
            <br />
            <span style={{ color: COLORS.green }}>FHE SETTLEMENT.</span>
          </h1>
          <p
            style={{
              margin: 0,
              maxWidth: 610,
              fontSize: 27,
              fontWeight: 500,
              lineHeight: 1.42,
              color: "rgba(255,255,255,0.75)",
            }}
          >
            Registered solvers submit competing encrypted bids without seeing size, floor, or rival quotes. settleIntent() resolves the winner branchlessly inside Zama fhEVM.
          </p>
        </div>

        {/* RIGHT HOMOMORPHIC AUCTION ENGINE */}
        <div
          style={{
            flex: 1.05,
            display: "flex",
            flexDirection: "column",
            gap: 18,
          }}
        >
          {/* SOLVER CARDS ROW */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>
            {[
              { name: "Solver A", addr: "0x18AF…B03D", handle: "0x8208d32f…", prog: solverA },
              { name: "Solver B", addr: "0xcB17…A1f1", handle: "0x5eb3ee54…", prog: solverB },
            ].map((s) => (
              <div
                key={s.name}
                style={{
                  background: COLORS.obsidianCard,
                  borderRadius: 26,
                  padding: "24px 26px",
                  border: "1.5px solid rgba(255,255,255,0.10)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                  opacity: s.prog,
                  transform: `translateY(${interpolate(s.prog, [0, 1], [24, 0])}px)`,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 22, fontWeight: 900 }}>{s.name}</span>
                  <span style={{ fontFamily: FONTS.mono, fontSize: 13, color: "#9CA3AF" }}>{s.addr}</span>
                </div>
                <div
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 16,
                    fontWeight: 700,
                    color: COLORS.green,
                    background: "rgba(0, 214, 50, 0.12)",
                    border: "1px solid rgba(0, 214, 50, 0.28)",
                    borderRadius: 14,
                    padding: "12px 14px",
                  }}
                >
                  quote: euint64 {s.handle}
                </div>
                <div style={{ fontFamily: FONTS.mono, fontSize: 13, color: "#9CA3AF" }}>
                  RIVAL QUOTES: UNREADABLE
                </div>
              </div>
            ))}
          </div>

          {/* FHE COMPARATOR CORE */}
          <div
            style={{
              background: "#111A14",
              borderRadius: 28,
              padding: "26px 30px",
              border: `2px solid ${COLORS.green}`,
              boxShadow: "0 20px 60px rgba(0, 214, 50, 0.14)",
              display: "flex",
              flexDirection: "column",
              gap: 14,
              opacity: compPop,
              transform: `scale(${interpolate(compPop, [0, 1], [0.94, 1])})`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontFamily: FONTS.mono, fontSize: 15, fontWeight: 700, color: COLORS.green }}>
                ZAMA FHEVM · settleIntent()
              </span>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 13,
                  background: COLORS.green,
                  color: "#000000",
                  padding: "6px 14px",
                  borderRadius: 9999,
                  fontWeight: 700,
                }}
              >
                SINGLE-TX ATOMIC
              </span>
            </div>
            <div style={{ fontFamily: FONTS.mono, fontSize: 18, color: "#E5E7EB", lineHeight: 1.5 }}>
              bestQuote = FHE.select(FHE.gt(quote, best), quote, best);
              <br />
              meetsFloor = FHE.ge(bestQuote, intent.minAmountOut);
            </div>
          </div>

          {/* SETTLED OUTPUT BADGE */}
          <div
            style={{
              background: COLORS.obsidianCard,
              borderRadius: 24,
              padding: "22px 28px",
              border: "1.5px solid rgba(255,255,255,0.12)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              opacity: settledPop,
              transform: `translateY(${interpolate(settledPop, [0, 1], [18, 0])}px)`,
            }}
          >
            <div>
              <div style={{ fontSize: 20, fontWeight: 900 }}>Winner Paid Privately (ERC-7984)</div>
              <div style={{ fontFamily: FONTS.mono, fontSize: 14, color: "#9CA3AF", marginTop: 4 }}>
                Losing bids never decrypted · Hidden floor untouched
              </div>
            </div>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 16,
                fontWeight: 700,
                background: COLORS.greenSoft,
                color: COLORS.green,
                border: `1px solid ${COLORS.greenBorder}`,
                padding: "10px 18px",
                borderRadius: 9999,
              }}
            >
              0x2d7954b5…
            </span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
