import { describe, expect, it } from "vite-plus/test";
import { createBlankSkin, getPixel } from "./document";
import { applySkinOperations, SkinOperationError } from "./operations";
import type { SkinOperation, SurfaceRef } from "./types";
import { surfaceToUv } from "./uv";

describe("skin operations", () => {
  it("applies pixels, filled/outlined rectangles and Bresenham lines", () => {
    const result = applySkinOperations(createBlankSkin(), [
      { type: "pixel", x: 1, y: 1, color: "#11223344" },
      { type: "rect", x: 4, y: 4, width: 3, height: 2, color: "#FF0000FF" },
      {
        type: "rect",
        x: 10,
        y: 10,
        width: 3,
        height: 3,
        color: "#00FF00FF",
        filled: false,
      },
      { type: "line", x1: 0, y1: 10, x2: 4, y2: 12, color: "#0000FFFF" },
    ]);
    expect(getPixel(result.document, 1, 1)).toBe("#11223344");
    expect(getPixel(result.document, 5, 5)).toBe("#FF0000FF");
    expect(getPixel(result.document, 11, 11)).toBe("#00000000");
    expect(getPixel(result.document, 10, 10)).toBe("#00FF00FF");
    expect(getPixel(result.document, 4, 12)).toBe("#0000FFFF");
    expect(result.document.revision).toBe(1);
  });

  it("flood fills only the connected color and replaces within a region", () => {
    const bordered = applySkinOperations(createBlankSkin(), [
      {
        type: "rect",
        x: 0,
        y: 0,
        width: 8,
        height: 8,
        color: "#FFFFFFFF",
        filled: false,
      },
      { type: "floodFill", x: 1, y: 1, color: "#FF8800FF" },
      {
        type: "replace",
        from: "#FF8800FF",
        to: "#00AAFFFF",
        region: { x: 2, y: 2, width: 2, height: 2 },
      },
    ]).document;
    expect(getPixel(bordered, 0, 0)).toBe("#FFFFFFFF");
    expect(getPixel(bordered, 1, 1)).toBe("#FF8800FF");
    expect(getPixel(bordered, 2, 2)).toBe("#00AAFFFF");
    expect(getPixel(bordered, 8, 8)).toBe("#00000000");
  });

  it("mirrors a logical face in external-observer coordinates", () => {
    const surface: SurfaceRef = { part: "head", layer: "inner", face: "front" };
    const left = surfaceToUv(surface, 0, 2, "classic");
    const right = surfaceToUv(surface, 7, 2, "classic");
    const source = applySkinOperations(createBlankSkin(), [
      { type: "pixel", ...left, color: "#AA0000FF" },
      { type: "pixel", ...right, color: "#0000AAFF" },
    ]).document;
    const mirrored = applySkinOperations(source, [
      { type: "mirror", axis: "horizontal", surface },
    ]).document;
    expect(getPixel(mirrored, left.x, left.y)).toBe("#0000AAFF");
    expect(getPixel(mirrored, right.x, right.y)).toBe("#AA0000FF");
  });

  it("is atomic when a later operation is invalid", () => {
    const original = createBlankSkin();
    const operations: SkinOperation[] = [
      { type: "pixel", x: 1, y: 1, color: "#FFFFFFFF" },
      { type: "rect", x: 63, y: 63, width: 2, height: 2, color: "#FFFFFFFF" },
    ];
    expect(() => applySkinOperations(original, operations)).toThrow(
      SkinOperationError,
    );
    expect(getPixel(original, 1, 1)).toBe("#00000000");
    expect(original.revision).toBe(0);
  });

  it("rejects a batch exceeding its configured affected-pixel ceiling", () => {
    const original = createBlankSkin();
    expect(() =>
      applySkinOperations(
        original,
        [{ type: "rect", x: 0, y: 0, width: 3, height: 2, color: "#FFFFFFFF" }],
        { maxAffectedPixels: 5 },
      ),
    ).toThrowError(expect.objectContaining({ code: "PIXEL_LIMIT_EXCEEDED" }));
    expect(getPixel(original, 0, 0)).toBe("#00000000");
  });

  it("can flood fill all 4096 pixels without queue overflow", () => {
    const result = applySkinOperations(createBlankSkin(), [
      { type: "floodFill", x: 32, y: 32, color: "#12345678" },
    ]);
    expect(result.affectedPixels).toBe(4096);
    expect(getPixel(result.document, 63, 63)).toBe("#12345678");
  });

  it("edits and flood-fills the full 128x128 document", () => {
    const result = applySkinOperations(createBlankSkin("slim", 128), [
      { type: "pixel", x: 127, y: 127, color: "#FFFFFFFF" },
      { type: "floodFill", x: 0, y: 0, color: "#12345678" },
    ]);
    expect(result.affectedPixels).toBe(128 * 128);
    expect(getPixel(result.document, 0, 0)).toBe("#12345678");
    expect(getPixel(result.document, 127, 127)).toBe("#FFFFFFFF");
  });

  it("draws and flood-fills in face-local surface coordinates", () => {
    const surface: SurfaceRef = { part: "head", layer: "inner", face: "front" };
    const result = applySkinOperations(createBlankSkin(), [
      {
        type: "surfaceRect",
        surface,
        x: 0,
        y: 0,
        width: 8,
        height: 8,
        color: "#FFFFFFFF",
        filled: false,
      },
      {
        type: "surfaceFloodFill",
        surface,
        x: 3,
        y: 3,
        color: "#22AA66FF",
      },
      {
        type: "surfacePixel",
        surface,
        x: 1,
        y: 1,
        color: "#FF00FFFF",
      },
    ]).document;

    const filled = surfaceToUv(surface, 3, 3, "classic");
    const border = surfaceToUv(surface, 0, 0, "classic");
    const accent = surfaceToUv(surface, 1, 1, "classic");
    expect(getPixel(result, filled.x, filled.y)).toBe("#22AA66FF");
    expect(getPixel(result, border.x, border.y)).toBe("#FFFFFFFF");
    expect(getPixel(result, accent.x, accent.y)).toBe("#FF00FFFF");
    // Surface flood fill must not spill into unrelated UV space.
    expect(getPixel(result, 0, 16)).toBe("#00000000");
  });

  it("copies a right arm onto the left arm with horizontal symmetry", () => {
    const sourceFace: SurfaceRef = {
      part: "rightArm",
      layer: "inner",
      face: "front",
    };
    const painted = applySkinOperations(createBlankSkin(), [
      {
        type: "surfacePixel",
        surface: sourceFace,
        x: 0,
        y: 0,
        color: "#AA0000FF",
      },
      {
        type: "surfacePixel",
        surface: sourceFace,
        x: 3,
        y: 0,
        color: "#0000AAFF",
      },
    ]).document;

    const mirrored = applySkinOperations(painted, [
      {
        type: "copyPart",
        fromPart: "rightArm",
        toPart: "leftArm",
        layers: "inner",
      },
    ]).document;

    const leftFace: SurfaceRef = {
      part: "leftArm",
      layer: "inner",
      face: "front",
    };
    const left = surfaceToUv(leftFace, 0, 0, "classic");
    const right = surfaceToUv(leftFace, 3, 0, "classic");
    // Horizontal flip: right arm's left edge becomes left arm's right edge.
    expect(getPixel(mirrored, left.x, left.y)).toBe("#0000AAFF");
    expect(getPixel(mirrored, right.x, right.y)).toBe("#AA0000FF");
  });
});
