import {
  BoxGeometry,
  Float32BufferAttribute,
  type BufferAttribute,
} from "three";

import {
  SKIN_SIZE,
  type SkinFace,
  type SkinLayer,
  type SkinModel,
  type SkinPart,
  type SkinSize,
} from "../skin/types";

export interface SkinTextureBox {
  u: number;
  v: number;
  width: number;
  height: number;
  depth: number;
}

export interface SkinPartDimensions {
  width: number;
  height: number;
  depth: number;
}

export const MATERIAL_INDEX_TO_FACE: Readonly<Record<number, SkinFace>> = {
  // The character faces +Z. In that frame +X is the character's left side.
  0: "left",
  1: "right",
  2: "top",
  3: "bottom",
  4: "front",
  5: "back",
};

const INNER_TEXTURE_BOXES: Readonly<Record<SkinPart, SkinTextureBox>> = {
  head: { u: 0, v: 0, width: 8, height: 8, depth: 8 },
  body: { u: 16, v: 16, width: 8, height: 12, depth: 4 },
  rightArm: { u: 40, v: 16, width: 4, height: 12, depth: 4 },
  leftArm: { u: 32, v: 48, width: 4, height: 12, depth: 4 },
  rightLeg: { u: 0, v: 16, width: 4, height: 12, depth: 4 },
  leftLeg: { u: 16, v: 48, width: 4, height: 12, depth: 4 },
};

const OUTER_TEXTURE_BOXES: Readonly<Record<SkinPart, SkinTextureBox>> = {
  head: { u: 32, v: 0, width: 8, height: 8, depth: 8 },
  body: { u: 16, v: 32, width: 8, height: 12, depth: 4 },
  rightArm: { u: 40, v: 32, width: 4, height: 12, depth: 4 },
  leftArm: { u: 48, v: 48, width: 4, height: 12, depth: 4 },
  rightLeg: { u: 0, v: 32, width: 4, height: 12, depth: 4 },
  leftLeg: { u: 0, v: 48, width: 4, height: 12, depth: 4 },
};

export function getSkinTextureBox(
  part: SkinPart,
  layer: SkinLayer,
  model: SkinModel,
  size: SkinSize = SKIN_SIZE,
): SkinTextureBox {
  const source = layer === "inner" ? INNER_TEXTURE_BOXES : OUTER_TEXTURE_BOXES;
  const box = source[part];
  const scale = size / SKIN_SIZE;
  const width =
    model === "slim" && (part === "rightArm" || part === "leftArm")
      ? 3
      : box.width;

  return {
    u: box.u * scale,
    v: box.v * scale,
    width: width * scale,
    height: box.height * scale,
    depth: box.depth * scale,
  };
}

export function getSkinPartDimensions(
  part: SkinPart,
  model: SkinModel,
): SkinPartDimensions {
  switch (part) {
    case "head":
      return { width: 1, height: 1, depth: 1 };
    case "body":
      return { width: 1, height: 1.5, depth: 0.5 };
    case "rightArm":
    case "leftArm":
      return {
        width: model === "slim" ? 0.375 : 0.5,
        height: 1.5,
        depth: 0.5,
      };
    case "rightLeg":
    case "leftLeg":
      return { width: 0.5, height: 1.5, depth: 0.5 };
  }
}

interface UvRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getSkinFaceUvRectangle(
  textureBox: SkinTextureBox,
  face: SkinFace,
): UvRectangle {
  const { u, v, width, height, depth } = textureBox;

  switch (face) {
    case "right":
      return { x: u, y: v + depth, width: depth, height };
    case "front":
      return { x: u + depth, y: v + depth, width, height };
    case "left":
      return { x: u + depth + width, y: v + depth, width: depth, height };
    case "back":
      return {
        x: u + depth * 2 + width,
        y: v + depth,
        width,
        height,
      };
    case "top":
      return { x: u + depth, y: v, width, height: depth };
    case "bottom":
      return { x: u + depth + width, y: v, width, height: depth };
  }
}

function writeFaceUvs(
  target: Float32Array,
  faceIndex: number,
  face: SkinFace,
  rectangle: UvRectangle,
  textureSize: SkinSize,
): void {
  const left = rectangle.x / textureSize;
  const right = (rectangle.x + rectangle.width) / textureSize;
  const top = 1 - rectangle.y / textureSize;
  const bottom = 1 - (rectangle.y + rectangle.height) / textureSize;
  const offset = faceIndex * 8;

  // BoxGeometry emits the bottom plane with its Z rows reversed relative to
  // the other five planes. Flip only that plane so every atlas rectangle is
  // still seen from outside with its own top-left at (0, 0).
  target.set(
    face === "bottom"
      ? [left, bottom, right, bottom, left, top, right, top]
      : [left, top, right, top, left, bottom, right, bottom],
    offset,
  );
}

export function applyMinecraftSkinUvs(
  geometry: BoxGeometry,
  textureBox: SkinTextureBox,
  textureSize: SkinSize = SKIN_SIZE,
): BoxGeometry {
  const uv = new Float32Array(24 * 2);

  for (let materialIndex = 0; materialIndex < 6; materialIndex += 1) {
    const face = MATERIAL_INDEX_TO_FACE[materialIndex];
    writeFaceUvs(
      uv,
      materialIndex,
      face,
      getSkinFaceUvRectangle(textureBox, face),
      textureSize,
    );
  }

  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.attributes.uv.needsUpdate = true;
  return geometry;
}

export function createSkinBoxGeometry(
  dimensions: SkinPartDimensions,
  textureBox: SkinTextureBox,
  inflate = 0,
  textureSize: SkinSize = SKIN_SIZE,
): BoxGeometry {
  const geometry = new BoxGeometry(
    dimensions.width + inflate * 2,
    dimensions.height + inflate * 2,
    dimensions.depth + inflate * 2,
  );

  return applyMinecraftSkinUvs(geometry, textureBox, textureSize);
}

export function readFaceUvCorners(
  geometry: BoxGeometry,
  face: SkinFace,
): ReadonlyArray<readonly [number, number]> {
  const materialIndex = Number(
    Object.entries(MATERIAL_INDEX_TO_FACE).find(
      ([, value]) => value === face,
    )?.[0],
  );
  const uv = geometry.getAttribute("uv") as BufferAttribute;
  const firstVertex = materialIndex * 4;

  return Array.from(
    { length: 4 },
    (_, index) =>
      [uv.getX(firstVertex + index), uv.getY(firstVertex + index)] as const,
  );
}
