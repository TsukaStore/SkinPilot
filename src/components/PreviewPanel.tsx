import { useEffect, useMemo, useState } from "react";
import { SkinPreview } from "./preview/SkinPreview";
import type { PreviewPose, PreviewView } from "./preview/captureService";
import { useSkinStore } from "../store/skinStore";
import type { SkinDocument } from "../skin/types";
import { cx } from "../styles/cx";
import panel from "../styles/panel.module.css";
import styles from "./PreviewPanel.module.css";
import skinPreview from "./preview/SkinPreview.module.css";
import { Icon } from "./ui/Icon";

const PART_LABELS = {
  head: "头部",
  body: "身体",
  rightArm: "右臂",
  leftArm: "左臂",
  rightLeg: "右腿",
  leftLeg: "左腿",
} as const;

const DIFF_VIEWS: readonly {
  label: string;
  view: PreviewView;
}[] = [
  { label: "正", view: "front" },
  { label: "右", view: "right" },
  { label: "后", view: "back" },
  { label: "左", view: "left" },
  { label: "斜", view: "isometric" },
];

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
  const aiTransactionBase = useSkinStore((state) => state.aiTransactionBase);
  const strokeBase = useSkinStore((state) => state.strokeBase);
  const latestHistory = useSkinStore((state) => state.history.at(-1) ?? null);
  const setSelectedSurface = useSkinStore((state) => state.setSelectedSurface);
  const setEditorMode = useSkinStore((state) => state.setEditorMode);
  const setModelType = useSkinStore((state) => state.setModelType);
  const [view, setView] = useState<PreviewView>("isometric");
  const [pose, setPose] = useState<PreviewPose>("idle");
  const [autoRotate, setAutoRotate] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const beforeDocument =
    aiTransactionBase ?? strokeBase ?? latestHistory?.document ?? null;
  const changedPixels = useMemo(
    () => (beforeDocument ? countChangedPixels(beforeDocument, document) : 0),
    [beforeDocument, document],
  );
  const modelChanged =
    beforeDocument !== null && beforeDocument.model !== document.model;
  const diffAvailable =
    beforeDocument !== null && (changedPixels > 0 || modelChanged);
  const diffVisible = diffOpen && diffAvailable;
  const diffSource = aiTransactionBase
    ? "本轮 AI 修改"
    : strokeBase
      ? "当前笔划"
      : (latestHistory?.label ??
        (latestHistory?.source === "ai" ? "AI 修改" : "最近一次修改"));

  useEffect(() => {
    if (!diffAvailable) setDiffOpen(false);
  }, [diffAvailable]);

  return (
    <section
      id="panel-preview"
      className={cx(
        panel.workspacePanel,
        styles.previewPanel,
        mobileActive && panel.mobileActive,
      )}
      aria-label="三维皮肤预览"
    >
      <header className={panel.panelHeading}>
        <div className={panel.panelTitleGroup}>
          <span className={panel.panelKicker}>
            {diffVisible ? "DIFF MODEL" : "LIVE MODEL"}
          </span>
          <h2 className={panel.panelTitle}>
            {diffVisible ? "修改前后对比" : "实时 3D 试衣间"}
          </h2>
        </div>
        <div className={styles.previewHeaderActions}>
          <button
            aria-label={diffVisible ? "关闭修改前后对比" : "打开修改前后对比"}
            aria-pressed={diffVisible}
            className={styles.diffToggle}
            disabled={!diffAvailable}
            onClick={() => setDiffOpen((open) => !open)}
            title={
              diffAvailable ? undefined : "完成一次像素或体型修改后即可对比"
            }
            type="button"
          >
            <Icon name="history" size={14} />
            <span className={styles.diffToggleLabel}>对比</span>
          </button>
          <div
            className={cx(panel.segmentedControl, styles.previewModelSwitch)}
            aria-label="3D 角色体型"
          >
            <button
              className={panel.segmentedButton}
              type="button"
              aria-pressed={document.model === "classic"}
              disabled={isAiRunning}
              onClick={() => setModelType("classic")}
            >
              Steve
            </button>
            <button
              className={panel.segmentedButton}
              type="button"
              aria-pressed={document.model === "slim"}
              disabled={isAiRunning}
              onClick={() => setModelType("slim")}
            >
              Alex
            </button>
          </div>
        </div>
      </header>
      <div
        className={cx(
          styles.previewCanvasWrap,
          diffVisible && styles.diffCanvasWrap,
        )}
      >
        {diffVisible && beforeDocument ? (
          <div className={styles.diffWorkspace}>
            <div className={styles.diffStatusbar}>
              <div className={styles.diffSummary} aria-live="polite">
                <span className={styles.diffMarker}>DIFF</span>
                <strong>
                  {formatDiffSummary(changedPixels, modelChanged)}
                </strong>
                <span>{diffSource}</span>
              </div>
              <div
                aria-label="Diff 预览视角"
                className={styles.diffViewSwitch}
                role="group"
              >
                {DIFF_VIEWS.map((option) => (
                  <button
                    aria-label={`${option.label}面视角`}
                    aria-pressed={view === option.view}
                    key={option.view}
                    onClick={() => setView(option.view)}
                    type="button"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.diffGrid} data-testid="diff-preview-grid">
              <div className={styles.diffPane}>
                <div className={styles.diffPaneHeading}>
                  <strong>改动前</strong>
                  <span>
                    REV {String(beforeDocument.revision).padStart(3, "0")}
                  </span>
                </div>
                <div className={styles.diffPreviewFrame}>
                  <SkinPreview
                    ariaLabel="改动前 3D 预览"
                    autoRotate={autoRotate}
                    className={cx(skinPreview.embedded, styles.diffPreview)}
                    document={beforeDocument}
                    layers={{ inner: showInner, outer: showOuter }}
                    pose={pose}
                    registerAsPrimary={false}
                    selectedSurface={null}
                    showControls={false}
                    view={view}
                  />
                </div>
              </div>
              <div className={styles.diffPane}>
                <div className={styles.diffPaneHeading}>
                  <strong>改动后</strong>
                  <span>REV {String(document.revision).padStart(3, "0")}</span>
                </div>
                <div className={styles.diffPreviewFrame}>
                  <SkinPreview
                    ariaLabel="改动后 3D 预览"
                    autoRotate={autoRotate}
                    className={cx(skinPreview.embedded, styles.diffPreview)}
                    document={document}
                    layers={{ inner: showInner, outer: showOuter }}
                    onAutoRotateChange={setAutoRotate}
                    onPoseChange={setPose}
                    onViewChange={setView}
                    pose={pose}
                    selectedSurface={null}
                    showControls={false}
                    view={view}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <SkinPreview
            className={skinPreview.embedded}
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
        )}
      </div>
      <footer className={styles.previewFooter}>
        <div className={styles.previewSelectedPart}>
          <Icon name={diffVisible ? "history" : "grid"} size={15} />
          {diffVisible ? (
            <>
              {formatDiffSummary(changedPixels, modelChanged)} · {diffSource}
            </>
          ) : (
            <>
              已选：{PART_LABELS[selectedSurface.part]} ·{" "}
              {selectedSurface.layer === "inner" ? "基础层" : "外套层"}
            </>
          )}
        </div>
        <span className={styles.previewHint}>
          {diffVisible
            ? "预设视角同步两侧 · 拖拽可单独检查"
            : "拖拽旋转 · 滚轮缩放 · 点击部位定位"}
        </span>
      </footer>
    </section>
  );
}

function countChangedPixels(before: SkinDocument, after: SkinDocument): number {
  const pixelCount = Math.min(before.pixels.length, after.pixels.length) / 4;
  let changed = 0;
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const offset = pixel * 4;
    if (
      before.pixels[offset] !== after.pixels[offset] ||
      before.pixels[offset + 1] !== after.pixels[offset + 1] ||
      before.pixels[offset + 2] !== after.pixels[offset + 2] ||
      before.pixels[offset + 3] !== after.pixels[offset + 3]
    ) {
      changed += 1;
    }
  }
  return changed;
}

function formatDiffSummary(
  changedPixels: number,
  modelChanged: boolean,
): string {
  if (modelChanged && changedPixels > 0) {
    return `${changedPixels} 个像素 · 体型变化`;
  }
  if (modelChanged) return "体型变化";
  return `${changedPixels} 个像素变化`;
}
