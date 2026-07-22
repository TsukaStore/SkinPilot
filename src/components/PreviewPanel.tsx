import { useState } from "react";
import { SkinPreview } from "./preview/SkinPreview";
import type { PreviewPose, PreviewView } from "./preview/captureService";
import { useSkinStore } from "../store/skinStore";
import { Icon } from "./ui/Icon";

const PART_LABELS = {
  head: "头部",
  body: "身体",
  rightArm: "右臂",
  leftArm: "左臂",
  rightLeg: "右腿",
  leftLeg: "左腿",
} as const;

export function PreviewPanel({
  mobileActive = false,
}: {
  mobileActive?: boolean;
}) {
  const document = useSkinStore((state) => state.document);
  const selectedSurface = useSkinStore((state) => state.selectedSurface);
  const editorMode = useSkinStore((state) => state.editorMode);
  const showInner = useSkinStore((state) => state.showInner);
  const showOuter = useSkinStore((state) => state.showOuter);
  const activeLayer = useSkinStore((state) => state.activeLayer);
  const isAiRunning = useSkinStore((state) => state.isAiRunning);
  const setSelectedSurface = useSkinStore((state) => state.setSelectedSurface);
  const setEditorMode = useSkinStore((state) => state.setEditorMode);
  const setModelType = useSkinStore((state) => state.setModelType);
  const [view, setView] = useState<PreviewView>("isometric");
  const [pose, setPose] = useState<PreviewPose>("idle");
  const [autoRotate, setAutoRotate] = useState(false);

  return (
    <section
      id="panel-preview"
      className={`workspace-panel preview-panel${mobileActive ? " mobile-active" : ""}`}
      aria-label="三维皮肤预览"
    >
      <header className="panel-heading">
        <div className="panel-title-group">
          <span className="panel-kicker">LIVE MODEL</span>
          <h2 className="panel-title">实时 3D 试衣间</h2>
        </div>
        <div
          className="segmented-control preview-model-switch"
          aria-label="3D 角色体型"
        >
          <button
            className="segmented-button"
            type="button"
            aria-pressed={document.model === "classic"}
            disabled={isAiRunning}
            onClick={() => setModelType("classic")}
          >
            Steve
          </button>
          <button
            className="segmented-button"
            type="button"
            aria-pressed={document.model === "slim"}
            disabled={isAiRunning}
            onClick={() => setModelType("slim")}
          >
            Alex
          </button>
        </div>
      </header>
      <div className="preview-canvas-wrap">
        <SkinPreview
          className="embedded-preview"
          document={document}
          layers={{ inner: showInner, outer: showOuter }}
          selectedSurface={selectedSurface}
          view={view}
          pose={pose}
          autoRotate={autoRotate}
          onViewChange={setView}
          onPoseChange={setPose}
          onAutoRotateChange={setAutoRotate}
          onSelectSurface={(surface) => {
            // The inflated outer mesh receives ray hits even where its texture is
            // transparent.  Picking therefore changes part/face while preserving
            // the layer the user is actually editing.
            setSelectedSurface({ ...surface, layer: activeLayer });
            if (editorMode === "uv") setEditorMode("part");
          }}
        />
      </div>
      <footer className="preview-footer">
        <div className="preview-selected-part">
          <Icon name="grid" size={15} />
          已选：{PART_LABELS[selectedSurface.part]} ·{" "}
          {selectedSurface.layer === "inner" ? "基础层" : "外套层"}
        </div>
        <span className="preview-hint">拖拽旋转 · 滚轮缩放 · 点击部位定位</span>
      </footer>
    </section>
  );
}
