import { beforeEach, describe, expect, it } from "vite-plus/test";
import { buildChatHistoryDocument } from "../ai/chatHistory";
import { getPixel } from "../skin/document";
import { createBlankSkin, createSkinDocument } from "../skin/document";
import { applySkinOperations } from "../skin/operations";
import {
  resetChatSessionStoreForTests,
  useChatSessionStore,
} from "../store/chat-session-store";
import { resetSkinStoreForTests, useSkinStore } from "../store/skin-store";
import {
  applyProjectSnapshot,
  captureProjectBundle,
  parseProjectBundleJson,
  serializeProjectBundle,
} from "./projectBundle";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XhN3AAAAAElFTkSuQmCC";

describe("projectBundle", () => {
  beforeEach(() => {
    resetSkinStoreForTests(createBlankSkin("classic"));
    resetChatSessionStoreForTests();
  });

  it("round-trips skin, editor state, undo stacks, and chat", async () => {
    const painted = applySkinOperations(createBlankSkin("slim", 128), [
      { type: "pixel", x: 110, y: 112, color: "#112233FF" },
      {
        type: "rect",
        x: 20,
        y: 20,
        width: 4,
        height: 3,
        color: "#AABBCCDD",
      },
    ]).document;

    useSkinStore.setState({
      document: painted,
      selectedSurface: { part: "body", layer: "outer", face: "back" },
      editorMode: "uv",
      tool: "fill",
      color: "#FF00AAFF",
      recentColors: ["#FF00AAFF", "#000000FF"],
      brushSize: 4,
      activeLayer: "outer",
      showInner: false,
      showOuter: true,
      mirror: true,
      zoom: 3.5,
      pan: { x: 12, y: -4 },
      history: [
        {
          document: createBlankSkin("slim", 128),
          source: "manual",
          label: "before paint",
          rollbackOfChatSessionId: "history-session",
        },
      ],
      future: [
        {
          document: createSkinDocument(
            painted.pixels,
            "slim",
            painted.revision + 1,
          ),
          source: "ai",
          label: "future step",
          chatSessionId: "history-session",
        },
      ],
      isAiRunning: false,
      strokeBase: null,
      aiTransactionBase: null,
    });

    const firstChatId = useChatSessionStore.getState().activeSessionId;
    const workspaceGeneration =
      useChatSessionStore.getState().workspaceGeneration;
    useChatSessionStore
      .getState()
      .publishFromUi(firstChatId, workspaceGeneration, [
        {
          id: "u1",
          role: "user",
          parts: [
            {
              type: "file",
              mediaType: "image/png",
              filename: "sleeve-reference.png",
              url: VALID_PNG_DATA_URL,
            },
            { type: "text", text: "请画袖口", state: "done" },
          ],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [{ type: "text", text: "已完成", state: "done" }],
        },
      ]);
    const secondChatId = useChatSessionStore.getState().createSession();
    useChatSessionStore
      .getState()
      .publishFromUi(secondChatId, workspaceGeneration, [
        {
          id: "u2",
          role: "user",
          parts: [{ type: "text", text: "再设计帽子", state: "done" }],
        },
        {
          id: "a2",
          role: "assistant",
          parts: [
            {
              type: "tool-inspectSkin",
              toolCallId: "inspect-project",
              state: "output-available",
              output: {
                base64: "B".repeat(5_000),
                mediaType: "image/png",
              },
            },
          ],
        },
      ]);
    useChatSessionStore.getState().switchSession(firstChatId);

    const bundle = await captureProjectBundle({
      now: () => new Date("2026-07-23T12:00:00.000Z"),
    });
    expect(bundle.format).toBe("skinpilot-project");
    expect(bundle.version).toBe(2);
    expect(bundle.skin.model).toBe("slim");
    expect(bundle.skin.revision).toBe(painted.revision);
    expect(bundle.history.past).toHaveLength(1);
    expect(bundle.history.future).toHaveLength(1);
    expect(bundle.history.past[0]?.rollbackOfChatSessionId).toBe(
      "history-session",
    );
    expect(bundle.history.future[0]?.chatSessionId).toBe("history-session");
    expect(bundle.chat.sessions).toHaveLength(2);
    expect(bundle.chat.activeSessionId).toBe(firstChatId);
    const serializedBundle = serializeProjectBundle(bundle);
    expect(serializedBundle).not.toContain("sk-");
    expect(serializedBundle).toContain(VALID_PNG_DATA_URL);
    expect(serializedBundle).not.toContain("B".repeat(100));

    // Mutate live state, then restore.
    useSkinStore.getState().newBlank("classic");
    useChatSessionStore.getState().clear();
    expect(useSkinStore.getState().document.model).toBe("classic");
    expect(useChatSessionStore.getState().messages).toHaveLength(0);

    const snapshot = await parseProjectBundleJson(
      serializeProjectBundle(bundle),
    );
    applyProjectSnapshot(snapshot);

    const restored = useSkinStore.getState();
    expect(restored.document.model).toBe("slim");
    expect(restored.document.size).toBe(128);
    expect(restored.document.revision).toBe(painted.revision);
    expect(getPixel(restored.document, 110, 112)).toBe("#112233FF");
    expect(getPixel(restored.document, 21, 21)).toBe("#AABBCCDD");
    expect(restored.selectedSurface).toEqual({
      part: "body",
      layer: "outer",
      face: "back",
    });
    expect(restored.editorMode).toBe("uv");
    expect(restored.tool).toBe("fill");
    expect(restored.color).toBe("#FF00AAFF");
    expect(restored.recentColors).toEqual(["#FF00AAFF", "#000000FF"]);
    expect(restored.brushSize).toBe(4);
    expect(restored.activeLayer).toBe("outer");
    expect(restored.showInner).toBe(false);
    expect(restored.mirror).toBe(true);
    expect(restored.zoom).toBe(3.5);
    expect(restored.pan).toEqual({ x: 12, y: -4 });
    expect(restored.history).toHaveLength(1);
    expect(restored.history[0]?.label).toBe("before paint");
    expect(restored.history[0]?.document.model).toBe("slim");
    expect(restored.history[0]?.rollbackOfChatSessionId).toBe(
      "history-session",
    );
    expect(restored.future).toHaveLength(1);
    expect(restored.future[0]?.source).toBe("ai");
    expect(restored.future[0]?.chatSessionId).toBe("history-session");
    expect(useChatSessionStore.getState().sessions).toHaveLength(2);
    expect(useChatSessionStore.getState().activeSessionId).toBe(firstChatId);
    expect(useChatSessionStore.getState().messages).toEqual([
      {
        id: "u1",
        role: "user",
        parts: [
          {
            type: "file",
            mediaType: "image/png",
            filename: "sleeve-reference.png",
            url: VALID_PNG_DATA_URL,
          },
          { type: "text", text: "请画袖口", state: "done" },
        ],
      },
      {
        id: "a1",
        role: "assistant",
        parts: [{ type: "text", text: "已完成", state: "done" }],
      },
    ]);
  });

  it("migrates a v1 project chat into one titled session", async () => {
    const bundle = await captureProjectBundle({
      now: () => new Date("2026-07-23T12:00:00.000Z"),
    });
    const legacy = {
      ...bundle,
      version: 1,
      chat: buildChatHistoryDocument(
        [
          {
            id: "legacy-user",
            role: "user",
            parts: [{ type: "text", text: "旧版对话标题", state: "done" }],
          },
        ],
        { now: () => new Date("2026-07-23T12:00:00.000Z") },
      ),
    };

    const snapshot = await parseProjectBundleJson(JSON.stringify(legacy));
    expect(snapshot.chatSessions).toHaveLength(1);
    expect(snapshot.chatSessions[0]).toMatchObject({
      id: "legacy-chat",
      title: "旧版对话标题",
    });
    expect(snapshot.chatMessages[0]?.id).toBe("legacy-user");
  });

  it("rejects chat timestamps outside the Date range", async () => {
    const bundle = await captureProjectBundle();
    bundle.chat.sessions[0]!.updatedAt = 8_640_000_000_000_000;

    await expect(
      parseProjectBundleJson(serializeProjectBundle(bundle)),
    ).rejects.toThrow(/时间无效/);
  });

  it("rejects invalid chat session metadata in history", async () => {
    const bundle = await captureProjectBundle();
    bundle.history.past.push({
      document: { ...bundle.skin },
      source: "ai",
      chatSessionId: "",
    });

    await expect(
      parseProjectBundleJson(serializeProjectBundle(bundle)),
    ).rejects.toThrow(/chatSessionId/);
  });

  it("rejects non-project JSON", async () => {
    await expect(
      parseProjectBundleJson(
        JSON.stringify({ format: "skinpilot-ai-chat", version: 1 }),
      ),
    ).rejects.toThrow(/项目文件/);
  });
});
