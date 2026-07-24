import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  __resetPreviewControllerForTests,
  captureSkinContactSheet,
  hasActiveSkinPreview,
  registerPreviewController,
  setPreviewCommand,
  type PreviewController,
} from "./captureService";

describe("preview capture registry", () => {
  beforeEach(() => __resetPreviewControllerForTests());

  it("reports a clear error before the 3D scene is ready", async () => {
    expect(hasActiveSkinPreview()).toBe(false);
    expect(setPreviewCommand({ view: "front" })).toBe(false);
    await expect(captureSkinContactSheet()).rejects.toThrow("3D 预览尚未就绪");
  });

  it("routes view commands and contact sheet capture to the mounted preview", async () => {
    const setPreview = vi.fn();
    const captureContactSheet = vi
      .fn<PreviewController["captureContactSheet"]>()
      .mockResolvedValue({
        base64: "cG5n",
        dataUrl: "data:image/png;base64,cG5n",
        mediaType: "image/png",
        width: 512,
        height: 640,
        views: ["front", "right", "back", "left"],
      });
    const unregister = registerPreviewController({
      captureContactSheet,
      setPreview,
    });

    expect(hasActiveSkinPreview()).toBe(true);
    expect(setPreviewCommand({ pose: "walk", view: "right" })).toBe(true);
    expect(setPreview).toHaveBeenCalledWith({ pose: "walk", view: "right" });

    await expect(
      captureSkinContactSheet({ views: ["front", "top"], tileWidth: 256 }),
    ).resolves.toMatchObject({ mediaType: "image/png", width: 512 });
    expect(captureContactSheet).toHaveBeenCalledWith({
      views: ["front", "top"],
      tileWidth: 256,
    });

    unregister();
    expect(hasActiveSkinPreview()).toBe(false);
  });

  it("does not let an older preview unregister a newer instance", () => {
    const firstCleanup = registerPreviewController({
      captureContactSheet: vi.fn(),
      setPreview: vi.fn(),
    });
    registerPreviewController({
      captureContactSheet: vi.fn(),
      setPreview: vi.fn(),
    });

    firstCleanup();
    expect(hasActiveSkinPreview()).toBe(true);
  });
});
