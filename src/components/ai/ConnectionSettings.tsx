import { useEffect, useRef, useState } from "react";
import type { AIConnection } from "../../ai/connection";
import {
  createDefaultConnection,
  DEFAULT_OPENAI_BASE_URL,
  fetchAvailableModels,
  OPENAI_MODEL_SUGGESTIONS,
  validateConnection,
} from "../../ai/connection";
import { Icon } from "../ui/Icon";

type ConnectionSettingsProps = {
  initialConnection: AIConnection;
  canDismiss: boolean;
  onClose: () => void;
  onSave: (connection: AIConnection) => void;
  onClear: () => void;
};

type ModelDirectoryState =
  | { status: "idle"; models: string[] }
  | { status: "loading"; models: string[] }
  | { status: "success"; models: string[] }
  | { status: "error"; models: string[]; message: string };

const EMPTY_MODEL_DIRECTORY: ModelDirectoryState = {
  status: "idle",
  models: [],
};

export function ConnectionSettings({
  initialConnection,
  canDismiss,
  onClose,
  onSave,
  onClear,
}: ConnectionSettingsProps) {
  const [draft, setDraft] = useState<AIConnection>(initialConnection);
  const [formError, setFormError] = useState<string | null>(null);
  const [modelDirectory, setModelDirectory] = useState<ModelDirectoryState>(
    EMPTY_MODEL_DIRECTORY,
  );
  const keyInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLFormElement>(null);
  const modelRequestRef = useRef<AbortController | null>(null);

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
    setFormError(null);
    setModelDirectory(EMPTY_MODEL_DIRECTORY);
  }, [initialConnection]);

  const modelDirectoryKey = `${draft.kind}:${draft.apiKey}:${draft.baseURL}`;

  useEffect(() => {
    modelRequestRef.current?.abort();
    modelRequestRef.current = null;
    setModelDirectory(EMPTY_MODEL_DIRECTORY);
  }, [modelDirectoryKey]);

  useEffect(
    () => () => {
      modelRequestRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && canDismiss) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canDismiss, onClose]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const error = validateConnection(draft);
    if (error) {
      setFormError(error);
      return;
    }
    onSave(draft);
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
      };
    });
  };

  const requestModelDirectory = async () => {
    modelRequestRef.current?.abort();
    const controller = new AbortController();
    modelRequestRef.current = controller;
    setFormError(null);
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
    } catch (error) {
      if (isAbortError(error) || modelRequestRef.current !== controller) return;
      setModelDirectory({
        status: "error",
        models: [],
        message: error instanceof Error ? error.message : "获取模型列表失败。",
      });
    } finally {
      if (modelRequestRef.current === controller) {
        modelRequestRef.current = null;
      }
    }
  };

  const modelOptions = [
    ...(draft.kind === "openai-responses" &&
    draft.baseURL.trim().replace(/\/+$/, "") === DEFAULT_OPENAI_BASE_URL
      ? OPENAI_MODEL_SUGGESTIONS
      : []),
    ...modelDirectory.models,
  ].filter((modelId, index, values) => values.indexOf(modelId) === index);

  return (
    <div
      className="settings-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && canDismiss) onClose();
      }}
    >
      <form
        ref={dialogRef}
        aria-describedby="ai-privacy-boundary"
        aria-labelledby="ai-settings-title"
        aria-modal="true"
        className="settings-dialog"
        onKeyDown={trapDialogFocus}
        onSubmit={submit}
        role="dialog"
      >
        <div className="dialog-heading">
          <Icon name="settings" size={20} />
          <h2 id="ai-settings-title">AI 连接设置</h2>
          {canDismiss ? (
            <button
              aria-label="关闭设置"
              className="icon-button"
              onClick={onClose}
              type="button"
            >
              ×
            </button>
          ) : null}
        </div>

        <div className="dialog-body">
          <section className="settings-section">
            <h3>连接方式</h3>
            <div aria-label="连接方式" className="segmented-control">
              <button
                aria-pressed={draft.kind === "openai-responses"}
                className="segmented-button"
                onClick={() => switchKind("openai-responses")}
                type="button"
              >
                Responses API
              </button>
              <button
                aria-pressed={draft.kind === "custom"}
                className="segmented-button"
                onClick={() => switchKind("custom")}
                type="button"
              >
                兼容 Chat Completions
              </button>
            </div>
          </section>

          <section className="settings-section">
            <h3>
              {draft.kind === "openai-responses"
                ? "Responses API 端点"
                : "Chat Completions 端点"}
            </h3>
            <div className="form-grid">
              <div className="field">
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
                  <span className="field-hint">
                    填写 API 根路径，不要包含 /responses；请求时会自动追加。
                  </span>
                ) : null}
              </div>

              <div className="field">
                <label htmlFor="ai-api-key">API Key</label>
                <input
                  autoCapitalize="none"
                  autoComplete="off"
                  id="ai-api-key"
                  onChange={(event) =>
                    setDraft({ ...draft, apiKey: event.target.value })
                  }
                  placeholder="服务商 API Key，仅保留到标签页关闭"
                  ref={keyInputRef}
                  spellCheck={false}
                  type="password"
                  value={draft.apiKey}
                />
              </div>

              <div className="field">
                <div className="field-heading">
                  <label htmlFor="ai-model">模型 ID</label>
                  <button
                    className="button button-small model-fetch-button"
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
                <input
                  aria-describedby={`${modelDirectory.status === "idle" ? "" : "ai-model-directory-status "}ai-model-capability-note`}
                  autoCapitalize="none"
                  id="ai-model"
                  list="available-ai-models"
                  onChange={(event) =>
                    setDraft({ ...draft, modelId: event.target.value })
                  }
                  placeholder={
                    draft.kind === "openai-responses"
                      ? "gpt-5.6-terra"
                      : "模型 ID"
                  }
                  spellCheck={false}
                  type="text"
                  value={draft.modelId}
                />
                <datalist id="available-ai-models">
                  {modelOptions.map((modelId) => (
                    <option key={modelId} value={modelId} />
                  ))}
                </datalist>
                {modelDirectory.status !== "idle" ? (
                  <div
                    aria-live="polite"
                    className={`model-directory-status ${modelDirectory.status}`}
                    id="ai-model-directory-status"
                    role={
                      modelDirectory.status === "error" ? "alert" : "status"
                    }
                  >
                    {modelDirectory.status === "loading"
                      ? "正在读取服务商的模型目录…"
                      : modelDirectory.status === "success"
                        ? modelDirectory.models.length > 0
                          ? `已获取 ${modelDirectory.models.length} 个模型，可输入筛选或直接选择。`
                          : "服务商没有返回模型；仍可手动输入模型 ID。"
                        : modelDirectory.message.includes("手动输入模型 ID")
                          ? modelDirectory.message
                          : `${modelDirectory.message} 仍可手动输入模型 ID。`}
                  </div>
                ) : null}
                <span className="field-hint" id="ai-model-capability-note">
                  必须选择同时支持视觉（图片）输入和函数工具调用的模型；纯文本模型无法完成皮肤检查。模型目录不显示能力，请以服务商说明为准。
                </span>
              </div>
            </div>

            {draft.kind === "openai-responses" ? (
              <div className="info-note">
                <Icon name="check" size={16} />
                <span>
                  默认连接 OpenAI 官方端点；也可填写兼容 Responses API 的 Base
                  URL。服务必须允许浏览器 CORS，并支持图片输入和函数工具调用。
                </span>
              </div>
            ) : null}
            {draft.kind === "custom" ? (
              <div className="info-note">
                自定义服务通过 OpenAI-compatible Chat Completions
                协议连接，必须允许浏览器
                CORS，并同时支持图片输入和函数工具调用。
              </div>
            ) : null}
          </section>

          <div className="privacy-note" id="ai-privacy-boundary">
            <Icon name="eye" size={17} />
            <span>
              密钥只写入本标签页的
              sessionStorage，不进入草稿、聊天日志或构建产物。AI
              检查时，多角度皮肤联系表会发送给你选择的模型服务；除此之外编辑器不会上传皮肤。
              请求会从浏览器直接发送到当前 Base URL
              指向的服务，且本页面运行时代码可以接触密钥；请只在你信任的部署中使用。
            </span>
          </div>

          {formError ? (
            <div className="error-note" role="alert">
              {formError}
            </div>
          ) : null}
        </div>

        <div className="dialog-actions">
          {initialConnection.apiKey ? (
            <button className="button" onClick={onClear} type="button">
              清除本会话密钥
            </button>
          ) : null}
          {canDismiss ? (
            <button className="button" onClick={onClose} type="button">
              取消
            </button>
          ) : null}
          <button className="button button-primary" type="submit">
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
