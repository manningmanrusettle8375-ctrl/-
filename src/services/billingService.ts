import type { AppStore, RenderMode } from "../domain.js";
import { nowIso } from "../domain.js";
import { clamp, id } from "../utils.js";

interface BillingContext {
  taskId?: string;
  projectId?: string;
  description?: string;
}

export class BillingService {
  constructor(private readonly store: AppStore) {}

  estimateCredits(estimatedSeconds: number, mode: RenderMode): number {
    const rate = mode === "avatar" ? 3 : mode === "remix" ? 1.2 : 1;
    return clamp(Math.ceil(estimatedSeconds * rate), 8, 2000);
  }

  async lockCredits(userId: string, credits: number, context: BillingContext = {}): Promise<void> {
    const user = await this.store.reserveUserCredits(userId, credits);
    await this.store.appendBillingRecord({
      id: id("bill"),
      user_id: userId,
      type: "lock",
      credits,
      balance_after: user.credits,
      locked_after: user.locked_credits,
      task_id: context.taskId,
      project_id: context.projectId,
      description: context.description || "视频任务创建，冻结预估算力点数。",
      created_at: nowIso()
    });
  }

  async commitLockedCredits(userId: string, credits: number, context: BillingContext = {}): Promise<void> {
    await this.store.commitUserCredits(userId, credits);
    const user = await this.store.getUser(userId);
    if (!user) return;
    await this.store.appendBillingRecord({
      id: id("bill"),
      user_id: userId,
      type: "commit",
      credits,
      balance_after: user.credits,
      locked_after: user.locked_credits,
      task_id: context.taskId,
      project_id: context.projectId,
      description: context.description || "视频生成成功，正式扣除冻结算力点数。",
      created_at: nowIso()
    });
  }

  async releaseLockedCredits(userId: string, credits: number, context: BillingContext = {}): Promise<void> {
    await this.store.releaseUserCredits(userId, credits);
    const user = await this.store.getUser(userId);
    if (!user) return;
    await this.store.appendBillingRecord({
      id: id("bill"),
      user_id: userId,
      type: "release",
      credits,
      balance_after: user.credits,
      locked_after: user.locked_credits,
      task_id: context.taskId,
      project_id: context.projectId,
      description: context.description || "任务失败或超时，退回冻结算力点数。",
      created_at: nowIso()
    });
  }
}
