import { create } from "zustand";
import {
  createDraftAutosaver,
  restoreDraft,
  type DraftMetadata,
} from "../persistence/draft";
import { normalizeRgbaHex } from "../skin/color";
import {
  cloneSkinDocument,
  createBlankSkin,
  documentsEqual,
} from "../skin/document";
import { createDefaultSkin } from "../skin/defaultSkins";
import { applySkinOperations } from "../skin/operations";
import { exportSkinPng, importSkinPng } from "../skin/png";
import type {
  DrawOrigin,
  RgbaHex,
  SkinDocument,
  SkinLayer,
  SkinModel,
  SkinOperation,
  SurfaceRef,
} from "../skin/types";

export type EditorMode = "part" | "part3d" | "uv";
export type EditorTool =
  | "pencil"
  | "eraser"
  | "eyedropper"
  | "fill"
  | "line"
  | "rectangle";
export type BrushSize = 1 | 2 | 4;
export type DraftStatus = "loading" | "saving" | "saved" | "error";

export interface HistoryEntry {
  document: SkinDocument;
  source: DrawOrigin | "system";
  label?: string;
}

type OriginArgument = DrawOrigin | { source: DrawOrigin };

export interface SkinStoreState {
  document: SkinDocument;
  selectedSurface: SurfaceRef;
  editorMode: EditorMode;
  tool: EditorTool;
  color: RgbaHex;
  recentColors: RgbaHex[];
  brushSize: BrushSize;
  activeLayer: SkinLayer;
  showInner: boolean;
  showOuter: boolean;
  mirror: boolean;
  zoom: number;
  pan: { x: number; y: number };
  isAiRunning: boolean;
  draftStatus: DraftStatus;
  history: HistoryEntry[];
  future: HistoryEntry[];
  strokeBase: SkinDocument | null;
  aiTransactionBase: SkinDocument | null;

  setSelectedSurface(surface: SurfaceRef): void;
  setEditorMode(mode: EditorMode): void;
  setTool(tool: EditorTool): void;
  setColor(color: RgbaHex): void;
  setBrushSize(size: BrushSize): void;
  setActiveLayer(layer: SkinLayer): void;
  toggleLayer(layer: SkinLayer): void;
  setMirror(mirror: boolean): void;
  setZoom(zoom: number): void;
  setPan(pan: { x: number; y: number }): void;
  setIsAiRunning(running: boolean): void;
  applyOperations(
    operations: readonly SkinOperation[],
    origin?: OriginArgument,
  ): number;
  beginStroke(): void;
  commitStroke(): boolean;
  undo(): boolean;
  redo(): boolean;
  setModelType(model: SkinModel, origin?: OriginArgument): void;
  loadDocument(document: SkinDocument): void;
  newBlank(model?: SkinModel): void;
  newDefault(model?: SkinModel): void;
  importPng(blob: Blob, model?: SkinModel): Promise<void>;
  exportPng(): Promise<Blob>;
  hydrateDraft(): Promise<boolean>;
  beginAiTransaction(): void;
  commitAiTransaction(): boolean;
  rollbackAiTransaction(): boolean;
  undoAiTransaction(): boolean;
  beginAITransaction(): void;
  commitAITransaction(): boolean;
  rollbackAITransaction(): boolean;
  undoLastAI(): boolean;
}

const MAX_HISTORY = 100;
const initialSurface: SurfaceRef = {
  part: "head",
  layer: "inner",
  face: "front",
};

export const useSkinStore = create<SkinStoreState>((set, get) => ({
  document: createDefaultSkin(),
  selectedSurface: initialSurface,
  editorMode: "part",
  tool: "pencil",
  color: "#3E9F65FF",
  recentColors: [
    "#3E9F65FF",
    "#E36F45FF",
    "#62B7EFFF",
    "#F2B88FFF",
    "#29333DFF",
  ],
  brushSize: 1,
  activeLayer: "inner",
  showInner: true,
  showOuter: true,
  mirror: false,
  zoom: 1,
  pan: { x: 0, y: 0 },
  isAiRunning: false,
  draftStatus: "loading",
  history: [],
  future: [],
  strokeBase: null,
  aiTransactionBase: null,

  setSelectedSurface: (surface) =>
    set({ selectedSurface: { ...surface }, activeLayer: surface.layer }),
  setEditorMode: (editorMode) => set({ editorMode }),
  setTool: (tool) => set({ tool }),
  setColor: (value) => {
    const color = normalizeRgbaHex(value);
    set((state) => ({
      color,
      recentColors: [
        color,
        ...state.recentColors.filter((candidate) => candidate !== color),
      ].slice(0, 8),
    }));
  },
  setBrushSize: (brushSize) => {
    if (![1, 2, 4].includes(brushSize))
      throw new RangeError(`笔刷大小仅支持 1、2、4，收到：${brushSize}`);
    set({ brushSize });
  },
  setActiveLayer: (activeLayer) =>
    set((state) => ({
      activeLayer,
      selectedSurface: { ...state.selectedSurface, layer: activeLayer },
    })),
  toggleLayer: (layer) =>
    set((state) =>
      layer === "inner"
        ? { showInner: !state.showInner }
        : { showOuter: !state.showOuter },
    ),
  setMirror: (mirror) => set({ mirror }),
  setZoom: (zoom) => {
    if (!Number.isFinite(zoom)) throw new RangeError("缩放值必须是有限数字。");
    set({ zoom: Math.min(24, Math.max(0.5, zoom)) });
  },
  setPan: (pan) => {
    if (!Number.isFinite(pan.x) || !Number.isFinite(pan.y))
      throw new RangeError("平移坐标必须是有限数字。");
    set({ pan: { ...pan } });
  },
  setIsAiRunning: (isAiRunning) => set({ isAiRunning }),

  applyOperations: (operations, originArgument = "manual") => {
    const origin = readOrigin(originArgument);
    const state = get();
    if (state.isAiRunning && origin === "manual")
      throw new Error("AI 正在绘制，手工落笔已暂停。");
    const result = applySkinOperations(state.document, operations);
    if (result.affectedPixels === 0) return 0;

    const shouldRecordImmediately =
      (origin === "manual" && !state.strokeBase) ||
      (origin === "ai" && !state.aiTransactionBase);
    set({
      document: result.document,
      history: shouldRecordImmediately
        ? pushHistory(state.history, snapshotEntry(state.document, origin))
        : state.history,
      future: shouldRecordImmediately ? [] : state.future,
    });
    return result.affectedPixels;
  },

  beginStroke: () => {
    const state = get();
    if (state.isAiRunning) throw new Error("AI 正在绘制，手工落笔已暂停。");
    if (!state.strokeBase)
      set({ strokeBase: cloneSkinDocument(state.document) });
  },
  commitStroke: () => {
    const state = get();
    if (!state.strokeBase) return false;
    const changed = !documentsEqual(state.strokeBase, state.document);
    set({
      strokeBase: null,
      history: changed
        ? pushHistory(
            state.history,
            snapshotEntry(state.strokeBase, "manual", "笔划"),
          )
        : state.history,
      future: changed ? [] : state.future,
    });
    return changed;
  },

  undo: () => performUndo(get, set),
  redo: () => performRedo(get, set),

  setModelType: (model, originArgument = "manual") => {
    const state = get();
    if (state.document.model === model) return;
    const origin = readOrigin(originArgument);
    if (state.isAiRunning && origin === "manual")
      throw new Error("AI 正在绘制，无法切换体型。");
    const next = {
      ...cloneSkinDocument(state.document),
      model,
      revision: state.document.revision + 1,
    };
    const shouldRecordImmediately =
      (origin === "manual" && !state.strokeBase) ||
      (origin === "ai" && !state.aiTransactionBase);
    set({
      document: next,
      history: shouldRecordImmediately
        ? pushHistory(
            state.history,
            snapshotEntry(state.document, origin, "切换体型"),
          )
        : state.history,
      future: shouldRecordImmediately ? [] : state.future,
    });
  },

  loadDocument: (document) => {
    if (get().isAiRunning)
      throw new Error("AI 正在绘制，请先停止后再替换当前皮肤。");
    set({
      document: cloneSkinDocument(document),
      history: [],
      future: [],
      strokeBase: null,
      aiTransactionBase: null,
      isAiRunning: false,
    });
  },
  newBlank: (model = get().document.model) =>
    get().loadDocument(createBlankSkin(model)),
  newDefault: (model = get().document.model) =>
    get().loadDocument(createDefaultSkin(model)),
  importPng: async (blob, model) =>
    get().loadDocument(await importSkinPng(blob, model)),
  exportPng: () => exportSkinPng(get().document),
  hydrateDraft: async () => {
    const initialDocument = get().document;
    const initialMetadata = metadataKey(get());
    const draft = await restoreDraft();
    if (!draft) return false;
    if (
      get().isAiRunning ||
      get().document !== initialDocument ||
      metadataKey(get()) !== initialMetadata
    )
      return false;
    get().loadDocument(draft.document);
    set({
      selectedSurface: draft.metadata.selectedSurface ?? initialSurface,
      activeLayer:
        draft.metadata.activeLayer ??
        draft.metadata.selectedSurface?.layer ??
        "inner",
      editorMode: draft.metadata.editorMode ?? "part",
    });
    return true;
  },

  beginAiTransaction: () => beginAiTransaction(get, set),
  commitAiTransaction: () => commitAiTransaction(get, set),
  rollbackAiTransaction: () => rollbackAiTransaction(get, set),
  undoAiTransaction: () => undoAiTransaction(get, set),
  beginAITransaction: () => beginAiTransaction(get, set),
  commitAITransaction: () => commitAiTransaction(get, set),
  rollbackAITransaction: () => rollbackAiTransaction(get, set),
  undoLastAI: () => undoAiTransaction(get, set),
}));

type GetState = () => SkinStoreState;
type SetState = (
  partial:
    | Partial<SkinStoreState>
    | ((state: SkinStoreState) => Partial<SkinStoreState>),
) => void;

function beginAiTransaction(get: GetState, set: SetState): void {
  const state = get();
  if (state.aiTransactionBase) throw new Error("已有 AI 修改事务正在进行。");
  if (state.strokeBase) state.commitStroke();
  const current = get();
  set({
    aiTransactionBase: cloneSkinDocument(current.document),
    isAiRunning: true,
  });
}

function commitAiTransaction(get: GetState, set: SetState): boolean {
  const state = get();
  if (!state.aiTransactionBase) {
    set({ isAiRunning: false });
    return false;
  }
  const changed = !documentsEqual(state.aiTransactionBase, state.document);
  set({
    aiTransactionBase: null,
    isAiRunning: false,
    history: changed
      ? pushHistory(
          state.history,
          snapshotEntry(state.aiTransactionBase, "ai", "AI 设计轮次"),
        )
      : state.history,
    future: changed ? [] : state.future,
  });
  return changed;
}

function rollbackAiTransaction(get: GetState, set: SetState): boolean {
  const state = get();
  if (!state.aiTransactionBase) {
    set({ isAiRunning: false });
    return false;
  }
  const changed = !documentsEqual(state.aiTransactionBase, state.document);
  set({
    document: changed
      ? restoreWithNewRevision(state.aiTransactionBase, state.document.revision)
      : state.document,
    aiTransactionBase: null,
    isAiRunning: false,
  });
  return changed;
}

function undoAiTransaction(get: GetState, set: SetState): boolean {
  const state = get();
  if (state.aiTransactionBase) return rollbackAiTransaction(get, set);
  if (state.history.at(-1)?.source !== "ai") return false;
  return performUndo(get, set);
}

function performUndo(get: GetState, set: SetState): boolean {
  const state = get();
  if (state.isAiRunning || state.strokeBase || state.history.length === 0)
    return false;
  const previous = state.history.at(-1)!;
  set({
    document: restoreWithNewRevision(
      previous.document,
      state.document.revision,
    ),
    history: state.history.slice(0, -1),
    future: pushHistory(
      state.future,
      snapshotEntry(state.document, previous.source, previous.label),
    ),
  });
  return true;
}

function performRedo(get: GetState, set: SetState): boolean {
  const state = get();
  if (state.isAiRunning || state.strokeBase || state.future.length === 0)
    return false;
  const next = state.future.at(-1)!;
  set({
    document: restoreWithNewRevision(next.document, state.document.revision),
    history: pushHistory(
      state.history,
      snapshotEntry(state.document, next.source, next.label),
    ),
    future: state.future.slice(0, -1),
  });
  return true;
}

function restoreWithNewRevision(
  snapshot: SkinDocument,
  currentRevision: number,
): SkinDocument {
  return {
    pixels: new Uint8ClampedArray(snapshot.pixels),
    model: snapshot.model,
    revision: currentRevision + 1,
  };
}

function snapshotEntry(
  document: SkinDocument,
  source: HistoryEntry["source"],
  label?: string,
): HistoryEntry {
  return { document: cloneSkinDocument(document), source, label };
}

function pushHistory(
  history: HistoryEntry[],
  entry: HistoryEntry,
): HistoryEntry[] {
  return [...history, entry].slice(-MAX_HISTORY);
}

function readOrigin(origin: OriginArgument): DrawOrigin {
  return typeof origin === "string" ? origin : origin.source;
}

export async function initializeDraftPersistence(): Promise<() => void> {
  const initialDocument = useSkinStore.getState().document;
  const initialMetadata = metadataKey(useSkinStore.getState());
  try {
    const restored = await useSkinStore.getState().hydrateDraft();
    const current = useSkinStore.getState();
    useSkinStore.setState({ draftStatus: "saved" });
    return bindDraftAutosave(
      450,
      !restored &&
        (current.document !== initialDocument ||
          metadataKey(current) !== initialMetadata),
    );
  } catch (error) {
    useSkinStore.setState({ draftStatus: "error" });
    throw error;
  }
}

export function bindDraftAutosave(
  delayMilliseconds = 450,
  saveInitial = false,
): () => void {
  const autosaver = createDraftAutosaver(delayMilliseconds, {
    onSaved: () => useSkinStore.setState({ draftStatus: "saved" }),
    onError: () => useSkinStore.setState({ draftStatus: "error" }),
  });
  let previousDocument = useSkinStore.getState().document;
  let previousMetadata = metadataKey(useSkinStore.getState());
  const unsubscribe = useSkinStore.subscribe((state) => {
    const nextMetadata = metadataKey(state);
    if (
      state.document === previousDocument &&
      nextMetadata === previousMetadata
    )
      return;
    previousDocument = state.document;
    previousMetadata = nextMetadata;
    const metadata: DraftMetadata = {
      selectedSurface: state.selectedSurface,
      editorMode: state.editorMode,
      activeLayer: state.activeLayer,
    };
    useSkinStore.setState({ draftStatus: "saving" });
    autosaver.schedule(state.document, metadata);
  });
  if (saveInitial) {
    const state = useSkinStore.getState();
    useSkinStore.setState({ draftStatus: "saving" });
    autosaver.schedule(state.document, {
      selectedSurface: state.selectedSurface,
      editorMode: state.editorMode,
      activeLayer: state.activeLayer,
    });
  }
  return () => {
    unsubscribe();
    void autosaver.flush().catch(() => undefined);
  };
}

function metadataKey(state: SkinStoreState): string {
  const { part, layer, face } = state.selectedSurface;
  return `${part}:${layer}:${face}:${state.editorMode}:${state.activeLayer}`;
}

export function resetSkinStoreForTests(
  document: SkinDocument = createBlankSkin(),
): void {
  useSkinStore.getState().loadDocument(document);
}
