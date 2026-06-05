import type {
  AppStore,
  Asset,
  Project,
  RenderTask,
  TaskEvent,
  User,
  BillingRecord,
  VideoCache
} from "../domain.js";
import { HttpError, nowIso } from "../domain.js";

type FirestoreConstructor = new () => FirestoreClient;
type FirestoreClient = {
  collection(name: string): FirestoreCollection;
  runTransaction<T>(fn: (transaction: FirestoreTransaction) => Promise<T>): Promise<T>;
};
type FirestoreCollection = {
  doc(id: string): FirestoreDoc;
  where(field: string, op: "==" | string, value: unknown): FirestoreQuery;
  orderBy(field: string, direction?: "asc" | "desc"): FirestoreQuery;
  get(): Promise<{ docs: FirestoreSnapshot[] }>;
};
type FirestoreDoc = {
  set(data: unknown): Promise<void>;
  get(): Promise<FirestoreSnapshot>;
  collection(name: string): FirestoreCollection;
  delete(): Promise<void>;
};
type FirestoreQuery = {
  get(): Promise<{ docs: FirestoreSnapshot[] }>;
  orderBy(field: string, direction?: "asc" | "desc"): FirestoreQuery;
};
type FirestoreSnapshot = {
  id: string;
  exists: boolean;
  data(): unknown;
};
type FirestoreTransaction = {
  get(doc: FirestoreDoc): Promise<FirestoreSnapshot>;
  set(doc: FirestoreDoc, data: unknown): void;
};

export class FirestoreStore implements AppStore {
  private readonly dbPromise = this.createClient();
  private readonly locks = new Map<string, Promise<unknown>>();

  async getUser(id: string): Promise<User | undefined> {
    return this.getDoc<User>("users", id);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const db = await this.dbPromise;
    const snapshot = await db.collection("users").where("email", "==", email.trim().toLowerCase()).get();
    return snapshot.docs[0]?.data() as User | undefined;
  }

  async createUser(user: User): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("users").doc(user.id).set(user);
  }

  async updateUser(user: User): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("users").doc(user.id).set(user);
  }

  async getAsset(id: string): Promise<Asset | undefined> {
    return this.getDoc<Asset>("assets", id);
  }

  async listAssetsForUser(userId: string): Promise<Asset[]> {
    const db = await this.dbPromise;
    const [privateAssets, publicAssets] = await Promise.all([
      db.collection("assets").where("user_id", "==", userId).get(),
      db.collection("assets").where("is_public", "==", true).get()
    ]);
    const map = new Map<string, Asset>();
    for (const doc of [...privateAssets.docs, ...publicAssets.docs]) {
      map.set(doc.id, doc.data() as Asset);
    }
    return [...map.values()];
  }

  async upsertAsset(asset: Asset): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("assets").doc(asset.id).set(asset);
  }

  async deleteAsset(id: string): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("assets").doc(id).delete();
  }

  async getVideoCache(hashId: string): Promise<VideoCache | undefined> {
    return this.getDoc<VideoCache>("videoCaches", hashId);
  }

  async upsertVideoCache(cache: VideoCache): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("videoCaches").doc(cache.hash_id).set(cache);
  }

  async createProject(project: Project): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("projects").doc(project.id).set(project);
  }

  async getProject(id: string): Promise<Project | undefined> {
    return this.getDoc<Project>("projects", id);
  }

  async updateProject(project: Project): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("projects").doc(project.id).set(project);
  }

  async createTask(task: RenderTask): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("tasks").doc(task.id).set(task);
  }

  async getTask(id: string): Promise<RenderTask | undefined> {
    return this.getDoc<RenderTask>("tasks", id);
  }

  async listTasks(): Promise<RenderTask[]> {
    const db = await this.dbPromise;
    const snapshot = await db.collection("tasks").get();
    return snapshot.docs.map((doc) => doc.data() as RenderTask);
  }

  async updateTask(task: RenderTask): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("tasks").doc(task.id).set(task);
  }

  async appendTaskEvent(event: TaskEvent): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("tasks").doc(event.task_id).collection("events").doc(event.id).set(event);
  }

  async listTaskEvents(taskId: string): Promise<TaskEvent[]> {
    const db = await this.dbPromise;
    const snapshot = await db
      .collection("tasks")
      .doc(taskId)
      .collection("events")
      .orderBy("created_at", "asc")
      .get();
    return snapshot.docs.map((doc) => doc.data() as TaskEvent);
  }

  async appendBillingRecord(record: BillingRecord): Promise<void> {
    const db = await this.dbPromise;
    await db.collection("billingRecords").doc(record.id).set(record);
  }

  async listBillingRecordsForUser(userId: string): Promise<BillingRecord[]> {
    const db = await this.dbPromise;
    const snapshot = await db.collection("billingRecords").where("user_id", "==", userId).get();
    return snapshot.docs.map((doc) => doc.data() as BillingRecord);
  }

  async reserveUserCredits(userId: string, credits: number): Promise<User> {
    const db = await this.dbPromise;
    const userRef = db.collection("users").doc(userId);
    return db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(userRef);
      if (!snapshot.exists) throw new HttpError(401, "unknown_user", "用户不存在。");
      const user = snapshot.data() as User;
      if (user.credits < credits) {
        throw new HttpError(402, "insufficient_credits", `算力点数不足，需要 ${credits} 点，当前余额 ${user.credits} 点。`);
      }
      const updated: User = {
        ...user,
        credits: user.credits - credits,
        locked_credits: user.locked_credits + credits,
        updated_at: nowIso()
      };
      transaction.set(userRef, updated);
      return updated;
    });
  }

  async commitUserCredits(userId: string, credits: number): Promise<void> {
    const db = await this.dbPromise;
    const userRef = db.collection("users").doc(userId);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(userRef);
      if (!snapshot.exists) return;
      const user = snapshot.data() as User;
      transaction.set(userRef, {
        ...user,
        locked_credits: Math.max(0, user.locked_credits - credits),
        updated_at: nowIso()
      });
    });
  }

  async releaseUserCredits(userId: string, credits: number): Promise<void> {
    const db = await this.dbPromise;
    const userRef = db.collection("users").doc(userId);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(userRef);
      if (!snapshot.exists) return;
      const user = snapshot.data() as User;
      transaction.set(userRef, {
        ...user,
        credits: user.credits + credits,
        locked_credits: Math.max(0, user.locked_credits - credits),
        updated_at: nowIso()
      });
    });
  }

  async withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(userId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current);
    this.locks.set(userId, chained);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(userId) === chained) this.locks.delete(userId);
    }
  }

  private async getDoc<T>(collection: string, id: string): Promise<T | undefined> {
    const db = await this.dbPromise;
    const snapshot = await db.collection(collection).doc(id).get();
    return snapshot.exists ? (snapshot.data() as T) : undefined;
  }

  private async createClient(): Promise<FirestoreClient> {
    const dynamicImport = new Function("specifier", "return import(specifier)") as (
      specifier: string
    ) => Promise<{ Firestore: FirestoreConstructor }>;
    const module = await dynamicImport("@google-cloud/firestore");
    return new module.Firestore();
  }
}
