import { describe, expect, it } from "vite-plus/test";
import {
  formatContextWindow,
  formatContextWindowInput,
  formatModelCatalogLabel,
  normalizeModelCatalog,
  parseContextWindowInput,
  resolveModelContextWindow,
} from "./modelCatalog";

describe("modelCatalog", () => {
  it("formats context windows for UI", () => {
    expect(formatContextWindow(128_000)).toBe("128K");
    expect(formatContextWindow(1_048_576)).toBe("1M");
    expect(formatContextWindow(undefined)).toBeNull();
    expect(formatContextWindowInput(128_000)).toBe("128000");
    expect(
      formatModelCatalogLabel({ id: "gpt-4o", contextWindow: 128_000 }),
    ).toBe("gpt-4o · 128K");
  });

  it("parses manual context window input", () => {
    expect(parseContextWindowInput("")).toEqual({ ok: true, value: undefined });
    expect(parseContextWindowInput("128000")).toEqual({
      ok: true,
      value: 128_000,
    });
    expect(parseContextWindowInput("128k")).toEqual({
      ok: true,
      value: 128_000,
    });
    expect(parseContextWindowInput("1.5M")).toEqual({
      ok: true,
      value: 1_500_000,
    });
    expect(parseContextWindowInput("abc").ok).toBe(false);
    expect(parseContextWindowInput("10").ok).toBe(false);
  });

  it("reads context metadata from common provider shapes", () => {
    const catalog = normalizeModelCatalog({
      data: [
        { id: "alpha", context_window: 200_000 },
        { id: "beta", architecture: { context_length: 131_072 } },
        { id: "gpt-4o" },
        "manual-id",
      ],
    });

    expect(catalog).toEqual(
      expect.arrayContaining([
        { id: "alpha", contextWindow: 200_000 },
        { id: "beta", contextWindow: 131_072 },
        { id: "gpt-4o", contextWindow: 128_000 },
        { id: "manual-id", contextWindow: undefined },
      ]),
    );
    expect(resolveModelContextWindow("gpt-4o", catalog)).toBe(128_000);
  });
});
