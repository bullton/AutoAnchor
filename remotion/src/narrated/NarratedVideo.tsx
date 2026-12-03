import React from "react";
import { AbsoluteFill, Series, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { LayoutContext, useLayout } from "../components/LayoutContext";
import { useStyle } from "../components/StyleContext";
import type { SceneData, VideoProps } from "../types";
import { MaterialLayout, SCENE_RENDERERS } from "./layouts";
import { VARIANT_FALLBACK_LAYOUT, VARIANT_RENDERERS } from "./variants";
import { SceneShell } from "./SceneShell";
import { AvatarLayer } from "./AvatarLayer";
import { resolveSceneAvatarLayout } from "./avatarStaging";
import { Masthead } from "./Masthead";
import { MotionProvider } from "./sceneMotion";

const resolveRenderer = (scene: SceneData, isMaterial: boolean) => {
  if (isMaterial && scene.photo && scene.layout !== "closing") return MaterialLayout;
  if (scene.variant && VARIANT_RENDERERS[scene.variant]) return VARIANT_RENDERERS[scene.variant];
  const fallback = scene.variant ? VARIANT_FALLBACK_LAYOUT[scene.variant] : "";
  return SCENE_RENDERERS[fallback || scene.layout] || SCENE_RENDERERS.band;
};

const Background: React.FC = () => {
  const { palette, look } = useStyle();
  return (
    <AbsoluteFill style={{ background: palette.bg }}>
      {look.pattern === "glow" ? (
        <>
          <AbsoluteFill
            style={{
              background: `radial-gradient(70% 46% at 20% 6%, ${palette.accent}38 0%, transparent 62%), radial-gradient(64% 44% at 84% 92%, ${palette.accent}2E 0%, transparent 62%)`,
            }}
          />
          <AbsoluteFill
            style={{
              background: `linear-gradient(180deg, ${palette.bgSoft}88 0%, transparent 42%, ${palette.bgSoft}66 100%)`,
            }}
          />
        </>
      ) : (
        <AbsoluteFill
          style={{
            background: `radial-gradient(90% 55% at 78% 6%, ${palette.accentSoft} 0%, transparent 58%)`,
          }}
        />
      )}
      {look.pattern === "lines" ? (
        <AbsoluteFill style={{ opacity: 0.5 }}>
          <svg width="100%" height="100%">
            {Array.from({ length: 24 }).map((_, i) => (
              <line
                key={i}
                x1={0}
                y1={80 + i * 84}
                x2="100%"
                y2={80 + i * 84}
                stroke={palette.line}
                strokeWidth={0.6}
                opacity={i % 4 === 0 ? 0.7 : 0.28}
              />
            ))}
          </svg>
        </AbsoluteFill>
      ) : null}
      {look.pattern === "grid" ? (
        <AbsoluteFill style={{ opacity: 0.55 }}>
          <svg width="100%" height="100%">
            {Array.from({ length: 28 }).map((_, i) => (
              <line
                key={`h${i}`}
                x1={0}
                y1={i * 72}
                x2="100%"
                y2={i * 72}
                stroke={palette.line}
                strokeWidth={0.6}
                opacity={i % 3 === 0 ? 0.8 : 0.3}
              />
            ))}
            {Array.from({ length: 13 }).map((_, i) => (
              <line
                key={`v${i}`}
                x1={i * 90}
                y1={0}
                x2={i * 90}
                y2="100%"
                stroke={palette.line}
                strokeWidth={0.6}
                opacity={i % 3 === 0 ? 0.7 : 0.26}
              />
            ))}
          </svg>
        </AbsoluteFill>
      ) : null}
      {look.pattern === "scan" ? (
        <AbsoluteFill
          style={{
            backgroundImage: `repeating-linear-gradient(180deg, ${palette.line} 0px, ${palette.line} 1px, transparent 1px, transparent 6px)`,
            opacity: 0.55,
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};

const norm = (text: string) => String(text || "").replace(/[\s，。！？、“”"'：:；;·—\-]/g, "");

const creditText = (props: VideoProps) => {
  const list = props.meta?.credits || [];
  if (!list.length) return "";
  const seen = new Set<string>();
  const text = list
    .filter((c) => {
      const key = `${c.author}|${c.license}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((c) => [c.author, c.license].filter(Boolean).join(" · "))
    .filter(Boolean)
    .join(" ／ ");
  return text ? `图片：${text}` : "";
};

export const NarratedVideo: React.FC<VideoProps> = (props) => {
  const { palette } = useStyle();
  const baseLayout = useLayout();
  const { width, height } = useVideoConfig();
  const resolvedFont = palette.font;
  const scenes = props.scenes || [];
  const credits = creditText(props);
  const seriesTitle = String(props.meta?.seriesTitle || "").trim();
  const mastheadMode = props.style?.mastheadMode || "first";
  const mastheadDuplicates = Boolean(seriesTitle) && scenes.some((scene) => norm(scene.title) === norm(seriesTitle));
  const frame = useCurrentFrame();
  const firstDuration = scenes[0]?.durationInFrames ?? 0;
  const firstOpacity =
    firstDuration > 0
      ? interpolate(frame, [Math.max(0, firstDuration - 14), firstDuration], [1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 0;
  const showMasthead = Boolean(seriesTitle) && (mastheadMode !== "first" || (!mastheadDuplicates && firstOpacity > 0.01));
  const mastheadOpacity = mastheadMode === "first" ? firstOpacity : 1;
  const mastheadTagline = mastheadMode === "pin-title" ? "" : props.meta?.seriesTagline;

  return (
    <AbsoluteFill style={{ fontFamily: resolvedFont }}>
      <Background />
      <AbsoluteFill style={{ zIndex: 10 }}>
        <Series>
          {scenes.map((scene: SceneData, sceneIndex: number) => {
            const isMaterial =
              scene.photoSource === "material" || /(^|\/)custom-[^/]+$/i.test(String(scene.photo || ""));
            const Renderer = resolveRenderer(scene, isMaterial);
            const withCredits =
              scene.layout === "closing" ? ({ ...scene, credits } as SceneData & { credits: string }) : scene;
            const sceneLayout = resolveSceneAvatarLayout(baseLayout, scene.avatar, width, height).layout;
            return (
              <Series.Sequence key={scene.id} durationInFrames={scene.durationInFrames}>
                <LayoutContext.Provider value={sceneLayout}>
                  <MotionProvider
                    motion={scene.motion}
                    pace={scene.pace}
                    focal={scene.focal}
                    isFirst={sceneIndex === 0}
                    mastheadTitle={showMasthead ? seriesTitle : ""}
                    pinMasthead={showMasthead && mastheadMode !== "first"}
                  >
                    <SceneShell duration={scene.durationInFrames} transition={scene.transition} isFirst={sceneIndex === 0}>
                      <Renderer scene={withCredits} />
                    </SceneShell>
                  </MotionProvider>
                </LayoutContext.Provider>
              </Series.Sequence>
            );
          })}
        </Series>
      </AbsoluteFill>
      <AvatarLayer scenes={scenes} />
      {showMasthead ? (
        <AbsoluteFill style={{ opacity: mastheadOpacity, zIndex: 20 }}>
          <Masthead title={seriesTitle} tagline={mastheadTagline} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};
