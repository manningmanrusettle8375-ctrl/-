import type { AppConfig } from "../config.js";
import { HttpError } from "../domain.js";
import { retry } from "../utils.js";

export async function fetchJson<T>(
  config: AppConfig,
  url: string,
  init: RequestInit & { label: string }
): Promise<T> {
  return retry(
    async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), config.requestTimeoutMs);
      try {
        const response = await fetch(url, { ...init, signal: controller.signal });
        const text = await response.text();
        const body = text ? (JSON.parse(text) as unknown) : undefined;
        if (!response.ok) {
          throw new HttpError(response.status, "provider_error", `${init.label} failed with ${response.status}`, body);
        }
        return body as T;
      } finally {
        clearTimeout(timeout);
      }
    },
    {
      attempts: config.retryAttempts,
      baseDelayMs: config.retryBaseDelayMs,
      label: init.label
    }
  );
}
