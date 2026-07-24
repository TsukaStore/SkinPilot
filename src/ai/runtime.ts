import {
  captureSkinContactSheet,
  setPreviewCommand,
} from "../components/preview/captureService";
import type { SkinModel, SkinOperation, SkinSize } from "../skin/types";
import { useSkinStore } from "../store/skin-store";
import { appendUVAtlas } from "./contactSheet";
import type {
  CaptureOptions,
  CaptureResult,
  PreviewCommand,
} from "./previewBridge";

export type ApplyOperationsResult = {
  affectedPixels: number;
  revision: number;
};

export type SkinAgentRuntime = {
  getRevision: () => number;
  getModelType: () => SkinModel;
  getSkinSize: () => SkinSize;
  getPixels: () => Uint8ClampedArray;
  beginTransaction: () => void;
  commitTransaction: () => void;
  undoTransaction: () => void;
  applyOperations: (
    operations: SkinOperation[],
  ) => ApplyOperationsResult | Promise<ApplyOperationsResult>;
  setModelType: (model: SkinModel) => void | Promise<void>;
  captureContactSheet: (options: CaptureOptions) => Promise<CaptureResult>;
  setPreview: (command: PreviewCommand) => void | Promise<void>;
};

export function createBrowserSkinRuntime(): SkinAgentRuntime {
  const state = () => useSkinStore.getState();

  return {
    getRevision: () => state().document.revision,
    getModelType: () => state().document.model,
    getSkinSize: () => state().document.size,
    getPixels: () => new Uint8ClampedArray(state().document.pixels),
    beginTransaction: () => {
      state().beginAiTransaction();
    },
    commitTransaction: () => {
      state().commitAiTransaction();
    },
    undoTransaction: () => {
      if (!state().undoAiTransaction()) {
        throw new Error("没有可撤销的 AI 修改。");
      }
    },
    applyOperations: (operations) => {
      const affectedPixels = state().applyOperations(operations, "ai");
      return {
        affectedPixels,
        revision: state().document.revision,
      };
    },
    setModelType: (model) => {
      state().setModelType(model, "ai");
    },
    captureContactSheet: async (options) => {
      const captured = await captureSkinContactSheet({
        views: options.views,
        includeUV: false,
      });
      const normalized: CaptureResult = {
        base64: captured.base64,
        mediaType: "image/png",
        width: captured.width,
        height: captured.height,
      };
      return options.includeUV
        ? appendUVAtlas(
            normalized,
            state().document.pixels,
            state().document.size,
          )
        : normalized;
    },
    setPreview: (command) => {
      if (!setPreviewCommand(command)) {
        throw new Error("3D 预览尚未就绪，无法切换检查视角。");
      }
    },
  };
}
