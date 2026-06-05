import { forwardRef, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { FieldSelect, SkeletonResult } from "../components/Common.jsx";
import { categoryOptions, goalOptions, roleOptions, scriptDurationOptions, scriptModeOptions } from "../lib/constants.js";
import { createRenderTask, getCapabilities, getRenderTask, listAssets, openTaskStream, preflightRenderTask, registerAsset, rewriteScript } from "../lib/api.js";
import { createComplianceAdvice, scanScriptCompliance } from "../lib/compliance.js";
import { modelConsoleTabForDiagnosis, resolveTaskDiagnosis } from "../lib/taskDiagnosis.js";
import { countSpokenChars } from "../lib/speechMetrics.js";

const LazyVideoConfigModal = lazy(() => import("../components/VideoConfigModalLazy.jsx").then((module) => ({ default: module.VideoConfigModalLazy })));
const LazyRenderProgress = lazy(() => import("../components/RenderProgressLazy.jsx").then((module) => ({ default: module.RenderProgressLazy })));

export function RewriteWorkbench({ state, appConfig }) {
  const activeRole = useMemo(() => roleOptions.find((role) => role.label === state.selectedRole) || roleOptions[0], [state.selectedRole]);
  const activeCategory = useMemo(() => findOption(categoryOptions, state.productType), [state.productType]);
  const activeGoal = useMemo(() => findOption(goalOptions, state.conversionGoal), [state.conversionGoal]);
  const activeMode = useMemo(() => findOption(scriptModeOptions, state.scriptMode), [state.scriptMode]);
  const activeDuration = useMemo(() => findOption(scriptDurationOptions, state.scriptDuration), [state.scriptDuration]);
  const inputText = state.scriptText.trim();
  const canSubmit = inputText.length > 0 && !state.isLoading;
  const [videoConfigOpen, setVideoConfigOpen] = useState(false);
  const [variants, setVariants] = useState([]);
  const [variantRecordId, setVariantRecordId] = useState("");
  const [isVariantLoading, setIsVariantLoading] = useState(false);
  const [isBatchLoading, setIsBatchLoading] = useState(false);
  const [capabilities, setCapabilities] = useState(null);
  const [isLoadingCapabilities, setIsLoadingCapabilities] = useState(false);
  const resultPanelRef = useRef(null);
  const ttsReadiness = useMemo(() => resolveTtsReadiness(state.ttsConfig, capabilities, isLoadingCapabilities), [state.ttsConfig, capabilities, isLoadingCapabilities]);
  const avatarReadiness = useMemo(() => resolveAvatarReadiness(state.avatarConfig, capabilities, isLoadingCapabilities), [state.avatarConfig, capabilities, isLoadingCapabilities]);
  const handleProductTypeChange = (value) => {
    state.setProductType(value);
    const recommendedRole = recommendRoleForCategory(value);
    if (recommendedRole) state.setSelectedRole(recommendedRole);
  };
  const handleConversionGoalChange = (value) => {
    state.setConversionGoal(value);
    const recommendedRole = recommendRoleForGoal(value) || recommendRoleForCategory(state.productType);
    if (recommendedRole) state.setSelectedRole(recommendedRole);
  };

  useEffect(() => {
    if (!state.videoConfigRequest?.id) return;
    if (!state.result?.trim()) return;
    setVideoConfigOpen(true);
  }, [state.videoConfigRequest?.id, state.result]);

  useEffect(() => {
    if (!state.result?.trim() || state.isLoading) return;
    const timer = window.setTimeout(() => {
      resultPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [state.result, state.isLoading]);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingCapabilities(true);
    getCapabilities({ apiBaseUrl: appConfig.apiBaseUrl })
      .then((value) => {
        if (!cancelled) setCapabilities(value);
      })
      .catch(() => {
        if (!cancelled) setCapabilities(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCapabilities(false);
      });
    return () => {
      cancelled = true;
    };
  }, [appConfig.apiBaseUrl]);

  const syncRenderTask = async (taskId) => {
    try {
      const snapshot = await getRenderTask({ apiBaseUrl: appConfig.apiBaseUrl, userId: appConfig.userId, taskId });
      const task = snapshot.task;
      if (!task) return;
      state.setRenderTask?.((current) => ({
        ...current,
        status: task.state === "completed_url" ? "completed" : task.state === "failed" ? "failed" : current.status,
        audioUrl: task.audio_url || current.audioUrl,
        videoUrl: task.video_url || current.videoUrl,
        error: task.error_log || current.error,
        diagnosis: task.error_diagnosis || current.diagnosis,
        events: Array.isArray(snapshot.events) && snapshot.events.length
          ? snapshot.events.map((event) => ({ event: event.state, message: event.message }))
          : current.events
      }));
    } catch {
      // SSE is the primary path; this is a final-state safety net.
    }
  };

  const handleTextChange = (event) => {
    state.setScriptText(event.target.value.slice(0, 2000));
    if (event.target.value.trim()) state.setInputError("");
  };

  const runRewrite = async ({ durationValue = activeDuration.value, successMessage = "口播稿已生成，可以继续微调或生成视频。" } = {}) => {
    if (!inputText) {
      state.setInputError(activeMode.value === "generate" ? "请输入商品信息、卖点或创作提示" : "请输入需要改写的原始口播文案");
      state.showToast(activeMode.value === "generate" ? "先写一句商品需求，再生成口播稿。" : "先粘贴一段原始口播稿，再开始洗稿。", "error");
      return false;
    }

    state.setIsLoading(true);
    state.setInputError("");
    state.setResult("");
    state.setCopied(false);

    try {
      const [rewrittenText] = await Promise.all([
        rewriteScript({
          apiBaseUrl: appConfig.apiBaseUrl,
          userId: appConfig.userId,
          scriptText: inputText,
          scriptMode: activeMode.value,
          durationPrompt: createDurationPrompt(durationValue),
          selectedRole: state.selectedRole,
          rolePrompt: activeRole.prompt,
          productType: activeCategory.value,
          productPrompt: activeCategory.prompt,
          conversionGoal: activeGoal.value,
          goalPrompt: activeGoal.prompt,
          modelConfig: state.modelConfig,
          brandProfile: state.brandProfile
        }),
        new Promise((resolve) => setTimeout(resolve, 500))
      ]);

      state.setResult(rewrittenText);
      state.addHistoryRecord?.({
        id: `rewrite-${Date.now()}`,
        title: createHistoryTitle(inputText, activeCategory.label),
        status: "已完成",
        role: activeRole.label,
        category: activeCategory.label,
        goal: activeGoal.label,
        mode: activeMode.label,
        duration: findOption(scriptDurationOptions, durationValue).label,
        model: state.modelConfig?.label || "服务端模型",
        originalText: inputText,
        content: rewrittenText,
        createdAt: new Date().toISOString()
      });
      state.showToast(successMessage, "success");
      return true;
    } catch (error) {
      state.showToast(error instanceof Error ? error.message : "脚本生成失败，请稍后重试。", "error");
      return false;
    } finally {
      state.setIsLoading(false);
    }
  };

  const handleRewrite = () => runRewrite();

  const handleUseShortScript = async () => {
    state.setScriptDuration?.("15s");
    setVideoConfigOpen(false);
    await runRewrite({
      durationValue: "15s",
      successMessage: "已重新生成 15 秒短稿，更适合当前 demo 对口型模型。"
    });
  };

  const handleGenerateVariants = async () => {
    if (!inputText) {
      state.setInputError(activeMode.value === "generate" ? "请输入商品信息、卖点或创作提示" : "请输入需要改写的原始口播文案");
      state.showToast("先补充输入内容，再生成多版本脚本。", "error");
      return;
    }
    setIsVariantLoading(true);
    setVariants([]);
    try {
      const profiles = variantProfiles();
      const outputs = await Promise.all(profiles.map(async (profile) => {
        const text = await rewriteScript({
          apiBaseUrl: appConfig.apiBaseUrl,
          userId: appConfig.userId,
          scriptText: inputText,
          scriptMode: activeMode.value,
          durationPrompt: `${createDurationPrompt(activeDuration.value)}\n本版本额外策略：${profile.prompt}`,
          selectedRole: profile.roleLabel,
          rolePrompt: profile.systemPrompt,
          productType: activeCategory.value,
          productPrompt: activeCategory.prompt,
          conversionGoal: profile.goalLabel,
          goalPrompt: profile.goalPrompt,
          modelConfig: state.modelConfig,
          brandProfile: state.brandProfile
        });
        return { ...profile, text, verdict: "untagged", note: "" };
      }));
      const recordId = `rewrite-variants-${Date.now()}`;
      setVariants(outputs);
      setVariantRecordId(recordId);
      state.setResult(outputs[0]?.text || "");
      state.addHistoryRecord?.({
        id: recordId,
        title: `${activeCategory.label} · 多版本测试`,
        status: "已完成",
        role: "多版本生成",
        category: activeCategory.label,
        goal: "A/B 测试",
        mode: activeMode.label,
        duration: activeDuration.label,
        model: state.modelConfig?.label || "服务端模型",
        originalText: inputText,
        content: outputs.map((item) => `【${item.title}】\n${item.text}`).join("\n\n"),
        variants: outputs,
        createdAt: new Date().toISOString()
      });
      state.showToast(`已生成 ${outputs.length} 个测试版本，默认选中强钩子版。`, "success");
    } catch (error) {
      state.showToast(error instanceof Error ? error.message : "多版本生成失败，请稍后重试。", "error");
    } finally {
      setIsVariantLoading(false);
    }
  };

  const handleGenerateBatchScripts = async () => {
    const items = parseBatchInputs(inputText);
    if (items.length < 2) {
      state.showToast("请按行输入 2-5 条商品卖点、不同开头或不同商品，再使用批量生成。", "error");
      return;
    }
    setIsBatchLoading(true);
    setVariants([]);
    try {
      const outputs = await Promise.all(items.map(async (item, index) => {
        const text = await rewriteScript({
          apiBaseUrl: appConfig.apiBaseUrl,
          userId: appConfig.userId,
          scriptText: item,
          scriptMode: activeMode.value,
          durationPrompt: `${createDurationPrompt(activeDuration.value)}\n批量生成要求：这是第 ${index + 1} 条素材，请只围绕这条输入生成一条可直接口播的电商短视频脚本，不要引用其他批次内容。`,
          selectedRole: state.selectedRole,
          rolePrompt: activeRole.prompt,
          productType: activeCategory.value,
          productPrompt: activeCategory.prompt,
          conversionGoal: activeGoal.value,
          goalPrompt: activeGoal.prompt,
          modelConfig: state.modelConfig,
          brandProfile: state.brandProfile
        });
        return {
          id: `batch-${Date.now()}-${index}`,
          title: `批量 ${index + 1}`,
          icon: "dynamic_feed",
          prompt: item,
          roleLabel: activeRole.label,
          goalLabel: activeGoal.label,
          goalPrompt: activeGoal.prompt,
          systemPrompt: activeRole.prompt,
          text,
          verdict: "untagged",
          note: ""
        };
      }));
      const recordId = `rewrite-batch-${Date.now()}`;
      setVariants(outputs);
      setVariantRecordId(recordId);
      state.setResult(outputs[0]?.text || "");
      state.addHistoryRecord?.({
        id: recordId,
        title: `${activeCategory.label} · 批量脚本 ${outputs.length} 条`,
        status: "已完成",
        role: "批量生成",
        category: activeCategory.label,
        goal: activeGoal.label,
        mode: activeMode.label,
        duration: activeDuration.label,
        model: state.modelConfig?.label || "服务端模型",
        originalText: inputText,
        content: outputs.map((item) => `【${item.title}】\n输入：${item.prompt}\n${item.text}`).join("\n\n"),
        variants: outputs,
        createdAt: new Date().toISOString()
      });
      state.showToast(`已生成 ${outputs.length} 条批量脚本，默认选中第 1 条。`, "success");
    } catch (error) {
      state.showToast(error instanceof Error ? error.message : "批量脚本生成失败，请稍后重试。", "error");
    } finally {
      setIsBatchLoading(false);
    }
  };

  const selectVariant = (variant) => {
    state.setResult(variant.text);
    state.showToast(`已切换为${variant.title}。`, "success");
  };

  const updateVariant = (variantId, patch) => {
    setVariants((current) => {
      const next = current.map((variant) => variant.id === variantId ? { ...variant, ...patch } : variant);
      if (variantRecordId) {
        state.updateHistoryRecord?.(variantRecordId, {
          variants: next,
          content: next.map((item) => `【${item.title}｜${variantVerdictLabel(item.verdict)}】${item.note ? `\n备注：${item.note}` : ""}\n${item.text}`).join("\n\n")
        });
      }
      return next;
    });
  };

  const startVariantVideo = (variant) => {
    const text = variant?.text || "";
    if (!text.trim()) {
      state.showToast("这条脚本没有可生成视频的内容。", "error");
      return;
    }
    state.setResult(text);
    state.setRetryVideoConfig?.(null);
    state.setRenderTask?.({ status: "idle", events: [], audioUrl: "", videoUrl: "", error: "", diagnosis: null });
    setVideoConfigOpen(true);
    state.showToast(`已载入${variant?.title || "选中脚本"}，请确认素材和算力后生成视频。`, "success");
  };

  const handleCopy = async () => {
    if (!state.result) return;
    try {
      await navigator.clipboard.writeText(state.result);
      state.setCopied(true);
      state.showToast("已复制到剪贴板。", "success");
      setTimeout(() => state.setCopied(false), 1800);
    } catch {
      state.showToast("复制失败，请手动选择文本复制。", "error");
    }
  };

  const handleOpenVideoConfig = () => {
    if (!state.result.trim()) {
      state.showToast("先生成口播文案，再创建视频任务。", "error");
      return;
    }
    state.setRetryVideoConfig?.(null);
    setVideoConfigOpen(true);
  };

  const handleOpenRemixConfig = () => {
    if (!state.result.trim()) {
      state.showToast("先生成口播文案，再创建视频任务。", "error");
      return;
    }
    state.setRetryVideoConfig?.({ mode: "remix", aspectRatio: "9:16", subtitlesEnabled: true });
    setVideoConfigOpen(true);
  };

  const handleCreateVideo = async (config) => {
    const selectedMode = config?.mode || "avatar";
    const selectedAvatar = Object.prototype.hasOwnProperty.call(config || {}, "avatarAsset") ? config.avatarAsset : state.assets?.avatar;
    const selectedVoice = Object.prototype.hasOwnProperty.call(config || {}, "voiceAsset") ? config.voiceAsset : state.assets?.voice;
    const selectedVoiceClone = Object.prototype.hasOwnProperty.call(config || {}, "voiceCloneAsset") ? config.voiceCloneAsset : null;
    const runtimeTtsConfig = !selectedVoice?.id && state.ttsConfig && !state.ttsConfig.usesServerConfig
      ? {
          baseUrl: state.ttsConfig.baseUrl,
          apiKey: state.ttsConfig.apiKey,
          model: state.ttsConfig.model,
          voice: state.ttsConfig.voice
        }
      : undefined;
    if (!selectedVoice?.id && !runtimeTtsConfig && config?.systemTtsEnabled === false) {
      state.showToast("当前还没有可用的默认口播模型。请先配置系统 TTS，或选择一段音频来替换默认配音。", "error");
      return;
    }
    if (selectedMode === "remix" && !selectedAvatar?.id) {
      const avatarStatus = selectedAvatar?.status || state.assets?.avatar?.status;
      state.showToast(avatarStatus === "failed" ? "视频素材登记失败，请到素材页重新上传，直到显示 Ready。" : "请先选择视频素材并等待 Ready，再生成口播视频。", "error");
      return;
    }
    if (selectedMode === "avatar" && config?.avatarRendererConfigured === false) {
      state.showToast("请先在模型控制台配置视频生成/对口型模型，再生成数字人口播。", "error");
      return;
    }
    const runtimeAvatarReady = Boolean(state.avatarConfig && !state.avatarConfig.usesServerConfig && state.avatarConfig.endpoint && state.avatarConfig.apiKey && state.avatarConfig.model);
    const runtimeAvatarConfig = selectedMode === "avatar" && runtimeAvatarReady
      ? {
          provider: state.avatarConfig.provider,
          endpoint: state.avatarConfig.endpoint,
          apiKey: state.avatarConfig.apiKey,
          model: state.avatarConfig.model
        }
      : undefined;

    setVideoConfigOpen(false);
    state.setRetryVideoConfig?.(null);
    state.setRenderTask?.({ status: "creating", events: [], audioUrl: "", videoUrl: "", error: "", diagnosis: null });
    try {
      const task = await createRenderTask({
        apiBaseUrl: appConfig.apiBaseUrl,
        userId: appConfig.userId,
        rewrittenText: state.result,
        mode: selectedMode,
        voiceAssetId: selectedVoice?.id,
        voiceCloneAssetId: !selectedVoice?.id ? selectedVoiceClone?.id : undefined,
        avatarAssetId: selectedAvatar?.id,
        ttsConfig: runtimeTtsConfig,
        avatarConfig: runtimeAvatarConfig,
        aspectRatio: config?.aspectRatio,
        subtitlesEnabled: config?.subtitlesEnabled,
        subtitleStyle: config?.subtitleStyle,
        subtitleSource: config?.subtitleSource,
        estimatedSeconds: config?.estimatedSeconds
      });

      state.setRenderTask?.({
        status: "streaming",
        taskId: task.task_id,
        events: [{ event: "pending", message: `任务已创建，冻结 ${task.locked_credits} 点算力。` }],
        audioUrl: "",
        videoUrl: "",
        error: "",
        diagnosis: null
      });
      state.showToast("口播视频任务已提交，正在监听进度。", "success");
      void state.refreshTaskRecords?.();

      const stop = openTaskStream({
        apiBaseUrl: appConfig.apiBaseUrl,
        userId: appConfig.userId,
        taskId: task.task_id,
        onEvent: ({ event, data }) => {
          if (event === "heartbeat" || event === "connected") return;
          state.setRenderTask?.((current) => ({
            ...current,
            status: event === "completed_url" ? "completed" : event === "failed" ? "failed" : "streaming",
            events: [...(current.events || []), { event, message: data?.message || event }],
            audioUrl: data?.data?.audio_url || current.audioUrl,
            videoUrl: data?.data?.video_url || current.videoUrl,
            error: event === "failed" ? data?.message || "视频任务失败。" : current.error,
            diagnosis: event === "failed" ? data?.data?.diagnosis || data?.diagnosis || current.diagnosis : current.diagnosis
          }));
          if (event === "completed_url" || event === "failed") {
            void state.refreshTaskRecords?.();
          }
        },
        onDone: () => {
          void syncRenderTask(task.task_id);
          void state.refreshTaskRecords?.();
        },
        onError: (error) => {
          state.setRenderTask?.((current) => ({ ...current, error: error instanceof Error ? error.message : "任务进度流连接失败。", diagnosis: current.diagnosis || resolveTaskDiagnosis(error instanceof Error ? error.message : "任务进度流连接失败。") }));
          void syncRenderTask(task.task_id);
        }
      });
      state.setRenderTaskStop?.(() => stop);
    } catch (error) {
      const message = error instanceof Error ? error.message : "视频任务创建失败。";
      state.setRenderTask?.({ status: "failed", events: [], audioUrl: "", videoUrl: "", error: message, diagnosis: resolveTaskDiagnosis(message) });
      state.showToast(error instanceof Error ? error.message : "视频任务创建失败。", "error");
    }
  };

  return (
    <div className="h-full min-h-[calc(100vh-7rem)] view-panel">
      <div className="grid h-full gap-4 xl:grid-cols-[minmax(390px,0.9fr)_minmax(560px,1.18fr)_minmax(360px,0.82fr)]">
        <InputColumn
          scriptText={state.scriptText}
          inputError={state.inputError}
          onTextChange={handleTextChange}
          scriptMode={state.scriptMode}
          setScriptMode={state.setScriptMode}
          activeMode={activeMode}
        />
        <StrategyColumn
          activeRole={activeRole}
          activeCategory={activeCategory}
          activeGoal={activeGoal}
          activeDuration={activeDuration}
          selectedRole={state.selectedRole}
          setSelectedRole={state.setSelectedRole}
          productType={state.productType}
          setProductType={handleProductTypeChange}
          conversionGoal={state.conversionGoal}
          setConversionGoal={handleConversionGoalChange}
          scriptDuration={state.scriptDuration}
          setScriptDuration={state.setScriptDuration}
          canSubmit={canSubmit}
          isLoading={state.isLoading}
          activeMode={activeMode}
          onRewrite={handleRewrite}
        />
        <ResultColumn
          ref={resultPanelRef}
          isLoading={state.isLoading}
          result={state.result}
          copied={state.copied}
          activeRole={activeRole}
          activeCategory={activeCategory}
          activeGoal={activeGoal}
          activeMode={activeMode}
          activeDuration={activeDuration}
          handleCopy={handleCopy}
          assets={state.assets}
          setAssets={state.setAssets}
          renderTask={state.renderTask}
          onCreateVideo={handleOpenVideoConfig}
          appConfig={appConfig}
          onNavigateAssets={() => state.onNavigate?.("assets")}
          onNavigate={state.onNavigate}
          onOpenRemixConfig={handleOpenRemixConfig}
          onOpenModelConsole={state.openModelConsole}
          showToast={state.showToast}
          brandProfile={state.brandProfile}
          retryVideoConfig={state.retryVideoConfig}
          videoQueue={state.videoQueue}
          setVideoQueue={state.setVideoQueue}
          firstRunGuide={{
            hasScript: Boolean(state.result?.trim()),
            hasVoice: Boolean(state.assets?.voice?.id),
            hasAvatar: Boolean(state.assets?.avatar?.id),
            ttsReadiness,
            avatarReadiness,
            onGenerateScript: handleRewrite,
            onUploadVideo: () => state.openAssetAction?.("upload_video") || state.onNavigate?.("assets"),
            onUploadAudio: () => state.openAssetAction?.("upload_audio") || state.onNavigate?.("assets"),
            onOpenTtsConfig: () => state.openModelConsole?.("tts"),
            onOpenAvatarConfig: () => state.openModelConsole?.("avatar")
          }}
          variants={variants}
          onSelectVariant={selectVariant}
          onUpdateVariant={updateVariant}
          onStartVariantVideo={startVariantVideo}
        />
      </div>
      {videoConfigOpen && (
        <Suspense fallback={<VideoConfigLoading onClose={() => setVideoConfigOpen(false)} />}>
          <LazyVideoConfigModal
            appConfig={appConfig}
            assets={state.assets}
            avatarConfig={state.avatarConfig}
            ttsConfig={state.ttsConfig}
            initialConfig={state.retryVideoConfig}
            result={state.result}
            onClose={() => setVideoConfigOpen(false)}
            onConfirm={handleCreateVideo}
            onNavigateAssets={() => {
              setVideoConfigOpen(false);
              state.onNavigate?.("assets");
            }}
            onOpenModelConsole={(tab) => {
              setVideoConfigOpen(false);
              state.openModelConsole?.(tab);
            }}
            onUseShortScript={handleUseShortScript}
          />
        </Suspense>
      )}
    </div>
  );
}

function VideoConfigLoading({ onClose }) {
  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/30 px-4 py-6 backdrop-blur-[3px]" onPointerDown={onClose}>
      <div className="w-full max-w-[520px] rounded-3xl border border-border-subtle bg-surface-card p-6 text-center shadow-menu" onPointerDown={(event) => event.stopPropagation()}>
        <span className="material-symbols-outlined animate-spin text-[32px] text-on-surface-variant">sync</span>
        <p className="mt-4 text-base font-semibold text-on-surface">正在打开生成配置</p>
        <p className="mt-2 text-sm leading-6 text-on-surface-variant">稍等一下，正在读取素材选择和生成前体检组件。</p>
      </div>
    </div>
  );
}

function createHistoryTitle(text, category) {
  const compact = text.replace(/\s+/g, " ").trim();
  const title = compact.slice(0, 12);
  return `${category}${title ? ` · ${title}` : ""}`;
}

function createDurationPrompt(value) {
  const map = {
    "15s": "目标时长：约 15 秒。正文控制在 45-70 个实际朗读字符，最多 2 个自然段，只讲一个核心钩子和一个购买理由。字数统计不包含 [break:x] 停顿标记、标点、空格和换行；最多插入 1-2 个 [break]，插入停顿后仍要接近 15 秒，不要写成 30 秒稿。",
    "30s": "目标时长：约 30 秒。正文控制在 100-150 个实际朗读字符，最多 4 个自然段，包含开头钩子、2 个核心卖点、一个使用场景和简短行动提示。字数统计不包含 [break:x] 停顿标记、标点、空格和换行；最多插入 2-4 个 [break]。",
    "45s": "目标时长：约 45 秒。正文控制在 160-230 个实际朗读字符，最多 5 个自然段，适合讲清场景、卖点和购买理由。字数统计不包含 [break:x] 停顿标记、标点、空格和换行；最多插入 3-5 个 [break]。",
    "60s": "目标时长：约 60 秒。正文控制在 230-320 个实际朗读字符，最多 6 个自然段，适合直播讲解或完整测评，但仍需避免重复。字数统计不包含 [break:x] 停顿标记、标点、空格和换行；最多插入 4-7 个 [break]。"
  };
  return map[value] || map["30s"];
}

function variantProfiles() {
  return [
    {
      id: "hook",
      title: "强钩子版",
      icon: "bolt",
      roleLabel: "爆款脚本策划师",
      goalLabel: "提升开头留存",
      goalPrompt: "本版本目标是提升前 3 秒留存，开头必须直接给出痛点、反差或利益点。",
      prompt: "重点优化前 3 秒钩子，使用短句、反差、痛点或即时利益，不要慢热铺垫。",
      systemPrompt: "你是爆款脚本策划师。请把输入内容改成适合短视频投流测试的强钩子口播：前 3 秒必须给出停留理由，中段快速证明商品为什么有用，结尾给自然行动提示。卖点表达必须具体、可信、不夸大；不得编造价格、销量、功效或福利；只输出最终口播稿。"
    },
    {
      id: "trust",
      title: "信任测评版",
      icon: "fact_check",
      roleLabel: "专业测评主播",
      goalLabel: "建立信任背书",
      goalPrompt: "本版本目标是建立可信度，优先讲适合谁、解决什么问题、为什么值得买。",
      prompt: "减少硬广感，加入判断标准、适配人群、场景证据和购买建议。",
      systemPrompt: "你是专业测评主播。请把输入内容改成理性可信的测评型口播：先给购买判断标准，再讲适合人群、场景体验、可验证卖点和购买建议。语气克制清楚，不编造数据、认证、医学功效或竞品贬损；只输出最终口播稿。"
    },
    {
      id: "soft",
      title: "低广告感版",
      icon: "forum",
      roleLabel: "亲和种草顾问",
      goalLabel: "降低广告感",
      goalPrompt: "本版本目标是降低广告感，把硬推改成自然分享和生活化建议。",
      prompt: "语气像朋友分享，减少促销口号，多讲真实场景、使用理由和轻行动提示。",
      systemPrompt: "你是亲和种草顾问。请把输入内容改成自然、生活化、低广告感的种草口播：从生活场景切入，讲清为什么推荐、什么时候用、适合什么人，转化要柔和。不要伪造亲身经历或虚假评价；只输出最终口播稿。"
    },
    {
      id: "close",
      title: "成交收口版",
      icon: "storefront",
      roleLabel: "直播转化话术师",
      goalLabel: "提升下单转化",
      goalPrompt: "本版本目标是提升成交转化，把适合人群、购买理由、犹豫点处理和下单引导讲清楚。",
      prompt: "像懂货主播帮用户做决定，讲清楚适合谁买、为什么买、怎么买，行动提示明确但不虚假催促。",
      systemPrompt: "你是直播转化话术师。请把输入内容改成适合短视频收口和直播间成交的话术：讲清适合人群、购买理由、使用频次、犹豫点处理和下单引导。行动提示明确但不虚假催促，不编造优惠、销量、库存或限时；只输出最终口播稿。"
    }
  ];
}

function variantVerdictLabel(value) {
  const map = {
    ready: "可投放",
    revise: "需修改",
    reject: "废弃",
    untagged: "未标记"
  };
  return map[value] || map.untagged;
}

function findOption(options, value) {
  return options.find((option) => getOptionValue(option) === value || option.label === value) || options[0];
}

function getOptionValue(option) {
  return typeof option === "string" ? option : option.value;
}

function recommendRoleForCategory(category) {
  const map = {
    "服饰穿搭": "亲和种草顾问",
    "美妆护肤": "场景代入编导",
    "食品饮品": "悬疑钩子导演",
    "家居清洁": "爆款脚本策划师",
    "数码家电": "专业测评主播",
    "母婴个护": "专业测评主播",
    "宠物用品": "亲和种草顾问",
    "运动户外": "场景代入编导",
    "课程服务": "专业测评主播",
    "其他品类": "爆款脚本策划师"
  };
  return map[category] || "";
}

function recommendRoleForGoal(goal) {
  const map = {
    "提升开头留存": "悬疑钩子导演",
    "强化卖点表达": "爆款脚本策划师",
    "降低广告感": "亲和种草顾问",
    "提高下单冲动": "直播转化话术师",
    "建立信任背书": "专业测评主播",
    "突出场景痛点": "场景代入编导",
    "适合直播转化": "直播转化话术师",
    "降低违规风险": "专业测评主播"
  };
  return map[goal] || "";
}

function buildFirstRunGuideState({ hasScript, hasVoice, hasAvatar, ttsReadiness, avatarReadiness, onGenerateScript, onUploadVideo, onUploadAudio, onOpenTtsConfig, onOpenAvatarConfig }) {
  const audioReady = ttsReadiness.ready || hasVoice;
  const avatarModelReady = avatarReadiness.ready;
  const steps = [
    {
      id: "script",
      icon: "edit_note",
      title: "生成口播稿",
      text: hasScript ? "脚本已准备好，可以进入素材和成片环节。" : "先输入商品信息或原始文案，生成一条 30 秒口播稿。",
      done: hasScript,
      action: "生成脚本",
      onClick: onGenerateScript,
      disabled: hasScript
    },
    {
      id: "audio",
      icon: "record_voice_over",
      title: "默认配音",
      text: hasVoice ? "已选择上传音频，可替换默认配音。" : ttsReadiness.text,
      done: audioReady,
      pending: ttsReadiness.loading,
      action: audioReady ? "上传替换音频" : "配置配音",
      onClick: audioReady ? onUploadAudio : onOpenTtsConfig
    },
    {
      id: "avatar",
      icon: "person_play",
      title: "视频素材",
      text: hasAvatar ? "数字人口播视频素材已选择，生成前还能继续切换。" : "上传一段正脸清晰的人物视频，用于对口型生成。",
      done: hasAvatar,
      action: "打开素材库",
      onClick: onUploadVideo
    },
    {
      id: "model",
      icon: "sync",
      title: "对口型模型",
      text: avatarReadiness.text,
      done: avatarModelReady,
      pending: avatarReadiness.loading,
      action: "配置模型",
      onClick: onOpenAvatarConfig
    }
  ];
  const completed = steps.filter((step) => step.done).length;
  const nextStep = steps.find((step) => !step.done) || steps[steps.length - 1];
  const allDone = completed === steps.length;
  const gaps = buildFirstRunGaps({ hasScript, audioReady, hasAvatar, avatarModelReady, ttsReadiness, avatarReadiness, onGenerateScript, onUploadVideo, onOpenTtsConfig, onOpenAvatarConfig });
  return { audioReady, avatarModelReady, steps, completed, nextStep, allDone, gaps };
}

function buildFirstRunGaps({ hasScript, audioReady, hasAvatar, avatarModelReady, ttsReadiness, avatarReadiness, onGenerateScript, onUploadVideo, onOpenTtsConfig, onOpenAvatarConfig }) {
  const gaps = [];
  if (!hasScript) {
    gaps.push({
      id: "script",
      icon: "edit_note",
      title: "缺少口播稿",
      text: "先生成或粘贴一条可直接口播的短视频脚本。",
      action: "生成脚本",
      onClick: onGenerateScript
    });
  }
  if (!audioReady) {
    gaps.push({
      id: "audio",
      icon: "record_voice_over",
      title: "缺少默认配音",
      text: ttsReadiness.text || "做视频必须有音频，请配置默认配音或上传音频素材。",
      action: "配置配音",
      onClick: onOpenTtsConfig
    });
  }
  if (!hasAvatar) {
    gaps.push({
      id: "avatar",
      icon: "videocam",
      title: "缺少视频素材",
      text: "上传一段正脸清晰、嘴部无遮挡的人物视频，用于数字人口播。",
      action: "上传视频",
      onClick: onUploadVideo
    });
  }
  if (!avatarModelReady) {
    gaps.push({
      id: "model",
      icon: "sync",
      title: "缺少对口型模型",
      text: avatarReadiness.text || "配置 Sync 或其他视频生成模型，才能生成数字人口播。",
      action: "配置模型",
      onClick: onOpenAvatarConfig
    });
  }
  return gaps;
}

function resolveTtsReadiness(config, capabilities, loading) {
  if (!config?.usesServerConfig && config?.baseUrl && config?.apiKey && config?.model && config?.voice) {
    return { ready: true, loading: false, text: "当前浏览器里的默认配音配置已填写，生成时会自动合成口播音频。" };
  }
  if (config?.usesServerConfig) {
    if (loading) return { ready: false, loading: true, text: "正在检查服务端默认配音配置。" };
    if (capabilities?.system_tts?.configured && capabilities?.system_tts?.enabled !== false) {
      return { ready: true, loading: false, text: `服务端默认配音已就绪：${capabilities.system_tts.model || "TTS 模型"}。` };
    }
    return { ready: false, loading: false, text: "服务端默认配音还没配好。做视频必须有音频，请先配置 TTS 或上传音频。" };
  }
  return { ready: false, loading: false, text: "默认配音配置不完整。请补齐 TTS Base URL、API Key、模型名和音色。" };
}

function resolveAvatarReadiness(config, capabilities, loading) {
  if (!config?.usesServerConfig && config?.endpoint && config?.apiKey && config?.model) {
    return { ready: true, loading: false, text: `当前浏览器里的视频生成模型已填写：${config.model}。` };
  }
  if (config?.usesServerConfig) {
    if (loading) return { ready: false, loading: true, text: "正在检查服务端视频生成模型配置。" };
    if (capabilities?.avatar_render?.configured) {
      return { ready: true, loading: false, text: `服务端对口型模型已就绪：${capabilities.avatar_render.model || "视频生成模型"}。` };
    }
    return { ready: false, loading: false, text: "服务端对口型模型还没配好。数字人口播需要配置 Sync 或其他视频生成模型。" };
  }
  return { ready: false, loading: false, text: "视频生成配置不完整。请补齐 Endpoint、API Key 和模型名。" };
}

function buildVideoNextStep({ assets, renderTask }) {
  const isRendering = renderTask?.status === "creating" || renderTask?.status === "streaming";
  if (isRendering) {
    return {
      icon: "sync",
      title: "正在生成视频",
      text: "任务已经提交，保持页面打开即可看到实时进度，完成后会自动出现成片链接。",
      badge: "生成中",
      badgeClass: "bg-primary text-on-primary",
      toneClass: "border-primary/20 bg-primary/5",
      primaryLabel: "生成中...",
      primaryIcon: "sync",
      primaryDisabled: true,
      secondaryLabel: "切换素材"
    };
  }

  if (renderTask?.status === "completed" && renderTask?.videoUrl) {
    return {
      icon: "movie",
      title: "视频已生成",
      text: "可以直接打开预览，也可以在作品历史里继续下载、复用或生成同款。",
      badge: "已完成",
      badgeClass: "bg-emerald-50 text-emerald-700",
      toneClass: "border-emerald-100 bg-emerald-50/60",
      primaryLabel: "继续生成视频",
      primaryIcon: "movie_edit",
      primaryDisabled: false,
      secondaryLabel: "更换素材"
    };
  }

  if (!assets?.avatar?.id) {
    return {
      icon: "auto_awesome_motion",
      title: "下一步：一键生成视频",
      text: "无需上传素材，系统会用默认配音和系统数字人模板，按当前文案生成对口型口播视频。想换真人素材时再点更换素材。",
      badge: "无素材可生成",
      badgeClass: "bg-emerald-50 text-emerald-700",
      toneClass: "border-emerald-100 bg-emerald-50/50",
      primaryLabel: "一键生成视频",
      primaryIcon: "movie_edit",
      primaryDisabled: false,
      secondaryLabel: "更换素材"
    };
  }

  return {
    icon: "movie_edit",
    title: "下一步：生成视频",
    text: buildReadyToRenderText(assets),
    badge: "素材就绪",
    badgeClass: "bg-emerald-50 text-emerald-700",
    toneClass: "border-emerald-100 bg-emerald-50/50",
    primaryLabel: "生成口播视频",
    primaryIcon: "movie_edit",
    primaryDisabled: false,
    secondaryLabel: "更换素材"
  };
}

function buildReadyToRenderText(assets) {
  const avatarName = assets?.avatar?.name || "当前视频素材";
  if (assets?.voice?.id) {
    return `已选择「${avatarName}」和「${assets.voice.name}」，默认会先做现有视频配音；如需嘴型匹配，可在生成前切换为对口型数字人。`;
  }
  return `已选择「${avatarName}」，默认会根据当前文案合成口播音频并配到现有视频上；如需嘴型匹配，可在生成前切换为对口型数字人。`;
}

function toFrontendAsset(asset, type) {
  if (!asset) return null;
  return {
    id: asset.id,
    name: resolveAssetDisplayName(asset),
    size: formatAssetSize(asset.file_size),
    url: asset.file_url,
    fileUrl: asset.file_url,
    type,
    status: asset.status,
    isDefault: Boolean(asset.is_default)
  };
}

function formatAssetSize(size) {
  if (typeof size !== "number") return "未知大小";
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function createCurrentVideoFileName(task) {
  const id = String(task?.taskId || "current").replace(/[^\w-]+/g, "-").slice(0, 40);
  const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `marvis-video-${date}-${id || "current"}.mp4`;
}

function resolveAssetDisplayName(asset) {
  const rawName = asset?.file_name || asset?.name || decodeAssetName(asset?.file_url) || asset?.id || "";
  const cleaned = String(rawName).trim();
  if (cleaned && !looksCorruptedName(cleaned)) return cleaned;
  return asset?.type === "video_avatar" ? "未命名视频素材" : "未命名音频素材";
}

function decodeAssetName(url = "") {
  const raw = String(url).split(/[\\/]/).pop() || "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function looksCorruptedName(name) {
  if (!name) return true;
  if (/^\?+(\.[a-z0-9]+)?$/i.test(name)) return true;
  if (/^[\uFFFD?._\-\s0-9a-zA-Z]+$/.test(name) && !/[a-zA-Z\u4e00-\u9fa5]/.test(name)) return true;
  return false;
}

const Panel = forwardRef(function Panel({ children, className = "" }, ref) {
  return <section ref={ref} className={`rounded-2xl border border-border-subtle/70 bg-surface-card shadow-soft ${className}`}>{children}</section>;
});

function PanelHeader({ eyebrow, title, description }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-on-surface-variant">{eyebrow}</p>
      <h2 className="mt-1 text-xl font-bold tracking-tight text-on-surface">{title}</h2>
      {description && <p className="mt-2 text-sm leading-6 text-on-surface-variant">{description}</p>}
    </div>
  );
}

function InputColumn({ scriptText, inputError, onTextChange, scriptMode, setScriptMode, activeMode }) {
  const isGenerate = activeMode.value === "generate";
  const spokenCharCount = countSpokenChars(scriptText);
  const [brief, setBrief] = useState({ name: "", sellingPoints: "", audience: "", offer: "", scene: "" });
  const fillBriefPrompt = () => {
    const prompt = createProductBriefPrompt(brief);
    if (!prompt) return;
    onTextChange({ target: { value: prompt } });
  };
  return (
    <Panel className="flex h-full min-h-[calc(100vh-7rem)] flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <PanelHeader
          eyebrow={isGenerate ? "Prompt" : "Original"}
          title={isGenerate ? "创作提示" : "原始话术"}
          description={isGenerate ? "输入商品、卖点、人群或一句需求，生成一条短口播。" : "粘贴抖音、小红书、快手等平台文案，重构成原创口播稿。"}
        />
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-mono ${spokenCharCount > 1800 ? "bg-red-50 text-error-red" : "bg-surface-container-low text-on-surface-variant"}`}
          title="只统计实际朗读文字，不包含停顿标记、标点、空格和换行"
        >
          可朗读 {spokenCharCount}/2000
        </span>
      </div>

      <div className="mt-4 rounded-2xl border border-border-subtle/70 bg-white p-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-sm font-bold text-on-surface">你从哪里开始？</p>
          <span className="rounded-full bg-surface-container-low px-2.5 py-1 text-xs font-semibold text-on-surface-variant">{activeMode.label}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
        {scriptModeOptions.map((mode) => (
          <button
            className={`flex min-h-[74px] items-start gap-2 rounded-xl border px-3 py-3 text-left transition-all ${scriptMode === mode.value ? "border-primary bg-surface-container-low text-on-surface ring-2 ring-primary/10" : "border-border-subtle/60 bg-white text-on-surface-variant hover:bg-surface-container-low"}`}
            key={mode.value}
            onClick={() => setScriptMode(mode.value)}
            type="button"
          >
            <span className={`material-symbols-outlined mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[18px] ${scriptMode === mode.value ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface"}`}>{mode.icon}</span>
            <span className="min-w-0">
              <span className="block text-sm font-bold">{mode.label}</span>
              <span className="mt-1 block text-xs leading-4">{mode.badge}</span>
            </span>
          </button>
        ))}
        </div>
      </div>

      {isGenerate && (
        <ProductBriefBuilder brief={brief} setBrief={setBrief} onFill={fillBriefPrompt} />
      )}

      <div className={`mt-3 flex-1 min-h-0 rounded-xl border bg-surface-container-low transition-all duration-200 ${inputError ? "border-error-red shadow-bloom" : "border-transparent focus-within:border-primary focus-within:bg-white focus-within:shadow-bloom"}`}>
        <textarea
          className="h-full min-h-0 w-full resize-none border-none bg-transparent p-4 text-base leading-[1.7] text-on-surface outline-none placeholder-text-placeholder custom-scrollbar focus:ring-0"
          id="script-input"
          placeholder={isGenerate ? "例如：给一款风铃草香型洗衣液写 15 秒短口播，卖点是 24 小时留香、衣服柔软、不伤面料，适合年轻女生。" : "例如：粘贴竞品爆款文案、直播话术或从平台提取到的原始口播稿。"}
          value={scriptText}
          onChange={onTextChange}
        />
      </div>
      {inputError && (
        <div className="mt-3 flex items-center gap-1 text-sm font-medium text-error-red">
          <span className="material-symbols-outlined text-[16px]">error</span>
          {inputError}
        </div>
      )}
    </Panel>
  );
}

function ProductBriefBuilder({ brief, setBrief, onFill }) {
  const update = (key, value) => setBrief((current) => ({ ...current, [key]: value }));
  const hasAny = Object.values(brief).some((value) => String(value || "").trim());
  return (
    <div className="mt-3 rounded-xl border border-border-subtle/70 bg-white p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-on-surface">商品信息快速填写</p>
          <p className="mt-1 text-xs text-on-surface-variant">填几个关键字段，一键生成更稳定的创作提示词。</p>
        </div>
        <button className="h-9 rounded-lg bg-on-surface px-3 text-xs font-semibold text-on-primary disabled:cursor-not-allowed disabled:opacity-40" type="button" onClick={onFill} disabled={!hasAny}>填入提示词</button>
      </div>
      <div className="mt-3 grid gap-2">
        <BriefInput label="商品名" value={brief.name} placeholder="例如：风铃草香型洗衣液" onChange={(value) => update("name", value)} />
        <BriefInput label="核心卖点" value={brief.sellingPoints} placeholder="例如：24 小时留香、衣服柔软、不伤面料" onChange={(value) => update("sellingPoints", value)} />
        <div className="grid gap-2 sm:grid-cols-2">
          <BriefInput label="目标人群" value={brief.audience} placeholder="年轻女生 / 宝妈 / 通勤白领" onChange={(value) => update("audience", value)} />
          <BriefInput label="优惠信息" value={brief.offer} placeholder="买一送一 / 限时券 / 试用装" onChange={(value) => update("offer", value)} />
        </div>
        <BriefInput label="使用场景" value={brief.scene} placeholder="宿舍洗衣、梅雨季、约会前换衣" onChange={(value) => update("scene", value)} />
      </div>
    </div>
  );
}

function BriefInput({ label, value, placeholder, onChange }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-on-surface-variant">{label}</span>
      <input className="mt-1 h-10 w-full rounded-lg border border-border-subtle bg-surface-container-low px-3 text-sm text-on-surface outline-none placeholder-text-placeholder focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function createProductBriefPrompt(brief) {
  const rows = [
    ["商品", brief.name],
    ["核心卖点", brief.sellingPoints],
    ["目标人群", brief.audience],
    ["优惠/价格", brief.offer],
    ["使用场景", brief.scene]
  ].filter(([, value]) => String(value || "").trim());
  if (!rows.length) return "";
  return [
    "请基于以下商品信息，生成一条可直接口播的电商短视频脚本：",
    ...rows.map(([label, value]) => `${label}：${String(value).trim()}`),
    "要求：开头有钩子，卖点具体不夸大，适合短视频口播，结尾给出自然行动提示。"
  ].join("\n");
}

function parseBatchInputs(text) {
  return String(text || "")
    .split(/\n+/u)
    .map((line) => line.replace(/^[-*•\d.、\s]+/u, "").trim())
    .filter((line) => line.length >= 4)
    .slice(0, 5);
}

function StrategyColumn({ activeRole, activeCategory, activeGoal, activeDuration, selectedRole, setSelectedRole, productType, setProductType, conversionGoal, setConversionGoal, scriptDuration, setScriptDuration, canSubmit, isLoading, activeMode, onRewrite }) {
  return (
    <Panel className="flex h-full min-h-[calc(100vh-7rem)] flex-col overflow-hidden p-4">
      <div className="shrink-0">
        <div className="flex items-start justify-between gap-4">
          <PanelHeader eyebrow="Prompt Strategy" title="生成策略" description="用输入模式、时长、身份、品类和目标约束模型，避免长篇堆料。" />
          <span className="hidden rounded-full bg-surface-container-low px-3 py-1 text-xs font-medium text-on-surface-variant sm:inline-flex">{activeMode.label}</span>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <FieldSelect label="商品类型" value={productType} options={categoryOptions} onChange={setProductType} />
          <FieldSelect label="转化目标" value={conversionGoal} options={goalOptions} onChange={setConversionGoal} />
        </div>
      </div>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1 custom-scrollbar">
        <div className="rounded-2xl border border-border-subtle/70 bg-white p-3 shadow-[0_1px_8px_rgba(15,23,42,0.04)]">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold uppercase tracking-[0.08em] text-on-surface-variant">口播时长</span>
            <span className="rounded-full bg-surface-container-low px-2.5 py-1 text-xs font-medium text-on-surface-variant">{activeDuration.badge}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
            {scriptDurationOptions.map((option) => (
              <button
                className={`flex min-h-[64px] items-center gap-2 rounded-xl border px-3 text-left transition-all ${scriptDuration === option.value ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/60 bg-white hover:bg-surface-container-low"}`}
                key={option.value}
                onClick={() => setScriptDuration(option.value)}
                type="button"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full material-symbols-outlined text-[18px] ${scriptDuration === option.value ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface"}`}>{option.icon}</span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold leading-5 text-on-surface">{option.label}</span>
                  <span className="mt-0.5 block truncate text-xs text-on-surface-variant">{option.badge}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-border-subtle/70 bg-white p-3">
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Creative Identity</p>
              <h3 className="mt-1 text-base font-semibold">选择创作身份</h3>
            </div>
            <p className="hidden text-xs text-on-surface-variant sm:block">影响开头、节奏和转化语气</p>
          </div>
          <div className="grid gap-2">
            {roleOptions.map((role) => (
              <RoleRow key={role.id} role={role} selected={selectedRole === role.label} onSelect={() => setSelectedRole(role.label)} />
            ))}
          </div>
        </div>
      </div>

      <div className="shrink-0 pt-3">
        <div className="rounded-xl border border-border-subtle bg-surface-container-low p-3">
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-sm font-bold text-on-surface">当前智能策略</p>
            <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-on-surface-variant">自动适配</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <StrategyChip icon={activeMode.icon} label={activeMode.label} />
            <StrategyChip icon={activeDuration.icon} label={activeDuration.label} />
            <StrategyChip icon={activeRole.icon || "psychology"} label={activeRole.label} />
            <StrategyChip icon={activeCategory.icon} label={activeCategory.label} />
            <StrategyChip icon={activeGoal.icon} label={activeGoal.label} />
          </div>
          <button className={`mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl px-5 text-base font-semibold transition-all ${canSubmit ? "bg-primary text-on-primary shadow-soft hover:bg-primary-container hover:shadow-menu active:scale-[0.99]" : "bg-surface-container-high text-on-surface-variant cursor-not-allowed"}`} onClick={onRewrite} disabled={!canSubmit} type="button">
            <span className={`material-symbols-outlined text-[20px] ${isLoading ? "animate-spin" : ""}`}>{isLoading ? "sync" : "auto_awesome"}</span>
            <span>{isLoading ? "正在生成..." : activeMode.value === "generate" ? "生成口播脚本" : "洗稿重构剧本"}</span>
          </button>
          <p className="mt-2 text-xs leading-5 text-on-surface-variant">商品类型会自动推荐更合适的创作身份；你也可以手动切换。</p>
        </div>
      </div>
    </Panel>
  );
}

function RoleRow({ role, selected, onSelect }) {
  return (
    <button className={`group flex min-h-[78px] items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all ${selected ? "border-primary bg-surface-container-low ring-2 ring-primary/10 shadow-[0_8px_24px_rgba(58,76,151,0.10)]" : "border-border-subtle/70 bg-white hover:border-primary/30 hover:bg-surface-container-low"}`} onClick={onSelect} type="button">
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[21px] ${selected ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface group-hover:bg-white"}`}>{role.icon || "psychology"}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[15px] font-bold leading-5 text-on-surface">{role.label}</span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${selected ? "bg-primary/10 text-primary" : "bg-surface-container-high text-on-surface-variant"}`}>{role.badge}</span>
          {role.scene && <span className="text-xs font-medium text-primary">{role.scene}</span>}
        </span>
        <span className="mt-1 block text-sm leading-5 text-on-surface-variant line-clamp-1">{role.description}</span>
      </span>
      {selected && <span className="material-symbols-outlined shrink-0 text-[19px] text-primary">check_circle</span>}
    </button>
  );
}

function InlineFirstRunGuide(props) {
  const [expanded, setExpanded] = useState(false);
  const { steps, completed, nextStep, allDone, gaps } = buildFirstRunGuideState(props);
  const progress = Math.round((completed / Math.max(steps.length, 1)) * 100);
  const visibleGaps = gaps.slice(0, 1);
  const statusClass = allDone ? "bg-emerald-500" : completed > 0 ? "bg-primary" : "bg-amber-500";
  return (
    <section className={`mt-4 rounded-2xl border transition-all ${expanded ? "p-4" : "p-2.5"} ${allDone ? "border-emerald-100 bg-emerald-50/80" : "border-border-subtle/70 bg-white"}`}>
      <button className="flex w-full items-center gap-3 text-left" type="button" onClick={() => setExpanded((current) => !current)} aria-expanded={expanded}>
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusClass}`} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-sm font-bold text-on-surface">出片准备</span>
            <span className="rounded-full bg-surface-container-low px-2 py-0.5 text-xs font-semibold text-on-surface-variant">{completed}/{steps.length}</span>
          </span>
          <span className="mt-0.5 block truncate text-xs text-on-surface-variant">
            {allDone ? "链路已就绪，点击查看步骤" : `下一步：${nextStep.title}`}
          </span>
        </span>
        <span className="material-symbols-outlined shrink-0 text-[18px] text-on-surface-variant">{expanded ? "keyboard_arrow_up" : "keyboard_arrow_down"}</span>
      </button>

      {expanded && (
        <div className="mt-4">
          <p className="text-sm leading-6 text-on-surface-variant">
            {allDone ? "文案、素材和模型都已就绪，可以继续生成或复用成片。" : nextStep.text}
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-container-high">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
          <div className="mt-3 grid gap-2">
            {steps.map((step, index) => (
              <button
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all ${step.done ? "bg-emerald-50 text-emerald-800" : step.id === nextStep.id ? "bg-surface-container-low text-on-surface ring-1 ring-border-subtle" : "bg-surface-container-low/60 text-on-surface-variant"}`}
                disabled={step.disabled}
                key={step.id}
                onClick={step.onClick}
                type="button"
              >
                <span className={`material-symbols-outlined flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[18px] ${step.done ? "bg-emerald-100 text-emerald-700" : "bg-white text-on-surface"}`}>{step.done ? "check_circle" : step.pending ? "sync" : step.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">{index + 1}. {step.title}</span>
                  <span className="mt-0.5 block truncate text-xs opacity-75">{step.done ? "已完成" : step.id === nextStep.id ? step.action : "待处理"}</span>
                </span>
                {step.id === nextStep.id && !step.done && <span className="material-symbols-outlined text-[18px]">arrow_forward</span>}
              </button>
            ))}
          </div>

          {!allDone && visibleGaps.length > 0 && (
            <div className="mt-3 grid gap-2">
              {visibleGaps.map((gap) => (
                <button className="flex items-center justify-between gap-3 rounded-xl bg-on-surface px-3 py-2.5 text-left text-on-primary transition-all hover:bg-primary-container" key={gap.id} type="button" onClick={gap.onClick}>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="material-symbols-outlined text-[17px]">{gap.icon}</span>
                    <span className="truncate text-sm font-semibold">{gap.title}</span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold">{gap.action}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function StrategyChip({ icon, label }) {
  return (
    <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-sm font-medium text-on-surface shadow-[0_1px_6px_rgba(0,0,0,0.04)]">
      <span className="material-symbols-outlined text-[16px] text-on-surface-variant">{icon}</span>
      {label}
    </span>
  );
}

const ResultColumn = forwardRef(function ResultColumn({ isLoading, result, copied, activeRole, activeCategory, activeGoal, activeMode, activeDuration, handleCopy, assets, setAssets, renderTask, onCreateVideo, appConfig, onNavigateAssets, onNavigate, onOpenRemixConfig, onOpenModelConsole, showToast, brandProfile, retryVideoConfig, videoQueue = [], setVideoQueue, firstRunGuide, variants = [], onSelectVariant, onUpdateVariant, onStartVariantVideo }, ref) {
  const hasContent = isLoading || result;
  const charCount = result ? countSpokenChars(result) : 0;
  const compliance = useMemo(() => scanScriptCompliance(result, brandProfile), [result, brandProfile]);
  const videoNextStep = useMemo(() => buildVideoNextStep({ assets, renderTask }), [assets, renderTask]);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [assetOptions, setAssetOptions] = useState([]);
  const [assetLoading, setAssetLoading] = useState(false);
  const [assetUploading, setAssetUploading] = useState("");
  const [outputPage, setOutputPage] = useState("script");

  useEffect(() => {
    if (!result) setOutputPage("script");
  }, [result]);

  useEffect(() => {
    if (renderTask?.status && renderTask.status !== "idle") setOutputPage("video");
  }, [renderTask?.status]);

  const handleToggleAssetPicker = async () => {
    const nextOpen = !assetPickerOpen;
    setAssetPickerOpen(nextOpen);
    if (!nextOpen || assetOptions.length) return;
    setAssetLoading(true);
    try {
      const records = await listAssets({ apiBaseUrl: appConfig.apiBaseUrl, userId: appConfig.userId });
      setAssetOptions(records.filter((asset) => asset.status === "verified"));
    } catch {
      setAssetOptions([]);
    } finally {
      setAssetLoading(false);
    }
  };

  const selectAsset = (asset) => {
    const key = asset.type === "voice_model" ? "voice" : "avatar";
    setAssets?.((current) => ({
      ...current,
      [key]: asset.id ? toFrontendAsset(asset, key === "voice" ? "audio" : "video") : null
    }));
    setAssetPickerOpen(false);
  };

  const uploadAsset = async (file, kind) => {
    if (!file) return;
    setAssetUploading(kind);
    try {
      const remoteAsset = await registerAsset({
        apiBaseUrl: appConfig.apiBaseUrl,
        userId: appConfig.userId,
        file,
        type: kind === "audio" ? "voice_model" : "video_avatar"
      });
      setAssetOptions((current) => [remoteAsset, ...current.filter((asset) => asset.id !== remoteAsset.id)]);
      selectAsset(remoteAsset);
    } finally {
      setAssetUploading("");
    }
  };

  const handlePrimaryVideoAction = () => {
    setOutputPage("video");
    onCreateVideo?.();
  };

  const handleSecondaryVideoAction = () => {
    setOutputPage("video");
    void handleToggleAssetPicker();
  };

  return (
    <Panel ref={ref} className="flex h-full min-h-[calc(100vh-7rem)] flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <PanelHeader eyebrow="Output" title="成片口播稿" description={`${activeMode.label} · ${activeDuration.label} · ${activeRole.label} · ${activeCategory.label} · ${activeGoal.label}`} />
        {result && !isLoading && (
          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-flex min-w-[104px] shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-surface-container-low px-3 py-1 text-xs font-medium text-on-surface-variant" title="去掉 [break:x] 停顿标记后，只统计中日韩文字、英文和数字；不包含标点、空格和换行。">{charCount} 可朗读字符</span>
            <button className={`h-9 rounded-full px-3 flex items-center gap-1.5 transition-all active:scale-95 text-sm font-medium ${copied ? "bg-emerald-50 text-emerald-700" : "bg-surface-container-low hover:bg-surface-container-high text-on-surface-variant"}`} onClick={handleCopy} type="button">
              <span className="material-symbols-outlined text-[16px]">{copied ? "check" : "content_copy"}</span>
              <span>{copied ? "已复制" : "复制"}</span>
            </button>
          </div>
        )}
      </div>

      {firstRunGuide && (
        <InlineFirstRunGuide {...firstRunGuide} />
      )}

      <div className={`mt-4 flex-1 min-h-0 overflow-y-auto rounded-xl border p-4 text-base leading-[1.85] text-on-surface custom-scrollbar ${hasContent ? "border-border-subtle/70 bg-white" : "border-dashed border-border-subtle bg-surface-container-low"}`}>
        {isLoading && <SkeletonResult />}
        {!isLoading && result && <FormattedContent content={result} />}
        {!hasContent && (
          <div className="flex h-full min-h-[360px] flex-col items-center justify-center text-center text-on-surface-variant">
            <span className="material-symbols-outlined text-[34px]">text_snippet</span>
            <p className="mt-3 text-base font-semibold text-on-surface">先在左侧填写商品或原稿</p>
            <p className="mt-2 max-w-[320px] text-sm leading-6">默认按 30 秒标准口播输出。生成后，这里会出现文案、合规提示和一键生成视频入口。</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <span className="rounded-full bg-surface-container-high px-3 py-1 text-xs font-semibold text-on-surface-variant">1. 写提示</span>
              <span className="rounded-full bg-surface-container-high px-3 py-1 text-xs font-semibold text-on-surface-variant">2. 选策略</span>
              <span className="rounded-full bg-surface-container-high px-3 py-1 text-xs font-semibold text-on-surface-variant">3. 生成视频</span>
            </div>
          </div>
        )}
      </div>

      {result && !isLoading && <CompliancePanel scan={compliance} />}

      {variants.length > 0 && (
        <PersistentVariantQueue variants={variants} activeText={result} brandProfile={brandProfile} videoQueue={videoQueue} setVideoQueue={setVideoQueue} onSelectVariant={onSelectVariant} onUpdateVariant={onUpdateVariant} onStartVariantVideo={onStartVariantVideo} />
      )}

      {result && !isLoading && (
        <OutputPager page={outputPage} onChange={setOutputPage} />
      )}

      {result && !isLoading && (
        <div className={`mt-4 shrink-0 rounded-3xl border p-4 sm:p-5 ${outputPage === "video" ? videoNextStep.toneClass : "border-border-subtle bg-surface-container-low"}`}>
          {outputPage === "script" ? (
            <ScriptPageSummary
              activeRole={activeRole}
              activeCategory={activeCategory}
              activeGoal={activeGoal}
              activeDuration={activeDuration}
              charCount={charCount}
              onCopy={handleCopy}
              copied={copied}
              onCreateVideo={() => setOutputPage("video")}
            />
          ) : (
          <>
          {renderTask?.status === "idle" && retryVideoConfig?.sourceTaskId && (
            <div className="mb-3 flex items-start gap-2 rounded-xl bg-white/80 px-3 py-2 text-sm leading-6 text-on-surface-variant">
              <span className="material-symbols-outlined mt-0.5 text-[18px] text-primary">history</span>
              <span>已恢复历史任务的脚本、素材和生成参数。你可以直接生成，也可以先切换素材或调整时长。</span>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px] lg:items-stretch">
            <div className="flex min-w-0 items-start gap-4">
              <span className={`material-symbols-outlined flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-[24px] text-on-surface shadow-soft ${renderTask?.status === "creating" || renderTask?.status === "streaming" ? "animate-spin" : ""}`}>
                {videoNextStep.icon}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <p className="text-xl font-bold text-on-surface">{videoNextStep.title}</p>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${videoNextStep.badgeClass}`}>{videoNextStep.badge}</span>
                </div>
                <p className="mt-2 max-w-[680px] text-base leading-7 text-on-surface-variant">{videoNextStep.text}</p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  <VideoAssetChip icon="videocam" label={assets?.avatar?.name || "系统数字人模板"} ready />
                  <VideoAssetChip icon="record_voice_over" label={assets?.voice?.name ? `现成音频：${assets.voice.name}` : "按文案自动配音"} ready />
                </div>
              </div>
            </div>
            <div className="grid content-center gap-2 rounded-2xl bg-white/75 p-3 shadow-soft">
              <button className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-base font-semibold text-on-primary transition-all hover:bg-primary-container disabled:cursor-not-allowed disabled:bg-surface-container-high disabled:text-on-surface-variant" type="button" onClick={handlePrimaryVideoAction} disabled={videoNextStep.primaryDisabled}>
                <span className={`material-symbols-outlined text-[18px] ${videoNextStep.primaryIcon === "sync" ? "animate-spin" : ""}`}>{videoNextStep.primaryIcon}</span>
                {videoNextStep.primaryLabel}
              </button>
              <button className="h-11 w-full rounded-2xl bg-surface-container-low px-5 text-base font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={handleSecondaryVideoAction}>
                {videoNextStep.secondaryLabel}
              </button>
            </div>
          </div>
          {assetPickerOpen && (
            <AssetPicker assets={assets} options={assetOptions} loading={assetLoading} uploading={assetUploading} onSelect={selectAsset} onUpload={uploadAsset} onOpenLibrary={onNavigateAssets} onClose={() => setAssetPickerOpen(false)} />
          )}
          <CompletedVideoCard task={renderTask} scriptText={result} onNavigate={onNavigate} showToast={showToast} />
          {renderTask?.status && renderTask.status !== "idle" && (
            <Suspense fallback={<RenderProgressLoading />}>
              <LazyRenderProgress task={renderTask} onNavigate={onNavigate} onOpenRemixConfig={onOpenRemixConfig} onOpenModelConsole={onOpenModelConsole} />
            </Suspense>
          )}
          </>
          )}
        </div>
      )}
    </Panel>
  );
});

function RenderProgressLoading() {
  return (
    <div className="mt-3 rounded-2xl bg-white p-4">
      <div className="flex items-center gap-3">
        <span className="material-symbols-outlined animate-spin text-[22px] text-on-surface-variant">sync</span>
        <div>
          <p className="text-sm font-bold text-on-surface">正在加载生成进度</p>
          <p className="mt-1 text-xs text-on-surface-variant">任务已提交，正在准备实时状态面板。</p>
        </div>
      </div>
    </div>
  );
}

function OutputPager({ page, onChange }) {
  return (
    <div className="mt-4 flex items-center justify-center">
      <div className="inline-flex rounded-full border border-border-subtle/70 bg-white p-1 shadow-soft">
        <button className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-all ${page === "script" ? "bg-on-surface text-on-primary" : "text-on-surface-variant hover:bg-surface-container-low"}`} type="button" onClick={() => onChange("script")}>
          <span className="material-symbols-outlined text-[17px]">article</span>
          看文案
        </button>
        <button className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-all ${page === "video" ? "bg-on-surface text-on-primary" : "text-on-surface-variant hover:bg-surface-container-low"}`} type="button" onClick={() => onChange("video")}>
          <span className="material-symbols-outlined text-[17px]">movie_edit</span>
          生成视频
        </button>
      </div>
    </div>
  );
}

function ScriptPageSummary({ activeRole, activeCategory, activeGoal, activeDuration, charCount, copied, onCopy, onCreateVideo }) {
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(240px,0.65fr)] xl:items-stretch">
      <div className="rounded-2xl bg-white p-4 shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-base font-bold text-on-surface">文案已生成</p>
            <p className="mt-1 text-sm leading-6 text-on-surface-variant">确认顺口后，下一步直接生成口播视频。</p>
          </div>
          <span className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-surface-container-low px-3 text-sm font-semibold text-on-surface-variant" title="去掉 [break:x] 停顿标记后，只统计中日韩文字、英文和数字；不包含标点、空格和换行。">{charCount} 可朗读字符</span>
        </div>
        <StrategyReasoning activeRole={activeRole} activeCategory={activeCategory} activeGoal={activeGoal} activeDuration={activeDuration} compact />
      </div>
      <div className="rounded-2xl bg-white p-4 shadow-soft">
        <p className="text-sm font-bold text-on-surface">下一步</p>
        <p className="mt-1 text-sm leading-6 text-on-surface-variant">用这条文案进入素材和对口型生成。</p>
        <button className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-base font-semibold text-on-primary shadow-soft transition-all hover:bg-primary-container" type="button" onClick={onCreateVideo}>
          <span className="material-symbols-outlined text-[19px]">movie_edit</span>
          <span className="whitespace-nowrap">生成口播视频</span>
        </button>
        <button className="mt-2 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl bg-surface-container-low px-3 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={onCopy}>
          <span className="material-symbols-outlined text-[17px]">{copied ? "check" : "content_copy"}</span>
          <span className="whitespace-nowrap">{copied ? "已复制" : "复制文案"}</span>
        </button>
      </div>
    </div>
  );
}

function VideoAssetChip({ icon, label, ready }) {
  return (
    <span className={`flex min-h-[48px] max-w-full items-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold ${ready ? "border-emerald-100 bg-white text-on-surface" : "border-border-subtle bg-surface-container-high text-on-surface-variant"}`}>
      <span className={`material-symbols-outlined text-[18px] ${ready ? "text-emerald-700" : "text-on-surface-variant"}`}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {ready && <span className="material-symbols-outlined text-[17px] text-emerald-700">check_circle</span>}
    </span>
  );
}

function CompletedVideoCard({ task, scriptText, onNavigate, showToast }) {
  const videoUrl = task?.videoUrl;
  if (!videoUrl) return null;
  const fileName = createCurrentVideoFileName(task);
  const copyVideoUrl = async () => {
    try {
      await navigator.clipboard.writeText(videoUrl);
      showToast?.("成片链接已复制。", "success");
    } catch {
      showToast?.("复制失败，请手动复制链接。", "error");
    }
  };

  return (
    <div className="mt-3 rounded-2xl border border-emerald-100 bg-white p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-on-surface">成片已就绪</p>
          <p className="mt-1 text-xs leading-5 text-on-surface-variant">先预览确认口型和字幕，再下载或复制链接交付。</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">可交付</span>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-[120px_minmax(0,1fr)]">
        <div className="overflow-hidden rounded-xl bg-black">
          <video className="aspect-[9/16] h-[190px] w-full object-cover" src={videoUrl} controls preload="metadata" />
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-3">
          <p className="line-clamp-3 text-sm leading-6 text-on-surface-variant">{scriptText}</p>
          <div className="grid grid-cols-2 gap-2">
            <a className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-semibold text-on-primary transition-all hover:bg-primary-container" href={videoUrl} target="_blank" rel="noreferrer">
              <span className="material-symbols-outlined text-[17px]">open_in_new</span>
              打开
            </a>
            <a className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-surface-container-low px-3 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" href={videoUrl} download={fileName}>
              <span className="material-symbols-outlined text-[17px]">download</span>
              下载
            </a>
            <button className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-surface-container-low px-3 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={copyVideoUrl}>
              <span className="material-symbols-outlined text-[17px]">link</span>
              复制链接
            </button>
            <button className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-surface-container-low px-3 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={() => onNavigate?.("history")}>
              <span className="material-symbols-outlined text-[17px]">video_library</span>
              作品历史
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CompliancePanel({ scan }) {
  const tone = scan.level === "high"
    ? "border-red-100 bg-red-50 text-red-950"
    : scan.level === "medium"
      ? "border-amber-200 bg-amber-50 text-amber-950"
      : "border-emerald-100 bg-emerald-50 text-emerald-900";
  const icon = scan.level === "high" ? "gpp_maybe" : scan.level === "medium" ? "policy" : "verified_user";
  const copyAdvice = async () => {
    await navigator.clipboard.writeText(createComplianceAdvice(scan));
  };

  return (
    <div className={`mt-3 rounded-xl border p-3 ${tone}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <span className="material-symbols-outlined mt-0.5 text-[21px]">{icon}</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold">上线前合规扫描</p>
              <span className="rounded-full bg-white/70 px-2.5 py-0.5 text-xs font-semibold">{scan.label}</span>
              <span className="text-xs opacity-80">{scan.issues.length} 项提示</span>
            </div>
            <p className="mt-1 text-xs leading-5 opacity-85">
              基于常见广告法风险和品牌禁用词做快速提示，适合在生成视频前先排雷。
            </p>
          </div>
        </div>
        <button className="shrink-0 rounded-lg bg-white/80 px-3 py-2 text-xs font-semibold text-on-surface transition-all hover:bg-white" type="button" onClick={copyAdvice}>
          复制建议
        </button>
      </div>
      {scan.issues.length > 0 ? (
        <div className="mt-3 grid gap-2">
          {scan.issues.slice(0, 5).map((issue) => (
            <div key={issue.id} className="rounded-lg bg-white/75 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold">{issue.category}</span>
                <span className="rounded-full bg-surface-container-low px-2 py-0.5 text-xs font-semibold text-on-surface">“{issue.term}”</span>
              </div>
              <p className="mt-1 text-xs leading-5 opacity-85">{issue.suggestion}</p>
            </div>
          ))}
          {scan.issues.length > 5 && <p className="text-xs opacity-80">还有 {scan.issues.length - 5} 项，已包含在复制建议中。</p>}
        </div>
      ) : (
        <p className="mt-3 rounded-lg bg-white/75 px-3 py-2 text-xs leading-5">未发现常见敏感表达。仍建议发布前结合商品资质、平台规则和品牌口径复核。</p>
      )}
    </div>
  );
}

function StrategyReasoning({ activeRole, activeCategory, activeGoal, activeDuration, compact = false }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section className={`${compact ? "mt-3 rounded-xl bg-surface-container-low p-2.5" : "mt-3 rounded-2xl border border-border-subtle bg-white/85 p-3"}`}>
      <button className="flex w-full items-center gap-3 text-left" type="button" onClick={() => setExpanded((current) => !current)} aria-expanded={expanded}>
        <span className={`material-symbols-outlined flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[18px] text-on-surface-variant ${compact ? "bg-white" : "bg-surface-container-low"}`}>psychology_alt</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-on-surface">为什么这样写</span>
          <span className="mt-0.5 block truncate text-xs text-on-surface-variant">{activeRole.label} · {activeCategory.label} · {activeGoal.label}</span>
        </span>
        <span className="material-symbols-outlined text-[18px] text-on-surface-variant">{expanded ? "keyboard_arrow_up" : "keyboard_arrow_down"}</span>
      </button>
      {expanded && (
        <div className="mt-3 grid gap-2 text-sm leading-6 text-on-surface-variant sm:grid-cols-2">
          <StrategyReasoningItem icon={activeRole.icon || "psychology"} title={activeRole.label} text={activeRole.description} />
          <StrategyReasoningItem icon={activeCategory.icon} title={activeCategory.label} text={activeCategory.description} />
          <StrategyReasoningItem icon={activeGoal.icon} title={activeGoal.label} text={activeGoal.description} />
          <StrategyReasoningItem icon={activeDuration.icon} title={activeDuration.label} text={activeDuration.description} />
        </div>
      )}
    </section>
  );
}

function StrategyReasoningItem({ icon, title, text }) {
  return (
    <div className="rounded-xl bg-surface-container-low p-3">
      <div className="flex items-center gap-2 text-sm font-bold text-on-surface">
        <span className="material-symbols-outlined text-[17px] text-on-surface-variant">{icon}</span>
        <span>{title}</span>
      </div>
      <p className="mt-1 text-sm leading-6 text-on-surface-variant">{text}</p>
    </div>
  );
}

function ComplianceBadge({ scan }) {
  const className = scan.level === "high"
    ? "bg-red-50 text-error-red"
    : scan.level === "medium"
      ? "bg-amber-50 text-amber-700"
      : "bg-emerald-50 text-emerald-700";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${className}`}>
      <span className="material-symbols-outlined text-[13px]">{scan.level === "low" ? "verified_user" : "policy"}</span>
      {scan.label}
    </span>
  );
}

function VariantSwitcher({ variants, activeText, brandProfile, onSelectVariant, onUpdateVariant }) {
  return (
    <div className="mt-3 rounded-xl border border-border-subtle bg-surface-container-low p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-on-surface">A/B 测试版本</p>
          <p className="mt-1 text-xs text-on-surface-variant">从投放测试角度，一次保留多种创意方向。</p>
        </div>
        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-on-surface-variant">{variants.length} 版</span>
      </div>
      <div className="mt-3 grid gap-2">
        {variants.map((variant) => {
          const active = variant.text === activeText;
          const scan = scanScriptCompliance(variant.text, brandProfile);
          return (
            <button key={variant.id} className={`rounded-xl border p-3 text-left transition-all ${active ? "border-primary bg-white ring-2 ring-primary/10" : "border-border-subtle bg-white/70 hover:bg-white"}`} type="button" onClick={() => onSelectVariant?.(variant)}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg material-symbols-outlined text-[18px] ${active ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface"}`}>{variant.icon}</span>
                  <span className="font-semibold text-on-surface">{variant.title}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <ComplianceBadge scan={scan} />
                  {active && <span className="material-symbols-outlined text-[18px] text-primary">check_circle</span>}
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-xs leading-5 text-on-surface-variant">{variant.text}</p>
              <div className="mt-3 flex flex-wrap gap-1.5" onClick={(event) => event.stopPropagation()}>
                {[
                  ["ready", "可投放"],
                  ["revise", "需修改"],
                  ["reject", "废弃"]
                ].map(([value, label]) => (
                  <button key={value} className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition-all ${variant.verdict === value ? "bg-on-surface text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => onUpdateVariant?.(variant.id, { verdict: value })}>
                    {label}
                  </button>
                ))}
              </div>
              <input
                className="mt-2 h-9 w-full rounded-lg border border-border-subtle bg-surface-container-low px-3 text-xs text-on-surface outline-none placeholder-text-placeholder focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => onUpdateVariant?.(variant.id, { note: event.target.value })}
                placeholder="备注：适合哪类素材/人群/投放场景"
                value={variant.note || ""}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function VariantQueueSwitcher({ variants, activeText, brandProfile, onSelectVariant, onUpdateVariant, onStartVariantVideo }) {
  const [selectedIds, setSelectedIds] = useState([]);
  const selectedVariants = variants.filter((variant) => selectedIds.includes(variant.id));
  const toggleSelected = (variant) => {
    setSelectedIds((current) => {
      if (current.includes(variant.id)) return current.filter((id) => id !== variant.id);
      return [...current, variant.id].slice(0, 3);
    });
  };
  const startFirstSelected = () => {
    const ready = selectedVariants.find((variant) => variant.verdict !== "reject") || selectedVariants[0];
    if (ready) onStartVariantVideo?.(ready);
  };

  return (
    <div className="mt-3 rounded-xl border border-border-subtle bg-surface-container-low p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-on-surface">脚本测试版本</p>
          <p className="mt-1 text-xs text-on-surface-variant">可勾选 1-3 条加入待生成清单，再逐条确认素材和算力。</p>
        </div>
        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-on-surface-variant">{selectedIds.length}/{variants.length}</span>
      </div>

      {selectedIds.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2">
          <span className="text-xs font-semibold text-on-surface-variant">已加入待生成清单 {selectedIds.length} 条</span>
          <button className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-on-primary transition-all hover:bg-primary-container" type="button" onClick={startFirstSelected}>
            <span className="material-symbols-outlined text-[16px]">movie_edit</span>
            生成清单第一条
          </button>
        </div>
      )}

      <div className="mt-3 grid gap-2">
        {variants.map((variant) => {
          const active = variant.text === activeText;
          const selected = selectedIds.includes(variant.id);
          const scan = scanScriptCompliance(variant.text, brandProfile);
          return (
            <button key={variant.id} className={`rounded-xl border p-3 text-left transition-all ${active ? "border-primary bg-white ring-2 ring-primary/10" : "border-border-subtle bg-white/70 hover:bg-white"}`} type="button" onClick={() => onSelectVariant?.(variant)}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg material-symbols-outlined text-[18px] ${active ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface"}`}>{variant.icon}</span>
                  <span className="font-semibold text-on-surface">{variant.title}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {selected && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">待生成</span>}
                  <ComplianceBadge scan={scan} />
                  {active && <span className="material-symbols-outlined text-[18px] text-primary">check_circle</span>}
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-xs leading-5 text-on-surface-variant">{variant.text}</p>
              <div className="mt-3 flex flex-wrap gap-1.5" onClick={(event) => event.stopPropagation()}>
                <button className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition-all ${selected ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => toggleSelected(variant)}>
                  {selected ? "已加入清单" : "加入清单"}
                </button>
                <button className="h-8 rounded-lg bg-surface-container-low px-2.5 text-xs font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={() => onStartVariantVideo?.(variant)}>
                  生成视频
                </button>
                {[
                  ["ready", "可投放"],
                  ["revise", "需修改"],
                  ["reject", "废弃"]
                ].map(([value, label]) => (
                  <button key={value} className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition-all ${variant.verdict === value ? "bg-on-surface text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => onUpdateVariant?.(variant.id, { verdict: value })}>
                    {label}
                  </button>
                ))}
              </div>
              <input
                className="mt-2 h-9 w-full rounded-lg border border-border-subtle bg-surface-container-low px-3 text-xs text-on-surface outline-none placeholder-text-placeholder focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => onUpdateVariant?.(variant.id, { note: event.target.value })}
                placeholder="备注：适合哪类素材/人群/投放场景"
                value={variant.note || ""}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PersistentVariantQueue({ variants, activeText, brandProfile, videoQueue = [], setVideoQueue, onSelectVariant, onUpdateVariant, onStartVariantVideo }) {
  const queuedIds = videoQueue.map((item) => item.id);
  const toggleQueued = (variant) => {
    setVideoQueue?.((current = []) => {
      if (current.some((item) => item.id === variant.id)) return current.filter((item) => item.id !== variant.id);
      return [{
        id: variant.id,
        title: variant.title,
        text: variant.text,
        prompt: variant.prompt || "",
        verdict: variant.verdict || "untagged",
        note: variant.note || "",
        createdAt: new Date().toISOString()
      }, ...current].slice(0, 3);
    });
  };
  const clearQueue = () => setVideoQueue?.([]);
  const startFirstQueued = () => {
    const ready = videoQueue.find((item) => item.verdict !== "reject") || videoQueue[0];
    if (ready) onStartVariantVideo?.(ready);
  };

  return (
    <div className="mt-3 rounded-xl border border-border-subtle bg-surface-container-low p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-on-surface">脚本测试版本</p>
          <p className="mt-1 text-xs text-on-surface-variant">待生成清单会保存在当前账号下，刷新页面后还能继续处理。</p>
        </div>
        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-on-surface-variant">{queuedIds.length}/{variants.length}</span>
      </div>

      {videoQueue.length > 0 && (
        <div className="mt-3 rounded-xl bg-white px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-on-surface-variant">已保存待生成清单 {videoQueue.length} 条</span>
            <div className="flex gap-2">
              <button className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-on-primary transition-all hover:bg-primary-container" type="button" onClick={startFirstQueued}>
                <span className="material-symbols-outlined text-[16px]">movie_edit</span>
                生成第一条
              </button>
              <button className="inline-flex h-9 items-center rounded-lg bg-surface-container-low px-3 text-xs font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={clearQueue}>
                清空
              </button>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {videoQueue.map((item) => (
              <button key={item.id} className="rounded-full bg-surface-container-low px-2.5 py-1 text-xs font-semibold text-on-surface-variant" type="button" onClick={() => onStartVariantVideo?.(item)}>
                {item.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-3 grid gap-2">
        {variants.map((variant) => {
          const active = variant.text === activeText;
          const queued = queuedIds.includes(variant.id);
          const scan = scanScriptCompliance(variant.text, brandProfile);
          return (
            <button key={variant.id} className={`rounded-xl border p-3 text-left transition-all ${active ? "border-primary bg-white ring-2 ring-primary/10" : "border-border-subtle bg-white/70 hover:bg-white"}`} type="button" onClick={() => onSelectVariant?.(variant)}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg material-symbols-outlined text-[18px] ${active ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface"}`}>{variant.icon}</span>
                  <span className="font-semibold text-on-surface">{variant.title}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {queued && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">已保存</span>}
                  <ComplianceBadge scan={scan} />
                  {active && <span className="material-symbols-outlined text-[18px] text-primary">check_circle</span>}
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-xs leading-5 text-on-surface-variant">{variant.text}</p>
              <div className="mt-3 flex flex-wrap gap-1.5" onClick={(event) => event.stopPropagation()}>
                <button className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition-all ${queued ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => toggleQueued(variant)}>
                  {queued ? "移出清单" : "加入清单"}
                </button>
                <button className="h-8 rounded-lg bg-surface-container-low px-2.5 text-xs font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={() => onStartVariantVideo?.(variant)}>
                  生成视频
                </button>
                {[
                  ["ready", "可投放"],
                  ["revise", "需修改"],
                  ["reject", "废弃"]
                ].map(([value, label]) => (
                  <button key={value} className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition-all ${variant.verdict === value ? "bg-on-surface text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => onUpdateVariant?.(variant.id, { verdict: value })}>
                    {label}
                  </button>
                ))}
              </div>
              <input
                className="mt-2 h-9 w-full rounded-lg border border-border-subtle bg-surface-container-low px-3 text-xs text-on-surface outline-none placeholder-text-placeholder focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => onUpdateVariant?.(variant.id, { note: event.target.value })}
                placeholder="备注：适合哪类素材/人群/投放场景"
                value={variant.note || ""}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AssetPicker({ assets, options, loading, uploading, onSelect, onUpload, onOpenLibrary, onClose }) {
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const audioInputId = "inline-audio-asset-upload";
  const videoInputId = "inline-video-asset-upload";
  const sortedOptions = [...options].sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)) || (b.created_at || "").localeCompare(a.created_at || ""));
  const scopedOptions = favoritesOnly ? sortedOptions.filter((asset) => asset.is_default) : sortedOptions;
  const audioOptions = scopedOptions.filter((asset) => asset.type === "voice_model");
  const videoOptions = scopedOptions.filter((asset) => asset.type === "video_avatar");
  const favoriteCount = options.filter((asset) => asset.is_default).length;
  const showDefaultVoiceClear = !favoritesOnly;
  return (
    <div className="fixed inset-0 z-[80] flex justify-end bg-black/30 backdrop-blur-sm" role="dialog" aria-modal="true" onMouseDown={onClose}>
      <div className="flex h-full w-full max-w-[880px] flex-col overflow-hidden rounded-l-[28px] bg-white shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
        <div className="shrink-0 border-b border-border-subtle/70 px-5 py-4">
          <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-lg font-bold text-on-surface">更换素材</p>
            <p className="mt-1 text-sm leading-6 text-on-surface-variant">选择本次生成使用的口播音频和人物视频，也可以直接添加新素材。</p>
          </div>
          <button className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high" type="button" onClick={onClose} aria-label="关闭素材选择">
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <CurrentAssetSummary icon="record_voice_over" label="当前声音" value={assets?.voice?.name || "按文案自动配音"} />
            <CurrentAssetSummary icon="videocam" label="当前视频" value={assets?.avatar?.name || "系统数字人模板"} />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 custom-scrollbar">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-all ${favoritesOnly ? "bg-on-surface text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => setFavoritesOnly((current) => !current)}>
              <span className="material-symbols-outlined text-[15px]" style={favoritesOnly ? { fontVariationSettings: "'FILL' 1" } : undefined}>star</span>
              {favoritesOnly ? "只看收藏" : `收藏库 ${favoriteCount}`}
            </button>
            <button className="inline-flex h-10 items-center gap-1.5 rounded-full bg-surface-container-low px-4 text-sm font-semibold text-on-surface-variant hover:bg-surface-container-high" type="button" onClick={onOpenLibrary}>
              <span className="material-symbols-outlined text-[17px]">inventory_2</span>
              素材库
            </button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <input
              id={audioInputId}
              className="hidden"
              type="file"
              accept="audio/*"
              onChange={(event) => {
                void onUpload(event.target.files?.[0], "audio");
                event.target.value = "";
              }}
            />
            <input
              id={videoInputId}
              className="hidden"
              type="file"
              accept="video/*"
              onChange={(event) => {
                void onUpload(event.target.files?.[0], "video");
                event.target.value = "";
              }}
            />
            <label className={`flex h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-surface-container-low text-sm font-semibold text-on-surface hover:bg-surface-container-high ${uploading === "audio" ? "pointer-events-none opacity-60" : ""}`} htmlFor={audioInputId}>
              <span className={`material-symbols-outlined text-[17px] ${uploading === "audio" ? "animate-spin" : ""}`}>{uploading === "audio" ? "sync" : "upload_file"}</span>
              {uploading === "audio" ? "上传中" : "添加音频"}
            </label>
            <label className={`flex h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-surface-container-low text-sm font-semibold text-on-surface hover:bg-surface-container-high ${uploading === "video" ? "pointer-events-none opacity-60" : ""}`} htmlFor={videoInputId}>
              <span className={`material-symbols-outlined text-[17px] ${uploading === "video" ? "animate-spin" : ""}`}>{uploading === "video" ? "sync" : "video_call"}</span>
              {uploading === "video" ? "上传中" : "添加视频"}
            </label>
          </div>

          {loading && <p className="mt-4 rounded-2xl bg-surface-container-low px-4 py-3 text-sm text-on-surface-variant">正在读取素材库...</p>}
          {!loading && (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <AssetOptionGroup title="口播音频" currentId={assets?.voice?.id} options={audioOptions} empty="暂无可用音频素材" onSelect={onSelect} allowClear={showDefaultVoiceClear} clearLabel="保留默认配音" />
              <AssetOptionGroup title="人物视频" currentId={assets?.avatar?.id} options={videoOptions} empty="暂无可用视频素材" onSelect={onSelect} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AssetOptionGroup({ title, currentId, options, empty, onSelect, allowClear = false, clearLabel = "不选择" }) {
  return (
    <div className="rounded-3xl bg-surface-container-low p-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-on-surface">{title}</p>
        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-on-surface-variant">{options.length}</span>
      </div>
      {options.length === 0 && !allowClear && <p className="rounded-2xl bg-white px-3 py-3 text-sm text-on-surface-variant">{empty}</p>}
      <div className="grid gap-2">
        {allowClear && (
          <button
            className={`flex min-h-[58px] items-center justify-between gap-3 rounded-2xl border px-3 py-2 text-left transition-all ${!currentId ? "border-primary bg-white shadow-soft" : "border-transparent bg-white/75 hover:bg-white"}`}
            type="button"
            onClick={() => onSelect({ type: "voice_model", id: "" })}
          >
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-on-surface">{clearLabel}</span>
              <span className="block truncate text-xs text-on-surface-variant">使用模型控制台里的系统 TTS</span>
            </span>
            {!currentId && <span className="material-symbols-outlined text-[19px] text-primary">check_circle</span>}
          </button>
        )}
        {options.map((asset) => {
          const selected = asset.id === currentId;
          return (
            <button
              className={`flex min-h-[58px] items-center justify-between gap-3 rounded-2xl border px-3 py-2 text-left transition-all ${selected ? "border-primary bg-white shadow-soft" : "border-transparent bg-white/75 hover:bg-white"}`}
              key={asset.id}
              type="button"
              onClick={() => onSelect(asset)}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-on-surface">{resolveAssetDisplayName(asset)}</span>
                <span className="block text-xs text-on-surface-variant">{formatAssetSize(asset.file_size)}</span>
              </span>
              {selected && <span className="material-symbols-outlined text-[19px] text-primary">check_circle</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CurrentAssetSummary({ icon, label, value }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl bg-surface-container-low px-4 py-3">
      <span className="material-symbols-outlined flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[19px] text-on-surface-variant">{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-on-surface-variant">{label}</span>
        <span className="mt-0.5 block truncate text-sm font-bold text-on-surface">{value}</span>
      </span>
    </div>
  );
}

function FormattedContent({ content }) {
  if (!content) return null;
  const parts = content.split(/(\[break:\d+(?:\.\d+)?s\])/g);
  return (
    <div className="whitespace-pre-wrap">
      {parts.map((part, index) => {
        if (/\[break:\d+(?:\.\d+)?s\]/.test(part)) {
          return <span key={index} className="inline-flex items-center px-2 py-0.5 mx-1 rounded-full bg-surface-container-high text-on-surface-variant text-sm font-medium whitespace-nowrap"><span className="material-symbols-outlined text-[14px] mr-1">timer</span>{part}</span>;
        }
        return <span key={index}>{part}</span>;
      })}
    </div>
  );
}
