import type { ReasoningUIPart } from "ai";
import { useId, useState } from "react";
import { cx } from "../../styles/cx";
import { Icon } from "../ui/Icon";
import styles from "./AIPanel.module.css";
import { MarkdownText } from "./MarkdownText";

export function ReasoningActivity({ part }: { part: ReasoningUIPart }) {
  const streaming = part.state === "streaming";
  const text = typeof part.text === "string" ? part.text : "";
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();

  if (!streaming && !text.trim()) return null;

  return (
    <div className={styles.reasoningCard}>
      <button
        aria-controls={bodyId}
        aria-expanded={expanded}
        className={styles.reasoningToggle}
        onClick={() => setExpanded((current) => !current)}
        type="button"
      >
        <Icon name="sparkles" size={14} />
        <span className={styles.reasoningTitle}>模型思考摘要</span>
        <span
          className={cx(styles.reasoningState, streaming && styles.streaming)}
        >
          {streaming ? "思考中…" : "已完成"}
        </span>
        <span
          aria-hidden="true"
          className={cx(styles.reasoningChevron, expanded && styles.expanded)}
        >
          <Icon name="arrowDown" size={14} />
        </span>
      </button>
      <div
        aria-live="off"
        className={styles.reasoningBody}
        hidden={!expanded}
        id={bodyId}
      >
        {text ? (
          <MarkdownText text={text} />
        ) : (
          <span className={styles.reasoningPlaceholder}>正在组织思路…</span>
        )}
      </div>
    </div>
  );
}
