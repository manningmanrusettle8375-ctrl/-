import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import type { AppConfig } from "../config.js";
import type { Asset, RenderMode } from "../domain.js";
import { HttpError } from "../domain.js";
import { retry, sanitizeForProvider, sha256 } from "../utils.js";
import { fetchJson } from "./httpClient.js";

export interface SynthesisInput {
  taskId: string;
  userId: string;
  text: string;
  voiceAsset?: Asset;
  voiceCloneAsset?: Asset;
  ttsConfig?: RuntimeTtsConfig;
}

export interface RenderInput {
  taskId: string;
  userId: string;
  mode: RenderMode;
  scriptText: string;
  audioUrl: string;
  avatarAsset?: Asset;
  avatarConfig?: RuntimeAvatarConfig;
  aspectRatio?: string;
  subtitlesEnabled?: boolean;
  subtitleStyle?: string;
  subtitleText?: string;
  watermark: string;
}

export interface RenderProvider {
  synthesizeAudio(input: SynthesisInput): Promise<string>;
  renderVideo(input: RenderInput): Promise<string>;
}

export interface RuntimeTtsConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  voice: string;
}

export interface RuntimeAvatarConfig {
  provider: string;
  endpoint: string;
  apiKey: string;
  model: string;
}

interface AvatarRenderResponse {
  video_url?: string;
  url?: string;
}

interface SyncCreateResponse {
  id?: string;
  generationId?: string;
  status?: string;
  error?: unknown;
  error_code?: string | null;
  outputUrl?: string | null;
  output_url?: string | null;
  segmentOutputUrl?: string | null;
  video_url?: string | null;
  url?: string | null;
}

type SyncStatusResponse = SyncCreateResponse;

interface MagicHourCreateResponse {
  id?: string;
  credits_charged?: number;
}

interface MagicHourStatusResponse {
  id?: string;
  status?: string;
  error?: unknown;
  downloads?: Array<{ url?: string; expires_at?: string }>;
  video_url?: string;
  url?: string;
}

interface ViduCreateResponse {
  task_id?: string;
  id?: string;
  state?: string;
}

interface ViduStatusResponse {
  id?: string;
  state?: string;
  err_code?: string;
  error?: unknown;
  message?: string;
  creations?: Array<{ url?: string; cover_url?: string; watermarked_url?: string }>;
}

interface AliyunS2vCreateResponse {
  output?: {
    task_id?: string;
    task_status?: string;
    code?: string;
    message?: string;
  };
  request_id?: string;
}

interface AliyunS2vStatusResponse {
  output?: {
    task_id?: string;
    task_status?: string;
    code?: string;
    message?: string;
    video_url?: string;
    results?: {
      video_url?: string;
    };
  };
  request_id?: string;
}

type AliyunVideoRetalkCreateResponse = AliyunS2vCreateResponse;
type AliyunVideoRetalkStatusResponse = AliyunS2vStatusResponse;

interface AliyunVoiceDesignResponse {
  output?: {
    voice?: string;
    preview_audio?: {
      data?: string;
      response_format?: string;
    };
  };
  request_id?: string;
}

interface AliyunTtsResponse {
  status_code?: number;
  code?: string;
  message?: string;
  output?: {
    audio?: {
      url?: string;
      data?: string;
    };
  };
  request_id?: string;
}

interface MiniMaxTtsResponse {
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
    extra_info?: {
      audio_length?: number;
      audio_sample_rate?: number;
      audio_size?: number;
      audio_bitrate?: number;
    };
    status?: number;
  };
  trace_id?: string;
}

interface MiniMaxFileUploadResponse {
  file?: {
    file_id?: number | string;
    id?: number | string;
  };
  file_id?: number | string;
  id?: number | string;
  base_resp?: {
    status_code?: number;
    status_msg?: string;
  };
  baseResp?: {
    statusCode?: number;
    statusMsg?: string;
  };
}

interface MiniMaxVoiceCloneResponse {
  input_sensitive?: boolean;
  demo_audio?: string;
  base_resp?: {
    status_code?: number;
    status_msg?: string;
  };
  baseResp?: {
    statusCode?: number;
    statusMsg?: string;
  };
}

export class DefaultRenderProvider implements RenderProvider {
  private readonly aliyunVoiceCache = new Map<string, string>();

  constructor(private readonly config: AppConfig) {}

  async synthesizeAudio(input: SynthesisInput): Promise<string> {
    if (input.voiceAsset?.status !== undefined && input.voiceAsset.status !== "verified") {
      throw new HttpError(422, "voice_asset_unverified", "专属音色资产尚未通过认证。");
    }

    if (input.voiceAsset) {
      const voiceUrl = this.currentPublicStaticUrl(input.voiceAsset.file_url);
      this.ensurePublicUrl(voiceUrl, "口播音频素材");
      return voiceUrl;
    }

    const runtimeTts = this.resolveTtsConfig(input.ttsConfig);

    if (!runtimeTts && !this.config.systemTtsEnabled) {
      throw new HttpError(422, "system_tts_disabled", "默认口播模型未启用。请配置系统 TTS，或选择一段已上传音频来替换默认配音。");
    }

    if (!runtimeTts) {
      throw new HttpError(500, "tts_config_missing", "默认口播模型配置不完整：缺少 OPENAI_TTS_API_KEY 或 OPENAI_TTS_BASE_URL。");
    }

    if (isAliyunTtsConfig(runtimeTts)) {
      return this.synthesizeAliyunTts(input, runtimeTts);
    }
    if (isMiniMaxTtsConfig(runtimeTts)) {
      if (input.voiceCloneAsset) {
        const clonedVoiceId = await this.cloneMiniMaxVoice(input, runtimeTts);
        return this.synthesizeMiniMaxTts(input, { ...runtimeTts, voice: clonedVoiceId });
      }
      return this.synthesizeMiniMaxTts(input, runtimeTts);
    }

    if (input.voiceCloneAsset) {
      throw new HttpError(422, "voice_clone_provider_unsupported", "声音克隆当前只支持 MiniMax Speech。请在模型控制台把系统配音切换到 MiniMax，再选择参考音频。");
    }

    const bytes = await retry(
      async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);
        try {
          const response = await fetch(`${runtimeTts.baseUrl}/audio/speech`, {
            method: "POST",
            signal: controller.signal,
            headers: {
              authorization: `Bearer ${runtimeTts.apiKey}`,
              "content-type": "application/json"
            },
            body: JSON.stringify({
              model: runtimeTts.model,
              voice: runtimeTts.voice,
              input: sanitizeForProvider(input.text),
              response_format: "mp3"
            })
          });
          if (!response.ok) {
            const text = await response.text().catch(() => "");
            throw new HttpError(response.status, "tts_failed", `TTS 合成失败：HTTP ${response.status}${text ? `，${compactDetails(text)}` : ""}`);
          }
          return Buffer.from(await response.arrayBuffer());
        } finally {
          clearTimeout(timeout);
        }
      },
      {
        attempts: this.config.retryAttempts,
        baseDelayMs: this.config.retryBaseDelayMs,
        label: "OpenAI TTS"
      }
    );
    return this.writeLocalArtifact("audio", input.taskId, bytes, "mp3");
  }

  private async synthesizeMiniMaxTts(input: SynthesisInput, ttsConfig: RuntimeTtsConfig): Promise<string> {
    const { url, groupId } = miniMaxTtsUrl(ttsConfig.baseUrl);
    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${ttsConfig.apiKey}`
    };
    if (groupId) headers["X-Group-Id"] = groupId;
    const result = await fetchJson<MiniMaxTtsResponse>(this.config, url, {
      method: "POST",
      label: "MiniMax TTS synthesis",
      headers,
      body: JSON.stringify({
        model: ttsConfig.model || "speech-2.8-hd",
        text: sanitizeForProvider(input.text),
        stream: false,
        voice_setting: {
          voice_id: ttsConfig.voice || "female-shaonv",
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
    });

    const statusCode = result.base_resp?.status_code ?? result.baseResp?.statusCode;
    if (typeof statusCode === "number" && statusCode !== 0) {
      throw new HttpError(502, "minimax_tts_failed", `MiniMax TTS 合成失败：${result.base_resp?.status_msg || result.baseResp?.statusMsg || statusCode}`, result);
    }
    const audioHex = result.data?.audio;
    if (!audioHex) {
      throw new HttpError(502, "minimax_tts_invalid_response", "MiniMax TTS 未返回音频数据。", result);
    }
    return this.writeLocalArtifact("audio", input.taskId, Buffer.from(audioHex, "hex"), "mp3");
  }

  private async cloneMiniMaxVoice(input: SynthesisInput, ttsConfig: RuntimeTtsConfig): Promise<string> {
    if (!input.voiceCloneAsset) {
      throw new HttpError(422, "voice_clone_asset_required", "声音克隆需要选择一段参考音频。");
    }
    if (input.voiceCloneAsset.status !== "verified") {
      throw new HttpError(422, "voice_clone_asset_unverified", "声音克隆参考音频还不是 Ready 状态。");
    }
    const audioPath = this.localStaticPathFromUrl(input.voiceCloneAsset.file_url, "audio");
    if (!audioPath) {
      throw new HttpError(422, "voice_clone_local_audio_required", "声音克隆需要使用本系统上传的本地音频素材。请把参考音频上传到素材库后再生成。");
    }
    const duration = await probeMediaFileDurationSeconds(audioPath).catch(() => 0);
    if (duration && (duration < 10 || duration > 300)) {
      throw new HttpError(422, "voice_clone_duration_invalid", `MiniMax 声音克隆要求参考音频 10 秒到 5 分钟。当前约 ${Math.round(duration)} 秒，请换一段更合适的清晰人声音频。`);
    }

    const upload = await this.uploadMiniMaxCloneAudio(audioPath, input.voiceCloneAsset, ttsConfig);
    const voiceId = `marvis_${sha256(`${input.userId}:${input.voiceCloneAsset.id}:${input.taskId}`).slice(0, 18)}`;
    const { root, groupId } = miniMaxApiRoot(ttsConfig.baseUrl);
    const url = `${root}/voice_clone`;
    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${ttsConfig.apiKey}`
    };
    if (groupId) headers["X-Group-Id"] = groupId;

    const result = await fetchJson<MiniMaxVoiceCloneResponse>(this.config, url, {
      method: "POST",
      label: "MiniMax voice clone",
      headers,
      body: JSON.stringify({
        file_id: upload.fileId,
        voice_id: voiceId,
        text: "大家好，今天这段口播会用我的声音自然地讲给你听。",
        model: ttsConfig.model || "speech-2.8-hd",
        accuracy: 0.7,
        need_noise_reduction: true,
        ...(groupId ? { group_id: groupId } : {})
      })
    });
    const statusCode = result.base_resp?.status_code ?? result.baseResp?.statusCode;
    if (typeof statusCode === "number" && statusCode !== 0) {
      throw new HttpError(502, "minimax_voice_clone_failed", `MiniMax 声音克隆失败：${result.base_resp?.status_msg || result.baseResp?.statusMsg || statusCode}`, result);
    }
    if (result.input_sensitive) {
      throw new HttpError(422, "minimax_voice_clone_sensitive", "MiniMax 拒绝了这段参考音频：可能包含敏感内容或音频质量不符合要求。请换一段清晰、干净的人声参考音频。", result);
    }
    return voiceId;
  }

  private async uploadMiniMaxCloneAudio(audioPath: string, asset: Asset, ttsConfig: RuntimeTtsConfig): Promise<{ fileId: number | string }> {
    const { root, groupId } = miniMaxApiRoot(ttsConfig.baseUrl);
    const bytes = await readFile(audioPath);
    const fileName = asset.file_name || audioPath.split(/[\\/]/u).pop() || "voice-reference.mp3";
    const mimeType = asset.mime_type || audioMimeType(fileName);
    const form = new FormData();
    form.append("purpose", "voice_clone");
    form.append("file", new File([new Blob([bytes], { type: mimeType })], fileName, { type: mimeType }));
    const headers: Record<string, string> = {
      authorization: `Bearer ${ttsConfig.apiKey}`
    };
    if (groupId) headers["X-Group-Id"] = groupId;
    const response = await fetch(`${root}/files/upload`, {
      method: "POST",
      headers,
      body: form
    });
    const result = await response.json().catch(() => ({})) as MiniMaxFileUploadResponse;
    if (!response.ok) {
      throw new HttpError(response.status, "minimax_clone_audio_upload_failed", `MiniMax 参考音频上传失败：HTTP ${response.status}，${compactDetails(JSON.stringify(result))}`, result);
    }
    const statusCode = result.base_resp?.status_code ?? result.baseResp?.statusCode;
    if (typeof statusCode === "number" && statusCode !== 0) {
      throw new HttpError(502, "minimax_clone_audio_upload_failed", `MiniMax 参考音频上传失败：${result.base_resp?.status_msg || result.baseResp?.statusMsg || statusCode}`, result);
    }
    const fileId = result.file?.file_id ?? result.file?.id ?? result.file_id ?? result.id;
    if (fileId === undefined || fileId === null || fileId === "") {
      throw new HttpError(502, "minimax_clone_audio_upload_invalid_response", "MiniMax 参考音频上传成功但没有返回 file_id。", result);
    }
    return { fileId };
  }

  async renderVideo(input: RenderInput): Promise<string> {
    const finalize = async (videoUrl: string, subtitleInput: RenderInput = input): Promise<string> => {
      if (!subtitleInput.subtitlesEnabled) return videoUrl;
      return this.burnSubtitles(videoUrl, subtitleInput);
    };

    if (input.mode === "remix") {
      return finalize(await this.renderWithExistingVideo(input));
    }

    if (input.mode === "avatar") {
      if (!input.avatarAsset) {
        throw new HttpError(422, "avatar_required", "数字分身模式必须提供已认证的视频分身资产。");
      }
      if (input.avatarAsset.status !== "verified") {
        throw new HttpError(422, "avatar_unverified", "视频分身资产尚未通过认证。");
      }
      const avatarConfig = this.resolveAvatarConfig(input.avatarConfig);
      if (avatarConfig?.provider === "sync") {
        const syncInput = await this.prepareInputForAudioLimit(input, "sync", 19.5);
        return finalize(await this.renderWithSync(syncInput), syncInput);
      }
      if (avatarConfig?.provider === "magichour") {
        return finalize(await this.renderWithMagicHour(input));
      }
      if (avatarConfig?.provider === "vidu" || avatarConfig?.provider === "kapon") {
        return finalize(await this.renderWithVidu(input));
      }
      if (avatarConfig?.provider === "aliyun-videoretalk" || avatarConfig?.provider === "videoretalk") {
        return finalize(await this.renderWithAliyunVideoRetalk(input));
      }
      if (avatarConfig?.provider === "aliyun-s2v" || avatarConfig?.provider === "wan-s2v") {
        const s2vInput = await this.prepareInputForAudioLimit(input, "s2v", 19.5);
        return finalize(await this.renderWithAliyunS2v(s2vInput), s2vInput);
      }
      if (avatarConfig?.endpoint) {
        const result = await fetchJson<AvatarRenderResponse>(this.config, avatarConfig.endpoint, {
          method: "POST",
          label: "avatar renderer",
          headers: {
            "content-type": "application/json",
            ...(avatarConfig.apiKey ? { authorization: `Bearer ${avatarConfig.apiKey}` } : {})
          },
          body: JSON.stringify({
            audio_url: input.audioUrl,
            avatar_url: this.currentPublicStaticUrl(input.avatarAsset.file_url),
            aspect_ratio: input.aspectRatio,
            subtitles_enabled: input.subtitlesEnabled,
            watermark: input.watermark,
            metadata: { user_id: input.userId, task_id: input.taskId, aspect_ratio: input.aspectRatio, subtitles_enabled: input.subtitlesEnabled }
          })
        });
        const url = result.video_url ?? result.url;
        if (!url) throw new HttpError(502, "avatar_renderer_invalid_response", "数字人渲染服务未返回视频 URL。");
        return finalize(url);
      }
      throw new HttpError(422, "avatar_renderer_unconfigured", "数字人口播需要配置对口型视频生成模型，或在模型控制台填写 Sync 配置。");
    }

    const manifest = JSON.stringify(
      {
        task_id: input.taskId,
        user_id: input.userId,
        mode: input.mode,
        audio_url: input.audioUrl,
        aspect_ratio: input.aspectRatio,
        subtitles_enabled: input.subtitlesEnabled,
        watermark: input.watermark,
        note: "Configure AVATAR_RENDER_ENDPOINT or a real faceless renderer for production video bytes."
      },
      null,
      2
    );
    return this.writeLocalArtifact("video", input.taskId, Buffer.from(manifest), "json");
  }

  private async synthesizeAliyunTts(input: SynthesisInput, ttsConfig: RuntimeTtsConfig): Promise<string> {
    const baseUrl = aliyunDashScopeBaseUrl(ttsConfig.baseUrl);
    const voice = await this.resolveAliyunVoice(baseUrl, ttsConfig.apiKey, ttsConfig.model, ttsConfig.voice);
    const result = await fetchJson<AliyunTtsResponse>(this.config, `${baseUrl}/api/v1/services/aigc/multimodal-generation/generation`, {
      method: "POST",
      label: "Aliyun TTS synthesis",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${ttsConfig.apiKey}`
      },
      body: JSON.stringify({
        model: ttsConfig.model,
        input: {
          text: sanitizeForProvider(input.text),
          voice
        },
        parameters: {
          audio_format: "mp3"
        }
      })
    });

    const audioUrl = result.output?.audio?.url;
    if (audioUrl) {
      const bytes = await downloadBytes(audioUrl, this.config.requestTimeoutMs);
      return this.writeLocalArtifact("audio", input.taskId, bytes, "mp3");
    }
    const audioData = result.output?.audio?.data;
    if (audioData) {
      return this.writeLocalArtifact("audio", input.taskId, Buffer.from(audioData, "base64"), "mp3");
    }
    throw new HttpError(502, "aliyun_tts_invalid_response", "阿里百炼 TTS 未返回音频 URL 或音频数据。", result);
  }

  private async resolveAliyunVoice(baseUrl: string, apiKey: string, model: string, voice: string): Promise<string> {
    const cleanVoice = voice.trim();
    if (!cleanVoice) throw new HttpError(400, "aliyun_voice_required", "阿里百炼 TTS 需要填写音色 ID 或声音描述。");
    if (isAliyunVoiceId(cleanVoice)) return cleanVoice;

    const cacheKey = `${model}:${cleanVoice}`;
    const cached = this.aliyunVoiceCache.get(cacheKey);
    if (cached) return cached;

    const designed = await fetchJson<AliyunVoiceDesignResponse>(this.config, `${baseUrl}/api/v1/services/audio/tts/customization`, {
      method: "POST",
      label: "Aliyun voice design",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: "qwen-voice-design",
        input: {
          action: "create",
          target_model: model,
          preferred_name: voicePreferredName(cleanVoice),
          voice_prompt: cleanVoice,
          preview_text: "大家好，欢迎来到我们的直播间！今天给大家推荐的这款产品真的很适合日常使用。",
          language: "zh"
        },
        parameters: {
          sample_rate: 24000,
          response_format: "wav"
        }
      })
    });
    const generatedVoice = designed.output?.voice;
    if (!generatedVoice) {
      throw new HttpError(502, "aliyun_voice_design_invalid_response", "阿里百炼声音设计未返回可用音色 ID。", designed);
    }
    this.aliyunVoiceCache.set(cacheKey, generatedVoice);
    return generatedVoice;
  }

  private async renderWithExistingVideo(input: RenderInput): Promise<string> {
    if (!input.avatarAsset) {
      throw new HttpError(422, "video_asset_required", "现有视频配音模式必须选择一个视频素材。");
    }
    if (input.avatarAsset.status !== "verified") {
      throw new HttpError(422, "video_asset_unverified", "视频素材尚未准备好。");
    }
    const videoPath = this.localStaticPathFromUrl(input.avatarAsset.file_url, "video");
    const audioPath = this.localStaticPathFromUrl(input.audioUrl, "audio");
    if (!videoPath || !audioPath) {
      throw new HttpError(422, "local_media_required", "现有视频配音模式需要使用本系统上传或生成的本地音频/视频素材。");
    }

    const outputName = `${input.taskId}-${sha256(`${input.avatarAsset.file_url}:${input.audioUrl}:${input.watermark}`).slice(0, 12)}.mp4`;
    const outputDir = join(this.config.dataDir, "public", "video");
    const outputPath = join(outputDir, outputName);
    await mkdir(outputDir, { recursive: true });
    await runFfmpeg([
      "-y",
      "-stream_loop", "-1",
      "-i", videoPath,
      "-i", audioPath,
      "-map", "0:v:0",
      "-map", "1:a:0",
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-b:a", "160k",
      "-shortest",
      "-movflags", "+faststart",
      "-metadata", `comment=${input.watermark}`,
      outputPath
    ], this.config.taskTimeoutMs);
    return `${this.config.publicBaseUrl}/static/video/${outputName}`;
  }

  private async burnSubtitles(videoUrl: string, input: RenderInput): Promise<string> {
    const localVideoPath = await this.ensureLocalVideoForSubtitle(videoUrl, input.taskId);
    const audioSeconds = await probeLocalMediaDurationSeconds(input.audioUrl, "audio", this.config.dataDir).catch(() => 0);
    const videoSeconds = await probeMediaFileDurationSeconds(localVideoPath).catch(() => 0);
    const duration = resolveSubtitleDuration(audioSeconds, videoSeconds);
    const cues = buildSubtitleCues(input.subtitleText || input.scriptText, duration);
    if (!cues.length) return videoUrl;

    const outputDir = join(this.config.dataDir, "public", "video");
    await mkdir(outputDir, { recursive: true });
    const assName = `${input.taskId}-subtitle-${sha256(`${input.scriptText}:${input.subtitleStyle || ""}`).slice(0, 12)}.ass`;
    const assPath = join(outputDir, assName);
    const outputName = `${input.taskId}-captioned-${sha256(`${videoUrl}:${input.scriptText}:${input.subtitleStyle || ""}`).slice(0, 12)}.mp4`;
    const outputPath = join(outputDir, outputName);
    await writeFile(assPath, buildAssSubtitle(cues, input.subtitleStyle || "commerce_pop"));
    await runFfmpeg([
      "-y",
      "-i", localVideoPath,
      "-vf", `subtitles=${escapeFfmpegFilterPath(assPath)}`,
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-pix_fmt", "yuv420p",
      "-c:a", "copy",
      "-movflags", "+faststart",
      "-metadata", `comment=${input.watermark}`,
      outputPath
    ], this.config.taskTimeoutMs);
    return `${this.config.publicBaseUrl}/static/video/${outputName}`;
  }

  private async ensureLocalVideoForSubtitle(videoUrl: string, taskId: string): Promise<string> {
    const local = this.localStaticPathFromUrl(videoUrl, "video");
    if (local) return local;
    if (!/^https?:\/\//iu.test(videoUrl)) {
      throw new HttpError(422, "subtitle_video_unavailable", "字幕封装需要可下载的视频 URL。");
    }
    const bytes = await downloadBytes(videoUrl, this.config.taskTimeoutMs);
    const outputDir = join(this.config.dataDir, "public", "video");
    await mkdir(outputDir, { recursive: true });
    const outputPath = join(outputDir, `${taskId}-source-${sha256(videoUrl).slice(0, 12)}.mp4`);
    await writeFile(outputPath, bytes);
    return outputPath;
  }

  private async prepareAudioForSync(audioUrl: string, taskId: string, maxSeconds: number): Promise<string> {
    const audioPath = this.localStaticPathFromUrl(audioUrl, "audio");
    if (!audioPath) return audioUrl;
    const outputName = `${taskId}-sync-${sha256(audioUrl).slice(0, 12)}.mp3`;
    const outputDir = join(this.config.dataDir, "public", "audio");
    const outputPath = join(outputDir, outputName);
    await mkdir(outputDir, { recursive: true });
    await runFfmpeg([
      "-y",
      "-i", audioPath,
      "-t", String(maxSeconds),
      "-vn",
      "-ac", "1",
      "-ar", "44100",
      "-codec:a", "libmp3lame",
      "-b:a", "128k",
      "-write_xing", "1",
      "-map_metadata", "-1",
      outputPath
    ], this.config.requestTimeoutMs);
    return `${this.config.publicBaseUrl}/static/audio/${outputName}`;
  }

  private async prepareInputForAudioLimit(input: RenderInput, label: "sync" | "s2v", maxSeconds: number): Promise<RenderInput> {
    const audioPath = this.localStaticPathFromUrl(input.audioUrl, "audio");
    if (!audioPath) return input;
    const originalSeconds = await probeMediaFileDurationSeconds(audioPath).catch(() => 0);
    const audioUrl = label === "sync"
      ? await this.prepareAudioForSync(input.audioUrl, input.taskId, maxSeconds)
      : await this.prepareAudioForAliyunS2v(input.audioUrl, input.taskId, maxSeconds);
    if (!originalSeconds || originalSeconds <= maxSeconds + 0.25) return { ...input, audioUrl };
    return {
      ...input,
      audioUrl,
      scriptText: trimSubtitleScriptToDuration(input.scriptText, originalSeconds, maxSeconds)
    };
  }

  private async renderWithSync(input: RenderInput): Promise<string> {
    const avatarConfig = this.resolveAvatarConfig(input.avatarConfig);
    if (!avatarConfig?.apiKey) {
      throw new HttpError(500, "sync_api_key_missing", "缺少 AVATAR_RENDER_API_KEY，无法调用 Sync 对口型服务。");
    }
    if (!avatarConfig.endpoint) {
      throw new HttpError(500, "sync_endpoint_missing", "缺少 AVATAR_RENDER_ENDPOINT，无法调用 Sync 对口型服务。");
    }
    if (!input.avatarAsset) {
      throw new HttpError(422, "avatar_required", "数字分身模式必须提供已认证的视频分身资产。");
    }

    this.ensurePublicUrl(input.audioUrl, "口播音频");
    const avatarUrl = this.currentPublicStaticUrl(input.avatarAsset.file_url);
    this.ensurePublicUrl(avatarUrl, "数字人视频");
    await this.ensureReachablePublicUrl(input.audioUrl, "口播音频");
    await this.ensureReachablePublicUrl(avatarUrl, "数字人视频");

    const createUrl = avatarConfig.endpoint.replace(/\/+$/u, "");
    const created = await fetchJson<SyncCreateResponse>(this.config, createUrl, {
      method: "POST",
      label: "Sync lip sync create",
      headers: {
        "content-type": "application/json",
        "x-api-key": avatarConfig.apiKey
      },
      body: JSON.stringify({
        model: avatarConfig.model,
        input: [
          { type: "video", url: avatarUrl },
          { type: "audio", url: input.audioUrl }
        ],
        options: {
          sync_mode: "loop",
          aspect_ratio: input.aspectRatio,
          subtitles_enabled: input.subtitlesEnabled
        },
        outputFileName: input.taskId
      })
    });

    const immediateUrl = extractVideoUrl(created);
    if (immediateUrl) return immediateUrl;

    const generationId = created.id ?? created.generationId;
    if (!generationId) {
      throw new HttpError(502, "sync_invalid_create_response", "Sync 未返回任务 ID。", created);
    }

    const statusUrl = `${createUrl}/${encodeURIComponent(generationId)}`;
    for (let attempt = 0; attempt < this.config.avatarRenderMaxPolls; attempt += 1) {
      await delay(this.config.avatarRenderPollIntervalMs);
      const status = await fetchJson<SyncStatusResponse>(this.config, statusUrl, {
        method: "GET",
        label: "Sync lip sync status",
        headers: {
          "x-api-key": avatarConfig.apiKey
        }
      });

      const videoUrl = extractVideoUrl(status);
      if (videoUrl) return videoUrl;

      const normalizedStatus = String(status.status ?? "").toLowerCase();
      if (["failed", "error", "rejected", "cancelled", "canceled"].includes(normalizedStatus)) {
        throw new HttpError(502, "sync_generation_failed", `Sync 对口型任务失败：${syncFailureReason(status)}`, status);
      }
    }
    throw new HttpError(504, "sync_generation_timeout", "Sync 对口型任务超时，请稍后重试。");
  }

  private async renderWithMagicHour(input: RenderInput): Promise<string> {
    const avatarConfig = this.resolveAvatarConfig(input.avatarConfig);
    if (!avatarConfig?.apiKey) {
      throw new HttpError(500, "magichour_api_key_missing", "缺少 Magic Hour API Key，无法调用备用对口型服务。");
    }
    if (!avatarConfig.endpoint) {
      throw new HttpError(500, "magichour_endpoint_missing", "缺少 Magic Hour Endpoint，无法调用备用对口型服务。");
    }
    if (!input.avatarAsset) {
      throw new HttpError(422, "avatar_required", "数字分身模式必须提供已认证的视频分身资产。");
    }

    this.ensurePublicUrl(input.audioUrl, "口播音频");
    const avatarUrl = this.currentPublicStaticUrl(input.avatarAsset.file_url);
    this.ensurePublicUrl(avatarUrl, "数字人视频");
    await this.ensureReachablePublicUrl(input.audioUrl, "口播音频");
    await this.ensureReachablePublicUrl(avatarUrl, "数字人视频");

    const createUrl = magicHourCreateUrl(avatarConfig.endpoint);
    const statusBaseUrl = magicHourStatusBaseUrl(createUrl);
    const audioSeconds = await probeLocalMediaDurationSeconds(input.audioUrl, "audio", this.config.dataDir).catch(() => 15);
    const endSeconds = Math.max(0.1, Math.min(audioSeconds, 120));
    const generationMode = avatarConfig.model || "lite";

    const created = await fetchJson<MagicHourCreateResponse>(this.config, createUrl, {
      method: "POST",
      label: "Magic Hour lip sync create",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${avatarConfig.apiKey}`
      },
      body: JSON.stringify({
        start_seconds: 0,
        end_seconds: endSeconds,
        assets: {
          audio_file_path: input.audioUrl,
          video_file_path: avatarUrl,
          video_source: "file"
        },
        style: {
          generation_mode: generationMode
        },
        max_fps_limit: 12,
        name: input.taskId
      })
    });

    if (!created.id) {
      throw new HttpError(502, "magichour_invalid_create_response", "Magic Hour 未返回任务 ID。", created);
    }

    const statusUrl = `${statusBaseUrl}/${encodeURIComponent(created.id)}`;
    for (let attempt = 0; attempt < this.config.avatarRenderMaxPolls; attempt += 1) {
      await delay(this.config.avatarRenderPollIntervalMs);
      const status = await fetchJson<MagicHourStatusResponse>(this.config, statusUrl, {
        method: "GET",
        label: "Magic Hour lip sync status",
        headers: {
          authorization: `Bearer ${avatarConfig.apiKey}`
        }
      });

      const videoUrl = extractMagicHourVideoUrl(status);
      if (videoUrl) return videoUrl;

      const normalizedStatus = String(status.status ?? "").toLowerCase();
      if (["error", "failed", "canceled", "cancelled"].includes(normalizedStatus)) {
        throw new HttpError(502, "magichour_generation_failed", `Magic Hour 对口型任务失败：${magicHourFailureReason(status)}`, status);
      }
    }
    throw new HttpError(504, "magichour_generation_timeout", "Magic Hour 对口型任务超时，请稍后重试。");
  }

  private async renderWithVidu(input: RenderInput): Promise<string> {
    const avatarConfig = this.resolveAvatarConfig(input.avatarConfig);
    if (!avatarConfig?.apiKey) {
      throw new HttpError(500, "vidu_api_key_missing", "缺少 Vidu/Kapon API Key，无法调用国内对口型服务。");
    }
    if (!avatarConfig.endpoint) {
      throw new HttpError(500, "vidu_endpoint_missing", "缺少 Vidu/Kapon Endpoint，无法调用国内对口型服务。");
    }
    if (!input.avatarAsset) {
      throw new HttpError(422, "avatar_required", "数字分身模式必须提供已认证的视频分身资产。");
    }

    this.ensurePublicUrl(input.audioUrl, "口播音频");
    const avatarUrl = this.currentPublicStaticUrl(input.avatarAsset.file_url);
    this.ensurePublicUrl(avatarUrl, "数字人视频");
    await this.ensureReachablePublicUrl(input.audioUrl, "口播音频");
    await this.ensureReachablePublicUrl(avatarUrl, "数字人视频");

    const createUrl = avatarConfig.endpoint.replace(/\/+$/u, "");
    const created = await fetchJson<ViduCreateResponse>(this.config, createUrl, {
      method: "POST",
      label: "Vidu lip sync create",
      headers: {
        "content-type": "application/json",
        authorization: viduAuthorizationHeader(avatarConfig.provider, avatarConfig.apiKey)
      },
      body: JSON.stringify({
        video_url: avatarUrl,
        audio_url: input.audioUrl,
        volume: 10,
        payload: input.taskId
      })
    });

    const taskId = created.task_id ?? created.id;
    if (!taskId) {
      throw new HttpError(502, "vidu_invalid_create_response", "Vidu/Kapon 未返回任务 ID。", created);
    }

    const statusUrl = viduStatusUrl(createUrl, taskId);
    for (let attempt = 0; attempt < this.config.avatarRenderMaxPolls; attempt += 1) {
      await delay(this.config.avatarRenderPollIntervalMs);
      const status = await fetchJson<ViduStatusResponse>(this.config, statusUrl, {
        method: "GET",
        label: "Vidu lip sync status",
        headers: {
          authorization: viduAuthorizationHeader(avatarConfig.provider, avatarConfig.apiKey)
        }
      });

      const videoUrl = extractViduVideoUrl(status);
      if (videoUrl) return videoUrl;

      const normalizedStatus = String(status.state ?? "").toLowerCase();
      if (normalizedStatus === "success") {
        throw new HttpError(502, "vidu_invalid_status_response", "Vidu/Kapon 任务已成功，但没有返回可下载的视频 URL。", status);
      }
      if (["failed", "error"].includes(normalizedStatus) || status.err_code) {
        throw new HttpError(502, "vidu_generation_failed", `Vidu/Kapon 对口型任务失败：${viduFailureReason(status)}`, status);
      }
    }
    throw new HttpError(504, "vidu_generation_timeout", "Vidu/Kapon 对口型任务超时，请稍后重试。");
  }

  private async renderWithAliyunS2v(input: RenderInput): Promise<string> {
    const avatarConfig = this.resolveAvatarConfig(input.avatarConfig);
    if (!avatarConfig?.apiKey) {
      throw new HttpError(500, "aliyun_s2v_api_key_missing", "缺少阿里百炼 API Key，无法调用国内数字人服务。");
    }
    if (!avatarConfig.endpoint) {
      throw new HttpError(500, "aliyun_s2v_endpoint_missing", "缺少阿里百炼 Endpoint，无法调用国内数字人服务。");
    }
    if (!input.avatarAsset) {
      throw new HttpError(422, "avatar_required", "国内数字人模式需要选择一段人物视频，系统会自动截取首帧作为人像图。");
    }

    const imageUrl = await this.extractAvatarReferenceImage(input.avatarAsset.file_url, input.taskId);
    const audioUrl = input.audioUrl;
    this.ensurePublicUrl(imageUrl, "数字人人像图");
    this.ensurePublicUrl(audioUrl, "口播音频");
    await this.ensureReachablePublicUrl(imageUrl, "数字人人像图");
    await this.ensureReachablePublicUrl(audioUrl, "口播音频");

    const createUrl = aliyunS2vCreateUrl(avatarConfig.endpoint);
    const model = avatarConfig.model || "wan2.2-s2v";
    const created = await fetchJson<AliyunS2vCreateResponse>(this.config, createUrl, {
      method: "POST",
      label: "Aliyun wan2.2-s2v create",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${avatarConfig.apiKey}`,
        "X-DashScope-Async": "enable"
      },
      body: JSON.stringify({
        model,
        input: {
          image_url: imageUrl,
          audio_url: audioUrl
        },
        parameters: {
          resolution: "480P"
        }
      })
    });

    const taskId = created.output?.task_id;
    if (!taskId) {
      throw new HttpError(502, "aliyun_s2v_invalid_create_response", "阿里百炼未返回任务 ID。", created);
    }

    const statusUrl = aliyunS2vStatusUrl(createUrl, taskId);
    for (let attempt = 0; attempt < this.config.avatarRenderMaxPolls; attempt += 1) {
      await delay(this.config.avatarRenderPollIntervalMs);
      const status = await fetchJson<AliyunS2vStatusResponse>(this.config, statusUrl, {
        method: "GET",
        label: "Aliyun wan2.2-s2v status",
        headers: {
          authorization: `Bearer ${avatarConfig.apiKey}`
        }
      });

      const videoUrl = extractAliyunS2vVideoUrl(status);
      if (videoUrl) return videoUrl;

      const normalizedStatus = String(status.output?.task_status ?? "").toUpperCase();
      if (["FAILED", "CANCELED", "UNKNOWN"].includes(normalizedStatus)) {
        throw new HttpError(502, "aliyun_s2v_generation_failed", `阿里百炼数字人任务失败：${aliyunS2vFailureReason(status)}`, status);
      }
    }
    throw new HttpError(504, "aliyun_s2v_generation_timeout", "阿里百炼数字人任务超时，请稍后重试。");
  }

  private async renderWithAliyunVideoRetalk(input: RenderInput): Promise<string> {
    const avatarConfig = this.resolveAvatarConfig(input.avatarConfig);
    if (!avatarConfig?.apiKey) {
      throw new HttpError(500, "aliyun_videoretalk_api_key_missing", "缺少阿里百炼 API Key，无法调用 VideoRetalk 对口型服务。");
    }
    if (!avatarConfig.endpoint) {
      throw new HttpError(500, "aliyun_videoretalk_endpoint_missing", "缺少阿里百炼 Endpoint，无法调用 VideoRetalk 对口型服务。");
    }
    if (!input.avatarAsset) {
      throw new HttpError(422, "avatar_required", "VideoRetalk 需要选择一段真人口播视频素材。");
    }

    this.ensurePublicUrl(input.audioUrl, "口播音频");
    const avatarUrl = this.currentPublicStaticUrl(input.avatarAsset.file_url);
    this.ensurePublicUrl(avatarUrl, "口播视频");
    await this.ensureReachablePublicUrl(input.audioUrl, "口播音频");
    await this.ensureReachablePublicUrl(avatarUrl, "口播视频");

    const createUrl = aliyunVideoSynthesisCreateUrl(avatarConfig.endpoint);
    const model = avatarConfig.model || "videoretalk";
    const created = await fetchJson<AliyunVideoRetalkCreateResponse>(this.config, createUrl, {
      method: "POST",
      label: "Aliyun VideoRetalk create",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${avatarConfig.apiKey}`,
        "X-DashScope-Async": "enable"
      },
      body: JSON.stringify({
        model,
        input: {
          video_url: avatarUrl,
          audio_url: input.audioUrl
        }
      })
    });

    const taskId = created.output?.task_id;
    if (!taskId) {
      throw new HttpError(502, "aliyun_videoretalk_invalid_create_response", "阿里百炼 VideoRetalk 未返回任务 ID。", created);
    }

    const statusUrl = aliyunVideoSynthesisStatusUrl(createUrl, taskId);
    for (let attempt = 0; attempt < this.config.avatarRenderMaxPolls; attempt += 1) {
      await delay(this.config.avatarRenderPollIntervalMs);
      const status = await fetchJson<AliyunVideoRetalkStatusResponse>(this.config, statusUrl, {
        method: "GET",
        label: "Aliyun VideoRetalk status",
        headers: {
          authorization: `Bearer ${avatarConfig.apiKey}`
        }
      });

      const videoUrl = extractAliyunVideoSynthesisVideoUrl(status);
      if (videoUrl) return videoUrl;

      const normalizedStatus = String(status.output?.task_status ?? "").toUpperCase();
      if (["FAILED", "CANCELED", "UNKNOWN"].includes(normalizedStatus)) {
        throw new HttpError(502, "aliyun_videoretalk_generation_failed", `阿里百炼 VideoRetalk 任务失败：${aliyunS2vFailureReason(status)}`, status);
      }
    }
    throw new HttpError(504, "aliyun_videoretalk_generation_timeout", "阿里百炼 VideoRetalk 任务超时，请稍后重试。");
  }

  private ensurePublicUrl(url: string, label: string): void {
    if (/^https:\/\/localhost[:/]/u.test(url) || /^http:\/\/localhost[:/]/u.test(url) || /^http:\/\/127\.0\.0\.1[:/]/u.test(url)) {
      throw new HttpError(422, "public_url_required", `${label}地址是 localhost，Sync 云端无法访问。请用 ngrok/cloudflared 暴露 8080，并把 PUBLIC_BASE_URL 设置为公网 HTTPS 地址。`);
    }
    if (!/^https?:\/\//u.test(url)) {
      throw new HttpError(422, "invalid_public_url", `${label}地址必须是公网可访问的 HTTP/HTTPS URL。`);
    }
  }

  private async ensureReachablePublicUrl(url: string, label: string): Promise<void> {
    const result = await checkPublicUrl(url, this.config.requestTimeoutMs);
    if (!result.ok) {
      throw new HttpError(
        422,
        "public_url_unreachable",
        `${label}公网地址当前无法访问：${result.message}。请重启 cloudflared/ngrok，更新 PUBLIC_BASE_URL 后重启后端，再重新生成。`
      );
    }
  }

  private resolveTtsConfig(runtime?: RuntimeTtsConfig): RuntimeTtsConfig | undefined {
    if (runtime?.baseUrl && runtime.apiKey && runtime.model && runtime.voice) {
      return {
        baseUrl: runtime.baseUrl.replace(/\/+$/u, ""),
        apiKey: runtime.apiKey,
        model: runtime.model,
        voice: normalizeTtsVoice(runtime.model, runtime.voice)
      };
    }
    if (this.config.systemTtsEnabled && this.config.openAiTtsApiKey && this.config.openAiTtsBaseUrl) {
      return {
        baseUrl: this.config.openAiTtsBaseUrl,
        apiKey: this.config.openAiTtsApiKey,
        model: this.config.openAiTtsModel,
        voice: normalizeTtsVoice(this.config.openAiTtsModel, this.config.openAiTtsVoice)
      };
    }
    return undefined;
  }

  private resolveAvatarConfig(runtime?: RuntimeAvatarConfig): RuntimeAvatarConfig | undefined {
    if (runtime?.endpoint && runtime.apiKey && runtime.model) {
      return {
        provider: (runtime.provider || "sync").toLowerCase(),
        endpoint: runtime.endpoint.replace(/\/+$/u, ""),
        apiKey: runtime.apiKey,
        model: runtime.model
      };
    }
    if (this.config.avatarRenderEndpoint) {
      return {
        provider: (this.config.avatarRenderProvider || "custom").toLowerCase(),
        endpoint: this.config.avatarRenderEndpoint.replace(/\/+$/u, ""),
        apiKey: this.config.avatarRenderApiKey || "",
        model: this.config.avatarRenderModel
      };
    }
    return undefined;
  }

  private async writeLocalArtifact(kind: "audio" | "video", taskId: string, bytes: Buffer, ext: string): Promise<string> {
    const safeName = `${taskId}-${sha256(bytes.toString("base64")).slice(0, 12)}.${ext}`;
    const relativeDir = join("public", kind);
    const absoluteDir = join(this.config.dataDir, relativeDir);
    await mkdir(absoluteDir, { recursive: true });
    await writeFile(join(absoluteDir, safeName), bytes);
    return `${this.config.publicBaseUrl}/static/${kind}/${safeName}`;
  }

  private async writeLocalImageArtifact(taskId: string, bytes: Buffer, ext: string): Promise<string> {
    const safeName = `${taskId}-${sha256(bytes.toString("base64")).slice(0, 12)}.${ext}`;
    const absoluteDir = join(this.config.dataDir, "public", "image");
    await mkdir(absoluteDir, { recursive: true });
    await writeFile(join(absoluteDir, safeName), bytes);
    return `${this.config.publicBaseUrl}/static/image/${safeName}`;
  }

  private async extractAvatarReferenceImage(videoUrl: string, taskId: string): Promise<string> {
    const videoPath = this.localStaticPathFromUrl(videoUrl, "video");
    if (!videoPath) {
      throw new HttpError(422, "local_video_required_for_s2v", "国内数字人模式需要使用本系统上传的视频素材，才能自动截取人物首帧。");
    }
    const outputName = `${taskId}-avatar-${sha256(videoUrl).slice(0, 12)}.jpg`;
    const outputDir = join(this.config.dataDir, "public", "image");
    const outputPath = join(outputDir, outputName);
    await mkdir(outputDir, { recursive: true });
    await runFfmpeg([
      "-y",
      "-ss", "0.5",
      "-i", videoPath,
      "-frames:v", "1",
      "-vf", "scale='min(1024,iw)':-2",
      "-q:v", "3",
      outputPath
    ], this.config.requestTimeoutMs);
    const bytes = await readFile(outputPath);
    return this.writeLocalImageArtifact(taskId, bytes, "jpg");
  }

  private async prepareAudioForAliyunS2v(audioUrl: string, taskId: string, maxSeconds: number): Promise<string> {
    const audioPath = this.localStaticPathFromUrl(audioUrl, "audio");
    if (!audioPath) return audioUrl;
    const outputName = `${taskId}-s2v-${sha256(audioUrl).slice(0, 12)}.mp3`;
    const outputDir = join(this.config.dataDir, "public", "audio");
    const outputPath = join(outputDir, outputName);
    await mkdir(outputDir, { recursive: true });
    await runFfmpeg([
      "-y",
      "-i", audioPath,
      "-t", String(maxSeconds),
      "-vn",
      "-ac", "1",
      "-ar", "44100",
      "-codec:a", "libmp3lame",
      "-b:a", "128k",
      "-write_xing", "1",
      "-map_metadata", "-1",
      outputPath
    ], this.config.requestTimeoutMs);
    return `${this.config.publicBaseUrl}/static/audio/${outputName}`;
  }

  private localStaticPathFromUrl(url: string, kind: "audio" | "video"): string | undefined {
    let pathname = "";
    try {
      pathname = new URL(url).pathname;
    } catch {
      return undefined;
    }
    const marker = `/static/${kind}/`;
    const index = pathname.indexOf(marker);
    if (index < 0) return undefined;
    const fileName = decodeURIComponent(pathname.slice(index + marker.length));
    if (!fileName || fileName.includes("/") || fileName.includes("\\") || fileName.includes("..")) return undefined;
    return join(this.config.dataDir, "public", kind, fileName);
  }

  private currentPublicStaticUrl(url: string): string {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return url;
    }
    const match = parsed.pathname.match(/^\/static\/(audio|video|image)\/[^/\\]+$/u);
    if (!match) return url;
    return `${this.config.publicBaseUrl.replace(/\/+$/u, "")}${parsed.pathname}`;
  }
}

function extractVideoUrl(response: SyncCreateResponse): string | undefined {
  return firstNonEmpty(response.outputUrl, response.output_url, response.segmentOutputUrl, response.video_url, response.url);
}

function extractMagicHourVideoUrl(response: MagicHourStatusResponse): string | undefined {
  return firstNonEmpty(response.downloads?.find((item) => item.url)?.url, response.video_url, response.url);
}

function extractViduVideoUrl(response: ViduStatusResponse): string | undefined {
  const creation = response.creations?.find((item) => item.url || item.watermarked_url);
  return firstNonEmpty(creation?.url, creation?.watermarked_url);
}

function extractAliyunS2vVideoUrl(response: AliyunS2vStatusResponse): string | undefined {
  const normalizedStatus = String(response.output?.task_status ?? "").toUpperCase();
  if (normalizedStatus !== "SUCCEEDED") return undefined;
  return firstNonEmpty(response.output?.results?.video_url, response.output?.video_url);
}

const extractAliyunVideoSynthesisVideoUrl = extractAliyunS2vVideoUrl;

function syncFailureReason(response: SyncStatusResponse): string {
  if (typeof response.error === "string" && response.error.trim()) return compactDetails(response.error);
  if (isRecord(response.error)) {
    const message = response.error.message ?? response.error.detail ?? response.error.reason ?? response.error.code;
    if (typeof message === "string" && message.trim()) return compactDetails(message);
  }
  if (response.error_code) return compactDetails(response.error_code);
  const details = compactDetails(JSON.stringify(response));
  return details || "平台未返回具体原因，请检查音频/视频格式、素材公网访问和 Sync 账户额度。";
}

function magicHourFailureReason(response: MagicHourStatusResponse): string {
  if (typeof response.error === "string" && response.error.trim()) return compactDetails(response.error);
  if (isRecord(response.error)) {
    const message = response.error.message ?? response.error.detail ?? response.error.reason ?? response.error.code;
    if (typeof message === "string" && message.trim()) return compactDetails(message);
  }
  const details = compactDetails(JSON.stringify(response));
  return details || "平台未返回具体原因，请检查音频/视频格式、素材公网访问和 Magic Hour 账户额度。";
}

function viduFailureReason(response: ViduStatusResponse): string {
  if (typeof response.message === "string" && response.message.trim()) return compactDetails(response.message);
  if (typeof response.error === "string" && response.error.trim()) return compactDetails(response.error);
  if (isRecord(response.error)) {
    const message = response.error.message ?? response.error.detail ?? response.error.reason ?? response.error.code;
    if (typeof message === "string" && message.trim()) return compactDetails(message);
  }
  if (response.err_code) return compactDetails(response.err_code);
  const details = compactDetails(JSON.stringify(response));
  return details || "平台未返回具体原因，请检查音频/视频格式、素材公网访问和账户额度。";
}

function aliyunS2vFailureReason(response: AliyunS2vStatusResponse): string {
  if (response.output?.message) return compactDetails(response.output.message);
  if (response.output?.code) return compactDetails(response.output.code);
  const details = compactDetails(JSON.stringify(response));
  return details || "平台未返回具体原因，请检查人像图、音频时长、素材公网访问和百炼账户额度。";
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | undefined {
  return values.find((value): value is string => typeof value === "string" && value.trim().length > 0);
}

function compactDetails(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 600);
}

function audioMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".m4a")) return "audio/mp4";
  if (lower.endsWith(".aac")) return "audio/aac";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  return "audio/mpeg";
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

function isAliyunTtsConfig(config: RuntimeTtsConfig): boolean {
  return /dashscope\.aliyuncs\.com/iu.test(config.baseUrl) || /^qwen3-tts/iu.test(config.model);
}

function isMiniMaxTtsConfig(config: RuntimeTtsConfig): boolean {
  return /minimax/iu.test(config.baseUrl) || /^speech-/iu.test(config.model);
}

function miniMaxTtsUrl(baseUrl: string): { url: string; groupId?: string } {
  const { root, groupId, hostname } = miniMaxApiRoot(baseUrl);
  const urlRoot = /\/t2a_v2$/iu.test(root) ? root : `${root}/t2a_v2`;
  const url = groupId && /minimax\.chat$/iu.test(hostname)
    ? `${urlRoot}?GroupId=${encodeURIComponent(groupId)}`
    : urlRoot;
  return { url, groupId };
}

function miniMaxApiRoot(baseUrl: string): { root: string; groupId?: string; hostname: string } {
  const clean = baseUrl.replace(/\/+$/u, "");
  const parsed = new URL(clean);
  const groupId = parsed.searchParams.get("group_id") || parsed.searchParams.get("GroupId") || undefined;
  parsed.search = "";
  const root = parsed.toString().replace(/\/t2a_v2$/iu, "").replace(/\/voice_clone$/iu, "").replace(/\/files\/upload$/iu, "").replace(/\/+$/u, "");
  return { root, groupId, hostname: parsed.hostname };
}

function isAliyunVoiceId(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,}$/u.test(value) && !/[\s，。,.!?！？]/u.test(value);
}

function voicePreferredName(voicePrompt: string): string {
  return `v${sha256(voicePrompt).slice(0, 10)}`;
}

function aliyunDashScopeBaseUrl(baseUrl: string): string {
  const parsed = new URL(baseUrl);
  if (/dashscope\.aliyuncs\.com$/iu.test(parsed.hostname)) return `${parsed.protocol}//${parsed.hostname}`;
  return baseUrl.replace(/\/+$/u, "");
}

function magicHourCreateUrl(endpoint: string): string {
  const clean = endpoint.replace(/\/+$/u, "");
  if (/\/lip-sync$/iu.test(clean)) return clean;
  if (/\/v1$/iu.test(clean)) return `${clean}/lip-sync`;
  return `${clean}/v1/lip-sync`;
}

function magicHourStatusBaseUrl(createUrl: string): string {
  return createUrl.replace(/\/lip-sync$/iu, "/video-projects");
}

function viduStatusUrl(createUrl: string, taskId: string): string {
  return `${createUrl.replace(/\/lip-sync$/iu, `/tasks/${encodeURIComponent(taskId)}/creations`)}`;
}

function viduAuthorizationHeader(provider: string, apiKey: string): string {
  return provider === "vidu" ? `Token ${apiKey}` : `Bearer ${apiKey}`;
}

function aliyunVideoSynthesisCreateUrl(endpoint: string): string {
  const clean = endpoint.replace(/\/+$/u, "");
  if (/\/api\/v1\/services\/aigc\/image2video\/video-synthesis$/iu.test(clean)) return clean;
  if (/dashscope\.aliyuncs\.com$/iu.test(clean)) return `${clean}/api/v1/services/aigc/image2video/video-synthesis`;
  return clean;
}

function aliyunVideoSynthesisStatusUrl(createUrl: string, taskId: string): string {
  const origin = new URL(createUrl).origin;
  return `${origin}/api/v1/tasks/${encodeURIComponent(taskId)}`;
}

const aliyunS2vCreateUrl = aliyunVideoSynthesisCreateUrl;
const aliyunS2vStatusUrl = aliyunVideoSynthesisStatusUrl;

async function probeLocalMediaDurationSeconds(url: string, kind: "audio" | "video", dataDir: string): Promise<number> {
  const filePath = localStaticPathFromUrl(url, kind, dataDir);
  if (!filePath) return 15;
  const output = await runProcess("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath], 10000);
  const duration = Number(output.trim());
  return Number.isFinite(duration) && duration > 0 ? duration : 15;
}

async function probeMediaFileDurationSeconds(filePath: string): Promise<number> {
  const output = await runProcess("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath], 10000);
  const duration = Number(output.trim());
  return Number.isFinite(duration) && duration > 0 ? duration : 15;
}

interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

interface SubtitleSegment {
  text: string;
  pauseAfter: number;
}

function buildSubtitleCues(scriptText: string, totalSeconds: number): SubtitleCue[] {
  const segments = parseSubtitleSegments(scriptText);
  if (!segments.length) return [];
  const totalPause = Math.min(
    totalSeconds * 0.35,
    segments.reduce((sum, segment) => sum + segment.pauseAfter, 0)
  );
  const speakingSeconds = Math.max(totalSeconds - totalPause, segments.length * 0.55);
  const totalWeight = segments.reduce((sum, segment) => sum + subtitleChunkWeight(segment.text), 0);
  const initialDurations = segments.map((segment) => {
    const weighted = speakingSeconds * (subtitleChunkWeight(segment.text) / totalWeight);
    return Math.max(0.75, Math.min(3.2, weighted));
  });
  const scale = Math.min(1, Math.max(0.1, (totalSeconds - totalPause) / initialDurations.reduce((sum, value) => sum + value, 0)));
  let cursor = 0;
  return segments.map((segment, index) => {
    const isLast = index === segments.length - 1;
    const chunkDuration = isLast ? totalSeconds - cursor : initialDurations[index] * scale;
    const start = cursor;
    const end = isLast ? totalSeconds : Math.min(totalSeconds, cursor + chunkDuration);
    cursor = Math.min(totalSeconds, end + segment.pauseAfter);
    return {
      start,
      end: Math.max(end, start + 0.8),
      text: wrapSubtitleText(segment.text)
    };
  }).filter((cue) => cue.start < totalSeconds);
}

function resolveSubtitleDuration(audioSeconds: number, videoSeconds: number): number {
  const safeAudio = Number.isFinite(audioSeconds) && audioSeconds > 0 ? audioSeconds : 0;
  const safeVideo = Number.isFinite(videoSeconds) && videoSeconds > 0 ? videoSeconds : 0;
  if (safeAudio && safeVideo) return Math.max(1, Math.min(safeAudio, safeVideo));
  return Math.max(1, safeAudio || safeVideo || 15);
}

function trimSubtitleScriptToDuration(scriptText: string, originalSeconds: number, targetSeconds: number): string {
  const safeOriginal = Number.isFinite(originalSeconds) && originalSeconds > 0 ? originalSeconds : 0;
  const safeTarget = Number.isFinite(targetSeconds) && targetSeconds > 0 ? targetSeconds : 0;
  if (!safeOriginal || !safeTarget || safeOriginal <= safeTarget) return scriptText;
  const segments = parseSubtitleSegments(scriptText);
  if (!segments.length) return scriptText;
  const targetWeight = subtitleSegmentsWeight(segments) * Math.min(1, safeTarget / safeOriginal);
  const kept: SubtitleSegment[] = [];
  let weight = 0;
  for (const segment of segments) {
    const segmentWeight = subtitleChunkWeight(segment.text);
    if (kept.length && weight + segmentWeight > targetWeight) break;
    kept.push(segment);
    weight += segmentWeight;
  }
  const fallbackCount = Math.max(1, Math.round(segments.length * Math.min(1, safeTarget / safeOriginal)));
  const finalSegments = kept.length ? kept : segments.slice(0, fallbackCount);
  return finalSegments.map((segment) => segment.pauseAfter > 0 ? `${segment.text}[break:${trimSeconds(segment.pauseAfter)}s]` : segment.text).join("");
}

function subtitleSegmentsWeight(segments: SubtitleSegment[]): number {
  return Math.max(1, segments.reduce((sum, segment) => sum + subtitleChunkWeight(segment.text), 0));
}

function trimSeconds(value: number): string {
  return Number(value.toFixed(2)).toString();
}

function parseSubtitleSegments(text: string): SubtitleSegment[] {
  const segments: SubtitleSegment[] = [];
  const source = String(text || "");
  const breakPattern = /\[\s*(?:break|pause)\s*[:：]\s*(\d+(?:\.\d+)?)\s*s\s*\]/giu;
  let cursor = 0;
  for (const match of source.matchAll(breakPattern)) {
    const before = source.slice(cursor, match.index ?? cursor);
    appendSubtitleTextSegments(segments, before);
    const pause = Math.max(0, Math.min(3, Number(match[1] || 0)));
    if (segments.length) segments[segments.length - 1].pauseAfter += pause;
    cursor = (match.index ?? cursor) + match[0].length;
  }
  appendSubtitleTextSegments(segments, source.slice(cursor));
  return segments.slice(0, 80);
}

function appendSubtitleTextSegments(segments: SubtitleSegment[], text: string): void {
  for (const chunk of splitSubtitleChunks(sanitizeSubtitleText(text))) {
    segments.push({ text: chunk, pauseAfter: 0 });
  }
}

function sanitizeSubtitleText(text: string): string {
  return String(text || "")
    .replace(/\s+/gu, "")
    .replace(/[“”"《》]/gu, "")
    .trim();
}

function splitSubtitleChunks(text: string): string[] {
  const sentences = text.split(/(?<=[。！？!?；;，,])/u).map((item) => item.replace(/[。！？!?；;，,]+$/u, "").trim()).filter(Boolean);
  const chunks: string[] = [];
  for (const sentence of sentences.length ? sentences : [text]) {
    let rest = sentence;
    while (rest.length > 18) {
      chunks.push(rest.slice(0, 18));
      rest = rest.slice(18);
    }
    if (rest) chunks.push(rest);
  }
  return chunks.slice(0, 80);
}

function subtitleChunkWeight(text: string): number {
  const chinese = (text.match(/[\u4e00-\u9fff]/gu) || []).length;
  const latin = (text.match(/[A-Za-z0-9]+/gu) || []).length;
  return Math.max(4, chinese + latin * 2);
}

function wrapSubtitleText(text: string): string {
  if (text.length <= 11) return text;
  const first = text.slice(0, Math.ceil(text.length / 2));
  const second = text.slice(Math.ceil(text.length / 2));
  return `${first}\\N${second}`;
}

function buildAssSubtitle(cues: SubtitleCue[], styleName: string): string {
  const style = subtitleAssStyle(styleName);
  const events = cues.map((cue) => `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Default,,0,0,0,,${escapeAssText(cue.text)}`).join("\n");
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${style}`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    events
  ].join("\n");
}

function subtitleAssStyle(styleName: string): string {
  if (styleName === "clean_white") return "Microsoft YaHei,86,&H00FFFFFF,&H00FFFFFF,&HCC000000,&H66000000,-1,0,0,0,100,100,0,0,1,5,1.5,2,90,90,180,1";
  if (styleName === "black_gold") return "Microsoft YaHei,82,&H003DDCFF,&H003DDCFF,&HDD000000,&HAA000000,-1,0,0,0,100,100,0,0,1,7,1.2,2,90,90,180,1";
  if (styleName === "live_bold") return "Microsoft YaHei,96,&H002020F8,&H002020F8,&H00FFFFFF,&H66000000,-1,0,0,0,100,100,0,0,1,4,0.5,2,70,70,170,1";
  return "Microsoft YaHei,88,&H00111111,&H00111111,&H00FFFFFF,&H88000000,-1,0,0,0,100,100,0,0,3,4,1,2,70,70,175,1";
}

function assTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAssText(text: string): string {
  return text.replace(/[{}]/gu, "").replace(/\n/gu, "\\N");
}

function escapeFfmpegFilterPath(path: string): string {
  return path.replace(/\\/gu, "/").replace(/:/gu, "\\:").replace(/'/gu, "\\'");
}

function localStaticPathFromUrl(url: string, kind: "audio" | "video", dataDir: string): string | undefined {
  let pathname = "";
  try {
    pathname = new URL(url).pathname;
  } catch {
    return undefined;
  }
  const marker = `/static/${kind}/`;
  const index = pathname.indexOf(marker);
  if (index < 0) return undefined;
  const fileName = decodeURIComponent(pathname.slice(index + marker.length));
  if (!fileName || fileName.includes("/") || fileName.includes("\\") || fileName.includes("..")) return undefined;
  return join(dataDir, "public", kind, fileName);
}

async function checkPublicUrl(url: string, timeoutMs: number): Promise<{ ok: boolean; message: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(timeoutMs, 10000));
  try {
    const head = await fetch(url, { method: "HEAD", signal: controller.signal, redirect: "follow" });
    if (head.ok) return { ok: true, message: `HTTP ${head.status}` };
    if (head.status !== 405 && head.status !== 403) return { ok: false, message: `HTTP ${head.status}` };
    const range = await fetch(url, {
      method: "GET",
      signal: controller.signal,
      redirect: "follow",
      headers: { range: "bytes=0-0" }
    });
    return range.ok ? { ok: true, message: `HTTP ${range.status}` } : { ok: false, message: `HTTP ${range.status}` };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return { ok: false, message: "访问超时" };
    return { ok: false, message: error instanceof Error ? error.message : "网络错误" };
  } finally {
    clearTimeout(timeout);
  }
}

async function downloadBytes(url: string, timeoutMs: number): Promise<Buffer> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { method: "GET", signal: controller.signal, redirect: "follow" });
    if (!response.ok) {
      throw new HttpError(response.status, "download_failed", `下载音频失败：HTTP ${response.status}`);
    }
    return Buffer.from(await response.arrayBuffer());
  } finally {
    clearTimeout(timeout);
  }
}

function runFfmpeg(args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { windowsHide: true });
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new HttpError(504, "ffmpeg_timeout", "本地视频合成超时，请换短一点的视频或音频。"));
    }, timeoutMs);
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    child.on("error", (error) => {
      clearTimeout(timeout);
      reject(new HttpError(500, "ffmpeg_unavailable", `本地视频合成工具不可用：${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (code === 0) resolve();
      else reject(new HttpError(502, "ffmpeg_failed", `本地视频合成失败：${compactDetails(stderr)}`));
    });
  });
}

function runProcess(command: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new HttpError(504, "process_timeout", `${command} 执行超时。`));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
      if (stdout.length > 4000) stdout = stdout.slice(-4000);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    child.on("error", (error) => {
      clearTimeout(timeout);
      reject(new HttpError(500, "process_unavailable", `${command} 不可用：${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (code === 0) resolve(stdout);
      else reject(new HttpError(502, "process_failed", `${command} 执行失败：${compactDetails(stderr)}`));
    });
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
