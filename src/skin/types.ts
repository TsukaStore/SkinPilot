export const SKIN_SIZE = 64 as const;
export const SKIN_PIXEL_COUNT = SKIN_SIZE * SKIN_SIZE;
export const RGBA_CHANNELS = 4 as const;

export type SkinModel = "classic" | "slim";
export type SkinPart =
  | "head"
  | "body"
  | "rightArm"
  | "leftArm"
  | "rightLeg"
  | "leftLeg";
export type SkinLayer = "inner" | "outer";
export type SkinFace = "front" | "back" | "left" | "right" | "top" | "bottom";

export interface SkinDocument {
  pixels: Uint8ClampedArray;
  model: SkinModel;
  revision: number;
}

export interface SurfaceRef {
  part: SkinPart;
  layer: SkinLayer;
  face: SkinFace;
}

export interface PixelPoint {
  x: number;
  y: number;
}

export interface PixelRect extends PixelPoint {
  width: number;
  height: number;
}

export interface SurfacePoint extends PixelPoint {
  surface: SurfaceRef;
}

export interface SurfaceSize {
  width: number;
  height: number;
}

export type RgbaHex = `#${string}`;

export interface PixelOperation extends PixelPoint {
  type: "pixel";
  color: RgbaHex;
}

export interface RectOperation extends PixelRect {
  type: "rect";
  color: RgbaHex;
  /** Defaults to true. False draws a one-pixel outline. */
  filled?: boolean;
}

export interface LineOperation {
  type: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: RgbaHex;
}

export interface FloodFillOperation extends PixelPoint {
  type: "floodFill";
  color: RgbaHex;
}

export interface ReplaceOperation {
  type: "replace";
  from: RgbaHex;
  to: RgbaHex;
  region?: PixelRect;
}

export interface MirrorOperation {
  type: "mirror";
  axis: "horizontal" | "vertical";
  /** Mirrors one logical face using its external-observer coordinate system. */
  surface?: SurfaceRef;
  /** Mirrors a raw UV rectangle. Mutually exclusive with surface. */
  region?: PixelRect;
}

export type SkinOperation =
  | PixelOperation
  | RectOperation
  | LineOperation
  | FloodFillOperation
  | ReplaceOperation
  | MirrorOperation;

export type DrawOrigin = "manual" | "ai";

export const SKIN_PARTS: readonly SkinPart[] = [
  "head",
  "body",
  "rightArm",
  "leftArm",
  "rightLeg",
  "leftLeg",
];

export const SKIN_LAYERS: readonly SkinLayer[] = ["inner", "outer"];
export const SKIN_FACES: readonly SkinFace[] = [
  "front",
  "back",
  "left",
  "right",
  "top",
  "bottom",
];
