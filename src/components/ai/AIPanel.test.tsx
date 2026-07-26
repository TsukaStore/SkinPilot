import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  buildChatHistoryDocument,
  serializeChatHistory,
} from "../../ai/chatHistory";
import type { SkinModel } from "../../skin/types";
import { createBlankSkin, getPixel } from "../../skin/document";
import type { CaptureResult } from "../../ai/previewBridge";
import type { SkinAgentRuntime } from "../../ai/runtime";
import {
  resetChatSessionStoreForTests,
  useChatSessionStore,
} from "../../store/chat-session-store";
import { resetSkinStoreForTests, useSkinStore } from "../../store/skin-store";
import { AIPanel } from "./AIPanel";

function seedConnectedSession() {
  window.localStorage.setItem(
    "skinpilot.ai.connection.v1",
    JSON.stringify({
      kind: "openai-responses",
      apiKey: "sk-chat-history",
      baseURL: "https://api.openai.com/v1",
      modelId: "gpt-5.6-terra",
      contextWindow: 200_000,
    }),
  );
}

const REFERENCE_IMAGE_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XhN3AAAAAElFTkSuQmCC";

describe("AI 面板连接设置", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetChatSessionStoreForTests();
    resetSkinStoreForTests(createBlankSkin());
  });

  afterEach(() => vi.unstubAllGlobals());

  it("可导入对话历史并显示文本消息", async () => {
    seedConnectedSession();
    const originalChatState = useChatSessionStore.getState();
    const originalSessionId = originalChatState.activeSessionId;
    originalChatState.publishFromUi(
      originalSessionId,
      originalChatState.workspaceGeneration,
      [
        {
          id: "u-original",
          role: "user",
          parts: [{ type: "text", text: "原来的会话", state: "done" }],
        },
      ],
    );
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);

    const history = buildChatHistoryDocument(
      [
        {
          id: "u-import",
          role: "user",
          parts: [
            {
              type: "file",
              mediaType: "image/png",
              filename: "reference.png",
              url: REFERENCE_IMAGE_DATA_URL,
            },
            { type: "text", text: "导入的用户消息", state: "done" },
          ],
        },
        {
          id: "a-import",
          role: "assistant",
          parts: [
            {
              type: "reasoning",
              text: "先比较配色，再检查接缝",
              state: "done",
            },
            { type: "text", text: "导入的助手回复", state: "done" },
          ],
        },
      ],
      { imagePolicy: "user" },
    );
    const file = new File([serializeChatHistory(history)], "chat.json", {
      type: "application/json",
    });
    await user.upload(screen.getByLabelText("导入对话历史 JSON"), file);

    expect(await screen.findByText("导入的用户消息")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "对话图片：reference.png" }),
    ).toBeInTheDocument();
    expect(screen.getByText("导入的助手回复")).toBeInTheDocument();
    const reasoningToggle = screen.getByRole("button", {
      name: /模型思考摘要/,
    });
    expect(reasoningToggle).toHaveAttribute("aria-expanded", "false");
    await user.click(reasoningToggle);
    expect(screen.getByText("先比较配色，再检查接缝")).toBeVisible();
    expect(screen.getByText(/已导入对话历史/)).toBeInTheDocument();
    expect(useChatSessionStore.getState().sessions).toHaveLength(2);
    expect(
      useChatSessionStore
        .getState()
        .sessions.some((session) =>
          session.messages.some((message) => message.id === "u-original"),
        ),
    ).toBe(true);
  });

  it("可移除待发送图片，也可只发送图片并写入会话历史", async () => {
    seedConnectedSession();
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
    const input = screen.getByLabelText("添加对话图片");
    const encoded = REFERENCE_IMAGE_DATA_URL.slice(
      REFERENCE_IMAGE_DATA_URL.indexOf(",") + 1,
    );
    const file = new File(
      [Uint8Array.from(window.atob(encoded), (value) => value.charCodeAt(0))],
      "reference.png",
      { type: "image/png" },
    );

    await user.upload(input, file);
    expect(
      await screen.findByRole("img", {
        name: "待发送图片：reference.png",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发送给 AI" })).toBeEnabled();

    await user.click(
      screen.getByRole("button", { name: "移除图片：reference.png" }),
    );
    expect(
      screen.queryByRole("img", { name: "待发送图片：reference.png" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发送给 AI" })).toBeDisabled();

    await user.upload(input, file);
    await user.click(screen.getByRole("button", { name: "发送给 AI" }));

    expect(
      await screen.findByRole("img", { name: "对话图片：reference.png" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        useChatSessionStore.getState().messages[0]?.parts[0],
      ).toMatchObject({
        type: "file",
        mediaType: "image/png",
        filename: "reference.png",
      }),
    );
  });

  it("项目在文件读取期间切换时会取消旧项目的对话导入", async () => {
    seedConnectedSession();
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);
    const sessionId = useChatSessionStore.getState().activeSessionId;
    let resolveText!: (value: string) => void;
    const pendingText = new Promise<string>((resolve) => {
      resolveText = resolve;
    });
    const text = vi.fn(() => pendingText);
    const file = new File(["pending"], "pending-chat.json", {
      type: "application/json",
    });
    Object.defineProperty(file, "text", { value: text });

    await user.upload(screen.getByLabelText("导入对话历史 JSON"), file);
    expect(text).toHaveBeenCalledOnce();

    useChatSessionStore.getState().restoreWorkspace(
      [
        {
          id: sessionId,
          title: "新项目会话",
          createdAt: 1,
          updatedAt: 1,
          messages: [
            {
              id: "new-workspace",
              role: "user",
              parts: [
                { type: "text", text: "来自新项目的消息", state: "done" },
              ],
            },
          ],
        },
      ],
      sessionId,
    );
    resolveText(
      serializeChatHistory(
        buildChatHistoryDocument([
          {
            id: "stale-import",
            role: "user",
            parts: [{ type: "text", text: "不应导入的新消息", state: "done" }],
          },
        ]),
      ),
    );
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));

    expect(await screen.findByText("来自新项目的消息")).toBeInTheDocument();
    expect(screen.queryByText("不应导入的新消息")).not.toBeInTheDocument();
    expect(useChatSessionStore.getState().sessions).toHaveLength(1);
  });

  it("可从会话历史中新建、切换并确认删除", async () => {
    seedConnectedSession();
    const firstChatState = useChatSessionStore.getState();
    const firstSessionId = firstChatState.activeSessionId;
    firstChatState.publishFromUi(
      firstSessionId,
      firstChatState.workspaceGeneration,
      [
        {
          id: "u-history",
          role: "user",
          parts: [{ type: "text", text: "设计蓝色袖口", state: "done" }],
        },
        {
          id: "a-history",
          role: "assistant",
          parts: [{ type: "text", text: "已经完成袖口", state: "done" }],
        },
      ],
    );
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);

    expect(await screen.findByText("已经完成袖口")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "打开会话历史" }));
    let historyDrawer = screen.getByRole("complementary", {
      name: "会话历史",
    });
    expect(historyDrawer).toHaveTextContent("设计蓝色袖口");
    expect(
      screen.getByLabelText("AI 对话记录").closest("[inert]"),
    ).toHaveAttribute("aria-hidden", "true");

    await user.click(screen.getByRole("button", { name: "新建对话" }));
    expect(screen.getByText("让 AI 真正动手画")).toBeInTheDocument();
    expect(useChatSessionStore.getState().sessions).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "打开会话历史" }));
    historyDrawer = screen.getByRole("complementary", {
      name: "会话历史",
    });
    await user.click(
      within(historyDrawer).getByRole("button", {
        name: /^设计蓝色袖口/,
      }),
    );
    expect(await screen.findByText("已经完成袖口")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "打开会话历史" }));
    historyDrawer = screen.getByRole("complementary", {
      name: "会话历史",
    });
    await user.click(
      within(historyDrawer).getByRole("button", {
        name: "删除会话：设计蓝色袖口",
      }),
    );
    expect(within(historyDrawer).getByText("删除？")).toBeInTheDocument();
    expect(
      within(historyDrawer).getByRole("button", {
        name: "取消删除会话：设计蓝色袖口",
      }),
    ).toHaveFocus();
    await user.click(
      within(historyDrawer).getByRole("button", {
        name: "确认删除会话：设计蓝色袖口",
      }),
    );

    expect(
      within(historyDrawer).queryByRole("button", {
        name: /^设计蓝色袖口/,
      }),
    ).not.toBeInTheDocument();
    expect(useChatSessionStore.getState().sessions).toHaveLength(1);
  });

  it("可在会话历史中回退指定对话的皮肤修改", async () => {
    seedConnectedSession();
    const chatState = useChatSessionStore.getState();
    const sessionId = chatState.activeSessionId;
    chatState.publishFromUi(sessionId, chatState.workspaceGeneration, [
      {
        id: "u-rollback",
        role: "user",
        parts: [{ type: "text", text: "画红色护腕", state: "done" }],
      },
    ]);
    const skinState = useSkinStore.getState();
    skinState.beginAiTransaction();
    skinState.applyOperations(
      [{ type: "pixel", x: 8, y: 8, color: "#AA0000FF" }],
      "ai",
    );
    skinState.commitAiTransaction();

    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);
    await user.click(screen.getByRole("button", { name: "打开会话历史" }));
    const historyDrawer = screen.getByRole("complementary", {
      name: "会话历史",
    });

    expect(historyDrawer).toHaveTextContent("1 轮修改");
    await user.click(
      within(historyDrawer).getByRole("button", {
        name: "回退会话修改：画红色护腕",
      }),
    );
    expect(within(historyDrawer).getByText("回退 1 轮？")).toBeInTheDocument();
    expect(
      within(historyDrawer).getByRole("button", {
        name: "取消回退会话修改：画红色护腕",
      }),
    ).toHaveFocus();

    await user.click(
      within(historyDrawer).getByRole("button", {
        name: "确认回退会话修改：画红色护腕",
      }),
    );

    expect(getPixel(useSkinStore.getState().document, 8, 8)).toBe("#00000000");
    expect(within(historyDrawer).getByRole("status")).toHaveTextContent(
      "已回退「画红色护腕」的 1 轮修改，恢复了1 个像素。可用撤销恢复。",
    );
    expect(
      within(historyDrawer).getByRole("button", {
        name: "回退会话修改：画红色护腕",
      }),
    ).toBeDisabled();

    act(() => {
      useSkinStore.getState().undo();
    });
    expect(getPixel(useSkinStore.getState().document, 8, 8)).toBe("#AA0000FF");
    expect(
      within(historyDrawer).getByRole("button", {
        name: "回退会话修改：画红色护腕",
      }),
    ).toBeEnabled();
  });

  it("项目代次变化时即使会话 ID 相同也会重置本地聊天状态", async () => {
    seedConnectedSession();
    const user = userEvent.setup();
    render(<AIPanel runtime={createRuntime()} />);
    const input = screen.getByLabelText("告诉 AI 如何设计皮肤");
    await user.type(input, "旧项目未发送草稿");

    const sessionId = useChatSessionStore.getState().activeSessionId;
    useChatSessionStore.getState().restoreWorkspace(
      [
        {
          id: sessionId,
          title: "新项目会话",
          createdAt: 1,
          updatedAt: 1,
          messages: [
            {
              id: "new-workspace",
              role: "user",
              parts: [
                { type: "text", text: "来自新项目的消息", state: "done" },
              ],
            },
          ],
        },
      ],
      sessionId,
    );

    expect(await screen.findByText("来自新项目的消息")).toBeInTheDocument();
    expect(screen.getByLabelText("告诉 AI 如何设计皮肤")).toHaveValue("");
  });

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

  it("保存 Responses API 连接到 localStorage 并展示隐私边界", async () => {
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
    const contextInput = screen.getByLabelText("上下文大小（tokens）");
    await user.clear(contextInput);
    await user.type(contextInput, "200k");
    const reasoningSwitch = screen.getByRole("switch", {
      name: "启用模型思考",
    });
    const reasoningEffort = screen.getByLabelText("思考强度");
    expect(reasoningSwitch).toBeChecked();
    expect(reasoningEffort).toHaveValue("provider-default");
    expect(
      screen.queryByRole("option", { name: "最低" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "最高" })).toBeInTheDocument();
    await user.selectOptions(reasoningEffort, "max");
    await user.click(reasoningSwitch);
    expect(reasoningEffort).toBeDisabled();
    await user.click(reasoningSwitch);
    expect(reasoningEffort).toBeEnabled();
    expect(reasoningEffort).toHaveValue("max");
    await user.click(screen.getByRole("button", { name: "保存并连接" }));

    await waitFor(() =>
      expect(
        screen.getByText(/Responses API · gpt-5\.6-terra/),
      ).toBeInTheDocument(),
    );
    expect(window.localStorage.length).toBe(1);
    expect(window.localStorage.getItem("skinpilot.ai.connection.v1")).toBe(
      JSON.stringify({
        kind: "openai-responses",
        apiKey: "sk_test_session_only",
        baseURL: "https://api.openai.com/v1",
        modelId: "gpt-5.6-terra",
        contextWindow: 200_000,
        reasoningEnabled: true,
        reasoningEffort: "max",
      }),
    );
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
      await screen.findByText(/已获取 2 个模型（列表可参考上下文）/),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("option", { name: /gpt-vision-tools/ }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /gpt-vision-tools/ }));
    await user.click(screen.getByRole("button", { name: "保存并连接" }));

    expect(
      await screen.findByText(/Responses API · gpt-vision-tools/),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://responses.example/v1/models",
      expect.objectContaining({ method: "GET" }),
    );
    expect(window.localStorage.getItem("skinpilot.ai.connection.v1")).toBe(
      JSON.stringify({
        kind: "openai-responses",
        apiKey: "sk-list",
        baseURL: "https://responses.example/v1",
        modelId: "gpt-vision-tools",
        // Keeps the form's current context field when the catalog entry has none.
        contextWindow: 400_000,
        reasoningEnabled: true,
        reasoningEffort: "provider-default",
      }),
    );
  });

  it("当前模型 ID 不匹配目录时仍可展开完整列表", async () => {
    const fetchMock = vi.fn(async () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            object: "list",
            data: [{ id: "alpha-vision" }, { id: "beta-vision" }],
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
    await user.type(screen.getByLabelText("API Key"), "sk-expand");
    await user.click(screen.getByRole("button", { name: "获取模型列表" }));

    expect(
      await screen.findByText(/无匹配「gpt-5\.6-terra」，显示全部 2 个模型/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: /alpha-vision/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: /beta-vision/ }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "收起模型列表" }));
    expect(
      screen.queryByRole("option", { name: /alpha-vision/ }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "展开模型列表" }));
    expect(
      await screen.findByRole("option", { name: /beta-vision/ }),
    ).toBeInTheDocument();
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
      await screen.findByText(/Responses API · manual-vision-tools/),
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
    expect(window.localStorage.getItem("skinpilot.ai.connection.v1")).toBe(
      JSON.stringify({
        kind: "custom",
        apiKey: "custom-session-key",
        baseURL: "https://models.example/v1",
        modelId: "vision-tools",
        reasoningEnabled: true,
        reasoningEffort: "provider-default",
      }),
    );
  });

  it("清除会话密钥时同步清空仍打开的设置表单", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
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
    expect(window.localStorage.length).toBe(0);
  });

  it("把模型能力错误从流中保留并显示为中文操作提示", async () => {
    window.localStorage.setItem(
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
    getSkinSize: vi.fn(() => 64 as const),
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
