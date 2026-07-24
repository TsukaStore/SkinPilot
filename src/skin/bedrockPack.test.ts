import { describe, expect, it } from "vite-plus/test";
import { exportBedrockSkinPack } from "./bedrockPack";
import { createBlankSkin, setPixel } from "./document";
import { importSkinPng } from "./png";

describe("Bedrock skin pack export", () => {
  it.each([
    ["classic", "geometry.humanoid.custom"],
    ["slim", "geometry.humanoid.customSlim"],
  ] as const)(
    "writes %s geometry metadata and a lossless skin",
    async (model, geometry) => {
      const source = createBlankSkin(model, 128);
      setPixel(source.pixels, 127, 127, "#AABBCCDD");

      const pack = await exportBedrockSkinPack(source, "Test Skin");
      const entries = readStoredZip(new Uint8Array(await pack.arrayBuffer()));
      const manifest = JSON.parse(
        new TextDecoder().decode(entries.get("manifest.json")),
      );
      const skins = JSON.parse(
        new TextDecoder().decode(entries.get("skins.json")),
      );
      const png = entries.get("skin.png");

      expect(pack.type).toBe("application/zip");
      expect(manifest.format_version).toBe(2);
      expect(manifest.modules[0].type).toBe("skin_pack");
      expect(skins.skins[0].geometry).toBe(geometry);
      expect(entries.has("texts/languages.json")).toBe(true);
      expect(entries.has("texts/en_US.lang")).toBe(true);
      expect(png).toBeDefined();

      const restored = await importSkinPng(
        new Blob([new Uint8Array(png!).buffer]),
        model,
      );
      expect(restored.size).toBe(128);
      expect(restored.pixels).toEqual(source.pixels);
    },
  );
});

function readStoredZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const decoder = new TextDecoder();
  let offset = 0;
  while (
    offset + 30 <= bytes.length &&
    new DataView(bytes.buffer, bytes.byteOffset + offset).getUint32(0, true) ===
      0x04034b50
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset);
    const size = view.getUint32(18, true);
    const nameLength = view.getUint16(26, true);
    const extraLength = view.getUint16(28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = decoder.decode(
      bytes.subarray(nameStart, nameStart + nameLength),
    );
    files.set(name, bytes.slice(dataStart, dataStart + size));
    offset = dataStart + size;
  }
  return files;
}
