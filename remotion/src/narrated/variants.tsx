import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { useStyle } from "../components/StyleContext";
import type { SceneData } from "../types";
import { countUp, cue, fadeIn } from "./motion";
import {
  AbstractTexture,
  Body,
  Chip,
  Marker,
  PhotoLayer,
  PlotGrid,
  StatCard,
  TitleBar,
} from "./parts";
import { WIDTH } from "./tokens";

const strip = (text: string) => String(text || "").replace(/[“”"]/g, "").replace(/[。！？!?]+$/g, "").trim();

const useTiming = (scene: SceneData) => {
  const { fps } = useVideoConfig();
  const frame = useCurrentFrame();
  const cueAt = (i: number, fallbackLead = 18) => {
    const cues = scene.cues || [];
    if (!cues.length) return fallbackLead + i * Math.round(fps * 1.1);
    const hit = cues[Math.min(i, cues.length - 1)];
    return Math.max(fallbackLead, Math.round(hit.at * fps) + 4);
  };
  const spread = (i: number, count: number) => {
    const usable = Math.min(Math.round(scene.durationInFrames * 0.4), 240);
    return 12 + Math.round((usable / Math.max(1, count)) * i);
  };
  return { frame, fps, cueAt, spread };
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
  const items = itemsOf(scene);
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
          fontSize: items[0] && items[0].length > 18 ? 42 : 52,
          lineHeight: 1.42,
          fontWeight: look.titleWeight,
          color: palette.ink,
          letterSpacing: look.titleTracking,
          textAlign: align,
        }}
      >
        {items[0]}
      </div>
      {items.length > 1 ? (
        <div
          style={{
            marginTop: 22,
            fontSize: 27,
            lineHeight: 1.5,
            color: palette.inkDim,
            textAlign: align,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          {items.slice(1, 3).map((text) => (
            <div key={text}>{text}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export const StatementLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene);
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
        <div style={{ display: "flex", flexDirection: "column", width: "100%", gap: 6 }}>
          {items.slice(0, 2).map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 24 + i * 10), 20);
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
                  fontSize: i === 0 ? 42 : 31,
                  lineHeight: 1.45,
                  fontWeight: i === 0 ? 700 : 500,
                  color: i === 0 ? palette.ink : palette.inkDim,
                  textShadow: "0 2px 18px rgba(0,0,0,0.6)",
                }}
              >
                {text}
              </div>
            );
          })}
        </div>
      </Body>
    </>
  );
};

export const StatementSideLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene);
  const lead = items[0] || strip(scene.title);
  const rest = items.slice(1, 3);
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
          <div style={{ flex: "0 0 260px" }}>
            <div style={{ width: 54, height: 3, background: palette.accent, marginBottom: 18 }} />
            <div
              style={{
                fontFamily: look.displayFont,
                fontSize: 40,
                lineHeight: 1.36,
                fontWeight: look.titleWeight,
                color: palette.ink,
                letterSpacing: look.titleTracking,
                opacity: cue(fadeIn(frame, cueAt(0, 20), 18), 0.35),
              }}
            >
              {lead}
            </div>
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16, paddingTop: 6 }}>
            {(rest.length ? rest : items.slice(0, 2)).map((text, i) => {
              const appear = fadeIn(frame, cueAt(i + 1, 42), 18);
              return (
                <div
                  key={`${text}-${i}`}
                  style={{
                    opacity: cue(appear, 0.42),
                    transform: `translateY(${(1 - appear) * 12}px)`,
                    fontSize: 27,
                    lineHeight: 1.55,
                    color: palette.inkDim,
                    borderBottom: `1px solid ${palette.line}`,
                    paddingBottom: 14,
                  }}
                >
                  {text}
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
  const { frame, spread } = useTiming(scene);
  const rows = statRows(scene).slice(0, 3);
  const { palette } = useStyle();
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
              appear={fadeIn(frame, spread(i, rows.length), 16)}
              highlight={i === 0}
              bare
            />
          ))}
        </div>
        {scene.bullets.length ? (
          <div style={{ marginTop: 26, display: "flex", flexDirection: "column", gap: 10, width: "100%" }}>
            {scene.bullets.slice(0, 2).map((text, i) => (
              <div
                key={text}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "flex-start",
                  opacity: cue(fadeIn(frame, 30 + i * 10, 16), 0.5),
                }}
              >
                <Marker active={i === 0} marginTop={12} />
                <div style={{ fontSize: 27, lineHeight: 1.5, color: palette.inkDim }}>{text}</div>
              </div>
            ))}
          </div>
        ) : null}
      </Body>
    </>
  );
};

export const ProgressLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, fps, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const target = Number.parseFloat(String(scene.number || "0").replace(/[^\d.]/g, "")) || 0;
  const decimals = String(scene.number || "").includes(".") ? 1 : 0;
  const start = cueAt(0, 18);
  const value = countUp(frame, target, start, Math.round(fps * 1.5), decimals);
  const fill = interpolate(frame, [start, start + Math.round(fps * 1.8)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <>
      <PlotGrid duration={scene.durationInFrames} />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={false} />
      <Body scene={scene}>
        <div style={{ width: "100%" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
            <div
              style={{
                fontFamily: look.displayFont,
                fontSize: 156,
                lineHeight: 1,
                fontWeight: look.titleWeight,
                color: palette.accent,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {scene.number && /[^\d.]/.test(scene.number) ? scene.number : value}
            </div>
            {scene.unit ? (
              <div style={{ fontFamily: look.displayFont, fontSize: 48, fontWeight: 700, color: palette.ink }}>{scene.unit}</div>
            ) : null}
          </div>
          <div
            style={{
              marginTop: 22,
              width: "100%",
              height: 18,
              background: palette.line,
              borderRadius: look.radius > 0 ? 9 : 0,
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
          <div style={{ marginTop: 26, display: "flex", flexDirection: "column", gap: 12 }}>
            {(scene.bullets.length ? scene.bullets : scene.lines).slice(0, 2).map((text, i) => (
              <div
                key={text}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "flex-start",
                  opacity: cue(fadeIn(frame, cueAt(i + 1, 42), 18), 0.5),
                }}
              >
                <Marker active={i === 0} marginTop={12} />
                <div style={{ fontSize: 28, lineHeight: 1.5, color: palette.inkDim }}>{text}</div>
              </div>
            ))}
          </div>
        </div>
      </Body>
    </>
  );
};

export const CompareStackLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, spread } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene);
  const sides = items.length >= 2 ? items.slice(0, 2) : [strip(scene.title), items[0]];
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
        <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
          {sides.map((text, i) => {
            const appear = fadeIn(frame, spread(i, sides.length), 18);
            const accent = i === 1;
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  opacity: cue(appear, 0.35),
                  transform: `translateY(${(1 - appear) * 18}px)`,
                  background: accent ? palette.accentSoft : palette.bgSoft,
                  border: `1.5px solid ${accent ? `${palette.accent}66` : palette.line}`,
                  borderLeft: `5px solid ${accent ? palette.accent : palette.inkFaint}`,
                  borderRadius: look.radius,
                  padding: "24px 26px",
                  display: "flex",
                  gap: 18,
                  alignItems: "center",
                }}
              >
                <div
                  style={{
                    flex: "0 0 46px",
                    fontFamily: look.displayFont,
                    fontSize: 30,
                    fontWeight: 800,
                    color: accent ? palette.accent : palette.inkFaint,
                  }}
                >
                  {i === 0 ? "A" : "B"}
                </div>
                <div style={{ fontSize: 31, lineHeight: 1.45, color: accent ? palette.ink : palette.inkDim, fontWeight: accent ? 700 : 500 }}>
                  {text}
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
  const { frame, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene).slice(0, 3);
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
        <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
          {items.map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 26 + i * 8), 18);
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  opacity: cue(appear, 0.32),
                  transform: `translateX(${(1 - appear) * 26}px)`,
                  display: "flex",
                  alignItems: "center",
                  gap: 18,
                  background: palette.bgSoft,
                  border: `1px solid ${i === 0 ? `${palette.accent}66` : palette.line}`,
                  borderRadius: look.radius,
                  padding: "20px 24px",
                }}
              >
                <div
                  style={{
                    flex: "0 0 54px",
                    height: 54,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: i === 0 ? palette.accent : "transparent",
                    border: `1.5px solid ${i === 0 ? palette.accent : palette.inkFaint}`,
                    borderRadius: look.radius,
                    color: i === 0 ? palette.bg : palette.inkDim,
                    fontFamily: look.displayFont,
                    fontSize: 25,
                    fontWeight: 800,
                  }}
                >
                  {String(i + 1).padStart(2, "0")}
                </div>
                <div style={{ fontSize: 30, lineHeight: 1.45, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 700 : 500 }}>
                  {text}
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
  const { frame, spread } = useTiming(scene);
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
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", width: "100%", marginTop: 8 }}>
          {items.map((text, i) => (
            <Chip key={`${text}-${i}`} text={text} appear={fadeIn(frame, spread(i, items.length), 16)} highlight={i === 0} />
          ))}
        </div>
        {scene.bullets[0] ? (
          <div style={{ marginTop: 28, fontSize: 25, color: palette.inkDim, opacity: cue(fadeIn(frame, 40, 20), 0.4) }}>
            {scene.bullets[0]}
          </div>
        ) : null}
      </Body>
    </>
  );
};

export const QuoteCardLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame } = useTiming(scene);
  const { palette } = useStyle();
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
            opacity: fadeIn(frame, 16, 20),
            transform: `translateY(${(1 - fadeIn(frame, 16, 20)) * 18}px)`,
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
  const { frame } = useTiming(scene);
  const { palette, look } = useStyle();
  const enter = fadeIn(frame, 14, 22);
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
              background: palette.accent,
              opacity: 0.16,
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
  const { frame, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene).slice(0, 3);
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
        <div style={{ position: "relative", width: "100%", paddingLeft: 42 }}>
          <div
            style={{
              position: "absolute",
              left: 15,
              top: 22,
              bottom: 18,
              width: 2,
              background: `linear-gradient(180deg, ${palette.accent}, ${palette.line})`,
            }}
          />
          {items.map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 24 + i * 8), 18);
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  position: "relative",
                  opacity: cue(appear, 0.3),
                  transform: `translateY(${(1 - appear) * 14}px)`,
                  paddingBottom: 26,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    left: -42,
                    top: 0,
                    width: 32,
                    height: 32,
                    borderRadius: "50%",
                    background: i === 0 ? palette.accent : palette.bgSoft,
                    border: `2px solid ${i === 0 ? palette.accent : palette.inkFaint}`,
                    color: i === 0 ? palette.bg : palette.inkDim,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: look.displayFont,
                    fontSize: 17,
                    fontWeight: 800,
                  }}
                >
                  {i + 1}
                </div>
                <div style={{ fontSize: 31, lineHeight: 1.5, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 700 : 500 }}>
                  {text}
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
  const { frame, spread } = useTiming(scene);
  const { palette } = useStyle();
  const items = itemsOf(scene).slice(0, 3);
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
        <div style={{ width: "100%", paddingTop: 10 }}>
          <div style={{ position: "relative", height: 3, background: palette.line, margin: "0 6px" }}>
            <div
              style={{
                width: `${Math.min(100, fadeIn(frame, 16, 22) * 100)}%`,
                height: "100%",
                background: `linear-gradient(90deg, ${palette.accent}, ${palette.accent}44)`,
              }}
            />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 0 }}>
            {items.map((text, i) => {
              const appear = fadeIn(frame, spread(i, items.length) + 8, 16);
              return (
                <div key={`${text}-${i}`} style={{ flex: 1, padding: "26px 10px 0", opacity: cue(appear, 0.28) }}>
                  <div
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: "50%",
                      background: i === 0 ? palette.accent : "transparent",
                      border: `2px solid ${i === 0 ? palette.accent : palette.inkFaint}`,
                      marginTop: -36,
                      marginBottom: 22,
                    }}
                  />
                  <div
                    style={{
                      fontSize: i === 0 ? 30 : 26,
                      lineHeight: 1.45,
                      color: i === 0 ? palette.ink : palette.inkDim,
                      textShadow: "0 2px 16px rgba(0,0,0,0.75)",
                    }}
                  >
                    {text}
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

export const LocationCardLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene).slice(0, 2);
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
            ...drawCard(`${palette.bgSoft}E6`, palette.line, look.radius),
            padding: "26px 28px",
            width: "100%",
            opacity: fadeIn(frame, 16, 20),
            transform: `translateY(${(1 - fadeIn(frame, 16, 20)) * 16}px)`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
            <div style={{ width: 10, height: 10, borderRadius: 5, background: palette.accent }} />
            <div style={{ fontSize: 22, letterSpacing: 5, fontWeight: 600, color: palette.accent }}>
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
                marginTop: i === 0 ? 0 : 14,
                opacity: cue(fadeIn(frame, cueAt(i, 28 + i * 8), 16), 0.4),
              }}
            >
              <Marker active={i === 0} marginTop={12} />
              <div style={{ fontSize: i === 0 ? 31 : 27, lineHeight: 1.5, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 700 : 500 }}>
                {text}
              </div>
            </div>
          ))}
        </div>
      </Body>
    </>
  );
};

export const RevealStackLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene).slice(0, 3);
  return (
    <>
      <PlotGrid duration={scene.durationInFrames} />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={false} />
      <Body scene={scene}>
        <div style={{ display: "flex", flexDirection: "column", width: "100%", gap: 6 }}>
          {items.map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 22 + i * 9), 18);
            const lead = i === 0;
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  opacity: cue(appear, lead ? 0.5 : 0.2),
                  transform: `translateY(${(1 - appear) * 14}px)`,
                  display: "flex",
                  alignItems: "baseline",
                  gap: 16,
                  marginTop: 10,
                  paddingBottom: 14,
                  borderBottom: `1px solid ${palette.line}`,
                }}
              >
                <div
                  style={{
                    fontFamily: look.displayFont,
                    fontSize: lead ? 24 : 20,
                    fontWeight: 800,
                    color: lead ? palette.accent : palette.inkFaint,
                  }}
                >
                  {String(i + 1).padStart(2, "0")}
                </div>
                <div
                  style={{
                    fontFamily: lead ? look.displayFont : undefined,
                    fontSize: lead ? 38 : 27,
                    lineHeight: 1.42,
                    fontWeight: lead ? 800 : 500,
                    color: lead ? palette.ink : palette.inkDim,
                  }}
                >
                  {text}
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
  const { frame, fps } = useTiming(scene);
  const { palette, look } = useStyle();
  const keyword = strip((scene.emphasis && scene.emphasis[0]) || scene.title);
  const support = scene.bullets[0] || scene.lines[0] || "";
  const pop = interpolate(frame, [10, 10 + Math.round(fps * 0.7)], [0.82, 1], {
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
              fontSize: keyword.length > 8 ? 58 : 76,
              lineHeight: 1.2,
              fontWeight: 900,
              color: palette.accent,
              letterSpacing: look.titleTracking - 1,
              transform: `scale(${pop})`,
              opacity: fadeIn(frame, 10, 16),
              textShadow: "0 4px 26px rgba(0,0,0,0.5)",
            }}
          >
            {keyword}
          </div>
          <div style={{ width: 92, height: 4, background: palette.accent, borderRadius: 2, margin: "22px 0" }} />
          {support ? (
            <div style={{ fontSize: 30, lineHeight: 1.55, color: palette.inkDim, maxWidth: 760 }}>{support}</div>
          ) : null}
        </div>
      </Body>
    </>
  );
};

export const ClosingMinimalLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame } = useTiming(scene);
  const { palette, look } = useStyle();
  const line = strip(scene.lines[scene.lines.length - 1] || scene.title);
  const enter = fadeIn(frame, 12, 24);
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
              fontSize: line.length > 18 ? 40 : 50,
              lineHeight: 1.4,
              fontWeight: look.titleWeight,
              color: palette.ink,
              letterSpacing: look.titleTracking,
            }}
          >
            {line}
          </div>
          <div style={{ width: 120, height: 3, background: palette.accent, margin: "28px auto 0" }} />
        </div>
      </Body>
    </>
  );
};

export const HeroSplitLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const lead = strip(scene.number || scene.emphasis?.[0] || scene.bullets[0] || scene.title);
  const rest = itemsOf(scene).filter((text) => text !== lead).slice(0, 3);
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
          <div style={{ flex: "0 0 300px" }}>
            <div style={{ width: 54, height: 3, background: palette.accent, marginBottom: 16 }} />
            <div
              style={{
                fontFamily: look.displayFont,
                fontSize: lead.length > 10 ? 44 : 64,
                lineHeight: 1.18,
                fontWeight: 900,
                color: palette.accent,
                opacity: fadeIn(frame, 14, 18),
              }}
            >
              {lead}
            </div>
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 14 }}>
            {rest.map((text, i) => (
              <div
                key={`${text}-${i}`}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "flex-start",
                  opacity: cue(fadeIn(frame, cueAt(i, 30 + i * 8), 16), 0.4),
                  transform: `translateX(${(1 - fadeIn(frame, cueAt(i, 30 + i * 8), 16)) * 20}px)`,
                }}
              >
                <Marker active={i === 0} marginTop={12} />
                <div style={{ fontSize: 28, lineHeight: 1.5, color: i === 0 ? palette.ink : palette.inkDim }}>{text}</div>
              </div>
            ))}
          </div>
        </div>
      </Body>
    </>
  );
};

export const HeroBackdropLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene);
  const enter = fadeIn(frame, 8, 22);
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
            <div style={{ fontSize: 22, letterSpacing: 6, fontWeight: 600, color: palette.accent }}>
              {scene.barTitle || scene.kicker}
            </div>
          </div>
          <div
            style={{
              fontFamily: look.displayFont,
              fontSize: 48,
              lineHeight: 1.16,
              fontWeight: 900,
              color: palette.ink,
              letterSpacing: look.titleTracking,
              textShadow: "0 6px 30px rgba(0,0,0,0.55)",
            }}
          >
            {strip(scene.title)}
          </div>
          <div style={{ width: 96, height: 4, background: palette.accent, margin: "24px 0" }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {items.slice(0, 2).map((text, i) => (
              <div
                key={`${text}-${i}`}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "flex-start",
                  opacity: cue(fadeIn(frame, 26 + i * 10, 18), 0.42),
                  transform: `translateX(${(1 - fadeIn(frame, 26 + i * 10, 18)) * 20}px)`,
                }}
              >
                <Marker active={i === 0} marginTop={12} />
                <div style={{ fontSize: i === 0 ? 30 : 26, lineHeight: 1.5, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 600 : 400 }}>
                  {text}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Body>
    </>
  );
};

export const HeroMaskLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame } = useTiming(scene);
  const { palette, look } = useStyle();
  const keyword = strip((scene.emphasis && scene.emphasis[0]) || scene.barTitle || scene.title);
  const support = scene.bullets[0] || scene.lines[0] || strip(scene.title);
  const enter = fadeIn(frame, 10, 24);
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
          top: 760,
          height: 320,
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
          left: 0,
          right: 0,
          top: 690,
          textAlign: "center",
          zIndex: 7,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 20}px)`,
        }}
      >
        <div
          style={{
            fontFamily: look.displayFont,
            fontSize: keyword.length > 7 ? 96 : 132,
            lineHeight: 0.98,
            fontWeight: 900,
            color: palette.ink,
            letterSpacing: look.titleTracking - 2,
            textShadow: "0 8px 40px rgba(0,0,0,0.6)",
          }}
        >
          {keyword}
        </div>
      </div>
      <Body scene={scene}>
        <div style={{ width: "100%", textAlign: "center" }}>
          <div style={{ fontSize: 29, lineHeight: 1.55, color: palette.inkDim, opacity: cue(enter, 0.4) }}>{support}</div>
        </div>
      </Body>
    </>
  );
};

export const StatHeroLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, fps, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const raw = String(scene.number || "").trim();
  const numeric = Number.parseFloat(raw.replace(/[^\d.]/g, ""));
  const decimals = raw.includes(".") ? 1 : 0;
  const start = cueAt(0, 16);
  const shown = Number.isFinite(numeric)
    ? countUp(frame, numeric, start, Math.round(fps * 1.4), decimals)
    : raw;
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
          <div style={{ display: "flex", alignItems: "flex-end", gap: 14 }}>
            <div
              style={{
                fontFamily: look.displayFont,
                fontSize: 186,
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
              <div style={{ fontFamily: look.displayFont, fontSize: 54, fontWeight: 800, color: palette.ink, paddingBottom: 14 }}>
                {scene.unit}
              </div>
            ) : null}
          </div>
          <div style={{ width: "100%", height: 3, background: `linear-gradient(90deg, ${palette.accent}, ${palette.line})`, margin: "26px 0" }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {rows.length
              ? rows.map((row, i) => (
                  <div key={`${row.value}-${i}`} style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
                    <div style={{ fontFamily: look.displayFont, fontSize: 34, fontWeight: 800, color: palette.ink }}>
                      {row.value}
                      <span style={{ fontSize: 22, color: palette.inkDim, marginLeft: 4 }}>{row.unit}</span>
                    </div>
                    <div style={{ fontSize: 25, color: palette.inkDim }}>{row.label}</div>
                  </div>
                ))
              : scene.bullets.slice(0, 2).map((text, i) => (
                  <div
                    key={text}
                    style={{
                      display: "flex",
                      gap: 12,
                      alignItems: "flex-start",
                      opacity: cue(fadeIn(frame, 34 + i * 10, 16), 0.4),
                    }}
                  >
                    <Marker active={i === 0} marginTop={11} />
                    <div style={{ fontSize: 27, lineHeight: 1.5, color: palette.inkDim }}>{text}</div>
                  </div>
                ))}
          </div>
        </div>
      </Body>
    </>
  );
};

export const BarsLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame, spread } = useTiming(scene);
  const { palette, look } = useStyle();
  const rows = statRows(scene).slice(0, 3);
  const values = rows.map((row) => Number.parseFloat(row.value) || 0);
  const max = Math.max(1, ...values);
  return (
    <>
      <PlotGrid duration={scene.durationInFrames} />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={false} />
      <Body scene={scene}>
        <div style={{ width: "100%" }}>
          {rows.map((row, i) => {
            const appear = fadeIn(frame, spread(i, rows.length), 20);
            const ratio = Math.max(0.08, (Number.parseFloat(row.value) || 0) / max);
            const highlight = i === 0;
            return (
              <div key={`${row.value}-${i}`} style={{ marginBottom: 30, opacity: 0.35 + appear * 0.65 }}>
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 12 }}>
                  <div style={{ fontSize: 26, color: highlight ? palette.ink : palette.inkDim, fontWeight: highlight ? 700 : 500 }}>
                    {row.label}
                  </div>
                  <div style={{ fontFamily: look.displayFont, fontSize: 38, fontWeight: 800, color: highlight ? palette.accent : palette.ink }}>
                    {row.value}
                    <span style={{ fontSize: 22, color: palette.inkDim, marginLeft: 3 }}>{row.unit}</span>
                  </div>
                </div>
                <div style={{ width: "100%", height: highlight ? 22 : 15, background: palette.line, borderRadius: look.radius, overflow: "hidden" }}>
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
                <div key={text} style={{ display: "flex", gap: 12, marginBottom: 16, opacity: cue(fadeIn(frame, 30 + i * 9, 16), 0.4) }}>
                  <Marker active={i === 0} marginTop={11} />
                  <div style={{ fontSize: 27, lineHeight: 1.5, color: palette.inkDim }}>{text}</div>
                </div>
              ))
            : null}
        </div>
      </Body>
    </>
  );
};

export const CompareSplitLayout: React.FC<{ scene: SceneData }> = ({ scene }) => {
  const { frame } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene);
  const left = items[0] || strip(scene.title);
  const right = items[1] || items[0] || "";
  const enter = fadeIn(frame, 12, 22);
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
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  flex: "1 1 0",
                  minWidth: 0,
                  overflow: "hidden",
                  minHeight: 280,
                  padding: "26px 22px",
                  background: accent ? `${palette.accent}1F` : palette.bgSoft,
                  borderTop: `3px solid ${accent ? palette.accent : palette.line}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                }}
              >
                <div
                  style={{
                    fontFamily: look.displayFont,
                    fontSize: 24,
                    fontWeight: 800,
                    letterSpacing: 4,
                    color: accent ? palette.accent : palette.inkFaint,
                  }}
                >
                  {i === 0 ? "A" : "B"}
                </div>
                <div style={{ fontSize: 27, lineHeight: 1.5, color: accent ? palette.ink : palette.inkDim, fontWeight: accent ? 700 : 500, wordBreak: "break-word" }}>
                  {text}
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
  const { frame, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene).slice(0, 3);
  return (
    <>
      <PlotGrid duration={scene.durationInFrames} />
      <TitleBar kicker={scene.kicker} title={scene.title} overlay={false} />
      <Body scene={scene}>
        <div style={{ width: "100%", display: "flex", flexDirection: "column" }}>
          {items.map((text, i) => {
            const appear = fadeIn(frame, cueAt(i, 26 + i * 9), 18);
            const lead = i === 0;
            return (
              <div
                key={`${text}-${i}`}
                style={{
                  display: "flex",
                  gap: 22,
                  alignItems: "baseline",
                  padding: "24px 0",
                  borderBottom: `1px solid ${palette.line}`,
                  opacity: cue(appear, lead ? 0.5 : 0.24),
                  transform: `translateX(${(1 - appear) * 18}px)`,
                }}
              >
                <div
                  style={{
                    fontFamily: look.displayFont,
                    fontSize: lead ? 34 : 26,
                    fontWeight: 900,
                    color: lead ? palette.accent : palette.inkFaint,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {String(i + 1).padStart(2, "0")}
                </div>
                <div style={{ flex: 1, fontSize: lead ? 34 : 28, lineHeight: 1.45, fontWeight: lead ? 700 : 500, color: lead ? palette.ink : palette.inkDim }}>
                  {text}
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
  const { frame, cueAt } = useTiming(scene);
  const { palette, look } = useStyle();
  const items = itemsOf(scene).slice(0, 2);
  const enter = fadeIn(frame, 8, 24);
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
          right: 84,
          top: 300,
          display: "flex",
          alignItems: "center",
          gap: 12,
          zIndex: 9,
          opacity: enter,
        }}
      >
        <div style={{ width: 18, height: 18, borderRadius: 9, background: palette.accent, boxShadow: `0 0 0 8px ${palette.accent}33` }} />
        <div style={{ fontFamily: look.displayFont, fontSize: 30, fontWeight: 800, color: palette.ink, letterSpacing: 2 }}>
          {scene.barTitle || strip(scene.title).slice(0, 8)}
        </div>
      </div>
      <Body scene={scene}>
        <div style={{ width: "100%", opacity: enter, transform: `translateY(${(1 - enter) * 22}px)` }}>
          <div
            style={{
              fontFamily: look.displayFont,
              fontSize: 40,
              lineHeight: 1.2,
              fontWeight: 900,
              color: palette.ink,
              letterSpacing: look.titleTracking,
              textShadow: "0 6px 28px rgba(0,0,0,0.6)",
            }}
          >
            {strip(scene.title)}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "22px 0" }}>
            <div style={{ width: 8, height: 8, borderRadius: 4, background: palette.accent }} />
            <div style={{ flex: 1, height: 1, background: `linear-gradient(90deg, ${palette.accent}, ${palette.line})` }} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {items.map((text, i) => (
              <div
                key={`${text}-${i}`}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "flex-start",
                  opacity: cue(fadeIn(frame, cueAt(i, 26 + i * 8), 16), 0.4),
                }}
              >
                <Marker active={i === 0} marginTop={12} />
                <div style={{ fontSize: i === 0 ? 30 : 26, lineHeight: 1.5, color: i === 0 ? palette.ink : palette.inkDim, fontWeight: i === 0 ? 600 : 400 }}>
                  {text}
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
  const { frame } = useTiming(scene);
  const { palette, look } = useStyle();
  const line = strip(scene.lines[scene.lines.length - 1] || scene.title);
  const enter = fadeIn(frame, 10, 24);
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
          <div style={{ fontSize: 22, letterSpacing: 8, fontWeight: 600, color: palette.accent, marginBottom: 22 }}>
            {scene.barTitle || scene.kicker}
          </div>
          <div
            style={{
              fontFamily: look.displayFont,
              fontSize: line.length > 22 ? 34 : line.length > 14 ? 40 : 52,
              lineHeight: 1.4,
              fontWeight: look.titleWeight,
              color: palette.ink,
              letterSpacing: look.titleTracking,
              transform: `translateY(${(1 - enter) * 18}px)`,
            }}
          >
            {line}
          </div>
          <div style={{ width: 120, height: 3, background: palette.accent, margin: "30px auto 0" }} />
          <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 32, flexWrap: "wrap" }}>
            {itemsOf(scene)
              .slice(0, 2)
              .map((text, i) => (
                <div
                  key={`${text}-${i}`}
                  style={{
                    padding: "14px 26px",
                    borderRadius: look.kickerShape === "pill" ? 999 : look.radius,
                    border: `1.5px solid ${i === 0 ? palette.accent : palette.line}`,
                    background: "transparent",
                    color: i === 0 ? palette.accent : palette.inkDim,
                    fontSize: 24,
                    fontWeight: 600,
                    textShadow: "0 2px 14px rgba(0,0,0,0.7)",
                    opacity: cue(fadeIn(frame, 34 + i * 8, 16), 0.4),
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
