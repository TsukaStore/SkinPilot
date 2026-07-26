import { useChat } from "@ai-sdk/react";
import {
  DirectChatTransport,
  isFileUIPart,
  isReasoningUIPart,
  isTextUIPart,
  isToolUIPart,
} from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  clearConnection,
  createDefaultConnection,
  isConnectionReady,
  loadConnection,
  resolveReasoningSettings,
  saveConnection,
  type AIConnection,
} from "../../ai/connection";
import { createSkinAgent, type SkinAgentUIMessage } from "../../ai/agent";
import {
  buildChatHistoryDocument,
  downloadChatHistoryJson,
  readChatHistoryFile,
} from "../../ai/chatHistory";
import { describeAIError } from "../../ai/errors";
import {
  IMAGE_ATTACHMENT_ACCEPT,
  imageAttachmentLabel,
  isStoredUserImagePart,
  measureUserImageDataBytes,
  prepareImageAttachments,
  type PendingImageAttachment,
} from "../../ai/imageAttachments";
import {
  createBrowserSkinRuntime,
  type SkinAgentRuntime,
} from "../../ai/runtime";
import { AITransactionController } from "../../ai/transaction";
import {
  useChatSessionStore,
  type ChatSessionMessage,
} from "../../store/chat-session-store";
import { Icon } from "../ui/Icon";
import { ChatHistoryDrawer } from "./ChatHistoryDrawer";
import { ConnectionSettings } from "./ConnectionSettings";
import { MarkdownText } from "./MarkdownText";
import { ReasoningActivity } from "./ReasoningActivity";
import { ToolActivity } from "./ToolActivity";
import { cx } from "../../styles/cx";
import panel from "../../styles/panel.module.css";
import ui from "../../styles/ui.module.css";
import styles from "./AIPanel.module.css";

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

type ChatSessionNotice = {
  sessionId: string;
  workspaceGeneration: number;
  message: string;
};

export function AIPanel({
  className = "",
  mobileActive = false,
  runtime: runtimeProp,
}: AIPanelProps) {
  const [connection, setConnection] = useState<AIConnection>(loadConnection);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [chatRunning, setChatRunning] = useState(false);
  const [chatNotice, setChatNotice] = useState<ChatSessionNotice | null>(null);
  const [sessionNumber, setSessionNumber] = useState(0);
  const historyButtonRef = useRef<HTMLButtonElement>(null);
  const activeSessionId = useChatSessionStore((state) => state.activeSessionId);
  const workspaceGeneration = useChatSessionStore(
    (state) => state.workspaceGeneration,
  );
  const runtime = useMemo(
    () => runtimeProp ?? createBrowserSkinRuntime(),
    [runtimeProp],
  );
  const connected = isConnectionReady(connection);
  const closeHistory = useCallback(() => {
    setHistoryOpen(false);
    queueMicrotask(() => historyButtonRef.current?.focus());
  }, []);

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

  const openSettings = () => {
    setHistoryOpen(false);
    setSettingsOpen(true);
  };

  return (
    <section
      id="panel-ai"
      aria-label="AI 像素设计搭档"
      className={cx(
        panel.workspacePanel,
        styles.aiPanel,
        mobileActive && panel.mobileActive,
        mobileActive && styles.mobileActive,
        className,
      )}
    >
      <div className={panel.panelHeading}>
        <Icon name="sparkles" size={20} />
        <div className={panel.panelTitleGroup}>
          <span className={panel.panelKicker}>AI COPILOT</span>
          <h2 className={panel.panelTitle}>像素设计搭档</h2>
        </div>
        <button
          aria-controls="ai-chat-history"
          aria-expanded={historyOpen}
          aria-label={historyOpen ? "关闭会话历史" : "打开会话历史"}
          className={ui.iconButton}
          onClick={() => (historyOpen ? closeHistory() : setHistoryOpen(true))}
          ref={historyButtonRef}
          title="会话历史"
          type="button"
        >
          <Icon name="history" />
        </button>
        <button
          aria-label="打开 AI 连接设置"
          className={ui.iconButton}
          onClick={openSettings}
          type="button"
        >
          <Icon name="settings" />
        </button>
      </div>

      <div className={styles.aiPanelBody}>
        {historyOpen ? (
          <ChatHistoryDrawer running={chatRunning} onClose={closeHistory} />
        ) : null}
        <div
          aria-hidden={historyOpen}
          className={styles.aiChatContent}
          inert={historyOpen}
        >
          <div className={styles.aiConnectionBar}>
            <span
              aria-hidden="true"
              className={cx(
                styles.connectionDot,
                !connected && styles.disconnected,
              )}
            />
            <span className={styles.connectionName}>
              {connected
                ? `${connection.kind === "openai-responses" ? "Responses API" : "自定义 Chat Completions"} · ${connection.modelId}${
                    connection.contextWindow
                      ? ` · ${Math.round(connection.contextWindow / 1000)}K`
                      : ""
                  }`
                : "尚未连接模型服务"}
            </span>
            <button
              className={cx(ui.button, ui.buttonSmall)}
              onClick={openSettings}
              type="button"
            >
              {connected ? "切换" : "连接"}
            </button>
          </div>

          {connected ? (
            <ChatSession
              connection={connection}
              key={`${connection.kind}:${connection.baseURL}:${connection.modelId}:${sessionNumber}:${workspaceGeneration}:${activeSessionId}`}
              notice={
                chatNotice?.sessionId === activeSessionId &&
                chatNotice.workspaceGeneration === workspaceGeneration
                  ? chatNotice.message
                  : null
              }
              onNoticeChange={setChatNotice}
              onRunningChange={setChatRunning}
              runtime={runtime}
              sessionId={activeSessionId}
              workspaceGeneration={workspaceGeneration}
            />
          ) : (
            <DisconnectedState onConnect={openSettings} />
          )}
        </div>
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
  sessionId,
  notice,
  onNoticeChange,
  onRunningChange,
  runtime,
  workspaceGeneration,
}: {
  connection: AIConnection;
  sessionId: string;
  notice: string | null;
  onNoticeChange: (notice: ChatSessionNotice | null) => void;
  onRunningChange: (running: boolean) => void;
  runtime: SkinAgentRuntime;
  workspaceGeneration: number;
}) {
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<PendingImageAttachment[]>([]);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const transaction = useMemo(
    () => new AITransactionController(runtime),
    [runtime],
  );
  const agent = useMemo(
    () => createSkinAgent({ connection, runtime }),
    [connection, runtime],
  );
  const reasoning = resolveReasoningSettings(connection);
  const transport = useMemo(
    () =>
      new DirectChatTransport({
        agent,
        onError: describeAIError,
        sendReasoning: reasoning.enabled,
      }),
    [agent, reasoning.enabled],
  );
  const chatImportGeneration = useChatSessionStore(
    (state) => state.importGeneration,
  );
  const appliedImportGeneration = useRef(chatImportGeneration);
  const [initialMessages] = useState(() => {
    const session = useChatSessionStore
      .getState()
      .sessions.find((entry) => entry.id === sessionId);
    return (session?.messages ?? []).map((message) => ({
      ...message,
      parts: message.parts,
    })) as SkinAgentUIMessage[];
  });

  const finalizeTransaction = useCallback(() => {
    try {
      transaction.finish();
    } catch (error) {
      setLocalError(describeAIError(error));
    }
  }, [transaction]);

  const {
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    error,
    clearError,
  } = useChat<SkinAgentUIMessage>({
    id: sessionId,
    messages: initialMessages,
    transport,
    onError: (nextError) => {
      onNoticeChange(null);
      setLocalError(describeAIError(nextError));
      finalizeTransaction();
    },
    onFinish: () => finalizeTransaction(),
  });

  const running = status === "submitted" || status === "streaming";
  const contextNotice =
    messages.length >= 12
      ? "对话较长：本机历史仍完整，发给模型时会压缩旧附件、检查图与工具细节。"
      : null;

  // Publish transcript for project export.
  useEffect(() => {
    useChatSessionStore
      .getState()
      .publishFromUi(
        sessionId,
        workspaceGeneration,
        messages as ChatSessionMessage[],
      );
  }, [messages, sessionId, workspaceGeneration]);

  // Apply project/chat imports that arrive via the session store.
  useEffect(() => {
    if (chatImportGeneration === appliedImportGeneration.current) return;
    const chatState = useChatSessionStore.getState();
    if (chatState.activeSessionId !== sessionId) return;
    appliedImportGeneration.current = chatImportGeneration;
    const imported = chatState.messages;
    setMessages(imported as SkinAgentUIMessage[]);
  }, [chatImportGeneration, sessionId, setMessages]);

  useEffect(() => {
    onRunningChange(running);
  }, [onRunningChange, running]);

  useEffect(
    () => () => {
      onRunningChange(false);
    },
    [onRunningChange],
  );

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

  const addImageFiles = async (files: FileList | null) => {
    if (!files?.length || running || attachmentBusy) return;
    setAttachmentBusy(true);
    setLocalError(null);
    try {
      const chatState = useChatSessionStore.getState();
      const storedImageDataBytes = chatState.sessions.reduce(
        (total, session) => total + measureUserImageDataBytes(session.messages),
        0,
      );
      const nextAttachments = await prepareImageAttachments(
        files,
        attachments,
        storedImageDataBytes,
      );
      setAttachments((current) => [...current, ...nextAttachments]);
    } catch (attachmentError) {
      setLocalError(
        attachmentError instanceof Error
          ? attachmentError.message
          : "无法添加图片。",
      );
    } finally {
      setAttachmentBusy(false);
      if (attachmentInputRef.current) attachmentInputRef.current.value = "";
    }
  };

  const submitPrompt = async (text: string) => {
    const prompt = text.trim();
    if (
      (!prompt && attachments.length === 0) ||
      running ||
      attachmentBusy ||
      transaction.isOpen
    ) {
      return;
    }

    onNoticeChange(null);
    setLocalError(null);
    clearError();
    try {
      transaction.begin();
      const files = attachments.map((attachment) => attachment.part);
      setInput("");
      setAttachments([]);
      await sendMessage(prompt ? { text: prompt, files } : { files });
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

  const startNewChat = () => {
    if (running) return;
    try {
      useChatSessionStore.getState().createSession();
      onNoticeChange(null);
      setLocalError(null);
      clearError();
    } catch (newChatError) {
      setLocalError(
        newChatError instanceof Error ? newChatError.message : "无法新建对话。",
      );
    }
  };

  const exportChatHistory = () => {
    if (running || messages.length === 0) return;
    try {
      const history = buildChatHistoryDocument(messages, {
        connection: {
          kind: connection.kind,
          baseURL: connection.baseURL,
          modelId: connection.modelId,
          contextWindow: connection.contextWindow,
          reasoningEnabled: connection.reasoningEnabled,
          reasoningEffort: connection.reasoningEffort,
        },
        imagePolicy: "user",
      });
      downloadChatHistoryJson(history);
      onNoticeChange(null);
      setLocalError(null);
    } catch (exportError) {
      setLocalError(
        exportError instanceof Error ? exportError.message : "导出对话失败。",
      );
    }
  };

  const importChatHistory = async (file: File | null) => {
    if (!file || running) return;
    try {
      const imported = await readChatHistoryFile(file);
      const chatState = useChatSessionStore.getState();
      if (chatState.workspaceGeneration !== workspaceGeneration) return;
      const importedSessionId = chatState.importSession(imported.messages);
      onNoticeChange({
        sessionId: importedSessionId,
        workspaceGeneration,
        message: imported.imagesWereStripped
          ? "已导入对话历史。导出时检查图可能已省略，需要外观请重新 inspectSkin。"
          : "已导入对话历史。",
      });
      setLocalError(null);
      clearError();
    } catch (importError) {
      if (
        useChatSessionStore.getState().workspaceGeneration !==
        workspaceGeneration
      ) {
        return;
      }
      onNoticeChange(null);
      setLocalError(
        importError instanceof Error ? importError.message : "导入对话失败。",
      );
    } finally {
      if (importInputRef.current) importInputRef.current.value = "";
    }
  };

  return (
    <>
      <div className={styles.chatToolbar}>
        <span className={styles.chatToolbarNote}>
          {contextNotice ??
            "对话与附件保存在本机；发给模型时只携带最近的历史图片。"}
        </span>
        <div className={styles.chatToolbarActions}>
          <input
            accept="application/json,.json"
            aria-label="导入对话历史 JSON"
            className="sr-only"
            onChange={(event) => {
              void importChatHistory(event.target.files?.[0] ?? null);
            }}
            ref={importInputRef}
            type="file"
          />
          <button
            className={cx(ui.button, ui.buttonSmall)}
            disabled={running}
            onClick={() => importInputRef.current?.click()}
            type="button"
          >
            导入
          </button>
          <button
            className={cx(ui.button, ui.buttonSmall)}
            disabled={running || messages.length === 0}
            onClick={exportChatHistory}
            type="button"
          >
            导出
          </button>
          <button
            className={cx(ui.button, ui.buttonSmall)}
            disabled={running || messages.length === 0}
            onClick={startNewChat}
            type="button"
          >
            新对话
          </button>
        </div>
      </div>
      <div
        aria-busy={running}
        aria-label="AI 对话记录"
        className={styles.chatScroll}
        ref={scrollRef}
        role="log"
      >
        {messages.length === 0 ? (
          <EmptyChat onSuggestion={(prompt) => void submitPrompt(prompt)} />
        ) : (
          messages.map((message) => (
            <div
              className={cx(
                styles.messageRow,
                message.role === "user" && styles.user,
              )}
              key={message.id}
            >
              <span className={styles.messageAvatar}>
                <Icon
                  name={message.role === "user" ? "user" : "bot"}
                  size={16}
                />
              </span>
              <div className={styles.messageContent}>
                {message.parts.map((part, index) => {
                  if (isFileUIPart(part) && isStoredUserImagePart(part)) {
                    const label =
                      imageAttachmentLabel(part) ?? `图片 ${index + 1}`;
                    return (
                      <a
                        aria-label={`查看对话图片：${label}`}
                        className={styles.messageImageLink}
                        href={part.url}
                        key={`${message.id}-${index}`}
                        rel="noopener"
                        target="_blank"
                      >
                        <img
                          alt={`对话图片：${label}`}
                          className={styles.messageImage}
                          decoding="async"
                          loading="lazy"
                          src={part.url}
                        />
                        <span>{label}</span>
                      </a>
                    );
                  }
                  if (isReasoningUIPart(part)) {
                    return (
                      <ReasoningActivity
                        key={`${message.id}-${index}`}
                        part={part}
                      />
                    );
                  }
                  if (isTextUIPart(part) && part.text) {
                    return (
                      <div
                        className={styles.messageBubble}
                        key={`${message.id}-${index}`}
                      >
                        {message.role === "assistant" ? (
                          <MarkdownText text={part.text} />
                        ) : (
                          part.text
                        )}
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
        className={cx(
          styles.chatComposer,
          dragActive && styles.chatComposerDragActive,
        )}
        onDragEnter={(event) => {
          if (!running && event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            setDragActive(true);
          }
        }}
        onDragLeave={(event) => {
          if (
            !event.currentTarget.contains(event.relatedTarget as Node | null)
          ) {
            setDragActive(false);
          }
        }}
        onDragOver={(event) => {
          if (!running && event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);
          void addImageFiles(event.dataTransfer.files);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (running) void stopRun();
          else void submitPrompt(input);
        }}
      >
        {(localError ?? (error ? describeAIError(error) : null)) ? (
          <div aria-live="polite" className={styles.errorNote} role="status">
            {localError ?? (error ? describeAIError(error) : null)}
          </div>
        ) : notice ? (
          <div aria-live="polite" className={styles.infoNote} role="status">
            {notice}
          </div>
        ) : null}
        {attachments.length > 0 ? (
          <div aria-label="待发送图片" className={styles.pendingAttachments}>
            {attachments.map((attachment) => {
              const label = imageAttachmentLabel(attachment.part) ?? "图片参考";
              return (
                <div className={styles.pendingAttachment} key={attachment.id}>
                  <img alt={`待发送图片：${label}`} src={attachment.part.url} />
                  <button
                    aria-label={`移除图片：${label}`}
                    disabled={attachmentBusy || running}
                    onClick={() =>
                      setAttachments((current) =>
                        current.filter((item) => item.id !== attachment.id),
                      )
                    }
                    title="移除图片"
                    type="button"
                  >
                    <Icon name="trash" size={14} />
                  </button>
                  <span title={label}>{label}</span>
                </div>
              );
            })}
          </div>
        ) : null}
        <div className={styles.composerRow}>
          <input
            accept={IMAGE_ATTACHMENT_ACCEPT}
            aria-label="添加对话图片"
            className="sr-only"
            multiple
            onChange={(event) => void addImageFiles(event.target.files)}
            ref={attachmentInputRef}
            type="file"
          />
          <button
            aria-label="添加图片"
            className={styles.attachButton}
            disabled={running || attachmentBusy}
            onClick={() => attachmentInputRef.current?.click()}
            title="添加图片"
            type="button"
          >
            <Icon name="image" />
          </button>
          <textarea
            aria-label="告诉 AI 如何设计皮肤"
            className={styles.chatInput}
            disabled={running}
            maxLength={2000}
            onChange={(event) => setInput(event.target.value)}
            onPaste={(event) => {
              if (event.clipboardData.files.length > 0) {
                void addImageFiles(event.clipboardData.files);
              }
            }}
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
            className={cx(styles.sendButton, running && styles.stop)}
            disabled={
              !running &&
              (attachmentBusy || (!input.trim() && attachments.length === 0))
            }
            type="submit"
          >
            <Icon name={running ? "stop" : "send"} />
          </button>
        </div>
        <div className={styles.composerMeta}>
          <span>
            {running
              ? "手工落笔已暂停，仍可旋转 3D 预览"
              : connection.contextWindow
                ? `上下文约 ${Math.round(connection.contextWindow / 1000)}K · 附件与检查图发送至当前模型；原图保存在本机`
                : "附件与皮肤检查图会发送至当前模型；原图保存在本机"}
          </span>
          <button
            className={styles.undoAiButton}
            onClick={undoAI}
            type="button"
          >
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
    <div className={styles.chatEmpty}>
      <div className={styles.chatEmptyMark}>
        <Icon name="sparkles" size={26} />
      </div>
      <div>
        <h3>让 AI 真正动手画</h3>
        <p>
          它会先观察多角度预览，再用浏览器工具修改像素，最后旋转模型复查。整轮操作可以一次撤销。
        </p>
      </div>
      <div className={styles.promptSuggestions}>
        {PROMPT_SUGGESTIONS.map((prompt) => (
          <button
            className={styles.promptSuggestion}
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
    <div className={styles.chatScroll}>
      <div className={styles.chatEmpty}>
        <div className={styles.chatEmptyMark}>
          <Icon name="bot" size={25} />
        </div>
        <div>
          <h3>连接你的模型</h3>
          <p>
            SkinPilot 需要能看图并调用工具的视觉模型。使用自定义
            OpenAI-compatible Chat Completions 服务时还必须允许浏览器
            CORS；密钥与对话会保存在本机浏览器。
          </p>
        </div>
        <button
          className={cx(ui.button, ui.buttonPrimary)}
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
