import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearConnection,
  createDefaultConnection,
  DEFAULT_OPENAI_BASE_URL,
  fetchAvailableModels,
  loadConnection,
  normalizeModelDirectory,
  promoteInspectionImagesForOpenAICompatible,
  saveConnection,
  validateConnection,
} from "./connection";
import { describeAIError } from "./errors";

describe("AI 连接会话存储", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("只在 sessionStorage 中恢复连接", () => {
    const connection = {
      kind: "custom" as const,
      apiKey: "secret-in-session",
      baseURL: "https://models.example/v1",
      modelId: "vision-tools",
    };
    saveConnection(connection);
    expect(loadConnection()).toEqual(connection);
    expect(window.localStorage.length).toBe(0);

    clearConnection();
    expect(loadConnection()).toEqual(createDefaultConnection());
  });

  it("移除旧 Gateway 会话且不复用其密钥", () => {
    window.sessionStorage.setItem(
      "skinpilot.ai.connection.v1",
      JSON.stringify({
        kind: "gateway",
        apiKey: "vck_must_not_reach_openai",
        modelId: "openai/gpt-5.6-terra",
      }),
    );

    expect(loadConnection()).toEqual(createDefaultConnection());
    expect(window.sessionStorage.length).toBe(0);
  });

  it("为旧 Responses 会话补上官方 Base URL 且保留凭据", () => {
    window.sessionStorage.setItem(
      "skinpilot.ai.connection.v1",
      JSON.stringify({
        kind: "openai-responses",
        apiKey: "sk-legacy-session",
        modelId: "gpt-5.6-terra",
      }),
    );

    expect(loadConnection()).toEqual({
      kind: "openai-responses",
      apiKey: "sk-legacy-session",
      baseURL: DEFAULT_OPENAI_BASE_URL,
      modelId: "gpt-5.6-terra",
    });
  });

  it("拒绝不安全的远程 HTTP 端点", () => {
    expect(
      validateConnection({
        kind: "custom",
        apiKey: "key",
        baseURL: "http://remote.example/v1",
        modelId: "model",
      }),
    ).toContain("HTTPS");
  });

  it("拒绝把完整 Responses 路径误填为 Base URL", () => {
    expect(
      validateConnection({
        kind: "openai-responses",
        apiKey: "key",
        baseURL: "https://responses.example/v1/responses",
        modelId: "model",
      }),
    ).toContain("不要包含 /responses");
  });

  it("从自定义 Responses Base URL 获取、去重并排序模型目录", async () => {
    const fetchImpl: typeof fetch = vi.fn(async () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            object: "list",
            data: [
              { id: "gpt-5.10" },
              { id: "gpt-5.2" },
              { id: "gpt-5.2" },
              { id: "  " },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    await expect(
      fetchAvailableModels(
        {
          kind: "openai-responses",
          apiKey: "sk-model-list",
          baseURL: "https://responses.example/v1/",
          modelId: "",
        },
        { fetchImpl },
      ),
    ).resolves.toEqual(["gpt-5.2", "gpt-5.10"]);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://responses.example/v1/models",
      expect.objectContaining({
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: "Bearer sk-model-list",
        },
      }),
    );
  });

  it("从自定义 Chat Completions Base URL 获取兼容模型目录", async () => {
    const fetchImpl: typeof fetch = vi.fn(async () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            models: ["vision-model", { id: "tool-model" }],
          }),
          { status: 200 },
        ),
      ),
    );

    await expect(
      fetchAvailableModels(
        {
          kind: "custom",
          apiKey: "custom-key",
          baseURL: "https://models.example/v1/",
          modelId: "",
        },
        { fetchImpl },
      ),
    ).resolves.toEqual(["tool-model", "vision-model"]);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://models.example/v1/models",
      expect.any(Object),
    );
  });

  it("模型目录不可用时返回可手动回退的错误且不回显响应正文", async () => {
    const fetchImpl: typeof fetch = vi.fn(async () =>
      Promise.resolve(new Response("secret provider details", { status: 404 })),
    );

    await expect(
      fetchAvailableModels(
        {
          kind: "custom",
          apiKey: "custom-key",
          baseURL: "https://models.example/v1",
          modelId: "manual-model",
        },
        { fetchImpl },
      ),
    ).rejects.toThrow("手动输入模型 ID");
    await expect(
      fetchAvailableModels(
        {
          kind: "openai-responses",
          apiKey: "",
          baseURL: DEFAULT_OPENAI_BASE_URL,
          modelId: "",
        },
        { fetchImpl },
      ),
    ).rejects.toThrow("API Key");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("拒绝无法识别的模型目录结构", () => {
    expect(() => normalizeModelDirectory({ items: [{ id: "model" }] })).toThrow(
      "无法识别",
    );
  });

  it("把自定义端点的检查联系表提升为真实用户图片输入", () => {
    const prompt = [
      {
        role: "assistant" as const,
        content: [
          {
            type: "tool-call" as const,
            toolCallId: "inspect-1",
            toolName: "inspectSkin",
            input: { views: ["front"] },
          },
        ],
      },
      {
        role: "tool" as const,
        content: [
          {
            type: "tool-result" as const,
            toolCallId: "inspect-1",
            toolName: "inspectSkin",
            output: {
              type: "content" as const,
              value: [
                { type: "text" as const, text: "皮肤检查完成" },
                {
                  type: "file" as const,
                  mediaType: "image/png",
                  filename: "inspection.png",
                  data: { type: "data" as const, data: "iVBORw0KGgo=" },
                },
              ],
            },
          },
        ],
      },
    ] satisfies Parameters<
      typeof promoteInspectionImagesForOpenAICompatible
    >[0];

    const transformed = promoteInspectionImagesForOpenAICompatible(prompt);
    expect(transformed).toHaveLength(3);
    expect(transformed[1]).toMatchObject({
      role: "tool",
      content: [{ output: { type: "text" } }],
    });
    expect(transformed[2]).toMatchObject({
      role: "user",
      content: [
        { type: "text" },
        {
          type: "file",
          mediaType: "image/png",
          data: { type: "data", data: "iVBORw0KGgo=" },
        },
      ],
    });
  });

  it("把常见连接错误转换为中文提示", () => {
    expect(describeAIError(new Error("401 Unauthorized API key"))).toContain(
      "API Key",
    );
    expect(describeAIError(new TypeError("Failed to fetch"))).toContain("CORS");
    expect(describeAIError(new Error("429 rate limit"))).toContain("频繁");
  });

  it("把视觉与工具能力错误转换为可操作提示", () => {
    expect(
      describeAIError(
        new Error(
          "Invalid content type: image_url is only supported by vision models",
        ),
      ),
    ).toContain("视觉模型");
    expect(
      describeAIError(
        new Error("This model does not support function calling"),
      ),
    ).toContain("函数工具调用");
  });

  it("从 API 响应正文识别能力错误但不回显正文", () => {
    const error = Object.assign(new Error("Bad Request"), {
      responseBody: JSON.stringify({
        error: { message: "This model does not support image input" },
        privateProviderDetail: "do-not-expose",
      }),
    });
    const description = describeAIError(error);

    expect(description).toContain("视觉模型");
    expect(description).not.toContain("do-not-expose");
    expect(describeAIError(new Error(description))).toBe(description);
  });
});
