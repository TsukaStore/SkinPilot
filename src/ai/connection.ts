import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  wrapLanguageModel,
  type LanguageModel,
  type LanguageModelMiddleware,
} from "ai";
import {
  createContextPruneMiddleware,
  PROMOTED_INSPECTION_MESSAGE,
} from "./contextPolicy";
import {
  lookupKnownContextWindow,
  normalizeModelCatalog,
  type ModelCatalogEntry,
} from "./modelCatalog";

export const DEFAULT_OPENAI_MODEL = "gpt-5.6-terra";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
export const AI_REASONING_EFFORTS = [
  "provider-default",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

export type AIReasoningEffort = (typeof AI_REASONING_EFFORTS)[number];

export type AIReasoningSettings = {
  enabled: boolean;
  effort: AIReasoningEffort;
};

const GPT_5_6_REASONING_EFFORTS: readonly AIReasoningEffort[] = [
  "provider-default",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

export const OPENAI_MODEL_SUGGESTIONS: readonly ModelCatalogEntry[] = [
  {
    id: DEFAULT_OPENAI_MODEL,
    contextWindow: lookupKnownContextWindow(DEFAULT_OPENAI_MODEL),
  },
  {
    id: "gpt-5.6-sol",
    contextWindow: lookupKnownContextWindow("gpt-5.6-sol"),
  },
  {
    id: "gpt-5.6-luna",
    contextWindow: lookupKnownContextWindow("gpt-5.6-luna"),
  },
] as const;

const CONNECTION_STORAGE_KEY = "skinpilot.ai.connection.v1";

export type OpenAIResponsesConnection = {
  kind: "openai-responses";
  apiKey: string;
  baseURL: string;
  modelId: string;
  /** Optional tokens window for context pruning budget. */
  contextWindow?: number;
  /** Omitted by legacy connections; resolves to provider-default reasoning. */
  reasoningEnabled?: boolean;
  reasoningEffort?: AIReasoningEffort;
};

export type CustomConnection = {
  kind: "custom";
  apiKey: string;
  baseURL: string;
  modelId: string;
  contextWindow?: number;
  reasoningEnabled?: boolean;
  reasoningEffort?: AIReasoningEffort;
};

export type AIConnection = OpenAIResponsesConnection | CustomConnection;
export type { ModelCatalogEntry };

export type FetchAvailableModelsOptions = {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
};

export function createDefaultConnection(): OpenAIResponsesConnection {
  return {
    kind: "openai-responses",
    apiKey: "",
    baseURL: DEFAULT_OPENAI_BASE_URL,
    modelId: DEFAULT_OPENAI_MODEL,
    // Prefill only; user can edit or clear in settings.
    contextWindow: lookupKnownContextWindow(DEFAULT_OPENAI_MODEL),
    reasoningEnabled: true,
    reasoningEffort: "provider-default",
  };
}

export function resolveReasoningSettings(
  connection: AIConnection,
): AIReasoningSettings {
  const requestedEffort = isAIReasoningEffort(connection.reasoningEffort)
    ? connection.reasoningEffort
    : "provider-default";
  const supportedEfforts = getReasoningEffortsForModel(connection.modelId);

  return {
    enabled: connection.reasoningEnabled !== false,
    effort: supportedEfforts.includes(requestedEffort)
      ? requestedEffort
      : requestedEffort === "minimal"
        ? "low"
        : "provider-default",
  };
}

export function getReasoningEffortsForModel(
  modelId: string,
): readonly AIReasoningEffort[] {
  return /^gpt-5\.6(?:-|$)/i.test(modelId.trim())
    ? GPT_5_6_REASONING_EFFORTS
    : AI_REASONING_EFFORTS;
}

function canUseLocalStorage(): boolean {
  return typeof window !== "undefined" && "localStorage" in window;
}

/**
 * Load AI connection from localStorage (persists across tabs/restarts).
 * Migrates any legacy sessionStorage value once.
 */
export function loadConnection(): AIConnection {
  if (!canUseLocalStorage()) return createDefaultConnection();

  try {
    migrateConnectionFromSessionStorage();
    const value = window.localStorage.getItem(CONNECTION_STORAGE_KEY);
    if (!value) return createDefaultConnection();

    const candidate: unknown = JSON.parse(value);
    if (isLegacyGatewayConnection(candidate)) {
      window.localStorage.removeItem(CONNECTION_STORAGE_KEY);
      return createDefaultConnection();
    }
    return normalizeAIConnection(candidate) ?? createDefaultConnection();
  } catch {
    return createDefaultConnection();
  }
}

export function saveConnection(connection: AIConnection): void {
  if (!canUseLocalStorage()) return;
  try {
    window.localStorage.setItem(
      CONNECTION_STORAGE_KEY,
      JSON.stringify(connection),
    );
    // Drop legacy session copy so clears stay consistent.
    window.sessionStorage?.removeItem(CONNECTION_STORAGE_KEY);
  } catch {
    // The in-memory connection still works if storage is unavailable.
  }
}

export function clearConnection(): void {
  if (!canUseLocalStorage()) return;
  try {
    window.localStorage.removeItem(CONNECTION_STORAGE_KEY);
    window.sessionStorage?.removeItem(CONNECTION_STORAGE_KEY);
  } catch {
    // Nothing else persists the key.
  }
}

function migrateConnectionFromSessionStorage(): void {
  try {
    if (window.localStorage.getItem(CONNECTION_STORAGE_KEY)) return;
    const legacy = window.sessionStorage?.getItem(CONNECTION_STORAGE_KEY);
    if (!legacy) return;
    window.localStorage.setItem(CONNECTION_STORAGE_KEY, legacy);
    window.sessionStorage.removeItem(CONNECTION_STORAGE_KEY);
  } catch {
    // Ignore migration failures; user can reconnect.
  }
}

export function isConnectionReady(connection: AIConnection): boolean {
  return Boolean(
    connection.apiKey.trim() &&
    connection.baseURL.trim() &&
    connection.modelId.trim(),
  );
}

export function validateConnection(connection: AIConnection): string | null {
  if (!connection.apiKey.trim()) return "请输入 API Key。";
  if (!connection.modelId.trim()) return "请输入或选择模型 ID。";
  if (connection.contextWindow != null) {
    if (
      !Number.isInteger(connection.contextWindow) ||
      connection.contextWindow < 1_000 ||
      connection.contextWindow > 10_000_000
    ) {
      return "上下文大小应是 1000 到 10000000 之间的整数 tokens。";
    }
  }
  return validateBaseURL(connection.baseURL);
}

export async function fetchAvailableModels(
  connection: AIConnection,
  options: FetchAvailableModelsOptions = {},
): Promise<ModelCatalogEntry[]> {
  const apiKey = connection.apiKey.trim();
  if (!apiKey) throw new Error("请先输入 API Key，再获取模型列表。");

  const endpoint = getModelsEndpoint(connection);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  let response: Response;

  try {
    response = await fetchImpl(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new Error("无法获取模型列表，请检查网络、Base URL 与 CORS 设置。");
  }

  if (!response.ok) throw createModelDirectoryHTTPError(response.status);

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error("模型服务返回的目录不是有效 JSON，请手动输入模型 ID。");
  }

  return normalizeModelDirectory(body);
}

/** @deprecated Prefer normalizeModelCatalog; kept as a thin alias for callers. */
export function normalizeModelDirectory(body: unknown): ModelCatalogEntry[] {
  return normalizeModelCatalog(body);
}

function getModelsEndpoint(connection: AIConnection): string {
  const baseURL = connection.baseURL.trim();
  const validationError = validateBaseURL(baseURL);
  if (validationError) throw new Error(validationError);

  try {
    const url = new URL(baseURL);
    url.pathname = `${url.pathname.replace(/\/+$/, "")}/models`;
    return url.toString();
  } catch {
    throw new Error("Base URL 格式不正确，无法获取模型列表。");
  }
}

function createModelDirectoryHTTPError(status: number): Error {
  if (status === 401) {
    return new Error("API Key 无效或无权读取模型列表。");
  }
  if (status === 403) {
    return new Error("当前凭据没有读取模型列表的权限。");
  }
  if (status === 404 || status === 405) {
    return new Error(
      "模型服务没有提供可读取的 /models 目录，请手动输入模型 ID。",
    );
  }
  if (status === 429) {
    return new Error("模型列表请求过于频繁，请稍后重试。");
  }
  return new Error(`获取模型列表失败（HTTP ${status}）。`);
}

export function createLanguageModel(connection: AIConnection): LanguageModel {
  const validationError = validateConnection(connection);
  if (validationError) throw new Error(validationError);

  const contextWindow =
    connection.contextWindow ?? lookupKnownContextWindow(connection.modelId);
  const pruneMiddleware = createContextPruneMiddleware({
    contextWindow,
  }) as LanguageModelMiddleware;

  if (connection.kind === "openai-responses") {
    const model = createOpenAI({
      apiKey: connection.apiKey.trim(),
      baseURL: connection.baseURL.trim().replace(/\/+$/, ""),
    }).responses(connection.modelId.trim());
    return wrapLanguageModel({
      model,
      middleware: pruneMiddleware,
    });
  }

  const provider = createOpenAICompatible({
    name: "skinpilot-custom",
    apiKey: connection.apiKey.trim(),
    baseURL: connection.baseURL.trim().replace(/\/+$/, ""),
  });
  return wrapLanguageModel({
    model: provider.languageModel(connection.modelId.trim()),
    middleware: [pruneMiddleware, customVisionToolResultMiddleware],
  });
}

type MiddlewareParams = Parameters<
  NonNullable<LanguageModelMiddleware["transformParams"]>
>[0]["params"];
type ProviderPrompt = MiddlewareParams["prompt"];
type ProviderMessage = ProviderPrompt[number];
type ToolMessage = Extract<ProviderMessage, { role: "tool" }>;
type ToolResultPart = Extract<
  ToolMessage["content"][number],
  { type: "tool-result" }
>;
type ContentToolOutput = Extract<ToolResultPart["output"], { type: "content" }>;
type ToolOutputFile = Extract<
  ContentToolOutput["value"][number],
  { type: "file" }
>;
type UserMessage = Extract<ProviderMessage, { role: "user" }>;
type UserFilePart = Extract<UserMessage["content"][number], { type: "file" }>;

/**
 * OpenAI-compatible chat APIs cannot represent an image directly in a tool
 * result. Promote inspectSkin's PNG into the next user message so the provider
 * serializes it as a real image_url content part instead of JSON text.
 */
export function promoteInspectionImagesForOpenAICompatible(
  prompt: ProviderPrompt,
): ProviderPrompt {
  const transformed: ProviderPrompt = [];
  let pendingImages: UserFilePart[] = [];

  for (let index = 0; index < prompt.length; index += 1) {
    const message = prompt[index];
    if (message.role !== "tool") {
      transformed.push(message);
      continue;
    }

    const content = message.content.map((part) => {
      if (
        part.type !== "tool-result" ||
        part.toolName !== "inspectSkin" ||
        part.output.type !== "content"
      ) {
        return part;
      }

      const files = part.output.value.filter(
        (value): value is ToolOutputFile =>
          value.type === "file" && value.mediaType.startsWith("image/"),
      );
      pendingImages.push(
        ...files.map((file) => ({
          type: "file" as const,
          data: file.data,
          mediaType: file.mediaType,
          filename: file.filename,
          providerOptions: file.providerOptions,
        })),
      );
      const text = part.output.value
        .filter((value) => value.type === "text")
        .map((value) => value.text)
        .join("\n");
      return {
        ...part,
        output: {
          type: "text" as const,
          value: `${text || "皮肤检查完成。"}\n联系表已作为下一条视觉输入附加。`,
        },
      };
    });

    transformed.push({ ...message, content });
    if (prompt[index + 1]?.role !== "tool" && pendingImages.length > 0) {
      transformed.push({
        role: "user",
        content: [
          {
            type: "text",
            text: PROMOTED_INSPECTION_MESSAGE,
          },
          ...pendingImages,
        ],
      });
      pendingImages = [];
    }
  }

  return transformed;
}

const customVisionToolResultMiddleware: LanguageModelMiddleware = {
  specificationVersion: "v4",
  transformParams: async ({ params }) => ({
    ...params,
    prompt: promoteInspectionImagesForOpenAICompatible(params.prompt),
  }),
};

function normalizeAIConnection(value: unknown): AIConnection | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.apiKey !== "string" || typeof record.modelId !== "string") {
    return null;
  }

  if (record.kind === "openai-responses") {
    return {
      kind: "openai-responses",
      apiKey: record.apiKey,
      baseURL:
        typeof record.baseURL === "string" && record.baseURL.trim()
          ? record.baseURL
          : DEFAULT_OPENAI_BASE_URL,
      modelId: record.modelId,
      contextWindow: readStoredContextWindow(record.contextWindow),
      reasoningEnabled: readStoredReasoningEnabled(record.reasoningEnabled),
      reasoningEffort: readStoredReasoningEffort(record.reasoningEffort),
    };
  }
  if (record.kind === "custom" && typeof record.baseURL === "string") {
    return {
      kind: "custom",
      apiKey: record.apiKey,
      baseURL: record.baseURL,
      modelId: record.modelId,
      contextWindow: readStoredContextWindow(record.contextWindow),
      reasoningEnabled: readStoredReasoningEnabled(record.reasoningEnabled),
      reasoningEffort: readStoredReasoningEffort(record.reasoningEffort),
    };
  }
  return null;
}

/** Only the user-saved value — never invent a context window on load. */
function readStoredContextWindow(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value);
  }
  return undefined;
}

function readStoredReasoningEnabled(value: unknown): boolean {
  return typeof value === "boolean" ? value : true;
}

function readStoredReasoningEffort(value: unknown): AIReasoningEffort {
  return isAIReasoningEffort(value) ? value : "provider-default";
}

function isAIReasoningEffort(value: unknown): value is AIReasoningEffort {
  return (
    typeof value === "string" &&
    (AI_REASONING_EFFORTS as readonly string[]).includes(value)
  );
}

function validateBaseURL(baseURL: string): string | null {
  try {
    const url = new URL(baseURL);
    if (url.protocol !== "https:" && url.hostname !== "localhost") {
      return "远程端点应使用 HTTPS（localhost 除外）。";
    }
    if (url.search || url.hash) {
      return "Base URL 不能包含查询参数或片段。";
    }
    if (url.pathname.replace(/\/+$/, "").endsWith("/responses")) {
      return "Base URL 请填写 API 根路径，不要包含 /responses。";
    }
  } catch {
    return "Base URL 格式不正确。";
  }
  return null;
}

function isLegacyGatewayConnection(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  return (value as Record<string, unknown>).kind === "gateway";
}
