import { describe, expect, it } from "vite-plus/test";
import { createBlankSkin, getPixel } from "./document";
import { applySkinOperations } from "./operations";
import {
  collectPalette,
  collectSurfaceStats,
  describeSurfaceDirectory,
  sampleSkinColors,
} from "./query";
import type { SurfaceRef } from "./types";
import { surfaceToUv } from "./uv";

describe("skin query helpers", () => {
  it("samples UV and surface-local colors", () => {
    const surface: SurfaceRef = { part: "head", layer: "inner", face: "front" };
    const painted = applySkinOperations(createBlankSkin(), [
      { type: "pixel", x: 2, y: 3, color: "#11223344" },
      {
        type: "surfacePixel",
        surface,
        x: 1,
        y: 2,
        color: "#AABBCCDD",
      },
    ]).document;

    const samples = sampleSkinColors(painted, [
      { x: 2, y: 3 },
      { surface, x: 1, y: 2 },
    ]);
    const uv = surfaceToUv(surface, 1, 2, "classic");
    expect(samples).toEqual([
      { kind: "uv", x: 2, y: 3, color: "#11223344" },
      {
        kind: "surface",
        surface,
        x: 1,
        y: 2,
        uvX: uv.x,
        uvY: uv.y,
        color: "#AABBCCDD",
      },
    ]);
    expect(getPixel(painted, uv.x, uv.y)).toBe("#AABBCCDD");
  });

  it("builds a palette and surface opacity stats", () => {
    const surface: SurfaceRef = { part: "body", layer: "inner", face: "front" };
    const painted = applySkinOperations(createBlankSkin(), [
      {
        type: "surfaceRect",
        surface,
        x: 0,
        y: 0,
        width: 8,
        height: 4,
        color: "#FF0000FF",
      },
      {
        type: "surfacePixel",
        surface,
        x: 0,
        y: 0,
        color: "#00FF00FF",
      },
    ]).document;

    const palette = collectPalette(painted, { surface, maxColors: 4 });
    expect(palette.totalPixels).toBe(8 * 12);
    expect(palette.colors[0]?.color).toBe("#00000000");
    expect(palette.colors.some((entry) => entry.color === "#FF0000FF")).toBe(
      true,
    );

    const [stats] = collectSurfaceStats(painted, [surface], 4);
    expect(stats.width).toBe(8);
    expect(stats.height).toBe(12);
    expect(stats.opaqueCount).toBe(32);
    expect(stats.transparentCount).toBe(64);
    expect(stats.uniqueColors).toBe(3);
  });

  it("lists surface UV directories for the current model", () => {
    const directory = describeSurfaceDirectory(createBlankSkin("slim"));
    const slimArm = directory.find(
      (entry) =>
        entry.part === "rightArm" &&
        entry.layer === "inner" &&
        entry.face === "front",
    );
    expect(slimArm?.width).toBe(3);
    expect(slimArm?.height).toBe(12);
    expect(directory.length).toBe(6 * 2 * 6);
  });
});
