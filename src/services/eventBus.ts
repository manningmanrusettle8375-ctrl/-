import type { TaskEvent } from "../domain.js";

type Listener = (event: TaskEvent) => void;

export class TaskEventBus {
  private readonly listeners = new Map<string, Set<Listener>>();

  subscribe(taskId: string, listener: Listener): () => void {
    const set = this.listeners.get(taskId) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(taskId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(taskId);
    };
  }

  publish(event: TaskEvent): void {
    for (const listener of this.listeners.get(event.task_id) ?? []) {
      listener(event);
    }
  }
}
