import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { HttpError } from "./domain.js";

export function id(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll("-", "")}`;
}

export function sha256(input: string): string {
  return createHash("sha256").update(input.trim()).digest("hex");
}

export function normalizeUrl(input: string): string {
  try {
    const url = new URL(input.trim());
    url.hash = "";
    const params = [...url.searchParams.entries()]
      .filter(([key]) => !["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].includes(key))
      .sort(([a], [b]) => a.localeCompare(b));
    url.search = "";
    for (const [key, value] of params) url.searchParams.append(key, value);
    return url.toString();
  } catch {
    throw new HttpError(400, "invalid_url", "请提供合法的视频链接。");
  }
}

export function estimateSpeechSeconds(text: string): number {
  const compact = text.replace(/\s+/g, "");
  const cjkCount = Array.from(compact).filter((char) => /[\u3400-\u9fff]/u.test(char)).length;
  const latinWords = (text.match(/[A-Za-z0-9]+/g) ?? []).length;
  const pauseSeconds = (text.match(/\[break:(\d+(?:\.\d+)?)s\]/g) ?? []).reduce((sum, token) => {
    const matched = token.match(/\[break:(\d+(?:\.\d+)?)s\]/);
    return sum + (matched ? Number(matched[1]) : 0);
  }, 0);
  const seconds = Math.ceil(cjkCount / 4.5 + latinWords / 2.6 + pauseSeconds);
  return Math.max(8, Math.min(seconds, 600));
}

export function sanitizeForProvider(text: string): string {
  return text
    .replace(/\[break:(\d+(?:\.\d+)?)s\]/g, (_token, seconds: string) => Number(seconds) >= 0.8 ? "。" : "，")
    .replace(/\s+/g, " ")
    .trim();
}

export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutHandle: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutHandle = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}

export async function retry<T>(
  operation: () => Promise<T>,
  options: { attempts: number; baseDelayMs: number; label: string; shouldRetry?: (error: unknown) => boolean }
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const retryable = options.shouldRetry ? options.shouldRetry(error) : isRetryableError(error);
      if (!retryable || attempt === options.attempts) break;
      const jitter = Math.floor(Math.random() * options.baseDelayMs);
      await delay(options.baseDelayMs * 2 ** (attempt - 1) + jitter);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`${options.label} failed`);
}

export function isRetryableError(error: unknown): boolean {
  if (error instanceof HttpError && error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 429) {
    return false;
  }
  return true;
}

export async function readJsonBody<T>(req: NodeJS.ReadableStream, maxBytes = 1024 * 1024): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.byteLength;
    if (size > maxBytes) {
      throw new HttpError(413, "payload_too_large", "请求体过大。");
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) {
    throw new HttpError(400, "empty_body", "请求体不能为空。");
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
  } catch {
    throw new HttpError(400, "invalid_json", "请求体必须是合法 JSON。");
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function publicErrorMessage(error: unknown): string {
  if (error instanceof HttpError) {
    const details = compactErrorDetails(error.details);
    return details ? `${error.message} ${details}` : error.message;
  }
  if (error instanceof Error) return error.message;
  return "未知错误。";
}

function compactErrorDetails(details: unknown): string {
  if (!details) return "";
  if (typeof details === "string") return compact(details);
  if (typeof details !== "object") return compact(String(details));
  try {
    return compact(JSON.stringify(details));
  } catch {
    return "";
  }
}

function compact(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 600);
}
