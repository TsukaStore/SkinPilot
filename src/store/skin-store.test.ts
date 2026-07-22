import { beforeEach, describe, expect, it } from "vitest";
import { createBlankSkin, getPixel } from "../skin/document";
import { resetSkinStoreForTests, useSkinStore } from "./skin-store";

describe("skin store history", () => {
  beforeEach(() => resetSkinStoreForTests(createBlankSkin()));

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
});
