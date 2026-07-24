import { describe, expect, it } from "vite-plus/test";
import {
  SKIN_FACES,
  SKIN_LAYERS,
  SKIN_PARTS,
  type SkinModel,
  type SurfaceRef,
} from "./types";
import { getSurfaceRect, getSurfaceSize, surfaceToUv, uvToSurface } from "./uv";

describe.each<SkinModel>(["classic", "slim"])("%s UV mapping", (model) => {
  it("round-trips every pixel of every part, layer and face", () => {
    for (const part of SKIN_PARTS) {
      for (const layer of SKIN_LAYERS) {
        for (const face of SKIN_FACES) {
          const surface = { part, layer, face } satisfies SurfaceRef;
          const size = getSurfaceSize(surface, model);
          for (let y = 0; y < size.height; y += 1) {
            for (let x = 0; x < size.width; x += 1) {
              const uv = surfaceToUv(surface, x, y, model);
              expect(uvToSurface(uv.x, uv.y, model, layer)).toContainEqual({
                surface,
                x,
                y,
              });
            }
          }
        }
      }
    }
  });

  it("keeps all rectangles inside the 64x64 atlas", () => {
    for (const part of SKIN_PARTS) {
      for (const layer of SKIN_LAYERS) {
        for (const face of SKIN_FACES) {
          const rect = getSurfaceRect({ part, layer, face }, model);
          expect(rect.x).toBeGreaterThanOrEqual(0);
          expect(rect.y).toBeGreaterThanOrEqual(0);
          expect(rect.x + rect.width).toBeLessThanOrEqual(64);
          expect(rect.y + rect.height).toBeLessThanOrEqual(64);
        }
      }
    }
  });
});

describe("128x128 UV mapping", () => {
  it.each<SkinModel>(["classic", "slim"])(
    "scales every %s surface and round-trips its pixels",
    (model) => {
      for (const part of SKIN_PARTS) {
        for (const layer of SKIN_LAYERS) {
          for (const face of SKIN_FACES) {
            const surface = { part, layer, face } satisfies SurfaceRef;
            const size = getSurfaceSize(surface, model, 128);
            const uv = surfaceToUv(
              surface,
              size.width - 1,
              size.height - 1,
              model,
              128,
            );
            expect(uvToSurface(uv.x, uv.y, model, layer, 128)).toContainEqual({
              surface,
              x: size.width - 1,
              y: size.height - 1,
            });
            const rect = getSurfaceRect(surface, model, 128);
            expect(rect.x + rect.width).toBeLessThanOrEqual(128);
            expect(rect.y + rect.height).toBeLessThanOrEqual(128);
          }
        }
      }
    },
  );
});

describe("canonical atlas positions", () => {
  it("uses the standard right/front/left/back head strip", () => {
    expect(
      getSurfaceRect(
        { part: "head", layer: "inner", face: "right" },
        "classic",
      ),
    ).toEqual({
      x: 0,
      y: 8,
      width: 8,
      height: 8,
    });
    expect(
      getSurfaceRect({ part: "head", layer: "inner", face: "front" }, "classic")
        .x,
    ).toBe(8);
    expect(
      getSurfaceRect({ part: "head", layer: "inner", face: "left" }, "classic")
        .x,
    ).toBe(16);
    expect(
      getSurfaceRect({ part: "head", layer: "inner", face: "back" }, "classic")
        .x,
    ).toBe(24);
  });

  it("keeps bottom-face coordinates anchored to the atlas top-left", () => {
    const bottom: SurfaceRef = {
      part: "head",
      layer: "inner",
      face: "bottom",
    };

    expect(surfaceToUv(bottom, 0, 0, "classic")).toEqual({ x: 16, y: 0 });
    expect(surfaceToUv(bottom, 7, 7, "classic")).toEqual({ x: 23, y: 7 });
    expect(uvToSurface(16, 0, "classic", "inner")).toContainEqual({
      surface: bottom,
      x: 0,
      y: 0,
    });
  });

  it("narrows only the arm front/back/top/bottom faces for slim skins", () => {
    const front: SurfaceRef = {
      part: "rightArm",
      layer: "inner",
      face: "front",
    };
    const side: SurfaceRef = {
      part: "rightArm",
      layer: "inner",
      face: "right",
    };
    expect(getSurfaceSize(front, "classic")).toEqual({ width: 4, height: 12 });
    expect(getSurfaceSize(front, "slim")).toEqual({ width: 3, height: 12 });
    expect(getSurfaceSize(side, "slim")).toEqual({ width: 4, height: 12 });
  });

  it("rejects invalid local and UV coordinates", () => {
    const surface: SurfaceRef = { part: "body", layer: "inner", face: "front" };
    expect(() => surfaceToUv(surface, -1, 0, "classic")).toThrow(RangeError);
    expect(() => surfaceToUv(surface, 8, 0, "classic")).toThrow(RangeError);
    expect(() => uvToSurface(64, 0, "classic")).toThrow(RangeError);
  });
});
