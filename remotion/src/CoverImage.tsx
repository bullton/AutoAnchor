import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { resolveStyle } from "./components/StyleContext";
import { fitTitleBlock, splitTitleLines } from "./narrated/titleBreak";
import type { CoverProps } from "./types";

const resolvePhotoSrc = (photo?: string | null): string => {
  if (!photo) return "";
  if (/^(https?:|data:|file:)/i.test(photo)) return photo;
  return staticFile(photo.replace(/^\/+/, ""));
};

export const CoverImage: React.FC<CoverProps> = ({
  variant = "xhs_3x4",
  width = 1080,
  height = 1440,
  title = "口播深度解析",
  subtitle = "",
  badge = "",
  photo = null,
  style,
}) => {
  const { palette, look } = resolveStyle(style);
  const photoSrc = resolvePhotoSrc(photo);
  const isWechat = variant === "wx_3x4";
  const isDouyin = variant === "dy_9x16";

  // Keep WeChat forwarding square / 6:7 center crop completely safe
  const padLeft = Math.round(width * 0.085);
  const padRight = isDouyin ? Math.round(width * 0.145) : Math.round(width * 0.085);
  const padTop = isWechat ? Math.round(height * 0.19) : isDouyin ? Math.round(height * 0.13) : Math.round(height * 0.1);
  const padBottom = isWechat ? Math.round(height * 0.19) : isDouyin ? Math.round(height * 0.23) : Math.round(height * 0.16);
  const contentWidth = Math.max(360, width - padLeft - padRight);
  const maxTitleHeight = isWechat ? Math.round(height * 0.36) : Math.round(height * 0.44);

  const fitted = fitTitleBlock(title || "深度拆解", {
    width: contentWidth,
    maxHeight: maxTitleHeight,
    maxSize: isDouyin ? 112 : 108,
    minSize: 52,
    hardMinSize: 38,
    maxLines: 3,
    lineHeight: 1.18,
    letterSpacing: look.titleTracking,
  });

  const subLines = subtitle
    ? splitTitleLines(subtitle, { maxLines: 2, preferSingleMaxUnits: 16, maxUnitsPerLine: 20 })
    : [];

  return (
    <AbsoluteFill
      style={{
        backgroundColor: palette.bg,
        color: palette.ink,
        fontFamily: palette.font,
        overflow: "hidden",
      }}
    >
      {photoSrc ? (
        <Img
          src={photoSrc}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "center 35%",
            filter: "brightness(0.55) contrast(1.08) saturate(1.05)",
            transform: "scale(1.04)",
          }}
        />
      ) : (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `radial-gradient(circle at 22% 24%, ${palette.accentSoft}, transparent 55%), linear-gradient(155deg, ${palette.bg} 0%, ${palette.bgSoft} 100%)`,
          }}
        />
      )}

      {/* Editorial vignette & contrast scrim */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(180deg, rgba(10,12,16,0.58) 0%, rgba(10,12,16,0.34) 36%, rgba(10,12,16,0.82) 76%, rgba(10,12,16,0.94) 100%)",
        }}
      />

      {/* Subtle accent frame */}
      <div
        style={{
          position: "absolute",
          inset: Math.round(width * 0.03),
          border: `2px solid ${palette.line}`,
          borderRadius: look.radius ? 18 : 2,
          pointerEvents: "none",
        }}
      />

      {/* Main safe-area container */}
      <div
        style={{
          position: "absolute",
          left: padLeft,
          right: padRight,
          top: padTop,
          bottom: padBottom,
          display: "flex",
          flexDirection: "column",
          justifyContent: isWechat ? "center" : "flex-end",
          gap: 28,
        }}
      >
        {badge ? (
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: "10px 22px",
                backgroundColor: palette.accent,
                color: palette.bg,
                fontSize: 28,
                fontWeight: 800,
                letterSpacing: 3,
                borderRadius: look.cta === "pill" ? 999 : look.radius ? 8 : 2,
              }}
            >
              {badge}
            </span>
          </div>
        ) : null}

        <div
          style={{
            borderLeft: `10px solid ${palette.accent}`,
            paddingLeft: 26,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {fitted.lines.map((line, idx) => (
            <div
              key={`${idx}-${line}`}
              style={{
                fontFamily: look.displayFont || palette.font,
                fontSize: fitted.size,
                fontWeight: Math.max(700, look.titleWeight || 800),
                lineHeight: 1.16,
                letterSpacing: look.titleTracking,
                color: idx === fitted.lines.length - 1 && fitted.lines.length > 1 ? palette.accent : "#F8F6F0",
                textShadow: "0 10px 32px rgba(0,0,0,0.65)",
              }}
            >
              {line}
            </div>
          ))}
        </div>

        {subLines.length > 0 ? (
          <div
            style={{
              display: "inline-flex",
              flexDirection: "column",
              alignSelf: "flex-start",
              padding: "16px 24px",
              background: "rgba(16, 20, 28, 0.72)",
              border: `1px solid ${palette.line}`,
              borderRadius: look.radius ? 12 : 4,
              backdropFilter: "blur(8px)",
            }}
          >
            {subLines.map((line, idx) => (
              <div
                key={`${idx}-${line}`}
                style={{
                  fontSize: 34,
                  fontWeight: 600,
                  lineHeight: 1.35,
                  color: "#EAE6DF",
                }}
              >
                {line}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
