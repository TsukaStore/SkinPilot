import { describe, expect, it } from "vite-plus/test";

import { getSurfaceRect } from "../skin/uv";
import {
  SKIN_FACES,
  SKIN_LAYERS,
  SKIN_PARTS,
  type SkinModel,
} from "../skin/types";
import {
  createSkinBoxGeometry,
  getSkinPartDimensions,
  getSkinTextureBox,
  MATERIAL_INDEX_TO_FACE,
  readFaceUvCorners,
} from "./skinGeometry";

describe("Minecraft 3D skin geometry", () => {
  it.each<readonly [SkinModel]>([["classic"], ["slim"]])(
    "maps every %s part, layer and face to the canonical 64x64 atlas rectangle",
    (model) => {
      for (const part of SKIN_PARTS) {
        for (const layer of SKIN_LAYERS) {
          const geometry = createSkinBoxGeometry(
            getSkinPartDimensions(part, model),
            getSkinTextureBox(part, layer, model),
          );

          for (const face of SKIN_FACES) {
            const corners = readFaceUvCorners(geometry, face);
            const uValues = corners.map(([u]) => u);
            const vValues = corners.map(([, v]) => v);
            const rectangle = getSurfaceRect({ part, layer, face }, model);
            const left = rectangle.x / 64;
            const right = (rectangle.x + rectangle.width) / 64;
            const top = 1 - rectangle.y / 64;
            const bottom = 1 - (rectangle.y + rectangle.height) / 64;
            const expectedCorners =
              face === "bottom"
                ? [
                    [left, bottom],
                    [right, bottom],
                    [left, top],
                    [right, top],
                  ]
                : [
                    [left, top],
                    [right, top],
                    [left, bottom],
                    [right, bottom],
                  ];

            corners.forEach((corner, index) => {
              expect(corner[0]).toBeCloseTo(expectedCorners[index][0]);
              expect(corner[1]).toBeCloseTo(expectedCorners[index][1]);
            });

            expect(Math.min(...uValues)).toBeCloseTo(rectangle.x / 64);
            expect(Math.max(...uValues)).toBeCloseTo(
              (rectangle.x + rectangle.width) / 64,
            );
            expect(Math.min(...vValues)).toBeCloseTo(
              1 - (rectangle.y + rectangle.height) / 64,
            );
            expect(Math.max(...vValues)).toBeCloseTo(1 - rectangle.y / 64);
          }

          geometry.dispose();
        }
      }
    },
  );

  it("uses external-observer face names for Three material groups", () => {
    expect(MATERIAL_INDEX_TO_FACE).toEqual({
      0: "left",
      1: "right",
      2: "top",
      3: "bottom",
      4: "front",
      5: "back",
    });
  });

  it("uses the canonical bottom-plane vertex orientation", () => {
    const geometry = createSkinBoxGeometry(
      getSkinPartDimensions("head", "classic"),
      getSkinTextureBox("head", "inner", "classic"),
    );

    expect(readFaceUvCorners(geometry, "bottom")).toEqual([
      [16 / 64, 1 - 8 / 64],
      [24 / 64, 1 - 8 / 64],
      [16 / 64, 1],
      [24 / 64, 1],
    ]);

    geometry.dispose();
  });

  it("narrows only arm width for the Alex model", () => {
    expect(getSkinPartDimensions("rightArm", "classic").width).toBe(0.5);
    expect(getSkinPartDimensions("rightArm", "slim").width).toBe(0.375);
    expect(getSkinTextureBox("leftArm", "inner", "classic").width).toBe(4);
    expect(getSkinTextureBox("leftArm", "inner", "slim").width).toBe(3);
    expect(getSkinPartDimensions("body", "slim")).toEqual(
      getSkinPartDimensions("body", "classic"),
    );
  });

  it("normalizes 128x128 UV boxes to the same 3D face coordinates", () => {
    const geometry64 = createSkinBoxGeometry(
      getSkinPartDimensions("leftArm", "slim"),
      getSkinTextureBox("leftArm", "outer", "slim", 64),
      0,
      64,
    );
    const geometry128 = createSkinBoxGeometry(
      getSkinPartDimensions("leftArm", "slim"),
      getSkinTextureBox("leftArm", "outer", "slim", 128),
      0,
      128,
    );

    for (const face of SKIN_FACES) {
      expect(readFaceUvCorners(geometry128, face)).toEqual(
        readFaceUvCorners(geometry64, face),
      );
    }

    geometry64.dispose();
    geometry128.dispose();
  });
});
