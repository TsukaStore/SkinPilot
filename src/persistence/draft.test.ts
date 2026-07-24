import { beforeEach, describe, expect, it } from "vite-plus/test";
import { createBlankSkin, getPixel, setPixel } from "../skin/document";
import {
  createDraftAutosaver,
  deleteDraft,
  restoreDraft,
  saveDraft,
} from "./draft";

describe("single local draft", () => {
  beforeEach(async () => deleteDraft());

  it("round-trips PNG pixels, model and safe editor metadata", async () => {
    const document = createBlankSkin("slim", 128);
    setPixel(document.pixels, 112, 124, "#ABCDEF42");
    await saveDraft(document, {
      editorMode: "uv",
      activeLayer: "outer",
      selectedSurface: { part: "leftArm", layer: "outer", face: "back" },
    });
    const draft = await restoreDraft();
    expect(draft).not.toBeNull();
    expect(draft?.document.model).toBe("slim");
    expect(draft?.document.size).toBe(128);
    expect(getPixel(draft!.document, 112, 124)).toBe("#ABCDEF42");
    expect(draft?.metadata.selectedSurface).toEqual({
      part: "leftArm",
      layer: "outer",
      face: "back",
    });
  });

  it("strips unknown metadata such as keys before IndexedDB storage", async () => {
    const unsafe = {
      editorMode: "part",
      apiKey: "must-never-persist",
    } as never;
    await saveDraft(createBlankSkin(), unsafe);
    const restored = await restoreDraft();
    expect(restored?.metadata).toEqual({ editorMode: "part" });
    expect(JSON.stringify(restored)).not.toContain("must-never-persist");
  });

  it("restores the part 3D editor mode", async () => {
    await saveDraft(createBlankSkin(), { editorMode: "part3d" });
    expect((await restoreDraft())?.metadata.editorMode).toBe("part3d");
  });

  it("debounces saves and flushes the latest document", async () => {
    const first = createBlankSkin();
    const second = createBlankSkin();
    setPixel(first.pixels, 1, 1, "#111111FF");
    setPixel(second.pixels, 1, 1, "#222222FF");
    const autosaver = createDraftAutosaver(10_000);
    autosaver.schedule(first);
    autosaver.schedule(second);
    await autosaver.flush();
    expect(getPixel((await restoreDraft())!.document, 1, 1)).toBe("#222222FF");
  });
});
