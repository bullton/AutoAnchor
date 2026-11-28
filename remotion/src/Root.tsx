import { Composition } from "remotion";
import type { FC } from "react";
import { defaultLayout } from "./components/LayoutContext";
import { OralVideo } from "./OralVideo";
import { PortsDemo } from "./ported/PortsDemo";
import type { VideoProps } from "./types";

const OralVideoAny = OralVideo as unknown as FC<Record<string, unknown>>;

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
        return { durationInFrames: Math.max(total, 30) };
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
  </>
);
