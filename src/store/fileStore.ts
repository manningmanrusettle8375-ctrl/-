import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { HttpError, nowIso } from "../domain.js";
import type { AppStore, Asset, BillingRecord, Project, RenderTask, TaskEvent, User, VideoCache } from "../domain.js";

interface DatabaseFile {
  users: Record<string, User>;
  assets: Record<string, Asset>;
  videoCaches: Record<string, VideoCache>;
  projects: Record<string, Project>;
  tasks: Record<string, RenderTask>;
  taskEvents: Record<string, TaskEvent[]>;
  billingRecords: Record<string, BillingRecord>;
}

const emptyDb = (): DatabaseFile => ({
  users: {},
  assets: {},
  videoCaches: {},
  projects: {},
  tasks: {},
  taskEvents: {},
  billingRecords: {}
});

class AsyncMutex {
  private chain = Promise.resolve();

  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.chain;
    let release!: () => void;
    this.chain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export class FileStore implements AppStore {
  private readonly dbPath: string;
  private readonly globalMutex = new AsyncMutex();
  private readonly userLocks = new Map<string, AsyncMutex>();

  constructor(dataDir: string) {
    this.dbPath = join(dataDir, "db.json");
  }

  private async readDb(): Promise<DatabaseFile> {
    try {
      const raw = await readFile(this.dbPath, "utf8");
      return { ...emptyDb(), ...(JSON.parse(raw) as DatabaseFile) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return emptyDb();
      }
      throw error;
    }
  }

  private async writeDb(db: DatabaseFile): Promise<void> {
    await mkdir(dirname(this.dbPath), { recursive: true });
    const tmpPath = `${this.dbPath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmpPath, JSON.stringify(db, null, 2), "utf8");
    await rename(tmpPath, this.dbPath);
  }

  private async mutate<T>(fn: (db: DatabaseFile) => T | Promise<T>): Promise<T> {
    return this.globalMutex.runExclusive(async () => {
      const db = await this.readDb();
      const result = await fn(db);
      await this.writeDb(db);
      return result;
    });
  }

  private async read<T>(fn: (db: DatabaseFile) => T): Promise<T> {
    return this.globalMutex.runExclusive(async () => fn(await this.readDb()));
  }

  async getUser(id: string): Promise<User | undefined> {
    return this.read((db) => db.users[id]);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const normalized = email.trim().toLowerCase();
    return this.read((db) => Object.values(db.users).find((user) => user.email?.toLowerCase() === normalized));
  }

  async createUser(user: User): Promise<void> {
    await this.mutate((db) => {
      db.users[user.id] = user;
    });
  }

  async updateUser(user: User): Promise<void> {
    await this.mutate((db) => {
      db.users[user.id] = user;
    });
  }

  async getAsset(id: string): Promise<Asset | undefined> {
    return this.read((db) => db.assets[id]);
  }

  async listAssetsForUser(userId: string): Promise<Asset[]> {
    return this.read((db) => Object.values(db.assets).filter((asset) => asset.user_id === userId || asset.is_public));
  }

  async upsertAsset(asset: Asset): Promise<void> {
    await this.mutate((db) => {
      db.assets[asset.id] = asset;
    });
  }

  async deleteAsset(id: string): Promise<void> {
    await this.mutate((db) => {
      delete db.assets[id];
    });
  }

  async getVideoCache(hashId: string): Promise<VideoCache | undefined> {
    return this.read((db) => db.videoCaches[hashId]);
  }

  async upsertVideoCache(cache: VideoCache): Promise<void> {
    await this.mutate((db) => {
      db.videoCaches[cache.hash_id] = cache;
    });
  }

  async createProject(project: Project): Promise<void> {
    await this.mutate((db) => {
      db.projects[project.id] = project;
    });
  }

  async getProject(id: string): Promise<Project | undefined> {
    return this.read((db) => db.projects[id]);
  }

  async updateProject(project: Project): Promise<void> {
    await this.mutate((db) => {
      db.projects[project.id] = project;
    });
  }

  async createTask(task: RenderTask): Promise<void> {
    await this.mutate((db) => {
      db.tasks[task.id] = task;
    });
  }

  async getTask(id: string): Promise<RenderTask | undefined> {
    return this.read((db) => db.tasks[id]);
  }

  async listTasks(): Promise<RenderTask[]> {
    return this.read((db) => Object.values(db.tasks));
  }

  async updateTask(task: RenderTask): Promise<void> {
    await this.mutate((db) => {
      db.tasks[task.id] = task;
    });
  }

  async appendTaskEvent(event: TaskEvent): Promise<void> {
    await this.mutate((db) => {
      db.taskEvents[event.task_id] ??= [];
      db.taskEvents[event.task_id].push(event);
    });
  }

  async listTaskEvents(taskId: string): Promise<TaskEvent[]> {
    return this.read((db) => [...(db.taskEvents[taskId] ?? [])]);
  }

  async appendBillingRecord(record: BillingRecord): Promise<void> {
    await this.mutate((db) => {
      db.billingRecords[record.id] = record;
    });
  }

  async listBillingRecordsForUser(userId: string): Promise<BillingRecord[]> {
    return this.read((db) => Object.values(db.billingRecords).filter((record) => record.user_id === userId));
  }

  async reserveUserCredits(userId: string, credits: number): Promise<User> {
    return this.withUserLock(userId, async () => {
      const user = await this.getUser(userId);
      if (!user) throw new HttpError(401, "unknown_user", "用户不存在。");
      if (user.credits < credits) {
        throw new HttpError(402, "insufficient_credits", `算力点数不足，需要 ${credits} 点，当前余额 ${user.credits} 点。`);
      }
      const updated = {
        ...user,
        credits: user.credits - credits,
        locked_credits: user.locked_credits + credits,
        updated_at: nowIso()
      };
      await this.updateUser(updated);
      return updated;
    });
  }

  async commitUserCredits(userId: string, credits: number): Promise<void> {
    await this.withUserLock(userId, async () => {
      const user = await this.getUser(userId);
      if (!user) return;
      await this.updateUser({
        ...user,
        locked_credits: Math.max(0, user.locked_credits - credits),
        updated_at: nowIso()
      });
    });
  }

  async releaseUserCredits(userId: string, credits: number): Promise<void> {
    await this.withUserLock(userId, async () => {
      const user = await this.getUser(userId);
      if (!user) return;
      await this.updateUser({
        ...user,
        credits: user.credits + credits,
        locked_credits: Math.max(0, user.locked_credits - credits),
        updated_at: nowIso()
      });
    });
  }

  async withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    let mutex = this.userLocks.get(userId);
    if (!mutex) {
      mutex = new AsyncMutex();
      this.userLocks.set(userId, mutex);
    }
    return mutex.runExclusive(fn);
  }
}
