import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createBlankSkin } from "../skin/document";
import type { SkinDocument } from "../skin/types";
import { resetSkinStoreForTests, useSkinStore } from "../store/skinStore";
import { PreviewPanel } from "./PreviewPanel";

vi.mock("./preview/SkinPreview", () => ({
  SkinPreview: ({
    ariaLabel = "皮肤 3D 实时预览",
    document,
    registerAsPrimary = true,
    view,
  }: {
    ariaLabel?: string;
    document: SkinDocument;
    registerAsPrimary?: boolean;
    view?: string;
  }) => (
    <div
      aria-label={ariaLabel}
      data-model={document.model}
      data-primary={String(registerAsPrimary)}
      data-revision={document.revision}
      data-view={view}
    />
  ),
}));

describe("PreviewPanel diff preview", () => {
  beforeEach(() => {
    resetSkinStoreForTests(createBlankSkin("classic"));
    useSkinStore.setState({
      aiTransactionBase: null,
      future: [],
      history: [],
      isAiRunning: false,
      strokeBase: null,
    });
  });

  it("keeps diff disabled until the skin has a comparable change", () => {
    render(<PreviewPanel />);

    expect(
      screen.getByRole("button", { name: "打开修改前后对比" }),
    ).toBeDisabled();
    expect(screen.getByLabelText("皮肤 3D 实时预览")).toBeInTheDocument();
    expect(screen.queryByLabelText("改动前 3D 预览")).not.toBeInTheDocument();
  });

  it("shows the previous and current documents and synchronizes preset views", async () => {
    act(() => {
      useSkinStore
        .getState()
        .applyOperations([{ type: "pixel", x: 1, y: 1, color: "#E36F45FF" }]);
    });
    const user = userEvent.setup();
    render(<PreviewPanel />);

    await user.click(screen.getByRole("button", { name: "打开修改前后对比" }));

    expect(
      screen.getByRole("heading", { name: "修改前后对比" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1 个像素变化")).toBeInTheDocument();
    expect(screen.getByText(/1 个像素变化 · 最近一次修改/)).toBeInTheDocument();
    const before = screen.getByLabelText("改动前 3D 预览");
    const after = screen.getByLabelText("改动后 3D 预览");
    expect(before).toHaveAttribute("data-primary", "false");
    expect(after).toHaveAttribute("data-primary", "true");

    await user.click(
      within(screen.getByRole("group", { name: "Diff 预览视角" })).getByRole(
        "button",
        { name: "正面视角" },
      ),
    );
    expect(before).toHaveAttribute("data-view", "front");
    expect(after).toHaveAttribute("data-view", "front");

    await user.click(screen.getByRole("button", { name: "关闭修改前后对比" }));
    expect(screen.getByLabelText("皮肤 3D 实时预览")).toBeInTheDocument();
    expect(screen.queryByLabelText("改动前 3D 预览")).not.toBeInTheDocument();
  });

  it("treats a model-only change as a valid diff", async () => {
    act(() => useSkinStore.getState().setModelType("slim"));
    const user = userEvent.setup();
    render(<PreviewPanel />);

    await user.click(screen.getByRole("button", { name: "打开修改前后对比" }));

    expect(screen.getByText("体型变化")).toBeInTheDocument();
    expect(screen.getByText(/体型变化 · 切换体型/)).toBeInTheDocument();
    expect(screen.getByLabelText("改动前 3D 预览")).toHaveAttribute(
      "data-model",
      "classic",
    );
    expect(screen.getByLabelText("改动后 3D 预览")).toHaveAttribute(
      "data-model",
      "slim",
    );
  });
});
