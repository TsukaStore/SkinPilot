import { describe, expect, it } from "vitest";
import { createBlankSkin, getPixel, setPixel } from "./document";
import { exportSkinPng, importSkinPng, SkinPngError } from "./png";

describe("64x64 PNG round trip", () => {
  it("preserves every RGBA channel including fully transparent RGB", async () => {
    const source = createBlankSkin("classic");
    setPixel(source.pixels, 0, 0, "#11223300");
    setPixel(source.pixels, 12, 30, "#AABBCC7F");
    setPixel(source.pixels, 63, 63, "#FFFFFFFF");
    const png = await exportSkinPng(source);
    const restored = await importSkinPng(png, "classic");
    expect(png.type).toBe("image/png");
    expect(restored.pixels).toEqual(source.pixels);
    expect(restored.model).toBe("classic");
    expect(getPixel(restored, 0, 0)).toBe("#11223300");
  });

  it("rejects files that are not PNG data", async () => {
    await expect(importSkinPng(new Blob(["not a png"]))).rejects.toBeInstanceOf(
      SkinPngError,
    );
  });
});
