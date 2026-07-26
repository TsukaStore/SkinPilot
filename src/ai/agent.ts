import type { OpenAIResponsesProviderOptions } from "@ai-sdk/openai";
import type { OpenAICompatibleLanguageModelChatOptions } from "@ai-sdk/openai-compatible";
import {
  isLoopFinished,
  ToolLoopAgent,
  type InferAgentUIMessage,
  type LanguageModel,
  type ModelMessage,
} from "ai";
import type { AIConnection } from "./connection";
import { createLanguageModel, resolveReasoningSettings } from "./connection";
import { lookupKnownContextWindow } from "./modelCatalog";
import { pruneAgentMessages } from "./contextPolicy";
import { createBrowserSkinRuntime, type SkinAgentRuntime } from "./runtime";
import { createSkinTools } from "./tools";

export const SKIN_AGENT_INSTRUCTIONS = `你是 SkinPilot 的 Minecraft 皮肤设计师。你直接操作当前 64×64 或 128×128 RGBA 皮肤，而不是只给建议。

运行前提：你必须能够实际读取 inspectSkin 返回的 PNG 图片并调用函数工具。如果无法读取图片或调用工具，不得假装完成检查，应明确要求用户切换到支持图片输入和函数工具调用的视觉模型。

坐标系：
- 全局 UV：整张当前尺寸的 PNG。inspectSkin 和 querySkin 会返回 skinSize；不要假定总是 64。
- surface 面内坐标：指定 part + layer + face 后，(0,0) 是该 face 从外侧看的左上角。绘制优先用 surfacePixel / surfaceRect / surfaceLine / surfaceFloodFill / surfaceReplace。
- 需要左右对称时用 copyPart（例如 rightArm → leftArm）；单面复制用 copySurface。
- 不确定颜色或 UV 时先 querySkin 采样/看调色板/看 surface 尺寸，不要盲目猜坐标。

上下文策略（与 code agent 相同思路）：
- 编辑器里的当前皮肤像素是真源；对话只是工作记忆。
- 系统会自动省略较旧的 inspect 图片并压缩历史工具细节。看到「历史检查图已省略」或「会话压缩」时，必须重新 inspectSkin / querySkin，不要凭记忆编造像素。
- 中间步骤优先 querySkin；检查图默认不要带 UV，除非需要精确定位。把相关绘制合并成少量 applySkinOperations 批次。

工作规程：
1. 较大修改前调用 inspectSkin（front/right/back/left）；精确定位时附加 UV，并用 querySkin 读取结构化信息。
2. 用简短中文说明意图，再 applySkinOperations 原子绘制。颜色一律 #RRGGBBAA。
3. 修改后再次 inspectSkin 复查接缝、对称、透明外层与轮廓；有问题继续修正。
4. setPreview 可同步用户看到的 3D 角度。只有确有必要才 setModelType 切换 Steve/Alex。
5. 最后用中文总结实际修改与复查结果。不要声称完成尚未通过工具执行的修改。

没有固定步数上限；请自行控制节奏，避免无意义空转与重复全量检查。`;

export function createSkinAgent(options: {
  connection: AIConnection;
  runtime?: SkinAgentRuntime;
  model?: LanguageModel;
}) {
  const runtime = options.runtime ?? createBrowserSkinRuntime();
  const tools = createSkinTools(runtime);
  const contextWindow =
    options.connection.contextWindow ??
    lookupKnownContextWindow(options.connection.modelId);
  const reasoning = resolveReasoningSettings(options.connection);
  const explicitReasoningEffort =
    reasoning.enabled && reasoning.effort !== "provider-default"
      ? reasoning.effort
      : undefined;
  const customReasoningEffort = reasoning.enabled
    ? explicitReasoningEffort
    : "none";
  const providerOptions:
    | Record<string, Record<string, string | boolean | null>>
    | undefined =
    options.connection.kind === "openai-responses"
      ? {
          openai: {
            store: false,
            parallelToolCalls: false,
            reasoningSummary: reasoning.enabled ? "auto" : null,
            ...(explicitReasoningEffort
              ? { reasoningEffort: explicitReasoningEffort }
              : {}),
          } satisfies OpenAIResponsesProviderOptions,
        }
      : customReasoningEffort
        ? {
            openaiCompatible: {
              reasoningEffort: customReasoningEffort,
            } satisfies OpenAICompatibleLanguageModelChatOptions,
          }
        : undefined;

  const pruneMessages = (messages: ModelMessage[]): ModelMessage[] =>
    pruneAgentMessages(messages, {
      contextWindow,
      maxInspectImages: 2,
      maxUserImageMessages: 2,
      maxRecentUserTurns: 6,
    }).messages;

  return new ToolLoopAgent({
    id: "skinpilot-browser-agent",
    model: options.model ?? createLanguageModel(options.connection),
    instructions: SKIN_AGENT_INSTRUCTIONS,
    reasoning: reasoning.enabled
      ? reasoning.effort === "max"
        ? "provider-default"
        : reasoning.effort
      : "none",
    providerOptions,
    tools,
    // Natural stop only: model finishes without tool calls. No artificial step cap.
    stopWhen: isLoopFinished(),
    prepareCall: ({ messages, prompt, ...rest }) => {
      if (Array.isArray(messages)) {
        return {
          ...rest,
          prompt,
          messages: pruneMessages(messages),
        };
      }
      return { ...rest, messages, prompt };
    },
    prepareStep: ({ messages }) => ({
      // Override carries forward within this generate loop so later steps stay lean.
      messages: pruneMessages(messages),
    }),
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
  } else if (toolCall.toolName === "querySkin") {
    // keep as-is; no required defaults beyond schema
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
  if (value.type === "pixelOnSurface") value.type = "surfacePixel";
  if (value.type === "rectOnSurface") value.type = "surfaceRect";
  if (value.type === "fillSurface") value.type = "surfaceFloodFill";
  if (value.type === "copyFace") value.type = "copySurface";
  if (value.type === "mirrorPart") value.type = "copyPart";

  if (value.type === "line" && "x0" in value && "y0" in value) {
    value.x2 ??= value.x1;
    value.y2 ??= value.y1;
    value.x1 = value.x0;
    value.y1 = value.y0;
    delete value.x0;
    delete value.y0;
  }
  if (value.type === "surfaceLine" && "x0" in value && "y0" in value) {
    value.x2 ??= value.x1;
    value.y2 ??= value.y1;
    value.x1 = value.x0;
    value.y1 = value.y0;
    delete value.x0;
    delete value.y0;
  }
  return value;
}
