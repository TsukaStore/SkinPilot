import { tool } from "ai";
import { z } from "zod";
import type { PixelRect, SkinOperation, SurfaceRef } from "../skin/types";
import type { SkinAgentRuntime } from "./runtime";

const colorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{8}$/, "颜色必须是 #RRGGBBAA");

const coordinateSchema = z.number().int().min(0).max(63);

const surfaceSchema = z.object({
  part: z.enum(["head", "body", "rightArm", "leftArm", "rightLeg", "leftLeg"]),
  layer: z.enum(["inner", "outer"]),
  face: z.enum(["front", "back", "left", "right", "top", "bottom"]),
});

const pixelRectSchema = z.object({
  x: coordinateSchema,
  y: coordinateSchema,
  width: z.number().int().min(1).max(64),
  height: z.number().int().min(1).max(64),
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
    width: z.number().int().min(1).max(64),
    height: z.number().int().min(1).max(64),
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
]);

export function createSkinTools(runtime: SkinAgentRuntime) {
  return {
    inspectSkin: tool({
      description:
        "检查当前皮肤。返回无平滑 PNG 联系表，包含指定的 3D 视角，并可附加完整 64×64 UV 图集。设计前和修改后都应调用。",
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
            text: `皮肤修订 ${output.revision}，体型 ${output.modelType}，视角 ${output.views.join(", ")}${output.includeUV ? "，附带 UV 图集" : ""}。请直接观察图片再决定下一步。`,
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

    applySkinOperations: tool({
      description:
        "原子修改 64×64 皮肤像素。坐标是完整 PNG 的 UV 坐标；颜色必须为 #RRGGBBAA。支持像素、矩形、直线、洪水填充、颜色替换和面镜像。单次最多改变 4096 像素。",
      inputSchema: z.object({
        operations: z.array(operationSchema).min(1).max(4096),
        reason: z.string().min(1).max(200),
      }),
      execute: async ({ operations, reason }) => {
        validateOperationBounds(operations as SkinOperation[]);
        const result = await runtime.applyOperations(
          operations as SkinOperation[],
        );
        if (result.affectedPixels > 4096) {
          throw new Error("单次操作不能影响超过 4096 个像素。");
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
        "在 classic（Steve，4 像素手臂）和 slim（Alex，3 像素手臂）之间切换。此修改属于当前 AI 撤销事务。",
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

function validateOperationBounds(operations: SkinOperation[]): void {
  for (const operation of operations) {
    if (
      operation.type === "rect" &&
      (operation.x + operation.width > 64 ||
        operation.y + operation.height > 64)
    ) {
      throw new Error("矩形超出 64×64 皮肤边界。");
    }

    if (operation.type === "replace") {
      validatePixelRect(operation.region);
    }
    if (operation.type === "mirror") {
      if (Boolean(operation.surface) === Boolean(operation.region)) {
        throw new Error("镜像操作必须且只能指定 surface 或 region。");
      }
      validateSurface(operation.surface);
      validatePixelRect(operation.region);
    }
  }
}

function validatePixelRect(region?: PixelRect): void {
  if (!region) return;
  if (region.x + region.width > 64 || region.y + region.height > 64) {
    throw new Error("操作区域超出 64×64 皮肤边界。");
  }
}

function validateSurface(surface?: SurfaceRef): void {
  if (!surface) return;
  if (!surface.part || !surface.layer || !surface.face) {
    throw new Error("皮肤表面引用不完整。");
  }
}
