import type { AppConfig } from "../config.js";
import { HttpError } from "../domain.js";
import { fetchJson } from "./httpClient.js";

export interface MediaProvider {
  extractText(url: string): Promise<string>;
  transcribeAudioFile(filePath: string): Promise<string>;
}

interface MediaResolverResponse {
  audio_url?: string;
  text?: string;
  transcript?: string;
}

interface OpenAiTranscriptionResponse {
  text?: string;
}

export class DefaultMediaProvider implements MediaProvider {
  constructor(private readonly config: AppConfig) {}

  async extractText(url: string): Promise<string> {
    if (!this.config.mediaResolverEndpoint) {
      return this.mockTranscript(url);
    }

    const resolved = await fetchJson<MediaResolverResponse>(this.config, this.config.mediaResolverEndpoint, {
      method: "POST",
      label: "media resolver",
      headers: {
        "content-type": "application/json",
        ...(this.config.mediaResolverApiKey ? { authorization: `Bearer ${this.config.mediaResolverApiKey}` } : {})
      },
      body: JSON.stringify({ url })
    });

    if (resolved.text || resolved.transcript) {
      return this.cleanTranscript(resolved.text ?? resolved.transcript ?? "");
    }
    if (!resolved.audio_url) {
      throw new HttpError(502, "media_resolver_invalid_response", "媒体解析服务未返回音频或文案。");
    }
    if (!this.config.openAiApiKey) {
      throw new HttpError(503, "asr_unconfigured", "ASR 服务未配置 OPENAI_API_KEY。");
    }
    return this.transcribeAudioUrl(resolved.audio_url);
  }

  async transcribeAudioFile(filePath: string): Promise<string> {
    if (!this.config.openAiApiKey) {
      throw new HttpError(503, "asr_unconfigured", "ASR 服务未配置 OPENAI_API_KEY。");
    }
    const bytes = await import("node:fs/promises").then((fs) => fs.readFile(filePath));
    const form = new FormData();
    form.append("model", "whisper-1");
    form.append("file", new Blob([bytes]), filePath.split(/[\\/]/u).pop() || "audio.mp3");
    const result = await fetchJson<OpenAiTranscriptionResponse>(this.config, "https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      label: "OpenAI ASR",
      headers: { authorization: `Bearer ${this.config.openAiApiKey}` },
      body: form
    });
    return this.cleanTranscript(result.text ?? "");
  }

  private async transcribeAudioUrl(audioUrl: string): Promise<string> {
    const audio = await fetch(audioUrl);
    if (!audio.ok) {
      throw new HttpError(502, "audio_download_failed", "下载待识别音频失败。");
    }
    const form = new FormData();
    form.append("model", "whisper-1");
    form.append("file", new Blob([await audio.arrayBuffer()]), "source.mp3");
    const result = await fetchJson<OpenAiTranscriptionResponse>(this.config, "https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      label: "OpenAI ASR",
      headers: { authorization: `Bearer ${this.config.openAiApiKey}` },
      body: form
    });
    return this.cleanTranscript(result.text ?? "");
  }

  private cleanTranscript(text: string): string {
    const cleaned = text.replace(/\s+/g, " ").trim();
    if (cleaned.length < 5) {
      throw new HttpError(422, "empty_transcript", "未能从视频中提取到有效口播文案。");
    }
    return cleaned;
  }

  private mockTranscript(url: string): string {
    return [
      "这是开发环境生成的示例解析文案。",
      `原始链接为 ${url}。`,
      "请配置 MEDIA_RESOLVER_ENDPOINT 与 OPENAI_API_KEY 后接入真实去水印、音频提取和 ASR 流程。"
    ].join("");
  }
}
