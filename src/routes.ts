import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { basename, extname, join, normalize } from "node:path";
import type { ServerResponse } from "node:http";
import type { AppConfig } from "./config.js";
import type { AppStore, Asset, AssetType } from "./domain.js";
import { HttpError } from "./domain.js";
import { json, Router, writeSse } from "./http.js";
import type { RouteRequest } from "./http.js";
import type { TaskEventBus } from "./services/eventBus.js";
import type { ParserService } from "./services/parserService.js";
import type { RewriteService } from "./services/rewriteService.js";
import type { TaskService } from "./services/taskService.js";
import type { UserService } from "./services/userService.js";
import type { ModelHealthService } from "./services/modelHealthService.js";
import { buildProductionReadinessReport } from "./services/productionReadiness.js";
import { id, readJsonBody, sha256 } from "./utils.js";

interface Dependencies {
  config: AppConfig;
  store: AppStore;
  userService: UserService;
  parserService: ParserService;
  rewriteService: RewriteService;
  taskService: TaskService;
  modelHealthService: ModelHealthService;
  eventBus: TaskEventBus;
}

export function createRouter(deps: Dependencies): Router {
  const router = new Router(deps.config);

  router.add("GET", "/health", async (_req, res) => {
    json(res, 200, {
      ok: true,
      service: "ai-video-pipeline",
      environment: deps.config.nodeEnv,
      store_driver: deps.config.storeDriver,
      public_url_status: publicUrlStatus(deps.config.publicBaseUrl),
      storage_status: storageStatus(deps.config)
    });
  });

  router.add("GET", "/ready", async (_req, res) => {
    const readiness = buildProductionReadinessReport(deps.config);
    const ok = readiness.failures.length === 0;
    json(res, ok ? 200 : 503, {
      ok,
      service: "ai-video-pipeline",
      readiness
    });
  });

  router.add("GET", "/", async (_req, res) => {
    await serveFrontendFile("code.html", res, false);
  });

  router.add("HEAD", "/", async (_req, res) => {
    await serveFrontendFile("code.html", res, true);
  });

  router.add("GET", "/code.html", async (_req, res) => {
    await serveFrontendFile("code.html", res, false);
  });

  router.add("HEAD", "/code.html", async (_req, res) => {
    await serveFrontendFile("code.html", res, true);
  });

  router.add("GET", "/assets/:file", async (req, res) => {
    await serveFrontendFile(join("assets", req.params.file), res, false);
  });

  router.add("HEAD", "/assets/:file", async (req, res) => {
    await serveFrontendFile(join("assets", req.params.file), res, true);
  });

  router.add("GET", "/api/v1/capabilities", async (_req, res) => {
    json(res, 200, {
      ok: true,
      data: {
        text_model: {
          provider_base_url: deps.config.openAiBaseUrl,
          model: deps.config.openAiTextModel,
          configured: Boolean(deps.config.openAiApiKey)
        },
        system_tts: {
          enabled: deps.config.systemTtsEnabled,
          configured: Boolean(deps.config.openAiTtsApiKey && deps.config.openAiTtsBaseUrl),
          base_url: deps.config.openAiTtsBaseUrl || "",
          model: deps.config.openAiTtsModel,
          voice: deps.config.openAiTtsVoice
        },
        avatar_render: {
          provider: deps.config.avatarRenderProvider || "",
          configured: isServerAvatarRenderConfigured(deps.config),
          endpoint: deps.config.avatarRenderEndpoint || "",
          model: deps.config.avatarRenderModel
        },
        deployment: {
          node_env: deps.config.nodeEnv,
          cors_origin: deps.config.corsOrigin,
          cors_status: corsStatus(deps.config),
          store_driver: deps.config.storeDriver,
          data_dir: deps.config.dataDir,
          storage_status: storageStatus(deps.config),
          public_base_url: deps.config.publicBaseUrl,
          public_url_status: publicUrlStatus(deps.config.publicBaseUrl)
        },
        production_readiness: buildProductionReadinessReport(deps.config)
      }
    });
  });

  router.add("POST", "/api/v1/model-health", async (req, res) => {
    await deps.userService.requireUser(req.headersObject);
    const body = await readJsonBody<{
      target?: unknown;
      model_config?: unknown;
      tts_config?: unknown;
      avatar_config?: unknown;
      estimated_seconds?: unknown;
    }>(req);
    const result = await deps.modelHealthService.test(body);
    json(res, 200, { ok: true, data: result });
  });

  router.add("POST", "/api/v1/auth/register", async (req, res) => {
    const body = await readJsonBody<{ email?: unknown; password?: unknown; display_name?: unknown }>(req);
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      throw new HttpError(400, "auth_fields_required", "邮箱和密码不能为空。");
    }
    const result = await deps.userService.register({
      email: body.email,
      password: body.password,
      displayName: typeof body.display_name === "string" ? body.display_name : undefined
    });
    json(res, 201, { ok: true, data: result });
  });

  router.add("POST", "/api/v1/auth/login", async (req, res) => {
    const body = await readJsonBody<{ email?: unknown; password?: unknown }>(req);
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      throw new HttpError(400, "auth_fields_required", "邮箱和密码不能为空。");
    }
    const result = await deps.userService.login({ email: body.email, password: body.password });
    json(res, 200, { ok: true, data: result });
  });

  router.add("GET", "/api/v1/auth/me", async (req, res) => {
    const user = await deps.userService.currentUser(req.headersObject);
    json(res, 200, { ok: true, data: user });
  });

  router.add("GET", "/api/v1/billing", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const records = await deps.store.listBillingRecordsForUser(user.id);
    json(res, 200, {
      ok: true,
      data: {
        user: {
          id: user.id,
          tier: user.tier,
          credits: user.credits,
          locked_credits: user.locked_credits,
          invite_code: user.invite_code
        },
        records: records.sort((a, b) => b.created_at.localeCompare(a.created_at))
      }
    });
  });

  router.add("GET", "/static/:kind/:file", async (req, res) => {
    return serveStaticAsset(req, res, deps.config.dataDir, false);
  });

  router.add("HEAD", "/static/:kind/:file", async (req, res) => {
    await serveStaticAsset(req, res, deps.config.dataDir, true);
  });

  router.add("POST", "/api/v1/parse", async (req, res) => {
    await deps.userService.requireUser(req.headersObject);
    const body = await readJsonBody<{ source_url?: unknown }>(req);
    if (typeof body.source_url !== "string") {
      throw new HttpError(400, "source_url_required", "source_url 必须是字符串。");
    }
    const result = await deps.parserService.parse(body.source_url);
    json(res, 200, { ok: true, data: result });
  });

  router.add("POST", "/api/v1/rewrite", async (req, res) => {
    await deps.userService.requireUser(req.headersObject);
    const body = await readJsonBody<{ original_text?: unknown; style_prompt?: unknown; model_config?: unknown }>(req);
    if (typeof body.original_text !== "string") {
      throw new HttpError(400, "original_text_required", "original_text 必须是字符串。");
    }
    if (typeof body.style_prompt !== "string") {
      throw new HttpError(400, "style_prompt_required", "style_prompt 必须是字符串。");
    }
    const result = await deps.rewriteService.rewrite(body.original_text, body.style_prompt, isRecord(body.model_config) ? body.model_config : undefined);
    json(res, 200, { ok: true, data: result });
  });

  router.add("GET", "/api/v1/assets", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const assets = await deps.store.listAssetsForUser(user.id);
    json(res, 200, {
      ok: true,
      data: assets
        .map((asset) => normalizeAssetPublicUrl(asset, deps.config.publicBaseUrl))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
    });
  });

  router.add("POST", "/api/v1/assets", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const body = await readJsonBody<{
      type?: unknown;
      file_name?: unknown;
      mime_type?: unknown;
      data_url?: unknown;
    }>(req, 35 * 1024 * 1024);

    if (body.type !== "voice_model" && body.type !== "video_avatar") {
      throw new HttpError(400, "invalid_asset_type", "type 必须是 voice_model 或 video_avatar。");
    }
    if (typeof body.file_name !== "string" || !body.file_name.trim()) {
      throw new HttpError(400, "file_name_required", "file_name 必须是字符串。");
    }
    if (typeof body.mime_type !== "string" || !body.mime_type.trim()) {
      throw new HttpError(400, "mime_type_required", "mime_type 必须是字符串。");
    }
    if (typeof body.data_url !== "string" || !body.data_url.startsWith("data:")) {
      throw new HttpError(400, "data_url_required", "data_url 必须是 Data URL。");
    }

    const assetType: AssetType = body.type;
    const kind = assetType === "voice_model" ? "audio" : "video";
    if (kind === "audio" && !body.mime_type.startsWith("audio/")) {
      throw new HttpError(422, "asset_mime_mismatch", "音色资产必须上传音频文件。");
    }
    if (kind === "video" && !body.mime_type.startsWith("video/")) {
      throw new HttpError(422, "asset_mime_mismatch", "数字人资产必须上传视频文件。");
    }

    const bytes = decodeDataUrl(body.data_url, body.mime_type);
    if (bytes.byteLength > 25 * 1024 * 1024) {
      throw new HttpError(413, "asset_too_large", "测试素材请控制在 25MB 以内。");
    }

    const assetId = id("asset");
    const ext = extensionFromMime(body.mime_type, body.file_name);
    const safeName = `${assetId}-${sha256(bytes.toString("base64")).slice(0, 12)}.${ext}`;
    const absoluteDir = join(deps.config.dataDir, "public", kind);
    await mkdir(absoluteDir, { recursive: true });
    await writeFile(join(absoluteDir, safeName), bytes);

    const now = new Date().toISOString();
    const asset = {
      id: assetId,
      user_id: user.id,
      type: assetType,
      status: "verified" as const,
      file_url: `${deps.config.publicBaseUrl}/static/${kind}/${safeName}`,
      file_name: basename(body.file_name),
      file_size: bytes.byteLength,
      mime_type: body.mime_type,
      is_public: false,
      created_at: now,
      updated_at: now
    };
    await deps.store.upsertAsset(asset);
    json(res, 201, { ok: true, data: normalizeAssetPublicUrl(asset, deps.config.publicBaseUrl) });
  });

  router.add("PATCH", "/api/v1/assets/:id", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const asset = await deps.store.getAsset(req.params.id);
    if (!asset) throw new HttpError(404, "asset_not_found", "素材不存在。");
    if (!asset.is_public && asset.user_id !== user.id) throw new HttpError(403, "asset_forbidden", "无权修改该素材。");
    if (asset.is_public) throw new HttpError(403, "asset_public_readonly", "系统素材不允许修改。");

    const body = await readJsonBody<{ file_name?: unknown; is_default?: unknown }>(req);
    const patch: Partial<typeof asset> = { updated_at: new Date().toISOString() };
    if (body.file_name !== undefined) {
      if (typeof body.file_name !== "string" || !body.file_name.trim()) {
        throw new HttpError(400, "invalid_asset_name", "素材名称不能为空。");
      }
      patch.file_name = basename(body.file_name.trim()).slice(0, 120);
    }
    if (body.is_default !== undefined) {
      if (typeof body.is_default !== "boolean") throw new HttpError(400, "invalid_default_flag", "is_default 必须是布尔值。");
      patch.is_default = body.is_default;
    }

    const updated = { ...asset, ...patch };
    await deps.store.upsertAsset(updated);
    json(res, 200, { ok: true, data: normalizeAssetPublicUrl(updated, deps.config.publicBaseUrl) });
  });

  router.add("DELETE", "/api/v1/assets/:id", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const asset = await deps.store.getAsset(req.params.id);
    if (!asset) throw new HttpError(404, "asset_not_found", "素材不存在。");
    if (!asset.is_public && asset.user_id !== user.id) throw new HttpError(403, "asset_forbidden", "无权删除该素材。");
    if (asset.is_public) throw new HttpError(403, "asset_public_readonly", "系统素材不允许删除。");
    await deps.store.deleteAsset(asset.id);
    json(res, 200, { ok: true, data: { id: asset.id } });
  });

  router.add("POST", "/api/v1/tasks", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const body = await readJsonBody<{
      source_url?: unknown;
      rewritten_text?: unknown;
      mode?: unknown;
      voice_asset_id?: unknown;
      voice_clone_asset_id?: unknown;
      avatar_asset_id?: unknown;
      tts_config?: unknown;
      avatar_config?: unknown;
      aspect_ratio?: unknown;
      subtitles_enabled?: unknown;
      subtitle_style?: unknown;
      subtitle_source?: unknown;
      estimated_seconds?: unknown;
    }>(req);
    if (typeof body.rewritten_text !== "string") {
      throw new HttpError(400, "rewritten_text_required", "rewritten_text 必须是字符串。");
    }
    if (!isRenderMode(body.mode)) {
      throw new HttpError(400, "invalid_mode", "mode 必须是 faceless、avatar 或 remix。");
    }
    const result = await deps.taskService.createTask({
      userId: user.id,
      rewrittenText: body.rewritten_text,
      mode: body.mode,
      sourceUrl: typeof body.source_url === "string" ? body.source_url : undefined,
      voiceAssetId: typeof body.voice_asset_id === "string" ? body.voice_asset_id : undefined,
      voiceCloneAssetId: typeof body.voice_clone_asset_id === "string" ? body.voice_clone_asset_id : undefined,
      avatarAssetId: typeof body.avatar_asset_id === "string" ? body.avatar_asset_id : undefined,
      ttsConfig: normalizeTtsConfig(body.tts_config),
      avatarConfig: normalizeAvatarConfig(body.avatar_config),
      aspectRatio: typeof body.aspect_ratio === "string" ? body.aspect_ratio : undefined,
      subtitlesEnabled: typeof body.subtitles_enabled === "boolean" ? body.subtitles_enabled : undefined,
      subtitleStyle: typeof body.subtitle_style === "string" ? body.subtitle_style : undefined,
      subtitleSource: body.subtitle_source === "uploaded_audio" ? "uploaded_audio" : "script",
      estimatedSeconds: typeof body.estimated_seconds === "number" ? body.estimated_seconds : undefined
    });
    json(res, 202, { ok: true, data: result });
  });

  router.add("POST", "/api/v1/tasks/preflight", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const body = await readJsonBody<{
      mode?: unknown;
      voice_asset_id?: unknown;
      voice_clone_asset_id?: unknown;
      avatar_asset_id?: unknown;
      tts_config?: unknown;
      avatar_config?: unknown;
      estimated_seconds?: unknown;
    }>(req);
    if (!isRenderMode(body.mode)) {
      throw new HttpError(400, "invalid_mode", "mode 必须是 faceless、avatar 或 remix。");
    }
    const result = await buildTaskPreflight({
      userId: user.id,
      mode: body.mode,
      voiceAssetId: typeof body.voice_asset_id === "string" ? body.voice_asset_id : undefined,
      voiceCloneAssetId: typeof body.voice_clone_asset_id === "string" ? body.voice_clone_asset_id : undefined,
      avatarAssetId: typeof body.avatar_asset_id === "string" ? body.avatar_asset_id : undefined,
      ttsConfig: normalizeTtsConfig(body.tts_config),
      avatarConfig: normalizeAvatarConfig(body.avatar_config),
      estimatedSeconds: typeof body.estimated_seconds === "number" ? body.estimated_seconds : undefined,
      config: deps.config,
      store: deps.store
    });
    json(res, 200, { ok: true, data: result });
  });

  router.add("GET", "/api/v1/tasks/:id", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const taskId = req.params.id;
    const task = await deps.store.getTask(taskId);
    if (!task) throw new HttpError(404, "task_not_found", "任务不存在。");
    if (task.user_id !== user.id) throw new HttpError(403, "task_forbidden", "无权访问该任务。");
    const events = await deps.store.listTaskEvents(taskId);
    json(res, 200, { ok: true, data: { task: redactTaskSecrets(task), events } });
  });

  router.add("GET", "/api/v1/tasks", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const tasks = await deps.store.listTasks();
    const userTasks = tasks
      .filter((task) => task.user_id === user.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const records = await Promise.all(userTasks.map(async (task) => {
      const [project, events] = await Promise.all([
        deps.store.getProject(task.project_id),
        deps.store.listTaskEvents(task.id)
      ]);
      return {
        ...redactTaskSecrets(task),
        project,
        events,
        latest_event: events[events.length - 1]
      };
    }));
    json(res, 200, { ok: true, data: records });
  });

  router.add("GET", "/api/v1/tasks/:id/stream", async (req, res) => {
    const user = await deps.userService.requireUser(req.headersObject);
    const taskId = req.params.id;
    const task = await deps.store.getTask(taskId);
    if (!task) throw new HttpError(404, "task_not_found", "任务不存在。");
    if (task.user_id !== user.id) throw new HttpError(403, "task_forbidden", "无权访问该任务。");
    openTaskStream(res);
    writeSse(res, "connected", { task_id: taskId });

    const history = await deps.store.listTaskEvents(taskId);
    for (const event of history) {
      writeSse(res, event.state, event);
    }
    if (task.state === "completed_url" || task.state === "failed") {
      res.end();
      return;
    }

    const unsubscribe = deps.eventBus.subscribe(taskId, (event) => {
      writeSse(res, event.state, event);
      if (event.state === "completed_url" || event.state === "failed") {
        res.end();
      }
    });

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) writeSse(res, "heartbeat", { at: new Date().toISOString() });
    }, 15000);

    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  return router;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeTtsConfig(value: unknown): { baseUrl?: string; apiKey?: string; model?: string; voice?: string } | undefined {
  if (!isRecord(value)) return undefined;
  return {
    baseUrl: typeof value.base_url === "string" ? value.base_url : undefined,
    apiKey: typeof value.api_key === "string" ? value.api_key : undefined,
    model: typeof value.model === "string" ? value.model : undefined,
    voice: typeof value.voice === "string" ? value.voice : undefined
  };
}

function normalizeAvatarConfig(value: unknown): { provider?: string; endpoint?: string; apiKey?: string; model?: string } | undefined {
  if (!isRecord(value)) return undefined;
  return {
    provider: typeof value.provider === "string" ? value.provider : undefined,
    endpoint: typeof value.endpoint === "string" ? value.endpoint : undefined,
    apiKey: typeof value.api_key === "string" ? value.api_key : undefined,
    model: typeof value.model === "string" ? value.model : undefined
  };
}

function isRenderMode(value: unknown): value is "faceless" | "avatar" | "remix" {
  return value === "faceless" || value === "avatar" || value === "remix";
}

function normalizeAssetPublicUrl<T extends { file_url: string }>(asset: T, publicBaseUrl: string): T {
  let parsed: URL;
  try {
    parsed = new URL(asset.file_url);
  } catch {
    return asset;
  }
  if (!/^\/static\/(audio|video|image)\/[^/\\]+$/u.test(parsed.pathname)) return asset;
  return {
    ...asset,
    file_url: `${publicBaseUrl.replace(/\/+$/u, "")}${parsed.pathname}`
  };
}

async function buildTaskPreflight(input: {
  userId: string;
  mode: "faceless" | "avatar" | "remix";
  voiceAssetId?: string;
  voiceCloneAssetId?: string;
  avatarAssetId?: string;
  ttsConfig?: { baseUrl?: string; apiKey?: string; model?: string; voice?: string };
  avatarConfig?: { provider?: string; endpoint?: string; apiKey?: string; model?: string };
  estimatedSeconds?: number;
  config: AppConfig;
  store: AppStore;
}): Promise<{ ok: boolean; checks: Array<{ id: string; label: string; status: "pass" | "warning" | "fail"; message: string }> }> {
  const checks: Array<{ id: string; label: string; status: "pass" | "warning" | "fail"; message: string }> = [];
  const add = (id: string, label: string, status: "pass" | "warning" | "fail", message: string) => checks.push({ id, label, status, message });

  const voiceAsset = input.voiceAssetId ? await input.store.getAsset(input.voiceAssetId) : undefined;
  const voiceCloneAsset = input.voiceCloneAssetId ? await input.store.getAsset(input.voiceCloneAssetId) : undefined;
  const avatarAsset = input.avatarAssetId ? await input.store.getAsset(input.avatarAssetId) : await resolveDefaultAvatarForPreflight(input.store, input.userId, input.mode);

  if (input.mode === "avatar" && isSyncAvatarRenderer(input.config, input.avatarConfig) && typeof input.estimatedSeconds === "number" && input.estimatedSeconds > 20) {
    add("sync_duration_limit", "对口型时长提醒", "warning", `当前 Sync 对口型套餐只适合 20 秒以内音频。本次预计 ${input.estimatedSeconds} 秒，系统会优先生成前 20 秒左右的 demo 成片。`);
  }
  if (input.mode === "avatar" && isAliyunS2vAvatarRenderer(input.config, input.avatarConfig) && typeof input.estimatedSeconds === "number" && input.estimatedSeconds > 20) {
    add("aliyun_s2v_duration_limit", "阿里首帧数字人时长提醒", "warning", `阿里首帧数字人当前按 20 秒内音频更稳。本次预计 ${input.estimatedSeconds} 秒，系统会自动截取前 20 秒左右先生成 demo 成片。它不是逐帧精准 lip-sync，口型真实感会弱于 Sync/Vidu/Magic Hour。`);
  }

  if (input.mode === "avatar" && isAliyunVideoRetalkAvatarRenderer(input.config, input.avatarConfig)) {
    add("aliyun_videoretalk_ready", "阿里 VideoRetalk", "pass", "将使用原视频 URL + 口播音频 URL 生成对口型视频，不会截首帧重画。");
  }

  if (input.voiceAssetId) {
    if (!voiceAsset) add("voice_asset", "口播音频素材", "fail", "选择的音频素材不存在，请重新选择。");
    else if (voiceAsset.type !== "voice_model") add("voice_asset", "口播音频素材", "fail", "选择的素材不是音频类型。");
    else if (!voiceAsset.is_public && voiceAsset.user_id !== input.userId) add("voice_asset", "口播音频素材", "fail", "你无权使用这段音频素材。");
    else if (voiceAsset.status !== "verified") add("voice_asset", "口播音频素材", "fail", "音频素材还不是 Ready 状态。");
    else add("voice_asset", "口播音频素材", "pass", "音频素材可用。");
  } else {
    const runtimeTtsComplete = Boolean(input.ttsConfig?.baseUrl && input.ttsConfig?.apiKey && input.ttsConfig?.model && input.ttsConfig?.voice);
    const serverTtsComplete = Boolean(input.config.systemTtsEnabled && input.config.openAiTtsApiKey && input.config.openAiTtsBaseUrl);
    const runtimeMiniMax = runtimeTtsComplete && isMiniMaxTts(input.ttsConfig);
    const serverMiniMax = serverTtsComplete && isMiniMaxTts({ baseUrl: input.config.openAiTtsBaseUrl, model: input.config.openAiTtsModel });
    if (input.voiceCloneAssetId) {
      if (!voiceCloneAsset) add("voice_clone_asset", "声音克隆参考音频", "fail", "选择的参考音频不存在，请重新选择。");
      else if (voiceCloneAsset.type !== "voice_model") add("voice_clone_asset", "声音克隆参考音频", "fail", "参考素材必须是音频。");
      else if (!voiceCloneAsset.is_public && voiceCloneAsset.user_id !== input.userId) add("voice_clone_asset", "声音克隆参考音频", "fail", "你无权使用这段参考音频。");
      else if (voiceCloneAsset.status !== "verified") add("voice_clone_asset", "声音克隆参考音频", "fail", "参考音频还不是 Ready 状态。");
      else add("voice_clone_asset", "声音克隆参考音频", "pass", "将用这段音频克隆声音，并按当前文案重新合成口播。");
      if (!runtimeMiniMax && !serverMiniMax) {
        add("voice_clone_tts", "声音克隆模型", "fail", "声音克隆当前只支持 MiniMax Speech。请在模型控制台把系统配音切换到 MiniMax，并填写 API Key。");
      }
    }
    if (runtimeTtsComplete) add("tts_config", "系统配音配置", "pass", "将使用模型控制台里的 TTS 配置合成音频。");
    else if (serverTtsComplete) add("tts_config", "系统配音配置", "pass", `将使用服务端 TTS：${input.config.openAiTtsModel}。`);
    else add("tts_config", "默认口播配置", "fail", "默认配音模型不可用。请配置 OPENAI_TTS_*，或选择一段已上传音频来替换默认配音。");
  }

  if (voiceAsset?.file_url) {
    await addPublicUrlCheck(checks, "voice_public_url", "音频公网访问", currentPublicStaticUrl(voiceAsset.file_url, input.config.publicBaseUrl), "口播音频");
  } else if (!input.voiceAssetId) {
    addPublicBaseUrlCheck(checks, "tts_public_base_url", "TTS 输出公网地址", input.config.publicBaseUrl, "系统生成音频");
  }

  if (input.mode === "avatar" || input.mode === "remix") {
    if (!input.avatarAssetId) {
      if (input.mode === "remix") {
        add("avatar_asset", "视频素材", "fail", "现有视频配音必须选择一个 Ready 的视频素材。");
      } else if (avatarAsset) {
        add("avatar_asset", "系统数字人", "pass", `未选择用户视频，将自动使用系统数字人模板：${avatarAsset.file_name || avatarAsset.id}。`);
        await addPublicUrlCheck(checks, "avatar_public_url", "视频公网访问", currentPublicStaticUrl(avatarAsset.file_url, input.config.publicBaseUrl), "系统数字人视频");
      } else {
        add("avatar_asset", "系统数字人", "fail", "当前没有可用的系统数字人模板。请先在素材库收藏一个视频，或联系管理员配置公共数字人素材。");
      }
    } else if (!avatarAsset) {
      add("avatar_asset", "视频素材", "fail", "选择的视频素材不存在，请重新选择。");
    } else if (avatarAsset.type !== "video_avatar") {
      add("avatar_asset", "视频素材", "fail", "选择的素材不是视频类型。");
    } else if (!avatarAsset.is_public && avatarAsset.user_id !== input.userId) {
      add("avatar_asset", "视频素材", "fail", "你无权使用这段视频素材。");
    } else if (avatarAsset.status !== "verified") {
      add("avatar_asset", "视频素材", "fail", "视频素材还不是 Ready 状态。");
    } else {
      add("avatar_asset", "视频素材", "pass", "视频素材可用。");
      if (input.mode === "avatar") await addPublicUrlCheck(checks, "avatar_public_url", "视频公网访问", currentPublicStaticUrl(avatarAsset.file_url, input.config.publicBaseUrl), "数字人视频");
    }

    if (input.mode === "avatar") {
      const runtimeAvatarComplete = Boolean(input.avatarConfig?.endpoint && input.avatarConfig?.apiKey && input.avatarConfig?.model);
      const serverAvatarComplete = isServerAvatarRenderConfigured(input.config);
      if (runtimeAvatarComplete) add("avatar_model", "对口型模型配置", "pass", `将使用模型控制台里的 ${input.avatarConfig?.provider || "sync"} 配置。`);
      else if (serverAvatarComplete) add("avatar_model", "对口型模型配置", "pass", `将使用服务端视频生成模型：${input.config.avatarRenderModel}。`);
      else add("avatar_model", "对口型模型配置", "fail", "数字人口播需要配置视频生成/对口型模型。请在模型控制台填写 Sync 或配置 AVATAR_RENDER_*。");
    } else {
      add("render_mode", "现有视频配音", "pass", "将使用已上传视频作为画面，本地合成口播音频，不调用 Sync 对口型模型。");
    }
  } else {
    add("render_mode", "视频模式", "warning", "无脸模式不会调用对口型模型，当前后端会生成任务清单文件；生产环境建议接入真实无脸视频渲染器。");
  }

  return { ok: !checks.some((check) => check.status === "fail"), checks };
}

function addPublicBaseUrlCheck(checks: Array<{ id: string; label: string; status: "pass" | "warning" | "fail"; message: string }>, id: string, label: string, url: string, assetLabel: string): void {
  if (/^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/iu.test(url)) {
    checks.push({
      id,
      label,
      status: "fail",
      message: `${assetLabel}会输出到 localhost，Sync 云端无法访问。请用 ngrok/cloudflared 暴露 8080，并把 PUBLIC_BASE_URL 设置为公网 HTTPS 地址。`
    });
    return;
  }
  if (!/^https?:\/\//iu.test(url)) {
    checks.push({ id, label, status: "fail", message: `${assetLabel}输出地址不是 HTTP/HTTPS URL。` });
    return;
  }
  if (!/^https:\/\//iu.test(url)) {
    checks.push({ id, label, status: "warning", message: `${assetLabel}输出地址是 HTTP。部分第三方平台可能要求 HTTPS，建议使用公网 HTTPS 地址。` });
    return;
  }
  checks.push({ id, label, status: "pass", message: `${assetLabel}会输出到当前公网 HTTPS 地址。` });
}

async function addPublicUrlCheck(checks: Array<{ id: string; label: string; status: "pass" | "warning" | "fail"; message: string }>, id: string, label: string, url: string, assetLabel: string): Promise<void> {
  if (/^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/iu.test(url)) {
    checks.push({
      id,
      label,
      status: "fail",
      message: `${assetLabel}地址是 localhost，Sync 云端无法访问。请用 ngrok/cloudflared 暴露 8080，并把 PUBLIC_BASE_URL 设置为公网 HTTPS 地址后重新上传素材。`
    });
    return;
  }
  if (!/^https?:\/\//iu.test(url)) {
    checks.push({ id, label, status: "fail", message: `${assetLabel}地址不是 HTTP/HTTPS URL。` });
    return;
  }
  if (!/^https:\/\//iu.test(url)) {
    checks.push({ id, label, status: "warning", message: `${assetLabel}地址是 HTTP。部分第三方平台可能要求 HTTPS，建议使用公网 HTTPS 地址。` });
    return;
  }
  const reachable = await checkPublicReachability(url);
  if (!reachable.ok) {
    checks.push({
      id,
      label,
      status: "fail",
      message: `${assetLabel}公网地址当前无法访问：${reachable.message}。请重启 cloudflared/ngrok，更新 PUBLIC_BASE_URL 后重启后端，再重新生成。`
    });
    return;
  }
  checks.push({ id, label, status: "pass", message: `${assetLabel}公网地址可访问。` });
}

function currentPublicStaticUrl(url: string, publicBaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!/^\/static\/(audio|video)\/[^/\\]+$/u.test(parsed.pathname)) return url;
  return `${publicBaseUrl.replace(/\/+$/u, "")}${parsed.pathname}`;
}

async function checkPublicReachability(url: string): Promise<{ ok: boolean; message: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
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

function isServerAvatarRenderConfigured(config: AppConfig): boolean {
  if (!config.avatarRenderEndpoint) return false;
  const provider = (config.avatarRenderProvider || "custom").toLowerCase();
  return provider !== "sync" || Boolean(config.avatarRenderApiKey);
}

function isSyncAvatarRenderer(config: AppConfig, runtime?: { provider?: string; endpoint?: string; apiKey?: string; model?: string }): boolean {
  if (runtime?.endpoint || runtime?.apiKey || runtime?.model) {
    return (runtime.provider || "sync").toLowerCase() === "sync";
  }
  return (config.avatarRenderProvider || "sync").toLowerCase() === "sync";
}

function isAliyunS2vAvatarRenderer(config: AppConfig, runtime?: { provider?: string; endpoint?: string; apiKey?: string; model?: string }): boolean {
  if (runtime?.endpoint || runtime?.apiKey || runtime?.model || runtime?.provider) {
    return ["aliyun-s2v", "wan-s2v"].includes((runtime.provider || "").toLowerCase());
  }
  return ["aliyun-s2v", "wan-s2v"].includes((config.avatarRenderProvider || "").toLowerCase());
}

function isAliyunVideoRetalkAvatarRenderer(config: AppConfig, runtime?: { provider?: string; endpoint?: string; apiKey?: string; model?: string }): boolean {
  if (runtime?.endpoint || runtime?.apiKey || runtime?.model || runtime?.provider) {
    return ["aliyun-videoretalk", "videoretalk"].includes((runtime.provider || "").toLowerCase());
  }
  return ["aliyun-videoretalk", "videoretalk"].includes((config.avatarRenderProvider || "").toLowerCase());
}

async function resolveDefaultAvatarForPreflight(store: AppStore, userId: string, mode: "faceless" | "avatar" | "remix"): Promise<Asset | undefined> {
  if (mode !== "avatar") return undefined;
  const assets = await store.listAssetsForUser(userId);
  const candidates = assets.filter((asset) => asset.type === "video_avatar" && asset.status === "verified");
  return candidates.find((asset) => asset.is_public && asset.is_default)
    || candidates.find((asset) => asset.is_public)
    || candidates.find((asset) => asset.is_default)
    || candidates[0];
}

function isMiniMaxTts(config?: { baseUrl?: string; model?: string }): boolean {
  return Boolean(config && (/minimax/iu.test(config.baseUrl || "") || /^speech-/iu.test(config.model || "")));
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

function storageStatus(config: AppConfig): "persistent" | "ephemeral_warning" {
  if (config.storeDriver === "firestore") return "persistent";
  if (config.nodeEnv === "production") return "ephemeral_warning";
  return "ephemeral_warning";
}

function corsStatus(config: AppConfig): "restricted" | "open_warning" | "missing_warning" {
  if (!config.corsOrigin) return "missing_warning";
  if (config.corsOrigin === "*") return "open_warning";
  return "restricted";
}

function redactTaskSecrets<T extends { tts_config?: unknown; avatar_config?: unknown }>(task: T): T {
  return {
    ...task,
    ...(isRecord(task.tts_config) ? { tts_config: {
      ...task.tts_config,
      api_key: task.tts_config.api_key ? "***masked***" : ""
    } } : {}),
    ...(isRecord(task.avatar_config) ? { avatar_config: {
      ...task.avatar_config,
      api_key: task.avatar_config.api_key ? "***masked***" : ""
    } } : {})
  };
}

function openTaskStream(res: ServerResponse): void {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no"
  });
}

async function serveStaticAsset(req: RouteRequest, res: ServerResponse, dataDir: string, headOnly: boolean): Promise<void> {
  const { kind, file } = req.params;
  if ((kind !== "audio" && kind !== "video" && kind !== "image") || file !== basename(file)) {
    throw new HttpError(400, "invalid_static_path", "静态资源路径非法。");
  }

  const absolutePath = join(dataDir, "public", kind, file);
  const fileStat = await stat(absolutePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") throw new HttpError(404, "static_not_found", "静态资源不存在。");
    throw error;
  });

  const type = contentType(file);
  const baseHeaders = {
    "accept-ranges": "bytes",
    "cache-control": "public, max-age=31536000, immutable",
    "content-type": type,
    "last-modified": fileStat.mtime.toUTCString()
  };
  const rangeHeader = req.headersObject.get("range");
  const range = rangeHeader ? parseRangeHeader(rangeHeader, fileStat.size) : undefined;

  if (range) {
    res.writeHead(206, {
      ...baseHeaders,
      "content-length": range.end - range.start + 1,
      "content-range": `bytes ${range.start}-${range.end}/${fileStat.size}`
    });
    if (headOnly) {
      res.end();
      return;
    }
    createReadStream(absolutePath, { start: range.start, end: range.end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    ...baseHeaders,
    "content-length": fileStat.size
  });
  if (headOnly) {
    res.end();
    return;
  }
  createReadStream(absolutePath).pipe(res);
}

function parseRangeHeader(value: string, size: number): { start: number; end: number } | undefined {
  const match = value.match(/^bytes=(\d*)-(\d*)$/u);
  if (!match) return undefined;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return undefined;

  let start: number;
  let end: number;
  if (!rawStart) {
    const suffixLength = Number(rawEnd);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return undefined;
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : size - 1;
  }

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) {
    return undefined;
  }
  return { start, end: Math.min(end, size - 1) };
}

function contentType(file: string): string {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".svg")) return "image/svg+xml";
  if (file.endsWith(".ico")) return "image/x-icon";
  if (file.endsWith(".mp3")) return "audio/mpeg";
  if (file.endsWith(".wav")) return "audio/wav";
  if (file.endsWith(".m4a")) return "audio/mp4";
  if (file.endsWith(".mp4")) return "video/mp4";
  if (file.endsWith(".mov")) return "video/quicktime";
  if (file.endsWith(".webm")) return "video/webm";
  if (file.endsWith(".jpg") || file.endsWith(".jpeg")) return "image/jpeg";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".webp")) return "image/webp";
  if (file.endsWith(".json")) return "application/json; charset=utf-8";
  return "application/octet-stream";
}

async function serveFrontendFile(relativePath: string, res: ServerResponse, headOnly: boolean): Promise<void> {
  const cleanPath = normalize(relativePath).replace(/^(\.\.[/\\])+/, "");
  if (cleanPath.includes("..") || cleanPath.startsWith("/") || cleanPath.startsWith("\\")) {
    throw new HttpError(400, "invalid_frontend_path", "前端资源路径非法。");
  }
  const absolutePath = join(process.cwd(), "dist", "public", cleanPath);
  const fileStat = await stat(absolutePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") throw new HttpError(404, "frontend_not_found", "前端页面尚未构建，请先运行 npm run build:frontend。");
    throw error;
  });
  if (!fileStat.isFile()) throw new HttpError(404, "frontend_not_found", "前端资源不存在。");

  res.writeHead(200, {
    "cache-control": extname(cleanPath) === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
    "content-length": fileStat.size,
    "content-type": contentType(cleanPath)
  });
  if (headOnly) {
    res.end();
    return;
  }
  createReadStream(absolutePath).pipe(res);
}

function decodeDataUrl(dataUrl: string, expectedMime: string): Buffer {
  const match = dataUrl.match(/^data:([^;,]+);base64,(.+)$/u);
  if (!match) throw new HttpError(400, "invalid_data_url", "Data URL 必须使用 base64 编码。");
  const [, mime, encoded] = match;
  if (mime !== expectedMime) throw new HttpError(422, "mime_type_mismatch", "Data URL 的 MIME 类型与请求不一致。");
  return Buffer.from(encoded, "base64");
}

function extensionFromMime(mimeType: string, fileName: string): string {
  const cleanName = basename(fileName).toLowerCase();
  const nameExt = cleanName.includes(".") ? cleanName.split(".").pop() : "";
  const allowed = new Set(["mp3", "wav", "m4a", "mp4", "mov", "webm"]);
  if (nameExt && allowed.has(nameExt)) return nameExt;
  if (mimeType === "audio/mpeg") return "mp3";
  if (mimeType === "audio/wav" || mimeType === "audio/x-wav") return "wav";
  if (mimeType === "audio/mp4") return "m4a";
  if (mimeType === "video/mp4") return "mp4";
  if (mimeType === "video/quicktime") return "mov";
  if (mimeType === "video/webm") return "webm";
  throw new HttpError(422, "unsupported_asset_format", "仅支持 mp3、wav、m4a、mp4、mov、webm 测试素材。");
}
