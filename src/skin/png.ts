import { createSkinDocument } from "./document";
import {
  RGBA_CHANNELS,
  SKIN_PIXEL_COUNT,
  SKIN_SIZE,
  type SkinDocument,
  type SkinModel,
} from "./types";

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const textEncoder = new TextEncoder();

export class SkinPngError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkinPngError";
  }
}

/** Encodes the exact 64x64 RGBA document without canvas resampling. */
export async function exportSkinPng(document: SkinDocument): Promise<Blob> {
  if (document.pixels.length !== SKIN_PIXEL_COUNT * RGBA_CHANNELS) {
    throw new SkinPngError("皮肤文档不是有效的 64×64 RGBA 像素。");
  }
  const scanlines = new Uint8Array(SKIN_SIZE * (1 + SKIN_SIZE * RGBA_CHANNELS));
  const rowBytes = SKIN_SIZE * RGBA_CHANNELS;
  for (let y = 0; y < SKIN_SIZE; y += 1) {
    const destination = y * (rowBytes + 1);
    scanlines[destination] = 0;
    scanlines.set(
      document.pixels.subarray(y * rowBytes, (y + 1) * rowBytes),
      destination + 1,
    );
  }

  const compressed = await transformBytes(
    scanlines,
    new CompressionStream("deflate"),
  );
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, SKIN_SIZE);
  view.setUint32(4, SKIN_SIZE);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // no interlace

  const png = concatBytes(
    PNG_SIGNATURE,
    createChunk("IHDR", ihdr),
    createChunk("IDAT", compressed),
    createChunk("IEND"),
  );
  return new Blob([toArrayBuffer(png)], { type: "image/png" });
}

/** Decodes a modern 64x64, 8-bit, non-interlaced PNG to a canonical RGBA document. */
export async function importSkinPng(
  blob: Blob,
  model?: SkinModel,
): Promise<SkinDocument> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assertSignature(bytes);

  let cursor = PNG_SIGNATURE.length;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = -1;
  const idatChunks: Uint8Array[] = [];
  let palette: Uint8Array | undefined;
  let transparency: Uint8Array | undefined;

  while (cursor + 12 <= bytes.length) {
    const length = readUint32(bytes, cursor);
    const typeStart = cursor + 4;
    const dataStart = cursor + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length)
      throw new SkinPngError("PNG 数据块被截断。");
    const type = String.fromCharCode(
      ...bytes.subarray(typeStart, typeStart + 4),
    );
    const data = bytes.subarray(dataStart, dataEnd);
    const expectedCrc = readUint32(bytes, dataEnd);
    const actualCrc = crc32(bytes.subarray(typeStart, dataEnd));
    if (actualCrc !== expectedCrc)
      throw new SkinPngError(`PNG ${type} 数据块校验失败。`);

    if (type === "IHDR") {
      if (data.length !== 13) throw new SkinPngError("PNG IHDR 长度无效。");
      width = readUint32(data, 0);
      height = readUint32(data, 4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[10] !== 0 || data[11] !== 0)
        throw new SkinPngError("PNG 使用了不支持的压缩或滤波方式。");
      interlace = data[12];
    } else if (type === "IDAT") {
      idatChunks.push(new Uint8Array(data));
    } else if (type === "PLTE") {
      palette = new Uint8Array(data);
    } else if (type === "tRNS") {
      transparency = new Uint8Array(data);
    } else if (type === "IEND") {
      break;
    }
    cursor = dataEnd + 4;
  }

  if (width !== SKIN_SIZE || height !== SKIN_SIZE) {
    throw new SkinPngError(`仅支持 64×64 皮肤，收到：${width}×${height}`);
  }
  if (bitDepth !== 8)
    throw new SkinPngError(`仅支持 8 位 PNG，收到位深：${bitDepth}`);
  if (interlace !== 0)
    throw new SkinPngError("暂不支持交错 PNG，请先导出为非交错 64×64 PNG。");
  if (![0, 2, 3, 4, 6].includes(colorType))
    throw new SkinPngError(`不支持 PNG 颜色类型：${colorType}`);
  if (idatChunks.length === 0) throw new SkinPngError("PNG 不包含像素数据。");
  if (colorType === 3 && (!palette || palette.length % 3 !== 0)) {
    throw new SkinPngError("索引色 PNG 缺少有效调色板。");
  }

  const channels = channelsForColorType(colorType);
  const rowBytes = width * channels;
  const expectedLength = height * (rowBytes + 1);
  const packed = await transformBytes(
    concatBytes(...idatChunks),
    new DecompressionStream("deflate"),
    expectedLength,
  );
  if (packed.length !== expectedLength) {
    throw new SkinPngError(
      `PNG 解压后的像素长度无效：应为 ${expectedLength}，收到 ${packed.length}`,
    );
  }
  const raw = unfilter(packed, width, height, channels);
  const pixels = convertToRgba(raw, colorType, palette, transparency);
  return createSkinDocument(pixels, model ?? inferSkinModel(pixels));
}

export const encodeSkinPng = exportSkinPng;
export const decodeSkinPng = importSkinPng;

export function inferSkinModel(pixels: Uint8ClampedArray): SkinModel {
  const unusedSlimAreas = [
    { x: 50, y: 16, width: 2, height: 4 },
    { x: 54, y: 20, width: 2, height: 12 },
    { x: 42, y: 48, width: 2, height: 4 },
    { x: 46, y: 52, width: 2, height: 12 },
  ];
  const everyAreaIs = (
    red: number,
    green: number,
    blue: number,
    alpha: number,
  ): boolean =>
    unusedSlimAreas.every((area) =>
      everyPixel(
        area.x,
        area.y,
        area.width,
        area.height,
        (offset) =>
          pixels[offset] === red &&
          pixels[offset + 1] === green &&
          pixels[offset + 2] === blue &&
          pixels[offset + 3] === alpha,
      ),
    );
  const hasTransparentMarker = unusedSlimAreas.some((area) =>
    somePixel(
      area.x,
      area.y,
      area.width,
      area.height,
      (offset) => pixels[offset + 3] === 0,
    ),
  );
  return hasTransparentMarker ||
    everyAreaIs(0, 0, 0, 255) ||
    everyAreaIs(255, 255, 255, 255)
    ? "slim"
    : "classic";

  function everyPixel(
    x: number,
    y: number,
    width: number,
    height: number,
    predicate: (offset: number) => boolean,
  ): boolean {
    for (let row = y; row < y + height; row += 1) {
      for (let column = x; column < x + width; column += 1) {
        if (!predicate((row * SKIN_SIZE + column) * RGBA_CHANNELS))
          return false;
      }
    }
    return true;
  }

  function somePixel(
    x: number,
    y: number,
    width: number,
    height: number,
    predicate: (offset: number) => boolean,
  ): boolean {
    for (let row = y; row < y + height; row += 1) {
      for (let column = x; column < x + width; column += 1) {
        if (predicate((row * SKIN_SIZE + column) * RGBA_CHANNELS)) return true;
      }
    }
    return false;
  }
}

function assertSignature(bytes: Uint8Array): void {
  if (
    bytes.length < PNG_SIGNATURE.length ||
    !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
  ) {
    throw new SkinPngError("文件不是有效的 PNG。");
  }
}

function channelsForColorType(colorType: number): number {
  switch (colorType) {
    case 0:
    case 3:
      return 1;
    case 2:
      return 3;
    case 4:
      return 2;
    case 6:
      return 4;
    default:
      throw new SkinPngError(`不支持 PNG 颜色类型：${colorType}`);
  }
}

function unfilter(
  scanlines: Uint8Array,
  width: number,
  height: number,
  channels: number,
): Uint8Array {
  const rowBytes = width * channels;
  const output = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y += 1) {
    const scanlineOffset = y * (rowBytes + 1);
    const filter = scanlines[scanlineOffset];
    if (filter > 4) throw new SkinPngError(`PNG 使用了未知滤波器：${filter}`);
    const outputOffset = y * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const value = scanlines[scanlineOffset + 1 + x];
      const left = x >= channels ? output[outputOffset + x - channels] : 0;
      const up = y > 0 ? output[outputOffset - rowBytes + x] : 0;
      const upLeft =
        y > 0 && x >= channels
          ? output[outputOffset - rowBytes + x - channels]
          : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = Math.floor((left + up) / 2);
      else if (filter === 4) predictor = paeth(left, up, upLeft);
      output[outputOffset + x] = (value + predictor) & 0xff;
    }
  }
  return output;
}

function convertToRgba(
  raw: Uint8Array,
  colorType: number,
  palette?: Uint8Array,
  transparency?: Uint8Array,
): Uint8ClampedArray {
  const channels = channelsForColorType(colorType);
  const output = new Uint8ClampedArray(SKIN_PIXEL_COUNT * RGBA_CHANNELS);
  for (let pixel = 0; pixel < SKIN_PIXEL_COUNT; pixel += 1) {
    const source = pixel * channels;
    const destination = pixel * RGBA_CHANNELS;
    if (colorType === 6) {
      output.set(raw.subarray(source, source + 4), destination);
    } else if (colorType === 2) {
      output[destination] = raw[source];
      output[destination + 1] = raw[source + 1];
      output[destination + 2] = raw[source + 2];
      output[destination + 3] = 255;
    } else if (colorType === 4) {
      output[destination] = raw[source];
      output[destination + 1] = raw[source];
      output[destination + 2] = raw[source];
      output[destination + 3] = raw[source + 1];
    } else if (colorType === 0) {
      output[destination] = raw[source];
      output[destination + 1] = raw[source];
      output[destination + 2] = raw[source];
      output[destination + 3] = 255;
    } else {
      const index = raw[source];
      const paletteOffset = index * 3;
      if (!palette || paletteOffset + 2 >= palette.length)
        throw new SkinPngError("PNG 调色板索引越界。");
      output[destination] = palette[paletteOffset];
      output[destination + 1] = palette[paletteOffset + 1];
      output[destination + 2] = palette[paletteOffset + 2];
      output[destination + 3] = transparency?.[index] ?? 255;
    }
  }
  return output;
}

function paeth(left: number, up: number, upLeft: number): number {
  const prediction = left + up - upLeft;
  const leftDistance = Math.abs(prediction - left);
  const upDistance = Math.abs(prediction - up);
  const upLeftDistance = Math.abs(prediction - upLeft);
  return leftDistance <= upDistance && leftDistance <= upLeftDistance
    ? left
    : upDistance <= upLeftDistance
      ? up
      : upLeft;
}

function createChunk(
  type: string,
  data: Uint8Array<ArrayBufferLike> = new Uint8Array(),
): Uint8Array {
  const typeBytes = textEncoder.encode(type);
  const chunk = new Uint8Array(12 + data.length);
  new DataView(chunk.buffer).setUint32(0, data.length);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  new DataView(chunk.buffer).setUint32(
    8 + data.length,
    crc32(chunk.subarray(4, 8 + data.length)),
  );
  return chunk;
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

function readUint32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
}

function concatBytes(
  ...arrays: readonly Uint8Array<ArrayBufferLike>[]
): Uint8Array {
  const result = new Uint8Array(
    arrays.reduce((total, array) => total + array.length, 0),
  );
  let offset = 0;
  for (const array of arrays) {
    result.set(array, offset);
    offset += array.length;
  }
  return result;
}

async function transformBytes(
  bytes: Uint8Array,
  transform: CompressionStream | DecompressionStream,
  maximumOutputBytes = Number.POSITIVE_INFINITY,
): Promise<Uint8Array> {
  const outputPromise = readStream(transform.readable, maximumOutputBytes);
  const writer = transform.writable.getWriter();
  const writePromise = (async () => {
    await writer.write(new Uint8Array(toArrayBuffer(bytes)));
    await writer.close();
  })();
  try {
    const [output] = await Promise.all([outputPromise, writePromise]);
    return output;
  } catch (error) {
    void writer.abort(error).catch(() => undefined);
    throw error;
  }
}

async function readStream(
  stream: ReadableStream<Uint8Array>,
  maximumBytes = Number.POSITIVE_INFINITY,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maximumBytes) {
      await reader.cancel("PNG 解压数据超出 64×64 像素上限。");
      throw new SkinPngError("PNG 解压数据超出 64×64 像素上限。");
    }
    chunks.push(new Uint8Array(value));
  }
  return concatBytes(...chunks);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}
