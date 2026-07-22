import { rgbaHexToTuple, rgbaTupleToHex } from "./color";
import {
  RGBA_CHANNELS,
  SKIN_PIXEL_COUNT,
  SKIN_SIZE,
  type RgbaHex,
  type SkinDocument,
  type SkinModel,
} from "./types";

export const TRANSPARENT: RgbaHex = "#00000000";

export function createSkinDocument(
  pixels: Uint8ClampedArray,
  model: SkinModel = "classic",
  revision = 0,
): SkinDocument {
  if (pixels.length !== SKIN_PIXEL_COUNT * RGBA_CHANNELS) {
    throw new RangeError(
      `皮肤像素必须恰好包含 ${SKIN_PIXEL_COUNT * RGBA_CHANNELS} 个 RGBA 通道，收到：${pixels.length}`,
    );
  }
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new RangeError(`修订号必须是非负安全整数，收到：${revision}`);
  }
  return { pixels: new Uint8ClampedArray(pixels), model, revision };
}

export function createBlankSkin(model: SkinModel = "classic"): SkinDocument {
  return createSkinDocument(
    new Uint8ClampedArray(SKIN_PIXEL_COUNT * RGBA_CHANNELS),
    model,
  );
}

export function cloneSkinDocument(document: SkinDocument): SkinDocument {
  return createSkinDocument(document.pixels, document.model, document.revision);
}

export function pixelOffset(x: number, y: number): number {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= SKIN_SIZE ||
    y >= SKIN_SIZE
  ) {
    throw new RangeError(`像素坐标超出 64×64 皮肤范围：(${x}, ${y})`);
  }
  return (y * SKIN_SIZE + x) * RGBA_CHANNELS;
}

export function getPixel(
  document: SkinDocument,
  x: number,
  y: number,
): RgbaHex {
  const offset = pixelOffset(x, y);
  return rgbaTupleToHex(
    document.pixels[offset],
    document.pixels[offset + 1],
    document.pixels[offset + 2],
    document.pixels[offset + 3],
  );
}

export function setPixel(
  pixels: Uint8ClampedArray,
  x: number,
  y: number,
  color: RgbaHex,
): void {
  const offset = pixelOffset(x, y);
  const tuple = rgbaHexToTuple(color);
  pixels[offset] = tuple[0];
  pixels[offset + 1] = tuple[1];
  pixels[offset + 2] = tuple[2];
  pixels[offset + 3] = tuple[3];
}

export function documentsEqual(
  left: SkinDocument,
  right: SkinDocument,
): boolean {
  if (left.model !== right.model || left.pixels.length !== right.pixels.length)
    return false;
  return left.pixels.every((channel, index) => channel === right.pixels[index]);
}
