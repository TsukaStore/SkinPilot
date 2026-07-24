import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createBlankSkin } from "../../skin/document";
import { getSurfaceSize, surfaceToUv, uvToSurface } from "../../skin/uv";
import { resetSkinStoreForTests, useSkinStore } from "../../store/skinStore";
import { EditorPanel } from "./EditorPanel";

function mockCanvas() {
  const context = {
    beginPath: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
    stroke: vi.fn(),
    strokeRect: vi.fn(),
    fillStyle: "",
    font: "",
    imageSmoothingEnabled: false,
    lineWidth: 1,
    strokeStyle: "",
    textBaseline: "top",
  } as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
  vi.spyOn(
    HTMLCanvasElement.prototype,
    "getBoundingClientRect",
  ).mockReturnValue({
    bottom: 180,
    height: 180,
    left: 0,
    right: 180,
    top: 0,
    width: 180,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

describe("EditorPanel", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockCanvas();
    resetSkinStoreForTests(createBlankSkin("classic"));
    useSkinStore.setState({
      activeLayer: "inner",
      brushSize: 1,
      color: "#3E9F65FF",
      editorMode: "part",
      future: [],
      history: [],
      isAiRunning: false,
      mirror: false,
      selectedSurface: { part: "head", layer: "inner", face: "front" },
      showInner: true,
      showOuter: true,
      tool: "pencil",
      zoom: 1,
    });
  });

  it("commits a pointer stroke as one history item", () => {
    render(<EditorPanel />);
    const canvas = screen.getByTestId("skin-editor-canvas");
    const revision = useSkinStore.getState().document.revision;

    fireEvent.pointerDown(canvas, {
      button: 0,
      clientX: 8,
      clientY: 8,
      pointerId: 1,
    });
    fireEvent.pointerMove(canvas, {
      button: 0,
      clientX: 30,
      clientY: 8,
      pointerId: 1,
    });
    fireEvent.pointerUp(canvas, {
      button: 0,
      clientX: 30,
      clientY: 8,
      pointerId: 1,
    });

    const state = useSkinStore.getState();
    const uv = surfaceToUv(state.selectedSurface, 0, 0, state.document.model);
    const offset = (uv.y * 64 + uv.x) * 4;
    expect(state.document.revision).toBeGreaterThan(revision);
    expect(Array.from(state.document.pixels.slice(offset, offset + 4))).toEqual(
      [62, 159, 101, 255],
    );
    expect(state.history).toHaveLength(1);
  });

  it("switches view and supports keyboard tools plus undo", () => {
    render(<EditorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "64×64 UV" }));
    expect(useSkinStore.getState().editorMode).toBe("uv");

    fireEvent.keyDown(window, { key: "2" });
    expect(useSkinStore.getState().tool).toBe("eraser");

    act(() => {
      useSkinStore
        .getState()
        .applyOperations([{ type: "pixel", x: 1, y: 1, color: "#FFFFFFFF" }]);
    });
    expect(useSkinStore.getState().history).toHaveLength(1);
    fireEvent.keyDown(window, { ctrlKey: true, key: "z" });
    expect(useSkinStore.getState().history).toHaveLength(0);
  });

  it("offers a lazily loaded part 3D editing mode", () => {
    render(<EditorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "部位 3D" }));
    expect(useSkinStore.getState().editorMode).toBe("part3d");
    expect(screen.getByText("正在装配部位 3D 画布…")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "旋转 3D 部位" }),
    ).toBeInTheDocument();
  });

  it("draws at a keyboard-controlled pixel cursor", () => {
    render(<EditorPanel />);
    const canvas = screen.getByTestId("skin-editor-canvas");

    fireEvent.focus(canvas);
    fireEvent.keyDown(canvas, { key: "ArrowRight" });
    fireEvent.keyDown(canvas, { key: "Enter" });

    const state = useSkinStore.getState();
    const uv = surfaceToUv(state.selectedSurface, 1, 0, state.document.model);
    const offset = (uv.y * 64 + uv.x) * 4;
    expect(Array.from(state.document.pixels.slice(offset, offset + 4))).toEqual(
      [62, 159, 101, 255],
    );
    expect(state.history).toHaveLength(1);
    expect(screen.getByText("已绘制UV 9 列、8 行")).toBeInTheDocument();
  });

  it("confirms keyboard lines with a start and end point", () => {
    render(<EditorPanel />);
    fireEvent.click(screen.getByTestId("tool-line"));
    const canvas = screen.getByTestId("skin-editor-canvas");
    fireEvent.focus(canvas);
    fireEvent.keyDown(canvas, { key: " " });
    expect(screen.getByText(/直线起点已设为/)).toBeInTheDocument();

    fireEvent.keyDown(canvas, { key: "ArrowRight" });
    fireEvent.keyDown(canvas, { key: "ArrowRight" });
    fireEvent.keyDown(canvas, { key: "Enter" });

    expect(useSkinStore.getState().history).toHaveLength(1);
    expect(screen.getByText(/已绘制直线/)).toBeInTheDocument();
  });

  it("keeps part-mode bucket fill inside the selected face", () => {
    useSkinStore.setState({ tool: "fill" });
    render(<EditorPanel />);
    fireEvent.pointerDown(screen.getByTestId("skin-editor-canvas"), {
      button: 0,
      clientX: 8,
      clientY: 8,
      pointerId: 1,
    });

    const pixels = useSkinStore.getState().document.pixels;
    let opaquePixels = 0;
    for (let offset = 3; offset < pixels.length; offset += 4) {
      if (pixels[offset] > 0) opaquePixels += 1;
    }
    expect(opaquePixels).toBe(64);
  });

  it("mirrors bucket fill in the UV view", () => {
    act(() => {
      useSkinStore
        .getState()
        .applyOperations([{ type: "pixel", x: 8, y: 8, color: "#FFFFFFFF" }]);
      useSkinStore.setState({
        editorMode: "uv",
        future: [],
        history: [],
        mirror: true,
        tool: "fill",
      });
    });
    render(<EditorPanel />);

    fireEvent.pointerDown(screen.getByTestId("skin-editor-canvas"), {
      button: 0,
      clientX: 24,
      clientY: 24,
      pointerId: 1,
    });

    const state = useSkinStore.getState();
    const owner = uvToSurface(8, 8, state.document.model, "inner")[0]!;
    const size = getSurfaceSize(owner.surface, state.document.model);
    const mirrored = surfaceToUv(
      owner.surface,
      size.width - owner.x - 1,
      owner.y,
      state.document.model,
    );
    for (const point of [{ x: 8, y: 8 }, mirrored]) {
      const offset = (point.y * 64 + point.x) * 4;
      expect(
        Array.from(state.document.pixels.slice(offset, offset + 4)),
      ).toEqual([62, 159, 101, 255]);
    }
  });

  it("offers visible zoom controls and a one-pointer pan mode", () => {
    render(<EditorPanel />);
    const canvas = screen.getByTestId("skin-editor-canvas");

    expect(screen.getByText("按住 Shift 拖动可平移")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "放大画布" }));
    expect(useSkinStore.getState().zoom).toBe(1.25);
    fireEvent.click(screen.getByRole("button", { name: "复位画布缩放和平移" }));
    expect(useSkinStore.getState().zoom).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "抓手平移画布" }));
    expect(screen.getByTestId("pan-toggle")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("抓手已开启，拖动可平移")).toBeInTheDocument();
    fireEvent.pointerDown(canvas, {
      button: 0,
      clientX: 10,
      clientY: 10,
      pointerId: 1,
      pointerType: "touch",
    });
    fireEvent.pointerMove(canvas, {
      button: 0,
      clientX: 30,
      clientY: 20,
      pointerId: 1,
      pointerType: "touch",
    });
    expect(canvas).toHaveStyle({
      transform: "translate(20px, 10px) scale(1)",
    });
  });

  it("locks manual drawing controls while an AI transaction runs", () => {
    act(() => useSkinStore.getState().beginAiTransaction());
    render(<EditorPanel />);
    const revision = useSkinStore.getState().document.revision;
    expect(screen.getByText("AI 正在落笔，手工绘制已暂停")).toBeInTheDocument();
    expect(screen.getByTestId("tool-pencil")).toBeDisabled();
    const canvas = screen.getByTestId("skin-editor-canvas");
    fireEvent.focus(canvas);
    fireEvent.keyDown(canvas, { key: "Enter" });
    expect(useSkinStore.getState().document.revision).toBe(revision);
    expect(screen.getByText("AI 正在落笔，键盘绘制已暂停")).toBeInTheDocument();
    act(() => {
      useSkinStore.getState().rollbackAiTransaction();
    });
  });
});
