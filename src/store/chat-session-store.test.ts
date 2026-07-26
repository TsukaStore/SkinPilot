import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  DEFAULT_CHAT_SESSION_TITLE,
  deriveChatSessionTitle,
  MAX_CHAT_SESSION_TIMESTAMP,
  resetChatSessionStoreForTests,
  useChatSessionStore,
  type ChatSessionMessage,
  type ChatSessionRecord,
} from "./chat-session-store";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XhN3AAAAAElFTkSuQmCC";

function userMessage(id: string, text: string): ChatSessionMessage {
  return {
    id,
    role: "user",
    parts: [{ type: "text", text, state: "done" }],
  };
}

function publish(
  sessionId: string,
  messages: readonly ChatSessionMessage[],
): void {
  const state = useChatSessionStore.getState();
  state.publishFromUi(sessionId, state.workspaceGeneration, messages);
}

describe("chat session store", () => {
  beforeEach(() => {
    resetChatSessionStoreForTests();
    vi.restoreAllMocks();
  });

  it("derives a compact title from the first user message", () => {
    const title = deriveChatSessionTitle([
      {
        id: "assistant",
        role: "assistant",
        parts: [{ type: "text", text: "先检查", state: "done" }],
      },
      userMessage(
        "user",
        "  请把   外套改成蓝色，并检查所有接缝和透明像素是否正确，发现问题后继续修复  ",
      ),
    ]);
    expect(title).toHaveLength(28);
    expect(title).toMatch(/^请把 外套改成蓝色/);
    expect(title.endsWith("…")).toBe(true);
    expect(deriveChatSessionTitle([])).toBe(DEFAULT_CHAT_SESSION_TITLE);
    expect(
      deriveChatSessionTitle([
        {
          id: "image-only",
          role: "user",
          parts: [
            {
              type: "file",
              mediaType: "image/png",
              filename: "reference.png",
              url: VALID_PNG_DATA_URL,
            },
          ],
        },
      ]),
    ).toBe("图片 · reference.png");
  });

  it("archives, switches, and restores independent sessions", () => {
    const firstId = useChatSessionStore.getState().activeSessionId;
    publish(firstId, [userMessage("first", "第一套袖口")]);

    const secondId = useChatSessionStore.getState().createSession();
    publish(secondId, [userMessage("second", "第二套帽子")]);

    expect(useChatSessionStore.getState().sessions).toHaveLength(2);
    expect(useChatSessionStore.getState().messages[0]?.id).toBe("second");

    useChatSessionStore.getState().switchSession(firstId);
    expect(useChatSessionStore.getState().activeSessionId).toBe(firstId);
    expect(useChatSessionStore.getState().messages[0]?.id).toBe("first");
    expect(useChatSessionStore.getState().sessions[0]?.title).toBe(
      "第一套袖口",
    );
  });

  it("reuses an empty active session and imports without replacing history", () => {
    const initialId = useChatSessionStore.getState().activeSessionId;
    expect(useChatSessionStore.getState().createSession()).toBe(initialId);

    publish(initialId, [userMessage("first", "保留的旧会话")]);
    const importedId = useChatSessionStore
      .getState()
      .importSession([userMessage("imported", "导入的新会话")]);

    expect(importedId).not.toBe(initialId);
    expect(useChatSessionStore.getState().sessions).toHaveLength(2);
    expect(useChatSessionStore.getState().messages[0]?.id).toBe("imported");
  });

  it("deletes active and final sessions without leaving invalid state", () => {
    const firstId = useChatSessionStore.getState().activeSessionId;
    publish(firstId, [userMessage("first", "第一条")]);
    const secondId = useChatSessionStore.getState().createSession();

    useChatSessionStore.getState().deleteSession(secondId);
    expect(useChatSessionStore.getState().activeSessionId).toBe(firstId);
    expect(useChatSessionStore.getState().messages[0]?.id).toBe("first");

    useChatSessionStore.getState().deleteSession(firstId);
    expect(useChatSessionStore.getState().sessions).toHaveLength(1);
    expect(useChatSessionStore.getState().messages).toEqual([]);
    expect(useChatSessionStore.getState().activeSessionId).toBeTruthy();
  });

  it("ignores a stale writer after its session is deleted", () => {
    const firstId = useChatSessionStore.getState().activeSessionId;
    const workspaceGeneration =
      useChatSessionStore.getState().workspaceGeneration;
    publish(firstId, [userMessage("first", "旧会话")]);
    useChatSessionStore.getState().createSession();
    useChatSessionStore.getState().deleteSession(firstId);

    useChatSessionStore
      .getState()
      .publishFromUi(firstId, workspaceGeneration, [
        userMessage("late", "迟到的流式尾声"),
      ]);

    expect(useChatSessionStore.getState().sessions).toHaveLength(1);
    expect(useChatSessionStore.getState().messages).toEqual([]);
  });

  it("ignores a writer from a replaced workspace even when the id matches", () => {
    const firstState = useChatSessionStore.getState();
    const sharedId = firstState.activeSessionId;
    const staleGeneration = firstState.workspaceGeneration;
    const replacement: ChatSessionRecord = {
      id: sharedId,
      title: "另一个项目",
      createdAt: 1,
      updatedAt: 1,
      messages: [userMessage("replacement", "新项目会话")],
    };

    firstState.restoreWorkspace([replacement], sharedId);
    useChatSessionStore
      .getState()
      .publishFromUi(sharedId, staleGeneration, [
        userMessage("late", "旧项目迟到消息"),
      ]);

    expect(useChatSessionStore.getState().messages[0]?.id).toBe("replacement");
  });

  it("does not refresh updatedAt when publishing unchanged message parts", () => {
    const sessionId = useChatSessionStore.getState().activeSessionId;
    publish(sessionId, [userMessage("first", "保持时间")]);
    const before = useChatSessionStore.getState();
    const session = before.sessions[0]!;

    before.publishFromUi(
      sessionId,
      before.workspaceGeneration,
      session.messages,
    );

    expect(useChatSessionStore.getState()).toBe(before);
  });

  it("normalizes extreme imported timestamps before repeated updates", () => {
    const sessionId = "future-session";
    useChatSessionStore.getState().restoreWorkspace(
      [
        {
          id: sessionId,
          title: "未来会话",
          createdAt: MAX_CHAT_SESSION_TIMESTAMP,
          updatedAt: MAX_CHAT_SESSION_TIMESTAMP,
          messages: [],
        },
      ],
      sessionId,
    );

    publish(sessionId, [userMessage("first", "第一次更新")]);
    publish(sessionId, [userMessage("second", "第二次更新")]);

    const session = useChatSessionStore.getState().sessions[0]!;
    expect(session.createdAt).toBeLessThanOrEqual(session.updatedAt);
    expect(session.updatedAt).toBeLessThanOrEqual(MAX_CHAT_SESSION_TIMESTAMP);
    expect(() => new Date(session.updatedAt).toISOString()).not.toThrow();
  });
});
