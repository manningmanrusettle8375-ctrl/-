export type UserTier = "free" | "pro";
export type AssetType = "voice_model" | "video_avatar";
export type AssetStatus = "pending" | "verified" | "failed";
export type ProjectStatus =
  | "parsing"
  | "rewriting"
  | "synthesizing"
  | "rendering"
  | "completed"
  | "failed";

export type RenderMode = "faceless" | "avatar" | "remix";
export type TaskStreamState =
  | "pending"
  | "fetching_assets"
  | "rendering_audio"
  | "rendering_video"
  | "completed_url"
  | "failed";

export interface TaskFailureDiagnosis {
  code: string;
  title: string;
  message: string;
  reason?: string;
  fix_steps?: string[];
  action_label: string;
  action_target: "assets" | "model_console" | "history" | "rewrite" | "account" | "external" | "none";
  severity: "warning" | "error";
}

export interface User {
  id: string;
  email?: string;
  display_name?: string;
  password_hash?: string;
  password_salt?: string;
  tier: UserTier;
  credits: number;
  locked_credits: number;
  invite_code: string;
  created_at: string;
  updated_at: string;
}

export interface Asset {
  id: string;
  user_id: string;
  type: AssetType;
  status: AssetStatus;
  file_url: string;
  file_name?: string;
  file_size?: number;
  mime_type?: string;
  is_public: boolean;
  is_default?: boolean;
  created_at: string;
  updated_at: string;
}

export interface VideoCache {
  hash_id: string;
  original_url: string;
  extracted_text: string;
  created_at: string;
}

export interface Project {
  id: string;
  user_id: string;
  source_url?: string;
  rewritten_text: string;
  audio_url?: string;
  video_url?: string;
  status: ProjectStatus;
  cost_credits: number;
  locked_credits: number;
  error_log?: string;
  error_diagnosis?: TaskFailureDiagnosis;
  created_at: string;
  updated_at: string;
}

export interface RenderTask {
  id: string;
  user_id: string;
  project_id: string;
  mode: RenderMode;
  script_text: string;
  source_url?: string;
  voice_asset_id?: string;
  voice_clone_asset_id?: string;
  avatar_asset_id?: string;
  tts_config?: {
    base_url: string;
    api_key: string;
    model: string;
    voice: string;
  };
  avatar_config?: {
    provider: string;
    endpoint: string;
    api_key: string;
    model: string;
  };
  aspect_ratio?: string;
  subtitles_enabled?: boolean;
  subtitle_style?: string;
  subtitle_source?: "script" | "uploaded_audio";
  estimated_seconds: number;
  locked_credits: number;
  state: TaskStreamState;
  audio_url?: string;
  video_url?: string;
  error_log?: string;
  error_diagnosis?: TaskFailureDiagnosis;
  trace_watermark: string;
  created_at: string;
  updated_at: string;
}

export interface TaskEvent {
  id: string;
  task_id: string;
  state: TaskStreamState;
  message: string;
  data?: Record<string, unknown>;
  created_at: string;
}

export type BillingRecordType = "lock" | "commit" | "release";

export interface BillingRecord {
  id: string;
  user_id: string;
  type: BillingRecordType;
  credits: number;
  balance_after: number;
  locked_after: number;
  task_id?: string;
  project_id?: string;
  description: string;
  created_at: string;
}

export interface AppStore {
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: User): Promise<void>;
  updateUser(user: User): Promise<void>;
  getAsset(id: string): Promise<Asset | undefined>;
  listAssetsForUser(userId: string): Promise<Asset[]>;
  upsertAsset(asset: Asset): Promise<void>;
  deleteAsset(id: string): Promise<void>;
  getVideoCache(hashId: string): Promise<VideoCache | undefined>;
  upsertVideoCache(cache: VideoCache): Promise<void>;
  createProject(project: Project): Promise<void>;
  getProject(id: string): Promise<Project | undefined>;
  updateProject(project: Project): Promise<void>;
  createTask(task: RenderTask): Promise<void>;
  getTask(id: string): Promise<RenderTask | undefined>;
  listTasks(): Promise<RenderTask[]>;
  updateTask(task: RenderTask): Promise<void>;
  appendTaskEvent(event: TaskEvent): Promise<void>;
  listTaskEvents(taskId: string): Promise<TaskEvent[]>;
  reserveUserCredits(userId: string, credits: number): Promise<User>;
  commitUserCredits(userId: string, credits: number): Promise<void>;
  releaseUserCredits(userId: string, credits: number): Promise<void>;
  appendBillingRecord(record: BillingRecord): Promise<void>;
  listBillingRecordsForUser(userId: string): Promise<BillingRecord[]>;
  withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T>;
}

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function assertNever(value: never): never {
  throw new Error(`Unhandled value: ${String(value)}`);
}
