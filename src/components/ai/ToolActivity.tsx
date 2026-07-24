import { getToolName, isToolUIPart } from "ai";
import type { SkinAgentUIMessage } from "../../ai/agent";
import { describeAIError } from "../../ai/errors";
import { cx } from "../../styles/cx";
import { Icon } from "../ui/Icon";
import styles from "./AIPanel.module.css";

type SkinMessagePart = SkinAgentUIMessage["parts"][number];

const TOOL_LABELS: Record<string, string> = {
  inspectSkin: "检查多角度皮肤",
  querySkin: "查询皮肤信息",
  applySkinOperations: "绘制皮肤像素",
  setPreview: "调整 3D 预览",
  setModelType: "切换角色体型",
};

type ToolActivityProps = {
  part: SkinMessagePart;
};

export function ToolActivity({ part }: ToolActivityProps) {
  if (!isToolUIPart(part)) return null;

  const toolName = getToolName(part);
  const isDone = part.state === "output-available";
  const isError = part.state === "output-error";
  const stateLabel = isError ? "失败" : isDone ? "完成" : "进行中";

  return (
    <div className={styles.toolStepCard}>
      <div className={styles.toolStepHead}>
        <Icon
          name={toolName === "inspectSkin" ? "eye" : "sparkles"}
          size={15}
        />
        <span>{TOOL_LABELS[toolName] ?? toolName}</span>
        <span
          aria-label={stateLabel}
          className={cx(
            styles.toolStepState,
            isDone && styles.done,
            isError && styles.error,
          )}
        />
      </div>
      <span>{describeToolPart(toolName, part)}</span>
    </div>
  );
}

function describeToolPart(
  toolName: string,
  part: { state: string; errorText?: string; output?: unknown },
): string {
  if (part.state === "output-error") {
    return describeAIError(part.errorText ?? "工具执行失败");
  }
  if (part.state !== "output-available") return "正在准备并执行工具…";

  const output = part.output;
  if (typeof output !== "object" || output === null) return "工具已完成";
  const value = output as Record<string, unknown>;

  if (toolName === "inspectSkin") {
    const views = Array.isArray(value.views)
      ? value.views.join(" / ")
      : "多角度";
    return `已读取 ${views} · 修订 ${String(value.revision ?? "—")}`;
  }
  if (toolName === "querySkin") {
    const bits: string[] = [];
    if (Array.isArray(value.samples)) bits.push(`采样 ${value.samples.length}`);
    if (value.palette) bits.push("调色板");
    if (Array.isArray(value.surfaceStats)) {
      bits.push(`面统计 ${value.surfaceStats.length}`);
    }
    if (Array.isArray(value.listSurfaces)) {
      bits.push(`目录 ${value.listSurfaces.length}`);
    }
    return bits.length > 0
      ? `${bits.join(" · ")} · 修订 ${String(value.revision ?? "—")}`
      : `已查询 · 修订 ${String(value.revision ?? "—")}`;
  }
  if (toolName === "applySkinOperations") {
    return `已修改 ${String(value.affectedPixels ?? 0)} 个像素 · 修订 ${String(value.revision ?? "—")}`;
  }
  if (toolName === "setPreview") return "用户预览已同步切换";
  if (toolName === "setModelType") {
    return `已切换为 ${value.modelType === "slim" ? "Alex（纤细）" : "Steve（经典）"}`;
  }
  return "工具已完成";
}
