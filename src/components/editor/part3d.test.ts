import { describe, expect, it } from "vite-plus/test";
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import {
  SKIN_FACES,
  SKIN_LAYERS,
  SKIN_PARTS,
  type SkinFace,
  type SkinModel,
  type SurfacePoint,
} from "../../skin/types";
import { getSurfaceRect, surfaceToUv } from "../../skin/uv";
import {
  createSkinBoxGeometry,
  getSkinPartDimensions,
  getSkinTextureBox,
  MATERIAL_INDEX_TO_FACE,
} from "../../preview/skinGeometry";
import {
  part3dHitToSurfacePoint,
  surfaceLine,
  surfacePointsToPixelOperations,
} from "./part3d";

const FACE_TO_MATERIAL = Object.fromEntries(
  Object.entries(MATERIAL_INDEX_TO_FACE).map(([index, face]) => [
    face,
    Number(index),
  ]),
) as Record<SkinFace, number>;

describe("部位 3D 像素映射", () => {
  it.each<readonly [SkinModel]>([["classic"], ["slim"]])(
    "%s 的全部部位、图层和面都能从 Three UV 双向定位",
    (model) => {
      for (const part of SKIN_PARTS) {
        for (const layer of SKIN_LAYERS) {
          for (const face of SKIN_FACES) {
            const surface = { part, layer, face } as const;
            const rect = getSurfaceRect(surface, model);
            for (let y = 0; y < rect.height; y += 1) {
              for (let x = 0; x < rect.width; x += 1) {
                const hit = part3dHitToSurfacePoint(
                  part,
                  layer,
                  model,
                  FACE_TO_MATERIAL[face],
                  {
                    x: (rect.x + x + 0.5) / 64,
                    y: 1 - (rect.y + y + 0.5) / 64,
                  },
                );
                expect(hit).toEqual({ surface, x, y });
              }
            }
          }
        }
      }
    },
  );

  it("在面边界处钳制到当前面的最后一个像素，包括底面", () => {
    const surface = {
      part: "head",
      layer: "inner",
      face: "bottom",
    } as const;
    const rect = getSurfaceRect(surface, "classic");
    expect(
      part3dHitToSurfacePoint(
        surface.part,
        surface.layer,
        "classic",
        FACE_TO_MATERIAL.bottom,
        {
          x: (rect.x + rect.width) / 64,
          y: 1 - (rect.y + rect.height) / 64,
        },
      ),
    ).toEqual({ surface, x: rect.width - 1, y: rect.height - 1 });
  });

  it("能从 Three 实际射线命中的材质面还原六个皮肤面", () => {
    const geometry = createSkinBoxGeometry(
      getSkinPartDimensions("head", "classic"),
      getSkinTextureBox("head", "inner", "classic"),
    );
    const materials = Array.from({ length: 6 }, () => new MeshBasicMaterial());
    const mesh = new Mesh(geometry, materials);
    const rays: ReadonlyArray<{
      direction: Vector3;
      face: SkinFace;
      origin: Vector3;
    }> = [
      {
        face: "front",
        origin: new Vector3(0, 0, 2),
        direction: new Vector3(0, 0, -1),
      },
      {
        face: "right",
        origin: new Vector3(-2, 0, 0),
        direction: new Vector3(1, 0, 0),
      },
      {
        face: "back",
        origin: new Vector3(0, 0, -2),
        direction: new Vector3(0, 0, 1),
      },
      {
        face: "left",
        origin: new Vector3(2, 0, 0),
        direction: new Vector3(-1, 0, 0),
      },
      {
        face: "top",
        origin: new Vector3(0, 2, 0),
        direction: new Vector3(0, -1, 0),
      },
      {
        face: "bottom",
        origin: new Vector3(0, -2, 0),
        direction: new Vector3(0, 1, 0),
      },
    ];

    for (const ray of rays) {
      const hit = new Raycaster(ray.origin, ray.direction)
        .intersectObject(mesh, false)
        .at(0);
      expect(hit?.face?.materialIndex).toBe(FACE_TO_MATERIAL[ray.face]);
      expect(
        part3dHitToSurfacePoint(
          "head",
          "inner",
          "classic",
          hit?.face?.materialIndex,
          hit?.uv,
        )?.surface.face,
      ).toBe(ray.face);
    }

    geometry.dispose();
    materials.forEach((material) => material.dispose());
  });

  it("跨面移动不会用直线穿过 UV 图集", () => {
    const from: SurfacePoint = {
      surface: { part: "head", layer: "inner", face: "front" },
      x: 7,
      y: 4,
    };
    const to: SurfacePoint = {
      surface: { part: "head", layer: "inner", face: "right" },
      x: 0,
      y: 4,
    };
    expect(surfaceLine(from, to)).toEqual([to]);
  });

  it("按面内观察方向扩展并镜像笔刷", () => {
    const point: SurfacePoint = {
      surface: { part: "rightArm", layer: "outer", face: "front" },
      x: 0,
      y: 2,
    };
    const operations = surfacePointsToPixelOperations(
      [point],
      "slim",
      1,
      true,
      "#AABBCCFF",
    );
    expect(operations).toEqual([
      {
        type: "pixel",
        ...surfaceToUv(point.surface, 0, 2, "slim"),
        color: "#AABBCCFF",
      },
      {
        type: "pixel",
        ...surfaceToUv(point.surface, 2, 2, "slim"),
        color: "#AABBCCFF",
      },
    ]);
  });

  it("在 128x128 纹理上定位对应的 HD 像素", () => {
    const surface = {
      part: "leftArm",
      layer: "outer",
      face: "front",
    } as const;
    const rect = getSurfaceRect(surface, "slim", 128);
    const hit = part3dHitToSurfacePoint(
      surface.part,
      surface.layer,
      "slim",
      FACE_TO_MATERIAL.front,
      {
        x: (rect.x + rect.width - 0.5) / 128,
        y: 1 - (rect.y + rect.height - 0.5) / 128,
      },
      128,
    );

    expect(hit).toEqual({
      surface,
      x: rect.width - 1,
      y: rect.height - 1,
    });
  });
});
