import { normalizeRgbaHex, rgbaHexToTuple, rgbaTupleToHex } from "./color";
import { getPixel, pixelOffset, setPixel } from "./document";
import {
  SKIN_SIZE,
  type PixelRect,
  type RgbaHex,
  type SkinDocument,
  type SkinOperation,
} from "./types";
import { getSurfaceSize, surfaceToUv } from "./uv";

export const MAX_OPERATION_PIXELS = 4096;

export class SkinOperationError extends Error {
  readonly code: "INVALID_OPERATION" | "PIXEL_LIMIT_EXCEEDED";

  constructor(
    message: string,
    code: SkinOperationError["code"] = "INVALID_OPERATION",
  ) {
    super(message);
    this.name = "SkinOperationError";
    this.code = code;
  }
}

export interface ApplyOperationsOptions {
  maxAffectedPixels?: number;
}

export interface ApplyOperationsResult {
  document: SkinDocument;
  affectedPixels: number;
}

/**
 * Applies a batch against a private copy. Any invalid operation or pixel-limit
 * breach throws without changing the input document or returning a partial edit.
 */
export function applySkinOperations(
  document: SkinDocument,
  operations: readonly SkinOperation[],
  options: ApplyOperationsOptions = {},
): ApplyOperationsResult {
  if (!Array.isArray(operations) || operations.length === 0) {
    throw new SkinOperationError("至少需要一个皮肤操作。");
  }
  const maxAffectedPixels = options.maxAffectedPixels ?? MAX_OPERATION_PIXELS;
  if (
    !Number.isInteger(maxAffectedPixels) ||
    maxAffectedPixels < 1 ||
    maxAffectedPixels > MAX_OPERATION_PIXELS
  ) {
    throw new SkinOperationError(
      `像素上限必须是 1 到 ${MAX_OPERATION_PIXELS} 的整数。`,
    );
  }

  const pixels = new Uint8ClampedArray(document.pixels);
  const changed = new Set<number>();

  const write = (x: number, y: number, color: RgbaHex): void => {
    assertPoint(x, y);
    const normalized = normalizeRgbaHex(color);
    const offset = pixelOffset(x, y);
    const [red, green, blue, alpha] = rgbaHexToTuple(normalized);
    if (
      pixels[offset] === red &&
      pixels[offset + 1] === green &&
      pixels[offset + 2] === blue &&
      pixels[offset + 3] === alpha
    ) {
      return;
    }
    pixels[offset] = red;
    pixels[offset + 1] = green;
    pixels[offset + 2] = blue;
    pixels[offset + 3] = alpha;
    changed.add(y * SKIN_SIZE + x);
    if (changed.size > maxAffectedPixels) {
      throw new SkinOperationError(
        `本次操作影响的像素超过上限 ${maxAffectedPixels}。`,
        "PIXEL_LIMIT_EXCEEDED",
      );
    }
  };

  try {
    for (const operation of operations) {
      switch (operation.type) {
        case "pixel": {
          write(operation.x, operation.y, operation.color);
          break;
        }
        case "rect": {
          const region = validateRect(operation);
          const color = normalizeRgbaHex(operation.color);
          const filled = operation.filled ?? true;
          for (let y = region.y; y < region.y + region.height; y += 1) {
            for (let x = region.x; x < region.x + region.width; x += 1) {
              if (
                filled ||
                x === region.x ||
                x === region.x + region.width - 1 ||
                y === region.y ||
                y === region.y + region.height - 1
              ) {
                write(x, y, color);
              }
            }
          }
          break;
        }
        case "line": {
          assertPoint(operation.x1, operation.y1);
          assertPoint(operation.x2, operation.y2);
          const color = normalizeRgbaHex(operation.color);
          for (const point of bresenham(
            operation.x1,
            operation.y1,
            operation.x2,
            operation.y2,
          )) {
            write(point.x, point.y, color);
          }
          break;
        }
        case "floodFill": {
          assertPoint(operation.x, operation.y);
          const target = readPixel(pixels, operation.x, operation.y);
          const replacement = normalizeRgbaHex(operation.color);
          if (target === replacement) break;
          const visited = new Uint8Array(SKIN_SIZE * SKIN_SIZE);
          const queue = new Uint16Array(SKIN_SIZE * SKIN_SIZE);
          let head = 0;
          let tail = 0;
          const enqueue = (x: number, y: number): void => {
            const index = y * SKIN_SIZE + x;
            if (visited[index] || readPixel(pixels, x, y) !== target) return;
            visited[index] = 1;
            queue[tail] = index;
            tail += 1;
          };
          enqueue(operation.x, operation.y);
          while (head < tail) {
            const index = queue[head];
            head += 1;
            const x = index % SKIN_SIZE;
            const y = Math.floor(index / SKIN_SIZE);
            write(x, y, replacement);
            if (x > 0) enqueue(x - 1, y);
            if (x < SKIN_SIZE - 1) enqueue(x + 1, y);
            if (y > 0) enqueue(x, y - 1);
            if (y < SKIN_SIZE - 1) enqueue(x, y + 1);
          }
          break;
        }
        case "replace": {
          const from = normalizeRgbaHex(operation.from);
          const to = normalizeRgbaHex(operation.to);
          const region = operation.region
            ? validateRect(operation.region)
            : fullSkinRect();
          if (from === to) break;
          for (let y = region.y; y < region.y + region.height; y += 1) {
            for (let x = region.x; x < region.x + region.width; x += 1) {
              if (readPixel(pixels, x, y) === from) write(x, y, to);
            }
          }
          break;
        }
        case "mirror": {
          if (operation.surface && operation.region) {
            throw new SkinOperationError(
              "镜像操作不能同时指定 surface 和 region。",
            );
          }
          if (operation.surface) {
            const size = getSurfaceSize(operation.surface, document.model);
            const snapshot = new Uint8ClampedArray(pixels);
            for (let y = 0; y < size.height; y += 1) {
              for (let x = 0; x < size.width; x += 1) {
                const sourceX =
                  operation.axis === "horizontal" ? size.width - 1 - x : x;
                const sourceY =
                  operation.axis === "vertical" ? size.height - 1 - y : y;
                const source = surfaceToUv(
                  operation.surface,
                  sourceX,
                  sourceY,
                  document.model,
                );
                const target = surfaceToUv(
                  operation.surface,
                  x,
                  y,
                  document.model,
                );
                write(
                  target.x,
                  target.y,
                  readPixel(snapshot, source.x, source.y),
                );
              }
            }
          } else {
            const region = operation.region
              ? validateRect(operation.region)
              : fullSkinRect();
            const snapshot = new Uint8ClampedArray(pixels);
            for (let y = 0; y < region.height; y += 1) {
              for (let x = 0; x < region.width; x += 1) {
                const sourceX =
                  region.x +
                  (operation.axis === "horizontal" ? region.width - 1 - x : x);
                const sourceY =
                  region.y +
                  (operation.axis === "vertical" ? region.height - 1 - y : y);
                write(
                  region.x + x,
                  region.y + y,
                  readPixel(snapshot, sourceX, sourceY),
                );
              }
            }
          }
          break;
        }
        default:
          throw new SkinOperationError(
            `未知皮肤操作：${JSON.stringify(operation)}`,
          );
      }
    }
  } catch (error) {
    if (error instanceof SkinOperationError) throw error;
    if (error instanceof Error) throw new SkinOperationError(error.message);
    throw error;
  }

  if (changed.size === 0) return { document, affectedPixels: 0 };
  return {
    document: {
      pixels,
      model: document.model,
      revision: document.revision + 1,
    },
    affectedPixels: changed.size,
  };
}

function fullSkinRect(): PixelRect {
  return { x: 0, y: 0, width: SKIN_SIZE, height: SKIN_SIZE };
}

function validateRect(region: PixelRect): PixelRect {
  const { x, y, width, height } = region;
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    x < 0 ||
    y < 0 ||
    x + width > SKIN_SIZE ||
    y + height > SKIN_SIZE
  ) {
    throw new SkinOperationError(
      `矩形必须完全位于 64×64 范围内且宽高为正整数：(${x}, ${y}, ${width}, ${height})`,
    );
  }
  return { x, y, width, height };
}

function assertPoint(x: number, y: number): void {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= SKIN_SIZE ||
    y >= SKIN_SIZE
  ) {
    throw new SkinOperationError(`像素坐标超出 64×64 范围：(${x}, ${y})`);
  }
}

function readPixel(pixels: Uint8ClampedArray, x: number, y: number): RgbaHex {
  const offset = pixelOffset(x, y);
  return rgbaTupleToHex(
    pixels[offset],
    pixels[offset + 1],
    pixels[offset + 2],
    pixels[offset + 3],
  );
}

function bresenham(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = [];
  let x = x1;
  let y = y1;
  const deltaX = Math.abs(x2 - x1);
  const stepX = x1 < x2 ? 1 : -1;
  const deltaY = -Math.abs(y2 - y1);
  const stepY = y1 < y2 ? 1 : -1;
  let error = deltaX + deltaY;

  while (true) {
    points.push({ x, y });
    if (x === x2 && y === y2) break;
    const doubleError = 2 * error;
    if (doubleError >= deltaY) {
      error += deltaY;
      x += stepX;
    }
    if (doubleError <= deltaX) {
      error += deltaX;
      y += stepY;
    }
  }
  return points;
}

/** Convenience helper for callers that need a single read without allocating a document. */
export function operationPixelAt(
  document: SkinDocument,
  x: number,
  y: number,
): RgbaHex {
  return getPixel(document, x, y);
}

/** Convenience helper used by procedural skin generators. */
export function paintRect(
  pixels: Uint8ClampedArray,
  region: PixelRect,
  color: RgbaHex,
): void {
  validateRect(region);
  for (let y = region.y; y < region.y + region.height; y += 1) {
    for (let x = region.x; x < region.x + region.width; x += 1)
      setPixel(pixels, x, y, color);
  }
}
