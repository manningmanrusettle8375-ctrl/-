import type { AppConfig } from "../config.js";
import { HttpError } from "../domain.js";
import { fetchJson } from "./httpClient.js";

export interface AiProvider {
  moderateText(text: string): Promise<void>;
  rewriteText(text: string, stylePrompt: string, modelConfig?: RuntimeModelConfig): Promise<string>;
}

export interface RuntimeModelConfig {
  provider?: string;
  baseUrl?: string;
  apiKey?: string;
  textModel?: string;
}

interface ChatCompletionChoice {
  message?: {
    content?: string | Array<{ text?: string; type?: string }>;
    reasoning_content?: string;
  };
  text?: string;
  finish_reason?: string;
}

interface ChatCompletionResult {
  choices?: ChatCompletionChoice[];
}

type ChatMessageContent = NonNullable<ChatCompletionChoice["message"]>["content"];

interface ModerationResult {
  results?: Array<{ flagged?: boolean; categories?: Record<string, boolean> }>;
}

interface ResolvedRuntimeConfig {
  providerLabel: string;
  baseUrl: string;
  apiKey?: string;
  textModel: string;
}

function rewriteUserMessage(text: string): string {
  return `\u8bf7\u6839\u636e\u4e0a\u8ff0\u8981\u6c42\uff0c\u91cd\u6784\u4ee5\u4e0b\u5267\u672c\uff1a\n${text}`;
}

function retryUserMessage(text: string): string {
  return [
    "\u4e0a\u4e00\u6b21\u8f93\u51fa\u4e3a\u7a7a\u6216\u4e0d\u53ef\u7528\u3002\u8bf7\u7acb\u5373\u91cd\u5199\u4e0b\u9762\u7684\u7535\u5546\u53e3\u64ad\u5267\u672c\u3002",
    "\u8981\u6c42\uff1a\u53ea\u8f93\u51fa\u6700\u7ec8\u53e3\u64ad\u6210\u7a3f\uff0c\u4e0d\u8981\u6807\u9898\uff0c\u4e0d\u8981\u5206\u6790\uff0c\u4e0d\u8981\u8be2\u95ee\u8865\u5145\u4fe1\u606f\u3002",
    "\u5fc5\u987b\u4fdd\u7559\u539f\u6587\u4e2d\u5df2\u7ecf\u7ed9\u51fa\u7684\u5546\u54c1\u4e8b\u5b9e\uff0c\u4e0d\u8981\u7f16\u9020\u4ef7\u683c\u3001\u9500\u91cf\u3001\u529f\u6548\u3001\u8d60\u54c1\u6216\u7edd\u5bf9\u5316\u627f\u8bfa\u3002",
    "\u539f\u59cb\u5267\u672c\uff1a",
    text
  ].join("\n");
}

function maxRewriteTokens(stylePrompt: string): number {
  if (stylePrompt.includes("15 \u79d2") || stylePrompt.includes("15\u79d2")) return 260;
  if (stylePrompt.includes("30 \u79d2") || stylePrompt.includes("30\u79d2")) return 460;
  if (stylePrompt.includes("45 \u79d2") || stylePrompt.includes("45\u79d2")) return 680;
  if (stylePrompt.includes("60 \u79d2") || stylePrompt.includes("60\u79d2")) return 840;
  return 460;
}

function normalizeChatContent(content: ChatMessageContent): string | undefined {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return undefined;
  const joined = content
    .map((part) => (typeof part?.text === "string" ? part.text : ""))
    .join("")
    .trim();
  return joined || undefined;
}

function extractChatText(result: ChatCompletionResult): string | undefined {
  const choices = result.choices ?? [];
  for (const choice of choices) {
    const content = normalizeChatContent(choice.message?.content);
    if (content) return content;
    if (typeof choice.text === "string" && choice.text.trim()) return choice.text.trim();
  }
  return undefined;
}

function isUnusableRewrite(text: string): boolean {
  const cleaned = text.trim();
  if (cleaned.length < 10) return true;
  const invalidPatterns = [
    /\u8bf7\u63d0\u4f9b/u,
    /\u9700\u8981\u66f4\u591a/u,
    /\u65e0\u6cd5\u91cd\u5199/u,
    /\u6ca1\u6709\u539f\u59cb/u,
    /\u6211\u4eec\u88ab\u8981\u6c42/u,
    /\u7528\u6237\u53ef\u80fd/u,
    /\u804a\u5929\u5386\u53f2/u,
    /\u4e0a\u8ff0\u8981\u6c42/u,
    /\u7f3a\u5c11/u,
    /\u4e71\u7801/u,
    /\u95ee\u53f7/u,
    /provide more/i,
    /need more information/i,
    /cannot rewrite/i
  ];
  return invalidPatterns.some((pattern) => pattern.test(cleaned));
}

function stripCodeFence(text: string): string {
  return text
    .trim()
    .replace(/^```[\w-]*\s*/u, "")
    .replace(/\s*```$/u, "")
    .trim();
}

export class OpenAiProvider implements AiProvider {
  constructor(private readonly config: AppConfig) {}

  async moderateText(text: string): Promise<void> {
    if (!this.config.openAiApiKey || !this.isOpenAiHost()) {
      this.localModeration(text);
      return;
    }

    const result = await fetchJson<ModerationResult>(this.config, `${this.config.openAiBaseUrl}/moderations`, {
      method: "POST",
      label: "OpenAI Moderation",
      headers: {
        authorization: `Bearer ${this.config.openAiApiKey}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ model: "omni-moderation-latest", input: text })
    });

    if (result.results?.some((item) => item.flagged)) {
      throw new HttpError(422, "content_blocked", "\u6587\u6848\u5305\u542b\u5e73\u53f0\u7981\u6b62\u6216\u9ad8\u98ce\u9669\u5185\u5bb9\uff0c\u5df2\u62e6\u622a\u3002", result.results);
    }
  }

  async rewriteText(text: string, stylePrompt: string, modelConfig?: RuntimeModelConfig): Promise<string> {
    await this.moderateText(`${stylePrompt}\n${text}`);
    const runtime = this.resolveRuntimeConfig(modelConfig);

    if (!runtime.apiKey) {
      if (this.config.nodeEnv === "production") {
        throw new HttpError(503, "ai_provider_unconfigured", "\u672a\u914d\u7f6e OPENAI_API_KEY\uff0c\u65e0\u6cd5\u8c03\u7528\u771f\u5b9e\u5927\u6a21\u578b\u3002");
      }
      return this.devFallbackRewrite(text, stylePrompt);
    }

    let output = extractChatText(await this.createRewrite(runtime, stylePrompt, rewriteUserMessage(text), maxRewriteTokens(stylePrompt)));
    if (!output || isUnusableRewrite(output)) {
      output = await this.retryEmptyRewrite(runtime, text, stylePrompt);
    }

    const cleaned = this.validateRewrite(output ?? "");
    await this.moderateText(cleaned);
    return cleaned;
  }

  private async createRewrite(
    runtime: ResolvedRuntimeConfig,
    stylePrompt: string,
    userMessage: string,
    maxTokens: number
  ): Promise<ChatCompletionResult> {
    const body = {
      model: runtime.textModel,
      messages: [
        { role: "system", content: stylePrompt },
        { role: "user", content: userMessage }
      ],
      temperature: 0.35,
      max_tokens: maxTokens,
      ...(this.isDeepSeekRuntime(runtime) ? { thinking: { type: "disabled" } } : {})
    };

    return fetchJson<ChatCompletionResult>(this.config, `${runtime.baseUrl}/chat/completions`, {
      method: "POST",
      label: `${runtime.providerLabel} Rewrite`,
      headers: {
        authorization: `Bearer ${runtime.apiKey}`,
        "content-type": "application/json"
      },
      body: JSON.stringify(body)
    });
  }

  private async retryEmptyRewrite(runtime: ResolvedRuntimeConfig, text: string, stylePrompt: string): Promise<string | undefined> {
    const retryPrompt = [
      stylePrompt,
      "\n\u786c\u6027\u8865\u5145\uff1a\u5982\u679c\u539f\u6587\u4fe1\u606f\u6709\u9650\uff0c\u4e5f\u8981\u57fa\u4e8e\u539f\u6587\u76f4\u63a5\u4ea7\u51fa\u53ef\u53e3\u64ad\u7684\u6539\u5199\u7a3f\uff0c\u4e0d\u80fd\u56de\u590d\u201c\u8bf7\u63d0\u4f9b\u66f4\u591a\u4fe1\u606f\u201d\u3002"
    ].join("\n");
    const result = await this.createRewrite(runtime, retryPrompt, retryUserMessage(text), Math.min(maxRewriteTokens(stylePrompt) + 120, 900));
    return extractChatText(result);
  }

  private validateRewrite(text: string): string {
    const cleaned = stripCodeFence(text);
    if (cleaned.length < 10) {
      throw new HttpError(502, "rewrite_empty", "\u5927\u6a21\u578b\u8fd4\u56de\u4e86\u7a7a\u7ed3\u679c\u6216\u8fc7\u77ed\u5185\u5bb9\uff0c\u5df2\u5c1d\u8bd5\u4e00\u6b21\u91cd\u8bd5\u4f46\u4ecd\u7136\u5931\u8d25\u3002\u8bf7\u6362\u4e00\u6bb5\u66f4\u660e\u786e\u7684\u539f\u59cb\u6587\u6848\uff0c\u6216\u6682\u65f6\u5207\u6362\u5230\u66f4\u5feb\u7684\u6587\u6848\u6a21\u578b\u3002");
    }
    if (isUnusableRewrite(cleaned)) {
      throw new HttpError(502, "rewrite_unusable", "\u5927\u6a21\u578b\u6ca1\u6709\u76f4\u63a5\u751f\u6210\u53e3\u64ad\u7a3f\uff0c\u800c\u662f\u8981\u6c42\u8865\u5145\u4fe1\u606f\u6216\u8fd4\u56de\u4e86\u65e0\u6548\u5185\u5bb9\u3002\u8bf7\u8865\u5145\u5546\u54c1\u5356\u70b9\u540e\u518d\u8bd5\u3002");
    }
    return cleaned;
  }

  private localModeration(text: string): void {
    const blocked = ["\u8d4c\u535a", "\u6bd2\u54c1", "\u653f\u6cbb\u66b4\u529b", "\u8272\u60c5", "\u4ee3\u5b55", "\u8bc8\u9a97"];
    const hit = blocked.find((word) => text.includes(word));
    if (hit) {
      throw new HttpError(422, "content_blocked", `\u6587\u6848\u5305\u542b\u9ad8\u98ce\u9669\u8bcd\uff1a${hit}\u3002`);
    }
  }

  private devFallbackRewrite(text: string, stylePrompt: string): string {
    const compact = text.replace(/\s+/g, " ").trim();
    const lengthHint = stylePrompt.includes("30") ? "\u7ea6 30 \u79d2" : "\u7ea6 15 \u79d2";
    const sample = compact.slice(0, 140);
    return this.validateRewrite(
      [
        "[DEV FALLBACK - \u672a\u8c03\u7528\u771f\u5b9e\u5927\u6a21\u578b\uff1a\u7f3a\u5c11 OPENAI_API_KEY]",
        `\u8fd9\u6bb5\u5185\u5bb9\u5148\u6309${lengthHint}\u53e3\u64ad\u8282\u594f\u5904\u7406\uff1a${sample}`,
        "[break:0.5s]",
        "\u5982\u679c\u4f60\u6b63\u597d\u6709\u7c7b\u4f3c\u9700\u6c42\uff0c\u53ef\u4ee5\u5148\u4ece\u6700\u5173\u952e\u7684\u4f7f\u7528\u573a\u666f\u770b\u8d77\uff0c\u518d\u51b3\u5b9a\u8981\u4e0d\u8981\u5165\u624b\u3002"
      ].join("\n")
    );
  }

  private isOpenAiHost(): boolean {
    try {
      return new URL(this.config.openAiBaseUrl).hostname.includes("openai.com");
    } catch {
      return false;
    }
  }

  private isDeepSeekRuntime(runtime: ResolvedRuntimeConfig): boolean {
    try {
      return new URL(runtime.baseUrl).hostname.includes("deepseek.com");
    } catch {
      return /deepseek/iu.test(runtime.providerLabel);
    }
  }

  private resolveRuntimeConfig(modelConfig?: RuntimeModelConfig): ResolvedRuntimeConfig {
    return {
      providerLabel: modelConfig?.provider || "AI",
      baseUrl: modelConfig?.baseUrl || this.config.openAiBaseUrl,
      apiKey: modelConfig?.apiKey || this.config.openAiApiKey,
      textModel: modelConfig?.textModel || this.config.openAiTextModel
    };
  }
}
