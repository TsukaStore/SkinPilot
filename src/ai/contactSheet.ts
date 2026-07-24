import type { CaptureResult } from "./previewBridge";
import type { SkinSize } from "../skin/types";

export async function appendUVAtlas(
  capture: CaptureResult,
  pixels: Uint8ClampedArray,
  size: SkinSize,
): Promise<CaptureResult> {
  if (pixels.length !== size * size * 4) {
    throw new Error(`皮肤像素数据不是 ${size}×${size} RGBA。`);
  }

  const source = await loadImage(
    `data:${capture.mediaType};base64,${capture.base64}`,
  );
  const atlasSize = Math.max(192, Math.min(320, capture.height));
  const labelHeight = 28;
  const output = window.document.createElement("canvas");
  output.width = capture.width + atlasSize;
  output.height = Math.max(capture.height, atlasSize + labelHeight);

  const context = output.getContext("2d");
  if (!context) throw new Error("浏览器无法创建皮肤检查画布。");
  context.imageSmoothingEnabled = false;
  context.fillStyle = "#f6f0df";
  context.fillRect(0, 0, output.width, output.height);
  context.drawImage(source, 0, 0, capture.width, capture.height);

  const atlas = window.document.createElement("canvas");
  atlas.width = size;
  atlas.height = size;
  const atlasContext = atlas.getContext("2d");
  if (!atlasContext) throw new Error("浏览器无法创建 UV 图集。");
  atlasContext.putImageData(
    new ImageData(new Uint8ClampedArray(pixels), size, size),
    0,
    0,
  );

  drawCheckerboard(context, capture.width, labelHeight, atlasSize, atlasSize);
  context.imageSmoothingEnabled = false;
  context.drawImage(atlas, capture.width, labelHeight, atlasSize, atlasSize);
  context.fillStyle = "#244137";
  context.font = "600 15px sans-serif";
  context.textBaseline = "middle";
  context.fillText(
    `${size}×${size} UV 图集`,
    capture.width + 10,
    labelHeight / 2,
  );

  return {
    base64: output.toDataURL("image/png").split(",")[1] ?? "",
    mediaType: "image/png",
    width: output.width,
    height: output.height,
  };
}

function drawCheckerboard(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const tile = 12;
  for (let row = 0; row < Math.ceil(height / tile); row += 1) {
    for (let column = 0; column < Math.ceil(width / tile); column += 1) {
      context.fillStyle = (row + column) % 2 === 0 ? "#f8f3e7" : "#d9d4c9";
      context.fillRect(x + column * tile, y + row * tile, tile, tile);
    }
  }
}

async function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("无法读取 3D 预览截图。"));
    image.src = source;
  });
}
