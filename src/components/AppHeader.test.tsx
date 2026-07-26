import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { createBlankSkin } from "../skin/document";
import { exportSkinPng } from "../skin/png";
import { resetSkinStoreForTests, useSkinStore } from "../store/skinStore";
import { AppHeader } from "./AppHeader";

describe("AppHeader", () => {
  beforeEach(() => {
    resetSkinStoreForTests(createBlankSkin("classic"));
    useSkinStore.setState({
      draftStatus: "saved",
      isAiRunning: false,
      autosaveEnabled: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("imports a PNG and infers its model instead of forcing the old model", async () => {
    const png = await exportSkinPng(createBlankSkin("slim"));
    Object.defineProperty(png, "name", { value: "alex.png" });
    render(<AppHeader onNotify={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("导入 PNG 皮肤"), {
      target: { files: [png] },
    });

    await waitFor(() =>
      expect(useSkinStore.getState().document.model).toBe("slim"),
    );
  });

  it("imports a Java player skin by player ID", async () => {
    const png = await exportSkinPng(createBlankSkin("slim"));
    const textureMetadata = btoa(
      JSON.stringify({
        textures: { SKIN: { metadata: { model: "slim" } } },
      }),
    );
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              player: {
                username: "Test_Player",
                skin_texture:
                  "https://textures.minecraft.net/texture/abcdef123456",
                properties: [{ name: "textures", value: textureMetadata }],
              },
            },
          }),
          { headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(png, { headers: { "Content-Type": "image/png" } }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const onNotify = vi.fn();
    render(<AppHeader onNotify={onNotify} />);

    fireEvent.click(screen.getByLabelText("导入"));
    fireEvent.change(screen.getByLabelText("Java 版玩家 ID 或 UUID"), {
      target: { value: "Test_Player" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "获取 Java 版玩家皮肤" }),
    );

    await waitFor(() =>
      expect(useSkinStore.getState().document.model).toBe("slim"),
    );
    expect(onNotify).toHaveBeenCalledWith(
      "已导入 Test_Player 的 Java 版皮肤",
      "success",
    );
  });

  it("keeps the model switch out of the header", () => {
    render(<AppHeader onNotify={vi.fn()} />);

    expect(screen.queryByLabelText("3D 角色体型")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "AI 连接设置" }),
    ).not.toBeInTheDocument();
  });

  it("links to the public GitHub repository", () => {
    render(<AppHeader onNotify={vi.fn()} />);

    expect(
      screen.getByRole("link", {
        name: "在 GitHub 查看 SkinPilot 源代码",
      }),
    ).toHaveAttribute("href", "https://github.com/TsukaStore/SkinPilot");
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

  it("creates a 128x128 HD skin and exposes native-size export", () => {
    render(<AppHeader onNotify={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /HD 空白皮肤/ }));

    expect(useSkinStore.getState().document.size).toBe(128);
    expect(screen.getByLabelText("导出 128×128 PNG 皮肤")).toBeInTheDocument();
    expect(screen.getByLabelText("导出基岩版皮肤包")).toBeInTheDocument();
  });

  it("disables document replacement during an AI run", () => {
    act(() => useSkinStore.getState().beginAiTransaction());
    render(<AppHeader onNotify={vi.fn()} />);

    expect(screen.getByLabelText("导入 PNG 皮肤")).toBeDisabled();
    expect(screen.getByLabelText("导入 SkinPilot 项目")).toBeDisabled();
    expect(screen.getByText("新建").closest("summary")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByText("导入").closest("summary")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    act(() => {
      useSkinStore.getState().rollbackAiTransaction();
    });
  });

  it("offers project import and export actions", () => {
    render(<AppHeader onNotify={vi.fn()} />);
    expect(screen.getByLabelText("导入")).toBeInTheDocument();
    expect(screen.getByLabelText("导出")).toBeInTheDocument();
    expect(screen.getAllByText("SkinPilot 项目").length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it("keeps only one topbar popover open at a time", () => {
    render(<AppHeader onNotify={vi.fn()} />);
    const newMenu = screen
      .getByLabelText("新建皮肤")
      .closest("details") as HTMLDetailsElement;
    const importMenu = screen
      .getByLabelText("导入")
      .closest("details") as HTMLDetailsElement;
    const exportMenu = screen
      .getByLabelText("导出")
      .closest("details") as HTMLDetailsElement;

    const openViaToggle = (details: HTMLDetailsElement) => {
      details.open = true;
      fireEvent(
        details,
        new Event("toggle", { bubbles: true, cancelable: false }),
      );
    };

    openViaToggle(newMenu);
    expect(newMenu).toHaveAttribute("open");

    openViaToggle(importMenu);
    expect(importMenu).toHaveAttribute("open");
    expect(newMenu).not.toHaveAttribute("open");

    openViaToggle(exportMenu);
    expect(exportMenu).toHaveAttribute("open");
    expect(importMenu).not.toHaveAttribute("open");
    expect(newMenu).not.toHaveAttribute("open");
  });

  it("closes the open popover when clicking outside or pressing Escape", () => {
    render(<AppHeader onNotify={vi.fn()} />);
    const newMenu = screen
      .getByLabelText("新建皮肤")
      .closest("details") as HTMLDetailsElement;

    newMenu.open = true;
    fireEvent(
      newMenu,
      new Event("toggle", { bubbles: true, cancelable: false }),
    );
    expect(newMenu).toHaveAttribute("open");

    fireEvent.pointerDown(document.body);
    expect(newMenu).not.toHaveAttribute("open");

    newMenu.open = true;
    fireEvent(
      newMenu,
      new Event("toggle", { bubbles: true, cancelable: false }),
    );
    expect(newMenu).toHaveAttribute("open");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(newMenu).not.toHaveAttribute("open");
  });
});
