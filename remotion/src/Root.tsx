import { Composition, Still } from "remotion";
import type { FC } from "react";
import { defaultLayout } from "./components/LayoutContext";
import { CoverImage } from "./CoverImage";
import { OralVideo } from "./OralVideo";
import { PortsDemo } from "./ported/PortsDemo";
import type { CoverProps, VideoProps } from "./types";

const OralVideoAny = OralVideo as unknown as FC<Record<string, unknown>>;
const CoverImageAny = CoverImage as unknown as FC<Record<string, unknown>>;

export const RemotionRoot = () => (
  <>
    <Composition
      id="OralVideo"
      component={OralVideoAny}
      width={1080}
      height={1920}
      fps={30}
      durationInFrames={300}
      defaultProps={
        {
          slides: [],
          scenes: [],
          layout: defaultLayout,
          style: { id: "amber", motion: "standard" },
        } as VideoProps
      }
      calculateMetadata={({ props }) => {
        const video = props as unknown as VideoProps;
        const scenes = video.scenes ?? [];
        const total = scenes.length
          ? scenes.reduce((sum, scene) => sum + (scene.durationInFrames ?? 90), 0)
          : video.slides.reduce(
              (sum, slide) => sum + (slide.durationInFrames ?? 90),
              0,
            );
        const rawW = Number(video.meta?.width);
        const rawH = Number(video.meta?.height);
        const width = Number.isFinite(rawW) && rawW >= 540 && rawW <= 3840 ? Math.round(rawW) : 1080;
        const height = Number.isFinite(rawH) && rawH >= 540 && rawH <= 3840 ? Math.round(rawH) : 1920;
        return {
          durationInFrames: Math.max(total, 30),
          width,
          height,
        };
      }}
    />
    <Composition
      id="PortsDemo"
      component={PortsDemo}
      width={1080}
      height={1920}
      fps={30}
      durationInFrames={450}
    />
    <Still
      id="CoverImage"
      component={CoverImageAny}
      width={1080}
      height={1440}
      defaultProps={
        {
          variant: "xhs_3x4",
          width: 1080,
          height: 1440,
          title: "口播工坊封面预览",
          subtitle: "一稿三发 · 自动排版",
          badge: "深度拆解",
          photo: null,
          style: { id: "amber", motion: "standard" },
        } as CoverProps
      }
      calculateMetadata={({ props }) => {
        const cover = props as unknown as CoverProps;
        const rawW = Number(cover.width);
        const rawH = Number(cover.height);
        return {
          width: Number.isFinite(rawW) && rawW >= 540 && rawW <= 3840 ? Math.round(rawW) : 1080,
          height: Number.isFinite(rawH) && rawH >= 540 && rawH <= 3840 ? Math.round(rawH) : 1440,
        };
      }}
    />
  </>
);
