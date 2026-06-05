import type { AppConfig } from "../config.js";
import { HttpError } from "../domain.js";

export type ModelHealthTarget = "text" | "tts" | "avatar";

export interface ModelHealthInput {
  target?: unknown;
  model_config?: unknown;
  tts_config?: unknown;
  avatar_config?: unknown;
}

interface ChatCompletionResult {
  choices?: Array<{
    message?: { content?: string; reasoning_content?: string };
    text?: string;
    finish_reason?: string;
  }>;
}

interface HealthResult {
  ok: boolean;
  target: ModelHealthTarget;
  message: string;
  details?: Record<string, unknown>;
}

interface MiniMaxTtsHealthResult {
  base_resp?: {
    status_code?: number;
    status_msg?: string;
  };
  baseResp?: {
    statusCode?: number;
    statusMsg?: string;
  };
  data?: {
    audio?: string;
  };
  trace_id?: string;
}

export class ModelHealthService {
  constructor(private readonly config: AppConfig) {}

  async test(input: ModelHealthInput): Promise<HealthResult> {
    const target = normalizeTarget(input.target);
    if (target === "text") return this.testText(input.model_config);
    if (target === "tts") return this.testTts(input.tts_config);
    return this.testAvatar(input.avatar_config);
  }

  private async testText(value: unknown): Promise<HealthResult> {
    const model = normalizeTextConfig(value, this.config);
    const result = await fetchProviderJson<ChatCompletionResult>(`${model.baseUrl}/chat/completions`, {
      method: "POST",
      label: "Text model health check",
      headers: {
        authorization: `Bearer ${model.apiKey}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model: model.textModel,
        messages: [
          { role: "system", content: "你是连接测试助手，只回复 OK。" },
          { role: "user", content: "请回复 OK" }
        ],
        temperature: 0,
        max_tokens: 8
      })
    }, healthTimeoutMs(this.config));
    const choice = result.choices?.[0];
    const content = firstText(choice?.message?.content, choice?.text, choice?.message?.reasoning_content);
    if (!Array.isArray(result.choices)) throw new HttpError(502, "model_empty_response", "文案模型已连通，但响应结构里没有 choices。");
    if (!content && !choice?.finish_reason && result.choices.length === 0) throw new HttpError(502, "model_empty_response", "文案模型已连通，但没有返回有效内容。");
    return {
      ok: true,
      target: "text",
      message: "文案模型连接正常。",
      details: { model: model.textModel, base_url: model.baseUrl }
    };
  }

  private async testTts(value: unknown): Promise<HealthResult> {
    const tts = normalizeTtsConfig(value, this.config);
    if (isAliyunTtsConfig(tts)) {
      return {
        ok: true,
        target: "tts",
        message: "阿里百炼 TTS 配置格式正常。测试连接不会消耗免费额度生成音频，正式生成时会校验 Key、音色和额度。",
        details: { model: tts.model, voice: tts.voice, base_url: tts.baseUrl }
      };
    }
    if (isMiniMaxTtsConfig(tts)) {
      const { url, groupId } = miniMaxTtsUrl(tts.baseUrl);
      const headers: Record<string, string> = {
        authorization: `Bearer ${tts.apiKey}`,
        "content-type": "application/json"
      };
      if (groupId) headers["X-Group-Id"] = groupId;
      const result = await fetchProviderJson<MiniMaxTtsHealthResult>(url, {
        method: "POST",
        label: "MiniMax TTS health check",
        headers,
        body: JSON.stringify({
          model: tts.model,
          text: "连接测试",
          stream: false,
          voice_setting: {
            voice_id: tts.voice,
            speed: 1,
            vol: 1,
            pitch: 0
          },
          audio_setting: {
            sample_rate: 32000,
            bitrate: 128000,
            format: "mp3",
            channel: 1
          },
          ...(groupId ? { group_id: groupId } : {})
        })
      }, healthTimeoutMs(this.config));
      const statusCode = result.base_resp?.status_code ?? result.baseResp?.statusCode;
      if (typeof statusCode === "number" && statusCode !== 0) {
        throw new HttpError(502, "minimax_tts_health_failed", `MiniMax TTS 连接失败：${result.base_resp?.status_msg || result.baseResp?.statusMsg || statusCode}`, result);
      }
      if (!result.data?.audio) throw new HttpError(502, "minimax_tts_empty_response", "MiniMax TTS 已连通，但没有返回音频数据。", result);
      return {
        ok: true,
        target: "tts",
        message: "MiniMax TTS 连接正常。后续未选择上传音频时，会用它合成口播音频。",
        details: { model: tts.model, voice: tts.voice, base_url: tts.baseUrl }
      };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), healthTimeoutMs(this.config));
    try {
      const response = await fetch(`${tts.baseUrl}/audio/speech`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          authorization: `Bearer ${tts.apiKey}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          model: tts.model,
          voice: tts.voice,
          input: "连接测试",
          response_format: "mp3"
        })
      });
      if (!response.ok) {
        const details = await compactResponse(response);
        throw new HttpError(response.status, "tts_health_failed", `TTS 连接失败：HTTP ${response.status}`, details);
      }
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength < 32) throw new HttpError(502, "tts_empty_response", "TTS 已连通，但返回的音频为空。");
      return {
        ok: true,
        target: "tts",
        message: "系统配音连接正常。",
        details: { model: tts.model, voice: tts.voice, base_url: tts.baseUrl }
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  private async testAvatar(value: unknown): Promise<HealthResult> {
    const avatar = normalizeAvatarConfig(value, this.config);
    if (avatar.provider === "sync") {
      const endpoint = avatar.endpoint.replace(/\/+$/u, "");
      const healthUrl = endpoint.replace(/\/generate$/u, "");
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), healthTimeoutMs(this.config));
      try {
        const response = await fetch(healthUrl, {
          method: "GET",
          signal: controller.signal,
          headers: { "x-api-key": avatar.apiKey }
        });
        if (response.status === 401 || response.status === 403) {
          throw new HttpError(response.status, "avatar_auth_failed", "Sync 鉴权失败，请检查 API Key。", await compactResponse(response));
        }
        if (response.status >= 500) {
          throw new HttpError(response.status, "avatar_provider_unavailable", "Sync 服务暂时不可用，请稍后重试。", await compactResponse(response));
        }
      } finally {
        clearTimeout(timeout);
      }
    }
    if (avatar.provider === "vidu" || avatar.provider === "kapon") {
      const endpoint = avatar.endpoint.replace(/\/+$/u, "");
      if (!/\/lip-sync$/iu.test(endpoint)) {
        throw new HttpError(400, "avatar_endpoint_invalid", "Vidu/Kapon Endpoint 需要填写 lip-sync 创建接口，例如 https://api.vidu.com/ent/v2/lip-sync。");
      }
      return {
        ok: true,
        target: "avatar",
        message: "国内对口型配置格式正常。Vidu/Kapon 不会在测试连接时创建真实任务，正式生成时会校验额度、素材和任务结果。",
        details: { provider: avatar.provider, endpoint: avatar.endpoint, model: avatar.model }
      };
    }
    if (avatar.provider === "aliyun-videoretalk" || avatar.provider === "videoretalk") {
      const endpoint = avatar.endpoint.replace(/\/+$/u, "");
      if (!/dashscope\.aliyuncs\.com/iu.test(endpoint) && !/\/video-synthesis$/iu.test(endpoint)) {
        throw new HttpError(400, "avatar_endpoint_invalid", "阿里 VideoRetalk Endpoint 建议填写 https://dashscope.aliyuncs.com/api/v1/services/aigc/image2video/video-synthesis。");
      }
      if (avatar.model !== "videoretalk") {
        throw new HttpError(400, "avatar_model_invalid", "阿里 VideoRetalk 模型名请填写 videoretalk。");
      }
      return {
        ok: true,
        target: "avatar",
        message: "阿里 VideoRetalk 配置格式正常。正式生成时会提交视频 URL + 音频 URL，并轮询阿里百炼任务结果。",
        details: { provider: avatar.provider, endpoint: avatar.endpoint, model: avatar.model }
      };
    }
    if (avatar.provider === "aliyun-s2v" || avatar.provider === "wan-s2v") {
      const endpoint = avatar.endpoint.replace(/\/+$/u, "");
      if (!/dashscope\.aliyuncs\.com/iu.test(endpoint) && !/\/video-synthesis$/iu.test(endpoint)) {
        throw new HttpError(400, "avatar_endpoint_invalid", "阿里数字人 Endpoint 建议填写 https://dashscope.aliyuncs.com/api/v1/services/aigc/image2video/video-synthesis。");
      }
      if (avatar.model !== "wan2.2-s2v") {
        throw new HttpError(400, "avatar_model_invalid", "阿里数字人模型名请填写 wan2.2-s2v。");
      }
      return {
        ok: true,
        target: "avatar",
        message: "阿里首帧数字人配置格式正常。它会用视频首帧驱动画面，适合低成本 demo；不是逐帧精准 lip-sync，正式生成时会校验额度、素材公网访问和任务结果。",
        details: { provider: avatar.provider, endpoint: avatar.endpoint, model: avatar.model }
      };
    }
    return {
      ok: true,
      target: "avatar",
      message: avatar.provider === "sync" ? "视频生成配置格式正常，Sync 鉴权未发现明显错误。" : "视频生成配置格式正常。自定义接口将在真实任务中校验响应格式。",
      details: { provider: avatar.provider, endpoint: avatar.endpoint, model: avatar.model }
    };
  }
}

function normalizeTarget(value: unknown): ModelHealthTarget {
  if (value === "text" || value === "tts" || value === "avatar") return value;
  throw new HttpError(400, "invalid_health_target", "target 必须是 text、tts 或 avatar。");
}

function normalizeTextConfig(value: unknown, config: AppConfig): { baseUrl: string; apiKey: string; textModel: string } {
  const record = isRecord(value) ? value : {};
  const baseUrl = stringValue(record.base_url) || config.openAiBaseUrl;
  const apiKey = stringValue(record.api_key) || config.openAiApiKey;
  const textModel = stringValue(record.text_model) || config.openAiTextModel;
  if (!baseUrl || !apiKey || !textModel) {
    throw new HttpError(400, "text_config_incomplete", "文案模型配置不完整：需要 Base URL、API Key 和模型名。");
  }
  return { baseUrl: baseUrl.replace(/\/+$/u, ""), apiKey, textModel };
}

function firstText(...values: Array<string | undefined>): string | undefined {
  return values.find((value) => typeof value === "string" && value.trim().length > 0)?.trim();
}

function normalizeTtsConfig(value: unknown, config: AppConfig): { baseUrl: string; apiKey: string; model: string; voice: string } {
  const record = isRecord(value) ? value : {};
  const baseUrl = stringValue(record.base_url) || config.openAiTtsBaseUrl;
  const apiKey = stringValue(record.api_key) || config.openAiTtsApiKey;
  const model = stringValue(record.model) || config.openAiTtsModel;
  const voice = normalizeTtsVoice(model, stringValue(record.voice) || config.openAiTtsVoice);
  if (!baseUrl || !apiKey || !model || !voice) {
    throw new HttpError(400, "tts_config_incomplete", "TTS 配置不完整：需要 Base URL、API Key、模型名和音色。");
  }
  return { baseUrl: baseUrl.replace(/\/+$/u, ""), apiKey, model, voice };
}

function normalizeTtsVoice(model: string, voice: string): string {
  const cleanModel = model.trim();
  const cleanVoice = voice.trim();
  if (!cleanModel || !cleanVoice) return cleanVoice;
  if (/^speech-/iu.test(cleanModel)) return cleanVoice;
  if (cleanVoice.includes(":") || cleanVoice.startsWith("speech:")) return cleanVoice;
  if (/^(alex|benjamin|charles|david|anna|bella|claire|diana)$/iu.test(cleanVoice)) {
    return `${cleanModel}:${cleanVoice.toLowerCase()}`;
  }
  return cleanVoice;
}

function isAliyunTtsConfig(config: { baseUrl: string; model: string }): boolean {
  return /dashscope\.aliyuncs\.com/iu.test(config.baseUrl) || /^qwen3-tts/iu.test(config.model);
}

function isMiniMaxTtsConfig(config: { baseUrl: string; model: string }): boolean {
  return /minimax/iu.test(config.baseUrl) || /^speech-/iu.test(config.model);
}

function miniMaxTtsUrl(baseUrl: string): { url: string; groupId?: string } {
  const clean = baseUrl.replace(/\/+$/u, "");
  const parsed = new URL(clean);
  const groupId = parsed.searchParams.get("group_id") || parsed.searchParams.get("GroupId") || undefined;
  parsed.search = "";
  const root = parsed.toString().replace(/\/+$/u, "");
  const urlRoot = /\/t2a_v2$/iu.test(root) ? root : `${root}/t2a_v2`;
  const url = groupId && /minimax\.chat$/iu.test(parsed.hostname)
    ? `${urlRoot}?GroupId=${encodeURIComponent(groupId)}`
    : urlRoot;
  return { url, groupId };
}

function normalizeAvatarConfig(value: unknown, config: AppConfig): { provider: string; endpoint: string; apiKey: string; model: string } {
  const record = isRecord(value) ? value : {};
  const provider = (stringValue(record.provider) || config.avatarRenderProvider || "sync").toLowerCase();
  const endpoint = stringValue(record.endpoint) || config.avatarRenderEndpoint;
  const apiKey = stringValue(record.api_key) || config.avatarRenderApiKey;
  const model = stringValue(record.model) || config.avatarRenderModel;
  if (!endpoint || !apiKey || !model) {
    throw new HttpError(400, "avatar_config_incomplete", "视频生成配置不完整：需要 Endpoint、API Key 和模型名。");
  }
  return { provider, endpoint: endpoint.replace(/\/+$/u, ""), apiKey, model };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function compactResponse(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text().catch(() => "");
  return { status: response.status, body: text.replace(/\s+/g, " ").trim().slice(0, 400) };
}

function healthTimeoutMs(config: AppConfig): number {
  return Math.min(config.requestTimeoutMs, 12000);
}

async function fetchProviderJson<T>(url: string, init: RequestInit & { label: string }, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    const body = text ? (JSON.parse(text) as unknown) : undefined;
    if (!response.ok) {
      throw new HttpError(response.status, "provider_error", `${init.label} 失败：HTTP ${response.status}`, body);
    }
    return body as T;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new HttpError(504, "provider_timeout", `${init.label} 超时，请检查 Base URL、网络或模型服务状态。`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
