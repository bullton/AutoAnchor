import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { useStyle } from "../components/StyleContext";
import type { SceneData } from "../types";
import { countUp, cue, fadeIn } from "./motion";
import {
  focalProfile,
  motionSpeed,
  titlesOverlap,
  useIsFirstScene,
  useMastheadInfo,
  useSceneFocal,
  useSceneMotion,
  useScenePace,
} from "./sceneMotion";
import {
  AbstractTexture,
  Body,
  Chip,
  HighlightedText,
  Marker,
  PhotoLayer,
  PlotGrid,
  StatCard,
  TitleBar,
  softCardBg,
} from "./parts";
import { useSafeBox } from "./layoutBox";
import { WIDTH, canvasMetrics } from "./tokens";
import { fitTitleBlock, textUnits } from "./titleBreak";

const strip = (text: string) => String(text || "").replace(/[“”"]/g, "").replace(/[。！？!?]+$/g, "").trim();

const fitTextSize = (
  text: string,
  min: number,
  max: number,
  availWidth = 900,
  targetLines = 2,
  hardMin = 22,
): number => {
  const clean = strip(text);
  const rawLines = clean
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!rawLines.length) return max;
  const lineMaxUnits = Math.max(1, ...rawLines.map((line) => textUnits(line)));
  const maxFitSingleLine = Math.floor(availWidth / (lineMaxUnits * 1.08));
  if (targetLines <= 1 || rawLines.length > 1) {
    return Math.max(hardMin, Math.min(max, maxFitSingleLine));
  }
  const perLineUnits = Math.max(1, lineMaxUnits / targetLines);
  const est = Math.floor(availWidth / (perLineUnits * 1.08));
  const softMinBounded = Math.max(min, Math.min(max, est));
  const singleSafe = Math.max(hardMin, Math.min(max, Math.floor(availWidth / (Math.min(lineMaxUnits, perLineUnits * 1.35) * 1.08))));
  return Math.max(hardMin, Math.min(softMinBounded, Math.max(hardMin, singleSafe)));
};

const zoneHeightOf = (box: { bottom: number; canvasW?: number; canvasH?: number }, hasTitleBar = true): number => {
  const cm = canvasMetrics(box.canvasW, box.canvasH);
  const topBound = hasTitleBar ? cm.titleH + 16 : cm.titleBarTop;
  return Math.max(320, cm.height - topBound - Math.max(cm.safeBottom, box.bottom));
};

const densityScale = (items: string[], zoneHeight = 780): number => {
  const totalUnits = items.reduce((sum, item) => sum + textUnits(strip(item)), 0);
  const hFactor = zoneHeight < 520 ? 0.84 : zoneHeight < 620 ? 0.91 : 1;
  const cFactor = totalUnits > 95 ? 0.84 : totalUnits > 68 ? 0.92 : 1;
  return Math.max(0.78, Math.min(1, hFactor * cFactor));
};

const hl = (text: string, scene: SceneData) => (
  <HighlightedText text={text} cues={scene.emphasisCues} fallbackWords={scene.emphasis} />
);

const useTiming = (scene: SceneData) => {
  const { fps } = useVideoConfig();
  const frame = useCurrentFrame();
  const motion = useSceneMotion();
  const scenePace = useScenePace();
  const focal = useSceneFocal();
  const speed = motionSpeed(motion, scenePace);
  const fp = focalProfile(scene.focal || focal);
  const dur = (base: number) => Math.max(8, Math.round(base * speed));
  const cueAt = (i: number, fallbackLead = 18) => {
    const cues = scene.cues || [];
    const base = !cues.length
      ? fallbackLead + i * Math.round(fps * 1.1 * speed)
      : Math.max(fallbackLead, Math.round(cues[Math.min(i, cues.length - 1)].at * fps) + 4);
    return Math.max(6, base + fp.bodyDelay);
  };
  const spread = (i: number, count: number) => {
    const usable = Math.min(Math.round(scene.durationInFrames * 0.4), 240);
    return Math.max(6, 12 + fp.bodyDelay + Math.round((usable / Math.max(1, count)) * i));
  };
  return { frame, fps, speed, fp, dur, cueAt, spread };
};

const itemsOf = (scene: SceneData) => {
  const list = (scene.bullets.length ? scene.bullets : scene.lines).map(strip).filter(Boolean);
  if (list.length) return list;
  return [strip(scene.title)].filter(Boolean);
};

interface StatRow {
  label: string;
  value: string;
  unit: string;
}

const statRows = (scene: SceneData): StatRow[] => {
  const rows: StatRow[] = [];
  if (scene.number) {
    rows.push({
      label: strip(scene.barTitle || scene.title).slice(0, 10),
      value: scene.number,
      unit: scene.unit || "",
    });
  }
  const re = /(\d+(?:\.\d+)?)\s*(%|％|倍|亿|万|年|个月|台|个|小时|分钟|天|周|页|条|人|次)/g;
  const corpus = [...scene.bullets, ...scene.lines, ...(scene.emphasis || [])].join("，");
  for (const clause of corpus.split(/[，,、；;。]/)) {
    const m = clause.match(re);
    if (!m) continue;
    const value = m[1];
    const unit = m[2] === "％" ? "%" : m[2];
    if (rows.some((row) => row.value === value && row.unit === unit)) continue;
    const label = strip(clause.replace(m[0], "")).slice(0, 10) || "数据";
    rows.push({ label, value, unit });
    if (rows.length >= 3) break;
  }
  return rows;
};

const Quote: React.FC<{ scene: SceneData; align?: "left" | "center" }> = ({ scene, align = "left" }) => {
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene);
  const shownSub = items.slice(1, 3);
  const zh = zoneHeightOf(box, true);
  const ds = densityScale([items[0] || "", ...shownSub].filter(Boolean), zh);
  const textAvailW = Math.max(360, box.width - 70);
  const leadSize = Math.round(fitTextSize(items[0] || "", 48, 72, textAvailW, 2, 30) * ds);
  return (
    <div style={{ width: "100%", textAlign: align }}>
      <div
        style={{
          fontFamily: look.displayFont,
          fontSize: 132,
          lineHeight: 0.8,
          color: palette.accent,
          opacity: 0.5,
          fontWeight: 800,
          textAlign: align,
        }}
      >
        “
      </div>
      <div
        style={{
          marginTop: 12,
          fontFamily: look.displayFont,
          fontSize: leadSize,
          lineHeight: 1.42,
          fontWeight: look.titleWeight,
          color: palette.ink,
          letterSpacing: look.titleTracking,
          textAlign: align,
          overflowWrap: "break-word",
        }}
      >
        {items[0] ? hl(items[0], scene) : null}
      </div>
      {shownSub.length ? (
        <div
          style={{
            marginTop: 26,
            lineHeight: 1.5,
            color: palette.inkDim,
            textAlign: align,
            display: "flex",
            flexDirection: "column",
            gap: 14,
            overflowWrap: "break-word",
          }}
        >
          {shownSub.map((text) => (
            <div key={text} style={{ fontSize: Math.round(fitTextSize(text, 38, 48, textAvailW, 2, 30) * ds) }}>
              {hl(text, scene)}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export const StatementLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const shownItems = itemsOf(scene).slice(0, 2);
  const ds = densityScale(shownItems, zoneHeightOf(box, true));
  const availW = Math.max(360, box.width - 36);
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.62}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ display: "flex", flexDirection: "column", width: "100%", gap: 18 }}>
          {shownItems.map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 24 + i * 10), dur(20));
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  opacity: cue(appear, 0.4),
                  transform: `translateX(${(1 - appear) * 24}px)`,
                  borderLeft: `3px solid ${i === 0 ? palette.accent : palette.line}`,
                  paddingLeft: 24,
                  marginTop: 10,
                  fontFamily: i === 0 ? look.displayFont : undefined,
                  fontSize: i === 0 ? Math.round(fitTextSize(text, 48, 66, availW, 2, 30) * ds) : Math.round(fitTextSize(text, 40, 48, availW, 2, 30) * ds),
                  lineHeight: 1.45,
                  fontWeight: i === 0 ? 700 : 500,
                  color: i === 0 ? palette.ink : palette.inkDim,
                  textShadow: "0 2px 18px rgba(0,0,0,0.6)",
                  overflowWrap: "break-word",
                }}
              >
                {hl(text, scene)}
              </div>
            );
          })}
        </div>
      </Body>
    </>
  );
};

export const StatementSideLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene);
  const lead = items[0] || strip(scene.title);
  const rest = items.slice(1, 3);
  const shownRight = rest.length ? rest : items.slice(0, 2);
  const ds = densityScale([lead, ...shownRight], zoneHeightOf(box, true));
  const leftW = Math.min(300, Math.round(box.width * 0.34));
  const rightW = Math.max(260, box.width - leftW - 28);
  const leftSize = fitTextSize(lead, 38, 56, leftW, 2, 28);
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.56}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ display: "flex", gap: 28, width: "100%", alignItems: "flex-start" }}>
          <div style={{ flex: `0 0 ${leftW}px`, minWidth: 0 }}>
            <div style={{ width: 54, height: 3, background: palette.accent, marginBottom: 18 }} />
            <div
              style={{
                fontFamily: look.displayFont,
                fontSize: leftSize,
                lineHeight: 1.36,
                fontWeight: look.titleWeight,
                color: palette.ink,
                letterSpacing: look.titleTracking,
                opacity: cue(fadeIn(frame, cueAt(0, 20), dur(18)), 0.35),
                overflowWrap: "break-word",
              }}
            >
              {hl(lead, scene)}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 16, paddingTop: 6 }}>
            {shownRight.map((text, i) => {
              const appear = fadeIn(frame, cueAt(i + 1, 42), dur(18));
              return (
                <div
                  key={`${text}-${i}`}
                  style={{
                    opacity: cue(appear, 0.42),
                    transform: `translateY(${(1 - appear) * 12}px)`,
                    fontSize: Math.round(fitTextSize(text, 38, 44, rightW, 2, 28) * ds),
                    lineHeight: 1.55,
                    color: palette.inkDim,
                    borderBottom: `1px solid ${palette.line}`,
                    paddingBottom: 18,
                    overflowWrap: "break-word",
                  }}
                >
                  {hl(text, scene)}
                </div>
              );
            })}
          </div>
        </div>
      </Body>
    </>
  );
};

export const StatRowLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, spread } = useTiming(scene);
  const box = useSafeBox();
  const rows = statRows(scene).slice(0, 3);
  const { palette } = useStyle();
  const shownBullets = scene.bullets.slice(0, 2);
  const ds = densityScale(shownBullets, zoneHeightOf(box, true));
  const availW = Math.max(360, box.width - 42);
  return (
    <>
      <PhotoLayer
        src={scene.photo}
        variant="backdrop"
        duration={scene.durationInFrames}
        focus={scene.photoFocus}
        aspect={scene.photoAspect}
        dim={0.58}
        ghost={String(scene.index + 1).padStart(2, "0")}
        label={scene.barTitle}
      />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ display: "flex", gap: 14, width: "100%", alignItems: "stretch" }}>
          {rows.map((row, i) => (
            <StatCard
              key={`${row.value}-${i}`}
              label={row.label}
              value={row.value}
              unit={row.unit}
              appear={fadeIn(frame, spread(i, rows.length), dur(16))}
              highlight={i === 0}
              bare
            />
          ))}
        </div>
        {shownBullets.length ? (
          <div style={{ marginTop: 30, display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
            {shownBullets.map((text, i) => (
              <div
                key={text}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "flex-start",
                  opacity: cue(fadeIn(frame, 30 + i * 10, dur(16)), 0.5),
                }}
              >
                <Marker active={i === 0} marginTop={16} />
                <div style={{ flex: 1, minWidth: 0, fontSize: Math.round(fitTextSize(text, 40, 48, availW, 2, 32) * ds), lineHeight: 1.5, color: palette.inkDim, overflowWrap: "break-word" }}>{hl(text, scene)}</div>
              </div>
            ))}
          </div>
        ) : null}
      </Body>
    </>
  );
};

export const ProgressLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, fps, dur, fp, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const shownBullets = (scene.bullets.length ? scene.bullets : scene.lines).slice(0, 2);
  const ds = densityScale(shownBullets, zoneHeightOf(box, true));
  const availW = Math.max(360, box.width - 42);
  const numText = String(scene.number || "0");
  const numSize = fitTextSize(numText, 110, 174, Math.round(box.width * 0.68), 1, 88);
  const target = Number.parseFloat(String(scene.number || "0").replace(/[^\d.]/g, "")) || 0;
  const decimals = String(scene.number || "").includes(".") ? 1 : 0;
  const start = Math.max(6, cueAt(0, 18) + fp.numberDelay);
  const countDur = dur(Math.round(fps * 1.5));
  const value = countUp(frame, target, start, countDur, decimals);
  const fill = interpolate(frame, [start, start + dur(Math.round(fps * 1.8))], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const numScale =
    fp.numberBounce > 1
      ? interpolate(frame, [start + countDur - 4, start + countDur, start + countDur + 8], [1, fp.numberBounce, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.62}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ width: "100%" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, transform: `scale(${numScale})`, transformOrigin: "left bottom" }}>
            <div
              style={{
                fontFamily: look.displayFont,
                fontSize: numSize,
                lineHeight: 1,
                fontWeight: look.titleWeight,
                color: palette.accent,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {scene.number && /[^\d.]/.test(scene.number) ? scene.number : value}
            </div>
            {scene.unit ? (
              <div style={{ fontFamily: look.displayFont, fontSize: Math.round(56 * Math.min(1, numSize / 150)), fontWeight: 700, color: palette.ink }}>{scene.unit}</div>
            ) : null}
          </div>
          <div
            style={{
              marginTop: 24,
              width: "100%",
              height: 24,
              background: palette.line,
              borderRadius: look.radius > 0 ? 12 : 0,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${Math.max(4, fill * 100)}%`,
                height: "100%",
                background: `linear-gradient(90deg, ${palette.accent}66, ${palette.accent})`,
              }}
            />
          </div>
          <div style={{ marginTop: 30, display: "flex", flexDirection: "column", gap: 14 }}>
            {shownBullets.map((text, i) => (
              <div
                key={text}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "flex-start",
                  opacity: cue(fadeIn(frame, cueAt(i + 1, 42), dur(18)), 0.5),
                }}
              >
                <Marker active={i === 0} marginTop={16} />
                <div style={{ flex: 1, minWidth: 0, fontSize: Math.round(fitTextSize(text, 40, 46, availW, 2, 32) * ds), lineHeight: 1.5, color: palette.inkDim, textShadow: "0 2px 16px rgba(0,0,0,0.65)", overflowWrap: "break-word" }}>{hl(text, scene)}</div>
              </div>
            ))}
          </div>
        </div>
      </Body>
    </>
  );
};

export const CompareStackLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, spread } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene);
  const sides = items.length >= 2 ? items.slice(0, 2) : [strip(scene.title), items[0]];
  const ds = densityScale(sides, zoneHeightOf(box, true));
  return (
    <>
      <PhotoLayer
        src={scene.photo}
        variant="backdrop"
        duration={scene.durationInFrames}
        focus={scene.photoFocus}
        aspect={scene.photoAspect}
        dim={0.55}
      />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20, width: "100%" }}>
          {sides.map((text, i) => {
            const appear = fadeIn(frame, spread(i, sides.length), dur(18));
            const accent = i === 1;
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  opacity: cue(appear, 0.35),
                  transform: `translateY(${(1 - appear) * 18}px)`,
                  background: softCardBg(palette),
                  border: `1.5px solid ${accent ? `${palette.accent}66` : palette.line}`,
                  borderLeft: `5px solid ${accent ? palette.accent : palette.inkFaint}`,
                  borderRadius: look.radius,
                  padding: "26px 26px",
                  display: "flex",
                  gap: 18,
                  alignItems: "center",
                }}
              >
                <div
                  style={{
                    flex: "0 0 52px",
                    fontFamily: look.displayFont,
                    fontSize: 36,
                    fontWeight: 800,
                    color: accent ? palette.accent : palette.inkFaint,
                  }}
                >
                  {i === 0 ? "A" : "B"}
                </div>
                <div style={{ flex: 1, minWidth: 0, fontSize: Math.round(fitTextSize(text, 36, 44, Math.max(300, box.width - 140), 2, 28) * ds), lineHeight: 1.45, color: accent ? palette.ink : palette.inkDim, fontWeight: accent ? 700 : 500, overflowWrap: "break-word" }}>
                  {hl(text, scene)}
                </div>
              </div>
            );
          })}
        </div>
      </Body>
    </>
  );
};

export const ListCardsLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene).slice(0, 3);
  const ds = densityScale(items, zoneHeightOf(box, true));
  const cardTextW = Math.max(340, box.width - 108);
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.6}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, width: "100%" }}>
          {items.map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 26 + i * 8), dur(18));
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  opacity: cue(appear, 0.32),
                  transform: `translateX(${(1 - appear) * 26}px)`,
                  display: "flex",
                  alignItems: "center",
                  gap: 18,
                  background: softCardBg(palette),
                  border: `1px solid ${i === 0 ? `${palette.accent}66` : palette.line}`,
                  borderRadius: look.radius,
                  padding: "26px 28px",
                }}
              >
                <Marker active={i === 0} />
                <div style={{ flex: 1, minWidth: 0, fontSize: Math.round((i === 0 ? fitTextSize(text, 42, 48, cardTextW, 2, 30) : fitTextSize(text, 38, 44, cardTextW, 2, 28)) * ds), lineHeight: 1.45, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 700 : 500, overflowWrap: "break-word" }}>
                  {hl(text, scene)}
                </div>
              </div>
            );
          })}
        </div>
      </Body>
    </>
  );
};

export const ChipsLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, spread } = useTiming(scene);
  const { palette } = useStyle();
  const items = itemsOf(scene).slice(0, 4);
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.5}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", width: "100%", marginTop: 8 }}>
          {items.map((text, i) => (
            <Chip key={`${text}-${i}`} text={text} appear={fadeIn(frame, spread(i, items.length), dur(16))} highlight={i === 0} />
          ))}
        </div>
        {scene.bullets[0] ? (
          <div style={{ marginTop: 30, fontSize: 38, lineHeight: 1.45, color: palette.inkDim, opacity: cue(fadeIn(frame, 40, dur(20)), 0.4), overflowWrap: "break-word", width: "100%" }}>
            {hl(scene.bullets[0], scene)}
          </div>
        ) : null}
      </Body>
    </>
  );
};

export const QuoteCardLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur } = useTiming(scene);
  const { palette } = useStyle();
  const enter = fadeIn(frame, 16, dur(20));
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.5}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div
          style={{
            width: "100%",
            padding: "10px 0 10px 28px",
            borderLeft: `4px solid ${palette.accent}`,
            opacity: enter,
            transform: `translateY(${(1 - enter) * 18}px)`,
            textShadow: "0 3px 22px rgba(0,0,0,0.78)",
          }}
        >
          <Quote scene={scene} />
        </div>
      </Body>
    </>
  );
};

const drawCard = (bg: string, line: string, radius: number): React.CSSProperties => ({
  background: bg,
  border: `1.5px solid ${line}`,
  borderRadius: radius,
});

export const QuoteMaskLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur } = useTiming(scene);
  const { palette, look } = useStyle();
  const enter = fadeIn(frame, 14, dur(22));
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.64}
        />
      ) : (
        <AbstractTexture />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ position: "relative", width: "100%", padding: "30px 0" }}>
          <div
            style={{
              position: "absolute",
              left: -10,
              top: 0,
              width: `${Math.min(100, enter * 112)}%`,
              height: "100%",
              background: softCardBg(palette),
              border: `1px solid ${palette.line}`,
              borderRadius: look.radius,
            }}
          />
          <div style={{ position: "relative", padding: "8px 22px", borderLeft: `4px solid ${palette.accent}` }}>
            <Quote scene={scene} />
          </div>
        </div>
      </Body>
    </>
  );
};

export const StepsLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, cueAt } = useTiming(scene);
  const { palette } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene).slice(0, 3);
  const ds = densityScale(items, zoneHeightOf(box, true));
  const stepTextW = Math.max(320, box.width - 64);
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.62}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ position: "relative", width: "100%", paddingLeft: 54 }}>
          <div
            style={{
              position: "absolute",
              left: 20,
              top: 24,
              bottom: 20,
              width: 2,
              background: `linear-gradient(180deg, ${palette.accent}, ${palette.line})`,
            }}
          />
          {items.map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 24 + i * 8), dur(18));
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  position: "relative",
                  opacity: cue(appear, 0.3),
                  transform: `translateY(${(1 - appear) * 14}px)`,
                  paddingBottom: 34,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    left: -43,
                    top: 16,
                    width: 20,
                    height: 20,
                    borderRadius: "50%",
                    background: i === 0 ? palette.accent : palette.bg,
                    border: `3px solid ${i === 0 ? palette.accent : palette.inkFaint}`,
                  }}
                />
                <div style={{ fontSize: Math.round(fitTextSize(text, 40, 46, stepTextW, 2, 30) * ds), lineHeight: 1.48, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 700 : 500, overflowWrap: "break-word" }}>
                  {hl(text, scene)}
                </div>
              </div>
            );
          })}
        </div>
      </Body>
    </>
  );
};

export const TimelineLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, spread } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene).slice(0, 3);
  const ds = densityScale(items, zoneHeightOf(box, true));
  const textW = Math.max(360, box.width - 84);
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.58}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ width: "100%", position: "relative", paddingLeft: 52, display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ position: "absolute", left: 16, top: 26, bottom: 26, width: 4, background: palette.line, borderRadius: 2, overflow: "hidden" }}>
            <div
              style={{
                width: "100%",
                height: `${Math.min(100, fadeIn(frame, 14, dur(26)) * 100)}%`,
                background: `linear-gradient(180deg, ${palette.accent}, ${palette.accent}55)`,
              }}
            />
          </div>
          {items.map((text, i) => {
            const appear = fadeIn(frame, spread(i, items.length) + 8, dur(16));
            const itemSize = Math.round(fitTextSize(text, 40, i === 0 ? 48 : 44, textW, 2, 32) * ds);
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  position: "relative",
                  opacity: cue(appear, 0.3),
                  transform: `translateY(${(1 - appear) * 16}px)`,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    left: -45,
                    top: "50%",
                    width: 22,
                    height: 22,
                    marginTop: -11,
                    borderRadius: look.radius > 0 ? "50%" : 3,
                    transform: look.radius > 0 ? undefined : "rotate(45deg)",
                    background: i === 0 ? palette.accent : palette.bg,
                    border: `3px solid ${i === 0 ? palette.accent : palette.inkFaint}`,
                    boxShadow: i === 0 ? `0 0 18px ${palette.accent}88` : "none",
                  }}
                />
                <div
                  style={{
                    padding: "22px 26px",
                    background: softCardBg(palette),
                    border: `1px solid ${i === 0 ? `${palette.accent}66` : palette.line}`,
                    borderLeft: `4px solid ${i === 0 ? palette.accent : palette.inkFaint}`,
                    borderRadius: look.radius,
                  }}
                >
                  <div
                    style={{
                      fontSize: itemSize,
                      lineHeight: 1.44,
                      fontWeight: i === 0 ? 700 : 500,
                      color: i === 0 ? palette.ink : palette.inkDim,
                      textShadow: "0 2px 14px rgba(0,0,0,0.65)",
                      overflowWrap: "break-word",
                    }}
                  >
                    {hl(text, scene)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Body>
    </>
  );
};

export const LocationCardLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene).slice(0, 2);
  const ds = densityScale(items, zoneHeightOf(box, true));
  const availW = Math.max(320, box.width - 100);
  const enter = fadeIn(frame, 16, dur(20));
  return (
    <>
      <PhotoLayer
        src={scene.photo}
        variant="backdrop"
        duration={scene.durationInFrames}
        focus={scene.photoFocus}
        aspect={scene.photoAspect}
        dim={0.72}
      />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div
          style={{
            ...drawCard(softCardBg(palette), palette.line, look.radius),
            padding: "32px 32px",
            width: "100%",
            opacity: enter,
            transform: `translateY(${(1 - enter) * 16}px)`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
            <div style={{ width: 10, height: 10, borderRadius: 5, background: palette.accent }} />
            <div style={{ fontSize: 32, letterSpacing: 5, fontWeight: 600, color: palette.accent }}>
              {scene.barTitle || scene.kicker}
            </div>
          </div>
          {items.map((text, i) => (
            <div
              key={`${text}-${i}`}
              style={{
                display: "flex",
                gap: 12,
                alignItems: "flex-start",
                marginTop: i === 0 ? 0 : 16,
                opacity: cue(fadeIn(frame, cueAt(i, 28 + i * 8), dur(16)), 0.4),
              }}
            >
              <Marker active={i === 0} marginTop={16} />
              <div style={{ flex: 1, minWidth: 0, fontSize: Math.round((i === 0 ? fitTextSize(text, 42, 46, availW, 2, 32) : fitTextSize(text, 38, 42, availW, 2, 30)) * ds), lineHeight: 1.5, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 700 : 500, overflowWrap: "break-word" }}>
                {hl(text, scene)}
              </div>
            </div>
          ))}
        </div>
      </Body>
    </>
  );
};

export const RevealStackLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene).slice(0, 3);
  const ds = densityScale(items, zoneHeightOf(box, true));
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.62}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
          {items.map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 22 + i * 9), dur(18));
            const lead = i === 0;
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  opacity: cue(appear, lead ? 0.5 : 0.2),
                  transform: `translateY(${(1 - appear) * 14}px)`,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 16,
                  padding: "22px 0",
                  borderBottom: `1px solid ${palette.line}`,
                }}
              >
                <Marker active={lead} marginTop={18} />
                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontFamily: lead ? look.displayFont : undefined,
                    fontSize: Math.round((lead ? 52 : 42) * ds),
                    lineHeight: 1.42,
                    fontWeight: lead ? 800 : 500,
                    color: lead ? palette.ink : palette.inkDim,
                    textShadow: "0 2px 16px rgba(0,0,0,0.65)",
                    overflowWrap: "break-word",
                  }}
                >
                  {hl(text, scene)}
                </div>
              </div>
            );
          })}
        </div>
      </Body>
    </>
  );
};

export const RevealSplitLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, fps, dur } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const keyword = strip((scene.emphasis && scene.emphasis[0]) || scene.title);
  const support = scene.bullets[0] || scene.lines[0] || "";
  const kwSize = fitTextSize(keyword, 48, 92, box.width, 1, 34);
  const pop = interpolate(frame, [10, 10 + dur(Math.round(fps * 0.7))], [0.82, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.68}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ width: "100%", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div
            style={{
              fontFamily: look.displayFont,
              fontSize: kwSize,
              lineHeight: 1.2,
              fontWeight: 900,
              color: palette.accent,
              letterSpacing: look.titleTracking - 1,
              transform: `scale(${pop})`,
              opacity: fadeIn(frame, 10, dur(16)),
              textShadow: "0 4px 26px rgba(0,0,0,0.5)",
              maxWidth: "100%",
              overflowWrap: "anywhere",
            }}
          >
            {keyword}
          </div>
          <div style={{ width: 92, height: 4, background: palette.accent, borderRadius: 2, margin: "24px 0" }} />
          {support ? (
            <div style={{ fontSize: 42, lineHeight: 1.5, color: palette.inkDim, maxWidth: Math.min(840, box.width), overflowWrap: "break-word" }}>{hl(support, scene)}</div>
          ) : null}
        </div>
      </Body>
    </>
  );
};

export const ClosingMinimalLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const line = strip(scene.lines[scene.lines.length - 1] || scene.title);
  const fit = fitTitleBlock(line, {
    width: box.width,
    maxHeight: 340,
    maxSize: 74,
    minSize: 48,
    hardMinSize: 28,
    lineHeight: 1.38,
    letterSpacing: look.titleTracking,
    maxLines: 3,
    preferSingleMaxUnits: 12,
    maxUnitsPerLine: 15,
  });
  const enter = fadeIn(frame, 12, dur(24));
  return (
    <>
      <PhotoLayer
        src={scene.photo}
        variant="backdrop"
        duration={scene.durationInFrames}
        focus={scene.photoFocus}
        aspect={scene.photoAspect}
        dim={0.62}
      />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ width: "100%", textAlign: "center", opacity: enter, transform: `translateY(${(1 - enter) * 20}px)` }}>
          <div
            style={{
              fontFamily: look.displayFont,
              fontSize: fit.size,
              lineHeight: 1.38,
              fontWeight: look.titleWeight,
              color: palette.ink,
              letterSpacing: look.titleTracking,
            }}
          >
            {fit.lines.map((row, idx) => (
              <div key={idx} style={{ overflowWrap: "anywhere" }}>
                {row}
              </div>
            ))}
          </div>
          <div style={{ width: 120, height: 3, background: palette.accent, margin: "28px auto 0" }} />
        </div>
      </Body>
    </>
  );
};

export const HeroSplitLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, cueAt } = useTiming(scene);
  const isFirst = useIsFirstScene();
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const lead = strip(scene.number || scene.emphasis?.[0] || scene.bullets[0] || scene.title);
  const rest = itemsOf(scene).filter((text) => text !== lead).slice(0, 3);
  const leftW = Math.min(320, Math.round(box.width * 0.34));
  const leadSize = fitTextSize(lead, 40, 74, leftW, 2, 30);
  const ds = densityScale(rest, zoneHeightOf(box, true));
  return (
    <>
      <PhotoLayer
        src={scene.photo}
        variant="backdrop"
        duration={scene.durationInFrames}
        focus={scene.photoFocus}
        aspect={scene.photoAspect}
        dim={0.48}
      />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ display: "flex", gap: 26, width: "100%", alignItems: "flex-start" }}>
          <div style={{ flex: `0 0 ${leftW}px`, minWidth: 0 }}>
            <div style={{ width: 54, height: 3, background: palette.accent, marginBottom: 16 }} />
            <div
              style={{
                fontFamily: look.displayFont,
                fontSize: leadSize,
                lineHeight: 1.18,
                fontWeight: 900,
                color: palette.accent,
                opacity: isFirst ? 1 : fadeIn(frame, 14, dur(18)),
                overflowWrap: "anywhere",
              }}
            >
              {lead}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
            {rest.map((text, i) => {
              const itemEnter = isFirst ? 1 : fadeIn(frame, cueAt(i, 30 + i * 8), dur(16));
              return (
                <div
                  key={`${text}-${i}`}
                  style={{
                    display: "flex",
                    gap: 12,
                    alignItems: "flex-start",
                    opacity: cue(itemEnter, 0.4),
                    transform: `translateX(${(1 - itemEnter) * 20}px)`,
                  }}
                >
                  <Marker active={i === 0} marginTop={16} />
                  <div style={{ flex: 1, minWidth: 0, fontSize: Math.round(42 * ds), lineHeight: 1.5, color: i === 0 ? palette.ink : palette.inkDim, overflowWrap: "break-word" }}>{hl(text, scene)}</div>
                </div>
              );
            })}
          </div>
        </div>
      </Body>
    </>
  );
};

export const HeroBackdropLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur } = useTiming(scene);
  const isFirst = useIsFirstScene();
  const masthead = useMastheadInfo();
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const shownItems = itemsOf(scene).slice(0, 2);
  const hideDuplicateHeroTitle = isFirst && masthead.pinMasthead && titlesOverlap(scene.title, masthead.mastheadTitle);
  const titleFit = fitTitleBlock(scene.title, {
    width: box.width,
    maxHeight: 360,
    maxSize: 108,
    minSize: 60,
    hardMinSize: 34,
    lineHeight: 1.18,
    letterSpacing: look.titleTracking,
    maxLines: 3,
    preferSingleMaxUnits: 10,
    maxUnitsPerLine: 13,
  });
  const ds = densityScale(shownItems, zoneHeightOf(box, false));
  const availW = Math.max(360, box.width - 42);
  const enter = isFirst ? 1 : fadeIn(frame, 8, dur(22));
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.4}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `linear-gradient(180deg, ${palette.bg}00 26%, ${palette.bg}55 58%, ${palette.bg}F2 92%)`,
          zIndex: 5,
        }}
      />
      <Body scene={scene}>
        <div style={{ width: "100%", opacity: enter, transform: `translateY(${(1 - enter) * 26}px)` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
            <div style={{ width: 34, height: 3, background: palette.accent }} />
            <div style={{ fontSize: 32, letterSpacing: 6, fontWeight: 600, color: palette.accent }}>
              {scene.barTitle || scene.kicker}
            </div>
          </div>
          {hideDuplicateHeroTitle ? null : (
            <div
              style={{
                fontFamily: look.displayFont,
                fontSize: titleFit.size,
                lineHeight: 1.18,
                fontWeight: 900,
                color: palette.ink,
                letterSpacing: look.titleTracking,
                textShadow: "0 6px 30px rgba(0,0,0,0.55)",
              }}
            >
              {titleFit.lines.map((row, idx) => (
                <div key={idx} style={{ overflowWrap: "anywhere" }}>
                  {row}
                </div>
              ))}
            </div>
          )}
          <div style={{ width: 96, height: 4, background: palette.accent, margin: "24px 0" }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {shownItems.map((text, i) => {
              const itemEnter = isFirst ? 1 : fadeIn(frame, 26 + i * 10, dur(18));
              const bodySize = Math.round(
                (i === 0
                  ? fitTextSize(text, 38, 44, availW, 2, 30)
                  : fitTextSize(text, 34, 40, availW, 2, 28)) * ds,
              );
              return (
                <div
                  key={`${text}-${i}`}
                  style={{
                    display: "flex",
                    gap: 12,
                    alignItems: "flex-start",
                    opacity: cue(itemEnter, 0.42),
                    transform: `translateX(${(1 - itemEnter) * 20}px)`,
                  }}
                >
                  <Marker active={i === 0} marginTop={16} />
                  <div style={{ flex: 1, minWidth: 0, fontSize: bodySize, lineHeight: 1.5, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 600 : 400, overflowWrap: "break-word" }}>
                    {hl(text, scene)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Body>
    </>
  );
};

export const HeroMaskLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur } = useTiming(scene);
  const isFirst = useIsFirstScene();
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const cm = canvasMetrics(box.canvasW, box.canvasH);
  const keyword = strip((scene.emphasis && scene.emphasis[0]) || scene.barTitle || scene.title);
  const support = scene.bullets[0] || scene.lines[0] || strip(scene.title);
  const keywordSize = fitTextSize(keyword, 56, 132, box.width, 1, 36);
  const enter = isFirst ? 1 : fadeIn(frame, 10, dur(24));
  const bandTop = Math.round(cm.height * (660 / 1920));
  const bandH = Math.round(cm.height * (280 / 1920));
  const keyTop = Math.round(cm.height * (590 / 1920));
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.66}
        />
      ) : (
        <AbstractTexture />
      )}
      <div
        style={{
          position: "absolute",
          left: -10,
          right: -10,
          top: bandTop,
          height: bandH,
          background: palette.accent,
          opacity: 0.14,
          transform: `scaleX(${enter})`,
          transformOrigin: "left center",
          zIndex: 6,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: box.left,
          right: box.right,
          top: keyTop,
          textAlign: "center",
          zIndex: 7,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 20}px)`,
        }}
      >
        <div
          style={{
            fontFamily: look.displayFont,
            fontSize: keywordSize,
            lineHeight: 1.02,
            fontWeight: 900,
            color: palette.ink,
            letterSpacing: look.titleTracking - 2,
            textShadow: "0 8px 40px rgba(0,0,0,0.6)",
            overflowWrap: "anywhere",
          }}
        >
          {keyword}
        </div>
      </div>
      <Body scene={scene}>
        <div style={{ width: "100%", textAlign: "center", marginTop: cm.isLandscape ? 48 : 120 }}>
          <div style={{ fontSize: 42, lineHeight: 1.5, color: palette.inkDim, opacity: cue(enter, 0.4), overflowWrap: "break-word" }}>{hl(support, scene)}</div>
        </div>
      </Body>
    </>
  );
};

export const StatHeroLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, fps, dur, fp, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const raw = String(scene.number || "").trim();
  const numSize = fitTextSize(raw || "100", 120, 196, Math.round(box.width * 0.7), 1, 90);
  const shownBullets = scene.bullets.slice(0, 2);
  const ds = densityScale(shownBullets, zoneHeightOf(box, true));
  const numeric = Number.parseFloat(raw.replace(/[^\d.]/g, ""));
  const decimals = raw.includes(".") ? 1 : 0;
  const start = Math.max(6, cueAt(0, 16) + fp.numberDelay);
  const countDur = dur(Math.round(fps * 1.4));
  const shown = Number.isFinite(numeric)
    ? countUp(frame, numeric, start, countDur, decimals)
    : raw;
  const numScale =
    fp.numberBounce > 1
      ? interpolate(frame, [start + countDur - 4, start + countDur, start + countDur + 8], [1, fp.numberBounce, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;
  const rows = statRows(scene).filter((row) => row.value !== raw).slice(0, 2);
  return (
    <>
      <PhotoLayer
        src={scene.photo}
        variant="backdrop"
        duration={scene.durationInFrames}
        focus={scene.photoFocus}
        aspect={scene.photoAspect}
        dim={0.62}
      />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ width: "100%" }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 14, transform: `scale(${numScale})`, transformOrigin: "left bottom" }}>
            <div
              style={{
                fontFamily: look.displayFont,
                fontSize: numSize,
                lineHeight: 0.9,
                fontWeight: 900,
                color: palette.accent,
                letterSpacing: -6,
                fontVariantNumeric: "tabular-nums",
                textShadow: "0 8px 36px rgba(0,0,0,0.5)",
              }}
            >
              {shown}
            </div>
            {scene.unit ? (
              <div style={{ fontFamily: look.displayFont, fontSize: Math.round(60 * Math.min(1, numSize / 160)), fontWeight: 800, color: palette.ink, paddingBottom: 14 }}>
                {scene.unit}
              </div>
            ) : null}
          </div>
          <div style={{ width: "100%", height: 3, background: `linear-gradient(90deg, ${palette.accent}, ${palette.line})`, margin: "28px 0" }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {rows.length
              ? rows.map((row, i) => (
                  <div key={`${row.value}-${i}`} style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
                    <div style={{ fontFamily: look.displayFont, fontSize: Math.round(44 * ds), fontWeight: 800, color: palette.ink, flexShrink: 0 }}>
                      {row.value}
                      <span style={{ fontSize: Math.round(28 * ds), color: palette.inkDim, marginLeft: 4 }}>{row.unit}</span>
                    </div>
                    <div style={{ fontSize: Math.round(36 * ds), color: palette.inkDim, minWidth: 0, overflowWrap: "break-word" }}>{row.label}</div>
                  </div>
                ))
              : shownBullets.map((text, i) => (
                  <div
                    key={text}
                    style={{
                      display: "flex",
                      gap: 12,
                      alignItems: "flex-start",
                      opacity: cue(fadeIn(frame, 34 + i * 10, dur(16)), 0.4),
                    }}
                  >
                    <Marker active={i === 0} marginTop={16} />
                    <div style={{ flex: 1, minWidth: 0, fontSize: Math.round(42 * ds), lineHeight: 1.5, color: palette.inkDim, overflowWrap: "break-word" }}>{hl(text, scene)}</div>
                  </div>
                ))}
          </div>
        </div>
      </Body>
    </>
  );
};

export const BarsLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, spread } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const rows = statRows(scene).slice(0, 3);
  const ds = densityScale(rows.map((r) => r.label), zoneHeightOf(box, true));
  const values = rows.map((row) => Number.parseFloat(row.value) || 0);
  const max = Math.max(1, ...values);
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.62}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ width: "100%" }}>
          {rows.map((row, i) => {
            const appear = fadeIn(frame, spread(i, rows.length), dur(20));
            const ratio = Math.max(0.08, (Number.parseFloat(row.value) || 0) / max);
            const highlight = i === 0;
            return (
              <div key={`${row.value}-${i}`} style={{ marginBottom: 32, opacity: 0.35 + appear * 0.65 }}>
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
                  <div style={{ flex: 1, minWidth: 0, fontSize: Math.round(38 * ds), color: highlight ? palette.ink : palette.inkDim, fontWeight: highlight ? 700 : 500, textShadow: "0 2px 16px rgba(0,0,0,0.65)", overflowWrap: "break-word" }}>
                    {row.label}
                  </div>
                  <div style={{ flexShrink: 0, fontFamily: look.displayFont, fontSize: Math.round(50 * ds), fontWeight: 800, color: highlight ? palette.accent : palette.ink, textShadow: "0 2px 16px rgba(0,0,0,0.65)" }}>
                    {row.value}
                    <span style={{ fontSize: Math.round(28 * ds), color: palette.inkDim, marginLeft: 3 }}>{row.unit}</span>
                  </div>
                </div>
                <div style={{ width: "100%", height: highlight ? 28 : 20, background: palette.line, borderRadius: look.radius, overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${Math.min(100, ratio * appear * 100)}%`,
                      height: "100%",
                      background: highlight ? `linear-gradient(90deg, ${palette.accent}88, ${palette.accent})` : `linear-gradient(90deg, ${palette.inkFaint}66, ${palette.inkFaint})`,
                    }}
                  />
                </div>
              </div>
            );
          })}
          {!rows.length
            ? scene.bullets.slice(0, 2).map((text, i) => (
                <div key={text} style={{ display: "flex", gap: 12, marginBottom: 16, opacity: cue(fadeIn(frame, 30 + i * 9, dur(16)), 0.4) }}>
                  <Marker active={i === 0} marginTop={16} />
                  <div style={{ fontSize: 42, lineHeight: 1.5, color: palette.inkDim, overflowWrap: "break-word" }}>{hl(text, scene)}</div>
                </div>
              ))
            : null}
        </div>
      </Body>
    </>
  );
};

export const CompareSplitLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene);
  const left = items[0] || strip(scene.title);
  const right = items[1] || items[0] || "";
  const colW = Math.max(200, Math.floor((box.width - 3) / 2) - 52);
  const ds = densityScale([left, right], zoneHeightOf(box, true));
  const enter = fadeIn(frame, 12, dur(22));
  return (
    <>
      <PhotoLayer
        src={scene.photo}
        variant="backdrop"
        duration={scene.durationInFrames}
        focus={scene.photoFocus}
        aspect={scene.photoAspect}
        dim={0.66}
      />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ display: "flex", width: "100%", gap: 3, opacity: enter, transform: `translateY(${(1 - enter) * 18}px)` }}>
          {[left, right].map((text, i) => {
            const accent = i === 1;
            const colSize = Math.round(fitTextSize(text, 34, 44, colW, 3, 26) * ds);
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  flex: "1 1 0",
                  minWidth: 0,
                  overflow: "hidden",
                  minHeight: 300,
                  padding: "30px 24px",
                  background: softCardBg(palette),
                  borderTop: `3px solid ${accent ? palette.accent : palette.line}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 16,
                }}
              >
                <div
                  style={{
                    fontFamily: look.displayFont,
                    fontSize: 30,
                    fontWeight: 800,
                    letterSpacing: 4,
                    color: accent ? palette.accent : palette.inkFaint,
                  }}
                >
                  {i === 0 ? "A" : "B"}
                </div>
                <div style={{ fontSize: colSize, lineHeight: 1.48, color: accent ? palette.ink : palette.inkDim, fontWeight: accent ? 700 : 500, overflowWrap: "anywhere" }}>
                  {hl(text, scene)}
                </div>
              </div>
            );
          })}
        </div>
      </Body>
    </>
  );
};

export const ListStackLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, cueAt } = useTiming(scene);
  const { palette } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene).slice(0, 3);
  const ds = densityScale(items, zoneHeightOf(box, true));
  return (
    <>
      {scene.photo ? (
        <PhotoLayer
          src={scene.photo}
          variant="backdrop"
          duration={scene.durationInFrames}
          focus={scene.photoFocus}
          aspect={scene.photoAspect}
          dim={0.62}
        />
      ) : (
        <PlotGrid duration={scene.durationInFrames} />
      )}
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={Boolean(scene.photo)} />
      <Body scene={scene}>
        <div style={{ width: "100%", display: "flex", flexDirection: "column" }}>
          {items.map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 26 + i * 9), dur(18));
            const lead = i === 0;
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  display: "flex",
                  gap: 16,
                  alignItems: "flex-start",
                  padding: "28px 0",
                  borderBottom: `1px solid ${palette.line}`,
                  opacity: cue(appear, lead ? 0.5 : 0.24),
                  transform: `translateX(${(1 - appear) * 18}px)`,
                }}
              >
                <Marker active={lead} marginTop={18} />
                <div style={{ flex: 1, minWidth: 0, fontSize: Math.round((lead ? 48 : 40) * ds), lineHeight: 1.45, fontWeight: lead ? 700 : 500, color: lead ? palette.ink : palette.inkDim, textShadow: "0 2px 16px rgba(0,0,0,0.65)", overflowWrap: "break-word" }}>
                  {hl(text, scene)}
                </div>
              </div>
            );
          })}
        </div>
      </Body>
    </>
  );
};

export const LocationFullLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const items = itemsOf(scene).slice(0, 2);
  const titleFit = fitTitleBlock(scene.title, {
    width: box.width,
    maxHeight: 280,
    maxSize: 84,
    minSize: 52,
    hardMinSize: 30,
    lineHeight: 1.2,
    letterSpacing: look.titleTracking,
    maxLines: 3,
    preferSingleMaxUnits: 12,
    maxUnitsPerLine: 15,
  });
  const ds = densityScale(items, zoneHeightOf(box, false));
  const enter = fadeIn(frame, 8, dur(24));
  return (
    <>
      <PhotoLayer
        src={scene.photo}
        variant="backdrop"
        duration={scene.durationInFrames}
        focus={scene.photoFocus}
        aspect={scene.photoAspect}
        dim={0.34}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `linear-gradient(180deg, ${palette.bg}00 45%, ${palette.bg}66 68%, ${palette.bg}F5 96%)`,
          zIndex: 5,
        }}
      />
      <div
        style={{
          position: "absolute",
          right: canvasMetrics(box.canvasW, box.canvasH).side + 18,
          top: Math.round(canvasMetrics(box.canvasW, box.canvasH).height * (300 / 1920)),
          display: "flex",
          alignItems: "center",
          gap: 12,
          zIndex: 9,
          opacity: enter,
        }}
      >
        <div style={{ width: 18, height: 18, borderRadius: 9, background: palette.accent, boxShadow: `0 0 0 8px ${palette.accent}33` }} />
        <div style={{ fontFamily: look.displayFont, fontSize: 34, fontWeight: 800, color: palette.ink, letterSpacing: 2 }}>
          {scene.barTitle || strip(scene.title).slice(0, 8)}
        </div>
      </div>
      <Body scene={scene}>
        <div style={{ width: "100%", opacity: enter, transform: `translateY(${(1 - enter) * 22}px)` }}>
          <div
            style={{
              fontFamily: look.displayFont,
              fontSize: titleFit.size,
              lineHeight: 1.2,
              fontWeight: 900,
              color: palette.ink,
              letterSpacing: look.titleTracking,
              textShadow: "0 6px 28px rgba(0,0,0,0.6)",
            }}
          >
            {titleFit.lines.map((row, idx) => (
              <div key={idx} style={{ overflowWrap: "anywhere" }}>
                {row}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "24px 0" }}>
            <div style={{ width: 8, height: 8, borderRadius: 4, background: palette.accent }} />
            <div style={{ flex: 1, height: 1, background: `linear-gradient(90deg, ${palette.accent}, ${palette.line})` }} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {items.map((text, i) => (
              <div
                key={`${text}-${i}`}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "flex-start",
                  opacity: cue(fadeIn(frame, cueAt(i, 26 + i * 8), dur(16)), 0.4),
                }}
              >
                <Marker active={i === 0} marginTop={16} />
                <div style={{ flex: 1, minWidth: 0, fontSize: Math.round((i === 0 ? 44 : 40) * ds), lineHeight: 1.5, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 600 : 400, overflowWrap: "break-word" }}>
                  {hl(text, scene)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Body>
    </>
  );
};

export const ClosingCtaLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, dur } = useTiming(scene);
  const { palette, look } = useStyle();
  const box = useSafeBox();
  const line = strip(scene.lines[scene.lines.length - 1] || scene.title);
  const lineFit = fitTitleBlock(line, {
    width: box.width,
    maxHeight: 300,
    maxSize: 74,
    minSize: 48,
    hardMinSize: 28,
    lineHeight: 1.38,
    letterSpacing: look.titleTracking,
    maxLines: 3,
    preferSingleMaxUnits: 12,
    maxUnitsPerLine: 15,
  });
  const enter = fadeIn(frame, 10, dur(24));
  return (
    <>
      <PhotoLayer
        src={scene.photo}
        variant="backdrop"
        duration={scene.durationInFrames}
        focus={scene.photoFocus}
        aspect={scene.photoAspect}
        dim={0.6}
      />
      <Body scene={scene}>
        <div style={{ width: "100%", textAlign: "center", opacity: enter }}>
          <div style={{ fontSize: 32, letterSpacing: 8, fontWeight: 600, color: palette.accent, marginBottom: 22 }}>
            {scene.barTitle || scene.kicker}
          </div>
          <div
            style={{
              fontFamily: look.displayFont,
              fontSize: lineFit.size,
              lineHeight: 1.38,
              fontWeight: look.titleWeight,
              color: palette.ink,
              letterSpacing: look.titleTracking,
              transform: `translateY(${(1 - enter) * 18}px)`,
            }}
          >
            {lineFit.lines.map((row, idx) => (
              <div key={idx} style={{ overflowWrap: "anywhere" }}>
                {row}
              </div>
            ))}
          </div>
          <div style={{ width: 120, height: 3, background: palette.accent, margin: "30px auto 0" }} />
          <div style={{ display: "flex", justifyContent: "center", gap: 16, marginTop: 34, flexWrap: "wrap" }}>
            {itemsOf(scene)
              .slice(0, 2)
              .map((text, i) => (
                <div
                  key={`${text}-${i}`}
                  style={{
                    padding: "18px 34px",
                    borderRadius: look.kickerShape === "pill" ? 999 : look.radius,
                    border: `1.5px solid ${i === 0 ? palette.accent : palette.line}`,
                    background: softCardBg(palette),
                    color: i === 0 ? palette.accent : palette.inkDim,
                    fontSize: 38,
                    fontWeight: 600,
                    maxWidth: "100%",
                    overflowWrap: "anywhere",
                    textShadow: "0 2px 14px rgba(0,0,0,0.7)",
                    opacity: cue(fadeIn(frame, 34 + i * 8, dur(16)), 0.4),
                  }}
                >
                  {text}
                </div>
              ))}
          </div>
        </div>
      </Body>
    </>
  );
};

export const VARIANT_RENDERERS: Record<string, React.FC<{ scene: SceneData }>> = {
  "hero-backdrop": HeroBackdropLayout,
  "hero-mask": HeroMaskLayout,
  "hero-split": HeroSplitLayout,
  "stat-hero": StatHeroLayout,
  bars: BarsLayout,
  "compare-split": CompareSplitLayout,
  "list-stack": ListStackLayout,
  "location-full": LocationFullLayout,
  "closing-cta": ClosingCtaLayout,
  statement: StatementLayout,
  "statement-side": StatementSideLayout,
  "stat-row": StatRowLayout,
  progress: ProgressLayout,
  "compare-stack": CompareStackLayout,
  "list-cards": ListCardsLayout,
  "list-chips": ChipsLayout,
  "quote-card": QuoteCardLayout,
  "quote-mask": QuoteMaskLayout,
  steps: StepsLayout,
  timeline: TimelineLayout,
  "location-card": LocationCardLayout,
  "reveal-stack": RevealStackLayout,
  "reveal-split": RevealSplitLayout,
  "closing-minimal": ClosingMinimalLayout,
};

export const VARIANT_FALLBACK_LAYOUT: Record<string, string> = {
  "hero-backdrop": "hero",
  "hero-mask": "hero",
  "stat-hero": "number",
  bars: "bars",
  "compare-split": "compare",
  "list-stack": "list",
  "location-full": "hero",
  "closing-cta": "closing",
};

export const variantWidth = WIDTH;
