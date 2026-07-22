import type { SkinAgentRuntime } from "./runtime";

/** Groups every tool mutation from one user prompt into one undo entry. */
export class AITransactionController {
  private open = false;

  constructor(private readonly runtime: SkinAgentRuntime) {}

  get isOpen(): boolean {
    return this.open;
  }

  begin(): void {
    if (this.open) throw new Error("上一轮 AI 修改尚未结束。");
    this.runtime.beginTransaction();
    this.open = true;
  }

  finish(): void {
    if (!this.open) return;
    this.open = false;
    this.runtime.commitTransaction();
  }

  undo(): void {
    if (this.open) throw new Error("请先停止当前 AI 设计，再执行撤销。");
    this.runtime.undoTransaction();
  }
}
