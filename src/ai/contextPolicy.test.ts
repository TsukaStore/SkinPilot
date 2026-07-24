import { describe, expect, it } from "vite-plus/test";
import { estimatePromptTokens, pruneAgentMessages } from "./contextPolicy";

describe("contextPolicy", () => {
  it("keeps only the latest inspect images and strips older ones", () => {
    const messages = [
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "1",
            toolName: "inspectSkin",
            output: {
              type: "content",
              value: [
                { type: "text", text: "检查 1" },
                {
                  type: "file",
                  mediaType: "image/png",
                  filename: "a.png",
                  data: "AAA",
                },
              ],
            },
          },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "2",
            toolName: "inspectSkin",
            output: {
              type: "content",
              value: [
                { type: "text", text: "检查 2" },
                {
                  type: "file",
                  mediaType: "image/png",
                  filename: "b.png",
                  data: "BBB",
                },
              ],
            },
          },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "3",
            toolName: "inspectSkin",
            output: {
              type: "content",
              value: [
                { type: "text", text: "检查 3" },
                {
                  type: "file",
                  mediaType: "image/png",
                  filename: "c.png",
                  data: "CCC",
                },
              ],
            },
          },
        ],
      },
    ];

    const { messages: pruned, stats } = pruneAgentMessages(messages, {
      maxInspectImages: 2,
      maxRecentUserTurns: 6,
    });

    expect(stats.droppedInspectImages).toBe(1);
    expect(stats.keptInspectImages).toBe(2);
    expect(JSON.stringify(pruned[0])).toContain("历史检查图已省略");
    expect(JSON.stringify(pruned[0])).not.toContain("AAA");
    expect(JSON.stringify(pruned[1])).toContain("BBB");
    expect(JSON.stringify(pruned[2])).toContain("CCC");
  });

  it("compresses older applySkinOperations payloads outside the hot window", () => {
    const messages = [
      { role: "user", content: "第一轮：改帽子" },
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolCallId: "paint-old",
            toolName: "applySkinOperations",
            input: {
              reason: "旧绘制",
              operations: Array.from({ length: 20 }, (_, index) => ({
                type: "pixel",
                x: index,
                y: 0,
                color: "#FFFFFFFF",
              })),
            },
          },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "paint-old",
            toolName: "applySkinOperations",
            output: {
              type: "json",
              value: {
                ok: true,
                reason: "旧绘制",
                affectedPixels: 20,
                revision: 3,
              },
            },
          },
        ],
      },
      { role: "user", content: "第二轮：改袖口" },
      { role: "assistant", content: "好的，继续。" },
    ];

    const { messages: pruned, stats } = pruneAgentMessages(messages, {
      maxRecentUserTurns: 1,
      contextWindow: 8_000,
    });

    expect(stats.compressedToolPayloads).toBeGreaterThan(0);
    expect(stats.collapsedOlderTurns).toBe(true);
    expect(JSON.stringify(pruned)).toContain("会话压缩");
    // Older tool payloads leave the hot window entirely after collapse.
    expect(JSON.stringify(pruned)).not.toContain("#FFFFFFFF");
    expect(JSON.stringify(pruned)).not.toContain("第一轮：改帽子");
    expect(JSON.stringify(pruned)).toContain("第二轮：改袖口");
  });

  it("estimates image-heavy prompts higher than text-only", () => {
    const textOnly = estimatePromptTokens([
      { role: "user", content: "hello world" },
    ]);
    const withImage = estimatePromptTokens([
      {
        role: "user",
        content: [
          { type: "text", text: "see" },
          { type: "file", mediaType: "image/png", data: "x" },
        ],
      },
    ]);
    expect(withImage).toBeGreaterThan(textOnly + 1000);
  });
});
