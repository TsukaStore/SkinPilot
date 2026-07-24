import { beforeEach, describe, expect, it } from "vite-plus/test";
import { createBlankSkin, getPixel } from "../skin/document";
import {
  resetChatSessionStoreForTests,
  useChatSessionStore,
} from "./chat-session-store";
import {
  resetSkinStoreForTests,
  summarizeChatSessionChanges,
  useSkinStore,
} from "./skin-store";

describe("skin store history", () => {
  beforeEach(() => {
    resetChatSessionStoreForTests();
    resetSkinStoreForTests(createBlankSkin());
  });

  it("groups every pointer stroke into one history item", () => {
    const store = useSkinStore.getState();
    store.beginStroke();
    store.applyOperations([{ type: "pixel", x: 1, y: 1, color: "#FFFFFFFF" }]);
    store.applyOperations([{ type: "pixel", x: 2, y: 1, color: "#FFFFFFFF" }]);
    expect(useSkinStore.getState().history).toHaveLength(0);
    expect(store.commitStroke()).toBe(true);
    expect(useSkinStore.getState().history).toHaveLength(1);
    expect(store.undo()).toBe(true);
    expect(getPixel(useSkinStore.getState().document, 1, 1)).toBe("#00000000");
    expect(store.redo()).toBe(true);
    expect(getPixel(useSkinStore.getState().document, 2, 1)).toBe("#FFFFFFFF");
  });

  it("groups a complete AI transaction and undoes it in one action", () => {
    const store = useSkinStore.getState();
    store.beginAiTransaction();
    expect(useSkinStore.getState().isAiRunning).toBe(true);
    store.applyOperations(
      [{ type: "pixel", x: 3, y: 3, color: "#FF0000FF" }],
      "ai",
    );
    store.applyOperations(
      [{ type: "rect", x: 4, y: 4, width: 2, height: 2, color: "#00FF00FF" }],
      "ai",
    );
    store.setModelType("slim", "ai");
    expect(useSkinStore.getState().history).toHaveLength(0);
    expect(store.commitAiTransaction()).toBe(true);
    expect(useSkinStore.getState().history).toHaveLength(1);
    expect(useSkinStore.getState().history[0].source).toBe("ai");
    expect(useSkinStore.getState().history[0].chatSessionId).toBe(
      useChatSessionStore.getState().activeSessionId,
    );
    expect(useSkinStore.getState().isAiRunning).toBe(false);
    expect(store.undoAiTransaction()).toBe(true);
    expect(useSkinStore.getState().document.model).toBe("classic");
    expect(getPixel(useSkinStore.getState().document, 3, 3)).toBe("#00000000");
  });

  it("rolls back an interrupted transaction without creating history", () => {
    const store = useSkinStore.getState();
    store.beginAiTransaction();
    store.applyOperations(
      [{ type: "pixel", x: 7, y: 7, color: "#FFFFFFFF" }],
      "ai",
    );
    expect(store.rollbackAiTransaction()).toBe(true);
    expect(useSkinStore.getState().history).toHaveLength(0);
    expect(getPixel(useSkinStore.getState().document, 7, 7)).toBe("#00000000");
  });

  it("blocks manual drawing while an AI transaction is open", () => {
    const store = useSkinStore.getState();
    store.beginAiTransaction();
    expect(() =>
      store.applyOperations(
        [{ type: "pixel", x: 0, y: 0, color: "#FFFFFFFF" }],
        "manual",
      ),
    ).toThrow(/AI 正在绘制/);
    store.rollbackAiTransaction();
  });

  it("blocks replacing the document while an AI transaction is open", () => {
    const store = useSkinStore.getState();
    store.beginAiTransaction();
    expect(() => store.newBlank("slim")).toThrow(/先停止/);
    expect(useSkinStore.getState().document.model).toBe("classic");
    store.rollbackAiTransaction();
  });

  it("retains at most 100 history snapshots", () => {
    const store = useSkinStore.getState();
    for (let index = 0; index < 110; index += 1) {
      store.applyOperations([
        {
          type: "pixel",
          x: index % 64,
          y: Math.floor(index / 64),
          color: index % 2 ? "#FFFFFFFF" : "#010101FF",
        },
      ]);
    }
    expect(useSkinStore.getState().history).toHaveLength(100);
  });

  it("rolls back one chat while preserving later manual and other-chat edits", () => {
    seedChatSessions("session-a");
    const store = useSkinStore.getState();

    store.beginAiTransaction();
    store.applyOperations(
      [
        { type: "pixel", x: 1, y: 1, color: "#AA0000FF" },
        { type: "pixel", x: 2, y: 2, color: "#AA0000FF" },
        { type: "pixel", x: 3, y: 3, color: "#AA0000FF" },
      ],
      "ai",
    );
    store.commitAiTransaction();

    useChatSessionStore.getState().switchSession("session-b");
    store.beginAiTransaction();
    store.applyOperations(
      [{ type: "pixel", x: 2, y: 2, color: "#0000AAFF" }],
      "ai",
    );
    store.commitAiTransaction();
    store.applyOperations([{ type: "pixel", x: 3, y: 3, color: "#00AA00FF" }]);

    const result = store.rollbackChatSessionChanges("session-a");

    expect(result).toEqual({
      affectedPixels: 1,
      modelChanged: false,
      transactionCount: 1,
    });
    expect(getPixel(useSkinStore.getState().document, 1, 1)).toBe("#00000000");
    expect(getPixel(useSkinStore.getState().document, 2, 2)).toBe("#0000AAFF");
    expect(getPixel(useSkinStore.getState().document, 3, 3)).toBe("#00AA00FF");
    const changeCounts = summarizeChatSessionChanges(
      useSkinStore.getState().history,
    );
    expect(changeCounts.get("session-a")).toBe(0);
    expect(changeCounts.get("session-b")).toBe(1);
    expect(useSkinStore.getState().history.at(-1)).toMatchObject({
      source: "system",
      rollbackOfChatSessionId: "session-a",
    });

    expect(store.undo()).toBe(true);
    expect(getPixel(useSkinStore.getState().document, 1, 1)).toBe("#AA0000FF");
    expect(
      summarizeChatSessionChanges(useSkinStore.getState().history).get(
        "session-a",
      ),
    ).toBe(1);

    expect(store.redo()).toBe(true);
    expect(getPixel(useSkinStore.getState().document, 1, 1)).toBe("#00000000");
    expect(
      summarizeChatSessionChanges(useSkinStore.getState().history).get(
        "session-a",
      ),
    ).toBe(0);
  });

  it("restores the intervening chat result when one chat edits the same state twice", () => {
    seedChatSessions("session-a");
    const store = useSkinStore.getState();

    store.beginAiTransaction();
    store.applyOperations(
      [{ type: "pixel", x: 4, y: 4, color: "#AA0000FF" }],
      "ai",
    );
    store.setModelType("slim", "ai");
    store.commitAiTransaction();

    useChatSessionStore.getState().switchSession("session-b");
    store.beginAiTransaction();
    store.applyOperations(
      [{ type: "pixel", x: 4, y: 4, color: "#0000AAFF" }],
      "ai",
    );
    store.setModelType("classic", "ai");
    store.commitAiTransaction();

    useChatSessionStore.getState().switchSession("session-a");
    store.beginAiTransaction();
    store.applyOperations(
      [{ type: "pixel", x: 4, y: 4, color: "#AA0000FF" }],
      "ai",
    );
    store.setModelType("slim", "ai");
    store.commitAiTransaction();

    const result = store.rollbackChatSessionChanges("session-a");

    expect(result).toEqual({
      affectedPixels: 1,
      modelChanged: true,
      transactionCount: 2,
    });
    expect(getPixel(useSkinStore.getState().document, 4, 4)).toBe("#0000AAFF");
    expect(useSkinStore.getState().document.model).toBe("classic");
  });

  it("composes rollbacks when a later chat had protected an earlier chat", () => {
    seedChatSessions("session-b");
    const store = useSkinStore.getState();

    store.beginAiTransaction();
    store.applyOperations(
      [{ type: "pixel", x: 5, y: 5, color: "#0000AAFF" }],
      "ai",
    );
    store.commitAiTransaction();

    useChatSessionStore.getState().switchSession("session-a");
    store.beginAiTransaction();
    store.applyOperations(
      [{ type: "pixel", x: 5, y: 5, color: "#AA0000FF" }],
      "ai",
    );
    store.commitAiTransaction();

    expect(store.rollbackChatSessionChanges("session-b")).toEqual({
      affectedPixels: 0,
      modelChanged: false,
      transactionCount: 1,
    });
    expect(getPixel(useSkinStore.getState().document, 5, 5)).toBe("#AA0000FF");

    expect(store.rollbackChatSessionChanges("session-a")).toEqual({
      affectedPixels: 1,
      modelChanged: false,
      transactionCount: 1,
    });
    expect(getPixel(useSkinStore.getState().document, 5, 5)).toBe("#00000000");
  });

  it("composes a visible rollback before rolling back the underlying chat", () => {
    seedChatSessions("session-a");
    const store = useSkinStore.getState();

    store.beginAiTransaction();
    store.applyOperations(
      [{ type: "pixel", x: 6, y: 6, color: "#AA0000FF" }],
      "ai",
    );
    store.commitAiTransaction();

    useChatSessionStore.getState().switchSession("session-b");
    store.beginAiTransaction();
    store.applyOperations(
      [{ type: "pixel", x: 6, y: 6, color: "#0000AAFF" }],
      "ai",
    );
    store.commitAiTransaction();

    expect(store.rollbackChatSessionChanges("session-b").affectedPixels).toBe(
      1,
    );
    expect(getPixel(useSkinStore.getState().document, 6, 6)).toBe("#AA0000FF");

    expect(store.rollbackChatSessionChanges("session-a").affectedPixels).toBe(
      1,
    );
    expect(getPixel(useSkinStore.getState().document, 6, 6)).toBe("#00000000");
  });

  it("rejects chat rollback while an edit transaction is open", () => {
    seedChatSessions("session-a");
    const store = useSkinStore.getState();
    store.beginAiTransaction();

    expect(() => store.rollbackChatSessionChanges("session-a")).toThrow(
      /AI 正在绘制/,
    );
    store.rollbackAiTransaction();
  });
});

function seedChatSessions(activeSessionId: "session-a" | "session-b"): void {
  useChatSessionStore.getState().restoreWorkspace(
    [
      {
        id: "session-a",
        title: "会话 A",
        createdAt: 1,
        updatedAt: 1,
        messages: [
          {
            id: "message-a",
            role: "user",
            parts: [{ type: "text", text: "设计红色细节" }],
          },
        ],
      },
      {
        id: "session-b",
        title: "会话 B",
        createdAt: 2,
        updatedAt: 2,
        messages: [
          {
            id: "message-b",
            role: "user",
            parts: [{ type: "text", text: "设计蓝色细节" }],
          },
        ],
      },
    ],
    activeSessionId,
  );
}
