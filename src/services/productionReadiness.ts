import type { AppConfig } from "../config.js";

export type ReadinessSeverity = "fail" | "warning" | "pass";

export interface ProductionReadinessCheck {
  id: string;
  label: string;
  status: ReadinessSeverity;
  message: string;
}

export interface ProductionReadinessReport {
  checks: ProductionReadinessCheck[];
  failures: ProductionReadinessCheck[];
  warnings: ProductionReadinessCheck[];
  ready: boolean;
  summary: {
    pass: number;
    fail: number;
    warning: number;
    ready: boolean;
    title: string;
    actions: string[];
  };
}

export function buildProductionReadinessReport(config: AppConfig): ProductionReadinessReport {
  const checks: ProductionReadinessCheck[] = [
    textModelCheck(config),
    publicBaseUrlCheck(config),
    storageCheck(config),
    corsCheck(config),
    avatarModelCheck(config),
    ttsCheck(config)
  ];
  const failures = checks.filter((check) => check.status === "fail");
  const warnings = checks.filter((check) => check.status === "warning");
  const pass = checks.filter((check) => check.status === "pass").length;
  const actions = checks
    .filter((check) => check.status !== "pass")
    .map((check) => check.message)
    .slice(0, 5);
  if (!actions.length) actions.push("核心链路已就绪，可以先做一次完整试生成，再部署到 Cloud Run 或正式环境。");
  if (!actions.some((item) => item.includes("PUBLIC_BASE_URL"))) actions.push("部署后确认 PUBLIC_BASE_URL 指向后端公网 HTTPS 地址，确保第三方视频平台能拉取素材。");
  const ready = failures.length === 0 && warnings.length === 0;
  return {
    checks,
    failures,
    warnings,
    ready,
    summary: {
      pass,
      fail: failures.length,
      warning: warnings.length,
      ready,
      title: ready ? "可正式上线" : failures.length > 0 ? "上线前必须处理" : "可内测，需注意",
      actions
    }
  };
}

export function assertProductionReady(config: AppConfig): void {
  if (config.nodeEnv !== "production") return;
  const report = buildProductionReadinessReport(config);
  for (const warning of report.warnings) {
    console.warn(`[Production warning] ${warning.label}: ${warning.message}`);
  }
  for (const failure of report.failures) {
    console.warn(`[Production missing] ${failure.label}: ${failure.message}`);
  }
  if (config.requireProductionReady && report.failures.length) {
    const details = report.failures.map((item) => `${item.label}: ${item.message}`).join(" | ");
    throw new Error(`Production readiness check failed. ${details}`);
  }
}

function textModelCheck(config: AppConfig): ProductionReadinessCheck {
  if (config.openAiApiKey) {
    return pass("text_model", "文案模型", `OPENAI_API_KEY 已配置，文案模型：${config.openAiTextModel}。`);
  }
  return fail("text_model", "文案模型", "缺少 OPENAI_API_KEY，真实文案生成不可用。");
}

function publicBaseUrlCheck(config: AppConfig): ProductionReadinessCheck {
  const status = publicUrlStatus(config.publicBaseUrl);
  if (status === "public_https") return pass("public_base_url", "公网素材地址", "PUBLIC_BASE_URL 已是稳定 HTTPS 地址。");
  if (status === "temporary_https") return warning("public_base_url", "公网素材地址", "PUBLIC_BASE_URL 当前是临时隧道，可以跑 demo，正式上线建议换成稳定域名。");
  if (status === "http_warning") return warning("public_base_url", "公网素材地址", "PUBLIC_BASE_URL 当前是 HTTP，部分对口型平台可能要求 HTTPS。");
  return fail("public_base_url", "公网素材地址", "PUBLIC_BASE_URL 必须设置为后端公网 HTTPS 地址，云端视频平台才能拉取音频和视频。");
}

function storageCheck(config: AppConfig): ProductionReadinessCheck {
  if (config.storeDriver === "firestore") return pass("storage", "持久化存储", "STORE_DRIVER=firestore，账号、素材和任务记录具备持久化能力。");
  return warning("storage", "持久化存储", "当前使用 STORE_DRIVER=file。Cloud Run 实例重建后，本地文件和记录可能丢失。");
}

function corsCheck(config: AppConfig): ProductionReadinessCheck {
  if (!config.corsOrigin) return warning("cors", "跨域访问控制", "CORS_ORIGIN 未配置。同域部署可接受；前后端分离部署需要配置正式来源。");
  if (config.corsOrigin === "*") return warning("cors", "跨域访问控制", "CORS_ORIGIN=* 适合开发调试，正式上线建议限制到正式域名。");
  return pass("cors", "跨域访问控制", "CORS_ORIGIN 已限制到指定来源。");
}

function avatarModelCheck(config: AppConfig): ProductionReadinessCheck {
  if (!config.avatarRenderEndpoint) return fail("avatar_model", "视频生成模型", "缺少 AVATAR_RENDER_ENDPOINT，数字人口播/对口型不可用。");
  const provider = (config.avatarRenderProvider || "custom").toLowerCase();
  if (provider === "sync" && !config.avatarRenderApiKey) {
    return fail("avatar_model", "视频生成模型", "Sync 模式缺少 AVATAR_RENDER_API_KEY。");
  }
  return pass("avatar_model", "视频生成模型", `视频生成模型已配置：${config.avatarRenderModel}。`);
}

function ttsCheck(config: AppConfig): ProductionReadinessCheck {
  if (config.systemTtsEnabled && config.openAiTtsApiKey && config.openAiTtsBaseUrl) {
    return pass("tts", "系统配音", `系统 TTS 已配置：${config.openAiTtsModel}。`);
  }
  return warning("tts", "系统配音", "系统 TTS 未完整配置。用户仍可上传现成音频，但按文案自动配音会受限。");
}

function publicUrlStatus(url: string): "public_https" | "temporary_https" | "local" | "http_warning" | "invalid" {
  if (/^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/iu.test(url)) return "local";
  if (/^https:\/\//iu.test(url)) {
    try {
      const hostname = new URL(url).hostname;
      if (/(trycloudflare\.com|ngrok-free\.app|ngrok\.io|loca\.lt)$/iu.test(hostname)) return "temporary_https";
    } catch {
      return "invalid";
    }
    return "public_https";
  }
  if (/^http:\/\//iu.test(url)) return "http_warning";
  return "invalid";
}

function pass(id: string, label: string, message: string): ProductionReadinessCheck {
  return { id, label, status: "pass", message };
}

function warning(id: string, label: string, message: string): ProductionReadinessCheck {
  return { id, label, status: "warning", message };
}

function fail(id: string, label: string, message: string): ProductionReadinessCheck {
  return { id, label, status: "fail", message };
}
