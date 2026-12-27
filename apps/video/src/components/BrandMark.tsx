import React from "react";
import { COLORS, FONTS } from "../theme";

export const PostsealJewel: React.FC<{ size?: number }> = ({ size = 64 }) => (
  <svg width={size} height={size} viewBox="0 0 96 96" fill="none">
    <rect width="96" height="96" rx="24" fill={COLORS.green} />
    <path
      d="M26 30C26 26.6863 28.6863 24 32 24H64C67.3137 24 70 26.6863 70 30V54C70 57.3137 67.3137 60 64 60H43L31 72V60H32C28.6863 60 26 57.3137 26 54V30Z"
      fill="#FFFFFF"
    />
    <rect x="42" y="34" width="12" height="15" rx="6" stroke={COLORS.green} strokeWidth="4.5" />
    <path d="M38 42H58V52C58 53.6569 56.6569 55 55 55H41C39.3431 55 38 53.6569 38 52V42Z" fill={COLORS.green} />
  </svg>
);

export const StepHeader: React.FC<{
  dark?: boolean;
  step: string;
  pillColor?: string;
}> = ({ dark = false, step, pillColor = COLORS.green }) => (
  <div
    style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 12,
      padding: "10px 20px",
      borderRadius: 9999,
      background: dark ? "rgba(255,255,255,0.08)" : "#FFFFFF",
      border: `1.5px solid ${dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.08)"}`,
      fontFamily: FONTS.mono,
      fontSize: 16,
      fontWeight: 700,
      letterSpacing: "0.09em",
      textTransform: "uppercase",
      color: dark ? "#E5F9EA" : COLORS.ink,
      alignSelf: "flex-start",
      boxShadow: dark ? "none" : "0 8px 24px rgba(0,0,0,0.05)",
    }}
  >
    <span
      style={{
        width: 10,
        height: 10,
        borderRadius: "50%",
        background: pillColor,
        display: "inline-block",
      }}
    />
    {step}
  </div>
);

export const PersistentCornerMark: React.FC<{ dark?: boolean }> = ({ dark = false }) => (
  <div
    style={{
      position: "absolute",
      top: 42,
      left: 68,
      right: 68,
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      pointerEvents: "none",
      zIndex: 20,
    }}
  >
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <PostsealJewel size={40} />
      <span
        style={{
          fontFamily: FONTS.sans,
          fontWeight: 900,
          fontSize: 25,
          letterSpacing: "-0.03em",
          color: dark ? "#FFFFFF" : COLORS.ink,
        }}
      >
        Postseal
      </span>
    </div>
    <div
      style={{
        fontFamily: FONTS.mono,
        fontSize: 15,
        fontWeight: 700,
        letterSpacing: "0.08em",
        color: dark ? "rgba(255,255,255,0.72)" : COLORS.muted,
        background: dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.86)",
        padding: "8px 18px",
        borderRadius: 9999,
        border: `1px solid ${dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.07)"}`,
      }}
    >
      BSC TESTNET · ZAMA FHEVM
    </div>
  </div>
);
