import type { AppConfig } from "../config.js";
import type { AppStore, Asset, Project, RenderMode, RenderTask, TaskEvent, TaskStreamState } from "../domain.js";
import { HttpError, nowIso } from "../domain.js";
import { join } from "node:path";
import type { MediaProvider } from "../providers/mediaProvider.js";
import type { RenderProvider } from "../providers/renderProvider.js";
import { estimateSpeechSeconds, id, publicErrorMessage, sha256, withTimeout } from "../utils.js";
import { BillingService } from "./billingService.js";
import { TaskEventBus } from "./eventBus.js";
import { diagnoseTaskFailure } from "./taskDiagnosis.js";

export interface CreateTaskInput {
  userId: string;
  sourceUrl?: string;
  rewrittenText: string;
  mode: RenderMode;
  voiceAssetId?: string;
  voiceCloneAssetId?: string;
  avatarAssetId?: string;
  ttsConfig?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    voice?: string;
  };
  avatarConfig?: {
    provider?: string;
    endpoint?: string;
    apiKey?: string;
    model?: string;
  };
  aspectRatio?: string;
  subtitlesEnabled?: boolean;
  subtitleStyle?: string;
  subtitleSource?: "script" | "uploaded_audio";
  estimatedSeconds?: number;
}

export class TaskService {
  private readonly running = new Set<string>();

  constructor(
    private readonly store: AppStore,
    private readonly billing: BillingService,
    private readonly renderProvider: RenderProvider,
    private readonly mediaProvider: MediaProvider,
    private readonly bus: TaskEventBus,
    private readonly config: AppConfig
  ) {}

  async createTask(input: CreateTaskInput): Promise<{ task_id: string; project_id: string; locked_credits: number }> {
    const text = input.rewrittenText.trim();
    if (text.length < 5) throw new HttpError(400, "script_too_short", "确认文案过短。");
    if (text.length > 12000) throw new HttpError(413, "script_too_long", "确认文案过长，请控制在 12000 字以内。");
    const runtimeTts = this.normalizeRuntimeTtsConfig(input.ttsConfig);
    const runtimeAvatar = this.normalizeRuntimeAvatarConfig(input.avatarConfig);
    const estimatedSeconds = input.estimatedSeconds ?? estimateSpeechSeconds(text);
    if (input.mode === "avatar" && !runtimeAvatar && !this.hasServerAvatarRenderer()) {
      throw new HttpError(422, "avatar_renderer_unconfigured", "数字人口播需要配置视频生成/对口型模型。请先在模型控制台填写 Sync，或在服务端配置 AVATAR_RENDER_* 环境变量。");
    }
    if (!input.voiceAssetId && input.voiceCloneAssetId && !runtimeTts && !this.hasServerMiniMaxTts()) {
      throw new HttpError(422, "voice_clone_tts_missing", "声音克隆需要 MiniMax TTS 配置。请在模型控制台配置 MiniMax Speech，或在服务端配置 OPENAI_TTS_* 为 MiniMax。");
    }
    if (!input.voiceAssetId && !runtimeTts && !this.config.systemTtsEnabled) {
      throw new HttpError(422, "system_tts_disabled", "默认口播模型未启用。请配置系统 TTS，或选择一段已上传音频来替换默认配音。");
    }
    if (!input.voiceAssetId && !runtimeTts && (!this.config.openAiTtsApiKey || !this.config.openAiTtsBaseUrl)) {
      throw new HttpError(422, "tts_config_missing", "默认口播模型配置不完整。请配置 OPENAI_TTS_BASE_URL 和 OPENAI_TTS_API_KEY，或选择已上传音频来替换默认配音。");
    }

    const timestamp = nowIso();
    const projectId = id("proj");
    const taskId = id("task");
    const lockedCredits = this.billing.estimateCredits(estimatedSeconds, input.mode);
    await this.billing.lockCredits(input.userId, lockedCredits, {
      taskId,
      projectId,
        description: `创建${renderModeLabel(input.mode)}视频任务，冻结 ${lockedCredits} 点。`
    });

    const project: Project = {
      id: projectId,
      user_id: input.userId,
      source_url: input.sourceUrl,
      rewritten_text: text,
      status: "synthesizing",
      cost_credits: lockedCredits,
      locked_credits: lockedCredits,
      created_at: timestamp,
      updated_at: timestamp
    };
    const task: RenderTask = {
      id: taskId,
      user_id: input.userId,
      project_id: project.id,
      mode: input.mode,
      script_text: text,
      source_url: input.sourceUrl,
      voice_asset_id: input.voiceAssetId,
      voice_clone_asset_id: input.voiceCloneAssetId,
      avatar_asset_id: input.avatarAssetId,
      tts_config: runtimeTts ? {
        base_url: runtimeTts.baseUrl,
        api_key: runtimeTts.apiKey,
        model: runtimeTts.model,
        voice: runtimeTts.voice
      } : undefined,
      avatar_config: runtimeAvatar ? {
        provider: runtimeAvatar.provider,
        endpoint: runtimeAvatar.endpoint,
        api_key: runtimeAvatar.apiKey,
        model: runtimeAvatar.model
      } : undefined,
      aspect_ratio: input.aspectRatio,
      subtitles_enabled: input.subtitlesEnabled,
      subtitle_style: input.subtitleStyle,
      subtitle_source: input.subtitleSource,
      estimated_seconds: estimatedSeconds,
      locked_credits: lockedCredits,
      state: "pending",
      trace_watermark: sha256(`${input.userId}:${project.id}:${timestamp}`),
      created_at: timestamp,
      updated_at: timestamp
    };

    try {
      await this.store.createProject(project);
      await this.store.createTask(task);
      await this.emit(task.id, "pending", "任务已创建，算力点数已冻结。", { locked_credits: lockedCredits });
    } catch (error) {
      await this.billing.releaseLockedCredits(input.userId, lockedCredits, {
        taskId,
        projectId,
        description: "任务创建失败，退回冻结算力点数。"
      });
      throw error;
    }

    this.start(task.id);
    return { task_id: task.id, project_id: project.id, locked_credits: lockedCredits };
  }

  start(taskId: string): void {
    if (this.running.has(taskId)) return;
    this.running.add(taskId);
    void this.runTask(taskId).finally(() => this.running.delete(taskId));
  }

  async emit(taskId: string, state: TaskStreamState, message: string, data?: Record<string, unknown>): Promise<TaskEvent> {
    const event: TaskEvent = {
      id: id("evt"),
      task_id: taskId,
      state,
      message,
      data,
      created_at: nowIso()
    };
    await this.store.appendTaskEvent(event);
    this.bus.publish(event);
    return event;
  }

  private async runTask(taskId: string): Promise<void> {
    const task = await this.store.getTask(taskId);
    if (!task || task.state === "completed_url" || task.state === "failed") return;
    try {
      await withTimeout(this.executeTask(task), this.config.taskTimeoutMs, `task ${taskId}`);
    } catch (error) {
      await this.failTask(taskId, publicErrorMessage(error));
    }
  }

  private async executeTask(task: RenderTask): Promise<void> {
    await this.updateTaskState(task.id, "fetching_assets", "正在校验并获取数字资产。");
    const voiceAsset = task.voice_asset_id ? await this.requireAsset(task.voice_asset_id, task.user_id, "voice_model") : undefined;
    const voiceCloneAsset = task.voice_clone_asset_id ? await this.requireAsset(task.voice_clone_asset_id, task.user_id, "voice_model") : undefined;
    const avatarAsset = task.avatar_asset_id
      ? await this.requireAsset(task.avatar_asset_id, task.user_id, "video_avatar")
      : await this.resolveSystemAvatarAsset(task);
    if ((task.mode === "avatar" || task.mode === "remix") && !avatarAsset) {
      throw new HttpError(422, "avatar_required", task.mode === "remix" ? "现有视频配音模式必须选择视频素材。" : "数字分身模式必须选择视频分身资产。");
    }

    await this.updateTaskState(task.id, "rendering_audio", task.voice_asset_id ? "正在读取上传口播音频。" : task.voice_clone_asset_id ? "正在克隆参考声音并合成口播音频。" : "正在合成口播音频。");
    const audioUrl = await this.renderProvider.synthesizeAudio({
      taskId: task.id,
      userId: task.user_id,
      text: task.script_text,
      voiceAsset,
      voiceCloneAsset,
      ttsConfig: task.tts_config ? {
        baseUrl: task.tts_config.base_url,
        apiKey: task.tts_config.api_key,
        model: task.tts_config.model,
        voice: task.tts_config.voice
      } : undefined
    });
    await this.patchTask(task.id, { audio_url: audioUrl });
    const projectAfterAudio = await this.store.getProject(task.project_id);
    if (projectAfterAudio) {
      await this.store.updateProject({ ...projectAfterAudio, audio_url: audioUrl, status: "rendering", updated_at: nowIso() });
    }
    await this.emit(task.id, "rendering_audio", task.voice_asset_id ? "上传口播音频已就绪，可供前端试听。" : task.voice_clone_asset_id ? "克隆声音口播音频已生成，可供前端试听。" : "口播音频已生成，可供前端即时试听。", { audio_url: audioUrl });

    await this.updateTaskState(task.id, "rendering_video", "正在渲染视频并注入溯源水印。");
    const latestTask = await this.store.getTask(task.id);
    const renderTask = latestTask ?? task;
    const subtitleText = await this.resolveSubtitleText(renderTask, audioUrl);
    const videoUrl = await this.renderProvider.renderVideo({
      taskId: task.id,
      userId: task.user_id,
      mode: task.mode,
      scriptText: task.script_text,
      audioUrl,
      avatarAsset,
      avatarConfig: task.avatar_config ? {
        provider: task.avatar_config.provider,
        endpoint: task.avatar_config.endpoint,
        apiKey: task.avatar_config.api_key,
        model: task.avatar_config.model
      } : undefined,
      aspectRatio: renderTask.aspect_ratio,
      subtitlesEnabled: renderTask.subtitles_enabled,
      subtitleStyle: renderTask.subtitle_style,
      subtitleText,
      watermark: renderTask.trace_watermark
    });

    await this.patchTask(task.id, { video_url: videoUrl, state: "completed_url" });
    const project = await this.store.getProject(task.project_id);
    if (project) {
      await this.store.updateProject({
        ...project,
        audio_url: audioUrl,
        video_url: videoUrl,
        status: "completed",
        updated_at: nowIso()
      });
    }
    await this.billing.commitLockedCredits(task.user_id, task.locked_credits, {
      taskId: task.id,
      projectId: task.project_id,
      description: `视频生成完成，扣除 ${task.locked_credits} 点。`
    });
    await this.emit(task.id, "completed_url", "视频生成完成。", { audio_url: audioUrl, video_url: videoUrl });
  }

  private async failTask(taskId: string, message: string): Promise<void> {
    const task = await this.store.getTask(taskId);
    if (!task || task.state === "failed" || task.state === "completed_url") return;
    const diagnosis = diagnoseTaskFailure(message);
    await this.patchTask(task.id, { state: "failed", error_log: message, error_diagnosis: diagnosis });
    const project = await this.store.getProject(task.project_id);
    if (project) {
      await this.store.updateProject({ ...project, status: "failed", error_log: message, error_diagnosis: diagnosis, updated_at: nowIso() });
    }
    await this.billing.releaseLockedCredits(task.user_id, task.locked_credits, {
      taskId: task.id,
      projectId: task.project_id,
      description: `任务失败，退回 ${task.locked_credits} 点。`
    });
    await this.emit(task.id, "failed", message, { refunded_credits: task.locked_credits, diagnosis });
  }

  private async requireAsset(assetId: string, userId: string, type: Asset["type"]): Promise<Asset> {
    const asset = await this.store.getAsset(assetId);
    if (!asset) throw new HttpError(404, "asset_not_found", "指定数字资产不存在。");
    if (asset.type !== type) throw new HttpError(422, "asset_type_mismatch", "数字资产类型不匹配。");
    if (!asset.is_public && asset.user_id !== userId) throw new HttpError(403, "asset_forbidden", "无权使用该数字资产。");
    if (asset.status !== "verified") throw new HttpError(422, "asset_unverified", "数字资产尚未认证通过。");
    return asset;
  }

  private async resolveSystemAvatarAsset(task: RenderTask): Promise<Asset | undefined> {
    if (task.mode !== "avatar") return undefined;
    const assets = await this.store.listAssetsForUser(task.user_id);
    const candidates = assets.filter((asset) => asset.type === "video_avatar" && asset.status === "verified");
    return candidates.find((asset) => asset.is_public && asset.is_default)
      || candidates.find((asset) => asset.is_public)
      || candidates.find((asset) => asset.is_default)
      || candidates[0];
  }

  private async updateTaskState(taskId: string, state: TaskStreamState, message: string): Promise<void> {
    await this.patchTask(taskId, { state });
    await this.emit(taskId, state, message);
  }

  private async patchTask(taskId: string, patch: Partial<RenderTask>): Promise<void> {
    const task = await this.store.getTask(taskId);
    if (!task) throw new HttpError(404, "task_not_found", "任务不存在。");
    await this.store.updateTask({ ...task, ...patch, updated_at: nowIso() });
  }

  private async resolveSubtitleText(task: RenderTask, audioUrl: string): Promise<string | undefined> {
    if (task.subtitles_enabled === false) return undefined;
    if (task.subtitle_source !== "uploaded_audio" || !task.voice_asset_id) return undefined;
    const audioPath = localStaticPathFromUrl(audioUrl, "audio", this.config.dataDir);
    if (!audioPath) {
      await this.emit(task.id, "rendering_video", "上传音频不是本地素材，字幕仍使用当前文案估算时间轴。");
      return undefined;
    }
    try {
      const transcript = await this.mediaProvider.transcribeAudioFile(audioPath);
      await this.emit(task.id, "rendering_video", "已从上传音频转写字幕，避免文案和原音频不一致导致字幕错位。");
      return transcript;
    } catch (error) {
      await this.emit(task.id, "rendering_video", `上传音频转写失败，字幕仍使用当前文案估算时间轴：${publicErrorMessage(error)}`);
      return undefined;
    }
  }

  private normalizeRuntimeTtsConfig(input: CreateTaskInput["ttsConfig"]): { baseUrl: string; apiKey: string; model: string; voice: string } | undefined {
    if (!input) return undefined;
    const baseUrl = input.baseUrl?.trim().replace(/\/+$/u, "");
    const apiKey = input.apiKey?.trim();
    const model = input.model?.trim();
    const voice = input.voice?.trim();
    if (!baseUrl && !apiKey && !model && !voice) return undefined;
    if (!baseUrl || !apiKey || !model || !voice) {
      throw new HttpError(400, "invalid_tts_config", "TTS 配置必须同时包含 Base URL、API Key、模型名和音色。");
    }
    return { baseUrl, apiKey, model, voice };
  }

  private normalizeRuntimeAvatarConfig(input: CreateTaskInput["avatarConfig"]): { provider: string; endpoint: string; apiKey: string; model: string } | undefined {
    if (!input) return undefined;
    const provider = input.provider?.trim().toLowerCase() || "sync";
    const endpoint = input.endpoint?.trim().replace(/\/+$/u, "");
    const apiKey = input.apiKey?.trim();
    const model = input.model?.trim();
    if (!endpoint && !apiKey && !model) return undefined;
    if (!endpoint || !apiKey || !model) {
      throw new HttpError(400, "invalid_avatar_config", "视频生成配置必须同时包含 Endpoint、API Key 和模型名。");
    }
    return { provider, endpoint, apiKey, model };
  }

  private hasServerAvatarRenderer(): boolean {
    if (!this.config.avatarRenderEndpoint) return false;
    const provider = (this.config.avatarRenderProvider || "custom").toLowerCase();
    return provider !== "sync" || Boolean(this.config.avatarRenderApiKey);
  }

  private hasServerMiniMaxTts(): boolean {
    return Boolean(this.config.systemTtsEnabled && this.config.openAiTtsApiKey && this.config.openAiTtsBaseUrl && (/minimax/iu.test(this.config.openAiTtsBaseUrl) || /^speech-/iu.test(this.config.openAiTtsModel)));
  }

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

function renderModeLabel(mode: RenderMode): string {
  if (mode === "avatar") return "数字分身";
  if (mode === "remix") return "现有视频配音";
  return "无脸";
}
