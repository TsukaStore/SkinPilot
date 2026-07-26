import { useEffect, useMemo, useRef, useState } from "react";
import { imageAttachmentLabel } from "../../ai/imageAttachments";
import {
  MAX_CHAT_SESSIONS,
  useChatSessionStore,
  type ChatSessionRecord,
} from "../../store/chat-session-store";
import {
  summarizeChatSessionChanges,
  useSkinStore,
} from "../../store/skin-store";
import { cx } from "../../styles/cx";
import ui from "../../styles/ui.module.css";
import { Icon } from "../ui/Icon";
import styles from "./AIPanel.module.css";

type ChatHistoryDrawerProps = {
  running: boolean;
  onClose: () => void;
};

const sessionDate = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function ChatHistoryDrawer({
  running,
  onClose,
}: ChatHistoryDrawerProps) {
  const sessions = useChatSessionStore((state) => state.sessions);
  const activeSessionId = useChatSessionStore((state) => state.activeSessionId);
  const history = useSkinStore((state) => state.history);
  const skinAiRunning = useSkinStore((state) => state.isAiRunning);
  const changeCounts = useMemo(
    () => summarizeChatSessionChanges(history),
    [history],
  );
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [pendingRollbackId, setPendingRollbackId] = useState<string | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const cancelDeleteButtonRef = useRef<HTMLButtonElement>(null);
  const cancelRollbackButtonRef = useRef<HTMLButtonElement>(null);
  const busy = running || skinAiRunning;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose]);

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (pendingDeleteId) {
      cancelDeleteButtonRef.current?.focus();
    }
  }, [pendingDeleteId]);

  useEffect(() => {
    if (pendingRollbackId) {
      cancelRollbackButtonRef.current?.focus();
    }
  }, [pendingRollbackId]);

  const createSession = () => {
    try {
      useChatSessionStore.getState().createSession();
      setActionError(null);
      setActionNotice(null);
      onClose();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "无法新建对话。");
    }
  };

  const selectSession = (sessionId: string) => {
    if (busy) return;
    useChatSessionStore.getState().switchSession(sessionId);
    setActionError(null);
    setActionNotice(null);
    onClose();
  };

  const deleteSession = (sessionId: string) => {
    if (busy) return;
    useChatSessionStore.getState().deleteSession(sessionId);
    setPendingDeleteId(null);
    setActionError(null);
    setActionNotice(null);
  };

  const rollbackSession = (session: ChatSessionRecord) => {
    if (busy) return;
    try {
      const result = useSkinStore
        .getState()
        .rollbackChatSessionChanges(session.id);
      const details = [
        result.affectedPixels > 0 ? `${result.affectedPixels} 个像素` : null,
        result.modelChanged ? "体型" : null,
      ].filter((detail): detail is string => detail !== null);
      setPendingRollbackId(null);
      setActionError(null);
      setActionNotice(
        `已回退「${session.title}」的 ${result.transactionCount} 轮修改${
          details.length > 0
            ? `，恢复了${details.join("和")}`
            : "，当前皮肤无需变化"
        }。可用撤销恢复。`,
      );
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "无法回退此对话的修改。",
      );
      setActionNotice(null);
    }
  };

  return (
    <div className={styles.chatHistoryLayer}>
      <div
        aria-hidden="true"
        className={styles.chatHistoryScrim}
        onClick={onClose}
      />
      <aside
        aria-label="会话历史"
        className={styles.chatHistoryDrawer}
        id="ai-chat-history"
      >
        <div className={styles.chatHistoryHeading}>
          <div>
            <span className={styles.chatHistoryKicker}>CHAT ARCHIVE</span>
            <h3>会话历史</h3>
          </div>
          <span className={styles.chatHistoryCount}>
            {sessions.length}/{MAX_CHAT_SESSIONS}
          </span>
          <button
            aria-label="关闭会话历史"
            className={ui.iconButton}
            onClick={onClose}
            ref={closeButtonRef}
            title="关闭会话历史"
            type="button"
          >
            <Icon name="chevronLeft" size={17} />
          </button>
        </div>

        <button
          className={cx(ui.button, ui.buttonPrimary, styles.chatHistoryNew)}
          disabled={busy}
          onClick={createSession}
          type="button"
        >
          <Icon name="plus" size={16} />
          新建对话
        </button>

        {running ? (
          <p className={styles.chatHistoryRunning}>
            当前回复完成后即可切换会话。
          </p>
        ) : null}
        {actionError ? (
          <p
            aria-live="polite"
            className={styles.chatHistoryError}
            role="status"
          >
            {actionError}
          </p>
        ) : null}
        {actionNotice ? (
          <p
            aria-live="polite"
            className={styles.chatHistoryNotice}
            role="status"
          >
            {actionNotice}
          </p>
        ) : null}

        <div className={styles.chatHistoryList}>
          {sessions.map((session) => {
            const active = session.id === activeSessionId;
            const rollbackCount = changeCounts.get(session.id) ?? 0;
            const confirmingDelete = session.id === pendingDeleteId;
            const confirmingRollback = session.id === pendingRollbackId;
            const confirming = confirmingDelete || confirmingRollback;
            return (
              <div
                className={cx(
                  styles.chatHistoryItem,
                  active && styles.active,
                  confirming && styles.confirming,
                  confirmingRollback && styles.confirmingRollback,
                )}
                key={session.id}
              >
                <button
                  aria-current={active ? "true" : undefined}
                  className={styles.chatHistorySelect}
                  disabled={busy || active}
                  onClick={() => selectSession(session.id)}
                  type="button"
                >
                  <span className={styles.chatHistoryTitle}>
                    {session.title}
                  </span>
                  <span className={styles.chatHistoryMeta}>
                    {sessionDate.format(session.updatedAt)} ·{" "}
                    {session.messages.length} 条消息
                    {rollbackCount > 0 ? (
                      <span className={styles.chatHistoryChangeCount}>
                        {" "}
                        · {rollbackCount} 轮修改
                      </span>
                    ) : null}
                  </span>
                  <span className={styles.chatHistoryPreview}>
                    {getSessionPreview(session)}
                  </span>
                </button>

                {confirmingRollback ? (
                  <div className={styles.chatHistoryRollbackConfirm}>
                    <span>回退 {rollbackCount} 轮？</span>
                    <button
                      aria-label={`取消回退会话修改：${session.title}`}
                      className={styles.chatHistoryCancelRollback}
                      onClick={() => setPendingRollbackId(null)}
                      ref={cancelRollbackButtonRef}
                      type="button"
                    >
                      取消
                    </button>
                    <button
                      aria-label={`确认回退会话修改：${session.title}`}
                      className={styles.chatHistoryConfirmRollback}
                      disabled={busy}
                      onClick={() => rollbackSession(session)}
                      type="button"
                    >
                      回退
                    </button>
                  </div>
                ) : confirmingDelete ? (
                  <div className={styles.chatHistoryDeleteConfirm}>
                    <span>删除？</span>
                    <button
                      aria-label={`取消删除会话：${session.title}`}
                      className={styles.chatHistoryCancelDelete}
                      onClick={() => setPendingDeleteId(null)}
                      ref={cancelDeleteButtonRef}
                      type="button"
                    >
                      取消
                    </button>
                    <button
                      aria-label={`确认删除会话：${session.title}`}
                      className={styles.chatHistoryConfirmDelete}
                      disabled={busy}
                      onClick={() => deleteSession(session.id)}
                      type="button"
                    >
                      删除
                    </button>
                  </div>
                ) : (
                  <div className={styles.chatHistoryActions}>
                    <button
                      aria-label={`回退会话修改：${session.title}`}
                      className={styles.chatHistoryRollback}
                      disabled={busy || rollbackCount === 0}
                      onClick={() => {
                        setPendingDeleteId(null);
                        setPendingRollbackId(session.id);
                        setActionError(null);
                        setActionNotice(null);
                      }}
                      title={
                        rollbackCount > 0
                          ? `回退此对话的 ${rollbackCount} 轮皮肤修改`
                          : "此对话暂无可回退的修改"
                      }
                      type="button"
                    >
                      <Icon name="undo" size={15} />
                    </button>
                    <button
                      aria-label={`删除会话：${session.title}`}
                      className={styles.chatHistoryDelete}
                      disabled={busy}
                      onClick={() => {
                        setPendingRollbackId(null);
                        setPendingDeleteId(session.id);
                        setActionError(null);
                        setActionNotice(null);
                      }}
                      title="删除会话"
                      type="button"
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}

function getSessionPreview(session: ChatSessionRecord): string {
  let imageLabel: string | null = null;
  for (
    let messageIndex = session.messages.length - 1;
    messageIndex >= 0;
    messageIndex -= 1
  ) {
    const message = session.messages[messageIndex];
    for (
      let partIndex = message.parts.length - 1;
      partIndex >= 0;
      partIndex -= 1
    ) {
      const part = message.parts[partIndex];
      imageLabel ??= imageAttachmentLabel(part);
      if (
        typeof part === "object" &&
        part !== null &&
        (part as { type?: unknown }).type === "text" &&
        typeof (part as { text?: unknown }).text === "string"
      ) {
        const text = (part as { text: string }).text
          .replace(/\s+/g, " ")
          .trim();
        if (text) return text;
      }
    }
  }
  if (imageLabel) return `图片 · ${imageLabel}`;
  return "尚无消息";
}
