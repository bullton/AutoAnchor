import React from "react";
import { AbsoluteFill, useVideoConfig } from "remotion";
import { useLayout } from "../components/LayoutContext";
import { useStyle } from "../components/StyleContext";
import { canvasMetrics } from "./tokens";
import { fitTitleBlock } from "./titleBreak";

const clampNum = (v: number | undefined, min: number, max: number, fb: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
};

export const Masthead: React.FC<{ title?: string; tagline?: string }> = ({ title, tagline }) => {
  const { palette, look } = useStyle();
  const layout = useLayout();
  const { width, height } = useVideoConfig();
  const cm = canvasMetrics(width, height);
  const centered = look.titleAlign === "center";
  const rightReserve = centered ? 0 : 28;
  const barWidth = look.rule === "hairline" ? 3 : 6;
  const leadGap = centered ? 16 : 22;
  const mastheadInnerW = width - cm.side * 2;
  const mastheadTextW = Math.max(240, mastheadInnerW - (centered ? 0 : barWidth + leadGap) - rightReserve);
  const m = layout.masthead;
  const tb = layout.titleBar;
  const mastheadScale = clampNum(m?.scale, 0.5, 1.8, 1);
  const mastheadOffsetX = Math.round(clampNum(m?.offsetX, -320, 320, 0));
  const mastheadOffsetY = Math.round(clampNum(m?.offsetY, -120, 480, 0));
  const titleBarScale = clampNum(tb?.scale, 0.5, 1.8, 1);
  const titleBarOffsetX = Math.round(clampNum(tb?.offsetX, -320, 320, 0));
  const titleBarOffsetY = Math.round(clampNum(tb?.offsetY, -280, 360, 0));

  const seriesTitle = String(title || "").trim();
  const seriesTagline = String(tagline || "").trim();
  if (!seriesTitle) return null;

  const fit = fitTitleBlock(seriesTitle, {
    width: mastheadTextW,
    maxHeight: cm.mastheadMaxHeight,
    maxSize: cm.mastheadMaxSize,
    minSize: cm.mastheadMinSize,
    hardMinSize: 32,
    lineHeight: 1.06,
    letterSpacing: look.titleTracking,
    maxLines: 3,
    preferSingleMaxUnits: cm.isLandscape ? 14 : 8,
    maxUnitsPerLine: cm.isLandscape ? 18 : 11,
  });
  const lines = fit.lines;
  const size = Math.max(28, Math.round(fit.size * mastheadScale));
  const barHeight = Math.round(size * 1.06 * lines.length + (lines.length > 1 ? 6 : 0));

  const tagFit = seriesTagline
    ? fitTitleBlock(seriesTagline, {
        width: mastheadInnerW,
        maxHeight: Math.round(120 * Math.max(0.7, cm.scaleY)),
        maxSize: cm.mastheadTagMaxSize,
        minSize: cm.mastheadTagMinSize,
        hardMinSize: 18,
        lineHeight: 1.3,
        letterSpacing: look.kickerTracking,
        maxLines: 3,
        preferSingleMaxUnits: cm.isLandscape ? 28 : 18,
        maxUnitsPerLine: cm.isLandscape ? 36 : 24,
      })
    : { lines: [], size: 28 };
  const tagSize = Math.max(16, Math.round(tagFit.size * titleBarScale));

  const cornerMark = () => {
    const base: React.CSSProperties = {
      position: "absolute",
      right: cm.side,
      top: cm.mastheadTop + mastheadOffsetY + Math.round(86 * Math.max(0.65, cm.scaleY)),
      background: palette.accent,
      opacity: 0.9,
    };
    if (look.marker === "square") return <div style={{ ...base, width: 14, height: 14 }} />;
    if (look.marker === "dot") return <div style={{ ...base, width: 14, height: 14, borderRadius: "50%" }} />;
    if (look.marker === "diamond") return <div style={{ ...base, width: 12, height: 12, transform: "rotate(45deg)" }} />;
    if (look.marker === "bracket")
      return (
        <div
          style={{
            position: "absolute",
            right: cm.side,
            top: cm.mastheadTop + mastheadOffsetY + 8,
            width: 16,
            height: 22,
            borderTop: `2.5px solid ${palette.accent}`,
            borderRight: `2.5px solid ${palette.accent}`,
            opacity: 0.9,
          }}
        />
      );
    return <div style={{ ...base, width: 26, height: 4, borderRadius: 2 }} />;
  };

  return (
    <AbsoluteFill style={{ pointerEvents: "none", zIndex: 60 }}>
      <div
        style={{
          position: "absolute",
          left: cm.side + mastheadOffsetX,
          width: mastheadInnerW,
          top: cm.mastheadTop + mastheadOffsetY,
          display: "flex",
          flexDirection: centered ? "column" : "row",
          alignItems: centered ? "center" : "flex-start",
          gap: leadGap,
        }}
      >
        {centered ? (
          look.rule === "none" ? null : (
            <div
              style={{
                width: 88,
                height: barWidth,
                borderRadius: look.radius > 0 ? 999 : 0,
                background: palette.accent,
                boxShadow: `0 0 22px ${palette.accent}44`,
              }}
            />
          )
        ) : (
          <div
            style={{
              flex: "none",
              width: barWidth,
              height: barHeight,
              marginTop: 8,
              borderRadius: look.radius > 0 ? 3 : 0,
              background: `linear-gradient(180deg, ${palette.accent}, ${palette.accent}66 78%, transparent)`,
              boxShadow: `0 0 22px ${palette.accent}44`,
            }}
          />
        )}
        <div
          style={{
            minWidth: 0,
            maxWidth: "100%",
            flex: 1,
            paddingRight: rightReserve,
            textAlign: centered ? "center" : "left",
          }}
        >
          {lines.map((line, i) => (
            <div
              key={i}
              style={{
                fontFamily: look.displayFont,
                fontSize: size,
                lineHeight: 1.06,
                fontWeight: look.titleWeight,
                letterSpacing: look.titleTracking,
                textTransform: look.titleTransform,
                color: i === 0 ? palette.ink : palette.accent,
                whiteSpace: "normal",
                overflowWrap: "anywhere",
                textShadow: i === 0 ? "0 4px 26px rgba(0,0,0,0.55)" : "0 4px 26px rgba(0,0,0,0.5)",
                textAlign: centered ? "center" : "left",
              }}
            >
              {line}
            </div>
          ))}
        </div>
      </div>
      {tagFit.lines.length ? (
        <div
          style={{
            position: "absolute",
            left: cm.side + titleBarOffsetX,
            width: mastheadInnerW,
            top: cm.mastheadTop + mastheadOffsetY + barHeight + (centered ? 46 : 22) + titleBarOffsetY,
            fontFamily: look.displayFont,
            fontSize: tagSize,
            lineHeight: 1.3,
            letterSpacing: look.kickerTracking,
            textTransform: look.kickerTransform,
            fontWeight: 500,
            color: palette.inkDim,
            textAlign: centered ? "center" : "left",
            overflowWrap: "anywhere",
          }}
        >
          {tagFit.lines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      ) : null}
      {cornerMark()}
    </AbsoluteFill>
  );
};
