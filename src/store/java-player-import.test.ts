import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { createBlankSkin, getPixel } from "../skin/document";
import { exportSkinPng } from "../skin/png";
import { resetSkinStoreForTests, useSkinStore } from "./skin-store";

describe("Java player skin store import", () => {
  beforeEach(() => {
    resetSkinStoreForTests(createBlankSkin());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not overwrite edits made while a player skin is loading", async () => {
    const texture = await exportSkinPng(createBlankSkin("slim"));
    const textureResponse = Promise.withResolvers<Response>();
    const textureMetadata = btoa(
      JSON.stringify({
        textures: { SKIN: { metadata: { model: "slim" } } },
      }),
    );
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              player: {
                username: "Test_Player",
                skin_texture:
                  "https://textures.minecraft.net/texture/abcdef123456",
                properties: [{ name: "textures", value: textureMetadata }],
              },
            },
          }),
          { headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockImplementationOnce(() => textureResponse.promise);
    vi.stubGlobal("fetch", fetchMock);

    const importPromise = useSkinStore
      .getState()
      .importJavaPlayer("Test_Player");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    useSkinStore
      .getState()
      .applyOperations([{ type: "pixel", x: 5, y: 5, color: "#AABBCCFF" }]);
    textureResponse.resolve(
      new Response(texture, { headers: { "Content-Type": "image/png" } }),
    );

    await expect(importPromise).rejects.toThrow(/已保留你的编辑/);
    expect(getPixel(useSkinStore.getState().document, 5, 5)).toBe("#AABBCCFF");
    expect(useSkinStore.getState().history).toHaveLength(1);
  });
});
