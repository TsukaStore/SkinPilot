import type { OpenAIResponsesProviderOptions } from "@ai-sdk/openai";
import {
  stepCountIs,
  ToolLoopAgent,
  type InferAgentUIMessage,
  type LanguageModel,
} from "ai";
import type { AIConnection } from "./connection";
import { createLanguageModel } from "./connection";
import { createBrowserSkinRuntime, type SkinAgentRuntime } from "./runtime";
import { createSkinTools } from "./tools";

export const SKIN_AGENT_INSTRUCTIONS = `你是 SkinPilot 的 Minecraft 皮肤设计师。你直接操作当前 64×64 RGBA 皮肤，而不是只给建议。

运行前提：你必须能够实际读取 inspectSkin 返回的 PNG 图片并调用函数工具。如果无法读取图片或调用工具，不得假装完成检查，应明确要求用户切换到支持图片输入和函数工具调用的视觉模型。

工作规程：
1. 在较大修改前必须调用 inspectSkin，至少检查 front、right、back、left 四个视角；需要精确定位时附加 UV 图集。
2. 先用简短文字说明意图，再用 applySkinOperations 原子绘制。颜色一律使用 #RRGGBBAA。
3. 工具坐标是 64×64 PNG 的 UV 坐标；不要猜测超出边界的坐标。
4. 修改后必须再次调用 inspectSkin，从多个视角复查接缝、对称、透明外层和轮廓。发现问题就继续修正。
5. setPreview 会改变用户当前看见的预览，可用它展示你正在检查的角度。只有确有必要才切换 Steve/Alex 体型。
6. 最后用中文简洁总结实际修改和复查结果。不要声称完成尚未通过工具执行的修改。

最多有 10 个自主步骤，请把主要绘制集中在少量批次中。`;

export function createSkinAgent(options: {
  connection: AIConnection;
  runtime?: SkinAgentRuntime;
  model?: LanguageModel;
}) {
  const runtime = options.runtime ?? createBrowserSkinRuntime();
  const tools = createSkinTools(runtime);
  const providerOptions =
    options.connection.kind === "openai-responses"
      ? {
          openai: {
            store: false,
            parallelToolCalls: false,
          } satisfies OpenAIResponsesProviderOptions,
        }
      : undefined;

  return new ToolLoopAgent({
    id: "skinpilot-browser-agent",
    model: options.model ?? createLanguageModel(options.connection),
    instructions: SKIN_AGENT_INSTRUCTIONS,
    providerOptions,
    tools,
    stopWhen: stepCountIs(10),
    repairToolCall: async ({ toolCall }) => repairSkinToolCall(toolCall),
  });
}

export type SkinAgent = ReturnType<typeof createSkinAgent>;
export type SkinAgentUIMessage = InferAgentUIMessage<SkinAgent>;

export function repairSkinToolCall<
  T extends {
    toolName: string;
    input: string;
  },
>(toolCall: T): T | null {
  let input: unknown;
  try {
    input = JSON.parse(toolCall.input);
  } catch {
    return null;
  }

  if (typeof input !== "object" || input === null) return null;
  const value = { ...(input as Record<string, unknown>) };

  if (toolCall.toolName === "inspectSkin") {
    value.views ??= ["front", "right", "back", "left"];
    value.includeUV ??= false;
  } else if (toolCall.toolName === "setPreview") {
    if (value.pose === "walking") value.pose = "walk";
    if (value.pose === "standing") value.pose = "idle";
  } else if (toolCall.toolName === "setModelType") {
    if (value.modelType === "steve") value.modelType = "classic";
    if (value.modelType === "alex") value.modelType = "slim";
    value.reason ??= "按用户要求调整体型";
  } else if (toolCall.toolName === "applySkinOperations") {
    value.reason ??= "执行皮肤像素设计";
    if (Array.isArray(value.operations)) {
      value.operations = value.operations.map(repairOperation);
    }
  } else {
    return null;
  }

  return { ...toolCall, input: JSON.stringify(value) };
}

function repairOperation(operation: unknown): unknown {
  if (typeof operation !== "object" || operation === null) return operation;
  const value = { ...(operation as Record<string, unknown>) };
  value.type ??= value.kind;
  delete value.kind;
  if (value.type === "rectangle") value.type = "rect";
  if (value.type === "replaceColor") value.type = "replace";
  if (value.type === "mirrorSurface") value.type = "mirror";

  if (value.type === "line" && "x0" in value && "y0" in value) {
    value.x2 ??= value.x1;
    value.y2 ??= value.y1;
    value.x1 = value.x0;
    value.y1 = value.y0;
    delete value.x0;
    delete value.y0;
  }
  return value;
}
