import { describe, expect, it, vi } from "vite-plus/test";
import { MockLanguageModelV4 } from "ai/test";
import { createSkinAgent, repairSkinToolCall } from "./agent";
import type { SkinModel } from "../skin/types";
import type { CaptureResult } from "./previewBridge";
import type { SkinAgentRuntime } from "./runtime";
import { createSkinTools } from "./tools";
import { AITransactionController } from "./transaction";

function createRuntime(): SkinAgentRuntime {
  return {
    getRevision: vi.fn(() => 7),
    getModelType: vi.fn<() => SkinModel>(() => "classic"),
    getSkinSize: vi.fn(() => 64 as const),
    getPixels: vi.fn(() => new Uint8ClampedArray(64 * 64 * 4)),
    beginTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    undoTransaction: vi.fn(),
    applyOperations: vi.fn(async () => ({
      affectedPixels: 12,
      revision: 8,
    })),
    setModelType: vi.fn(),
    captureContactSheet: vi.fn<() => Promise<CaptureResult>>(async () => ({
      base64: "iVBORw0KGgo=",
      mediaType: "image/png" as const,
      width: 960,
      height: 320,
    })),
    setPreview: vi.fn(),
  };
}

const executionOptions = {
  toolCallId: "tool-1",
  messages: [],
  context: {},
};

describe("SkinPilot AI 工具循环基础", () => {
  it("使用 mock 模型完成检查、绘制、复查和总结", async () => {
    const runtime = createRuntime();
    const model = new MockLanguageModelV4({
      doGenerate: [
        toolCallResult("inspect-1", "inspectSkin", {
          views: ["front", "right", "back", "left"],
          includeUV: true,
        }),
        toolCallResult("paint-1", "applySkinOperations", {
          reason: "绘制蓝色袖口",
          operations: [
            {
              type: "rect",
              x: 40,
              y: 20,
              width: 3,
              height: 2,
              color: "#55AADDFF",
            },
          ],
        }),
        toolCallResult("inspect-2", "inspectSkin", {
          views: ["front", "right", "back", "left"],
          includeUV: false,
        }),
        textResult("已完成蓝色袖口，并从四个方向复查接缝。"),
      ],
    });
    const agent = createSkinAgent({
      connection: createTestConnection(),
      runtime,
      model,
    });

    const result = await agent.generate({ prompt: "帮我设计蓝色袖口" });

    expect(result.text).toContain("已完成蓝色袖口");
    expect(model.doGenerateCalls).toHaveLength(4);
    expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain(
      "image/png",
    );
    expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain(
      "iVBORw0KGgo=",
    );
    expect(runtime.captureContactSheet).toHaveBeenCalledTimes(2);
    expect(runtime.applyOperations).toHaveBeenCalledOnce();
  });

  it("不再施加固定步数上限，可持续完成超过 10 次工具调用", async () => {
    const runtime = createRuntime();
    const model = new MockLanguageModelV4({
      doGenerate: [
        ...Array.from({ length: 12 }, (_, index) =>
          toolCallResult(`inspect-${index}`, "inspectSkin", {
            views: ["front"],
            includeUV: false,
          }),
        ),
        textResult("检查完成。"),
      ],
    });
    const agent = createSkinAgent({
      connection: createTestConnection(),
      runtime,
      model,
    });

    const result = await agent.generate({ prompt: "持续检查" });

    expect(result.steps.length).toBeGreaterThan(10);
    expect(model.doGenerateCalls).toHaveLength(13);
    expect(runtime.captureContactSheet).toHaveBeenCalledTimes(12);
    expect(result.text).toContain("检查完成");
  });

  it("检查结果通过 toModelOutput 作为 PNG 文件返回", async () => {
    const runtime = createRuntime();
    const inspect = createSkinTools(runtime).inspectSkin;
    const output = await resolveNonStreaming(
      inspect.execute(
        {
          views: ["front", "right", "back", "left"],
          includeUV: true,
        },
        executionOptions,
      ),
    );
    const modelOutput = await inspect.toModelOutput?.({
      toolCallId: "tool-1",
      input: { views: ["front"], includeUV: true },
      output,
    });

    expect(runtime.captureContactSheet).toHaveBeenCalledOnce();
    expect(modelOutput).toMatchObject({
      type: "content",
      value: [
        { type: "text" },
        {
          type: "file",
          mediaType: "image/png",
          data: { type: "data", data: "iVBORw0KGgo=" },
        },
      ],
    });
  });

  it("按检查、绘制、复查顺序执行可注入工具", async () => {
    const runtime = createRuntime();
    const tools = createSkinTools(runtime);
    await tools.inspectSkin.execute(
      { views: ["front"], includeUV: false },
      executionOptions,
    );
    await tools.applySkinOperations.execute(
      {
        reason: "增加蓝色袖口",
        operations: [
          {
            type: "rect",
            x: 40,
            y: 20,
            width: 3,
            height: 2,
            color: "#55AADDFF",
            filled: true,
          },
        ],
      },
      executionOptions,
    );
    await tools.inspectSkin.execute(
      { views: ["front", "right"], includeUV: true },
      executionOptions,
    );

    expect(vi.mocked(runtime.captureContactSheet)).toHaveBeenCalledTimes(2);
    expect(runtime.applyOperations).toHaveBeenCalledOnce();
  });

  it("让 OpenAI-compatible 端点收到真实 image_url 而非图片 JSON", async () => {
    const urls: string[] = [];
    const bodies: Array<{
      input?: unknown;
      messages?: Array<{ role?: string; content?: unknown }>;
      reasoning_effort?: string;
    }> = [];
    const authorization: string[] = [];
    let requestIndex = 0;
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      urls.push(String(input));
      bodies.push(JSON.parse(String(init?.body)));
      authorization.push(new Headers(init?.headers).get("authorization") ?? "");
      const first = requestIndex === 0;
      requestIndex += 1;
      return new Response(
        JSON.stringify({
          id: `response-${requestIndex}`,
          model: "vision-tools",
          choices: [
            {
              message: first
                ? {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "inspect-custom",
                        type: "function",
                        function: {
                          name: "inspectSkin",
                          arguments: JSON.stringify({
                            views: ["front", "right", "back", "left"],
                            includeUV: false,
                          }),
                        },
                      },
                    ],
                  }
                : {
                    role: "assistant",
                    content: "我已实际查看联系表。",
                  },
              finish_reason: first ? "tool_calls" : "stop",
            },
          ],
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetcher);

    try {
      const agent = createSkinAgent({
        connection: {
          kind: "custom",
          apiKey: "custom-secret",
          baseURL: "https://models.example/v1",
          modelId: "vision-tools",
          reasoningEnabled: true,
          reasoningEffort: "high",
        },
        runtime: createRuntime(),
      });
      const result = await agent.generate({ prompt: "检查当前皮肤" });
      expect(result.text).toContain("实际查看");
    } finally {
      vi.unstubAllGlobals();
    }

    const secondMessages = bodies[1]?.messages ?? [];
    const imageMessage = secondMessages.find(
      (message) =>
        message.role === "user" &&
        Array.isArray(message.content) &&
        message.content.some(
          (part) =>
            typeof part === "object" &&
            part !== null &&
            (part as { type?: string }).type === "image_url",
        ),
    );
    expect(JSON.stringify(imageMessage)).toContain(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    expect(urls).toEqual([
      "https://models.example/v1/chat/completions",
      "https://models.example/v1/chat/completions",
    ]);
    expect(bodies.every((body) => body.input === undefined)).toBe(true);
    expect(bodies.every((body) => body.reasoning_effort === "high")).toBe(true);
    expect(authorization).toEqual([
      "Bearer custom-secret",
      "Bearer custom-secret",
    ]);
    expect(JSON.stringify(bodies)).not.toContain("custom-secret");
  });

  it("通过 Responses API 发送工具图片并关闭服务端存储", async () => {
    const urls: string[] = [];
    const bodies: Array<{
      input?: Array<{
        call_id?: string;
        type?: string;
        output?: Array<{ type?: string; image_url?: string }>;
      }>;
      messages?: unknown;
      model?: string;
      parallel_tool_calls?: boolean;
      reasoning?: { effort?: string; summary?: string };
      store?: boolean;
    }> = [];
    const authorization: string[] = [];
    let requestIndex = 0;
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      urls.push(String(input));
      bodies.push(JSON.parse(String(init?.body)));
      authorization.push(new Headers(init?.headers).get("authorization") ?? "");
      const first = requestIndex === 0;
      requestIndex += 1;
      return new Response(
        JSON.stringify(
          first
            ? responsesToolCall("inspect-responses", "inspectSkin", {
                views: ["front", "right", "back", "left"],
                includeUV: false,
              })
            : responsesText("我已通过 Responses API 观察联系表。"),
        ),
        { headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetcher);

    try {
      const agent = createSkinAgent({
        connection: {
          kind: "openai-responses",
          apiKey: "openai-secret",
          baseURL: "https://responses.example/v1/",
          modelId: "gpt-5.6-terra",
          reasoningEnabled: true,
          reasoningEffort: "max",
        },
        runtime: createRuntime(),
      });
      const result = await agent.generate({ prompt: "检查当前皮肤" });
      expect(result.text).toContain("Responses API");
    } finally {
      vi.unstubAllGlobals();
    }

    expect(urls).toEqual([
      "https://responses.example/v1/responses",
      "https://responses.example/v1/responses",
    ]);
    expect(bodies).toHaveLength(2);
    expect(bodies.every((body) => body.store === false)).toBe(true);
    expect(bodies.every((body) => body.parallel_tool_calls === false)).toBe(
      true,
    );
    expect(bodies.every((body) => body.model === "gpt-5.6-terra")).toBe(true);
    expect(
      bodies.every(
        (body) =>
          body.reasoning?.effort === "max" && body.reasoning.summary === "auto",
      ),
    ).toBe(true);
    expect(bodies.every((body) => body.messages === undefined)).toBe(true);
    const inspectionOutput = bodies[1]?.input?.find(
      (item) => item.type === "function_call_output",
    );
    expect(inspectionOutput?.call_id).toBe("inspect-responses");
    expect(inspectionOutput?.output).toContainEqual(
      expect.objectContaining({
        type: "input_image",
        image_url: "data:image/png;base64,iVBORw0KGgo=",
      }),
    );
    expect(authorization).toEqual([
      "Bearer openai-secret",
      "Bearer openai-secret",
    ]);
    expect(JSON.stringify(bodies)).not.toContain("openai-secret");
  });

  it("关闭思考时让 Responses API 明确使用 none 且不请求摘要", async () => {
    let body: {
      reasoning?: { effort?: string; summary?: string };
    } = {};
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (_input, init) => {
        body = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify(responsesText("已按不思考模式完成。")),
          { headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    try {
      const agent = createSkinAgent({
        connection: {
          kind: "openai-responses",
          apiKey: "openai-secret",
          baseURL: "https://responses.example/v1",
          modelId: "gpt-5.6-terra",
          reasoningEnabled: false,
          reasoningEffort: "high",
        },
        runtime: createRuntime(),
      });
      await agent.generate({ prompt: "直接完成" });
    } finally {
      vi.unstubAllGlobals();
    }

    expect(body.reasoning).toEqual({ effort: "none" });
  });

  it("关闭思考时让兼容端点收到 reasoning_effort none", async () => {
    let body: { reasoning_effort?: string } = {};
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (_input, init) => {
        body = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            id: "response-no-reasoning",
            model: "vision-tools",
            choices: [
              {
                message: { role: "assistant", content: "已完成。" },
                finish_reason: "stop",
              },
            ],
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    try {
      const agent = createSkinAgent({
        connection: {
          kind: "custom",
          apiKey: "custom-secret",
          baseURL: "https://models.example/v1",
          modelId: "vision-tools",
          reasoningEnabled: false,
          reasoningEffort: "high",
        },
        runtime: createRuntime(),
      });
      await agent.generate({ prompt: "直接完成" });
    } finally {
      vi.unstubAllGlobals();
    }

    expect(body.reasoning_effort).toBe("none");
  });

  it("修正常见的旧参数别名", () => {
    const repaired = repairSkinToolCall({
      toolName: "applySkinOperations",
      input: JSON.stringify({
        operations: [
          {
            kind: "line",
            x0: 1,
            y0: 2,
            x1: 3,
            y1: 4,
            color: "#112233FF",
          },
        ],
      }),
    });
    expect(JSON.parse(repaired?.input ?? "{}")).toEqual({
      reason: "执行皮肤像素设计",
      operations: [
        {
          type: "line",
          x1: 1,
          y1: 2,
          x2: 3,
          y2: 4,
          color: "#112233FF",
        },
      ],
    });
  });

  it("停止或错误结束只提交一次整轮事务", () => {
    const runtime = createRuntime();
    const transaction = new AITransactionController(runtime);
    transaction.begin();
    transaction.finish();
    transaction.finish();
    expect(runtime.beginTransaction).toHaveBeenCalledOnce();
    expect(runtime.commitTransaction).toHaveBeenCalledOnce();
  });
});

async function resolveNonStreaming<T>(
  value: T | PromiseLike<T> | AsyncIterable<T>,
): Promise<T> {
  if (isAsyncIterable(value)) {
    throw new Error("工具不应返回流式输出");
  }
  return await value;
}

function isAsyncIterable<T>(value: unknown): value is AsyncIterable<T> {
  return (
    typeof value === "object" && value !== null && Symbol.asyncIterator in value
  );
}

function createTestConnection() {
  return {
    kind: "openai-responses" as const,
    apiKey: "mock-key",
    baseURL: "https://api.openai.com/v1",
    modelId: "gpt-5.6-terra",
  };
}

function toolCallResult(
  toolCallId: string,
  toolName: string,
  input: unknown,
): MockGenerateResult {
  return {
    content: [
      {
        type: "tool-call",
        toolCallId,
        toolName,
        input: JSON.stringify(input),
      },
    ],
    finishReason: { unified: "tool-calls", raw: "tool_calls" },
    usage: mockUsage(),
    warnings: [],
  };
}

function textResult(text: string): MockGenerateResult {
  return {
    content: [{ type: "text", text }],
    finishReason: { unified: "stop", raw: "stop" },
    usage: mockUsage(),
    warnings: [],
  };
}

function responsesToolCall(callId: string, name: string, input: unknown) {
  return {
    id: "resp-tool",
    created_at: 1_786_000_000,
    model: "gpt-5.6-terra",
    output: [
      {
        type: "function_call",
        id: "fc-inspect",
        call_id: callId,
        name,
        arguments: JSON.stringify(input),
      },
    ],
    usage: responsesUsage(),
  };
}

function responsesText(text: string) {
  return {
    id: "resp-text",
    created_at: 1_786_000_001,
    model: "gpt-5.6-terra",
    output: [
      {
        type: "message",
        role: "assistant",
        id: "msg-summary",
        content: [
          {
            type: "output_text",
            text,
            annotations: [],
          },
        ],
      },
    ],
    usage: responsesUsage(),
  };
}

function responsesUsage() {
  return {
    input_tokens: 12,
    input_tokens_details: { cached_tokens: 0 },
    output_tokens: 8,
    output_tokens_details: { reasoning_tokens: 0 },
  };
}

function mockUsage(): MockGenerateResult["usage"] {
  return {
    inputTokens: {
      total: 12,
      noCache: 12,
      cacheRead: 0,
      cacheWrite: 0,
    },
    outputTokens: { total: 8, text: 8, reasoning: 0 },
  };
}

type MockGenerateResult = Awaited<
  ReturnType<MockLanguageModelV4["doGenerate"]>
>;
