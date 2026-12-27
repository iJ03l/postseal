import React from "react";
import { OffthreadVideo, staticFile } from "remotion";
import { COLORS, FONTS } from "../theme";

export const BrowserFrame: React.FC<{
  videoSrc: string;
  width?: number;
  height?: number;
  playbackRate?: number;
  badgeText?: string;
  urlText?: string;
}> = ({
  videoSrc,
  width = 1136,
  height = 710,
  playbackRate = 1,
  badgeText = "LIVE BSC TESTNET",
  urlText = "https://postseal-sealed-intents.idahorjoel.workers.dev",
}) => {
  const barHeight = 46;
  return (
    <div
      style={{
        width,
        background: "#FFFFFF",
        borderRadius: 26,
        overflow: "hidden",
        border: "1.5px solid rgba(0, 0, 0, 0.10)",
        boxShadow: "0 32px 84px rgba(0, 0, 0, 0.18), 0 4px 16px rgba(0, 0, 0, 0.06)",
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
      }}
    >
      {/* Sleek Browser Chrome */}
      <div
        style={{
          height: barHeight,
          background: "#F7F8F9",
          borderBottom: "1px solid rgba(0, 0, 0, 0.07)",
          padding: "0 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 14,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 11, height: 11, borderRadius: "50%", background: "#FF5F56" }} />
          <span style={{ width: 11, height: 11, borderRadius: "50%", background: "#FFBD2E" }} />
          <span style={{ width: 11, height: 11, borderRadius: "50%", background: "#27C93F" }} />
        </div>

        <div
          style={{
            flex: 1,
            maxWidth: 620,
            background: "#FFFFFF",
            border: "1px solid rgba(0,0,0,0.08)",
            borderRadius: 9999,
            padding: "5px 16px",
            fontFamily: FONTS.mono,
            fontSize: 13,
            fontWeight: 500,
            color: COLORS.muted,
            textAlign: "center",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {urlText}
        </div>

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 7,
            background: COLORS.greenSoft,
            color: COLORS.greenHover,
            borderRadius: 9999,
            padding: "5px 12px",
            fontFamily: FONTS.mono,
            fontSize: 11.5,
            fontWeight: 700,
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: COLORS.green }} />
          {badgeText}
        </div>
      </div>

      {/* Exact 16:10 Viewport Matching 1280x800 Capture */}
      <div style={{ width, height, position: "relative", background: "#EEF7F1" }}>
        <OffthreadVideo
          src={staticFile(videoSrc)}
          muted
          playbackRate={playbackRate}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      </div>
    </div>
  );
};
