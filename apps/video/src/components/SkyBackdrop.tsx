import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { COLORS } from "../theme";

const CLOUD_PATH =
  "M56 122H302C329.614 122 352 99.6142 352 72C352 46.5356 332.97 25.5159 308.288 22.3935C298.662 9.0185 282.931 0.300003 265.15 0.300003C241.069 0.300003 220.692 16.2597 214.115 38.2211C206.316 33.0306 196.953 30 186.885 30C160.992 30 140 50.9917 140 76.8846C140 77.5082 140.012 78.1289 140.036 78.7465C132.681 74.4557 124.132 72 115 72C87.3858 72 65 94.3858 65 122H56Z";

export const SkyBackdrop: React.FC<{ variant?: "light" | "obsidian"; speed?: number }> = ({
  variant = "light",
  speed = 1,
}) => {
  const frame = useCurrentFrame();

  if (variant === "obsidian") {
    const pulse = interpolate(Math.sin(frame / 45), [-1, 1], [0.14, 0.22]);
    return (
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 68% 42%, rgba(0, 214, 50, ${pulse}) 0%, rgba(13, 14, 16, 0.98) 56%, #090A0C 100%)`,
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)",
            backgroundSize: "72px 72px",
          }}
        />
      </AbsoluteFill>
    );
  }

  const c1X = interpolate(frame * speed, [0, 900], [-320, 2100]);
  const c2X = interpolate(frame * speed, [0, 900], [1180, -380]);
  const c3X = interpolate(frame * speed, [0, 900], [280, 1980]);

  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(170deg, ${COLORS.skyTop} 0%, ${COLORS.skyMid} 48%, ${COLORS.white} 100%)`,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: -180,
          left: "50%",
          transform: "translateX(-50%)",
          width: 1100,
          height: 540,
          background: "radial-gradient(circle, rgba(0, 214, 50, 0.20) 0%, transparent 68%)",
        }}
      />
      <svg
        width="440"
        height="172"
        viewBox="0 0 360 140"
        fill="none"
        style={{ position: "absolute", top: 56, transform: `translateX(${c1X}px)`, opacity: 0.9 }}
      >
        <path d={CLOUD_PATH} fill="#FFFFFF" />
      </svg>
      <svg
        width="360"
        height="140"
        viewBox="0 0 360 140"
        fill="none"
        style={{ position: "absolute", top: 210, transform: `translateX(${c2X}px)`, opacity: 0.72 }}
      >
        <path d={CLOUD_PATH} fill="#FFFFFF" />
      </svg>
      <svg
        width="480"
        height="186"
        viewBox="0 0 360 140"
        fill="none"
        style={{ position: "absolute", bottom: 90, transform: `translateX(${c3X}px)`, opacity: 0.65 }}
      >
        <path d={CLOUD_PATH} fill="#FFFFFF" />
      </svg>
    </AbsoluteFill>
  );
};
