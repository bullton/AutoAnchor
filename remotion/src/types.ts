import type { LayoutConfig } from "./components/LayoutContext";
import type { SceneMotion } from "./narrated/sceneMotion";
import type { Look, Palette } from "./theme";

export type SlideType = "title" | "bullets" | "quote" | "number" | "closing";

export interface SlideData {
  id: string;
  index: number;
  total: number;
  type: SlideType;
  kicker?: string;
  title: string;
  body?: string[];
  number?: string;
  unit?: string;
  caption?: string;
  speech?: string;
  durationInFrames: number;
}

export type SceneLayout =
  | "hero"
  | "band"
  | "number"
  | "bars"
  | "compare"
  | "list"
  | "abstract"
  | "closing";

export type SceneRole =
  | "hook"
  | "claim"
  | "data"
  | "compare"
  | "list"
  | "quote"
  | "process"
  | "place"
  | "reveal"
  | "closing";

export type SceneTransition = "cut" | "fade" | "push" | "blur" | "wipe" | "scale" | "flash";

export type SceneFocal = "title" | "number" | "quote" | "keyword" | "photo";

export type AvatarPreset = "hero-full" | "half-split" | "corner-pip" | "bottom-center" | "hidden";

export type AvatarZLayer = "front" | "behind-text";

export interface SceneAvatarCue {
  preset?: AvatarPreset;
  x?: number;
  y?: number;
  width?: number;
  shape?: "rounded" | "circle" | "ellipse" | "square" | "diamond" | "hexagon";
  zLayer?: AvatarZLayer;
}

export interface SceneCue {
  id: string;
  text: string;
  at: number;
  end: number;
}

export interface EmphasisCue {
  text: string;
  at: number;
  end?: number;
  source?: "plan" | "asr" | "aligned" | "spread";
}

export interface SceneLayoutStyle {
  preset?: "full" | "top" | "left";
  photoScale?: number;
  photoX?: number;
  photoY?: number;
  contentX?: number;
  contentY?: number;
  contentAlign?: "left" | "center" | "right";
}

export interface SceneData {
  id: string;
  index: number;
  total: number;
  kicker: string;
  barTitle?: string;
  tag?: string;
  layout: SceneLayout;
  role?: SceneRole;
  variant?: string;
  focal?: SceneFocal;
  transition?: SceneTransition;
  pace?: string;
  title: string;
  bullets: string[];
  number?: string;
  unit?: string;
  emphasis?: string[];
  emphasisCues?: EmphasisCue[];
  lines: string[];
  lineIds: string[];
  speech: string;
  photoKey?: string;
  photo?: string | null;
  photoSource?: string;
  layoutStyle?: SceneLayoutStyle | null;
  photoAspect?: number | null;
  photoFocus?: string;
  mood?: string;
  cues?: SceneCue[];
  audioStart?: number;
  audioEnd?: number;
  durationInFrames: number;
  motion?: SceneMotion | null;
  avatar?: SceneAvatarCue | null;
}

export type MastheadMode = "first" | "pin-title" | "pin-all";

export interface StylePackData {
  id: string;
  name?: string;
  palette?: Partial<Palette>;
  look?: Partial<Look>;
}

export interface StyleProps {
  id?: string;
  motion?: string;
  mastheadMode?: MastheadMode;
  aspectRatio?: string;
  photoOrientation?: string;
  pack?: StylePackData | null;
}

export type CoverVariantId = "xhs_3x4" | "wx_3x4" | "dy_9x16";

export interface CoverProps {
  variant: CoverVariantId;
  width: number;
  height: number;
  title: string;
  subtitle?: string;
  badge?: string;
  photo?: string | null;
  style?: StyleProps;
}

export interface VideoProps {
  slides: SlideData[];
  scenes?: SceneData[];
  layout: LayoutConfig;
  style?: StyleProps;
  meta?: {
    width?: number;
    height?: number;
    fps?: number;
    aspectRatio?: string;
    photoOrientation?: string;
    credits?: { key: string; author: string; license: string; source: string }[];
    seriesTitle?: string;
    seriesTagline?: string;
  };
}
