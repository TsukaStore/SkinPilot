import type {
  PixelOperation,
  RgbaHex,
  SkinLayer,
  SkinModel,
  SkinPart,
  SkinSize,
  SurfacePoint,
  SurfaceRef,
} from "../../skin/types";
import { getSurfaceRect, getSurfaceSize, surfaceToUv } from "../../skin/uv";
import { MATERIAL_INDEX_TO_FACE } from "../../preview/skinGeometry";

export interface NormalizedUv {
  x: number;
  y: number;
}

export function part3dHitToSurfacePoint(
  part: SkinPart,
  layer: SkinLayer,
  model: SkinModel,
  materialIndex: number | undefined,
  uv: NormalizedUv | undefined,
  size: SkinSize = 64,
): SurfacePoint | null {
  if (!uv || materialIndex === undefined) return null;
  const face = MATERIAL_INDEX_TO_FACE[materialIndex];
  if (!face || !Number.isFinite(uv.x) || !Number.isFinite(uv.y)) return null;

  const surface = { part, layer, face } satisfies SurfaceRef;
  const rect = getSurfaceRect(surface, model, size);
  const atlasX = Math.floor(uv.x * size);
  const atlasY = Math.floor((1 - uv.y) * size);
  return {
    surface,
    x: clamp(atlasX - rect.x, 0, rect.width - 1),
    y: clamp(atlasY - rect.y, 0, rect.height - 1),
  };
}

export function sameSurface(
  left: SurfacePoint | null,
  right: SurfacePoint | null,
): boolean {
  return Boolean(
    left &&
    right &&
    left.surface.part === right.surface.part &&
    left.surface.layer === right.surface.layer &&
    left.surface.face === right.surface.face,
  );
}

export function surfaceLine(
  from: SurfacePoint,
  to: SurfacePoint,
): SurfacePoint[] {
  if (!sameSurface(from, to)) return [to];
  const points: SurfacePoint[] = [];
  let x = from.x;
  let y = from.y;
  const dx = Math.abs(to.x - from.x);
  const sx = from.x < to.x ? 1 : -1;
  const dy = -Math.abs(to.y - from.y);
  const sy = from.y < to.y ? 1 : -1;
  let error = dx + dy;

  while (true) {
    points.push({ surface: from.surface, x, y });
    if (x === to.x && y === to.y) break;
    const twice = 2 * error;
    if (twice >= dy) {
      error += dy;
      x += sx;
    }
    if (twice <= dx) {
      error += dx;
      y += sy;
    }
  }
  return points;
}

export function surfaceRectangle(
  from: SurfacePoint,
  to: SurfacePoint,
  filled: boolean,
): SurfacePoint[] {
  if (!sameSurface(from, to)) return [];
  const left = Math.min(from.x, to.x);
  const right = Math.max(from.x, to.x);
  const top = Math.min(from.y, to.y);
  const bottom = Math.max(from.y, to.y);
  const points: SurfacePoint[] = [];

  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      if (filled || x === left || x === right || y === top || y === bottom) {
        points.push({ surface: from.surface, x, y });
      }
    }
  }
  return points;
}

export function surfacePointsToPixelOperations(
  points: readonly SurfacePoint[],
  model: SkinModel,
  brushSize: 1 | 2 | 4,
  mirror: boolean,
  color: RgbaHex,
  skinSize: SkinSize = 64,
): PixelOperation[] {
  const operations = new Map<string, PixelOperation>();
  const radius = brushSize - 1;

  for (const point of points) {
    const size = getSurfaceSize(point.surface, model, skinSize);
    for (let offsetY = 0; offsetY <= radius; offsetY += 1) {
      for (let offsetX = 0; offsetX <= radius; offsetX += 1) {
        const x = point.x + offsetX - Math.floor(radius / 2);
        const y = point.y + offsetY - Math.floor(radius / 2);
        if (x < 0 || y < 0 || x >= size.width || y >= size.height) continue;
        addPixelOperation(
          operations,
          point.surface,
          x,
          y,
          model,
          color,
          skinSize,
        );
        if (mirror) {
          addPixelOperation(
            operations,
            point.surface,
            size.width - x - 1,
            y,
            model,
            color,
            skinSize,
          );
        }
      }
    }
  }

  return [...operations.values()];
}

function addPixelOperation(
  operations: Map<string, PixelOperation>,
  surface: SurfaceRef,
  x: number,
  y: number,
  model: SkinModel,
  color: RgbaHex,
  size: SkinSize,
): void {
  const uv = surfaceToUv(surface, x, y, model, size);
  operations.set(`${uv.x}:${uv.y}`, {
    type: "pixel",
    x: uv.x,
    y: uv.y,
    color,
  });
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
