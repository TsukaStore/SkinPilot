import { describe, expect, it, vi } from "vite-plus/test";
import { createBlankSkin } from "./document";
import { fetchJavaPlayerSkin, JavaPlayerSkinError } from "./javaPlayerSkin";
import { exportSkinPng } from "./png";

describe("Java player skin import", () => {
  it("resolves a player ID, trusts only the official texture CDN, and keeps the profile model", async () => {
    const texture = await exportSkinPng(createBlankSkin("slim"));
    const request = vi.fn<typeof fetch>();
    request
      .mockResolvedValueOnce(
        jsonResponse(playerProfile({ model: "slim", username: "Test_Player" })),
      )
      .mockResolvedValueOnce(
        new Response(texture, {
          headers: { "Content-Type": "image/png" },
        }),
      );

    const imported = await fetchJavaPlayerSkin("  Test_Player  ", request);

    expect(imported.username).toBe("Test_Player");
    expect(imported.document.model).toBe("slim");
    expect(request).toHaveBeenNthCalledWith(
      1,
      "https://playerdb.co/api/player/minecraft/Test_Player",
      { headers: { Accept: "application/json" } },
    );
    expect(request).toHaveBeenNthCalledWith(
      2,
      "https://textures.minecraft.net/texture/abcdef123456",
      { headers: { Accept: "image/png" } },
    );
  });

  it("rejects malformed IDs without sending a request", async () => {
    const request = vi.fn<typeof fetch>();

    await expect(
      fetchJavaPlayerSkin("bad player id!", request),
    ).rejects.toThrow(/玩家 ID 应为/);
    expect(request).not.toHaveBeenCalled();
  });

  it("reports a missing player from the lookup error payload", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse(
          { success: false, code: "minecraft.invalid_username" },
          { status: 500 },
        ),
      );

    await expect(
      fetchJavaPlayerSkin("NoSuchPlayer1234", request),
    ).rejects.toThrow("未找到这个 Java 版玩家");
  });

  it("rejects a non-Minecraft texture URL before downloading it", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse(
        playerProfile({
          skinTexture: "https://example.com/texture/not-allowed",
        }),
      ),
    );

    await expect(fetchJavaPlayerSkin("Test_Player", request)).rejects.toThrow(
      "皮肤纹理地址不受信任",
    );
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("wraps network failures in a user-facing import error", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("offline"));

    await expect(fetchJavaPlayerSkin("Test_Player", request)).rejects.toEqual(
      new JavaPlayerSkinError("无法连接玩家资料服务，请检查网络后重试。"),
    );
  });
});

function playerProfile({
  model = "classic",
  skinTexture = "https://textures.minecraft.net/texture/abcdef123456",
  username = "Test_Player",
}: {
  model?: "classic" | "slim";
  skinTexture?: string;
  username?: string;
} = {}) {
  const textureMetadata = {
    textures: {
      SKIN: model === "slim" ? { metadata: { model: "slim" } } : {},
    },
  };
  return {
    success: true,
    data: {
      player: {
        username,
        skin_texture: skinTexture,
        properties: [
          {
            name: "textures",
            value: btoa(JSON.stringify(textureMetadata)),
          },
        ],
      },
    },
  };
}

function jsonResponse(payload: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(payload), {
    ...init,
    headers,
  });
}
