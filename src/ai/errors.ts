export function describeAIError(error: unknown): string {
  const message = errorMessage(error);
  const normalized = errorDetails(error).toLowerCase();

  if (isFriendlyMessage(message)) return message;

  if (
    normalized.includes("api key") ||
    normalized.includes("unauthorized") ||
    normalized.includes("401") ||
    normalized.includes("authentication")
  ) {
    return "API Key 无效或没有访问该模型的权限，请检查连接设置。";
  }

  if (
    normalized.includes("cors") ||
    normalized.includes("failed to fetch") ||
    normalized.includes("networkerror") ||
    normalized.includes("network request failed")
  ) {
    return "浏览器无法连接模型服务。请检查网络，并确认自定义端点允许 CORS。";
  }

  if (
    hasAny(normalized, [
      "image",
      "image_url",
      "input_image",
      "vision",
      "visual",
      "multimodal",
    ]) &&
    hasAny(normalized, [
      "unsupported",
      "not support",
      "does not support",
      "doesn't support",
      "only support",
      "not capable",
      "not allowed",
      "not available",
      "only text",
      "text-only",
      "text only",
    ])
  ) {
    return "当前模型不支持视觉（图片）输入。SkinPilot 必须使用同时支持图片输入和函数工具调用的视觉模型，请在 AI 连接设置中切换模型。";
  }

  if (
    hasAny(normalized, [
      "tool",
      "tool call",
      "function call",
      "function_call",
      "function calling",
    ]) &&
    hasAny(normalized, [
      "unsupported",
      "not support",
      "does not support",
      "doesn't support",
      "not allowed",
      "not available",
      "disabled",
    ])
  ) {
    return "当前模型不支持函数工具调用，无法直接修改皮肤。SkinPilot 必须使用同时支持图片输入和函数工具调用的视觉模型，请在 AI 连接设置中切换模型。";
  }

  if (
    hasAny(normalized, [
      "reasoning effort",
      "reasoning_effort",
      "reasoning.effort",
      "thinking",
    ]) &&
    hasAny(normalized, [
      "unsupported",
      "not support",
      "does not support",
      "doesn't support",
      "invalid",
      "not allowed",
      "unknown",
    ])
  ) {
    return "当前模型或服务不支持所选思考设置，请在 AI 连接设置中改为“自动”、降低强度或关闭模型思考。";
  }

  if (
    normalized.includes("model") &&
    (normalized.includes("not found") || normalized.includes("404"))
  ) {
    return "模型不存在或当前 Key 无权使用，请重新选择模型。";
  }

  if (normalized.includes("429") || normalized.includes("rate limit")) {
    return "模型服务请求过于频繁或额度不足，请稍后再试。";
  }

  if (
    hasAny(normalized, [
      "context length",
      "context_length",
      "maximum context",
      "max context",
      "too many tokens",
      "token limit",
      "context window",
      "prompt is too long",
      "request too large",
    ])
  ) {
    return "对话上下文过长。可点击「新对话」清空历史（皮肤保留），或换更大上下文窗口的模型；助手也会自动省略旧检查图。";
  }

  if (normalized.includes("abort")) return "已停止本轮 AI 设计。";

  if (!message || message === "An error occurred.") {
    return "AI 请求失败，模型服务没有提供具体原因。请确认模型支持视觉（图片）输入和函数工具调用后重试。";
  }

  return `AI 请求失败：${message}`;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }
  return error == null ? "" : String(error);
}

function errorDetails(error: unknown): string {
  const details = [errorMessage(error)];
  if (typeof error !== "object" || error === null) return details.join("\n");

  const record = error as { cause?: unknown; responseBody?: unknown };
  appendDetail(details, record.responseBody);
  if (record.cause !== error) {
    appendDetail(details, record.cause);
    if (typeof record.cause === "object" && record.cause !== null) {
      appendDetail(
        details,
        (record.cause as { responseBody?: unknown }).responseBody,
      );
    }
  }
  return details.join("\n");
}

function appendDetail(details: string[], value: unknown): void {
  if (typeof value === "string") {
    details.push(value);
  } else if (value instanceof Error) {
    details.push(value.message);
  }
}

function hasAny(value: string, candidates: readonly string[]): boolean {
  return candidates.some((candidate) => value.includes(candidate));
}

function isFriendlyMessage(message: string): boolean {
  return [
    "API Key 无效",
    "浏览器无法连接模型服务",
    "当前模型不支持",
    "当前模型或服务不支持",
    "模型不存在",
    "模型服务请求过于频繁",
    "已停止本轮 AI 设计",
    "AI 请求失败",
  ].some((prefix) => message.startsWith(prefix));
}
