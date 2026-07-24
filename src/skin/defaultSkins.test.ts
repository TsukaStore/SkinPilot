import { createHash } from "node:crypto";
import { describe, expect, it } from "vite-plus/test";
import { RGBA_CHANNELS, SKIN_PIXEL_COUNT } from "./types";
import { createDefaultSkin } from "./defaultSkins";

describe("Minecraft default skins", () => {
  it.each([
    [
      "classic",
      "c1c3474985ecd2c523ca53e9126a365348b39c7d6a3a03adf896041c8d1c3c69",
    ],
    [
      "slim",
      "a624fd2823a53aeef2f5be22795373e4ebc47767b873dd3f30c7ba708ffd5859",
    ],
  ] as const)("creates the exact %s RGBA texture", (model, expectedHash) => {
    const document = createDefaultSkin(model);

    expect(document.model).toBe(model);
    expect(document.revision).toBe(0);
    expect(document.pixels).toHaveLength(SKIN_PIXEL_COUNT * RGBA_CHANNELS);
    expect(createHash("sha256").update(document.pixels).digest("hex")).toBe(
      expectedHash,
    );
  });

  it("returns an independent pixel buffer for every document", () => {
    const first = createDefaultSkin();
    const second = createDefaultSkin();

    first.pixels[0] = 255;

    expect(second.pixels[0]).toBe(0);
  });
});
