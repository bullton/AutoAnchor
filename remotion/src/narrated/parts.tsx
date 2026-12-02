import React from "react";
import { Easing, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { useStyle } from "../components/StyleContext";
import { bodyWrapStyle, useLayout } from "../components/LayoutContext";
import type { Palette } from "../theme";
import type { EmphasisCue, SceneData } from "../types";

export function isLightHex(hex: string): boolean {
  const clean = String(hex || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

export function softCardBg(palette: Palette): string {
  return isLightHex(palette.bg) ? "rgba(255, 255, 255, 0.55)" : "rgba(255, 255, 255, 0.10)";
}
import { useSafeBox } from "./layoutBox";
import {
  focalProfile,
  motionIntensity,
  motionSpeed,
  titlesOverlap,
  useIsFirstScene,
  useMastheadInfo,
  useSceneFocal,
  useSceneMotion,
  useScenePace,
} from "./sceneMotion";
import { NO_TITLEBAR_VARIANTS, isMaterialScene, sceneContentGeometry } from "./sceneContent";
import { canvasMetrics, photoFillHeight } from "./tokens";
import { fitTitleBlock } from "./titleBreak";

const titleSize = (text: string): number => {
  const n = text.length;
  if (n <= 8) return 92;
  if (n <= 14) return 78;
  if (n <= 20) return 66;
  if (n <= 28) return 56;
  return 48;
};

export const Headline: React.FC<{
  text: string;
  start?: number;
  align?: "left" | "center";
  color?: string;
  size?: number;
  maxWidth?: number;
}> = ({ text, start = 0, align = "left", color, size, maxWidth }) => {
  const { palette, look } = useStyle();
  const frame = useCurrentFrame();
  const motion = useSceneMotion();
  const scenePace = useScenePace();
  const isFirstScene = useIsFirstScene();
  const I = motionIntensity(motion);
  const speed = motionSpeed(motion, scenePace);
  const dur = Math.max(10, Math.round(18 * speed));
  const enter = isFirstScene && start === 0
    ? 1
    : interpolate(frame, [start, start + dur], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      });

  let anim: React.CSSProperties = {
    opacity: enter,
    transform: `translateY(${(1 - enter) * 26 * I}px)`,
  };
  let shown = text;
  if (motion) {
    if (motion.title === "mask") {
      anim = { opacity: 1, clipPath: `inset(0 0 ${(1 - enter) * 100}% 0)` };
    } else if (motion.title === "pop") {
      anim = {
        opacity: Math.min(enter * 1.3, 1),
        transform: `scale(${0.92 + enter * 0.08})`,
      };
    } else if (motion.title === "typewriter") {
      const n = Math.round(Array.from(text).length * enter);
      shown = Array.from(text).slice(0, n).join("");
      anim = { opacity: 1 };
    } else if (motion.title === "none") {
      anim = { opacity: 1 };
    } else {
      anim = {
        opacity: Math.min(enter * 1.2, 1),
        transform: `translateY(${(1 - enter) * 52 * I}px)`,
      };
    }
  }

  return (
    <div
      style={{
        ...anim,
        color: color ?? palette.ink,
        fontFamily: look.displayFont,
        fontSize: size ?? titleSize(text),
        lineHeight: 1.34,
        fontWeight: look.titleWeight,
        letterSpacing: look.titleTracking,
        textTransform: look.titleTransform,
        textAlign: align,
        maxWidth,
        whiteSpace: "pre-wrap",
      }}
    >
      {shown}
    </div>
  );
};

interface HighlightSegment {
  text: string;
  cue: EmphasisCue | null;
}

function splitHighlightedSegments(text: string, cues: EmphasisCue[]): HighlightSegment[] {
  if (!text || !cues.length) return [{ text, cue: null }];
  const sorted = [...cues]
    .filter((item) => item && item.text && item.text.trim().length > 0)
    .sort((a, b) => b.text.length - a.text.length);
  if (!sorted.length) return [{ text, cue: null }];

  const cueMap = new Map<string, EmphasisCue>();
  for (const item of sorted) {
    if (!cueMap.has(item.text)) cueMap.set(item.text, item);
  }
  const escaped = [...cueMap.keys()].map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "g");

  const out: HighlightSegment[] = [];
  let cursor = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    const hit = m[0];
    if (idx > cursor) out.push({ text: text.slice(cursor, idx), cue: null });
    out.push({ text: hit, cue: cueMap.get(hit) || null });
    cursor = idx + hit.length;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), cue: null });
  return out.length ? out : [{ text, cue: null }];
}

export const HighlightedText: React.FC<{
  text: string;
  cues?: EmphasisCue[];
  fallbackWords?: string[];
}> = ({ text, cues, fallbackWords }) => {
  const { palette } = useStyle();
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const motion = useSceneMotion();
  const scenePace = useScenePace();
  const focal = useSceneFocal();
  const fp = focalProfile(focal);
  const speed = motionSpeed(motion, scenePace);
  const I = motionIntensity(motion);

  const effectiveCues: EmphasisCue[] =
    Array.isArray(cues) && cues.length
      ? cues
      : (Array.isArray(fallbackWords) ? fallbackWords : []).map((word, idx) => ({
          text: word,
          at: 0.4 + idx * 0.9,
        }));

  if (!effectiveCues.length || !text) return <>{text}</>;
  const segments = splitHighlightedSegments(text, effectiveCues);
  if (segments.length === 1 && !segments[0].cue) return <>{text}</>;

  const sweepDur = Math.max(6, Math.round(9 * speed));

  return (
    <>
      {segments.map((seg, i) => {
        if (!seg.cue) return <React.Fragment key={i}>{seg.text}</React.Fragment>;
        const triggerFrame = Math.max(0, Math.round((Number(seg.cue.at) || 0) * fps) - fp.keywordLeadFrames);
        const p = interpolate(frame, [triggerFrame, triggerFrame + sweepDur], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        });
        const bouncePeak = 1 + 0.05 * Math.min(1.2, I);
        const pulse = interpolate(
          frame,
          [triggerFrame, triggerFrame + 5, triggerFrame + 14],
          [1, bouncePeak, 1],
          {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          },
        );
        const active = p > 0.15;
        return (
          <span
            key={`${seg.text}-${i}`}
            style={{
              position: "relative",
              display: "inline-block",
              color: active ? palette.accent : undefined,
              fontWeight: active ? 700 : undefined,
              transform: p > 0 ? `scale(${pulse})` : undefined,
              transformOrigin: "center bottom",
              paddingBottom: 2,
            }}
          >
            {seg.text}
            {p > 0.02 ? (
              <span
                style={{
                  position: "absolute",
                  left: 0,
                  bottom: 0,
                  width: `${p * 100}%`,
                  height: 3,
                  borderRadius: 2,
                  background: palette.accent,
                  opacity: 0.85 * p,
                  pointerEvents: "none",
                }}
              />
            ) : null}
          </span>
        );
      })}
    </>
  );
};

export const Marker: React.FC<{ active?: boolean; marginTop?: number; width?: number; height?: number }> = ({
  active = false,
  marginTop = 0,
  width = 30,
  height = 4,
}) => {
  const { palette, look } = useStyle();
  const color = active ? palette.accent : palette.inkFaint;
  const wrap: React.CSSProperties = { flex: "0 0 auto", marginTop };
  if (look.marker === "square") {
    return <div style={{ ...wrap, width: 15, height: 15, background: color }} />;
  }
  if (look.marker === "diamond") {
    return <div style={{ ...wrap, width: 13, height: 13, background: color, transform: "rotate(45deg)" }} />;
  }
  if (look.marker === "dot") {
    return <div style={{ ...wrap, width: 13, height: 13, borderRadius: "50%", background: color }} />;
  }
  if (look.marker === "bracket") {
    return (
      <div
        style={{
          ...wrap,
          fontFamily: look.displayFont,
          fontSize: 30,
          lineHeight: 1,
          fontWeight: 700,
          color,
        }}
      >
        [
      </div>
    );
  }
  return (
    <div
      style={{
        ...wrap,
        width,
        height,
        borderRadius: look.radius > 0 ? height / 2 : 0,
        background: color,
      }}
    />
  );
};

export const TitleBar: React.FC<{ kicker: string; title: string; overlay?: boolean }> = ({
  kicker,
  title,
  overlay = false,
}) => {
  const { palette, look } = useStyle();
  const frame = useCurrentFrame();
  const box = useSafeBox();
  const layout = useLayout();
  const motion = useSceneMotion();
  const scenePace = useScenePace();
  const focal = useSceneFocal();
  const isFirstScene = useIsFirstScene();
  const masthead = useMastheadInfo();
  if (isFirstScene && masthead.pinMasthead && titlesOverlap(title, masthead.mastheadTitle)) {
    return null;
  }
  const fp = focalProfile(focal);
  const dur = Math.max(10, Math.round(15 * motionSpeed(motion, scenePace)));
  const centered = look.titleAlign === "center";
  const enter = isFirstScene
    ? 1
    : interpolate(frame, [fp.titleDelay, fp.titleDelay + dur], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      });
  const tb = layout.titleBar;
  const tbScale = Math.min(1.8, Math.max(0.5, Number(tb?.scale) || 1));
  const tbOffsetX = Math.min(320, Math.max(-320, Math.round(Number(tb?.offsetX) || 0)));
  const tbOffsetY = Math.min(360, Math.max(-280, Math.round(Number(tb?.offsetY) || 0)));

  const { width, height } = useVideoConfig();
  const cm = canvasMetrics(width, height);
  const fit = fitTitleBlock(title || "", {
    width: box.width,
    maxHeight: Math.round(136 * Math.max(0.7, cm.scaleY)),
    maxSize: Math.round(52 * Math.max(0.76, cm.scaleY)),
    minSize: Math.round(28 * Math.max(0.78, cm.scaleY)),
    hardMinSize: 22,
    lineHeight: 1.2,
    letterSpacing: look.titleTracking,
    maxLines: 3,
    preferSingleMaxUnits: cm.isLandscape ? 16 : 11,
    maxUnitsPerLine: cm.isLandscape ? 20 : 14,
  });
  const titleLines = fit.lines;
  const barTitleSize = titleLines.length ? Math.max(22, Math.round(fit.size * tbScale)) : 46;
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width,
        height: cm.titleH,
        overflow: overlay ? "visible" : "hidden",
        opacity: enter * fp.titleOpacity,
        zIndex: 20,
        background: overlay
          ? "none"
          : `linear-gradient(100deg, ${palette.bgSoft} 0%, ${palette.bg} 62%, ${palette.bgSoft} 100%)`,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: overlay
            ? "none"
            : `radial-gradient(120% 160% at 92% 0%, ${palette.accentSoft} 0%, transparent 58%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: box.left + tbOffsetX,
          top: cm.titleBarTop + tbOffsetY,
          width: box.width,
          minHeight: Math.round(136 * Math.max(0.65, cm.scaleY)),
          display: "flex",
          alignItems: "center",
          transform: `translateY(${(1 - enter) * -18}px)`,
        }}
      >
        <div
          style={{
            fontFamily: look.displayFont,
            fontSize: barTitleSize,
            lineHeight: 1.2,
            letterSpacing: look.titleTracking,
            fontWeight: look.titleWeight,
            textTransform: look.titleTransform,
            color: palette.ink,
            whiteSpace: "normal",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            maxWidth: box.width,
            width: "100%",
            textAlign: centered ? "center" : "left",
            textShadow: "0 4px 28px rgba(0,0,0,0.72), 0 1px 6px rgba(0,0,0,0.58)",
          }}
        >
          {titleLines.map((line, index) => (
            <div key={index} style={{ overflowWrap: "anywhere" }}>
              {line}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const PhotoLayer: React.FC<{
  src?: string | null;
  variant?: "band" | "hero" | "half" | "backdrop";
  duration: number;
  focus?: string;
  dim?: number;
  start?: number;
  ghost?: string;
  label?: string;
  aspect?: number | null;
}> = ({ src, variant = "band", duration, focus = "center 38%", dim = 0.5, start = 0, ghost, label, aspect }) => {
  const { palette, look } = useStyle();
  const frame = useCurrentFrame();
  const { width: canvasW, height: canvasH } = useVideoConfig();
  const motion = useSceneMotion();
  const focal = useSceneFocal();
  const fp = focalProfile(focal);
  const I = motionIntensity(motion);
  const prog = interpolate(frame - start, [0, Math.max(1, duration)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.quad),
  });
  const k = interpolate(prog, [0, 1], [1.04, 1.04 + 0.07 * I * fp.photoZoomBoost]);
  const photoKind = motion?.photo;
  const photoTransform =
    photoKind === "none"
      ? "none"
      : photoKind === "parallax"
        ? `translateY(${(prog - 0.5) * 44 * I}px) scale(1.1)`
        : `scale(${photoKind === "pan" ? 1.12 : k})`;
  const focusParts = String(focus).split(" ");
  const focusY = focusParts[1] || "38%";
  const photoPosition =
    photoKind === "pan" ? `${50 + (prog - 0.5) * 12 * I}% ${focusY}` : focus;
  const isFirstScene = useIsFirstScene();
  const appear = isFirstScene && start === 0
    ? 1
    : interpolate(frame, [start, start + 18], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });

  const box: React.CSSProperties =
    variant === "band"
      ? {
          position: "absolute",
          left: 0,
          top: 0,
          width: canvasW,
          height: photoFillHeight(aspect, canvasH),
        }
      : { position: "absolute", inset: 0 };

  const overlay =
    variant === "hero"
      ? `linear-gradient(168deg, ${palette.bg}B8 0%, ${palette.bg}33 46%, ${palette.bg}D9 100%)`
      : variant === "band"
        ? `linear-gradient(180deg, ${palette.bg}00 0%, ${palette.bg}00 18%, ${palette.bg}38 34%, ${palette.bg}80 50%, ${palette.bg}B8 64%, ${palette.bg}D9 78%, ${palette.bg}E8 92%)`
        : variant === "backdrop"
          ? "none"
          : `linear-gradient(180deg, ${palette.bg}22 0%, ${palette.bg}2E 55%, ${palette.bg}E6 100%)`;
  const topScrim = `linear-gradient(180deg, ${palette.bg}E6 0%, ${palette.bg}A8 22%, ${palette.bg}33 38%, ${palette.bg}00 52%)`;
  const bottomScrim = `linear-gradient(180deg, ${palette.bg}00 0%, ${palette.bg}00 38%, ${palette.bg}33 52%, ${palette.bg}AA 68%, ${palette.bg}E6 84%, ${palette.bg}F2 100%)`;

  return (
    <div style={{ ...box, overflow: "hidden", opacity: appear }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `linear-gradient(155deg, ${palette.bgSoft} 0%, ${palette.bg} 58%, ${palette.bgSoft} 100%)`,
        }}
      />
      {src ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage: `url(${staticFile(src)})`,
            backgroundSize: "cover",
            backgroundPosition: photoPosition,
            transform: photoTransform,
            filter: "brightness(1.12) saturate(1.04)",
          }}
        />
      ) : (
        <>
          <AbstractTexture />
          {ghost ? (
            <div
              style={{
                position: "absolute",
                left: canvasMetrics(canvasW, canvasH).side,
                top: 0,
                height: "100%",
                display: "flex",
                alignItems: "center",
                gap: 18,
              }}
            >
              <div
                style={{
                  fontFamily: look.displayFont,
                  fontSize: 148,
                  fontWeight: look.titleWeight,
                  lineHeight: 1,
                  letterSpacing: look.titleTracking - 2,
                  color: palette.ink,
                  opacity: 0.07,
                }}
              >
                {ghost}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ width: 54, height: 2, background: palette.accent, opacity: 0.7 }} />
                <div
                  style={{
                    fontSize: 22,
                    letterSpacing: 5,
                    fontWeight: 600,
                    color: palette.inkFaint,
                  }}
                >
                  {label || ""}
                </div>
              </div>
            </div>
          ) : null}
        </>
      )}
      {variant === "backdrop" ? (
        <>
          <div style={{ position: "absolute", inset: 0, background: topScrim }} />
          <div style={{ position: "absolute", inset: 0, background: bottomScrim }} />
        </>
      ) : (
        <>
          <div style={{ position: "absolute", inset: 0, background: overlay }} />
          {dim > 0 ? (
            <div style={{ position: "absolute", inset: 0, background: palette.bg, opacity: Math.min(0.18, dim * fp.photoDimScale * 0.4) }} />
          ) : null}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: `linear-gradient(200deg, ${palette.accent}12 0%, transparent 45%)`,
              mixBlendMode: "soft-light",
            }}
          />
        </>
      )}
    </div>
  );
};

/** 无实拍图时的抽象纹理：等距斜�?+ 光斑，代替空�?*/
export const AbstractTexture: React.FC = () => {
  const { palette } = useStyle();
  const { width, height } = useVideoConfig();
  const cm = canvasMetrics(width, height);
  const count = Math.max(14, Math.ceil(width / 110) + 4);
  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `radial-gradient(90% 70% at 76% 18%, ${palette.accentSoft} 0%, transparent 62%)`,
        }}
      />
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, opacity: 0.5 }}>
        {Array.from({ length: count }).map((_, i) => (
          <line
            key={i}
            x1={-220 + i * 110}
            y1={0}
            x2={-40 + i * 110}
            y2={cm.photoH + 200}
            stroke={palette.line}
            strokeWidth={1}
          />
        ))}
      </svg>
    </div>
  );
};

export const PlotGrid: React.FC<{ duration: number; height?: number }> = ({
  duration,
  height,
}) => {
  const { palette } = useStyle();
  const frame = useCurrentFrame();
  const { width: canvasW, height: canvasH } = useVideoConfig();
  const resolvedH = height ?? photoFillHeight(null, canvasH);
  const isFirstScene = useIsFirstScene();
  const appear = isFirstScene
    ? 1
    : interpolate(frame, [0, 26], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
  const cols = [0.16, 0.1, 0.13, 0.09, 0.14, 0.11, 0.12];
  const rows = [0.3, 0.36, 0.34];
  let x = 0;
  const plots: { x: number; y: number; w: number; h: number }[] = [];
  cols.forEach((cw) => {
    let y = 0;
    rows.forEach((rh) => {
      plots.push({ x: x + 6, y: y + 6, w: canvasW * cw - 12, h: resolvedH * rh - 12 });
      y += resolvedH * rh;
    });
    x += canvasW * cw;
  });
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: canvasW,
        height: resolvedH,
        overflow: "hidden",
        opacity: appear,
      }}
    >
      <svg width={canvasW} height={resolvedH}>
        <rect x={0} y={0} width={canvasW} height={resolvedH} fill={palette.bg} />
        {plots.map((p, i) => (
          <rect
            key={i}
            x={p.x}
            y={p.y}
            width={p.w}
            height={p.h}
            rx={8}
            fill={i === 12 ? palette.accentSoft : "rgba(255,255,255,0.018)"}
            stroke={palette.accent}
            strokeOpacity={i === 12 ? 0.42 : 0.16}
            strokeWidth={1.5}
          />
        ))}
      </svg>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `linear-gradient(180deg, transparent 18%, ${palette.bg}38 34%, ${palette.bg}80 50%, ${palette.bg}B8 64%, ${palette.bg}D9 78%, ${palette.bg}E8 92%)`,
        }}
      />
    </div>
  );
};

export const Card: React.FC<{
  children: React.ReactNode;
  style?: React.CSSProperties;
  appear?: number;
  base?: number;
}> = ({ children, style, appear = 1, base = 0 }) => {
  const { palette, look } = useStyle();
  const opacity = base === 0 ? appear : base + appear * (1 - base);
  return (
    <div
      style={{
        background: softCardBg(palette),
        border: `${look.rule === "none" ? 1 : 1.5}px solid ${palette.line}`,
        borderRadius: look.radius,
        padding: "24px 28px",
        opacity,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export const Chip: React.FC<{
  text: string;
  appear: number;
  highlight?: boolean;
}> = ({ text, appear, highlight = false }) => {
  const { palette, look } = useStyle();
  return (
    <div
      style={{
        opacity: appear,
        transform: `translateY(${(1 - appear) * 14}px)`,
        padding: "18px 30px",
        borderRadius: look.kickerShape === "pill" ? 999 : look.radius,
        border: `1.5px solid ${highlight ? palette.accent : palette.line}`,
        background: softCardBg(palette),
        color: highlight ? palette.accent : palette.inkDim,
        fontSize: 38,
        fontWeight: 600,
        letterSpacing: 1,
        maxWidth: "100%",
        overflowWrap: "anywhere",
        textAlign: "center",
      }}
    >
      {text}
    </div>
  );
};

export const StatCard: React.FC<{
  label: string;
  value: string;
  unit?: string;
  appear: number;
  highlight?: boolean;
  bare?: boolean;
}> = ({ label, value, unit = "", appear, highlight = false, bare = false }) => {
  const { palette, look } = useStyle();
  const totalLen = Array.from(`${String(value || "")}${String(unit || "")}`).length;
  const valueSize = totalLen <= 4 ? 92 : totalLen <= 6 ? 70 : totalLen <= 8 ? 54 : 44;
  const unitSize = totalLen <= 4 ? 40 : 28;
  return (
    <div
      style={{
        flex: "1 1 0",
        minWidth: 0,
        overflow: "hidden",
        padding: "24px 14px",
        borderRadius: look.radius,
        background: bare ? "transparent" : palette.bgSoft,
        border: bare ? "1.5px solid transparent" : `1.5px solid ${highlight ? `${palette.accent}66` : palette.line}`,
        textAlign: "center",
        opacity: appear,
        transform: `translateY(${(1 - appear) * 20}px)`,
        textShadow: bare ? "0 2px 18px rgba(0,0,0,0.75)" : undefined,
      }}
    >
      <div
        style={{
          fontSize: 32,
          lineHeight: 1.3,
          color: bare ? palette.ink : palette.inkDim,
          letterSpacing: look.kickerTracking,
          overflowWrap: "anywhere",
        }}
      >
        {label}
      </div>
      <div
        style={{
          marginTop: 10,
          fontFamily: look.displayFont,
          fontSize: valueSize,
          fontWeight: look.titleWeight,
          color: highlight ? palette.accent : palette.ink,
          letterSpacing: -1,
          fontVariantNumeric: "tabular-nums",
          lineHeight: 1.06,
          overflowWrap: "anywhere",
        }}
      >
        {value}
        {unit ? <span style={{ fontSize: unitSize, marginLeft: 4 }}>{unit}</span> : null}
      </div>
    </div>
  );
};

export const BarRow: React.FC<{
  label: string;
  value: string;
  ratio: number;
  appear: number;
  highlight?: boolean;
  rank?: string;
}> = ({ label, value, ratio, appear, highlight = false, rank }) => {
  const { palette, look } = useStyle();
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        opacity: 0.3 + appear * 0.7,
        transform: `translateX(${(1 - appear) * -22}px)`,
        marginBottom: 16,
      }}
    >
      <div
        style={{
          width: 44,
          fontSize: 22,
          fontWeight: 700,
          color: highlight ? palette.accent : palette.inkFaint,
          letterSpacing: 1,
        }}
      >
        {rank}
      </div>
      <div
        style={{
          width: 200,
          fontSize: highlight ? 26 : 24,
          fontWeight: highlight ? 700 : 500,
          color: highlight ? palette.ink : palette.inkDim,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {label}
      </div>
      <div style={{ flex: 1, height: highlight ? 26 : 20 }}>
        <div
          style={{
            width: `${Math.max(0, Math.min(1, ratio)) * 100 * appear}%`,
            height: "100%",
            borderRadius: look.radius > 0 ? 6 : 0,
            background: highlight
              ? `linear-gradient(90deg, ${palette.accent}88, ${palette.accent})`
              : palette.line,
          }}
        />
      </div>
      <div
        style={{
          width: 116,
          textAlign: "right",
          fontSize: highlight ? 26 : 23,
          fontWeight: 700,
          color: highlight ? palette.accent : palette.inkDim,
          whiteSpace: "nowrap",
        }}
      >
        {value}
      </div>
    </div>
  );
};

export const Credit: React.FC<{ text: string; appear: number }> = ({ text, appear }) => {
  const { palette } = useStyle();
  const box = useSafeBox();
  const cm = canvasMetrics(box.canvasW, box.canvasH);
  if (!text) return null;
  return (
    <div
      style={{
        position: "absolute",
        left: box.left,
        right: box.right,
        bottom: Math.max(cm.safeBottom + 24, box.bottom + 24),
        textAlign: "center",
        fontSize: 16,
        lineHeight: 1.5,
        letterSpacing: 0.3,
        color: palette.inkFaint,
        opacity: appear,
      }}
    >
      {text}
    </div>
  );
};

export const Body: React.FC<{ scene: SceneData; children: React.ReactNode; style?: React.CSSProperties }> = ({
  scene,
  children,
  style,
}) => {
  const box = useSafeBox();
  const layout = useLayout();
  const { palette } = useStyle();
  const { width, height } = useVideoConfig();
  const cm = canvasMetrics(width, height);
  const geometry = sceneContentGeometry(scene, box, height, width);
  const material = isMaterialScene(scene);
  const hasTitleBar = !(scene.variant && NO_TITLEBAR_VARIANTS.has(String(scene.variant)));
  const topBound = hasTitleBar ? cm.titleH + 16 : cm.titleBarTop;
  const bottomInset = Math.max(cm.safeBottom, box.bottom);
  const zoneHeight = Math.max(320, height - topBound - bottomInset);
  const wrapStyle = bodyWrapStyle(layout.body, material ? "center top" : "center center");
  return (
    <div
      style={{
        position: "absolute",
        left: geometry.contentLeft,
        top: material ? geometry.contentTop : topBound,
        width: geometry.contentWidth,
        ...(material ? {} : { height: zoneHeight, justifyContent: "center" }),
        overflow: "visible",
        zIndex: 10,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        textAlign: geometry.contentAlign,
        ...style,
      }}
    >
      <div
        style={{
          ...wrapStyle,
          overflowWrap: "break-word",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
        }}
      >
        {scene.kicker ? (
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
            <Marker active />
            <div
              style={{
                fontSize: 30,
                letterSpacing: 4,
                color: palette.accent,
                fontWeight: 600,
                textShadow: "0 2px 10px rgba(0,0,0,0.65)",
              }}
            >
              {scene.kicker}
            </div>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
};
