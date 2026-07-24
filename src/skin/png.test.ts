import { describe, expect, it } from "vite-plus/test";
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

describe("Minecraft skin format compatibility", () => {
  it("round-trips 128x128 Bedrock HD skins without resampling", async () => {
    const source = createBlankSkin("slim", 128);
    setPixel(source.pixels, 127, 127, "#12345678");
    setPixel(source.pixels, 83, 101, "#AABBCCDD");

    const restored = await importSkinPng(await exportSkinPng(source), "slim");

    expect(restored.size).toBe(128);
    expect(restored.model).toBe("slim");
    expect(restored.pixels).toEqual(source.pixels);
  });

  it("upgrades 64x32 legacy skins and mirrors right limbs into modern left limbs", async () => {
    const legacy = new Uint8ClampedArray(64 * 32 * 4);
    const source = createBlankSkin("classic");
    setPixel(source.pixels, 44, 20, "#AA0000FF");
    setPixel(source.pixels, 4, 20, "#0000AAFF");
    legacy.set(source.pixels.subarray(0, legacy.length));

    const restored = await importSkinPng(await encodeRgbaPng(64, 32, legacy));

    expect(restored.size).toBe(64);
    expect(restored.model).toBe("classic");
    expect(getPixel(restored, 44, 20)).toBe("#AA0000FF");
    expect(getPixel(restored, 39, 52)).toBe("#AA0000FF");
    expect(getPixel(restored, 4, 20)).toBe("#0000AAFF");
    expect(getPixel(restored, 23, 52)).toBe("#0000AAFF");
    expect(getPixel(restored, 16, 32)).toBe("#00000000");
  });

  it("imports Adam7-interlaced skin PNGs", async () => {
    const source = createBlankSkin("classic");
    setPixel(source.pixels, 8, 8, "#12345678");
    setPixel(source.pixels, 63, 63, "#AABBCCDD");

    const restored = await importSkinPng(
      await encodeRgbaPng(64, 64, source.pixels, true),
      "classic",
    );

    expect(restored.pixels).toEqual(source.pixels);
  });

  it("clears the legacy hat placeholder when an old skin is fully opaque", async () => {
    const legacy = new Uint8ClampedArray(64 * 32 * 4);
    for (let offset = 0; offset < legacy.length; offset += 4) {
      legacy.set([12, 34, 56, 255], offset);
    }

    const restored = await importSkinPng(await encodeRgbaPng(64, 32, legacy));

    expect(getPixel(restored, 8, 8)).toBe("#0C2238FF");
    expect(getPixel(restored, 40, 8)).toBe("#00000000");
  });
});

async function encodeRgbaPng(
  width: number,
  height: number,
  pixels: Uint8ClampedArray,
  interlaced = false,
): Promise<Blob> {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const scanlines = interlaced
    ? encodeAdam7(width, height, pixels)
    : encodeRows(width, height, pixels);
  const compressor = new CompressionStream("deflate");
  const response = new Response(
    new Blob([new Uint8Array(scanlines).buffer])
      .stream()
      .pipeThrough(compressor),
  );
  const compressed = new Uint8Array(await response.arrayBuffer());
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, interlaced ? 1 : 0], 8);
  const bytes = concat(
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", compressed),
    chunk("IEND", new Uint8Array()),
  );
  return new Blob([new Uint8Array(bytes).buffer]);
}

function encodeRows(
  width: number,
  height: number,
  pixels: Uint8ClampedArray,
): Uint8Array {
  const rowBytes = width * 4;
  const scanlines = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y += 1) {
    scanlines.set(
      pixels.subarray(y * rowBytes, (y + 1) * rowBytes),
      y * (rowBytes + 1) + 1,
    );
  }
  return scanlines;
}

function encodeAdam7(
  width: number,
  height: number,
  pixels: Uint8ClampedArray,
): Uint8Array {
  const passes = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
  ] as const;
  const chunks: Uint8Array[] = [];
  for (const [startX, startY, stepX, stepY] of passes) {
    const passWidth = width <= startX ? 0 : Math.ceil((width - startX) / stepX);
    const passHeight =
      height <= startY ? 0 : Math.ceil((height - startY) / stepY);
    if (passWidth === 0 || passHeight === 0) continue;
    const pass = new Uint8Array(passHeight * (passWidth * 4 + 1));
    for (let passY = 0; passY < passHeight; passY += 1) {
      for (let passX = 0; passX < passWidth; passX += 1) {
        const x = startX + passX * stepX;
        const y = startY + passY * stepY;
        const source = (y * width + x) * 4;
        const target = passY * (passWidth * 4 + 1) + 1 + passX * 4;
        pass.set(pixels.subarray(source, source + 4), target);
      }
    }
    chunks.push(pass);
  }
  return concat(...chunks);
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const output = new Uint8Array(12 + data.length);
  const view = new DataView(output.buffer);
  view.setUint32(0, data.length);
  output.set(typeBytes, 4);
  output.set(data, 8);
  view.setUint32(8 + data.length, crc32(output.subarray(4, 8 + data.length)));
  return output;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concat(...arrays: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(
    arrays.reduce((total, array) => total + array.length, 0),
  );
  let offset = 0;
  for (const array of arrays) {
    output.set(array, offset);
    offset += array.length;
  }
  return output;
}
