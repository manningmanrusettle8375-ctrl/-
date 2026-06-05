import type { AppConfig } from "../config.js";
import type { AppStore } from "../domain.js";
import { FileStore } from "./fileStore.js";
import { FirestoreStore } from "./firestoreStore.js";

export function createStore(config: AppConfig): AppStore {
  if (config.storeDriver === "firestore") return new FirestoreStore();
  return new FileStore(config.dataDir);
}
