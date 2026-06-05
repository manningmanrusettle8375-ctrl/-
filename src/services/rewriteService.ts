import type { AiProvider } from "../providers/aiProvider.js";
import { HttpError } from "../domain.js";

export interface RewriteModelConfig {
  provider?: unknown;
  base_url?: unknown;
  api_key?: unknown;
  text_model?: unknown;
}

export class RewriteService {
  constructor(private readonly aiProvider: AiProvider) {}

  async rewrite(originalText: string, stylePrompt: string, modelConfig?: RewriteModelConfig): Promise<{ rewritten_text: string }> {
    const text = originalText.trim();
    const style = stylePrompt.trim();
    if (text.length < 5) {
      throw new HttpError(400, "text_too_short", "原始文案过短，无法洗稿。");
    }
    if (text.length > 12000) {
      throw new HttpError(413, "text_too_long", "原始文案过长，请先裁剪到 12000 字以内。");
    }
    if (style.length < 10) {
      throw new HttpError(400, "style_prompt_required", "style_prompt 过短，无法确定重构角色与转化目标。");
    }
    if (style.length > 6000) {
      throw new HttpError(413, "style_prompt_too_long", "语气风格 Prompt 过长。");
    }
    return { rewritten_text: await this.aiProvider.rewriteText(text, style, normalizeModelConfig(modelConfig)) };
  }
}

function normalizeModelConfig(modelConfig?: RewriteModelConfig): { provider?: string; baseUrl?: string; apiKey?: string; textModel?: string } | undefined {
  if (!modelConfig) return undefined;
  const provider = typeof modelConfig.provider === "string" ? modelConfig.provider.trim() : undefined;
  const baseUrl = typeof modelConfig.base_url === "string" ? modelConfig.base_url.trim().replace(/\/+$/u, "") : undefined;
  const apiKey = typeof modelConfig.api_key === "string" ? modelConfig.api_key.trim() : undefined;
  const textModel = typeof modelConfig.text_model === "string" ? modelConfig.text_model.trim() : undefined;
  if (!baseUrl && !apiKey && !textModel) return undefined;
  if (!baseUrl || !apiKey || !textModel) {
    throw new HttpError(400, "model_config_incomplete", "模型配置不完整，请填写 base_url、api_key 和 text_model。");
  }
  try {
    new URL(baseUrl);
  } catch {
    throw new HttpError(400, "model_base_url_invalid", "模型 Base URL 不是有效 URL。");
  }
  return { provider, baseUrl, apiKey, textModel };
}
