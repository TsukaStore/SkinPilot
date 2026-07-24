import { rgbaTupleToHex } from "./color";
import { pixelOffset } from "./document";
import type {
  PixelRect,
  RgbaHex,
  SkinDocument,
  SkinSize,
  SurfaceRef,
} from "./types";
import { getSurfaceSize, listSurfaces, surfaceToUv } from "./uv";

export type UvSampleRequest = { x: number; y: number };
export type SurfaceSampleRequest = {
  surface: SurfaceRef;
  x: number;
  y: number;
};
export type SampleRequest = UvSampleRequest | SurfaceSampleRequest;

export type SampleResult =
  | {
      kind: "uv";
      x: number;
      y: number;
      color: RgbaHex;
    }
  | {
      kind: "surface";
      surface: SurfaceRef;
      x: number;
      y: number;
      uvX: number;
      uvY: number;
      color: RgbaHex;
    };

export type PaletteEntry = {
  color: RgbaHex;
  count: number;
};

export type SurfaceStats = {
  surface: SurfaceRef;
  width: number;
  height: number;
  pixelCount: number;
  opaqueCount: number;
  transparentCount: number;
  uniqueColors: number;
  topColors: PaletteEntry[];
};

function isSurfaceSample(
  sample: SampleRequest,
): sample is SurfaceSampleRequest {
  return "surface" in sample;
}

function readColor(
  pixels: Uint8ClampedArray,
  x: number,
  y: number,
  size: SkinSize,
): RgbaHex {
  const offset = pixelOffset(x, y, size);
  return rgbaTupleToHex(
    pixels[offset],
    pixels[offset + 1],
    pixels[offset + 2],
    pixels[offset + 3],
  );
}

function assertUvPoint(x: number, y: number, size: SkinSize): void {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= size ||
    y >= size
  ) {
    throw new RangeError(`UV 坐标超出 ${size}×${size} 范围：(${x}, ${y})`);
  }
}

export function sampleSkinColors(
  document: SkinDocument,
  samples: readonly SampleRequest[],
): SampleResult[] {
  return samples.map((sample) => {
    if (isSurfaceSample(sample)) {
      const uv = surfaceToUv(
        sample.surface,
        sample.x,
        sample.y,
        document.model,
        document.size,
      );
      return {
        kind: "surface",
        surface: sample.surface,
        x: sample.x,
        y: sample.y,
        uvX: uv.x,
        uvY: uv.y,
        color: readColor(document.pixels, uv.x, uv.y, document.size),
      };
    }
    assertUvPoint(sample.x, sample.y, document.size);
    return {
      kind: "uv",
      x: sample.x,
      y: sample.y,
      color: readColor(document.pixels, sample.x, sample.y, document.size),
    };
  });
}

export function collectPalette(
  document: SkinDocument,
  options: {
    surface?: SurfaceRef;
    region?: PixelRect;
    maxColors?: number;
  } = {},
): { region: PixelRect; totalPixels: number; colors: PaletteEntry[] } {
  const maxColors = options.maxColors ?? 16;
  const region = resolveQueryRegion(document, options.surface, options.region);
  const counts = new Map<RgbaHex, number>();

  if (options.surface) {
    for (let y = region.y; y < region.y + region.height; y += 1) {
      for (let x = region.x; x < region.x + region.width; x += 1) {
        const uv = surfaceToUv(
          options.surface,
          x,
          y,
          document.model,
          document.size,
        );
        const color = readColor(document.pixels, uv.x, uv.y, document.size);
        counts.set(color, (counts.get(color) ?? 0) + 1);
      }
    }
  } else {
    for (let y = region.y; y < region.y + region.height; y += 1) {
      for (let x = region.x; x < region.x + region.width; x += 1) {
        const color = readColor(document.pixels, x, y, document.size);
        counts.set(color, (counts.get(color) ?? 0) + 1);
      }
    }
  }

  const colors = [...counts.entries()]
    .map(([color, count]) => ({ color, count }))
    .sort(
      (left, right) =>
        right.count - left.count || left.color.localeCompare(right.color),
    )
    .slice(0, maxColors);

  return {
    region,
    totalPixels: region.width * region.height,
    colors,
  };
}

export function collectSurfaceStats(
  document: SkinDocument,
  surfaces: readonly SurfaceRef[],
  maxColors = 8,
): SurfaceStats[] {
  return surfaces.map((surface) => {
    const size = getSurfaceSize(surface, document.model, document.size);
    const counts = new Map<RgbaHex, number>();
    let opaqueCount = 0;
    let transparentCount = 0;

    for (let y = 0; y < size.height; y += 1) {
      for (let x = 0; x < size.width; x += 1) {
        const uv = surfaceToUv(surface, x, y, document.model, document.size);
        const color = readColor(document.pixels, uv.x, uv.y, document.size);
        counts.set(color, (counts.get(color) ?? 0) + 1);
        if (color.endsWith("00")) transparentCount += 1;
        else opaqueCount += 1;
      }
    }

    const topColors = [...counts.entries()]
      .map(([color, count]) => ({ color, count }))
      .sort(
        (left, right) =>
          right.count - left.count || left.color.localeCompare(right.color),
      )
      .slice(0, maxColors);

    return {
      surface,
      width: size.width,
      height: size.height,
      pixelCount: size.width * size.height,
      opaqueCount,
      transparentCount,
      uniqueColors: counts.size,
      topColors,
    };
  });
}

export function describeSurfaceDirectory(document: SkinDocument) {
  return listSurfaces(document.model, document.size).map((entry) => ({
    part: entry.part,
    layer: entry.layer,
    face: entry.face,
    uvX: entry.x,
    uvY: entry.y,
    width: entry.width,
    height: entry.height,
  }));
}

function resolveQueryRegion(
  document: SkinDocument,
  surface: SurfaceRef | undefined,
  region: PixelRect | undefined,
): PixelRect {
  if (surface) {
    const size = getSurfaceSize(surface, document.model, document.size);
    if (!region) return { x: 0, y: 0, width: size.width, height: size.height };
    if (
      !Number.isInteger(region.x) ||
      !Number.isInteger(region.y) ||
      !Number.isInteger(region.width) ||
      !Number.isInteger(region.height) ||
      region.width < 1 ||
      region.height < 1 ||
      region.x < 0 ||
      region.y < 0 ||
      region.x + region.width > size.width ||
      region.y + region.height > size.height
    ) {
      throw new RangeError(
        `面内调色板区域必须位于 ${size.width}×${size.height} 内。`,
      );
    }
    return region;
  }

  if (!region) {
    return { x: 0, y: 0, width: document.size, height: document.size };
  }
  if (
    !Number.isInteger(region.x) ||
    !Number.isInteger(region.y) ||
    !Number.isInteger(region.width) ||
    !Number.isInteger(region.height) ||
    region.width < 1 ||
    region.height < 1 ||
    region.x < 0 ||
    region.y < 0 ||
    region.x + region.width > document.size ||
    region.y + region.height > document.size
  ) {
    throw new RangeError(
      `UV 调色板区域必须完全位于 ${document.size}×${document.size} 内。`,
    );
  }
  return region;
}
