import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBlankSkin } from "../skin/document";
import { exportSkinPng } from "../skin/png";
import { resetSkinStoreForTests, useSkinStore } from "../store/skinStore";
import { AppHeader } from "./AppHeader";

describe("AppHeader", () => {
  beforeEach(() => {
    resetSkinStoreForTests(createBlankSkin("classic"));
    useSkinStore.setState({ draftStatus: "saved", isAiRunning: false });
  });

  it("imports a PNG and infers its model instead of forcing the old model", async () => {
    const png = await exportSkinPng(createBlankSkin("slim"));
    Object.defineProperty(png, "name", { value: "alex.png" });
    render(<AppHeader onNotify={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("导入 64×64 PNG 皮肤"), {
      target: { files: [png] },
    });

    await waitFor(() =>
      expect(useSkinStore.getState().document.model).toBe("slim"),
    );
  });

  it("keeps the model switch out of the header", () => {
    render(<AppHeader onNotify={vi.fn()} />);

    expect(screen.queryByLabelText("3D 角色体型")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "AI 连接设置" }),
    ).not.toBeInTheDocument();
  });

  it("creates the matching Steve and Alex default skins", () => {
    render(<AppHeader onNotify={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /Alex 默认皮肤/ }));
    const alexPixels = useSkinStore.getState().document.pixels;
    expect(useSkinStore.getState().document.model).toBe("slim");

    fireEvent.click(screen.getByRole("button", { name: /Steve 默认皮肤/ }));
    expect(useSkinStore.getState().document.model).toBe("classic");
    expect(useSkinStore.getState().document.pixels).not.toEqual(alexPixels);
  });

  it("disables document replacement during an AI run", () => {
    act(() => useSkinStore.getState().beginAiTransaction());
    render(<AppHeader onNotify={vi.fn()} />);

    expect(
      screen.getByRole("button", { name: "选择并导入 64×64 PNG 皮肤" }),
    ).toBeDisabled();
    expect(screen.getByText("新建").closest("summary")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    act(() => {
      useSkinStore.getState().rollbackAiTransaction();
    });
  });
});
