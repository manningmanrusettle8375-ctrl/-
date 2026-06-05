import { existsSync, readFileSync } from "node:fs";

export interface AppConfig {
  port: number;
  nodeEnv: string;
  dataDir: string;
  storeDriver: "file" | "firestore";
  requestTimeoutMs: number;
  taskTimeoutMs: number;
  retryAttempts: number;
  retryBaseDelayMs: number;
  devInitialCredits: number;
  publicBaseUrl: string;
  corsOrigin: string;
  requireProductionReady: boolean;
  openAiApiKey?: string;
  openAiBaseUrl: string;
  openAiTextModel: string;
  openAiTtsApiKey?: string;
  openAiTtsBaseUrl?: string;
  openAiTtsModel: string;
  openAiTtsVoice: string;
  systemTtsEnabled: boolean;
  mediaResolverEndpoint?: string;
  mediaResolverApiKey?: string;
  avatarRenderProvider?: string;
  avatarRenderEndpoint?: string;
  avatarRenderApiKey?: string;
  avatarRenderModel: string;
  avatarRenderPollIntervalMs: number;
  avatarRenderMaxPolls: number;
  cdnBaseUrl: string;
}

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Environment variable ${name} must be a positive number.`);
  }
  return parsed;
}

function storeDriverFromEnv(): "file" | "firestore" {
  const raw = process.env.STORE_DRIVER ?? "file";
  if (raw === "file" || raw === "firestore") return raw;
  throw new Error("STORE_DRIVER must be either file or firestore.");
}

function booleanFromEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  if (/^(1|true|yes|on)$/iu.test(raw)) return true;
  if (/^(0|false|no|off)$/iu.test(raw)) return false;
  throw new Error(`Environment variable ${name} must be a boolean.`);
}

function loadDotEnvFile(): void {
  const envPath = ".env";
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/u);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (process.env[key] !== undefined) continue;
    process.env[key] = unquoteEnvValue(rawValue);
  }
}

function unquoteEnvValue(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith("\"") && trimmed.endsWith("\"")) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function loadConfig(): AppConfig {
  loadDotEnvFile();
  const renderExternalUrl = process.env.RENDER_EXTERNAL_URL?.replace(/\/+$/, "");
  const port = numberFromEnv("PORT", 8080);
  const openAiBaseUrl = (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const explicitTtsBaseUrl = process.env.OPENAI_TTS_BASE_URL?.replace(/\/+$/, "");
  const fallbackTtsBaseUrl = /deepseek/iu.test(openAiBaseUrl) ? undefined : openAiBaseUrl;
  const openAiTtsBaseUrl = explicitTtsBaseUrl || fallbackTtsBaseUrl;
  const openAiTtsApiKey = process.env.OPENAI_TTS_API_KEY || (!/deepseek/iu.test(openAiBaseUrl) ? process.env.OPENAI_API_KEY : undefined);
  const defaultSystemTtsEnabled = Boolean(openAiTtsApiKey && openAiTtsBaseUrl);
  return {
    port,
    nodeEnv: process.env.NODE_ENV ?? "development",
    dataDir: process.env.DATA_DIR ?? "data",
    storeDriver: storeDriverFromEnv(),
    requestTimeoutMs: numberFromEnv("REQUEST_TIMEOUT_MS", 30000),
    taskTimeoutMs: numberFromEnv("TASK_TIMEOUT_MS", 15 * 60 * 1000),
    retryAttempts: numberFromEnv("RETRY_ATTEMPTS", 3),
    retryBaseDelayMs: numberFromEnv("RETRY_BASE_DELAY_MS", 500),
    devInitialCredits: numberFromEnv("DEV_INITIAL_CREDITS", 600),
    publicBaseUrl: (process.env.PUBLIC_BASE_URL?.replace(/\/+$/, "") || renderExternalUrl || `http://localhost:${port}`),
    corsOrigin: process.env.CORS_ORIGIN ?? (process.env.NODE_ENV === "production" ? (renderExternalUrl ?? "") : "*"),
    requireProductionReady: booleanFromEnv("REQUIRE_PRODUCTION_READY", false),
    openAiApiKey: process.env.OPENAI_API_KEY,
    openAiBaseUrl,
    openAiTextModel: process.env.OPENAI_TEXT_MODEL ?? process.env.LLM_MODEL ?? "gpt-4.1-mini",
    openAiTtsApiKey,
    openAiTtsBaseUrl,
    openAiTtsModel: process.env.OPENAI_TTS_MODEL ?? "gpt-4o-mini-tts",
    openAiTtsVoice: process.env.OPENAI_TTS_VOICE ?? "alloy",
    systemTtsEnabled: booleanFromEnv("SYSTEM_TTS_ENABLED", defaultSystemTtsEnabled),
    mediaResolverEndpoint: process.env.MEDIA_RESOLVER_ENDPOINT,
    mediaResolverApiKey: process.env.MEDIA_RESOLVER_API_KEY,
    avatarRenderProvider: process.env.AVATAR_RENDER_PROVIDER,
    avatarRenderEndpoint: process.env.AVATAR_RENDER_ENDPOINT,
    avatarRenderApiKey: process.env.AVATAR_RENDER_API_KEY,
    avatarRenderModel: process.env.AVATAR_RENDER_MODEL ?? "lipsync-2",
    avatarRenderPollIntervalMs: numberFromEnv("AVATAR_RENDER_POLL_INTERVAL_MS", 3000),
    avatarRenderMaxPolls: numberFromEnv("AVATAR_RENDER_MAX_POLLS", 120),
    cdnBaseUrl: process.env.CDN_BASE_URL ?? "https://cdn.local.example/generated"
  };
}
