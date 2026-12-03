import React from "react";
import { AbsoluteFill, Img, Video, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { AVATAR_CLIP, useLayout } from "../components/LayoutContext";
import { useStyle } from "../components/StyleContext";
import type { SceneData } from "../types";
import { AVATAR_TRANSITION_FRAMES, resolveAvatarTimelineState } from "./avatarStaging";

const VIDEO_EXT = /\.(mp4|webm|mov|m4v)(\?|$)/i;

export const AvatarLayer: React.FC<{ scenes?: SceneData[] }> = ({ scenes = [] }) => {
  const layout = useLayout();
  const { palette } = useStyle();
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();

  if (layout.mode === "none" || !layout.avatar || !layout.avatar.src) return null;

  const stage = resolveAvatarTimelineState(scenes, layout, frame, width, height, AVATAR_TRANSITION_FRAMES);
  const clip = AVATAR_CLIP[stage.shape];
  const radius = clip ? 0 : stage.borderRadiusPx;
  const ring = Math.max(0, Math.min(32, Number(stage.borderWidth) || 0));
  const drift =
    stage.motion === "float" && stage.preset !== "hero-full"
      ? Math.sin(frame / 26) * Math.min(8, stage.width / 60)
      : 0;
  const breathe =
    stage.motion === "breathe" && stage.preset !== "hero-full"
      ? 1 + Math.sin(frame / 34) * 0.006
      : 1;
  const isVideo = VIDEO_EXT.test(layout.avatar.src);
  const mediaStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: stage.shape === "rounded" || stage.preset === "hero-full" || stage.preset === "half-split" ? stage.fit : "cover",
    objectPosition: "center 36%",
    display: "block",
  };
  const clipStyle: React.CSSProperties = clip
    ? { clipPath: clip }
    : { borderRadius: radius, overflow: "hidden" };
  const zIndex = stage.zLayer === "behind-text" ? 5 : 15;

  // Keep a single <Video> mounted continuously across all scenes (even when opacity === 0 on `hidden` scenes)
  // so lip-sync audio/video clock never resets or drifts.
  return (
    <AbsoluteFill style={{ pointerEvents: "none", zIndex }}>
      <div
        style={{
          position: "absolute",
          left: stage.left,
          top: stage.top + drift,
          width: stage.width,
          height: stage.height,
          opacity: stage.opacity,
          transform: `scale(${breathe})`,
          transformOrigin: "center center",
          background: ring > 0 ? stage.borderColor : "transparent",
          filter: stage.frame && stage.preset !== "hero-full" ? `drop-shadow(0 22px 46px ${palette.bg}CC)` : undefined,
          ...clipStyle,
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: ring,
            background: palette.bgSoft,
            ...(clip
              ? { clipPath: clip }
              : {
                  borderRadius: radius > 0 ? Math.max(0, radius - ring) : 0,
                  overflow: "hidden",
                }),
          }}
        >
          {isVideo ? (
            <Video src={staticFile(layout.avatar.src)} style={mediaStyle} muted loop volume={0} />
          ) : (
            <Img src={staticFile(layout.avatar.src)} style={mediaStyle} />
          )}
        </div>
        {ring > 0 ? (
          <div
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              border: `1px solid ${palette.ink}14`,
              ...(clip ? { clipPath: clip } : { borderRadius: radius }),
            }}
          />
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
