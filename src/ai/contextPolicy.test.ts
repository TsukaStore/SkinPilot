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

  it("budgets user attachments separately from inspect images", () => {
    const userImage = (filename: string, data: string) => ({
      role: "user",
      content: [
        { type: "file", mediaType: "image/png", filename, data },
        { type: "text", text: `参考 ${filename}` },
      ],
    });
    const inspectImage = (id: string, filename: string, data: string) => ({
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: id,
          toolName: "inspectSkin",
          output: {
            type: "content",
            value: [
              { type: "text", text: `检查 ${id}` },
              { type: "file", mediaType: "image/png", filename, data },
            ],
          },
        },
      ],
    });
    const messages = [
      userImage("old-reference.png", "USER-OLD"),
      inspectImage("1", "inspect-1.png", "INSPECT-1"),
      userImage("middle-reference.png", "USER-MIDDLE"),
      inspectImage("2", "inspect-2.png", "INSPECT-2"),
      userImage("latest-reference.png", "USER-LATEST"),
      inspectImage("3", "inspect-3.png", "INSPECT-3"),
    ];

    const { messages: pruned, stats } = pruneAgentMessages(messages, {
      maxInspectImages: 2,
      maxUserImageMessages: 2,
      maxRecentUserTurns: 6,
    });
    const serialized = JSON.stringify(pruned);

    expect(stats).toMatchObject({
      keptInspectImages: 2,
      droppedInspectImages: 1,
      keptUserImageMessages: 2,
      droppedUserImageMessages: 1,
    });
    expect(serialized).toContain(
      "历史附件图片已从模型上下文省略：old-reference.png",
    );
    expect(serialized).not.toContain("USER-OLD");
    expect(serialized).toContain("USER-MIDDLE");
    expect(serialized).toContain("USER-LATEST");
    expect(serialized).toContain("历史检查图已省略：inspect-1.png");
    expect(serialized).not.toContain("INSPECT-1");
    expect(serialized).toContain("INSPECT-2");
    expect(serialized).toContain("INSPECT-3");
  });

  it("keeps two user image messages by default", () => {
    const messages = ["first.png", "second.png", "third.png"].map(
      (filename, index) => ({
        role: "user",
        content: [
          {
            type: "file",
            mediaType: "image/png",
            filename,
            data: `IMAGE-${index}`,
          },
        ],
      }),
    );

    const { messages: pruned, stats } = pruneAgentMessages(messages);
    const serialized = JSON.stringify(pruned);

    expect(stats.keptUserImageMessages).toBe(2);
    expect(stats.droppedUserImageMessages).toBe(1);
    expect(serialized).toContain("历史附件图片已从模型上下文省略：first.png");
    expect(serialized).not.toContain("IMAGE-0");
    expect(serialized).toContain("IMAGE-1");
    expect(serialized).toContain("IMAGE-2");
  });

  it("does not classify a normal inspectSkin mention as a promoted image", () => {
    const messages = [
      {
        role: "user",
        content: [
          {
            type: "file",
            mediaType: "image/png",
            filename: "reference.png",
            data: "USER-REFERENCE",
          },
          { type: "text", text: "参考这张图，完成后请 inspectSkin 复查" },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolName: "inspectSkin",
            output: {
              type: "content",
              value: [
                {
                  type: "file",
                  mediaType: "image/png",
                  filename: "inspect.png",
                  data: "INSPECT",
                },
              ],
            },
          },
        ],
      },
    ];

    const { messages: pruned, stats } = pruneAgentMessages(messages, {
      maxInspectImages: 1,
      maxUserImageMessages: 1,
    });

    expect(stats).toMatchObject({
      keptInspectImages: 1,
      keptUserImageMessages: 1,
      droppedUserImageMessages: 0,
    });
    expect(JSON.stringify(pruned)).toContain("USER-REFERENCE");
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
