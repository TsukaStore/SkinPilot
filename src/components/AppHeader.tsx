import { useRef, useState } from "react";
import { useSkinStore } from "../store/skinStore";
import { Icon } from "./ui/Icon";

interface AppHeaderProps {
  onNotify: (message: string, tone?: "success" | "error") => void;
}

export function AppHeader({ onNotify }: AppHeaderProps) {
  const document = useSkinStore((state) => state.document);
  const newBlank = useSkinStore((state) => state.newBlank);
  const newDefault = useSkinStore((state) => state.newDefault);
  const importPng = useSkinStore((state) => state.importPng);
  const exportPng = useSkinStore((state) => state.exportPng);
  const isAiRunning = useSkinStore((state) => state.isAiRunning);
  const draftStatus = useSkinStore((state) => state.draftStatus);
  const inputRef = useRef<HTMLInputElement>(null);
  const newMenuRef = useRef<HTMLDetailsElement>(null);
  const [isExporting, setIsExporting] = useState(false);

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      await importPng(file);
      onNotify(`已导入 ${file.name}`, "success");
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : "皮肤导入失败",
        "error",
      );
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const draftStatusCopy = {
    loading: "正在恢复草稿",
    saving: "正在保存",
    saved: "已保存到本机",
    error: "本机保存失败",
  }[draftStatus];

  const download = async () => {
    setIsExporting(true);
    try {
      const blob = await exportPng();
      const href = URL.createObjectURL(blob);
      const anchor = globalThis.document.createElement("a");
      anchor.href = href;
      anchor.download = `skinpilot-${document.model}-${Date.now()}.png`;
      anchor.hidden = true;
      globalThis.document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 0);
      onNotify("64×64 PNG 已导出", "success");
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : "皮肤导出失败",
        "error",
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-cube" aria-hidden="true" />
        <div className="brand-copy">
          <h1 className="brand-name">SkinPilot</h1>
          <span className="brand-tagline">AI PIXEL WORKSHOP</span>
        </div>
      </div>

      <span
        className="save-state"
        role="status"
        title="编辑提交后自动保存到本机 IndexedDB"
      >
        <span className={`save-state-dot ${draftStatus}`} />
        {draftStatusCopy}
      </span>

      <div className="topbar-actions">
        <details
          ref={newMenuRef}
          className="new-menu topbar-secondary"
          aria-disabled={isAiRunning}
        >
          <summary
            className="button topbar-button"
            aria-disabled={isAiRunning}
            aria-label="新建皮肤"
            onClick={(event) => {
              if (isAiRunning) event.preventDefault();
            }}
          >
            <Icon name="plus" />
            <span className="topbar-action-label">新建</span>
          </summary>
          <div className="new-menu-popover">
            <button
              type="button"
              disabled={isAiRunning}
              onClick={() => {
                newBlank();
                if (newMenuRef.current) newMenuRef.current.open = false;
                onNotify("已新建空白皮肤");
              }}
            >
              <span className="new-menu-icon blank" aria-hidden="true" />
              <span>
                <strong>空白皮肤</strong>
                <small>从透明画布开始</small>
              </span>
            </button>
            <button
              type="button"
              disabled={isAiRunning}
              onClick={() => {
                newDefault("classic");
                if (newMenuRef.current) newMenuRef.current.open = false;
                onNotify("已加载 Steve 默认皮肤");
              }}
            >
              <span className="new-menu-icon steve" aria-hidden="true" />
              <span>
                <strong>Steve 默认皮肤</strong>
                <small>经典体型 · 4 像素手臂</small>
              </span>
            </button>
            <button
              type="button"
              disabled={isAiRunning}
              onClick={() => {
                newDefault("slim");
                if (newMenuRef.current) newMenuRef.current.open = false;
                onNotify("已加载 Alex 默认皮肤");
              }}
            >
              <span className="new-menu-icon alex" aria-hidden="true" />
              <span>
                <strong>Alex 默认皮肤</strong>
                <small>纤细体型 · 3 像素手臂</small>
              </span>
            </button>
          </div>
        </details>

        <input
          ref={inputRef}
          className="sr-only"
          type="file"
          accept="image/png,.png"
          aria-label="导入 64×64 PNG 皮肤"
          disabled={isAiRunning}
          onChange={(event) => void importFile(event.target.files?.[0])}
        />
        <button
          className="button topbar-button topbar-secondary"
          type="button"
          aria-label="选择并导入 64×64 PNG 皮肤"
          disabled={isAiRunning}
          onClick={() => inputRef.current?.click()}
        >
          <Icon name="upload" />
          <span className="topbar-action-label">导入</span>
        </button>
        <button
          className="button button-primary topbar-button topbar-primary-mobile"
          type="button"
          aria-label={isExporting ? "正在导出 PNG 皮肤" : "导出 64×64 PNG 皮肤"}
          disabled={isExporting}
          onClick={() => void download()}
        >
          <Icon name="download" />
          <span className="topbar-action-label">
            {isExporting ? "处理中" : "导出"}
          </span>
        </button>
      </div>
    </header>
  );
}
