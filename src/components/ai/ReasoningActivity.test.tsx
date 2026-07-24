import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vite-plus/test";
import { ReasoningActivity } from "./ReasoningActivity";

describe("ReasoningActivity", () => {
  it("流式思考默认折叠，完成后仍保持折叠", () => {
    const { rerender } = render(
      <ReasoningActivity
        part={{ type: "reasoning", text: "先检查四个方向", state: "streaming" }}
      />,
    );

    const toggle = screen.getByRole("button", { name: /模型思考摘要/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("先检查四个方向")).not.toBeVisible();

    rerender(
      <ReasoningActivity
        part={{ type: "reasoning", text: "先检查四个方向", state: "done" }}
      />,
    );

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("先检查四个方向")).not.toBeVisible();
  });

  it("流式更新和完成状态不会覆盖用户的展开选择", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ReasoningActivity
        part={{ type: "reasoning", text: "检查轮廓", state: "streaming" }}
      />,
    );
    const toggle = screen.getByRole("button", { name: /模型思考摘要/ });

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    rerender(
      <ReasoningActivity
        part={{
          type: "reasoning",
          text: "检查轮廓并比较配色",
          state: "streaming",
        }}
      />,
    );
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    rerender(
      <ReasoningActivity
        part={{
          type: "reasoning",
          text: "检查轮廓并比较配色",
          state: "done",
        }}
      />,
    );
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("完成但没有摘要文本时不渲染空卡片", () => {
    const { container } = render(
      <ReasoningActivity
        part={{ type: "reasoning", text: "", state: "done" }}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
