import { describe, expect, it } from "vite-plus/test";
import {
  buildChatHistoryDocument,
  parseChatHistoryJson,
  serializeChatHistory,
} from "./chatHistory";

describe("chatHistory", () => {
  it("exports messages without API keys and strips large image payloads", () => {
    const document = buildChatHistoryDocument(
      [
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "画蓝色袖口", state: "done" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-inspectSkin",
              toolCallId: "t1",
              state: "output-available",
              output: {
                base64: "A".repeat(5_000),
                mediaType: "image/png",
                revision: 3,
              },
            },
          ],
        },
      ],
      {
        connection: {
          kind: "openai-responses",
          baseURL: "https://api.openai.com/v1",
          modelId: "gpt-5.6-terra",
          contextWindow: 200_000,
          reasoningEnabled: true,
          reasoningEffort: "high",
        },
        now: () => new Date("2026-07-23T00:00:00.000Z"),
      },
    );

    expect(document.format).toBe("skinpilot-ai-chat");
    expect(document.version).toBe(1);
    expect(document.imagesStripped).toBe(true);
    expect(document.connection).toEqual({
      kind: "openai-responses",
      baseURL: "https://api.openai.com/v1",
      modelId: "gpt-5.6-terra",
      contextWindow: 200_000,
      reasoningEnabled: true,
      reasoningEffort: "high",
    });
    const json = serializeChatHistory(document);
    expect(json).not.toContain("sk-");
    expect(json).not.toContain("A".repeat(100));
    expect(json).toContain("[image omitted in export]");
  });

  it("round-trips a valid export and accepts string content messages", () => {
    const exported = buildChatHistoryDocument([
      {
        id: "u1",
        role: "user",
        parts: [{ type: "text", text: "你好", state: "done" }],
      },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "reasoning",
            text: "先检查接缝",
            state: "done",
          },
          { type: "text", text: "已完成", state: "done" },
        ],
      },
    ]);

    const imported = parseChatHistoryJson(serializeChatHistory(exported));
    expect(imported.messages).toHaveLength(2);
    expect(imported.messages[0]).toMatchObject({
      id: "u1",
      role: "user",
    });
    expect(imported.messages[1]?.parts).toEqual([
      { type: "reasoning", text: "先检查接缝", state: "done" },
      { type: "text", text: "已完成", state: "done" },
    ]);

    const legacy = parseChatHistoryJson(
      JSON.stringify({
        format: "skinpilot-ai-chat",
        version: 1,
        exportedAt: "2026-01-01T00:00:00.000Z",
        imagesStripped: true,
        messages: [{ id: "legacy", role: "user", content: "旧格式文本" }],
      }),
    );
    expect(legacy.messages[0]?.parts).toEqual([
      { type: "text", text: "旧格式文本", state: "done" },
    ]);
  });

  it("rejects unknown formats", () => {
    expect(() =>
      parseChatHistoryJson(JSON.stringify({ format: "other", messages: [] })),
    ).toThrow(/SkinPilot/);
  });

  it("drops malformed imported reasoning and text parts", () => {
    const baseDocument = {
      format: "skinpilot-ai-chat",
      version: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      imagesStripped: true,
    };
    const malformedParts = [
      { type: "reasoning", text: null, state: "done" },
      { type: "text", text: 42 },
      null,
      { type: "reasoning", text: "有效摘要", state: "streaming" },
    ];
    const expected = [{ type: "reasoning", text: "有效摘要", state: "done" }];

    const importedParts = parseChatHistoryJson(
      JSON.stringify({
        ...baseDocument,
        messages: [{ id: "parts", role: "assistant", parts: malformedParts }],
      }),
    );
    expect(importedParts.messages[0]?.parts).toEqual(expected);

    const importedLegacyContent = parseChatHistoryJson(
      JSON.stringify({
        ...baseDocument,
        messages: [
          { id: "content", role: "assistant", content: malformedParts },
        ],
      }),
    );
    expect(importedLegacyContent.messages[0]?.parts).toEqual(expected);
  });
});
