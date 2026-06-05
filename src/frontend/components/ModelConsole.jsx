import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { testModelConnection } from "../lib/api.js";
import { modelProviderOptions } from "../lib/constants.js";

const tabs = [
  { id: "text", label: "文案模型", icon: "edit_note" },
  { id: "tts", label: "系统配音", icon: "graphic_eq" },
  { id: "avatar", label: "视频生成", icon: "movie_edit" }
];

export function ModelConsole({ appConfig, modelConfig, setModelConfig, ttsConfig, setTtsConfig, avatarConfig, setAvatarConfig, showToast, openRequest }) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("text");
  const [textDraft, setTextDraft] = useState(modelConfig);
  const [ttsDraft, setTtsDraft] = useState(ttsConfig);
  const [avatarDraft, setAvatarDraft] = useState(avatarConfig);
  const [health, setHealth] = useState({});
  const [topStatus, setTopStatus] = useState(null);
  const [testingTarget, setTestingTarget] = useState("");
  const [isTestingAll, setIsTestingAll] = useState(false);
  const activeProvider = useMemo(() => modelProviderOptions.find((item) => item.id === textDraft.provider) || modelProviderOptions[0], [textDraft.provider]);
  const textReady = modelConfig.usesServerConfig || Boolean(modelConfig.baseUrl && modelConfig.apiKey && modelConfig.textModel);
  const ttsReady = ttsConfig?.usesServerConfig || Boolean(ttsConfig?.baseUrl && ttsConfig?.apiKey && ttsConfig?.model && ttsConfig?.voice);
  const avatarReady = avatarConfig?.usesServerConfig || Boolean(avatarConfig?.endpoint && avatarConfig?.apiKey && avatarConfig?.model);
  const avatarProvider = avatarDraft?.provider || "sync";
  const avatarHelp = avatarProviderHelp(avatarProvider);
  const ttsProvider = isMiniMaxTtsDraft(ttsDraft) ? "minimax" : isAliyunTtsDraft(ttsDraft) ? "aliyun" : "openai";
  const minimaxBaseUrl = useMemo(() => stripMiniMaxGroupId(ttsDraft.baseUrl).baseUrl, [ttsDraft.baseUrl]);
  const minimaxGroupId = useMemo(() => stripMiniMaxGroupId(ttsDraft.baseUrl).groupId, [ttsDraft.baseUrl]);

  useEffect(() => {
    if (!isOpen) return;
    setTextDraft(modelConfig);
    setTtsDraft(ttsConfig);
    setAvatarDraft(avatarConfig);
  }, [isOpen, modelConfig, ttsConfig, avatarConfig]);

  useEffect(() => {
    if (!openRequest?.id) return;
    setActiveTab(openRequest.tab || "text");
    setIsOpen(true);
  }, [openRequest]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    if (!isOpen) return undefined;
    document.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  const selectProvider = (provider) => {
    setTextDraft((current) => ({
      provider: provider.id,
      label: provider.label,
      icon: provider.icon,
      baseUrl: provider.baseUrl,
      textModel: provider.textModel,
      apiKey: current.provider === provider.id ? current.apiKey : "",
      description: provider.description,
      usesServerConfig: false
    }));
  };

  const saveTextConfig = () => {
    const baseUrl = textDraft.baseUrl.trim().replace(/\/+$/u, "");
    const textModel = textDraft.textModel.trim();
    const apiKey = textDraft.apiKey.trim();
    if (!baseUrl || !textModel || !apiKey) {
      showTopStatus("error", "文案模型配置不完整", "请填写 Base URL、API Key 和模型名。");
      showToast("请填写文案模型的 Base URL、API Key 和模型名。", "error");
      return;
    }
    setModelConfig({ ...textDraft, baseUrl, textModel, apiKey, usesServerConfig: false });
    const message = `已保存 ${textDraft.label || "自定义模型"} / ${textModel}。保存只代表配置已记录，请再点“测试连接”确认模型真的可用。`;
    showTopStatus("saved", "文案模型配置已保存，待测试", message);
    setHealth((current) => ({ ...current, text: { status: "saved", message } }));
    showToast("文案模型配置已保存，建议测试连接。", "info");
  };

  const useServerTextConfig = () => {
    setModelConfig({ ...modelConfig, apiKey: "", usesServerConfig: true });
    setTextDraft((current) => ({ ...current, apiKey: "", usesServerConfig: true }));
    showTopStatus("success", "已切回服务端文案模型", "后续重构会优先使用服务端环境变量里的文案模型。");
    showToast("文案模型已切回服务端配置。", "success");
  };

  const saveTtsConfig = () => {
    const baseUrl = normalizeTtsBaseUrl(ttsDraft);
    const apiKey = ttsDraft.apiKey.trim();
    const model = ttsDraft.model.trim();
    const voice = normalizeTtsVoice(model, ttsDraft.voice);
    if (!baseUrl || !apiKey || !model || !voice) {
      showTopStatus("error", "系统配音配置不完整", "请填写 TTS Base URL、API Key、模型名和音色。");
      showToast("请填写 TTS 的 Base URL、API Key、模型名和音色。", "error");
      return;
    }
    setTtsConfig({ baseUrl, apiKey, model, voice, usesServerConfig: false });
    setTtsDraft((current) => ({ ...current, baseUrl, apiKey, model, voice, usesServerConfig: false }));
    const message = `已保存 ${model} / ${voice}。保存只代表配置已记录，请再点“测试连接”确认能正常合成音频。`;
    showTopStatus("saved", "系统配音配置已保存，待测试", message);
    setHealth((current) => ({ ...current, tts: { status: "saved", message } }));
    showToast("系统配音配置已保存，建议测试连接。", "info");
  };

  const updateMiniMaxBaseUrl = (value) => {
    const groupId = extractMiniMaxGroupId(ttsDraft.baseUrl);
    setTtsDraft((current) => ({ ...current, baseUrl: withMiniMaxGroupId(value, groupId), usesServerConfig: false }));
  };

  const updateMiniMaxGroupId = (value) => {
    const baseUrl = stripMiniMaxGroupId(ttsDraft.baseUrl).baseUrl;
    setTtsDraft((current) => ({ ...current, baseUrl: withMiniMaxGroupId(baseUrl, value), usesServerConfig: false }));
  };

  const useServerTtsConfig = () => {
    const next = { baseUrl: "", apiKey: "", model: ttsConfig?.model || "gpt-4o-mini-tts", voice: ttsConfig?.voice || "alloy", usesServerConfig: true };
    setTtsConfig(next);
    setTtsDraft(next);
    showTopStatus("success", "已切回服务端系统配音", "后续会使用服务端 OPENAI_TTS_* 环境变量。");
    showToast("系统配音已切回服务端配置。", "success");
  };

  const saveAvatarConfig = () => {
    const provider = avatarDraft.provider || "sync";
    const endpoint = avatarDraft.endpoint.trim().replace(/\/+$/u, "");
    const apiKey = avatarDraft.apiKey.trim();
    const model = avatarDraft.model.trim();
    if (!endpoint || !apiKey || !model) {
      showTopStatus("error", "视频生成配置不完整", "请填写 Endpoint、API Key 和模型名。");
      showToast("请填写视频生成模型的 Endpoint、API Key 和模型名。", "error");
      return;
    }
    setAvatarConfig({ provider, endpoint, apiKey, model, usesServerConfig: false });
    setAvatarDraft((current) => ({ ...current, provider, endpoint, apiKey, model, usesServerConfig: false }));
    const message = `已保存 ${avatarProviderLabel(provider)} / ${model}。保存只代表配置已记录，请再点“测试连接”确认服务商能创建任务。`;
    showTopStatus("saved", "视频生成配置已保存，待测试", message);
    setHealth((current) => ({ ...current, avatar: { status: "saved", message } }));
    showToast("视频生成配置已保存，建议测试连接。", "info");
  };

  const useServerAvatarConfig = () => {
    const next = { provider: avatarConfig?.provider || "sync", endpoint: avatarConfig?.endpoint || "https://api.sync.so/v2/generate", apiKey: "", model: avatarConfig?.model || "lipsync-2", usesServerConfig: true };
    setAvatarConfig(next);
    setAvatarDraft(next);
    showTopStatus("success", "已切回服务端视频生成", "后续会使用服务端 AVATAR_RENDER_* 环境变量。");
    showToast("视频生成模型已切回服务端配置。", "success");
  };

  const runHealthCheck = async (target, { quiet = false } = {}) => {
    setTestingTarget(target);
    setHealth((current) => ({ ...current, [target]: { status: "testing", message: "正在测试连接..." } }));
    if (!quiet) showTopStatus("testing", "正在测试连接", `${tabLabel(target)} 正在连接服务商...`);
    try {
      const result = await testModelConnection({
        apiBaseUrl: appConfig.apiBaseUrl,
        userId: appConfig.userId,
        target,
        modelConfig: target === "text" ? textDraft : modelConfig,
        ttsConfig: target === "tts" ? { ...ttsDraft, voice: normalizeTtsVoice(ttsDraft.model, ttsDraft.voice) } : ttsConfig,
        avatarConfig: target === "avatar" ? avatarDraft : avatarConfig
      });
      const message = result.message || "连接正常。";
      setHealth((current) => ({ ...current, [target]: { status: "success", message } }));
      if (!quiet) {
        showTopStatus("success", `${tabLabel(target)}连接正常`, message);
        showToast(message, "success");
      }
      return { target, ok: true, message };
    } catch (error) {
      const message = error instanceof Error ? error.message : "连接测试失败。";
      setHealth((current) => ({ ...current, [target]: { status: "error", message } }));
      if (!quiet) {
        showTopStatus("error", `${tabLabel(target)}连接失败`, message);
        showToast(message, "error");
      }
      return { target, ok: false, message };
    } finally {
      setTestingTarget("");
    }
  };

  const handleHealthCheck = (target) => {
    void runHealthCheck(target);
  };

  const handleTestAll = async () => {
    if (isTestingAll) return;
    setIsTestingAll(true);
    const targets = ["text", "tts", "avatar"];
    const results = [];
    try {
      for (const target of targets) {
        showTopStatus("testing", `正在测试 ${tabLabel(target)}`, `第 ${results.length + 1}/3 项，正在连接服务商...`);
        const result = await runHealthCheck(target, { quiet: true });
        results.push(result);
      }
      const failed = results.filter((item) => !item.ok);
      if (failed.length) {
        const message = failed.map((item) => `${tabLabel(item.target)}：${item.message}`).join("；");
        showTopStatus("error", `有 ${failed.length} 组模型未通过`, message);
        showToast(`模型自检未通过：${failed.map((item) => tabLabel(item.target)).join("、")}`, "error");
      } else {
        showTopStatus("success", "三组模型都测试通过", "文案、系统配音和视频生成模型都能连接，可以继续跑完整 demo。");
        showToast("三组模型都测试通过。", "success");
      }
    } finally {
      setIsTestingAll(false);
      setTestingTarget("");
    }
  };

  const showTopStatus = (status, title, message) => {
    setTopStatus({ status, title, message, at: Date.now() });
    window.requestAnimationFrame(() => {
      document.querySelector("[data-model-console-panel]")?.scrollTo({ top: 0, behavior: "smooth" });
    });
  };

  const modal = isOpen
    ? createPortal(
        <div
          className="bg-black/30 backdrop-blur-[3px]"
          onPointerDown={() => setIsOpen(false)}
          style={{ position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px" }}
        >
          <div className="max-h-[92vh] w-full max-w-[720px] overflow-y-auto rounded-3xl border border-border-subtle bg-surface-card p-6 shadow-menu custom-scrollbar select-menu-enter" data-model-console-panel onPointerDown={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Model Console</p>
                <h3 className="mt-2 text-2xl font-bold">模型接入配置</h3>
                <p className="mt-2 text-base leading-7 text-on-surface-variant">分别配置文案重构、系统配音和对口型视频生成，避免不同模型能力混用。</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button className="hidden h-10 items-center gap-2 rounded-full bg-on-surface px-4 text-sm font-semibold text-on-primary transition-all hover:bg-primary-container disabled:cursor-wait disabled:opacity-70 sm:inline-flex" onClick={handleTestAll} type="button" disabled={isTestingAll || Boolean(testingTarget)}>
                  <span className={`material-symbols-outlined text-[18px] ${isTestingAll ? "animate-spin" : ""}`}>{isTestingAll ? "sync" : "task_alt"}</span>
                  {isTestingAll ? "自检中" : "一键测试全部"}
                </button>
                <button className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high" onClick={() => setIsOpen(false)} type="button">
                  <span className="material-symbols-outlined text-[21px]">close</span>
                </button>
              </div>
            </div>

            <TopStatusBanner state={topStatus} onClose={() => setTopStatus(null)} />

            <ModelHealthOverview health={health} isTestingAll={isTestingAll} onTestAll={handleTestAll} disabled={isTestingAll || Boolean(testingTarget)} />

            <div className="mt-5 flex gap-2 overflow-x-auto rounded-2xl bg-surface-container-low p-1.5 custom-scrollbar sm:grid sm:grid-cols-3 sm:overflow-visible">
              {tabs.map((tab) => (
                <button key={tab.id} className={`flex min-h-[48px] min-w-[128px] items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition-all sm:min-w-0 ${activeTab === tab.id ? "bg-white text-on-surface shadow-[0_1px_8px_rgba(15,23,42,0.06)]" : "text-on-surface-variant hover:text-on-surface"}`} type="button" onClick={() => setActiveTab(tab.id)}>
                  <span className="material-symbols-outlined text-[18px]">{tab.icon}</span>
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === "text" && (
              <div className="mt-5">
                <div className="grid gap-3 sm:grid-cols-3">
                  {modelProviderOptions.map((provider) => (
                    <button key={provider.id} className={`flex min-h-[68px] items-center gap-3 rounded-2xl border p-4 text-left transition-all sm:block sm:min-h-[116px] ${textDraft.provider === provider.id ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 hover:bg-surface-container-low"}`} onClick={() => selectProvider(provider)} type="button">
                      <span className="material-symbols-outlined text-[23px]">{provider.icon}</span>
                      <span className="block text-base font-semibold sm:mt-2">{provider.label}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-5 grid gap-4">
                  <ConfigField label="Base URL" value={textDraft.baseUrl} placeholder={activeProvider.baseUrl || "https://your-provider.example/v1"} onChange={(value) => setTextDraft((current) => ({ ...current, baseUrl: value }))} />
                  <ConfigField label="API Key" value={textDraft.apiKey} placeholder={modelConfig.usesServerConfig ? "当前使用服务端环境变量" : "sk-..."} type="password" onChange={(value) => setTextDraft((current) => ({ ...current, apiKey: value, usesServerConfig: false }))} />
                  <ConfigField label="模型名" value={textDraft.textModel} placeholder={activeProvider.textModel || "model-name"} onChange={(value) => setTextDraft((current) => ({ ...current, textModel: value }))} />
                </div>
                <SaveBar text="用于脚本重构和洗稿，不负责配音或视频生成。" onSave={saveTextConfig} onUseServer={useServerTextConfig} onTest={() => handleHealthCheck("text")} testing={testingTarget === "text"} />
                <HealthNote state={health.text} />
              </div>
            )}

            {activeTab === "tts" && (
              <div className="mt-5 grid gap-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <ChoiceButton active={ttsProvider === "aliyun"} icon="record_voice_over" label="Aliyun TTS" onClick={() => setTtsDraft((current) => ({ ...current, baseUrl: "https://dashscope.aliyuncs.com", model: "qwen3-tts-vd-2026-01-26", voice: current.provider === "aliyun" ? current.voice || aliyunTaiwanVoicePrompt() : aliyunTaiwanVoicePrompt(), provider: "aliyun", usesServerConfig: false }))} />
                  <ChoiceButton active={ttsProvider === "minimax"} icon="spatial_audio" label="MiniMax Speech" onClick={() => setTtsDraft((current) => ({ ...current, baseUrl: current.provider === "minimax" ? current.baseUrl || "https://api.minimax.chat/v1" : "https://api.minimax.chat/v1", model: current.provider === "minimax" ? current.model || "speech-2.8-hd" : "speech-2.8-hd", voice: current.provider === "minimax" ? normalizeMiniMaxVoiceId(current.voice) : "female-shaonv", provider: "minimax", usesServerConfig: false }))} />
                  <ChoiceButton active={ttsProvider === "openai"} icon="graphic_eq" label="OpenAI Compatible" onClick={() => setTtsDraft((current) => ({ ...current, baseUrl: current.baseUrl && !isAliyunTtsDraft(current) && !isMiniMaxTtsDraft(current) ? current.baseUrl : "https://api.openai.com/v1", model: current.model && !isAliyunTtsDraft(current) && !isMiniMaxTtsDraft(current) ? current.model : "gpt-4o-mini-tts", voice: current.voice && !isAliyunTtsDraft(current) && !isMiniMaxTtsDraft(current) ? current.voice : "alloy", provider: "openai", usesServerConfig: false }))} />
                </div>
                {ttsProvider === "aliyun" && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">
                    阿里 TTS 可以填写音色 ID，也可以填写自然语言音色描述。它适合快速跑通国内链路；如果追求更自然的短视频口播声线，建议优先试 MiniMax。
                  </div>
                )}
                {ttsProvider === "minimax" && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">
                    MiniMax 更适合短视频口播，也支持声音克隆。配置 Base URL 和 API Key 后，生成视频时可以选择“声音克隆”，系统会用参考音频创建临时 voice_id，再朗读当前文案。
                  </div>
                )}
                <ConfigField label="TTS Base URL" value={ttsProvider === "minimax" ? minimaxBaseUrl : ttsDraft.baseUrl} placeholder={ttsProvider === "aliyun" ? "https://dashscope.aliyuncs.com" : ttsProvider === "minimax" ? "https://api.minimax.chat/v1" : "https://api.openai.com/v1"} onChange={ttsProvider === "minimax" ? updateMiniMaxBaseUrl : (value) => setTtsDraft((current) => ({ ...current, baseUrl: value, usesServerConfig: false }))} />
                <ConfigField label="TTS API Key" value={ttsDraft.apiKey} placeholder={ttsConfig?.usesServerConfig ? "Server OPENAI_TTS_* env vars" : ttsProvider === "aliyun" ? "DashScope API Key" : ttsProvider === "minimax" ? "MiniMax API Key" : "sk-..."} type="password" onChange={(value) => setTtsDraft((current) => ({ ...current, apiKey: value, usesServerConfig: false }))} />
                <div className="grid gap-4 md:grid-cols-2">
                  <ConfigField label="TTS Model" value={ttsDraft.model} placeholder={ttsProvider === "aliyun" ? "qwen3-tts-vd-2026-01-26" : ttsProvider === "minimax" ? "speech-2.8-hd" : "gpt-4o-mini-tts"} onChange={(value) => setTtsDraft((current) => ({ ...current, model: value, usesServerConfig: false }))} />
                  <ConfigField label={ttsProvider === "aliyun" ? "Voice ID / Prompt" : ttsProvider === "minimax" ? "Voice ID" : "Voice"} value={ttsProvider === "minimax" ? normalizeMiniMaxVoiceId(ttsDraft.voice) : ttsDraft.voice} placeholder={ttsProvider === "aliyun" ? "Natural talking-head voice prompt" : ttsProvider === "minimax" ? "female-shaonv" : "alloy"} onChange={(value) => setTtsDraft((current) => ({ ...current, voice: value, usesServerConfig: false }))} />
                </div>
                {ttsProvider === "minimax" && (
                  <div className="grid gap-2 rounded-2xl bg-surface-container-low p-3 sm:grid-cols-4">
                    {[
                      ["female-shaonv", "少女"],
                      ["female-yujie", "御姐"],
                      ["female-chengshu", "成熟"],
                      ["female-tianmei", "甜美"]
                    ].map(([voiceId, label]) => (
                      <button key={voiceId} className={`h-10 rounded-xl px-3 text-sm font-semibold transition-all ${normalizeMiniMaxVoiceId(ttsDraft.voice) === voiceId ? "bg-on-surface text-on-primary" : "bg-white text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => setTtsDraft((current) => ({ ...current, voice: voiceId, usesServerConfig: false }))}>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {ttsProvider === "minimax" && (
                  <details className="rounded-2xl border border-border-subtle/70 bg-white px-4 py-3">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-on-surface-variant">
                      <span>高级可选：Group ID</span>
                      <span className="material-symbols-outlined text-[18px]">expand_more</span>
                    </summary>
                    <div className="mt-3">
                      <ConfigField label="MiniMax Group ID（一般留空）" value={minimaxGroupId} placeholder="只有旧版控制台明确给出时才填写" onChange={updateMiniMaxGroupId} />
                    </div>
                  </details>
                )}
                <SaveBar text="没有选择上传音频时，系统会用这组配置按当前文案合成口播。DeepSeek 文案模型不能替代 TTS。" onSave={saveTtsConfig} onUseServer={useServerTtsConfig} onTest={() => handleHealthCheck("tts")} testing={testingTarget === "tts"} />
                <HealthNote state={health.tts} />
              </div>
            )}

            {activeTab === "avatar" && (
              <div className="mt-5 grid gap-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <ChoiceButton active={avatarDraft.provider === "aliyun-videoretalk"} icon="record_voice_over" label="阿里 VideoRetalk" onClick={() => setAvatarDraft((current) => ({ ...current, provider: "aliyun-videoretalk", endpoint: current.provider === "aliyun-videoretalk" ? current.endpoint || "https://dashscope.aliyuncs.com/api/v1/services/aigc/image2video/video-synthesis" : "https://dashscope.aliyuncs.com/api/v1/services/aigc/image2video/video-synthesis", model: current.provider === "aliyun-videoretalk" ? current.model || "videoretalk" : "videoretalk", usesServerConfig: false }))} />
                  <ChoiceButton active={avatarDraft.provider === "aliyun-s2v"} icon="person_play" label="阿里首帧数字人" onClick={() => setAvatarDraft((current) => ({ ...current, provider: "aliyun-s2v", endpoint: current.provider === "aliyun-s2v" ? current.endpoint || "https://dashscope.aliyuncs.com/api/v1/services/aigc/image2video/video-synthesis" : "https://dashscope.aliyuncs.com/api/v1/services/aigc/image2video/video-synthesis", model: current.provider === "aliyun-s2v" ? current.model || "wan2.2-s2v" : "wan2.2-s2v", usesServerConfig: false }))} />
                  <ChoiceButton active={avatarDraft.provider === "vidu"} icon="movie_filter" label="Vidu 国内" onClick={() => setAvatarDraft((current) => ({ ...current, provider: "vidu", endpoint: current.provider === "vidu" ? current.endpoint || "https://api.vidu.com/ent/v2/lip-sync" : "https://api.vidu.com/ent/v2/lip-sync", model: current.provider === "vidu" ? current.model || "vidu-lip-sync" : "vidu-lip-sync", usesServerConfig: false }))} />
                  <ChoiceButton active={avatarDraft.provider === "kapon"} icon="hub" label="Kapon 转接" onClick={() => setAvatarDraft((current) => ({ ...current, provider: "kapon", endpoint: current.provider === "kapon" ? current.endpoint || "https://models.kapon.cloud/vidu/ent/v2/lip-sync" : "https://models.kapon.cloud/vidu/ent/v2/lip-sync", model: current.provider === "kapon" ? current.model || "vidu-lip-sync" : "vidu-lip-sync", usesServerConfig: false }))} />
                  <ChoiceButton active={avatarDraft.provider === "magichour"} icon="auto_awesome_motion" label="Magic Hour" onClick={() => setAvatarDraft((current) => ({ ...current, provider: "magichour", endpoint: "https://api.magichour.ai/v1/lip-sync", model: current.provider === "magichour" ? current.model || "lite" : "lite", usesServerConfig: false }))} />
                  <ChoiceButton active={avatarDraft.provider === "custom"} icon="api" label="自定义接口" onClick={() => setAvatarDraft((current) => ({ ...current, provider: "custom", usesServerConfig: false }))} />
                </div>
                {avatarHelp && (
                  <div className={`rounded-2xl border px-4 py-3 text-sm leading-6 ${avatarHelp.className}`}>
                    {avatarHelp.text}
                  </div>
                )}
                <ConfigField label="Endpoint" value={avatarDraft.endpoint} placeholder={avatarEndpointPlaceholder(avatarProvider)} onChange={(value) => setAvatarDraft((current) => ({ ...current, endpoint: value, usesServerConfig: false }))} />
                <ConfigField label="API Key" value={avatarDraft.apiKey} placeholder={avatarConfig?.usesServerConfig ? "当前使用服务端 AVATAR_RENDER_* 环境变量" : avatarApiKeyPlaceholder(avatarProvider)} type="password" onChange={(value) => setAvatarDraft((current) => ({ ...current, apiKey: value, usesServerConfig: false }))} />
                <ConfigField label={avatarModelLabel(avatarProvider)} value={avatarDraft.model} placeholder={avatarModelPlaceholder(avatarProvider)} onChange={(value) => setAvatarDraft((current) => ({ ...current, model: value, usesServerConfig: false }))} />
                <SaveBar text="用于数字人口播/对口型视频生成。无脸模式不会调用这组配置。" onSave={saveAvatarConfig} onUseServer={useServerAvatarConfig} onTest={() => handleHealthCheck("avatar")} testing={testingTarget === "avatar"} />
                <HealthNote state={health.avatar} />
              </div>
            )}
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className="relative">
      <button className="inline-flex h-10 items-center gap-2.5 rounded-full border border-border-subtle/70 bg-surface-card px-4 text-base text-on-surface-variant shadow-soft transition-all hover:text-on-surface" onClick={() => setIsOpen((current) => !current)} type="button">
        <span className={textReady && (ttsReady || avatarReady) ? "status-dot" : "status-dot-off"} />
        <span className="hidden lg:inline">{modelConfig.usesServerConfig ? `${modelConfig.label} 服务端` : modelConfig.label}</span>
      </button>
      <button className="ml-2 inline-flex h-10 w-10 items-center justify-center rounded-full border border-border-subtle/70 bg-surface-card text-on-surface-variant shadow-soft transition-all hover:text-on-surface" onClick={() => setIsOpen((current) => !current)} type="button" aria-label="模型接入配置">
        <span className="material-symbols-outlined text-[21px]">tune</span>
      </button>
      {modal}
    </div>
  );
}

function ChoiceButton({ active, icon, label, onClick }) {
  return (
    <button className={`flex min-h-[64px] items-center gap-3 rounded-2xl border px-4 text-left transition-all ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white hover:bg-surface-container-low"}`} type="button" onClick={onClick}>
      <span className="material-symbols-outlined text-[22px]">{icon}</span>
      <span className="text-base font-semibold">{label}</span>
    </button>
  );
}

function ModelHealthOverview({ health, isTestingAll, onTestAll, disabled }) {
  return (
    <div className="mt-5 rounded-2xl border border-border-subtle/70 bg-surface-container-low p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-base font-semibold text-on-surface">上线前模型自检</p>
          <p className="mt-1 text-sm leading-6 text-on-surface-variant">保存配置后，建议一次性测试文案、配音和视频生成三条链路。</p>
        </div>
        <button className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-on-surface px-4 text-sm font-semibold text-on-primary transition-all hover:bg-primary-container disabled:cursor-wait disabled:opacity-70 sm:hidden" onClick={onTestAll} type="button" disabled={disabled}>
          <span className={`material-symbols-outlined text-[18px] ${isTestingAll ? "animate-spin" : ""}`}>{isTestingAll ? "sync" : "task_alt"}</span>
          {isTestingAll ? "自检中" : "一键测试全部"}
        </button>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        {tabs.map((tab) => (
          <ModelHealthPill key={tab.id} tab={tab} state={health[tab.id]} />
        ))}
      </div>
    </div>
  );
}

function ModelHealthPill({ tab, state }) {
  const meta = healthPillMeta(state?.status);
  return (
    <div className={`rounded-2xl border px-3 py-3 ${meta.className}`}>
      <div className="flex items-center gap-2">
        <span className={`material-symbols-outlined text-[18px] ${state?.status === "testing" ? "animate-spin" : ""}`}>{meta.icon}</span>
        <p className="truncate text-sm font-semibold">{tab.label}</p>
      </div>
      <p className="mt-1 truncate text-xs opacity-80">{meta.label}</p>
    </div>
  );
}

function healthPillMeta(status) {
  if (status === "success") return { label: "连接通过", icon: "check_circle", className: "border-emerald-100 bg-emerald-50 text-emerald-800" };
  if (status === "error") return { label: "测试失败", icon: "error", className: "border-red-100 bg-red-50 text-red-800" };
  if (status === "testing") return { label: "正在测试", icon: "sync", className: "border-primary/20 bg-primary/5 text-on-surface" };
  if (status === "saved") return { label: "已保存，待测试", icon: "pending_actions", className: "border-amber-200 bg-amber-50 text-amber-800" };
  return { label: "尚未测试", icon: "radio_button_unchecked", className: "border-border-subtle bg-white text-on-surface-variant" };
}

function SaveBar({ text, onSave, onUseServer, onTest, testing }) {
  return (
    <div className="mt-5 flex flex-col gap-4 rounded-2xl bg-surface-container-low p-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm leading-6 text-on-surface-variant">{text}</p>
      <div className="flex shrink-0 flex-wrap gap-2">
        <button className="h-12 rounded-2xl bg-primary px-5 text-base font-semibold text-on-primary transition-all hover:bg-primary-container" onClick={onSave} type="button">
          保存配置
        </button>
        <button className="h-12 rounded-2xl bg-white px-4 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high disabled:cursor-wait disabled:opacity-60" onClick={onTest} type="button" disabled={testing}>
          {testing ? "测试中..." : "测试连接"}
        </button>
        <button className="h-12 rounded-2xl bg-white px-4 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" onClick={onUseServer} type="button">
          使用服务端
        </button>
      </div>
    </div>
  );
}

function HealthNote({ state }) {
  if (!state?.message) return null;
  const className = state.status === "success"
    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : state.status === "saved"
      ? "border-amber-200 bg-amber-50 text-amber-900"
    : state.status === "error"
      ? "border-red-200 bg-red-50 text-red-800"
      : "border-border-subtle bg-surface-container-low text-on-surface-variant";
  const icon = state.status === "success" ? "check_circle" : state.status === "saved" ? "pending_actions" : state.status === "error" ? "error" : "sync";
  return (
    <div className={`mt-3 flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm leading-6 ${className}`}>
      <span className={`material-symbols-outlined mt-0.5 text-[20px] ${state.status === "testing" ? "animate-spin" : ""}`}>{icon}</span>
      <div>
        <p className="font-semibold">{healthTitle(state.status)}</p>
        <p className="mt-1 opacity-90">{state.message}</p>
      </div>
    </div>
  );
}

function TopStatusBanner({ state, onClose }) {
  if (!state) return null;
  const toneClass = state.status === "success"
    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
    : state.status === "saved"
      ? "border-amber-200 bg-amber-50 text-amber-950"
    : state.status === "error"
      ? "border-red-200 bg-red-50 text-red-900"
      : "border-primary/20 bg-primary/5 text-on-surface";
  const icon = state.status === "success" ? "check_circle" : state.status === "saved" ? "pending_actions" : state.status === "error" ? "error" : "progress_activity";

  return (
    <div className={`sticky top-0 z-20 mt-5 flex items-start gap-3 rounded-2xl border px-4 py-3 shadow-soft ${toneClass}`} role="status" aria-live="polite">
      <span className={`material-symbols-outlined mt-0.5 text-[22px] ${state.status === "testing" ? "animate-spin" : ""}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold">{state.title}</p>
        {state.message && <p className="mt-1 text-sm leading-6 opacity-85">{state.message}</p>}
      </div>
      <button className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/55 text-current transition-all hover:bg-white" onClick={onClose} type="button" aria-label="关闭提示">
        <span className="material-symbols-outlined text-[18px]">close</span>
      </button>
    </div>
  );
}

function healthTitle(status) {
  if (status === "success") return "连接测试通过";
  if (status === "saved") return "配置已保存，尚未确认可用";
  if (status === "error") return "连接测试失败";
  return "正在测试连接";
}

function ConfigField({ label, value, onChange, placeholder, type = "text" }) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-on-surface-variant">{label}</span>
      <input className="mt-1.5 h-12 w-full rounded-2xl border border-border-subtle bg-surface-container-low px-4 text-base text-on-surface placeholder-text-placeholder focus:border-primary focus:ring-primary/10" type={type} value={value || ""} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function tabLabel(target) {
  return tabs.find((tab) => tab.id === target)?.label || "模型";
}

function avatarProviderLabel(provider) {
  if (provider === "aliyun-videoretalk" || provider === "videoretalk") return "阿里 VideoRetalk";
  if (provider === "sync") return "Sync 对口型";
  if (provider === "aliyun-s2v") return "阿里首帧数字人";
  if (provider === "vidu") return "Vidu 国内";
  if (provider === "kapon") return "Kapon 转接";
  if (provider === "magichour") return "Magic Hour";
  return "自定义接口";
}

function avatarEndpointPlaceholder(provider) {
  if (provider === "aliyun-videoretalk" || provider === "videoretalk") return "https://dashscope.aliyuncs.com/api/v1/services/aigc/image2video/video-synthesis";
  if (provider === "aliyun-s2v") return "https://dashscope.aliyuncs.com/api/v1/services/aigc/image2video/video-synthesis";
  if (provider === "vidu") return "https://api.vidu.com/ent/v2/lip-sync";
  if (provider === "kapon") return "https://models.kapon.cloud/vidu/ent/v2/lip-sync";
  if (provider === "magichour") return "https://api.magichour.ai/v1/lip-sync";
  return "https://api.sync.so/v2/generate";
}

function avatarApiKeyPlaceholder(provider) {
  if (provider === "aliyun-videoretalk" || provider === "videoretalk") return "阿里百炼 DashScope API Key";
  if (provider === "aliyun-s2v") return "阿里百炼 DashScope API Key";
  if (provider === "vidu") return "Vidu API Key";
  if (provider === "kapon") return "Kapon API Key";
  if (provider === "magichour") return "Magic Hour API Key";
  return "Sync API Key";
}

function avatarModelLabel(provider) {
  if (provider === "aliyun-videoretalk" || provider === "videoretalk") return "模型名";
  if (provider === "aliyun-s2v") return "模型名";
  if (provider === "magichour") return "生成模式";
  if (provider === "vidu" || provider === "kapon") return "通道标识";
  return "模型名";
}

function avatarModelPlaceholder(provider) {
  if (provider === "aliyun-videoretalk" || provider === "videoretalk") return "videoretalk";
  if (provider === "aliyun-s2v") return "wan2.2-s2v";
  if (provider === "magichour") return "lite";
  if (provider === "vidu" || provider === "kapon") return "vidu-lip-sync";
  return "lipsync-2";
}

function avatarProviderHelp(provider) {
  if (provider === "aliyun-videoretalk" || provider === "videoretalk") {
    return {
      className: "border-emerald-200 bg-emerald-50 text-emerald-900",
      text: "国内对口型主通道：上传真人口播视频和口播音频后，阿里 VideoRetalk 会尽量保持原视频人物和画面，并按新音频重建嘴型。适合今天跑 15-30 秒 demo。"
    };
  }
  if (provider === "aliyun-s2v") {
    return {
      className: "border-amber-200 bg-amber-50 text-amber-900",
      text: "低成本首帧数字人通道：系统只从上传视频截取一张人像首帧，再用口播音频驱动画面。它适合快速 demo，但不是逐帧 lip-sync，口型和表情真实感会弱；追求准口型请优先用 Sync、Vidu 或 Magic Hour。"
    };
  }
  if (provider === "vidu") {
    return {
      className: "border-emerald-200 bg-emerald-50 text-emerald-900",
      text: "国内优先通道，适合今天替换 Sync 跑对口型 demo。按 Vidu 官方 lip-sync 接口提交：视频 URL + 音频 URL，生成完成后轮询任务结果。"
    };
  }
  if (provider === "kapon") {
    return {
      className: "border-emerald-200 bg-emerald-50 text-emerald-900",
      text: "Kapon 是 Vidu 兼容转接通道，适合没有官方企业账号时备用。Endpoint 需要填写它提供的 lip-sync 创建接口。"
    };
  }
  if (provider === "magichour") {
    return {
      className: "border-amber-200 bg-amber-50 text-amber-900",
      text: "Sync 免费额度用完时可切到 Magic Hour。Endpoint 默认用官方 lip sync 接口，生成模式可填 lite 或 pro。"
    };
  }
  return null;
}

function isAliyunTtsDraft(value) {
  return /dashscope\.aliyuncs\.com/i.test(value?.baseUrl || "") || /^qwen3-tts/i.test(value?.model || "") || value?.provider === "aliyun";
}

function isMiniMaxTtsDraft(value) {
  return /minimax/i.test(value?.baseUrl || "") || /^speech-/i.test(value?.model || "") || value?.provider === "minimax";
}

function normalizeTtsBaseUrl(value) {
  const clean = normalizeMiniMaxChinaBaseUrl((value?.baseUrl || "").trim().replace(/\/+$/u, ""));
  if (isAliyunTtsDraft(value)) return "https://dashscope.aliyuncs.com";
  if (isMiniMaxTtsDraft(value)) return clean || "https://api.minimax.chat/v1";
  return clean;
}

function stripMiniMaxGroupId(baseUrl) {
  const fallback = { baseUrl: "https://api.minimax.chat/v1", groupId: "" };
  const clean = normalizeMiniMaxChinaBaseUrl((baseUrl || "").trim());
  if (!clean) return fallback;
  try {
    const parsed = new URL(clean);
    const groupId = parsed.searchParams.get("group_id") || parsed.searchParams.get("GroupId") || "";
    parsed.searchParams.delete("group_id");
    parsed.searchParams.delete("GroupId");
    parsed.search = "";
    return { baseUrl: normalizeMiniMaxChinaBaseUrl(parsed.toString().replace(/\/+$/u, "")), groupId };
  } catch {
    const [url, query = ""] = clean.split("?");
    const groupId = new URLSearchParams(query).get("group_id") || "";
    return { baseUrl: normalizeMiniMaxChinaBaseUrl((url || fallback.baseUrl).replace(/\/+$/u, "")), groupId };
  }
}

function extractMiniMaxGroupId(baseUrl) {
  return stripMiniMaxGroupId(baseUrl).groupId;
}

function withMiniMaxGroupId(baseUrl, groupId) {
  const cleanBaseUrl = normalizeMiniMaxChinaBaseUrl((baseUrl || "https://api.minimax.chat/v1").trim().replace(/\/+$/u, ""));
  const cleanGroupId = (groupId || "").trim();
  if (!cleanGroupId) return cleanBaseUrl;
  const separator = cleanBaseUrl.includes("?") ? "&" : "?";
  return `${cleanBaseUrl}${separator}group_id=${encodeURIComponent(cleanGroupId)}`;
}

function normalizeMiniMaxChinaBaseUrl(baseUrl) {
  return baseUrl.replace(/api\.minimax\.io/iu, "api.minimax.chat");
}

function aliyunTaiwanVoicePrompt() {
  return "28岁左右台湾女生自拍视频口播声线，普通话自然，带一点轻微台湾口音。声音偏真实生活化，有轻微气声和自然呼吸感，语速中等略快，句尾自然下落，不要播音腔、不要客服腔、不要过度甜美、不要夸张情绪，像朋友认真分享一件好用的东西。";
}

function normalizeTtsVoice(model, voice) {
  const cleanModel = (model || "").trim();
  const cleanVoice = /^speech-/i.test(cleanModel) ? normalizeMiniMaxVoiceId(voice) : (voice || "").trim();
  if (!cleanModel || !cleanVoice) return cleanVoice;
  if (cleanVoice.includes(":") || cleanVoice.startsWith("speech:")) return cleanVoice;
  if (/^(alex|benjamin|charles|david|anna|bella|claire|diana)$/i.test(cleanVoice)) {
    return `${cleanModel}:${cleanVoice.toLowerCase()}`;
  }
  return cleanVoice;
}

function normalizeMiniMaxVoiceId(voice) {
  const clean = (voice || "").trim();
  if (!clean || clean === "female-qn-qingse") return "female-shaonv";
  return clean;
}
