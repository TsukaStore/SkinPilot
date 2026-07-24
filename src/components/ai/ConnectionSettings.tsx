import { useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  AIConnection,
  AIReasoningEffort,
  ModelCatalogEntry,
} from "../../ai/connection";
import {
  createDefaultConnection,
  DEFAULT_OPENAI_BASE_URL,
  fetchAvailableModels,
  getReasoningEffortsForModel,
  OPENAI_MODEL_SUGGESTIONS,
  resolveReasoningSettings,
  validateConnection,
} from "../../ai/connection";
import {
  formatContextWindow,
  formatContextWindowInput,
  formatModelCatalogLabel,
  lookupKnownContextWindow,
  parseContextWindowInput,
} from "../../ai/modelCatalog";
import { Icon } from "../ui/Icon";
import { cx } from "../../styles/cx";
import panel from "../../styles/panel.module.css";
import ui from "../../styles/ui.module.css";
import styles from "./AIPanel.module.css";

type ConnectionSettingsProps = {
  initialConnection: AIConnection;
  canDismiss: boolean;
  onClose: () => void;
  onSave: (connection: AIConnection) => void;
  onClear: () => void;
};

type ModelDirectoryState =
  | { status: "idle"; models: ModelCatalogEntry[] }
  | { status: "loading"; models: ModelCatalogEntry[] }
  | { status: "success"; models: ModelCatalogEntry[] }
  | { status: "error"; models: ModelCatalogEntry[]; message: string };

const EMPTY_MODEL_DIRECTORY: ModelDirectoryState = {
  status: "idle",
  models: [],
};

const REASONING_EFFORT_OPTIONS: readonly {
  value: AIReasoningEffort;
  label: string;
}[] = [
  { value: "provider-default", label: "自动（模型默认）" },
  { value: "minimal", label: "最低" },
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
  { value: "xhigh", label: "极高" },
  { value: "max", label: "最高" },
];

export function ConnectionSettings({
  initialConnection,
  canDismiss,
  onClose,
  onSave,
  onClear,
}: ConnectionSettingsProps) {
  const [draft, setDraft] = useState<AIConnection>(initialConnection);
  const [contextInput, setContextInput] = useState(
    formatContextWindowInput(initialConnection.contextWindow),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [modelDirectory, setModelDirectory] = useState<ModelDirectoryState>(
    EMPTY_MODEL_DIRECTORY,
  );
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelHighlightIndex, setModelHighlightIndex] = useState(0);
  const keyInputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLFormElement>(null);
  const modelFieldRef = useRef<HTMLDivElement>(null);
  const modelListRef = useRef<HTMLUListElement>(null);
  const modelRequestRef = useRef<AbortController | null>(null);
  const modelListboxId = useId();

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    keyInputRef.current?.focus();
    return () => {
      queueMicrotask(() => previouslyFocused?.focus());
    };
  }, []);

  useEffect(() => {
    setDraft(initialConnection);
    setContextInput(formatContextWindowInput(initialConnection.contextWindow));
    setFormError(null);
    setModelDirectory(EMPTY_MODEL_DIRECTORY);
    setModelPickerOpen(false);
  }, [initialConnection]);

  const modelDirectoryKey = `${draft.kind}:${draft.apiKey}:${draft.baseURL}`;

  useEffect(() => {
    modelRequestRef.current?.abort();
    modelRequestRef.current = null;
    setModelDirectory(EMPTY_MODEL_DIRECTORY);
    setModelPickerOpen(false);
  }, [modelDirectoryKey]);

  useEffect(
    () => () => {
      modelRequestRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (modelPickerOpen) {
        event.preventDefault();
        setModelPickerOpen(false);
        return;
      }
      if (canDismiss) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canDismiss, modelPickerOpen, onClose]);

  useEffect(() => {
    if (!modelPickerOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!modelFieldRef.current?.contains(target)) {
        setModelPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [modelPickerOpen]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsedContext = parseContextWindowInput(contextInput);
    if (!parsedContext.ok) {
      setFormError(parsedContext.message);
      return;
    }
    const nextConnection: AIConnection = {
      ...draft,
      contextWindow: parsedContext.value,
      reasoningEnabled: resolveReasoningSettings(draft).enabled,
      reasoningEffort: resolveReasoningSettings(draft).effort,
    };
    const error = validateConnection(nextConnection);
    if (error) {
      setFormError(error);
      return;
    }
    onSave(nextConnection);
  };

  const applySuggestedContext = (tokens?: number) => {
    if (tokens == null) return;
    setContextInput(formatContextWindowInput(tokens));
    setDraft((current) => ({ ...current, contextWindow: tokens }));
  };

  const trapDialogFocus = (event: React.KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(
      (element) =>
        !element.hasAttribute("hidden") &&
        element.getAttribute("aria-hidden") !== "true",
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (!focusable.includes(document.activeElement as HTMLElement)) {
      event.preventDefault();
      first.focus();
    }
  };

  const switchKind = (kind: AIConnection["kind"]) => {
    setFormError(null);
    setDraft((current) => {
      if (kind === current.kind) return current;
      if (kind === "openai-responses") {
        return createDefaultConnection();
      }
      return {
        kind: "custom",
        apiKey: "",
        baseURL: "https://api.example.com/v1",
        modelId: "",
        contextWindow: undefined,
        reasoningEnabled: true,
        reasoningEffort: "provider-default",
      };
    });
    if (kind === "openai-responses") {
      setContextInput(
        formatContextWindowInput(
          lookupKnownContextWindow(createDefaultConnection().modelId),
        ),
      );
    } else {
      setContextInput("");
    }
  };

  const requestModelDirectory = async () => {
    modelRequestRef.current?.abort();
    const controller = new AbortController();
    modelRequestRef.current = controller;
    setFormError(null);
    setModelPickerOpen(false);
    setModelDirectory((current) => ({
      status: "loading",
      models: current.models,
    }));

    try {
      const models = await fetchAvailableModels(draft, {
        signal: controller.signal,
      });
      if (modelRequestRef.current !== controller) return;
      setModelDirectory({ status: "success", models });
      if (models.length > 0) {
        setModelPickerOpen(true);
        setModelHighlightIndex(0);
      }
    } catch (error) {
      if (isAbortError(error) || modelRequestRef.current !== controller) return;
      setModelDirectory({
        status: "error",
        models: [],
        message: error instanceof Error ? error.message : "获取模型列表失败。",
      });
      setModelPickerOpen(false);
    } finally {
      if (modelRequestRef.current === controller) {
        modelRequestRef.current = null;
      }
    }
  };

  const modelOptions = useMemo(() => {
    const merged = new Map<string, ModelCatalogEntry>();
    const seed =
      draft.kind === "openai-responses" &&
      draft.baseURL.trim().replace(/\/+$/, "") === DEFAULT_OPENAI_BASE_URL
        ? OPENAI_MODEL_SUGGESTIONS
        : [];
    for (const entry of seed) merged.set(entry.id, entry);
    for (const entry of modelDirectory.models) {
      const previous = merged.get(entry.id);
      merged.set(entry.id, {
        id: entry.id,
        contextWindow: entry.contextWindow ?? previous?.contextWindow,
      });
    }
    return [...merged.values()];
  }, [draft.baseURL, draft.kind, modelDirectory.models]);

  const modelQuery = draft.modelId.trim().toLowerCase();
  const filteredModelOptions = useMemo(() => {
    if (!modelQuery) return modelOptions;
    const matched = modelOptions.filter(
      (entry) =>
        entry.id.toLowerCase().includes(modelQuery) ||
        formatModelCatalogLabel(entry).toLowerCase().includes(modelQuery),
    );
    // Fall back to the full list so the picker stays usable after fetch.
    return matched.length > 0 ? matched : modelOptions;
  }, [modelOptions, modelQuery]);

  const showingUnfilteredFallback =
    modelQuery.length > 0 &&
    modelOptions.length > 0 &&
    !modelOptions.some((entry) => entry.id.toLowerCase().includes(modelQuery));
  const reasoning = resolveReasoningSettings(draft);
  const supportedReasoningEfforts = getReasoningEffortsForModel(draft.modelId);
  const reasoningEffortOptions = REASONING_EFFORT_OPTIONS.filter((option) =>
    supportedReasoningEfforts.includes(option.value),
  );

  useEffect(() => {
    if (!modelPickerOpen) return;
    setModelHighlightIndex((current) =>
      filteredModelOptions.length === 0
        ? 0
        : Math.min(current, filteredModelOptions.length - 1),
    );
  }, [filteredModelOptions, modelPickerOpen]);

  useEffect(() => {
    if (!modelPickerOpen || !modelListRef.current) return;
    const active = modelListRef.current.querySelector<HTMLElement>(
      `[data-model-option-index="${modelHighlightIndex}"]`,
    );
    if (typeof active?.scrollIntoView === "function") {
      active.scrollIntoView({ block: "nearest" });
    }
  }, [modelHighlightIndex, modelPickerOpen]);

  const selectModel = (entry: ModelCatalogEntry) => {
    const suggested = entry.contextWindow ?? lookupKnownContextWindow(entry.id);
    setDraft((current) => ({
      ...current,
      modelId: entry.id,
      contextWindow: suggested ?? current.contextWindow,
    }));
    if (suggested != null) {
      setContextInput(formatContextWindowInput(suggested));
    }
    setModelPickerOpen(false);
    setFormError(null);
  };

  const openModelPicker = () => {
    if (modelOptions.length === 0) return;
    setModelPickerOpen(true);
    const selectedIndex = filteredModelOptions.findIndex(
      (entry) => entry.id === draft.modelId,
    );
    setModelHighlightIndex(selectedIndex >= 0 ? selectedIndex : 0);
  };

  const handleModelInputKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "ArrowDown") {
      if (modelOptions.length === 0) return;
      event.preventDefault();
      if (!modelPickerOpen) {
        openModelPicker();
        return;
      }
      setModelHighlightIndex((current) =>
        filteredModelOptions.length === 0
          ? 0
          : (current + 1) % filteredModelOptions.length,
      );
      return;
    }
    if (event.key === "ArrowUp") {
      if (!modelPickerOpen || filteredModelOptions.length === 0) return;
      event.preventDefault();
      setModelHighlightIndex(
        (current) =>
          (current - 1 + filteredModelOptions.length) %
          filteredModelOptions.length,
      );
      return;
    }
    if (event.key === "Enter" && modelPickerOpen) {
      const selected = filteredModelOptions[modelHighlightIndex];
      if (!selected) return;
      event.preventDefault();
      selectModel(selected);
      return;
    }
    if (event.key === "Escape" && modelPickerOpen) {
      event.preventDefault();
      setModelPickerOpen(false);
    }
  };

  return (
    <div
      className={styles.settingsBackdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && canDismiss) onClose();
      }}
    >
      <form
        ref={dialogRef}
        aria-describedby="ai-privacy-boundary"
        aria-labelledby="ai-settings-title"
        aria-modal="true"
        className={styles.settingsDialog}
        onKeyDown={trapDialogFocus}
        onSubmit={submit}
        role="dialog"
      >
        <div className={styles.dialogHeading}>
          <Icon name="settings" size={20} />
          <h2 id="ai-settings-title">AI 连接设置</h2>
          {canDismiss ? (
            <button
              aria-label="关闭设置"
              className={ui.iconButton}
              onClick={onClose}
              type="button"
            >
              ×
            </button>
          ) : null}
        </div>

        <div className={styles.dialogBody}>
          <section className={styles.settingsSection}>
            <h3>连接方式</h3>
            <div aria-label="连接方式" className={panel.segmentedControl}>
              <button
                aria-pressed={draft.kind === "openai-responses"}
                className={panel.segmentedButton}
                onClick={() => switchKind("openai-responses")}
                type="button"
              >
                Responses API
              </button>
              <button
                aria-pressed={draft.kind === "custom"}
                className={panel.segmentedButton}
                onClick={() => switchKind("custom")}
                type="button"
              >
                兼容 Chat Completions
              </button>
            </div>
          </section>

          <section className={styles.settingsSection}>
            <h3>
              {draft.kind === "openai-responses"
                ? "Responses API 端点"
                : "Chat Completions 端点"}
            </h3>
            <div className={styles.formGrid}>
              <div className={styles.field}>
                <label htmlFor="ai-base-url">Base URL</label>
                <input
                  autoCapitalize="none"
                  id="ai-base-url"
                  onChange={(event) =>
                    setDraft({ ...draft, baseURL: event.target.value })
                  }
                  placeholder={
                    draft.kind === "openai-responses"
                      ? DEFAULT_OPENAI_BASE_URL
                      : "https://api.example.com/v1"
                  }
                  spellCheck={false}
                  type="url"
                  value={draft.baseURL}
                />
                {draft.kind === "openai-responses" ? (
                  <span className={styles.fieldHint}>
                    填写 API 根路径，不要包含 /responses；请求时会自动追加。
                  </span>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor="ai-api-key">API Key</label>
                <input
                  autoCapitalize="none"
                  autoComplete="off"
                  id="ai-api-key"
                  onChange={(event) =>
                    setDraft({ ...draft, apiKey: event.target.value })
                  }
                  placeholder="服务商 API Key，保存在本机浏览器"
                  ref={keyInputRef}
                  spellCheck={false}
                  type="password"
                  value={draft.apiKey}
                />
              </div>

              <div className={styles.field} ref={modelFieldRef}>
                <div className={styles.fieldHeading}>
                  <label htmlFor="ai-model">模型 ID</label>
                  <button
                    className={cx(
                      ui.button,
                      ui.buttonSmall,
                      styles.modelFetchButton,
                    )}
                    disabled={modelDirectory.status === "loading"}
                    onClick={() => void requestModelDirectory()}
                    type="button"
                  >
                    {modelDirectory.status === "loading"
                      ? "正在获取…"
                      : modelDirectory.status === "idle"
                        ? "获取模型列表"
                        : "重新获取"}
                  </button>
                </div>
                <div className={styles.modelCombobox}>
                  <input
                    aria-activedescendant={
                      modelPickerOpen && filteredModelOptions.length > 0
                        ? `${modelListboxId}-option-${modelHighlightIndex}`
                        : undefined
                    }
                    aria-autocomplete="list"
                    aria-controls={modelListboxId}
                    aria-describedby={`${modelDirectory.status === "idle" ? "" : "ai-model-directory-status "}ai-model-capability-note`}
                    aria-expanded={modelPickerOpen}
                    aria-haspopup="listbox"
                    autoCapitalize="none"
                    id="ai-model"
                    onChange={(event) => {
                      const modelId = event.target.value;
                      const matched = modelOptions.find(
                        (entry) => entry.id === modelId,
                      );
                      const suggested =
                        matched?.contextWindow ??
                        lookupKnownContextWindow(modelId);
                      // Only auto-fill context when the field is still empty,
                      // so manual values are not overwritten while typing.
                      if (suggested != null && !contextInput.trim()) {
                        setContextInput(formatContextWindowInput(suggested));
                        setDraft({
                          ...draft,
                          modelId,
                          contextWindow: suggested,
                        });
                      } else {
                        setDraft({ ...draft, modelId });
                      }
                      if (modelOptions.length > 0) {
                        setModelPickerOpen(true);
                        setModelHighlightIndex(0);
                      }
                    }}
                    onFocus={() => {
                      if (modelOptions.length > 0) openModelPicker();
                    }}
                    onKeyDown={handleModelInputKeyDown}
                    placeholder={
                      draft.kind === "openai-responses"
                        ? "gpt-5.6-terra"
                        : "模型 ID"
                    }
                    ref={modelInputRef}
                    role="combobox"
                    spellCheck={false}
                    type="text"
                    value={draft.modelId}
                  />
                  <button
                    aria-controls={modelListboxId}
                    aria-expanded={modelPickerOpen}
                    aria-label={
                      modelPickerOpen ? "收起模型列表" : "展开模型列表"
                    }
                    className={styles.modelPickerToggle}
                    disabled={modelOptions.length === 0}
                    onClick={() => {
                      if (modelPickerOpen) {
                        setModelPickerOpen(false);
                        return;
                      }
                      openModelPicker();
                      modelInputRef.current?.focus();
                    }}
                    type="button"
                  >
                    <span aria-hidden="true">
                      {modelPickerOpen ? "▴" : "▾"}
                    </span>
                  </button>
                  {modelPickerOpen && modelOptions.length > 0 ? (
                    <ul
                      className={styles.modelPickerList}
                      id={modelListboxId}
                      ref={modelListRef}
                      role="listbox"
                    >
                      {showingUnfilteredFallback ? (
                        <li
                          className={styles.modelPickerNote}
                          role="presentation"
                        >
                          无匹配「{draft.modelId.trim()}」，显示全部{" "}
                          {modelOptions.length} 个模型
                        </li>
                      ) : null}
                      {filteredModelOptions.map((entry, index) => {
                        const selected = entry.id === draft.modelId;
                        const active = index === modelHighlightIndex;
                        const contextLabel = formatContextWindow(
                          entry.contextWindow,
                        );
                        return (
                          <li
                            aria-selected={selected}
                            className={cx(
                              styles.modelPickerOption,
                              active && styles.isActive,
                              selected && styles.isSelected,
                            )}
                            data-model-option-index={index}
                            id={`${modelListboxId}-option-${index}`}
                            key={entry.id}
                            onMouseDown={(event) => {
                              event.preventDefault();
                              selectModel(entry);
                            }}
                            onMouseEnter={() => setModelHighlightIndex(index)}
                            role="option"
                          >
                            <span className={styles.modelPickerOptionId}>
                              {entry.id}
                            </span>
                            <span className={styles.modelPickerOptionMeta}>
                              {contextLabel
                                ? `上下文 ${contextLabel}`
                                : "上下文未知"}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
                {modelDirectory.status !== "idle" ? (
                  <div
                    aria-live="polite"
                    className={cx(
                      styles.modelDirectoryStatus,
                      modelDirectory.status === "success" && styles.success,
                      modelDirectory.status === "error" && styles.error,
                    )}
                    id="ai-model-directory-status"
                    role={
                      modelDirectory.status === "error" ? "alert" : "status"
                    }
                  >
                    {modelDirectory.status === "loading"
                      ? "正在读取服务商的模型目录…"
                      : modelDirectory.status === "success"
                        ? modelDirectory.models.length > 0
                          ? `已获取 ${modelDirectory.models.length} 个模型（列表可参考上下文）。请在下方手动确认上下文大小。`
                          : "服务商没有返回模型；仍可手动输入模型 ID。"
                        : modelDirectory.message.includes("手动输入模型 ID")
                          ? modelDirectory.message
                          : `${modelDirectory.message} 仍可手动输入模型 ID。`}
                  </div>
                ) : null}
                <span
                  className={styles.fieldHint}
                  id="ai-model-capability-note"
                >
                  必须选择同时支持视觉（图片）输入和函数工具调用的模型；纯文本模型无法完成皮肤检查。模型目录不显示能力，请以服务商说明为准。
                </span>
              </div>

              <div className={styles.reasoningControls}>
                <label className={styles.reasoningToggleRow}>
                  <span className={styles.reasoningToggleCopy}>
                    <span className={styles.reasoningToggleTitle}>
                      模型思考
                    </span>
                    <span className={styles.fieldHint}>
                      开启后会请求并展示模型返回的思考摘要。
                    </span>
                  </span>
                  <span className={styles.settingToggle}>
                    <input
                      aria-checked={reasoning.enabled}
                      aria-label="启用模型思考"
                      checked={reasoning.enabled}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          reasoningEnabled: event.target.checked,
                          reasoningEffort:
                            resolveReasoningSettings(current).effort,
                        }))
                      }
                      role="switch"
                      type="checkbox"
                    />
                    <span
                      aria-hidden="true"
                      className={styles.settingToggleTrack}
                    >
                      <span className={styles.settingToggleThumb} />
                    </span>
                  </span>
                </label>

                <div className={styles.field}>
                  <label htmlFor="ai-reasoning-effort">思考强度</label>
                  <select
                    disabled={!reasoning.enabled}
                    id="ai-reasoning-effort"
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        reasoningEffort: event.target
                          .value as AIReasoningEffort,
                      }))
                    }
                    value={reasoning.effort}
                  >
                    {reasoningEffortOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <span className={styles.fieldHint}>
                    不同模型支持的档位可能不同；不支持时请改用“自动”或较低强度。
                  </span>
                </div>
              </div>

              <div className={styles.field}>
                <div className={styles.fieldHeading}>
                  <label htmlFor="ai-context-window">
                    上下文大小（tokens）
                  </label>
                  {lookupKnownContextWindow(draft.modelId) ||
                  modelOptions.find((entry) => entry.id === draft.modelId)
                    ?.contextWindow ? (
                    <button
                      className={cx(ui.button, ui.buttonSmall)}
                      onClick={() =>
                        applySuggestedContext(
                          modelOptions.find(
                            (entry) => entry.id === draft.modelId,
                          )?.contextWindow ??
                            lookupKnownContextWindow(draft.modelId),
                        )
                      }
                      type="button"
                    >
                      填入建议值
                    </button>
                  ) : null}
                </div>
                <input
                  autoCapitalize="none"
                  id="ai-context-window"
                  inputMode="numeric"
                  onChange={(event) => {
                    const next = event.target.value;
                    setContextInput(next);
                    const parsed = parseContextWindowInput(next);
                    if (parsed.ok) {
                      setDraft((current) => ({
                        ...current,
                        contextWindow: parsed.value,
                      }));
                    }
                  }}
                  placeholder="例如 128000 或 128k（可留空）"
                  spellCheck={false}
                  type="text"
                  value={contextInput}
                />
                <span className={styles.fieldHint} id="ai-model-context-note">
                  由你手动配置，用于历史检查图压缩与会话裁剪预算。可填
                  128000、128k、1M；留空则仅按内容长度估算。
                  {(() => {
                    const parsed = parseContextWindowInput(contextInput);
                    if (!parsed.ok || parsed.value == null) return null;
                    const label = formatContextWindow(parsed.value);
                    return label ? ` 当前按 ${label} tokens 计。` : null;
                  })()}
                </span>
              </div>
            </div>

            {draft.kind === "openai-responses" ? (
              <div className={styles.infoNote}>
                <Icon name="check" size={16} />
                <span>
                  默认连接 OpenAI 官方端点；也可填写兼容 Responses API 的 Base
                  URL。服务必须允许浏览器 CORS，并支持图片输入和函数工具调用。
                </span>
              </div>
            ) : null}
            {draft.kind === "custom" ? (
              <div className={styles.infoNote}>
                自定义服务通过 OpenAI-compatible Chat Completions
                协议连接，必须允许浏览器
                CORS，并同时支持图片输入和函数工具调用。
              </div>
            ) : null}
          </section>

          <div className={styles.privacyNote} id="ai-privacy-boundary">
            <Icon name="eye" size={17} />
            <span>
              密钥写入本机
              localStorage，工作区（皮肤、编辑器、撤销栈、对话）写入
              IndexedDB；关闭浏览器后仍会恢复，直到你清除连接或导入/新建覆盖。AI
              检查时，多角度皮肤联系表会发送给你选择的模型服务；除此之外编辑器不会上传皮肤。
              请求会从浏览器直接发送到当前 Base URL
              指向的服务，且本页面运行时代码可以接触密钥；请只在你信任的部署中使用。
            </span>
          </div>

          {formError ? (
            <div className={styles.errorNote} role="alert">
              {formError}
            </div>
          ) : null}
        </div>

        <div className={styles.dialogActions}>
          {initialConnection.apiKey ? (
            <button className={ui.button} onClick={onClear} type="button">
              清除本会话密钥
            </button>
          ) : null}
          {canDismiss ? (
            <button className={ui.button} onClick={onClose} type="button">
              取消
            </button>
          ) : null}
          <button className={cx(ui.button, ui.buttonPrimary)} type="submit">
            保存并连接
          </button>
        </div>
      </form>
    </div>
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}
