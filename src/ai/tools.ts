import { tool } from "ai";
import { z } from "zod";
import {
  collectPalette,
  collectSurfaceStats,
  describeSurfaceDirectory,
  sampleSkinColors,
} from "../skin/query";
import type { PixelRect, SkinOperation, SurfaceRef } from "../skin/types";
import type { SkinAgentRuntime } from "./runtime";

const colorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{8}$/, "颜色必须是 #RRGGBBAA");

const coordinateSchema = z.number().int().min(0).max(127);

const localCoordinateSchema = z.number().int().min(0).max(127);

const surfaceSchema = z.object({
  part: z.enum(["head", "body", "rightArm", "leftArm", "rightLeg", "leftLeg"]),
  layer: z.enum(["inner", "outer"]),
  face: z.enum(["front", "back", "left", "right", "top", "bottom"]),
});

const pixelRectSchema = z.object({
  x: coordinateSchema,
  y: coordinateSchema,
  width: z.number().int().min(1).max(128),
  height: z.number().int().min(1).max(128),
});

const localRectSchema = z.object({
  x: localCoordinateSchema,
  y: localCoordinateSchema,
  width: z.number().int().min(1).max(128),
  height: z.number().int().min(1).max(128),
});

const operationSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("pixel"),
    x: coordinateSchema,
    y: coordinateSchema,
    color: colorSchema,
  }),
  z.object({
    type: z.literal("rect"),
    x: coordinateSchema,
    y: coordinateSchema,
    width: z.number().int().min(1).max(128),
    height: z.number().int().min(1).max(128),
    color: colorSchema,
    filled: z.boolean().optional().default(true),
  }),
  z.object({
    type: z.literal("line"),
    x1: coordinateSchema,
    y1: coordinateSchema,
    x2: coordinateSchema,
    y2: coordinateSchema,
    color: colorSchema,
  }),
  z.object({
    type: z.literal("floodFill"),
    x: coordinateSchema,
    y: coordinateSchema,
    color: colorSchema,
  }),
  z.object({
    type: z.literal("replace"),
    from: colorSchema,
    to: colorSchema,
    region: pixelRectSchema.optional(),
  }),
  z.object({
    type: z.literal("mirror"),
    axis: z.enum(["horizontal", "vertical"]),
    surface: surfaceSchema.optional(),
    region: pixelRectSchema.optional(),
  }),
  z.object({
    type: z.literal("surfacePixel"),
    surface: surfaceSchema,
    x: localCoordinateSchema,
    y: localCoordinateSchema,
    color: colorSchema,
  }),
  z.object({
    type: z.literal("surfaceRect"),
    surface: surfaceSchema,
    x: localCoordinateSchema,
    y: localCoordinateSchema,
    width: z.number().int().min(1).max(128),
    height: z.number().int().min(1).max(128),
    color: colorSchema,
    filled: z.boolean().optional().default(true),
  }),
  z.object({
    type: z.literal("surfaceLine"),
    surface: surfaceSchema,
    x1: localCoordinateSchema,
    y1: localCoordinateSchema,
    x2: localCoordinateSchema,
    y2: localCoordinateSchema,
    color: colorSchema,
  }),
  z.object({
    type: z.literal("surfaceFloodFill"),
    surface: surfaceSchema,
    x: localCoordinateSchema,
    y: localCoordinateSchema,
    color: colorSchema,
  }),
  z.object({
    type: z.literal("surfaceReplace"),
    surface: surfaceSchema,
    from: colorSchema,
    to: colorSchema,
    region: localRectSchema.optional(),
  }),
  z.object({
    type: z.literal("copySurface"),
    from: surfaceSchema,
    to: surfaceSchema,
    flipHorizontal: z.boolean().optional().default(false),
    flipVertical: z.boolean().optional().default(false),
  }),
  z.object({
    type: z.literal("copyPart"),
    fromPart: z.enum([
      "head",
      "body",
      "rightArm",
      "leftArm",
      "rightLeg",
      "leftLeg",
    ]),
    toPart: z.enum([
      "head",
      "body",
      "rightArm",
      "leftArm",
      "rightLeg",
      "leftLeg",
    ]),
    layers: z.enum(["inner", "outer", "both"]).optional().default("both"),
    flipHorizontal: z.boolean().optional(),
  }),
]);

const sampleSchema = z.union([
  z.object({
    x: coordinateSchema,
    y: coordinateSchema,
  }),
  z.object({
    surface: surfaceSchema,
    x: localCoordinateSchema,
    y: localCoordinateSchema,
  }),
]);

export function createSkinTools(runtime: SkinAgentRuntime) {
  return {
    inspectSkin: tool({
      description:
        "检查当前皮肤。返回无平滑 PNG 联系表，包含指定的 3D 视角，并可附加当前尺寸的完整 UV 图集。设计前和修改后都应调用。需要精确定位时用 querySkin 采样颜色，不要只靠猜 UV。",
      inputSchema: z.object({
        views: z
          .array(z.enum(["front", "right", "back", "left"]))
          .min(1)
          .max(4)
          .default(["front", "right", "back", "left"]),
        includeUV: z.boolean().default(false),
      }),
      execute: async ({ views, includeUV }) => {
        const capture = await runtime.captureContactSheet({ views, includeUV });
        return {
          revision: runtime.getRevision(),
          modelType: runtime.getModelType(),
          skinSize: runtime.getSkinSize(),
          views,
          includeUV,
          width: capture.width,
          height: capture.height,
          mediaType: capture.mediaType,
          base64: capture.base64,
        };
      },
      toModelOutput: ({ output }) => ({
        type: "content",
        value: [
          {
            type: "text",
            text: `皮肤修订 ${output.revision}，尺寸 ${output.skinSize}×${output.skinSize}，体型 ${output.modelType}，视角 ${output.views.join(", ")}${output.includeUV ? "，附带 UV 图集" : ""}。请直接观察图片再决定下一步。`,
          },
          {
            type: "file",
            mediaType: "image/png",
            filename: `skinpilot-inspection-r${output.revision}.png`,
            data: { type: "data", data: output.base64 },
          },
        ],
      }),
    }),

    querySkin: tool({
      description:
        "只读查询当前皮肤的结构化信息：采样颜色、提取调色板、统计某一 face 的透明度/主色，或列出全部 surface 的 UV 尺寸。用于定位后再绘制，不修改像素。",
      inputSchema: z
        .object({
          listSurfaces: z.boolean().optional(),
          samples: z.array(sampleSchema).min(1).max(64).optional(),
          palette: z
            .object({
              surface: surfaceSchema.optional(),
              region: pixelRectSchema.optional(),
              maxColors: z.number().int().min(1).max(64).default(16),
            })
            .optional(),
          surfaceStats: z.array(surfaceSchema).min(1).max(12).optional(),
        })
        .superRefine((value, context) => {
          if (
            !value.listSurfaces &&
            !value.samples &&
            !value.palette &&
            !value.surfaceStats
          ) {
            context.addIssue({
              code: "custom",
              message:
                "至少指定 listSurfaces、samples、palette、surfaceStats 之一。",
            });
          }
        }),
      execute: async (input) => {
        const document = {
          pixels: runtime.getPixels(),
          model: runtime.getModelType(),
          size: runtime.getSkinSize(),
          revision: runtime.getRevision(),
        };
        try {
          return {
            ok: true as const,
            revision: document.revision,
            modelType: document.model,
            skinSize: document.size,
            listSurfaces: input.listSurfaces
              ? describeSurfaceDirectory(document)
              : undefined,
            samples: input.samples
              ? sampleSkinColors(document, input.samples)
              : undefined,
            palette: input.palette
              ? collectPalette(document, input.palette)
              : undefined,
            surfaceStats: input.surfaceStats
              ? collectSurfaceStats(document, input.surfaceStats)
              : undefined,
          };
        } catch (error) {
          throw new Error(
            error instanceof Error ? error.message : "查询皮肤失败。",
          );
        }
      },
    }),

    applySkinOperations: tool({
      description:
        "原子修改当前 64×64 或 128×128 皮肤像素。优先使用 surface* 操作（面内局部坐标，(0,0) 为该 face 左上角），比全局 UV 更稳。也支持 pixel/rect/line/floodFill/replace/mirror（全局 UV）、copySurface（面复制）和 copyPart（部位复制/左右对称）。颜色必须为 #RRGGBBAA。",
      inputSchema: z.object({
        operations: z.array(operationSchema).min(1).max(4096),
        reason: z.string().min(1).max(200),
      }),
      execute: async ({ operations, reason }) => {
        const skinSize = runtime.getSkinSize();
        validateOperationBounds(operations as SkinOperation[], skinSize);
        const result = await runtime.applyOperations(
          operations as SkinOperation[],
        );
        if (result.affectedPixels > skinSize * skinSize) {
          throw new Error(
            `单次操作不能影响超过 ${skinSize * skinSize} 个像素。`,
          );
        }
        return {
          ok: true,
          reason,
          affectedPixels: result.affectedPixels,
          revision: result.revision,
        };
      },
    }),

    setPreview: tool({
      description:
        "平滑切换用户可见的 3D 预览视角、姿态或自动旋转。用于从不同角度复查设计。",
      inputSchema: z.object({
        view: z
          .enum(["front", "right", "back", "left", "top", "isometric"])
          .optional(),
        pose: z.enum(["idle", "walk"]).optional(),
        autoRotate: z.boolean().optional(),
      }),
      execute: async (command) => {
        await runtime.setPreview(command);
        return { ok: true, ...command };
      },
    }),

    setModelType: tool({
      description:
        "在 classic（Steve 标准宽臂）和 slim（Alex 纤细手臂）之间切换。此修改属于当前 AI 撤销事务。",
      inputSchema: z.object({
        modelType: z.enum(["classic", "slim"]),
        reason: z.string().min(1).max(160),
      }),
      execute: async ({ modelType, reason }) => {
        await runtime.setModelType(modelType);
        return {
          ok: true,
          modelType,
          reason,
          revision: runtime.getRevision(),
        };
      },
    }),
  };
}

function validateOperationBounds(
  operations: SkinOperation[],
  skinSize: 64 | 128,
): void {
  for (const operation of operations) {
    if (
      operation.type === "rect" &&
      (operation.x + operation.width > skinSize ||
        operation.y + operation.height > skinSize)
    ) {
      throw new Error(`矩形超出 ${skinSize}×${skinSize} 皮肤边界。`);
    }

    if (operation.type === "replace") {
      validatePixelRect(operation.region, skinSize);
    }
    if (operation.type === "mirror") {
      if (Boolean(operation.surface) === Boolean(operation.region)) {
        throw new Error("镜像操作必须且只能指定 surface 或 region。");
      }
      validateSurface(operation.surface);
      validatePixelRect(operation.region, skinSize);
    }
    if (
      operation.type === "surfacePixel" ||
      operation.type === "surfaceRect" ||
      operation.type === "surfaceLine" ||
      operation.type === "surfaceFloodFill" ||
      operation.type === "surfaceReplace"
    ) {
      validateSurface(operation.surface);
    }
    if (operation.type === "copySurface") {
      validateSurface(operation.from);
      validateSurface(operation.to);
    }
    if (
      operation.type === "copyPart" &&
      operation.fromPart === operation.toPart
    ) {
      throw new Error("copyPart 的源部位与目标部位不能相同。");
    }
  }
}

function validatePixelRect(
  region: PixelRect | undefined,
  skinSize: 64 | 128,
): void {
  if (!region) return;
  if (
    region.x + region.width > skinSize ||
    region.y + region.height > skinSize
  ) {
    throw new Error(`操作区域超出 ${skinSize}×${skinSize} 皮肤边界。`);
  }
}

function validateSurface(surface?: SurfaceRef): void {
  if (!surface) return;
  if (!surface.part || !surface.layer || !surface.face) {
    throw new Error("皮肤表面引用不完整。");
  }
}
