import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppConfig } from "./config.js";
import { HttpError } from "./domain.js";

export interface RouteRequest extends IncomingMessage {
  urlObject: URL;
  params: Record<string, string>;
  headersObject: Headers;
}

export type RouteHandler = (req: RouteRequest, res: ServerResponse) => Promise<void>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: RouteHandler;
}

export class Router {
  private readonly routes: Route[] = [];

  constructor(private readonly config?: Pick<AppConfig, "corsOrigin" | "nodeEnv">) {}

  add(method: string, path: string, handler: RouteHandler): void {
    const keys: string[] = [];
    const pattern = new RegExp(
      `^${path
        .split("/")
        .map((part) => {
          if (part.startsWith(":")) {
            keys.push(part.slice(1));
            return "([^/]+)";
          }
          return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        })
        .join("/")}$`
    );
    this.routes.push({ method: method.toUpperCase(), pattern, keys, handler });
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    setCommonHeaders(res, req, this.config);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const host = req.headers.host ?? "localhost";
    const urlObject = new URL(req.url ?? "/", `http://${host}`);
    for (const route of this.routes) {
      if (route.method !== req.method?.toUpperCase()) continue;
      const matched = urlObject.pathname.match(route.pattern);
      if (!matched) continue;
      const params = Object.fromEntries(route.keys.map((key, index) => [key, decodeURIComponent(matched[index + 1] ?? "")]));
      const headersObject = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (Array.isArray(value)) headersObject.set(key, value.join(","));
        else if (value !== undefined) headersObject.set(key, value);
      }
      await route.handler(Object.assign(req, { urlObject, params, headersObject }) as RouteRequest, res);
      return;
    }
    throw new HttpError(404, "not_found", "接口不存在。");
  }
}

export function setCommonHeaders(res: ServerResponse, req?: IncomingMessage, config?: Pick<AppConfig, "corsOrigin" | "nodeEnv">): void {
  const origin = resolveCorsOrigin(req?.headers.origin, config);
  if (origin) res.setHeader("access-control-allow-origin", origin);
  if (origin && origin !== "*") res.setHeader("vary", "Origin");
  res.setHeader("access-control-allow-methods", "DELETE,GET,PATCH,POST,OPTIONS");
  res.setHeader("access-control-allow-headers", "authorization,content-type,x-user-id");
  res.setHeader("x-content-type-options", "nosniff");
}

function resolveCorsOrigin(requestOrigin?: string, config?: Pick<AppConfig, "corsOrigin" | "nodeEnv">): string | undefined {
  const configured = config?.corsOrigin?.trim();
  if (!configured) return config?.nodeEnv === "production" ? undefined : "*";
  if (configured === "*") return "*";
  const allowed = configured.split(",").map((item) => item.trim()).filter(Boolean);
  if (!requestOrigin) return allowed[0];
  return allowed.includes(requestOrigin) ? requestOrigin : undefined;
}

export function json(res: ServerResponse, statusCode: number, body: unknown): void {
  if (!res.headersSent) {
    res.writeHead(statusCode, { "content-type": "application/json; charset=utf-8" });
  }
  res.end(JSON.stringify(body));
}

export function handleHttpError(res: ServerResponse, error: unknown, config?: Pick<AppConfig, "nodeEnv">): void {
  if (res.writableEnded) return;
  if (error instanceof HttpError) {
    json(res, error.statusCode, {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details
      }
    });
    return;
  }
  const isProduction = config?.nodeEnv === "production";
  json(res, 500, {
    ok: false,
    error: {
      code: "internal_error",
      message: isProduction ? "服务器开小差了，请稍后重试。" : error instanceof Error ? error.message : "服务器内部错误。"
    }
  });
}

export function writeSse(res: ServerResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}
