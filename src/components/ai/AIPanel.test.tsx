import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SkinModel } from "../../skin/types";
import type { CaptureResult } from "../../ai/previewBridge";
import type { SkinAgentRuntime } from "../../ai/runtime";
import { AIPanel } from "./AIPanel";

describe("AI 面板连接设置", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  afterEach(() => vi.unstubAllGlobals());

  it("未连接时保持离线可编辑，不会自动弹设置", () => {
    render(<AIPanel runtime={createRuntime()} />);

    expect(screen.getByText("尚未连接模型服务")).toBeInTheDocument();
    expect(screen.getByText(/能看图并调用工具的视觉模型/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("未连接时也能退出设置并继续离线编辑", async () => {
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);
    await user.click(screen.getByRole("button", { name: "配置 AI 连接" }));
    await user.click(screen.getByRole("button", { name: "关闭设置" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("尚未连接模型服务")).toBeInTheDocument();
  });

  it("保存 Responses API 连接到 sessionStorage 并展示隐私边界", async () => {
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);

    await user.click(screen.getByRole("button", { name: "配置 AI 连接" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "多角度皮肤联系表会发送给你选择的模型服务",
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "必须选择同时支持视觉（图片）输入和函数工具调用的模型",
    );
    expect(
      screen.getByRole("button", { name: "Responses API" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "兼容 Chat Completions" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Gateway/)).not.toBeInTheDocument();
    const keyInput = screen.getByLabelText("API Key");
    await user.type(keyInput, "sk_test_session_only");
    await user.click(screen.getByRole("button", { name: "保存并连接" }));

    await waitFor(() =>
      expect(
        screen.getByText(/Responses API · gpt-5\.6-terra/),
      ).toBeInTheDocument(),
    );
    expect(window.sessionStorage.length).toBe(1);
    expect(window.sessionStorage.getItem("skinpilot.ai.connection.v1")).toBe(
      JSON.stringify({
        kind: "openai-responses",
        apiKey: "sk_test_session_only",
        baseURL: "https://api.openai.com/v1",
        modelId: "gpt-5.6-terra",
      }),
    );
    expect(window.localStorage.length).toBe(0);
  });

  it("按需获取模型列表并使用返回的模型连接", async () => {
    const fetchMock = vi.fn(async () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            object: "list",
            data: [{ id: "gpt-vision-tools" }, { id: "gpt-another" }],
          }),
          { status: 200 },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);

    await user.click(screen.getByRole("button", { name: "配置 AI 连接" }));
    await user.clear(screen.getByLabelText("Base URL"));
    await user.type(
      screen.getByLabelText("Base URL"),
      "https://responses.example/v1",
    );
    await user.type(screen.getByLabelText("API Key"), "sk-list");
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "获取模型列表" }));

    expect(
      await screen.findByText("已获取 2 个模型，可输入筛选或直接选择。"),
    ).toBeInTheDocument();
    const modelInput = screen.getByLabelText("模型 ID");
    await user.clear(modelInput);
    await user.type(modelInput, "gpt-vision-tools");
    await user.click(screen.getByRole("button", { name: "保存并连接" }));

    expect(
      await screen.findByText("Responses API · gpt-vision-tools"),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://responses.example/v1/models",
      expect.objectContaining({ method: "GET" }),
    );
    expect(window.sessionStorage.getItem("skinpilot.ai.connection.v1")).toBe(
      JSON.stringify({
        kind: "openai-responses",
        apiKey: "sk-list",
        baseURL: "https://responses.example/v1",
        modelId: "gpt-vision-tools",
      }),
    );
  });

  it("目录读取失败后仍能手动保存模型 ID", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.resolve(new Response(null, { status: 404 }))),
    );
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);

    await user.click(screen.getByRole("button", { name: "配置 AI 连接" }));
    await user.type(screen.getByLabelText("API Key"), "sk-list");
    await user.click(screen.getByRole("button", { name: "获取模型列表" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "手动输入模型 ID",
    );

    const modelInput = screen.getByLabelText("模型 ID");
    await user.clear(modelInput);
    await user.type(modelInput, "manual-vision-tools");
    await user.click(screen.getByRole("button", { name: "保存并连接" }));
    expect(
      await screen.findByText("Responses API · manual-vision-tools"),
    ).toBeInTheDocument();
  });

  it("仍可保存自定义 OpenAI-compatible 连接", async () => {
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);

    await user.click(screen.getByRole("button", { name: "配置 AI 连接" }));
    await user.click(
      screen.getByRole("button", { name: "兼容 Chat Completions" }),
    );
    await user.clear(screen.getByLabelText("Base URL"));
    await user.type(
      screen.getByLabelText("Base URL"),
      "https://models.example/v1",
    );
    await user.type(screen.getByLabelText("API Key"), "custom-session-key");
    await user.type(screen.getByLabelText("模型 ID"), "vision-tools");
    await user.click(screen.getByRole("button", { name: "保存并连接" }));

    expect(
      await screen.findByText("自定义 Chat Completions · vision-tools"),
    ).toBeInTheDocument();
    expect(window.sessionStorage.getItem("skinpilot.ai.connection.v1")).toBe(
      JSON.stringify({
        kind: "custom",
        apiKey: "custom-session-key",
        baseURL: "https://models.example/v1",
        modelId: "vision-tools",
      }),
    );
  });

  it("清除会话密钥时同步清空仍打开的设置表单", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(
      "skinpilot.ai.connection.v1",
      JSON.stringify({
        kind: "openai-responses",
        apiKey: "sk_existing",
        modelId: "gpt-5.6-terra",
      }),
    );
    render(<AIPanel runtime={createRuntime()} />);

    await user.click(screen.getByRole("button", { name: "打开 AI 连接设置" }));
    expect(screen.getByLabelText("API Key")).toHaveValue("sk_existing");
    expect(screen.getByLabelText("Base URL")).toHaveValue(
      "https://api.openai.com/v1",
    );
    await user.click(screen.getByRole("button", { name: "清除本会话密钥" }));

    expect(screen.getByLabelText("API Key")).toHaveValue("");
    expect(window.sessionStorage.length).toBe(0);
  });

  it("把模型能力错误从流中保留并显示为中文操作提示", async () => {
    window.sessionStorage.setItem(
      "skinpilot.ai.connection.v1",
      JSON.stringify({
        kind: "custom",
        apiKey: "custom-session-key",
        baseURL: "https://models.example/v1",
        modelId: "text-only-model",
      }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              error: { message: "This model does not support image input" },
            }),
            {
              headers: { "Content-Type": "application/json" },
              status: 400,
            },
          ),
        ),
      ),
    );
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);

    await user.type(
      screen.getByLabelText("告诉 AI 如何设计皮肤"),
      "检查当前皮肤",
    );
    await user.click(screen.getByRole("button", { name: "发送给 AI" }));

    expect(await screen.findByRole("status")).toHaveTextContent("视觉模型");
    expect(screen.queryByText("An error occurred.")).not.toBeInTheDocument();
  });
});

function createRuntime(): SkinAgentRuntime {
  return {
    getRevision: vi.fn(() => 1),
    getModelType: vi.fn<() => SkinModel>(() => "classic"),
    getPixels: vi.fn(() => new Uint8ClampedArray(64 * 64 * 4)),
    beginTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    undoTransaction: vi.fn(),
    applyOperations: vi.fn(async () => ({ affectedPixels: 0, revision: 1 })),
    setModelType: vi.fn(),
    captureContactSheet: vi.fn<() => Promise<CaptureResult>>(async () => ({
      base64: "iVBORw0KGgo=",
      mediaType: "image/png",
      width: 640,
      height: 320,
    })),
    setPreview: vi.fn(),
  };
}
