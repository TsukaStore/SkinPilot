/**
 * Code-agent style context policy for SkinPilot.
 *
 * True source of skin pixels lives in the editor store. Conversation history is
 * working memory only: keep recent inspect images, compress old tool payloads,
 * and fold distant turns into a short note so multi-turn chats stay within
 * model context windows.
 */

export type ContextPolicyOptions = {
  /** How many inspect image messages to keep (tool results and promoted user images). */
  maxInspectImages?: number;
  /** How many user messages with image attachments to keep. */
  maxUserImageMessages?: number;
  /** How many trailing user turns to keep in full (excluding synthetic notes). */
  maxRecentUserTurns?: number;
  /** Optional model context window in tokens for pressure estimates. */
  contextWindow?: number;
};

export type PruneStats = {
  keptInspectImages: number;
  droppedInspectImages: number;
  keptUserImageMessages: number;
  droppedUserImageMessages: number;
  compressedToolPayloads: number;
  collapsedOlderTurns: boolean;
  estimatedTokens: number;
};

const DEFAULT_MAX_INSPECT_IMAGES = 2;
const DEFAULT_MAX_USER_IMAGE_MESSAGES = 2;
const DEFAULT_MAX_RECENT_USER_TURNS = 6;
/** Rough chars-per-token for mixed CJK/Latin UI text. */
const CHARS_PER_TOKEN = 3;
/** Contact-sheet / UV tiles are the dominant cost; fixed estimate per image. */
const TOKENS_PER_IMAGE = 2200;
const COMPACT_NOTE_PREFIX = "【会话压缩】";
export const PROMOTED_INSPECTION_MESSAGE =
  "这是刚刚 inspectSkin 生成的皮肤联系表，请实际观察图片后继续设计或复查。";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isImageMediaType(mediaType: unknown): boolean {
  return typeof mediaType === "string" && mediaType.startsWith("image/");
}

function partHasImage(part: unknown): boolean {
  if (!isRecord(part)) return false;
  if (part.type === "file" || part.type === "image") {
    return isImageMediaType(part.mediaType) || part.type === "image";
  }
  if (part.type === "tool-result" && isRecord(part.output)) {
    if (part.output.type === "content" && Array.isArray(part.output.value)) {
      return part.output.value.some(partHasImage);
    }
  }
  return false;
}

function messageHasImage(message: unknown): boolean {
  if (!isRecord(message)) return false;
  const content = message.content;
  if (Array.isArray(content)) return content.some(partHasImage);
  return false;
}

function isSyntheticCompactNote(message: unknown): boolean {
  if (!isRecord(message) || message.role !== "user") return false;
  const content = message.content;
  if (typeof content === "string")
    return content.startsWith(COMPACT_NOTE_PREFIX);
  if (!Array.isArray(content)) return false;
  return content.some(
    (part) =>
      isRecord(part) &&
      part.type === "text" &&
      typeof part.text === "string" &&
      part.text.startsWith(COMPACT_NOTE_PREFIX),
  );
}

function isPromotedInspectUserMessage(message: unknown): boolean {
  if (!isRecord(message) || message.role !== "user") return false;
  if (!messageHasImage(message)) return false;
  const content = message.content;
  if (!Array.isArray(content)) return false;
  return content.some(
    (part) =>
      isRecord(part) &&
      part.type === "text" &&
      typeof part.text === "string" &&
      part.text === PROMOTED_INSPECTION_MESSAGE,
  );
}

function isUserAttachmentImageMessage(message: unknown): boolean {
  return (
    isRecord(message) &&
    message.role === "user" &&
    messageHasImage(message) &&
    !isPromotedInspectUserMessage(message)
  );
}

function stripUserAttachmentImagesFromPart(part: unknown): unknown {
  if (!isRecord(part)) return part;

  if (part.type === "file" && isImageMediaType(part.mediaType)) {
    return {
      type: "text",
      text: `[历史附件图片已从模型上下文省略${typeof part.filename === "string" ? `：${part.filename}` : ""}]`,
    };
  }
  if (part.type === "image") {
    return {
      type: "text",
      text: "[历史附件图片已从模型上下文省略]",
    };
  }

  return part;
}

function stripInspectImagesFromPart(part: unknown): unknown {
  if (!isRecord(part)) return part;

  if (part.type === "file" && isImageMediaType(part.mediaType)) {
    return {
      type: "text",
      text: `[历史检查图已省略${typeof part.filename === "string" ? `：${part.filename}` : ""}；需要外观请重新 inspectSkin]`,
    };
  }
  if (part.type === "image") {
    return {
      type: "text",
      text: "[历史检查图已省略；需要外观请重新 inspectSkin]",
    };
  }

  if (part.type === "tool-result" && isRecord(part.output)) {
    if (part.output.type === "content" && Array.isArray(part.output.value)) {
      const nextValue = part.output.value.map((entry) => {
        if (!isRecord(entry)) return entry;
        if (entry.type === "file" && isImageMediaType(entry.mediaType)) {
          return {
            type: "text",
            text: `[历史检查图已省略${typeof entry.filename === "string" ? `：${entry.filename}` : ""}；需要外观请重新 inspectSkin]`,
          };
        }
        return entry;
      });
      const onlyText = nextValue
        .map((entry) =>
          isRecord(entry) &&
          entry.type === "text" &&
          typeof entry.text === "string"
            ? entry.text
            : "",
        )
        .filter(Boolean)
        .join("\n");
      // Prefer compact text tool output after stripping images.
      return {
        ...part,
        output: {
          type: "text",
          value:
            onlyText ||
            "皮肤检查完成（历史图片已从上下文中省略，请在需要时重新 inspectSkin）。",
        },
      };
    }
  }

  return part;
}

function compressToolCallInput(toolName: string, input: unknown): unknown {
  if (!isRecord(input)) return input;

  if (toolName === "applySkinOperations") {
    const operations = Array.isArray(input.operations)
      ? input.operations.length
      : undefined;
    return {
      reason:
        typeof input.reason === "string" ? input.reason : "执行皮肤像素设计",
      operationsCount: operations,
      operations: "[已压缩，详见编辑器当前皮肤]",
    };
  }

  if (toolName === "querySkin") {
    return {
      ...input,
      note: "历史 query 参数已保留摘要形态",
    };
  }

  return input;
}

function compressToolResultOutput(toolName: string, output: unknown): unknown {
  if (toolName === "applySkinOperations" && isRecord(output)) {
    const value = isRecord(output.value) ? output.value : output;
    return {
      type: "json",
      value: {
        ok: value.ok ?? true,
        reason: value.reason,
        affectedPixels: value.affectedPixels,
        revision: value.revision,
      },
    };
  }

  if (toolName === "querySkin" && isRecord(output)) {
    const value = isRecord(output.value) ? output.value : output;
    return {
      type: "json",
      value: {
        ok: value.ok ?? true,
        revision: value.revision,
        modelType: value.modelType,
        summary: summarizeQueryOutput(value),
      },
    };
  }

  if (toolName === "inspectSkin" && isRecord(output)) {
    // Image stripping is handled separately; keep a short text/json summary.
    if (output.type === "content" && Array.isArray(output.value)) {
      const text = output.value
        .map((entry) =>
          isRecord(entry) &&
          entry.type === "text" &&
          typeof entry.text === "string"
            ? entry.text
            : "",
        )
        .filter(Boolean)
        .join("\n");
      return {
        type: "text",
        value: text || "皮肤检查完成（历史图片已省略）。",
      };
    }
    if (output.type === "json" && isRecord(output.value)) {
      return {
        type: "json",
        value: {
          revision: output.value.revision,
          modelType: output.value.modelType,
          views: output.value.views,
          includeUV: output.value.includeUV,
          note: "历史检查图已省略",
        },
      };
    }
  }

  if (toolName === "setPreview" || toolName === "setModelType") {
    if (
      isRecord(output) &&
      (output.type === "json" || output.type === undefined)
    ) {
      const value = isRecord(output.value) ? output.value : output;
      return { type: "json", value };
    }
  }

  return output;
}

function summarizeQueryOutput(value: JsonRecord): string {
  const bits: string[] = [];
  if (Array.isArray(value.samples)) bits.push(`采样${value.samples.length}`);
  if (value.palette) bits.push("调色板");
  if (Array.isArray(value.surfaceStats)) {
    bits.push(`面统计${value.surfaceStats.length}`);
  }
  if (Array.isArray(value.listSurfaces)) {
    bits.push(`目录${value.listSurfaces.length}`);
  }
  return bits.length > 0 ? bits.join("、") : "查询完成";
}

function mapMessageContent(
  content: unknown,
  mapPart: (part: unknown) => unknown,
): unknown {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content;
  return content.map(mapPart);
}

/**
 * Estimate token pressure for policy decisions (not a real tokenizer).
 */
export function estimatePromptTokens(messages: readonly unknown[]): number {
  let tokens = 0;
  for (const message of messages) {
    if (!isRecord(message)) continue;
    const content = message.content;
    if (typeof content === "string") {
      tokens += Math.ceil(content.length / CHARS_PER_TOKEN);
      continue;
    }
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!isRecord(part)) continue;
      if (partHasImage(part)) {
        tokens += TOKENS_PER_IMAGE;
        continue;
      }
      const text = JSON.stringify(part);
      tokens += Math.ceil(text.length / CHARS_PER_TOKEN);
    }
  }
  return tokens;
}

export function isContextPressureHigh(
  messages: readonly unknown[],
  contextWindow?: number,
): boolean {
  const estimate = estimatePromptTokens(messages);
  if (contextWindow && contextWindow > 0) {
    return estimate / contextWindow >= 0.55;
  }
  // Without a known window, treat long histories as pressured.
  return estimate >= 48_000 || countInspectImages(messages) > 2;
}

function countInspectImages(messages: readonly unknown[]): number {
  let count = 0;
  for (const message of messages) {
    if (messageHasImage(message) && !isUserAttachmentImageMessage(message)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Prune model-bound messages. UI can keep the full transcript.
 */
export function pruneAgentMessages<T>(
  messages: readonly T[],
  options: ContextPolicyOptions = {},
): { messages: T[]; stats: PruneStats } {
  const maxInspectImages =
    options.maxInspectImages ?? DEFAULT_MAX_INSPECT_IMAGES;
  const maxUserImageMessages =
    options.maxUserImageMessages ?? DEFAULT_MAX_USER_IMAGE_MESSAGES;
  const maxRecentUserTurns =
    options.maxRecentUserTurns ?? DEFAULT_MAX_RECENT_USER_TURNS;

  const source = [...messages] as unknown[];

  // 1) Keep independent recent windows for user attachments and inspect images.
  const userImageIndexes: number[] = [];
  const inspectImageIndexes: number[] = [];
  source.forEach((message, index) => {
    if (!messageHasImage(message)) return;
    if (isUserAttachmentImageMessage(message)) {
      userImageIndexes.push(index);
    } else {
      inspectImageIndexes.push(index);
    }
  });
  const keepUserImage = new Set(
    maxUserImageMessages > 0
      ? userImageIndexes.slice(-maxUserImageMessages)
      : [],
  );
  const keepInspectImage = new Set(
    maxInspectImages > 0 ? inspectImageIndexes.slice(-maxInspectImages) : [],
  );
  let droppedInspectImages = 0;
  let droppedUserImageMessages = 0;

  let working = source.map((message, index) => {
    if (!messageHasImage(message)) return message;
    if (!isRecord(message)) return message;

    if (isUserAttachmentImageMessage(message)) {
      if (keepUserImage.has(index)) return message;
      droppedUserImageMessages += 1;
      return {
        ...message,
        content: mapMessageContent(
          message.content,
          stripUserAttachmentImagesFromPart,
        ),
      };
    }

    if (keepInspectImage.has(index)) return message;
    droppedInspectImages += 1;
    return {
      ...message,
      content: mapMessageContent(message.content, stripInspectImagesFromPart),
    };
  });

  // 2) Compress old tool calls/results outside the recent hot window.
  const hotStart = findHotWindowStart(working, maxRecentUserTurns);
  let compressedToolPayloads = 0;

  working = working.map((message, index) => {
    if (index >= hotStart) return message;
    if (!isRecord(message)) return message;

    if (message.role === "assistant" && Array.isArray(message.content)) {
      const content = message.content.map((part) => {
        if (!isRecord(part) || part.type !== "tool-call") return part;
        const toolName = typeof part.toolName === "string" ? part.toolName : "";
        if (
          toolName !== "applySkinOperations" &&
          toolName !== "querySkin" &&
          toolName !== "inspectSkin"
        ) {
          return part;
        }
        compressedToolPayloads += 1;
        return {
          ...part,
          input: compressToolCallInput(toolName, part.input),
        };
      });
      return { ...message, content };
    }

    if (message.role === "tool" && Array.isArray(message.content)) {
      const content = message.content.map((part) => {
        if (!isRecord(part) || part.type !== "tool-result") return part;
        const toolName = typeof part.toolName === "string" ? part.toolName : "";
        if (
          toolName !== "applySkinOperations" &&
          toolName !== "querySkin" &&
          toolName !== "inspectSkin" &&
          toolName !== "setPreview" &&
          toolName !== "setModelType"
        ) {
          return part;
        }
        compressedToolPayloads += 1;
        return {
          ...part,
          output: compressToolResultOutput(toolName, part.output),
        };
      });
      return { ...message, content };
    }

    return message;
  });

  // 3) Collapse anything outside the hot user-turn window into one note.
  //    Also force collapse under high estimated pressure even if still "hot".
  let collapsedOlderTurns = false;
  const pressure = isContextPressureHigh(working, options.contextWindow);
  if (hotStart > 0 || (pressure && working.length > 4)) {
    const cut = hotStart > 0 ? hotStart : Math.max(0, working.length - 4);
    if (cut > 0) {
      const hot = working.slice(cut);
      const note = {
        role: "user",
        content: `${COMPACT_NOTE_PREFIX}更早的对话与工具细节已压缩。皮肤像素真值在编辑器当前文档（revision 以最近工具结果为准）。如需确认外观，请重新 inspectSkin；不要依赖已省略的历史图片。`,
      };
      working = [note, ...hot];
      collapsedOlderTurns = true;
    }
  }

  // Drop accidental duplicate compact notes.
  working = working.filter((message, index, list) => {
    if (!isSyntheticCompactNote(message)) return true;
    return list.findIndex((entry) => isSyntheticCompactNote(entry)) === index;
  });

  // Remove orphaned promoted inspect user messages that no longer have images
  // and only existed to carry vision input (keep text-only real user turns).
  working = working.filter((message) => {
    if (!isPromotedInspectUserMessage(message)) return true;
    return messageHasImage(message);
  });

  const estimatedTokens = estimatePromptTokens(working);
  return {
    messages: working as T[],
    stats: {
      keptInspectImages: keepInspectImage.size,
      droppedInspectImages,
      keptUserImageMessages: keepUserImage.size,
      droppedUserImageMessages,
      compressedToolPayloads,
      collapsedOlderTurns,
      estimatedTokens,
    },
  };
}

function findHotWindowStart(
  messages: readonly unknown[],
  maxRecentUserTurns: number,
): number {
  let userTurns = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!isRecord(message) || message.role !== "user") continue;
    if (isSyntheticCompactNote(message)) continue;
    // Promoted image-only carrier messages do not count as user turns.
    if (isPromotedInspectUserMessage(message)) continue;
    userTurns += 1;
    if (userTurns >= maxRecentUserTurns) return index;
  }
  return 0;
}

export function createContextPruneMiddleware(
  options: ContextPolicyOptions = {},
) {
  return {
    specificationVersion: "v4" as const,
    transformParams: async ({
      params,
    }: {
      params: { prompt?: unknown[] } & Record<string, unknown>;
    }) => {
      const prompt = params.prompt;
      if (!Array.isArray(prompt)) return params;
      const { messages } = pruneAgentMessages(prompt, options);
      return { ...params, prompt: messages };
    },
  };
}
