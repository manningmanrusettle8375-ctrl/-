import { useEffect, useState } from "react";
import { getCapabilities, listAssets, preflightRenderTask } from "../lib/api.js";
import { countSpeechUnits, sumTimingMarkSeconds } from "../lib/speechMetrics.js";

export function VideoConfigModalLazy({ appConfig, assets, avatarConfig, ttsConfig, initialConfig, result, onClose, onConfirm, onNavigateAssets, onOpenModelConsole, onUseShortScript }) {
  const [mode, setMode] = useState(initialConfig?.mode || "avatar");
  const [aspectRatio, setAspectRatio] = useState(initialConfig?.aspectRatio || "9:16");
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(initialConfig?.subtitlesEnabled !== false);
  const [subtitleStyle, setSubtitleStyle] = useState(initialConfig?.subtitleStyle || "commerce_pop");
  const [assetOptions, setAssetOptions] = useState([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [capabilities, setCapabilities] = useState(null);
  const [preflight, setPreflight] = useState(null);
  const [isCheckingPreflight, setIsCheckingPreflight] = useState(false);
  const [voiceId, setVoiceId] = useState(initialConfig?.voiceAssetId || "");
  const [voiceMode, setVoiceMode] = useState(initialConfig?.voiceCloneAssetId ? "clone" : initialConfig?.voiceAssetId ? "uploaded" : "tts");
  const [voiceCloneId, setVoiceCloneId] = useState(initialConfig?.voiceCloneAssetId || "");
  const [avatarId, setAvatarId] = useState(assets?.avatar?.id || "");
  const [useSystemAvatar, setUseSystemAvatar] = useState(!initialConfig?.avatarAssetId && !assets?.avatar?.id);
  const [confirmWithUploadedAudio, setConfirmWithUploadedAudio] = useState(false);
  const [riskAccepted, setRiskAccepted] = useState(false);

  const estimatedSeconds = initialConfig?.estimatedSeconds || estimateVideoSeconds(result);
  const estimatedCredits = estimateVideoCredits(estimatedSeconds, mode);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingAssets(true);
    listAssets({ apiBaseUrl: appConfig.apiBaseUrl, userId: appConfig.userId })
      .then((records) => {
        if (cancelled) return;
        const verified = records
          .filter((asset) => asset.status === "verified")
          .sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)) || (b.created_at || "").localeCompare(a.created_at || ""));
        setAssetOptions(verified);
        const defaultAvatar = verified.find((asset) => asset.type === "video_avatar" && asset.is_default) || verified.find((asset) => asset.type === "video_avatar");
        if (defaultAvatar && !assets?.avatar?.id && !initialConfig?.avatarAssetId) {
          setUseSystemAvatar(false);
          setAvatarId((current) => current || defaultAvatar.id);
        } else if (!useSystemAvatar) {
          setAvatarId((current) => current || defaultAvatar?.id || "");
        }
      })
      .catch(() => setAssetOptions([]))
      .finally(() => {
        if (!cancelled) setIsLoadingAssets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [appConfig.apiBaseUrl, appConfig.userId, useSystemAvatar]);

  useEffect(() => {
    let cancelled = false;
    getCapabilities({ apiBaseUrl: appConfig.apiBaseUrl })
      .then((value) => {
        if (!cancelled) setCapabilities(value);
      })
      .catch(() => {
        if (!cancelled) setCapabilities(null);
      });
    return () => {
      cancelled = true;
    };
  }, [appConfig.apiBaseUrl]);

  useEffect(() => {
    setPreflight(null);
    setConfirmWithUploadedAudio(false);
    setRiskAccepted(false);
  }, [mode, voiceMode, voiceId, voiceCloneId, avatarId, useSystemAvatar, aspectRatio, subtitlesEnabled, subtitleStyle]);

  const allVoiceOptions = assetOptions.filter((asset) => asset.type === "voice_model");
  const allAvatarOptions = assetOptions.filter((asset) => asset.type === "video_avatar");
  const voiceOptions = favoritesOnly ? allVoiceOptions.filter((asset) => asset.is_default) : allVoiceOptions;
  const avatarOptions = favoritesOnly ? allAvatarOptions.filter((asset) => asset.is_default) : allAvatarOptions;
  const selectedVoice = voiceMode === "uploaded" && voiceId ? toFrontendAsset(allVoiceOptions.find((asset) => asset.id === voiceId), "audio") || (assets?.voice?.id === voiceId ? assets.voice : null) : null;
  const selectedVoiceClone = voiceMode === "clone" && voiceCloneId ? toFrontendAsset(allVoiceOptions.find((asset) => asset.id === voiceCloneId), "audio") || (assets?.voice?.id === voiceCloneId ? assets.voice : null) : null;
  const selectedAvatar = !useSystemAvatar && avatarId ? toFrontendAsset(allAvatarOptions.find((asset) => asset.id === avatarId), "video") || (assets?.avatar?.id === avatarId ? assets.avatar : null) : null;
  const videoLabel = mode === "faceless" ? "无需视频素材" : selectedAvatar?.name || (mode === "avatar" ? "系统数字人模板" : "未选择");
  const favoriteCount = assetOptions.filter((asset) => asset.is_default).length;
  const runtimeTtsReady = Boolean(!ttsConfig?.usesServerConfig && ttsConfig?.baseUrl && ttsConfig?.apiKey && ttsConfig?.model && ttsConfig?.voice);
  const serverTtsReady = Boolean(capabilities?.system_tts?.configured && capabilities?.system_tts?.enabled !== false);
  const systemTtsEnabled = runtimeTtsReady || serverTtsReady;
  const defaultTtsLabel = selectedVoice?.name || (selectedVoiceClone ? `${selectedVoiceClone.name} 声音克隆` : resolveDefaultTtsLabel({ runtimeTtsReady, serverTtsReady, ttsConfig, capabilities }));
  const defaultTtsDetail = resolveDefaultTtsDetail({ runtimeTtsReady, serverTtsReady, ttsConfig, capabilities });
  const runtimeAvatarReady = Boolean(!avatarConfig?.usesServerConfig && avatarConfig?.endpoint && avatarConfig?.apiKey && avatarConfig?.model);
  const serverAvatarReady = Boolean(capabilities?.avatar_render?.configured);
  const avatarRendererConfigured = runtimeAvatarReady || serverAvatarReady;
  const needsUploadedAudioAsset = voiceMode === "uploaded" && !selectedVoice?.id;
  const needsAudioAsset = !selectedVoice?.id && !systemTtsEnabled;
  const needsVoiceCloneAsset = voiceMode === "clone" && !selectedVoiceClone?.id;
  const needsVoiceCloneMiniMax = voiceMode === "clone" && !isMiniMaxTtsReady({ runtimeTtsReady, serverTtsReady, ttsConfig, capabilities });
  const needsVideoAsset = mode === "remix" && !selectedAvatar?.id;
  const needsAvatarRenderer = mode === "avatar" && !avatarRendererConfigured;
  const syncDurationWarning = mode === "avatar" && isSyncRenderer({ avatarConfig, capabilities }) && estimatedSeconds > 20;
  const aliyunDurationWarning = mode === "avatar" && isAliyunS2vRenderer({ avatarConfig, capabilities }) && estimatedSeconds > 20;
  const aliyunQualityWarning = mode === "avatar" && isAliyunS2vRenderer({ avatarConfig, capabilities });
  const aliyunVideoRetalkReady = mode === "avatar" && isAliyunVideoRetalkRenderer({ avatarConfig, capabilities });
  const recommendedMode = buildRecommendedMode({
    mode,
    estimatedSeconds,
    systemTtsEnabled,
    avatarRendererConfigured,
    hasVideoAsset: Boolean(selectedAvatar?.id),
    hasUploadedAudio: Boolean(selectedVoice?.id),
    hasVoiceClone: Boolean(selectedVoiceClone?.id),
    allAvatarCount: allAvatarOptions.length,
    syncDurationRisk: isSyncRenderer({ avatarConfig, capabilities }) && estimatedSeconds > 20,
    aliyunDurationRisk: isAliyunS2vRenderer({ avatarConfig, capabilities }) && estimatedSeconds > 20
  });
  const canConfirm = !needsUploadedAudioAsset && !needsAudioAsset && !needsVoiceCloneAsset && !needsVoiceCloneMiniMax && !needsAvatarRenderer && !needsVideoAsset;
  const uploadedAudioSubtitleRisk = voiceMode === "uploaded" && selectedVoice?.id && subtitlesEnabled;
  const waitEstimate = estimateRenderWait(estimatedSeconds, mode);
  const costExplain = explainRenderCost(estimatedSeconds, estimatedCredits, mode);
  const speedFactors = renderSpeedFactors({ mode, voiceMode, selectedVoice, selectedVoiceClone, selectedAvatar, subtitlesEnabled, isAliyunS2v: aliyunQualityWarning, isAliyunVideoRetalk: aliyunVideoRetalkReady });
  const lipSyncReadiness = buildLipSyncReadiness({
    mode,
    voiceMode,
    selectedVoice,
    selectedVoiceClone,
    selectedAvatar,
    useSystemAvatar,
    estimatedSeconds,
    avatarRendererConfigured,
    isAliyunS2v: aliyunQualityWarning,
    isAliyunVideoRetalk: aliyunVideoRetalkReady,
    syncDurationWarning,
    aliyunDurationWarning
  });
  const requiresRiskConfirm = canConfirm && lipSyncReadiness.level === "warning";
  const setupAction = resolveSetupAction({
    needsAudioAsset,
    needsVoiceCloneMiniMax,
    needsAvatarRenderer,
    needsVideoAsset,
    onNavigateAssets,
    onOpenModelConsole
  });
  const submitDisabled = (!canConfirm && !setupAction) || isCheckingPreflight || (requiresRiskConfirm && !riskAccepted);

  const runPreflight = async () => {
    setIsCheckingPreflight(true);
    try {
      const value = await preflightRenderTask({
        apiBaseUrl: appConfig.apiBaseUrl,
        userId: appConfig.userId,
        mode,
        voiceAssetId: selectedVoice?.id,
        voiceCloneAssetId: selectedVoiceClone?.id,
        avatarAssetId: selectedAvatar?.id,
        ttsConfig: !selectedVoice?.id && ttsConfig && !ttsConfig.usesServerConfig
          ? {
              baseUrl: ttsConfig.baseUrl,
              apiKey: ttsConfig.apiKey,
              model: ttsConfig.model,
              voice: ttsConfig.voice
            }
          : undefined,
        avatarConfig: mode === "avatar" && runtimeAvatarReady
          ? {
              provider: avatarConfig.provider,
              endpoint: avatarConfig.endpoint,
              apiKey: avatarConfig.apiKey,
              model: avatarConfig.model
            }
          : undefined,
        estimatedSeconds
      });
      setPreflight(value);
      return value;
    } catch (error) {
      const message = error instanceof Error ? error.message : "生成前体检失败。";
      const value = {
        ok: false,
        checks: [{ id: "preflight_error", label: "生成前体检", status: "fail", message }]
      };
      setPreflight(value);
      return value;
    } finally {
      setIsCheckingPreflight(false);
    }
  };

  useEffect(() => {
    if (isLoadingAssets) return undefined;
    const timer = window.setTimeout(() => {
      void runPreflight();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    isLoadingAssets,
    mode,
    voiceMode,
    voiceId,
    voiceCloneId,
    avatarId,
    useSystemAvatar,
    aspectRatio,
    subtitlesEnabled,
    ttsConfig?.usesServerConfig,
    ttsConfig?.baseUrl,
    ttsConfig?.model,
    ttsConfig?.voice,
    avatarConfig?.usesServerConfig,
    avatarConfig?.provider,
    avatarConfig?.endpoint,
    avatarConfig?.model
  ]);

  const confirm = async () => {
    if (selectedVoice?.id && !confirmWithUploadedAudio) {
      setConfirmWithUploadedAudio(true);
      return;
    }
    const value = await runPreflight();
    if (!value.ok) return;
    onConfirm({
      mode,
      aspectRatio,
      subtitlesEnabled,
      subtitleStyle,
      subtitleSource: voiceMode === "uploaded" && selectedVoice?.id ? "uploaded_audio" : "script",
      voiceAsset: selectedVoice,
      voiceCloneAsset: selectedVoiceClone,
      avatarAsset: selectedAvatar,
      estimatedSeconds,
      systemTtsEnabled,
      avatarRendererConfigured
    });
  };

  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/30 px-4 py-6 backdrop-blur-[3px]" onPointerDown={onClose}>
      <div className="flex max-h-[94vh] min-h-0 w-full max-w-[1160px] flex-col overflow-hidden rounded-[28px] border border-border-subtle bg-surface-card shadow-menu select-menu-enter" onPointerDown={(event) => event.stopPropagation()}>
        <div className="shrink-0 border-b border-border-subtle/70 px-5 py-4 md:px-6">
          <div className="flex items-start justify-between gap-5">
            <div className="flex min-w-0 items-start gap-4">
              <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-on-surface text-on-primary md:flex">
                <span className="material-symbols-outlined text-[24px]">movie_edit</span>
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-on-surface-variant">Render Setup</p>
                <h3 className="mt-1 text-2xl font-bold tracking-tight">生成前确认</h3>
                <p className="mt-1 max-w-[720px] text-sm leading-6 text-on-surface-variant">确认素材、声音和画幅。提交后会冻结点数，失败自动退回。</p>
              </div>
            </div>
            <button className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high" type="button" onClick={onClose}>
              <span className="material-symbols-outlined text-[21px]">close</span>
            </button>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryMetric label="口播时长" value={`${estimatedSeconds} 秒`} icon="timer" />
            <SummaryMetric label="预计等待" value={waitEstimate.label} icon="hourglass_top" hint={mode === "avatar" ? "对口型排队较慢" : "合成链路较短"} />
            <SummaryMetric label="预计冻结" value={`${estimatedCredits} 点`} icon="paid" hint="失败自动退回" />
            <SummaryMetric label="输出画幅" value={aspectRatio} icon="aspect_ratio" />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-5 py-5 md:px-6">
          <div className="mx-auto grid max-w-[1040px] gap-4">
          <div className="grid content-start gap-4">
            {initialConfig?.sourceTaskId && (
              <div className="rounded-3xl border border-primary/20 bg-primary/5 p-5">
                <div className="flex items-start gap-3">
                  <span className="material-symbols-outlined flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[21px] text-primary">history</span>
                  <div>
                    <p className="text-base font-semibold text-on-surface">已套用历史任务模板</p>
                    <p className="mt-1 text-sm leading-6 text-on-surface-variant">
                      已恢复上次的生成模式、画幅、字幕和预计时长。你可以直接提交生成，或在下面替换素材后再生成。
                    </p>
                  </div>
                </div>
              </div>
            )}

            <ConfigSection eyebrow="素材" title="选择成片方式">
              <ModeRecommendationBanner recommendation={recommendedMode} currentMode={mode} onSelect={setMode} />
              <div className="grid gap-3 md:grid-cols-3">
                <ChoiceButton icon="person_play" title="对口型数字人" text="让新音频驱动人物嘴型，需要模型。" active={mode === "avatar"} onClick={() => setMode("avatar")} />
                <ChoiceButton icon="movie" title="现有视频配音" text="只换声音不改嘴型，适合空镜/B-roll。" active={mode === "remix"} onClick={() => setMode("remix")} />
                <ChoiceButton icon="subtitles" title="无脸字幕视频" text="只使用音频和动态字幕生成。" active={mode === "faceless"} onClick={() => setMode("faceless")} />
              </div>
            </ConfigSection>

            <ConfigSection eyebrow="声音" title="选择口播声音">
              <div className="mb-4 grid gap-2 md:grid-cols-3">
                <VoiceModeButton icon="record_voice_over" title="按文案配音" text="系统朗读当前文案，最适合对口型" active={voiceMode === "tts"} onClick={() => setVoiceMode("tts")} />
                <VoiceModeButton icon="graphic_eq" title="使用现成音频" text="音频内容必须和文案一致" active={voiceMode === "uploaded"} onClick={() => setVoiceMode("uploaded")} />
                <VoiceModeButton icon="spatial_audio" title="克隆声音朗读" text="参考声音，但朗读当前文案" active={voiceMode === "clone"} onClick={() => setVoiceMode("clone")} />
              </div>
              <div className="mb-4 rounded-2xl border border-primary/15 bg-primary/5 px-4 py-3 text-sm leading-6 text-on-surface-variant">
                {voiceMode === "uploaded" && selectedVoice?.id
                  ? `当前会使用「${selectedVoice.name}」这段现成音频驱动口型。它不会重新朗读当前文案；只有音频内容、文案和视频人物一致时，口型和字幕才会对上。`
                  : voiceMode === "clone"
                    ? "当前会用参考音频克隆声音，再按上方文案重新合成口播。参考音频建议 10-60 秒、干净人声、少背景音乐；目前支持 MiniMax Speech。"
                    : "当前会按上方文案自动合成口播音频，再用这段音频驱动视频。"}
              </div>
              {selectedVoice?.id && confirmWithUploadedAudio && (
                <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                  请再点一次提交确认使用现成音频。若这段音频不是当前文案内容，成片口型会跟着音频走，字幕会跟着文案走，看起来就会错位。
                </div>
              )}
              {isLoadingAssets && <p className="rounded-xl bg-surface-container-low px-4 py-3 text-sm text-on-surface-variant">正在读取素材库...</p>}
              {!isLoadingAssets && (
                <>
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <button className={`inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold transition-all ${favoritesOnly ? "bg-on-surface text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => setFavoritesOnly((current) => !current)}>
                      <span className="material-symbols-outlined text-[17px]" style={favoritesOnly ? { fontVariationSettings: "'FILL' 1" } : undefined}>star</span>
                      {favoritesOnly ? "只看收藏" : `收藏库 ${favoriteCount}`}
                    </button>
                    <button className="inline-flex h-10 items-center gap-2 rounded-xl bg-surface-container-low px-3 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={onNavigateAssets}>
                      <span className="material-symbols-outlined text-[17px]">inventory_2</span>
                      素材库
                    </button>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    {voiceMode === "uploaded" && (
                      <AssetSelect label="现成音频素材" value={voiceId} options={voiceOptions} empty={favoritesOnly ? "收藏库暂无音频" : "请选择与文案一致的音频"} onChange={setVoiceId} />
                    )}
                    {voiceMode === "clone" && (
                      <AssetSelect label="声音克隆参考音频" value={voiceCloneId} options={voiceOptions} empty={favoritesOnly ? "收藏库暂无音频" : "请选择参考音频"} onChange={setVoiceCloneId} />
                    )}
                    {voiceMode === "tts" && (
                      <div className="rounded-2xl border border-border-subtle/70 bg-surface-container-low px-4 py-3">
                        <p className="text-sm font-semibold text-on-surface">按文案配音</p>
                        <p className="mt-1 text-sm leading-6 text-on-surface-variant">{defaultTtsDetail}</p>
                      </div>
                    )}
                    {mode === "avatar" && (
                      <SystemAvatarToggle
                        active={useSystemAvatar}
                        onUseSystem={() => {
                          setUseSystemAvatar(true);
                          setAvatarId("");
                        }}
                        onUseCustom={() => {
                          setUseSystemAvatar(false);
                          setAvatarId((current) => current || avatarOptions[0]?.id || allAvatarOptions[0]?.id || "");
                        }}
                      />
                    )}
                    <AssetSelect label={mode === "avatar" ? "自定义对口型视频" : "画面视频素材"} value={avatarId} options={avatarOptions} empty={favoritesOnly ? "收藏库暂无视频" : "暂无视频素材"} onChange={(value) => { setUseSystemAvatar(false); setAvatarId(value); }} disabled={mode === "faceless" || (mode === "avatar" && useSystemAvatar)} />
                  </div>
                </>
              )}
              {mode === "remix" && !selectedAvatar?.id && (
                <button className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary" type="button" onClick={onNavigateAssets}>
                  <span className="material-symbols-outlined text-[18px]">video_call</span>
                  去素材库上传视频
                </button>
              )}
              {needsAudioAsset && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-800">
                  当前还没有可用的按文案配音。请先在模型控制台配置 TTS，或选择一段已经和文案匹配的现成音频。
                </div>
              )}
              {needsVoiceCloneAsset && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
                  声音克隆需要先选择一段参考音频。建议使用 10-60 秒清晰人声，背景音乐越少越好。
                </div>
              )}
              {needsVoiceCloneMiniMax && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
                  声音克隆当前只支持 MiniMax Speech。请在模型控制台把配音模型切换到 MiniMax，并保存 API Key。
                </div>
              )}
              {syncDurationWarning && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <span>当前 Sync 对口型套餐只适合 20 秒以内的音频。本次仍可提交，系统会优先生成前 20 秒左右的对口型 demo 成片。</span>
                    {onUseShortScript && (
                      <button className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-700 px-3 text-sm font-semibold text-white transition-all hover:bg-amber-800" type="button" onClick={onUseShortScript}>
                        <span className="material-symbols-outlined text-[17px]">compress</span>
                        改成 15 秒
                      </button>
                    )}
                  </div>
                </div>
              )}
              {aliyunQualityWarning && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
                  当前选择的是阿里首帧数字人：系统会截取视频首帧做人像驱动，不会保留原视频动作，也不是精准逐帧 lip-sync。它适合低成本 demo；如果你要嘴型更准，请切换到 Sync、Vidu 或 Magic Hour。
                </div>
              )}
              {aliyunDurationWarning && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <span>阿里数字人当前按 20 秒内音频更稳。本次仍可提交，系统会自动截取前 20 秒左右先生成 demo 成片。</span>
                    {onUseShortScript && (
                      <button className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-700 px-3 text-sm font-semibold text-white transition-all hover:bg-amber-800" type="button" onClick={onUseShortScript}>
                        <span className="material-symbols-outlined text-[17px]">compress</span>
                        改成 15 秒
                      </button>
                    )}
                  </div>
                </div>
              )}
            </ConfigSection>
          </div>

          <aside className="grid content-start gap-4">
            <ConfigSection eyebrow="画幅" title="输出设置" compact>
              <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-1">
                {["9:16", "1:1", "16:9"].map((ratio) => (
                  <AspectButton key={ratio} ratio={ratio} active={aspectRatio === ratio} onClick={() => setAspectRatio(ratio)} />
                ))}
              </div>
              <button className={`mt-3 flex min-h-[56px] w-full items-center justify-between rounded-2xl border px-4 text-left transition-all ${subtitlesEnabled ? "border-primary bg-surface-container-low" : "border-border-subtle bg-white"}`} type="button" onClick={() => setSubtitlesEnabled((current) => !current)}>
                <span>
                  <span className="block text-sm font-semibold text-on-surface">动态字幕</span>
                  <span className="block text-xs leading-5 text-on-surface-variant">适合电商口播，增强静音播放可读性。</span>
                </span>
                <span className="material-symbols-outlined text-[24px]">{subtitlesEnabled ? "toggle_on" : "toggle_off"}</span>
              </button>
              {subtitlesEnabled && (
                <details className="mt-3 rounded-2xl bg-surface-container-low px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-on-surface-variant">
                    <span>字幕样式</span>
                    <span className="material-symbols-outlined text-[18px]">expand_more</span>
                  </summary>
                  <div className="mt-3 grid gap-2">
                    {subtitleStyleOptions().map((style) => (
                      <SubtitleStyleButton key={style.value} option={style} active={subtitleStyle === style.value} onClick={() => setSubtitleStyle(style.value)} />
                    ))}
                  </div>
                </details>
              )}
              {uploadedAudioSubtitleRisk && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
                  你当前选择的是现成音频。字幕会优先跟随这段音频生成，不再按当前文案硬套时间轴；如果音频不是当前文案的清晰口播，建议切回按文案配音或克隆声音朗读。
                </div>
              )}
            </ConfigSection>

            {requiresRiskConfirm && (
              <button className={`flex w-full items-start gap-3 rounded-[22px] border p-4 text-left transition-all ${riskAccepted ? "border-amber-300 bg-amber-50 text-amber-950 ring-2 ring-amber-100" : "border-border-subtle/70 bg-white hover:bg-surface-container-low"}`} type="button" onClick={() => setRiskAccepted((current) => !current)}>
                <span className={`material-symbols-outlined mt-0.5 text-[22px] ${riskAccepted ? "text-amber-700" : "text-on-surface-variant"}`}>{riskAccepted ? "check_circle" : "radio_button_unchecked"}</span>
                <span className="min-w-0">
                  <span className="block text-base font-semibold text-on-surface">我知道这是风险模式，仍然生成 demo</span>
                  <span className="mt-1 block text-sm leading-6 text-on-surface-variant">适合今天先跑流程；如果要更准的交付成片，建议先按上方提示调整素材、时长或模型。</span>
                </span>
              </button>
            )}

            <GenerationReadinessPanel
              lipSyncReadiness={lipSyncReadiness}
              preflight={preflight}
              loading={isCheckingPreflight}
              onNavigateAssets={onNavigateAssets}
              onOpenModelConsole={onOpenModelConsole}
            />

            <details className="rounded-[22px] border border-border-subtle/70 bg-white p-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <span>
                  <span className="block text-base font-semibold text-on-surface">当前配置明细</span>
                  <span className="mt-1 block text-sm text-on-surface-variant">确认实际会使用的音频、视频和对口型模型。</span>
                </span>
                <span className="material-symbols-outlined text-[20px] text-on-surface-variant">expand_more</span>
              </summary>
              <div className="mt-4">
                <div className="rounded-[22px] bg-surface-container-low p-4">
                  <h4 className="text-base font-semibold text-on-surface">当前配置</h4>
                  <div className="mt-4 grid gap-3">
                    <CurrentLine icon="graphic_eq" label="音频" value={defaultTtsLabel} />
                    {!selectedVoice?.id && (
                      <p className={`-mt-1 pl-9 text-xs leading-5 ${systemTtsEnabled ? "text-emerald-700" : "text-amber-700"}`}>
                        {defaultTtsDetail}
                      </p>
                    )}
                    <CurrentLine icon={mode === "faceless" ? "subtitles" : "movie"} label="视频" value={videoLabel} />
                    {mode === "remix" && (
                      <p className="-mt-1 pl-9 text-xs leading-5 text-emerald-700">只替换声音，不会让人物嘴型匹配新文案。</p>
                    )}
                    {mode === "avatar" && (
                      <p className={`-mt-1 pl-9 text-xs leading-5 ${avatarRendererConfigured ? "text-emerald-700" : "text-amber-700"}`}>
                        {avatarRendererConfigured ? `对口型模型：${runtimeAvatarReady ? avatarConfig?.model || "已配置" : capabilities?.avatar_render?.model || "服务端配置"}` : "对口型模型未配置"}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </details>
          </aside>
          </div>
        </div>

        <div className="shrink-0 border-t border-border-subtle/70 bg-surface-card/95 px-5 py-4 backdrop-blur-xl md:px-6">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-on-surface">{!canConfirm ? "还有配置需要处理" : requiresRiskConfirm && !riskAccepted ? "请先确认风险后再生成" : "配置已就绪，可以提交生成"}</p>
              <p className="mt-1 text-xs leading-5 text-on-surface-variant">预计 {waitEstimate.label} · 先冻结 {estimatedCredits} 点，失败自动退回</p>
              <p className="mt-0.5 text-xs leading-5 text-on-surface-variant">{costExplain}</p>
              {!canConfirm && (
                <p className="mt-1 text-sm leading-6 text-error-red">
                  {needsUploadedAudioAsset ? "请先选择一段现成音频，或切回按文案配音。" : needsVoiceCloneAsset ? "请先选择一段声音克隆参考音频。" : needsVoiceCloneMiniMax ? "声音克隆需要先配置 MiniMax Speech。" : needsAudioAsset ? "请先配置系统配音，或选择一段已经和文案匹配的现成音频。" : needsVideoAsset ? "请先选择一段视频素材。" : needsAvatarRenderer ? "请先配置视频生成/对口型模型。" : "请检查生成配置。"}
                </p>
              )}
            </div>
            <button className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-base font-semibold text-on-primary transition-all hover:bg-primary-container disabled:cursor-not-allowed disabled:bg-surface-container-high disabled:text-on-surface-variant md:w-auto md:min-w-[180px]" type="button" onClick={setupAction ? setupAction.onClick : confirm} disabled={submitDisabled}>
              <span className={`material-symbols-outlined text-[20px] ${isCheckingPreflight ? "animate-spin" : ""}`}>{isCheckingPreflight ? "sync" : setupAction ? setupAction.icon : "fact_check"}</span>
              {isCheckingPreflight ? "正在检查..." : setupAction ? setupAction.label : requiresRiskConfirm && !riskAccepted ? "先确认风险" : "提交生成"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PreflightPanel({ result, loading, onNavigateAssets, onOpenModelConsole, flush = false, compact = false }) {
  const shellClass = flush ? "" : "mt-4 ";
  const panelClass = flush ? "" : "rounded-2xl border border-border-subtle bg-white p-4 ";
  if (loading) {
    return (
      <div className={`${shellClass}${panelClass}text-sm text-on-surface-variant`}>
        <div className="flex items-start gap-2.5">
          <span className="material-symbols-outlined animate-spin text-[18px]">sync</span>
          <div>
            <p className="font-semibold text-on-surface">正在自动体检</p>
            <p className="mt-1 leading-5">正在检查默认配音、视频生成模型、素材状态和公网访问。</p>
          </div>
        </div>
      </div>
    );
  }
  if (!result?.checks?.length) {
    return (
      <div className={`${shellClass}${panelClass}`}>
        <div className="flex items-start gap-2.5">
          <span className="material-symbols-outlined text-[18px] text-on-surface-variant">fact_check</span>
          <div>
            <p className="text-sm font-semibold text-on-surface">生成前自动体检</p>
            <p className="mt-1 text-xs leading-5 text-on-surface-variant">选择素材后会自动检查默认配音、对口型模型、素材状态和公网访问。</p>
          </div>
        </div>
      </div>
    );
  }
  const failed = result.checks.filter((check) => check.status === "fail").length;
  const warnings = result.checks.filter((check) => check.status === "warning").length;
  const passed = result.checks.filter((check) => check.status === "pass").length;
  return (
    <div className={`${shellClass}${panelClass}`}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-on-surface">生成前自动体检</p>
          <p className="mt-1 text-xs text-on-surface-variant">{passed} 项通过 · {warnings} 项提醒 · {failed} 项需处理</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${result.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-error-red"}`}>{result.ok ? "可生成" : "需处理"}</span>
      </div>
      <div className="mt-3 grid gap-2">
        {(compact ? orderPreflightChecks(result.checks).slice(0, 4) : orderPreflightChecks(result.checks)).map((check) => (
          <div key={check.id} className="flex gap-2 rounded-xl bg-surface-container-low px-3 py-2">
            <span className={`material-symbols-outlined mt-0.5 text-[18px] ${check.status === "pass" ? "text-emerald-700" : check.status === "warning" ? "text-amber-700" : "text-error-red"}`}>{check.status === "pass" ? "check_circle" : check.status === "warning" ? "warning" : "error"}</span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-on-surface">{check.label}</p>
              <p className={`${compact ? "line-clamp-2" : ""} mt-0.5 text-xs leading-5 text-on-surface-variant`}>{check.message}</p>
            </div>
            <PreflightAction check={check} onNavigateAssets={onNavigateAssets} onOpenModelConsole={onOpenModelConsole} />
          </div>
        ))}
        {compact && result.checks.length > 4 && (
          <p className="rounded-xl bg-surface-container-low px-3 py-2 text-xs text-on-surface-variant">还有 {result.checks.length - 4} 项已收起，提交前会完整校验。</p>
        )}
      </div>
    </div>
  );
}

function GenerationReadinessPanel({ lipSyncReadiness, preflight, loading, onNavigateAssets, onOpenModelConsole }) {
  const preflightChecks = Array.isArray(preflight?.checks) ? orderPreflightChecks(preflight.checks) : [];
  const failed = preflightChecks.filter((check) => check.status === "fail");
  const warnings = preflightChecks.filter((check) => check.status === "warning");
  const passed = preflightChecks.filter((check) => check.status === "pass");
  const lipSyncCheck = {
    id: "lip_sync_readiness",
    label: "口型匹配",
    status: lipSyncReadiness.level === "blocked" ? "fail" : lipSyncReadiness.level === "warning" ? "warning" : "pass",
    message: lipSyncReadiness.summary,
    points: lipSyncReadiness.points
  };
  const visibleChecks = [lipSyncCheck, ...failed, ...warnings].slice(0, 5);
  const ready = lipSyncCheck.status !== "fail" && preflight?.ok === true;
  const blocked = lipSyncCheck.status === "fail" || failed.length > 0;
  const meta = generationReadinessMeta({ loading, ready, blocked, warnings: warnings.length, lipStatus: lipSyncCheck.status });

  return (
    <section className={`rounded-[24px] border p-5 ${meta.panelClass}`}>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <span className={`inline-flex rounded-full px-3 py-1.5 text-sm font-semibold ${meta.badgeClass}`}>{meta.badge}</span>
          <h4 className="mt-3 text-xl font-bold text-on-surface">{meta.title}</h4>
          <p className="mt-2 text-sm leading-6 text-on-surface-variant">{meta.message}</p>
        </div>
        <div className="grid shrink-0 grid-cols-3 gap-2 rounded-2xl bg-white/70 p-2 text-center">
          <ReadinessCount label="通过" value={passed.length + (lipSyncCheck.status === "pass" ? 1 : 0)} tone="pass" />
          <ReadinessCount label="提醒" value={warnings.length + (lipSyncCheck.status === "warning" ? 1 : 0)} tone="warning" />
          <ReadinessCount label="阻断" value={failed.length + (lipSyncCheck.status === "fail" ? 1 : 0)} tone="fail" />
        </div>
      </div>

      <div className="mt-4 grid gap-3">
        {loading && (
          <div className="flex gap-3 rounded-2xl bg-white/70 p-4">
            <span className="material-symbols-outlined animate-spin text-[20px] text-on-surface-variant">sync</span>
            <div>
              <p className="text-sm font-semibold text-on-surface">正在自动检查</p>
              <p className="mt-1 text-sm leading-6 text-on-surface-variant">正在确认配音、视频素材、公网地址和对口型模型。</p>
            </div>
          </div>
        )}
        {!loading && visibleChecks.map((check) => (
          <ReadinessActionRow key={check.id} check={check} onNavigateAssets={onNavigateAssets} onOpenModelConsole={onOpenModelConsole} />
        ))}
        {!loading && !visibleChecks.length && (
          <ReadinessActionRow check={{ id: "ready", label: "生成链路", status: "pass", message: "关键配置都已通过。建议先生成一条 15-30 秒样片检查真实口型和字幕效果。" }} />
        )}
      </div>
    </section>
  );
}

function generationReadinessMeta({ loading, ready, blocked, warnings, lipStatus }) {
  if (loading) {
    return {
      badge: "检查中",
      title: "正在确认能不能生成",
      message: "选择变更后会自动重新检查，不需要你手动刷新。",
      panelClass: "border-border-subtle bg-surface-container-low",
      badgeClass: "bg-white text-on-surface-variant"
    };
  }
  if (blocked) {
    return {
      badge: "暂不能提交",
      title: "还有生成前必须处理的问题",
      message: "先处理阻断项，再提交生成，可以避免点数冻结后立刻失败。",
      panelClass: "border-red-100 bg-red-50",
      badgeClass: "bg-white text-error-red"
    };
  }
  if (lipStatus === "warning" || warnings > 0) {
    return {
      badge: "可跑 demo",
      title: "能生成，但效果或上线条件需要注意",
      message: "今天跑样片可以继续；如果要交付给真实用户，建议先按下面提示优化。",
      panelClass: "border-amber-200 bg-amber-50",
      badgeClass: "bg-white text-amber-700"
    };
  }
  if (ready) {
    return {
      badge: "可提交",
      title: "配置已就绪，可以生成视频",
      message: "当前链路会按文案生成音频，再进入视频和字幕处理。",
      panelClass: "border-emerald-100 bg-emerald-50",
      badgeClass: "bg-white text-emerald-700"
    };
  }
  return {
    badge: "待检查",
    title: "等待自动体检结果",
    message: "选择素材后会自动确认默认配音、对口型模型、素材状态和公网访问。",
    panelClass: "border-border-subtle bg-surface-container-low",
    badgeClass: "bg-white text-on-surface-variant"
  };
}

function ReadinessCount({ label, value, tone }) {
  const toneClass = tone === "pass" ? "text-emerald-700" : tone === "fail" ? "text-error-red" : "text-amber-700";
  return (
    <div className="min-w-[58px] rounded-xl bg-white px-2.5 py-2">
      <p className={`text-xl font-bold ${toneClass}`}>{value}</p>
      <p className="mt-0.5 whitespace-nowrap text-[11px] font-semibold text-on-surface-variant">{label}</p>
    </div>
  );
}

function ReadinessActionRow({ check, onNavigateAssets, onOpenModelConsole }) {
  const meta = checkStatusMeta(check.status);
  return (
    <div className="flex gap-3 rounded-2xl bg-white/75 p-4">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[19px] ${meta.iconClass}`}>{meta.icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-on-surface">{check.label}</p>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${meta.badgeClass}`}>{meta.label}</span>
        </div>
        <p className="mt-1 text-sm leading-6 text-on-surface-variant">{check.message}</p>
        {Array.isArray(check.points) && check.points.length > 0 && (
          <div className="mt-2 grid gap-1.5">
            {check.points.slice(0, 2).map((point) => (
              <p key={point} className="flex gap-1.5 text-xs leading-5 text-on-surface-variant">
                <span className="material-symbols-outlined mt-0.5 text-[14px]">arrow_right_alt</span>
                <span>{point}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <PreflightAction check={check} onNavigateAssets={onNavigateAssets} onOpenModelConsole={onOpenModelConsole} />
    </div>
  );
}

function LipSyncReadinessPanel({ readiness }) {
  const toneClass = readiness.level === "good"
    ? "border-emerald-100 bg-emerald-50 text-emerald-900"
    : readiness.level === "blocked"
      ? "border-red-100 bg-red-50 text-red-950"
      : "border-amber-200 bg-amber-50 text-amber-950";
  const badgeClass = readiness.level === "good"
    ? "bg-emerald-100 text-emerald-800"
    : readiness.level === "blocked"
      ? "bg-red-100 text-red-800"
      : "bg-amber-100 text-amber-800";
  return (
    <section className={`rounded-[22px] border p-4 ${toneClass}`}>
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined mt-0.5 text-[22px]">{readiness.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-base font-semibold">口型匹配预检</h4>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badgeClass}`}>{readiness.badge}</span>
          </div>
          <p className="mt-2 text-sm leading-6 opacity-90">{readiness.summary}</p>
          <div className="mt-3 grid gap-2">
            {readiness.points.map((point) => (
              <div key={point} className="flex gap-2 rounded-xl bg-white/60 px-3 py-2 text-xs leading-5">
                <span className="material-symbols-outlined mt-0.5 text-[15px]">arrow_right_alt</span>
                <span>{point}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function resolveSetupAction({ needsAudioAsset, needsVoiceCloneMiniMax, needsAvatarRenderer, needsVideoAsset, onNavigateAssets, onOpenModelConsole }) {
  if ((needsAudioAsset || needsVoiceCloneMiniMax) && onOpenModelConsole) {
    return {
      icon: "record_voice_over",
      label: "去配置配音",
      onClick: () => onOpenModelConsole("tts")
    };
  }
  if (needsAvatarRenderer && onOpenModelConsole) {
    return {
      icon: "person_play",
      label: "去配置对口型",
      onClick: () => onOpenModelConsole("avatar")
    };
  }
  if (needsVideoAsset && onNavigateAssets) {
    return {
      icon: "video_call",
      label: "去上传视频",
      onClick: onNavigateAssets
    };
  }
  return null;
}

function orderPreflightChecks(checks = []) {
  return [...checks].sort((a, b) => checkStatusWeight(a.status) - checkStatusWeight(b.status));
}

function checkStatusWeight(status) {
  if (status === "fail") return 0;
  if (status === "warning") return 1;
  return 2;
}

function checkStatusMeta(status) {
  if (status === "pass") {
    return {
      label: "通过",
      icon: "check_circle",
      iconClass: "bg-emerald-50 text-emerald-700",
      badgeClass: "bg-emerald-50 text-emerald-700"
    };
  }
  if (status === "warning") {
    return {
      label: "注意",
      icon: "warning",
      iconClass: "bg-amber-50 text-amber-700",
      badgeClass: "bg-amber-50 text-amber-700"
    };
  }
  return {
    label: "需处理",
    icon: "error",
    iconClass: "bg-red-50 text-error-red",
    badgeClass: "bg-red-50 text-error-red"
  };
}

function ModeRecommendationBanner({ recommendation, currentMode, onSelect }) {
  if (!recommendation) return null;
  const selected = recommendation.mode === currentMode;
  return (
    <div className="mb-4 rounded-2xl border border-primary/15 bg-primary/5 px-4 py-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 gap-3">
          <span className="material-symbols-outlined mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[20px] text-primary">{recommendation.icon}</span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-on-surface">推荐：{recommendation.title}</p>
            <p className="mt-1 text-sm leading-6 text-on-surface-variant">{recommendation.message}</p>
          </div>
        </div>
        <button className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-all ${selected ? "bg-white text-on-surface-variant" : "bg-primary text-on-primary hover:bg-primary-container"}`} type="button" onClick={() => onSelect(recommendation.mode)} disabled={selected}>
          <span className="material-symbols-outlined text-[17px]">{selected ? "check_circle" : "arrow_forward"}</span>
          {selected ? "已选择" : "切换"}
        </button>
      </div>
    </div>
  );
}

function buildRecommendedMode({ mode, estimatedSeconds, systemTtsEnabled, avatarRendererConfigured, hasVideoAsset, hasUploadedAudio, hasVoiceClone, allAvatarCount, syncDurationRisk, aliyunDurationRisk }) {
  if (!systemTtsEnabled && !hasUploadedAudio && !hasVoiceClone) {
    return {
      mode: "faceless",
      title: "先用无脸字幕视频跑通流程",
      icon: "subtitles",
      message: "当前还没有可用配音或音频素材。先补 TTS 或上传音频；如果只是看流程，无脸模式最容易排查。"
    };
  }
  if (avatarRendererConfigured && (hasVideoAsset || allAvatarCount > 0) && estimatedSeconds <= 30 && !syncDurationRisk && !aliyunDurationRisk) {
    return {
      mode: "avatar",
      title: "对口型数字人",
      icon: "person_play",
      message: "当前有视频素材和对口型模型，适合直接生成电商口播 demo。"
    };
  }
  if (avatarRendererConfigured && (hasVideoAsset || allAvatarCount > 0) && estimatedSeconds > 30) {
    return {
      mode: "avatar",
      title: "对口型数字人，但建议缩短文案",
      icon: "timer",
      message: "链路可用，但口播偏长。可以先生成 demo；追求稳定时建议缩到 15-30 秒。"
    };
  }
  if (!avatarRendererConfigured && hasVideoAsset) {
    return {
      mode: "remix",
      title: "现有视频配音",
      icon: "movie",
      message: "当前缺对口型模型，但已有视频素材。先用现有视频配音跑 demo，后续再接对口型。"
    };
  }
  if (hasUploadedAudio && hasVideoAsset) {
    return {
      mode: "remix",
      title: "现有视频配音",
      icon: "graphic_eq",
      message: "你已经选择了现成音频和视频素材。若不追求嘴型同步，用配音模式最快。"
    };
  }
  if (!hasVideoAsset && !avatarRendererConfigured) {
    return {
      mode: "faceless",
      title: "无脸字幕视频",
      icon: "bolt",
      message: "当前没有可用视频素材或对口型模型。无脸字幕模式最适合先验证文案和配音。"
    };
  }
  return {
    mode: mode || "avatar",
    title: modeLabel(mode || "avatar"),
    icon: mode === "faceless" ? "subtitles" : mode === "remix" ? "movie" : "person_play",
    message: "当前配置可以继续按已选模式生成。提交前建议确认下方生成可行性。"
  };
}

function modeLabel(value) {
  if (value === "faceless") return "无脸字幕视频";
  if (value === "remix") return "现有视频配音";
  return "对口型数字人";
}

function isSyncRenderer({ avatarConfig, capabilities }) {
  if (avatarConfig && !avatarConfig.usesServerConfig && avatarConfig.endpoint && avatarConfig.model) {
    return (avatarConfig.provider || "sync").toLowerCase() === "sync";
  }
  const provider = capabilities?.avatar_render?.provider || "";
  return provider ? provider.toLowerCase() === "sync" : true;
}

function isAliyunS2vRenderer({ avatarConfig, capabilities }) {
  if (avatarConfig && !avatarConfig.usesServerConfig && avatarConfig.endpoint && avatarConfig.model) {
    return ["aliyun-s2v", "wan-s2v"].includes((avatarConfig.provider || "").toLowerCase());
  }
  const provider = capabilities?.avatar_render?.provider || "";
  return ["aliyun-s2v", "wan-s2v"].includes(provider.toLowerCase());
}

function isAliyunVideoRetalkRenderer({ avatarConfig, capabilities }) {
  if (avatarConfig && !avatarConfig.usesServerConfig && avatarConfig.endpoint && avatarConfig.model) {
    return ["aliyun-videoretalk", "videoretalk"].includes((avatarConfig.provider || "").toLowerCase());
  }
  const provider = capabilities?.avatar_render?.provider || "";
  return ["aliyun-videoretalk", "videoretalk"].includes(provider.toLowerCase());
}

function PreflightAction({ check, onNavigateAssets, onOpenModelConsole }) {
  if (check.status === "pass") return null;
  const action = preflightActionForCheck(check);
  if (!action) return null;
  const handleClick = () => {
    if (action.type === "assets") onNavigateAssets?.();
    if (action.type === "model_console") onOpenModelConsole?.(action.tab);
  };
  const canRun = action.type === "assets" ? Boolean(onNavigateAssets) : Boolean(onOpenModelConsole);
  if (!canRun) return null;
  return (
    <button className="shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-on-surface transition-all hover:bg-surface-card" type="button" onClick={handleClick}>
      {action.label}
    </button>
  );
}

function preflightActionForCheck(check) {
  const id = check.id || "";
  const text = `${check.label || ""} ${check.message || ""}`;
  if (/tts|配音|口播|音频配置|OPENAI_TTS/i.test(`${id} ${text}`)) {
    return { type: "model_console", tab: "tts", label: "去配置" };
  }
  if (/avatar_model|对口型|视频生成|Sync|AVATAR_RENDER/i.test(`${id} ${text}`)) {
    return { type: "model_console", tab: "avatar", label: "去配置" };
  }
  if (/asset|public_url|素材|公网|视频素材|音频素材/i.test(`${id} ${text}`)) {
    return { type: "assets", label: "去素材库" };
  }
  return null;
}

function ConfigSection({ eyebrow, title, children, compact = false }) {
  return (
    <section className={`rounded-[22px] border border-border-subtle/70 bg-white ${compact ? "p-4" : "p-5"}`}>
      <div className="flex items-center gap-2">
        {eyebrow && <span className="rounded-full bg-surface-container-low px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-on-surface-variant">{eyebrow}</span>}
        <h4 className="text-base font-semibold text-on-surface">{title}</h4>
      </div>
      <div className={compact ? "mt-3" : "mt-4"}>{children}</div>
    </section>
  );
}

function ChoiceButton({ icon, title, text, active, onClick, compact = false }) {
  return (
    <button className={`flex min-h-[96px] items-start gap-3 rounded-2xl border p-4 text-left transition-all ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white hover:bg-surface-container-low"} ${compact ? "min-h-[84px]" : ""}`} type="button" onClick={onClick}>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[20px] ${active ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface"}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-base font-semibold text-on-surface">{title}</span>
        <span className="mt-1 block text-sm leading-5 text-on-surface-variant">{text}</span>
      </span>
    </button>
  );
}

function VoiceModeButton({ icon, title, text, active, onClick }) {
  return (
    <button className={`flex min-h-[78px] items-center gap-3 rounded-2xl border p-3 text-left transition-all ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white hover:bg-surface-container-low"}`} type="button" onClick={onClick}>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[21px] ${active ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface"}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-on-surface">{title}</span>
        <span className="mt-0.5 block text-xs leading-5 text-on-surface-variant">{text}</span>
      </span>
    </button>
  );
}

function SystemAvatarToggle({ active, onUseSystem, onUseCustom }) {
  return (
    <div className={`rounded-2xl border px-4 py-3 transition-all ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-on-surface">系统数字人模板</p>
          <p className="mt-1 text-xs leading-5 text-on-surface-variant">不上传视频也能生成，系统会自动选择可用的默认人物模板。</p>
        </div>
        <span className="material-symbols-outlined text-[22px] text-primary">{active ? "check_circle" : "smart_display"}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button className={`h-9 rounded-xl text-sm font-semibold transition-all ${active ? "bg-on-surface text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={onUseSystem}>
          用系统模板
        </button>
        <button className={`h-9 rounded-xl text-sm font-semibold transition-all ${!active ? "bg-on-surface text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={onUseCustom}>
          自定义视频
        </button>
      </div>
    </div>
  );
}

function isMiniMaxTtsReady({ runtimeTtsReady, serverTtsReady, ttsConfig, capabilities }) {
  if (runtimeTtsReady) return /minimax/i.test(ttsConfig?.baseUrl || "") || /^speech-/i.test(ttsConfig?.model || "");
  if (serverTtsReady) return /minimax/i.test(capabilities?.system_tts?.base_url || "") || /^speech-/i.test(capabilities?.system_tts?.model || "");
  return false;
}

function SummaryMetric({ label, value, icon, hint }) {
  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-surface-container-low px-3.5 py-3">
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined mt-0.5 text-[20px] text-on-surface-variant">{icon}</span>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-on-surface-variant">{label}</p>
          <p className="mt-0.5 truncate text-lg font-bold text-on-surface">{value}</p>
          {hint && <p className="mt-1 truncate text-xs text-on-surface-variant">{hint}</p>}
        </div>
      </div>
    </div>
  );
}

function AspectButton({ ratio, active, onClick }) {
  const meta = ratio === "9:16"
    ? { icon: "stay_current_portrait", label: "竖屏口播", text: "抖音 / 快手 / 视频号" }
    : ratio === "1:1"
      ? { icon: "crop_square", label: "方形信息流", text: "商城 / 图文流" }
      : { icon: "crop_16_9", label: "横屏素材", text: "横版视频 / 展示页" };
  return (
    <button className={`flex min-h-[66px] items-center gap-3 rounded-2xl border px-4 text-left transition-all ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white hover:bg-surface-container-low"}`} type="button" onClick={onClick}>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[21px] ${active ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface"}`}>{meta.icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-on-surface">{ratio} · {meta.label}</span>
        <span className="mt-0.5 block truncate text-xs text-on-surface-variant">{meta.text}</span>
      </span>
    </button>
  );
}

function SubtitleStyleButton({ option, active, onClick }) {
  return (
    <button className={`rounded-2xl border p-2.5 text-left transition-all ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white hover:bg-surface-container-low"}`} type="button" onClick={onClick}>
      <div className={`flex min-h-[50px] items-end justify-center rounded-xl px-3 pb-2 ${option.previewClass}`}>
        <span className={option.textClass}>{option.sample}</span>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-on-surface">{option.label}</span>
        {active && <span className="material-symbols-outlined text-[17px] text-primary">check_circle</span>}
      </div>
      <p className="mt-0.5 text-[11px] leading-4 text-on-surface-variant">{option.desc}</p>
    </button>
  );
}

function subtitleStyleOptions() {
  return [
    {
      value: "commerce_pop",
      label: "电商高亮",
      desc: "默认推荐，关键词更醒目。",
      sample: "今天这款真的很省心",
      previewClass: "bg-[#101010]",
      textClass: "rounded-md bg-white px-2 py-1 text-[12px] font-black text-[#111] shadow-[0_2px_0_#ffd84d]"
    },
    {
      value: "clean_white",
      label: "清爽白字",
      desc: "适合真人口播和测评。",
      sample: "真实体验给你讲清楚",
      previewClass: "bg-[#3b4856]",
      textClass: "text-[12px] font-bold text-white [text-shadow:0_2px_6px_rgba(0,0,0,.75)]"
    },
    {
      value: "black_gold",
      label: "黑金重点",
      desc: "适合高客单和质感商品。",
      sample: "质感和实用都在线",
      previewClass: "bg-[#17130a]",
      textClass: "rounded-md border border-[#f4c95d] bg-black/70 px-2 py-1 text-[12px] font-black text-[#f8d66b]"
    },
    {
      value: "live_bold",
      label: "直播大字",
      desc: "强可读，适合卖点冲刺。",
      sample: "限时福利别错过",
      previewClass: "bg-[#fff2f2]",
      textClass: "text-[13px] font-black text-[#e11d48] [text-shadow:0_1px_0_#fff]"
    }
  ];
}

function CurrentLine({ icon, label, value }) {
  return (
    <div className="flex items-center gap-3">
      <span className="material-symbols-outlined flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface-container-low text-[17px] text-on-surface-variant">{icon}</span>
      <p className="min-w-0 flex-1 text-sm text-on-surface-variant">
        <span className="font-semibold text-on-surface">{label}：</span>
        <span className="truncate align-bottom">{value}</span>
      </p>
    </div>
  );
}

function resolveDefaultTtsLabel({ runtimeTtsReady, serverTtsReady, ttsConfig, capabilities }) {
  if (runtimeTtsReady) return ttsProviderLabel(ttsConfig);
  if (serverTtsReady) return "服务端默认配音";
  return "默认配音未启用";
}

function resolveDefaultTtsDetail({ runtimeTtsReady, serverTtsReady, ttsConfig, capabilities }) {
  if (runtimeTtsReady) return `默认配音：${ttsProviderLabel(ttsConfig)} · ${ttsConfig.model || "TTS 模型"}`;
  if (serverTtsReady) return `默认配音：${capabilities?.system_tts?.model || "服务端 TTS"}`;
  return "默认配音未启用，请配置 TTS 或选择上传音频。";
}

function ttsProviderLabel(ttsConfig) {
  const baseUrl = String(ttsConfig?.baseUrl || "").toLowerCase();
  const model = String(ttsConfig?.model || "").toLowerCase();
  if (baseUrl.includes("minimax") || model.startsWith("speech-")) return "MiniMax 配音";
  if (baseUrl.includes("dashscope") || model.startsWith("qwen")) return "阿里百炼配音";
  if (baseUrl.includes("openai")) return "OpenAI 配音";
  return "自定义 TTS 配音";
}

function AssetSelect({ label, value, options, empty, onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const selected = options.find((asset) => asset.id === value);
  const displayName = selected ? resolveAssetDisplayName(selected) : empty;
  const displayMeta = selected ? formatAssetSize(selected.file_size) : label.includes("音频") ? "不选择时使用系统 TTS 按文案合成" : "生成前需要选择视频素材";
  const handleSelect = (nextValue) => {
    onChange(nextValue);
    setOpen(false);
  };
  return (
    <div className={`relative ${disabled ? "opacity-50" : ""}`}>
      <span className="text-sm font-semibold text-on-surface-variant">{label}</span>
      <button
        className={`mt-2 flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border bg-surface-container-low px-4 py-2 text-left transition-all ${open ? "border-primary ring-4 ring-primary/10" : "border-border-subtle hover:bg-surface-container-high"}`}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span className="min-w-0">
          <span className="block truncate text-base font-semibold text-on-surface">{displayName}</span>
          <span className="mt-0.5 block truncate text-xs text-on-surface-variant">{displayMeta}</span>
        </span>
        <span className={`material-symbols-outlined shrink-0 text-[20px] text-on-surface-variant transition-transform ${open ? "rotate-180" : ""}`}>expand_more</span>
      </button>
      {open && !disabled && (
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-[10020] overflow-hidden rounded-2xl border border-border-subtle bg-white p-2 shadow-menu">
          <button className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-all ${!value ? "bg-surface-container-low" : "hover:bg-surface-container-low"}`} type="button" onClick={() => handleSelect("")}>
            <span>
              <span className="block text-sm font-semibold text-on-surface">{empty}</span>
              <span className="mt-0.5 block text-xs text-on-surface-variant">{label.includes("音频") ? "改用按文案配音" : "暂不选择"}</span>
            </span>
            {!value && <span className="material-symbols-outlined text-[18px] text-primary">check_circle</span>}
          </button>
          <div className="mt-1 max-h-60 overflow-y-auto custom-scrollbar">
            {options.map((asset) => {
              const active = asset.id === value;
              return (
                <button key={asset.id} className={`mt-1 flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-all ${active ? "bg-surface-container-low" : "hover:bg-surface-container-low"}`} type="button" onClick={() => handleSelect(asset.id)}>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-on-surface">{resolveAssetDisplayName(asset)}{asset.is_default ? "（收藏）" : ""}</span>
                    <span className="mt-0.5 block text-xs text-on-surface-variant">{formatAssetSize(asset.file_size)}</span>
                  </span>
                  {active && <span className="material-symbols-outlined shrink-0 text-[18px] text-primary">check_circle</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function estimateVideoSeconds(text) {
  const explicitBreaks = sumTimingMarkSeconds(text);
  const { cjkChars, latinOrNumberChars } = countSpeechUnits(text);
  const speechSeconds = cjkChars / 4.2 + latinOrNumberChars / 3.8;
  return Math.max(15, Math.min(120, Math.round(speechSeconds + explicitBreaks)));
}

function estimateVideoCredits(seconds, mode) {
  const multiplier = mode === "avatar" ? 2 : mode === "remix" ? 1.2 : 1;
  return Math.max(10, Math.ceil(seconds * multiplier));
}

function estimateRenderWait(seconds, mode) {
  if (mode === "remix") {
    const min = Math.max(1, Math.ceil(seconds / 35));
    return { label: `${min}-${min + 1} 分钟`, hint: "现有视频配音会在本地把画面和口播音频合成，不调用对口型模型。" };
  }
  if (mode === "faceless") {
    const min = Math.max(1, Math.ceil(seconds / 25));
    return { label: `${min}-${min + 1} 分钟`, hint: "无脸模式主要耗时在音频、字幕和封装。" };
  }
  const min = Math.max(2, Math.ceil(seconds / 12));
  return { label: `${min}-${min + 3} 分钟`, hint: "数字人口播需要上传素材、排队和对口型渲染。" };
}

function explainRenderCost(seconds, credits, mode) {
  if (mode === "avatar") return `${seconds} 秒对口型视频，先冻结 ${credits} 点，失败会自动退回。`;
  if (mode === "remix") return `${seconds} 秒现有视频配音，先冻结 ${credits} 点，失败会自动退回。`;
  return `${seconds} 秒无脸视频，先冻结 ${credits} 点，失败会自动退回。`;
}

function buildLipSyncReadiness({ mode, voiceMode, selectedVoice, selectedVoiceClone, selectedAvatar, useSystemAvatar, estimatedSeconds, avatarRendererConfigured, isAliyunS2v, isAliyunVideoRetalk, syncDurationWarning, aliyunDurationWarning }) {
  if (mode === "faceless") {
    return {
      level: "good",
      badge: "无需对口型",
      icon: "subtitles",
      summary: "无脸字幕视频不需要人物嘴型匹配，适合快速验证文案和配音效果。",
      points: ["优先检查字幕样式和音频自然度。", "如果要真人口播效果，再切换到对口型数字人。"]
    };
  }
  if (mode === "remix") {
    return {
      level: "warning",
      badge: "不会改嘴型",
      icon: "movie",
      summary: "现有视频配音只替换声音，不会让视频里的人物嘴型重新匹配新文案。",
      points: ["适合空镜、商品展示、手部演示和 B-roll。", "如果画面是正脸说话，请改用对口型数字人。"]
    };
  }
  if (!avatarRendererConfigured) {
    return {
      level: "blocked",
      badge: "缺模型",
      icon: "error",
      summary: "当前还没有可用的视频生成/对口型模型，提交后无法完成数字人口播。",
      points: ["先在模型控制台配置视频生成模型。", "配置后再回来提交，避免冻结点数后失败。"]
    };
  }
  if (voiceMode === "uploaded" && selectedVoice?.id) {
    return {
      level: "warning",
      badge: "需人工确认",
      icon: "graphic_eq",
      summary: "你选择的是现成音频。最终口型会跟着这段音频走，不会重新朗读当前文案。",
      points: ["只有音频内容和当前文案一致时，口型、字幕、文案才会对齐。", "不确定时建议切换到按文案配音或克隆声音朗读。"]
    };
  }
  if (isAliyunS2v) {
    return {
      level: "warning",
      badge: "低成本 demo",
      icon: "person_play",
      summary: "当前是首帧数字人路线，成本低但不是逐帧使用原视频动作，真实感和口型精度有限。",
      points: ["适合先跑通 demo，不适合高要求真人交付。", "如果要更准的嘴型，优先使用 VideoRetalk、Sync、Vidu 或同类对口型模型。"]
    };
  }
  if (syncDurationWarning || aliyunDurationWarning || estimatedSeconds > 30) {
    return {
      level: "warning",
      badge: "时长偏长",
      icon: "timer",
      summary: `${estimatedSeconds} 秒口播对口型会更慢，也更容易出现局部嘴型偏差。`,
      points: ["demo 建议先控制在 15-30 秒。", "长脚本建议拆成多段生成，再合成完整视频。"]
    };
  }
  return {
    level: "good",
    badge: "较稳",
    icon: "verified",
    summary: "当前会按文案生成或克隆口播音频，再驱动人物视频，对口型链路比较清晰。",
    points: [
      selectedAvatar?.id || useSystemAvatar ? "视频素材已确认，可以继续提交。" : "系统会使用默认数字人模板。",
      selectedVoiceClone?.id ? "声音克隆会朗读当前文案，比现成音频更容易和字幕一致。" : "按文案配音最适合先跑通口型 demo。"
    ]
  };
}

function renderSpeedFactors({ mode, voiceMode, selectedVoice, selectedVoiceClone, selectedAvatar, subtitlesEnabled, isAliyunS2v, isAliyunVideoRetalk }) {
  const items = [
    voiceMode === "uploaded" && selectedVoice?.id
      ? { label: "现成音频", text: "直接使用这段音频驱动口型；它不会重新朗读当前文案。", icon: "graphic_eq", tone: "fast" }
      : voiceMode === "clone"
      ? { label: selectedVoiceClone?.id ? "声音克隆" : "待选参考音频", text: selectedVoiceClone?.id ? "会先克隆参考声音，再朗读当前文案。" : "需要选择一段清晰人声作为克隆参考。", icon: "spatial_audio", tone: "neutral" }
      : { label: "按文案配音", text: "系统会先按当前文案合成口播音频，然后再进入视频渲染。", icon: "record_voice_over", tone: "neutral" },
    subtitlesEnabled
      ? { label: "字幕封装", text: voiceMode === "uploaded" && selectedVoice?.id ? "现成音频会优先使用音频转写字幕，避免把当前文案硬套到不匹配的音频上。" : "字幕会贴合最终音频/视频时长，并按文案节奏切分。", icon: "subtitles", tone: "neutral" }
      : { label: "关闭字幕", text: "生成链路更短，但成片表达弱一些。", icon: "subtitles_off", tone: "fast" }
  ];
  if (mode === "avatar") {
    items.unshift(selectedAvatar?.id
      ? isAliyunVideoRetalk
        ? { label: "阿里 VideoRetalk", text: "使用原视频和口播音频做对口型，适合 15-30 秒电商口播 demo。", icon: "record_voice_over", tone: "slow" }
        : isAliyunS2v
        ? { label: "首帧数字人", text: "只截取人物首帧做人像驱动，成本低但口型和表情真实感有限。", icon: "person_play", tone: "slow" }
        : { label: "对口型渲染", text: "人物视频需要逐帧匹配嘴型，通常比无脸模式慢。", icon: "person_play", tone: "slow" }
      : { label: "缺少视频素材", text: "需要先选择可用的人物视频素材。", icon: "video_call", tone: "slow" });
  } else if (mode === "remix") {
    items.unshift(selectedAvatar?.id
      ? { label: "现有视频配音", text: "保留原视频画面，用新口播音频替换声音；如果画面是正脸说话，嘴型不会匹配。", icon: "movie", tone: "fast" }
      : { label: "缺少视频素材", text: "需要先选择一段视频作为画面。", icon: "video_call", tone: "slow" });
  } else {
    items.unshift({ label: "无脸模式", text: "无需人物素材和嘴型匹配，适合快速出片测试。", icon: "bolt", tone: "fast" });
  }
  return items;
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
    status: asset.status
  };
}

function resolveAssetDisplayName(asset) {
  if (!asset) return "";
  const rawName = asset.file_name || asset.name || decodeAssetName(asset.file_url) || asset.id;
  const cleaned = String(rawName || "").trim();
  if (cleaned && !looksCorruptedName(cleaned)) return cleaned;
  return asset.type === "video_avatar" ? "未命名视频素材" : "未命名音频素材";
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

function formatAssetSize(size) {
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return "已登记";
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}
