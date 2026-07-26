import { describe, expect, it } from "vite-plus/test";
import {
  imageAttachmentLabel,
  isStoredUserImagePart,
  measureUserImageDataBytes,
  validateStoredUserImageParts,
  validateImageFiles,
  type PendingImageAttachment,
} from "./imageAttachments";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XhN3AAAAAElFTkSuQmCC";

const imagePart = {
  type: "file" as const,
  mediaType: "image/png",
  filename: "reference.png",
  url: VALID_PNG_DATA_URL,
};

describe("imageAttachments", () => {
  it("recognizes retained image parts and measures user images only", () => {
    expect(isStoredUserImagePart(imagePart)).toBe(true);
    expect(imageAttachmentLabel(imagePart)).toBe("reference.png");
    expect(
      measureUserImageDataBytes([
        { role: "user", parts: [imagePart] },
        { role: "assistant", parts: [imagePart] },
      ]),
    ).toBe(imagePart.url.length);
  });

  it("rejects unsupported, oversized, and excessive selections", () => {
    expect(() =>
      validateImageFiles(
        [new File(["svg"], "unsafe.svg", { type: "image/svg+xml" })],
        [],
      ),
    ).toThrow(/PNG、JPEG 和 WebP/);

    const oversized = new File(["x"], "large.png", { type: "image/png" });
    Object.defineProperty(oversized, "size", { value: 5 * 1024 * 1024 + 1 });
    expect(() => validateImageFiles([oversized], [])).toThrow(/5MB/);

    const pending = Array.from({ length: 4 }, (_, index) => ({
      id: String(index),
      part: imagePart,
      size: 1,
    })) satisfies PendingImageAttachment[];
    expect(() =>
      validateImageFiles(
        [new File(["x"], "extra.png", { type: "image/png" })],
        pending,
      ),
    ).toThrow(/最多附带 4 张/);

    expect(() =>
      validateImageFiles(
        [new File(["svg"], "disguised.png", { type: "image/svg+xml" })],
        [],
      ),
    ).toThrow(/PNG、JPEG 和 WebP/);
  });

  it("rejects remote, malformed, and excessive stored images", () => {
    expect(
      isStoredUserImagePart({
        ...imagePart,
        url: "https://example.com/tracker.png",
      }),
    ).toBe(false);
    expect(
      isStoredUserImagePart({
        ...imagePart,
        mediaType: "image/svg+xml",
        url: "data:image/svg+xml;base64,PHN2Zz4=",
      }),
    ).toBe(false);
    expect(
      isStoredUserImagePart({
        ...imagePart,
        url: "data:image/png;base64,AAAA",
      }),
    ).toBe(false);
    expect(() =>
      validateStoredUserImageParts(
        Array.from({ length: 5 }, (_, index) => ({
          ...imagePart,
          filename: `${index}.png`,
        })),
      ),
    ).toThrow(/最多附带 4 张/);

    const threeMegabyteImage = {
      ...imagePart,
      url: `${VALID_PNG_DATA_URL}${"A".repeat(4 * 1024 * 1024)}`,
    };
    expect(isStoredUserImagePart(threeMegabyteImage)).toBe(true);
    expect(() =>
      validateStoredUserImageParts(
        Array.from({ length: 4 }, () => threeMegabyteImage),
      ),
    ).toThrow(/12MB/);
  });
});
