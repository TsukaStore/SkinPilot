/**
 * Model directory entries with optional context-window annotations.
 * Providers differ in field names; we normalize common shapes and fall back to
 * a small built-in table for well-known IDs.
 */

export type ModelCatalogEntry = {
  id: string;
  /** Context window in tokens when known. */
  contextWindow?: number;
};

/** Built-in hints when /models omits context metadata. */
const KNOWN_CONTEXT_WINDOWS: Record<string, number> = {
  "gpt-5.6-terra": 400_000,
  "gpt-5.6-sol": 400_000,
  "gpt-5.6-luna": 400_000,
  "gpt-5.2": 400_000,
  "gpt-5.10": 400_000,
  "gpt-4.1": 1_047_576,
  "gpt-4.1-mini": 1_047_576,
  "gpt-4o": 128_000,
  "gpt-4o-mini": 128_000,
  o3: 200_000,
  "o4-mini": 200_000,
  "claude-opus-4": 200_000,
  "claude-sonnet-4": 200_000,
  "claude-3-5-sonnet": 200_000,
  "claude-3-7-sonnet": 200_000,
  "gemini-2.5-pro": 1_048_576,
  "gemini-2.5-flash": 1_048_576,
  "gemini-2.0-flash": 1_048_576,
  "grok-4": 256_000,
  "grok-4.5": 256_000,
  "grok-3": 131_072,
  "deepseek-chat": 128_000,
  "deepseek-reasoner": 128_000,
};

export const MIN_CONTEXT_WINDOW_TOKENS = 1_000;
export const MAX_CONTEXT_WINDOW_TOKENS = 10_000_000;

export function formatContextWindow(tokens?: number): string | null {
  if (tokens == null || !Number.isFinite(tokens) || tokens <= 0) return null;
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000;
    const text =
      Number.isInteger(millions) || millions >= 10
        ? String(Math.round(millions))
        : millions.toFixed(1).replace(/\.0$/, "");
    return `${text}M`;
  }
  if (tokens >= 1000) {
    return `${Math.round(tokens / 1000)}K`;
  }
  return String(Math.round(tokens));
}

/** Plain token count for the settings input field. */
export function formatContextWindowInput(tokens?: number): string {
  if (tokens == null || !Number.isFinite(tokens) || tokens <= 0) return "";
  return String(Math.round(tokens));
}

/**
 * Parse a user-entered context window.
 * Accepts empty, bare integers, and suffixes like 128k / 1.5M.
 */
export function parseContextWindowInput(
  raw: string,
): { ok: true; value: number | undefined } | { ok: false; message: string } {
  const trimmed = raw.trim().replace(/,/g, "");
  if (!trimmed) return { ok: true, value: undefined };

  const match = /^(\d+(?:\.\d+)?)\s*([kKmM])?$/.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      message: "上下文大小格式不正确，请填写 token 数，例如 128000 或 128k。",
    };
  }

  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, message: "上下文大小必须是正数。" };
  }

  const suffix = match[2]?.toLowerCase();
  let tokens = amount;
  if (suffix === "k") tokens = amount * 1_000;
  if (suffix === "m") tokens = amount * 1_000_000;
  tokens = Math.round(tokens);

  if (
    tokens < MIN_CONTEXT_WINDOW_TOKENS ||
    tokens > MAX_CONTEXT_WINDOW_TOKENS
  ) {
    return {
      ok: false,
      message: `上下文大小应在 ${MIN_CONTEXT_WINDOW_TOKENS.toLocaleString("en-US")} 到 ${MAX_CONTEXT_WINDOW_TOKENS.toLocaleString("en-US")} tokens 之间。`,
    };
  }

  return { ok: true, value: tokens };
}

export function formatModelCatalogLabel(entry: ModelCatalogEntry): string {
  const context = formatContextWindow(entry.contextWindow);
  return context ? `${entry.id} · ${context}` : entry.id;
}

export function lookupKnownContextWindow(modelId: string): number | undefined {
  const id = modelId.trim();
  if (!id) return undefined;
  if (KNOWN_CONTEXT_WINDOWS[id] != null) return KNOWN_CONTEXT_WINDOWS[id];

  const lower = id.toLowerCase();
  for (const [known, tokens] of Object.entries(KNOWN_CONTEXT_WINDOWS)) {
    if (lower === known.toLowerCase()) return tokens;
    // Prefix match for dated / provider-prefixed ids: "openai/gpt-4o-2024..."
    if (
      lower.endsWith(`/${known.toLowerCase()}`) ||
      lower.startsWith(`${known.toLowerCase()}-`)
    ) {
      return tokens;
    }
  }
  return undefined;
}

function readPositiveInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value);
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed);
  }
  return undefined;
}

function extractContextWindow(entry: JsonRecord): number | undefined {
  const directKeys = [
    "context_window",
    "contextWindow",
    "context_length",
    "contextLength",
    "max_model_len",
    "maxModelLen",
    "max_input_tokens",
    "maxInputTokens",
    "max_tokens",
    "maxTokens",
  ] as const;

  for (const key of directKeys) {
    const value = readPositiveInt(entry[key]);
    // max_tokens is often completion budget; only accept large values as window.
    if (key === "max_tokens" || key === "maxTokens") {
      if (value != null && value >= 8_000) return value;
      continue;
    }
    if (value != null) return value;
  }

  if (isRecord(entry.meta)) {
    for (const key of directKeys) {
      const value = readPositiveInt(entry.meta[key]);
      if (value != null) return value;
    }
  }

  if (isRecord(entry.architecture)) {
    const value =
      readPositiveInt(entry.architecture.context_length) ??
      readPositiveInt(entry.architecture.contextLength);
    if (value != null) return value;
  }

  if (isRecord(entry.top_provider)) {
    const value =
      readPositiveInt(entry.top_provider.context_length) ??
      readPositiveInt(entry.top_provider.contextLength);
    if (value != null) return value;
  }

  return undefined;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeModelCatalog(body: unknown): ModelCatalogEntry[] {
  let entries: unknown[] | null = null;

  if (Array.isArray(body)) {
    entries = body;
  } else if (isRecord(body)) {
    if (Array.isArray(body.data)) entries = body.data;
    else if (Array.isArray(body.models)) entries = body.models;
  }

  if (!entries) {
    throw new Error("模型服务返回了无法识别的目录格式，请手动输入模型 ID。");
  }

  const catalog = new Map<string, ModelCatalogEntry>();

  for (const entry of entries) {
    if (typeof entry === "string") {
      const id = entry.trim();
      if (!id) continue;
      catalog.set(id, {
        id,
        contextWindow: lookupKnownContextWindow(id),
      });
      continue;
    }
    if (!isRecord(entry)) continue;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!id) continue;
    const contextWindow =
      extractContextWindow(entry) ?? lookupKnownContextWindow(id);
    const previous = catalog.get(id);
    catalog.set(id, {
      id,
      contextWindow: contextWindow ?? previous?.contextWindow,
    });
  }

  return [...catalog.values()].sort((left, right) =>
    left.id.localeCompare(right.id, "en", {
      numeric: true,
      sensitivity: "base",
    }),
  );
}

export function resolveModelContextWindow(
  modelId: string,
  catalog: readonly ModelCatalogEntry[] = [],
): number | undefined {
  const id = modelId.trim();
  if (!id) return undefined;
  const fromCatalog = catalog.find((entry) => entry.id === id)?.contextWindow;
  return fromCatalog ?? lookupKnownContextWindow(id);
}
