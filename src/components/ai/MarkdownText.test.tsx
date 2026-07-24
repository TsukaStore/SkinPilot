import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { MarkdownText } from "./MarkdownText";

describe("MarkdownText", () => {
  it("renders emphasis, lists and code", () => {
    render(
      <MarkdownText
        text={[
          "已完成 **蓝色袖口**。",
          "",
          "- 正面",
          "- 背面",
          "",
          "颜色：`#55AADDFF`",
        ].join("\n")}
      />,
    );

    expect(screen.getByText("蓝色袖口").tagName).toBe("STRONG");
    expect(screen.getByText("正面")).toBeInTheDocument();
    expect(screen.getByText("#55AADDFF").tagName).toBe("CODE");
  });

  it("opens links in a new tab safely", () => {
    render(<MarkdownText text="见 [说明](https://example.com/docs)" />);
    const link = screen.getByRole("link", { name: "说明" });
    expect(link).toHaveAttribute("href", "https://example.com/docs");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer noopener");
  });
});
