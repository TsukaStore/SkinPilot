import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  clearConnection,
  createDefaultConnection,
  DEFAULT_OPENAI_BASE_URL,
  fetchAvailableModels,
  getReasoningEffortsForModel,
  loadConnection,
  normalizeModelDirectory,
  promoteInspectionImagesForOpenAICompatible,
  resolveReasoningSettings,
  saveConnection,
  validateConnection,
} from "./connection";
import { describeAIError } from "./errors";

describe("AI 连接本地存储", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("在 localStorage 中恢复连接", () => {
    const connection = {
      kind: "custom" as const,
      apiKey: "secret-in-local",
      baseURL: "https://models.example/v1",
      modelId: "vision-tools",
    };
    saveConnection(connection);
    expect(loadConnection()).toEqual({
      ...connection,
      reasoningEnabled: true,
      reasoningEffort: "provider-default",
    });
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.getItem("skinpilot.ai.connection.v1")).toContain(
      "secret-in-local",
    );

    clearConnection();
    expect(loadConnection()).toEqual(createDefaultConnection());
  });

  it("从旧 sessionStorage 迁移一次到 localStorage", () => {
    window.sessionStorage.setItem(
      "skinpilot.ai.connection.v1",
      JSON.stringify({
        kind: "openai-responses",
        apiKey: "sk-from-session",
        modelId: "gpt-5.6-terra",
        baseURL: DEFAULT_OPENAI_BASE_URL,
      }),
    );

    expect(loadConnection()).toEqual({
      kind: "openai-responses",
      apiKey: "sk-from-session",
      baseURL: DEFAULT_OPENAI_BASE_URL,
      modelId: "gpt-5.6-terra",
      reasoningEnabled: true,
      reasoningEffort: "provider-default",
    });
    expect(window.sessionStorage.getItem("skinpilot.ai.connection.v1")).toBe(
      null,
    );
    expect(window.localStorage.getItem("skinpilot.ai.connection.v1")).toContain(
      "sk-from-session",
    );
  });

  it("移除旧 Gateway 会话且不复用其密钥", () => {
    window.localStorage.setItem(
      "skinpilot.ai.connection.v1",
      JSON.stringify({
        kind: "gateway",
        apiKey: "vck_must_not_reach_openai",
        modelId: "openai/gpt-5.6-terra",
      }),
    );

    expect(loadConnection()).toEqual(createDefaultConnection());
    expect(window.localStorage.getItem("skinpilot.ai.connection.v1")).toBe(
      null,
    );
  });

  it("为旧 Responses 会话补上官方 Base URL 且保留凭据", () => {
    window.localStorage.setItem(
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
      reasoningEnabled: true,
      reasoningEffort: "provider-default",
    });
  });

  it("保存并恢复用户手动配置的上下文大小", () => {
    saveConnection({
      kind: "custom",
      apiKey: "k",
      baseURL: "https://models.example/v1",
      modelId: "my-model",
      contextWindow: 256_000,
    });
    expect(loadConnection()).toEqual({
      kind: "custom",
      apiKey: "k",
      baseURL: "https://models.example/v1",
      modelId: "my-model",
      contextWindow: 256_000,
      reasoningEnabled: true,
      reasoningEffort: "provider-default",
    });
  });

  it("保存思考开关与强度，并为旧连接使用模型默认值", () => {
    saveConnection({
      kind: "custom",
      apiKey: "k",
      baseURL: "https://models.example/v1",
      modelId: "reasoning-model",
      reasoningEnabled: false,
      reasoningEffort: "high",
    });

    expect(loadConnection()).toMatchObject({
      reasoningEnabled: false,
      reasoningEffort: "high",
    });
    expect(
      resolveReasoningSettings({
        kind: "custom",
        apiKey: "k",
        baseURL: "https://models.example/v1",
        modelId: "legacy-model",
      }),
    ).toEqual({
      enabled: true,
      effort: "provider-default",
    });
  });

  it("按已知模型适配思考强度档位", () => {
    expect(getReasoningEffortsForModel("gpt-5.6-terra")).toEqual([
      "provider-default",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ]);
    expect(getReasoningEffortsForModel("custom-reasoner")).toContain("minimal");
    expect(
      resolveReasoningSettings({
        kind: "openai-responses",
        apiKey: "k",
        baseURL: DEFAULT_OPENAI_BASE_URL,
        modelId: "gpt-5.6-terra",
        reasoningEffort: "minimal",
      }),
    ).toMatchObject({ effort: "low" });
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
    ).toContain("/responses");
  });

  it("从自定义 Responses Base URL 获取、去重并排序模型目录", async () => {
    const fetchImpl: typeof fetch = vi.fn(async () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            data: [{ id: "gpt-5.10" }, { id: "gpt-5.2" }, { id: "gpt-5.10" }],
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
    ).resolves.toEqual([
      expect.objectContaining({ id: "gpt-5.2" }),
      expect.objectContaining({ id: "gpt-5.10" }),
    ]);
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
    ).resolves.toEqual([
      expect.objectContaining({ id: "tool-model" }),
      expect.objectContaining({ id: "vision-model" }),
    ]);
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
            input: {},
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
                { type: "text" as const, text: "检查完成" },
                {
                  type: "file" as const,
                  mediaType: "image/png",
                  filename: "sheet.png",
                  data: { type: "data" as const, data: "iVBORw0KGgo=" },
                },
              ],
            },
          },
        ],
      },
    ];

    const promoted = promoteInspectionImagesForOpenAICompatible(prompt);
    expect(promoted.some((message) => message.role === "user")).toBe(true);
    expect(JSON.stringify(promoted)).toContain("image/png");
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
      describeAIError(new Error("This model does not support image input")),
    ).toContain("视觉");
    expect(
      describeAIError(
        new Error("This model does not support function calling"),
      ),
    ).toContain("工具");
    expect(
      describeAIError(
        new Error("Unsupported reasoning_effort value for this model"),
      ),
    ).toContain("思考设置");
  });

  it("从 API 响应正文识别能力错误但不回显正文", () => {
    const error = Object.assign(new Error("Bad Request"), {
      statusCode: 400,
      responseBody: JSON.stringify({
        error: { message: "This model does not support image input" },
      }),
    });
    const description = describeAIError(error);
    expect(description).toContain("视觉");
    expect(description).not.toContain("This model does not support");
    expect(describeAIError(new Error(description))).toBe(description);
  });
});
