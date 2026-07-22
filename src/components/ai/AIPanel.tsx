import { useChat } from "@ai-sdk/react";
import { DirectChatTransport, isTextUIPart, isToolUIPart } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  clearConnection,
  createDefaultConnection,
  isConnectionReady,
  loadConnection,
  saveConnection,
  type AIConnection,
} from "../../ai/connection";
import { createSkinAgent, type SkinAgentUIMessage } from "../../ai/agent";
import { describeAIError } from "../../ai/errors";
import {
  createBrowserSkinRuntime,
  type SkinAgentRuntime,
} from "../../ai/runtime";
import { AITransactionController } from "../../ai/transaction";
import { Icon } from "../ui/Icon";
import { ConnectionSettings } from "./ConnectionSettings";
import { ToolActivity } from "./ToolActivity";

const PROMPT_SUGGESTIONS = [
  "先检查四个方向，设计一套清爽的草方块探险装。",
  "保留脸部，把服装改成天空蓝与陶土橙的工坊制服。",
  "检查透明外层，为帽子和袖口增加有层次的像素细节。",
] as const;

export type AIPanelProps = {
  className?: string;
  mobileActive?: boolean;
  runtime?: SkinAgentRuntime;
};

export function AIPanel({
  className = "",
  mobileActive = false,
  runtime: runtimeProp,
}: AIPanelProps) {
  const [connection, setConnection] = useState<AIConnection>(loadConnection);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sessionNumber, setSessionNumber] = useState(0);
  const runtime = useMemo(
    () => runtimeProp ?? createBrowserSkinRuntime(),
    [runtimeProp],
  );
  const connected = isConnectionReady(connection);

  useEffect(() => {
    if (!settingsOpen) return;
    const appRoot = document.querySelector<HTMLElement>("#root");
    if (!appRoot) return;
    const wasInert = appRoot.inert;
    appRoot.inert = true;
    return () => {
      appRoot.inert = wasInert;
    };
  }, [settingsOpen]);

  const applyConnection = (next: AIConnection) => {
    saveConnection(next);
    setConnection(next);
    setSettingsOpen(false);
    setSessionNumber((value) => value + 1);
  };

  const clearCurrentConnection = () => {
    clearConnection();
    setConnection(createDefaultConnection());
    setSessionNumber((value) => value + 1);
    setSettingsOpen(true);
  };

  return (
    <section
      id="panel-ai"
      aria-label="AI 像素设计搭档"
      className={`workspace-panel ai-panel${mobileActive ? " mobile-active" : ""} ${className}`.trim()}
    >
      <div className="panel-heading">
        <Icon name="sparkles" size={20} />
        <div className="panel-title-group">
          <span className="panel-kicker">AI COPILOT</span>
          <h2 className="panel-title">像素设计搭档</h2>
        </div>
        <button
          aria-label="打开 AI 连接设置"
          className="icon-button"
          onClick={() => setSettingsOpen(true)}
          type="button"
        >
          <Icon name="settings" />
        </button>
      </div>

      <div className="ai-panel-body">
        <div className="ai-connection-bar">
          <span
            aria-hidden="true"
            className={`connection-dot${connected ? "" : " disconnected"}`}
          />
          <span className="connection-name">
            {connected
              ? `${connection.kind === "openai-responses" ? "Responses API" : "自定义 Chat Completions"} · ${connection.modelId}`
              : "尚未连接模型服务"}
          </span>
          <button
            className="button button-small"
            onClick={() => setSettingsOpen(true)}
            type="button"
          >
            {connected ? "切换" : "连接"}
          </button>
        </div>

        {connected ? (
          <ChatSession
            connection={connection}
            key={`${connection.kind}:${connection.baseURL}:${connection.modelId}:${sessionNumber}`}
            runtime={runtime}
          />
        ) : (
          <DisconnectedState onConnect={() => setSettingsOpen(true)} />
        )}
      </div>

      {settingsOpen
        ? createPortal(
            <ConnectionSettings
              canDismiss
              initialConnection={connection}
              onClear={clearCurrentConnection}
              onClose={() => setSettingsOpen(false)}
              onSave={applyConnection}
            />,
            document.body,
          )
        : null}
    </section>
  );
}

function ChatSession({
  connection,
  runtime,
}: {
  connection: AIConnection;
  runtime: SkinAgentRuntime;
}) {
  const [input, setInput] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const transaction = useMemo(
    () => new AITransactionController(runtime),
    [runtime],
  );
  const agent = useMemo(
    () => createSkinAgent({ connection, runtime }),
    [connection, runtime],
  );
  const transport = useMemo(
    () => new DirectChatTransport({ agent, onError: describeAIError }),
    [agent],
  );

  const finalizeTransaction = useCallback(() => {
    try {
      transaction.finish();
    } catch (error) {
      setLocalError(describeAIError(error));
    }
  }, [transaction]);

  const { messages, sendMessage, status, stop, error, clearError } =
    useChat<SkinAgentUIMessage>({
      transport,
      onError: (nextError) => {
        setLocalError(describeAIError(nextError));
        finalizeTransaction();
      },
      onFinish: () => finalizeTransaction(),
    });

  const running = status === "submitted" || status === "streaming";

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (typeof scroller.scrollTo === "function") {
      scroller.scrollTo({
        top: scroller.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    } else {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }, [messages]);

  useEffect(
    () => () => {
      void stop().finally(finalizeTransaction);
    },
    [finalizeTransaction, stop],
  );

  const submitPrompt = async (text: string) => {
    const prompt = text.trim();
    if (!prompt || running || transaction.isOpen) return;

    setLocalError(null);
    clearError();
    try {
      transaction.begin();
      setInput("");
      await sendMessage({ text: prompt });
    } catch (nextError) {
      setLocalError(describeAIError(nextError));
      finalizeTransaction();
    }
  };

  const stopRun = async () => {
    await stop();
    finalizeTransaction();
  };

  const undoAI = () => {
    try {
      transaction.undo();
      setLocalError(null);
    } catch (undoError) {
      setLocalError(
        undoError instanceof Error
          ? undoError.message
          : "没有可撤销的 AI 修改。",
      );
    }
  };

  return (
    <>
      <div
        aria-busy={running}
        aria-label="AI 对话记录"
        className="chat-scroll"
        ref={scrollRef}
        role="log"
      >
        {messages.length === 0 ? (
          <EmptyChat onSuggestion={(prompt) => void submitPrompt(prompt)} />
        ) : (
          messages.map((message) => (
            <div
              className={`message-row${message.role === "user" ? " user" : ""}`}
              key={message.id}
            >
              <span className="message-avatar">
                <Icon
                  name={message.role === "user" ? "user" : "bot"}
                  size={16}
                />
              </span>
              <div className="message-content">
                {message.parts.map((part, index) => {
                  if (isTextUIPart(part) && part.text) {
                    return (
                      <div
                        className="message-bubble"
                        key={`${message.id}-${index}`}
                      >
                        {part.text}
                      </div>
                    );
                  }
                  if (isToolUIPart(part)) {
                    return (
                      <ToolActivity
                        key={`${message.id}-${part.toolCallId}`}
                        part={part}
                      />
                    );
                  }
                  return null;
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          if (running) void stopRun();
          else void submitPrompt(input);
        }}
      >
        {(localError ?? (error ? describeAIError(error) : null)) ? (
          <div aria-live="polite" className="error-note" role="status">
            {localError ?? (error ? describeAIError(error) : null)}
          </div>
        ) : null}
        <div className="composer-row">
          <textarea
            aria-label="告诉 AI 如何设计皮肤"
            className="chat-input"
            disabled={running}
            maxLength={2000}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void submitPrompt(input);
              }
            }}
            placeholder={
              running ? "AI 正在观察与绘制…" : "描述想要的皮肤风格或修改…"
            }
            rows={2}
            value={input}
          />
          <button
            aria-label={running ? "停止 AI" : "发送给 AI"}
            className={`send-button${running ? " stop" : ""}`}
            disabled={!running && !input.trim()}
            type="submit"
          >
            <Icon name={running ? "stop" : "send"} />
          </button>
        </div>
        <div className="composer-meta">
          <span>
            {running
              ? "手工落笔已暂停，仍可旋转 3D 预览"
              : "皮肤检查图会发送至当前模型；对话不会在刷新后恢复"}
          </span>
          <button className="undo-ai-button" onClick={undoAI} type="button">
            撤销上一轮 AI 修改
          </button>
        </div>
      </form>
    </>
  );
}

function EmptyChat({
  onSuggestion,
}: {
  onSuggestion: (prompt: string) => void;
}) {
  return (
    <div className="chat-empty">
      <div className="chat-empty-mark">
        <Icon name="sparkles" size={26} />
      </div>
      <div>
        <h3>让 AI 真正动手画</h3>
        <p>
          它会先观察多角度预览，再用浏览器工具修改像素，最后旋转模型复查。整轮操作可以一次撤销。
        </p>
      </div>
      <div className="prompt-suggestions">
        {PROMPT_SUGGESTIONS.map((prompt) => (
          <button
            className="prompt-suggestion"
            key={prompt}
            onClick={() => onSuggestion(prompt)}
            type="button"
          >
            <Icon name="chevronRight" size={14} />
            <span>{prompt}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function DisconnectedState({ onConnect }: { onConnect: () => void }) {
  return (
    <div className="chat-scroll">
      <div className="chat-empty">
        <div className="chat-empty-mark">
          <Icon name="bot" size={25} />
        </div>
        <div>
          <h3>连接你的模型</h3>
          <p>
            SkinPilot 需要能看图并调用工具的视觉模型。使用自定义
            OpenAI-compatible Chat Completions 服务时还必须允许浏览器
            CORS；密钥只保留在本标签页。
          </p>
        </div>
        <button
          className="button button-primary"
          onClick={onConnect}
          type="button"
        >
          <Icon name="settings" />
          配置 AI 连接
        </button>
      </div>
    </div>
  );
}

export default AIPanel;

export const AiPanel = AIPanel;
