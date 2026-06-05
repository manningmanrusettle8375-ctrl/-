import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { MobileNavigation } from "./components/MobileNavigation.jsx";
import { Sidebar } from "./components/Sidebar.jsx";
import { Toast } from "./components/Toast.jsx";
import { appConfig } from "./lib/config.js";
import { getCurrentUser, listAssets, listRenderTasks } from "./lib/api.js";
import { categoryOptions, goalOptions, modelProviderOptions, navItems, roleOptions } from "./lib/constants.js";
import { AuthView } from "./views/AuthView.jsx";
import { RewriteWorkbench } from "./views/RewriteWorkbench.jsx";

const Dashboard = lazy(() => import("./views/Dashboard.jsx").then((module) => ({ default: module.Dashboard })));
const HistoryView = lazy(() => import("./views/HistoryView.jsx").then((module) => ({ default: module.HistoryView })));
const AssetManager = lazy(() => import("./views/AssetManager.jsx").then((module) => ({ default: module.AssetManager })));
const AccountManager = lazy(() => import("./views/AccountManager.jsx").then((module) => ({ default: module.AccountManager })));
const ModelConsole = lazy(() => import("./components/ModelConsole.jsx").then((module) => ({ default: module.ModelConsole })));

const HISTORY_STORAGE_KEY = "marvis.rewrite.history.v1";
const ASSET_STORAGE_KEY = "marvis.assets.v1";
const AUTH_STORAGE_KEY = "marvis.auth.session.v1";
const MODEL_CONFIG_STORAGE_KEY = "marvis.model.config.v1";
const TTS_CONFIG_STORAGE_KEY = "marvis.tts.config.v1";
const AVATAR_CONFIG_STORAGE_KEY = "marvis.avatar.config.v1";
const DELIVERY_STORAGE_KEY = "marvis.work.delivery.v1";
const BRAND_PROFILE_STORAGE_KEY = "marvis.brand.profile.v1";
const VIDEO_QUEUE_STORAGE_KEY = "marvis.video.queue.v1";
const WORKBENCH_PREF_STORAGE_KEY = "marvis.workbench.preferences.v1";

export function App() {
  const [authSession, setAuthSession] = useState(() => loadAuthSession());
  const [currentView, setCurrentView] = useState("rewrite");
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [scriptText, setScriptText] = useState("");
  const [scriptMode, setScriptMode] = useState("rewrite");
  const [scriptDuration, setScriptDuration] = useState("15s");
  const [selectedRole, setSelectedRole] = useState(() => loadWorkbenchPreferences().selectedRole);
  const [productType, setProductType] = useState(() => loadWorkbenchPreferences().productType);
  const [conversionGoal, setConversionGoal] = useState(() => loadWorkbenchPreferences().conversionGoal);
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState("");
  const [copied, setCopied] = useState(false);
  const [inputError, setInputError] = useState("");
  const [toast, setToast] = useState(null);
  const [historyRecords, setHistoryRecords] = useState(() => loadHistoryRecords());
  const [taskRecords, setTaskRecords] = useState([]);
  const [deliveryRecords, setDeliveryRecords] = useState(() => loadDeliveryRecords());
  const [brandProfile, setBrandProfile] = useState(() => loadBrandProfile());
  const [videoQueue, setVideoQueue] = useState(() => loadVideoQueue());
  const [assets, setAssets] = useState(() => loadSavedAssets());
  const [renderTask, setRenderTask] = useState({ status: "idle", events: [], audioUrl: "", videoUrl: "", error: "" });
  const [renderTaskStop, setRenderTaskStop] = useState(null);
  const [retryVideoConfig, setRetryVideoConfig] = useState(null);
  const [modelConfig, setModelConfig] = useState(() => loadModelConfig());
  const [ttsConfig, setTtsConfig] = useState(() => loadTtsConfig());
  const [avatarConfig, setAvatarConfig] = useState(() => loadAvatarConfig());
  const [modelConsoleRequest, setModelConsoleRequest] = useState(null);
  const [videoConfigRequest, setVideoConfigRequest] = useState(null);
  const [assetActionRequest, setAssetActionRequest] = useState(null);
  const toastTimerRef = useRef(null);
  const activeUserRef = useRef(null);

  const currentNav = navItems.find((item) => item.id === currentView) || navItems[0];
  const authUserId = authSession?.token && !authSession?.demo ? { token: authSession.token } : appConfig.userId;
  const currentUser = authSession?.user || { id: appConfig.userId, credits: 600, locked_credits: 0, tier: "free" };
  const workspaceAppConfig = { ...appConfig, userId: authUserId };

  useEffect(() => {
    if (!authSession?.token || authSession?.demo) return undefined;
    let cancelled = false;
    getCurrentUser({ apiBaseUrl: appConfig.apiBaseUrl, userId: { token: authSession.token } })
      .then((user) => {
        if (!cancelled) setAuthSession((current) => current ? { ...current, user } : current);
      })
      .catch(() => {
        if (!cancelled) setAuthSession(null);
      });
    return () => {
      cancelled = true;
    };
  }, [authSession?.token, authSession?.demo]);

  useEffect(() => {
    if (authSession) window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(authSession));
    else window.localStorage.removeItem(AUTH_STORAGE_KEY);
  }, [authSession]);

  useEffect(() => {
    const userKey = authSession?.user?.id || appConfig.userId;
    if (activeUserRef.current === userKey) return;
    activeUserRef.current = userKey;
    setHistoryRecords(loadHistoryRecords(userKey));
    setAssets(loadSavedAssets(userKey));
    setDeliveryRecords(loadDeliveryRecords(userKey));
    setBrandProfile(loadBrandProfile(userKey));
    setVideoQueue(loadVideoQueue(userKey));
    const preferences = loadWorkbenchPreferences(userKey);
    setSelectedRole(preferences.selectedRole);
    setProductType(preferences.productType);
    setConversionGoal(preferences.conversionGoal);
    setTaskRecords([]);
    setResult("");
    setRenderTask({ status: "idle", events: [], audioUrl: "", videoUrl: "", error: "" });
    setRetryVideoConfig(null);
  }, [authSession?.user?.id]);

  useEffect(() => {
    if (activeUserRef.current) window.localStorage.setItem(userStorageKey(HISTORY_STORAGE_KEY, activeUserRef.current), JSON.stringify(historyRecords));
  }, [historyRecords]);

  useEffect(() => {
    if (activeUserRef.current) window.localStorage.setItem(userStorageKey(ASSET_STORAGE_KEY, activeUserRef.current), JSON.stringify(assets));
  }, [assets]);

  useEffect(() => {
    if (activeUserRef.current) window.localStorage.setItem(userStorageKey(DELIVERY_STORAGE_KEY, activeUserRef.current), JSON.stringify(deliveryRecords));
  }, [deliveryRecords]);

  useEffect(() => {
    if (activeUserRef.current) window.localStorage.setItem(userStorageKey(BRAND_PROFILE_STORAGE_KEY, activeUserRef.current), JSON.stringify(brandProfile));
  }, [brandProfile]);

  useEffect(() => {
    if (activeUserRef.current) window.localStorage.setItem(userStorageKey(VIDEO_QUEUE_STORAGE_KEY, activeUserRef.current), JSON.stringify(videoQueue.slice(0, 20)));
  }, [videoQueue]);

  useEffect(() => {
    if (!activeUserRef.current) return;
    persistWorkbenchPreferences(activeUserRef.current, { selectedRole, productType, conversionGoal });
  }, [selectedRole, productType, conversionGoal]);

  useEffect(() => {
    persistConfig(MODEL_CONFIG_STORAGE_KEY, modelConfig);
  }, [modelConfig]);

  useEffect(() => {
    persistConfig(TTS_CONFIG_STORAGE_KEY, ttsConfig);
  }, [ttsConfig]);

  useEffect(() => {
    persistConfig(AVATAR_CONFIG_STORAGE_KEY, avatarConfig);
  }, [avatarConfig]);

  useEffect(() => {
    if (!authUserId) return undefined;
    let cancelled = false;
    listAssets({ apiBaseUrl: appConfig.apiBaseUrl, userId: authUserId })
      .then((records) => {
        if (cancelled) return;
        const avatar = toFrontendAsset(records.find((asset) => asset.type === "video_avatar" && asset.status === "verified"), "video");
        setAssets((current) => ({
          voice: current.voice,
          avatar: avatar || current.avatar
        }));
      })
      .catch(() => {
        // Keep local asset cache when the backend is temporarily unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, [authSession?.token, authSession?.user?.id]);

  useEffect(() => {
    if (!authUserId) return undefined;
    let cancelled = false;
    listRenderTasks({ apiBaseUrl: appConfig.apiBaseUrl, userId: authUserId })
      .then((records) => {
        if (!cancelled) setTaskRecords(Array.isArray(records) ? records : []);
      })
      .catch(() => {
        if (!cancelled) setTaskRecords([]);
      });
    return () => {
      cancelled = true;
    };
  }, [authSession?.token, authSession?.user?.id]);

  const refreshTaskRecords = async () => {
    try {
      const records = await listRenderTasks({ apiBaseUrl: appConfig.apiBaseUrl, userId: authUserId });
      setTaskRecords(Array.isArray(records) ? records : []);
    } catch {
      // Keep the last known task list if the backend is temporarily unreachable.
    }
  };

  useEffect(() => () => {
    if (typeof renderTaskStop === "function") renderTaskStop();
  }, [renderTaskStop]);

  const showToast = (message, type = "info") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  };

  const openModelConsole = (tab = "text") => {
    setModelConsoleRequest({ id: Date.now(), tab });
  };

  const openAssetAction = (action = "library") => {
    setAssetActionRequest({ id: Date.now(), action });
    setCurrentView("assets");
    setIsMobileNavOpen(false);
  };

  const retryRenderTask = async (task) => {
    const script = task?.script_text || task?.project?.rewritten_text || "";
    if (!script.trim()) {
      showToast("这个任务没有可复用的脚本内容。", "error");
      return;
    }
    setResult(script);
    setScriptText(task?.source_url || task?.project?.source_url || script.slice(0, 500));
    setScriptDuration(durationValueFromSeconds(task?.estimated_seconds));
    setRenderTask({ status: "idle", events: [], audioUrl: "", videoUrl: "", error: "", diagnosis: null });
    setRetryVideoConfig({
      sourceTaskId: task?.id || "",
      mode: task?.mode || "avatar",
      aspectRatio: task?.aspect_ratio || "9:16",
      subtitlesEnabled: task?.subtitles_enabled !== false,
      estimatedSeconds: task?.estimated_seconds
    });

    try {
      const records = await listAssets({ apiBaseUrl: appConfig.apiBaseUrl, userId: authUserId });
      const voice = records.find((asset) => asset.id === task?.voice_asset_id);
      const avatar = records.find((asset) => asset.id === task?.avatar_asset_id);
      setAssets((current) => ({
        voice: voice ? toFrontendAsset(voice, "audio") : current.voice,
        avatar: avatar ? toFrontendAsset(avatar, "video") : current.avatar
      }));
    } catch {
      // The script and render settings are still enough for a retry; keep current selected assets.
    }

    setCurrentView("rewrite");
    setIsMobileNavOpen(false);
    showToast("已带回失败任务配置，检查素材或模型后可重新生成。", "success");
  };

  const useVariantForVideo = (record, variant) => {
    const text = variant?.text || "";
    if (!text.trim()) {
      showToast("这个版本没有可用脚本文案。", "error");
      return;
    }
    setResult(text);
    setScriptText(record?.originalText || text.slice(0, 500));
    setRenderTask({ status: "idle", events: [], audioUrl: "", videoUrl: "", error: "", diagnosis: null });
    setRetryVideoConfig(null);
    setCurrentView("rewrite");
    setIsMobileNavOpen(false);
    showToast(`已带回${variant?.title || "可投放版本"}，可以直接生成视频。`, "success");
  };

  const addHistoryRecord = (record) => {
    setHistoryRecords((current) => [record, ...current].slice(0, 50));
  };

  const useQueueItemForVideo = (item) => {
    useVariantForVideo({ originalText: item.prompt || item.text }, item);
    setVideoConfigRequest({ id: Date.now(), sourceId: item.id });
  };

  const updateHistoryRecord = (id, patch) => {
    setHistoryRecords((current) => current.map((record) => record.id === id ? { ...record, ...patch, updatedAt: new Date().toISOString() } : record));
  };

  const markHistoryCopied = (id) => {
    setHistoryRecords((current) => current.map((record) => record.id === id ? { ...record, copied: true, copiedAt: new Date().toISOString() } : record));
  };

  const updateDeliveryRecord = (workId, patch) => {
    setDeliveryRecords((current) => ({
      ...current,
      [workId]: {
        status: "reviewing",
        platform: "",
        platform_url: "",
        planned_at: "",
        owner: "",
        priority: "normal",
        note: "",
        ...(current[workId] || {}),
        ...patch,
        updated_at: new Date().toISOString()
      }
    }));
  };

  const rewriteState = {
    scriptText,
    setScriptText,
    scriptMode,
    setScriptMode,
    scriptDuration,
    setScriptDuration,
    selectedRole,
    setSelectedRole,
    productType,
    setProductType,
    conversionGoal,
    setConversionGoal,
    isLoading,
    setIsLoading,
    result,
    setResult,
    copied,
    setCopied,
    inputError,
    setInputError,
    showToast,
    modelConfig,
    ttsConfig,
    avatarConfig,
    brandProfile,
    authUserId,
    addHistoryRecord,
    updateHistoryRecord,
    assets,
    setAssets,
    onNavigate: setCurrentView,
    renderTask,
    setRenderTask,
    setRenderTaskStop,
    retryVideoConfig,
    setRetryVideoConfig,
    refreshTaskRecords,
    openModelConsole,
    useVariantForVideo,
    historyRecords,
    taskRecords,
    videoQueue,
    setVideoQueue,
    videoConfigRequest,
    openAssetAction
  };

  const handleAuthenticated = (session) => {
    setAuthSession(session);
    setCurrentView("rewrite");
    setIsMobileNavOpen(false);
  };

  const handleDemoAccess = () => {
    const demoUser = { id: appConfig.userId, credits: 600, locked_credits: 0, tier: "free", invite_code: "DEMO" };
    setAuthSession({ token: `demo:${appConfig.userId}`, user: demoUser, demo: true });
    setCurrentView("rewrite");
    setIsMobileNavOpen(false);
    showToast("已进入演示工作台，正式使用建议注册账号。", "info");
  };

  const handleLogout = () => {
    setAuthSession(null);
    setCurrentView("rewrite");
    setIsMobileNavOpen(false);
    showToast("已退出登录。", "info");
  };

  const handleNavigate = (view) => {
    setCurrentView(view);
    setIsMobileNavOpen(false);
  };

  if (!authSession) {
    return (
      <>
        <Toast toast={toast} />
        <AuthView appConfig={appConfig} onAuthenticated={handleAuthenticated} onDemoAccess={handleDemoAccess} showToast={showToast} />
      </>
    );
  }

  return (
    <div className="app-shell flex h-screen bg-background text-on-surface overflow-hidden">
      <Toast toast={toast} />
      <Sidebar currentView={currentView} onNavigate={handleNavigate} modelConfig={modelConfig} />
      <MobileNavigation currentView={currentView} isOpen={isMobileNavOpen} onClose={() => setIsMobileNavOpen(false)} onNavigate={handleNavigate} />
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 shrink-0 flex items-center justify-between px-5 md:px-8 bg-background/76 backdrop-blur-xl border-b border-border-subtle/40">
          <div className="min-w-0 flex items-center gap-4">
            <button className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-on-surface text-on-primary md:hidden" type="button" onClick={() => setIsMobileNavOpen(true)} aria-label="打开导航">
              <span className="material-symbols-outlined text-[22px]">menu</span>
            </button>
            <span className="hidden h-10 w-10 items-center justify-center rounded-xl bg-on-surface text-on-primary md:inline-flex">
              <span className="material-symbols-outlined text-[22px]">{currentNav.icon}</span>
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-[0.12em] uppercase text-on-surface-variant">Marvis Studio</p>
              <h1 className="truncate text-lg md:text-xl font-semibold tracking-tight">{currentNav.title}</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 text-base text-on-surface-variant">
            <ModelConsoleEntry appConfig={workspaceAppConfig} modelConfig={modelConfig} setModelConfig={setModelConfig} ttsConfig={ttsConfig} setTtsConfig={setTtsConfig} avatarConfig={avatarConfig} setAvatarConfig={setAvatarConfig} showToast={showToast} openRequest={modelConsoleRequest} />
          </div>
        </header>
        <main className="flex-1 overflow-x-hidden overflow-y-auto custom-scrollbar px-4 pb-24 pt-4 md:px-6 md:py-5 xl:px-6 xl:py-5 2xl:px-8 2xl:py-6">
      <ViewRouter currentView={currentView} rewriteState={rewriteState} appConfig={workspaceAppConfig} currentUser={currentUser} setAuthSession={setAuthSession} modelConfig={modelConfig} brandProfile={brandProfile} setBrandProfile={setBrandProfile} historyRecords={historyRecords} taskRecords={taskRecords} deliveryRecords={deliveryRecords} markHistoryCopied={markHistoryCopied} onNavigate={handleNavigate} onOpenModelConsole={openModelConsole} onRetryTask={retryRenderTask} onUseVariantForVideo={useVariantForVideo} onUpdateDelivery={updateDeliveryRecord} assets={assets} setAssets={setAssets} showToast={showToast} onLogout={handleLogout} assetActionRequest={assetActionRequest} />
        </main>
      </div>
      <VideoQueueDock queue={videoQueue} onUse={useQueueItemForVideo} onRemove={(id) => setVideoQueue((current) => current.filter((item) => item.id !== id))} onClear={() => setVideoQueue([])} />
    </div>
  );
}

function VideoQueueDock({ queue = [], onUse, onRemove, onClear }) {
  const [open, setOpen] = useState(false);
  if (!queue.length) return null;
  return (
    <div className="fixed bottom-5 right-5 z-[80] w-[min(340px,calc(100vw-32px))]">
      {open && (
        <div className="mb-3 rounded-3xl border border-border-subtle bg-surface-card p-4 shadow-menu">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-base font-bold text-on-surface">待生成清单</p>
              <p className="mt-1 text-sm leading-6 text-on-surface-variant">已保存 {queue.length} 条脚本，逐条确认后再生成视频。</p>
            </div>
            <button className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high" type="button" onClick={() => setOpen(false)} aria-label="收起待生成清单">
              <span className="material-symbols-outlined text-[19px]">close</span>
            </button>
          </div>
          <div className="mt-3 grid max-h-[260px] gap-2 overflow-y-auto pr-1 custom-scrollbar">
            {queue.map((item, index) => (
              <div key={item.id} className="rounded-2xl bg-surface-container-low p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-on-surface">{index + 1}. {item.title || "待生成脚本"}</p>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-on-surface-variant">{item.text}</p>
                  </div>
                  <button className="shrink-0 text-on-surface-variant hover:text-error-red" type="button" onClick={() => onRemove(item.id)} aria-label="移出清单">
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                  </button>
                </div>
                <button className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-on-primary transition-all hover:bg-primary-container" type="button" onClick={() => onUse(item)}>
                  <span className="material-symbols-outlined text-[16px]">movie_edit</span>
                  载入并生成
                </button>
              </div>
            ))}
          </div>
          <button className="mt-3 h-9 w-full rounded-xl bg-surface-container-low text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high" type="button" onClick={onClear}>
            清空清单
          </button>
        </div>
      )}
      <button className="ml-auto flex h-12 items-center gap-2 rounded-full bg-on-surface px-3.5 text-sm font-semibold text-on-primary shadow-menu transition-all hover:scale-[1.01]" type="button" onClick={() => setOpen((current) => !current)}>
        <span className="material-symbols-outlined text-[20px]">playlist_add_check</span>
        <span className="hidden sm:inline">待生成</span>
        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-white/16 px-2 text-xs">{queue.length}</span>
      </button>
    </div>
  );
}

function ModelConsoleEntry({ appConfig, modelConfig, setModelConfig, ttsConfig, setTtsConfig, avatarConfig, setAvatarConfig, showToast, openRequest }) {
  const [shouldMount, setShouldMount] = useState(false);
  const [localOpenRequest, setLocalOpenRequest] = useState(null);
  const textReady = modelConfig.usesServerConfig || Boolean(modelConfig.baseUrl && modelConfig.apiKey && modelConfig.textModel);
  const ttsReady = ttsConfig?.usesServerConfig || Boolean(ttsConfig?.baseUrl && ttsConfig?.apiKey && ttsConfig?.model && ttsConfig?.voice);
  const avatarReady = avatarConfig?.usesServerConfig || Boolean(avatarConfig?.endpoint && avatarConfig?.apiKey && avatarConfig?.model);
  const isReady = textReady && (ttsReady || avatarReady);

  useEffect(() => {
    if (openRequest?.id) setShouldMount(true);
  }, [openRequest?.id]);

  const handleOpen = () => {
    setShouldMount(true);
    setLocalOpenRequest({ id: Date.now(), tab: "text" });
  };

  if (!shouldMount) {
    return (
      <div className="relative">
        <button className="inline-flex h-10 items-center gap-2.5 rounded-full border border-border-subtle/70 bg-surface-card px-4 text-base text-on-surface-variant shadow-soft transition-all hover:text-on-surface" onClick={handleOpen} type="button">
          <span className={isReady ? "status-dot" : "status-dot-off"} />
          <span className="hidden lg:inline">{modelConfig.usesServerConfig ? `${modelConfig.label} 服务端` : modelConfig.label}</span>
        </button>
        <button className="ml-2 inline-flex h-10 w-10 items-center justify-center rounded-full border border-border-subtle/70 bg-surface-card text-on-surface-variant shadow-soft transition-all hover:text-on-surface" onClick={handleOpen} type="button" aria-label="模型接入配置">
          <span className="material-symbols-outlined text-[21px]">tune</span>
        </button>
      </div>
    );
  }

  return (
    <Suspense fallback={<ModelConsoleLoading modelConfig={modelConfig} isReady={isReady} />}>
      <ModelConsole appConfig={appConfig} modelConfig={modelConfig} setModelConfig={setModelConfig} ttsConfig={ttsConfig} setTtsConfig={setTtsConfig} avatarConfig={avatarConfig} setAvatarConfig={setAvatarConfig} showToast={showToast} openRequest={openRequest?.id ? openRequest : localOpenRequest} />
    </Suspense>
  );
}

function ModelConsoleLoading({ modelConfig, isReady }) {
  return (
    <div className="relative">
      <button className="inline-flex h-10 items-center gap-2.5 rounded-full border border-border-subtle/70 bg-surface-card px-4 text-base text-on-surface-variant shadow-soft" type="button" disabled>
        <span className={isReady ? "status-dot" : "status-dot-off"} />
        <span className="hidden lg:inline">{modelConfig.usesServerConfig ? `${modelConfig.label} 服务端` : modelConfig.label}</span>
      </button>
      <button className="ml-2 inline-flex h-10 w-10 items-center justify-center rounded-full border border-border-subtle/70 bg-surface-card text-on-surface-variant shadow-soft" type="button" disabled aria-label="正在加载模型配置">
        <span className="material-symbols-outlined animate-spin text-[21px]">sync</span>
      </button>
    </div>
  );
}

function ViewRouter({ currentView, rewriteState, appConfig, currentUser, setAuthSession, modelConfig, brandProfile, setBrandProfile, historyRecords, taskRecords, deliveryRecords, markHistoryCopied, onNavigate, onOpenModelConsole, onRetryTask, onUseVariantForVideo, onUpdateDelivery, assets, setAssets, showToast, onLogout, assetActionRequest }) {
  if (currentView === "rewrite") return <RewriteWorkbench state={rewriteState} appConfig={appConfig} />;
  if (currentView === "dashboard") return (
    <LazyViewFallback>
      <Dashboard records={historyRecords} taskRecords={taskRecords} deliveryRecords={deliveryRecords} onNavigate={onNavigate} onUseVariantForVideo={onUseVariantForVideo} />
    </LazyViewFallback>
  );
  if (currentView === "history") return (
    <LazyViewFallback>
      <HistoryView appConfig={appConfig} records={historyRecords} taskRecords={taskRecords} deliveryRecords={deliveryRecords} brandProfile={brandProfile} onUpdateDelivery={onUpdateDelivery} onNavigate={onNavigate} onOpenModelConsole={onOpenModelConsole} onRetryTask={onRetryTask} onUseVariantForVideo={onUseVariantForVideo} onCopied={markHistoryCopied} />
    </LazyViewFallback>
  );
  if (currentView === "assets") return (
    <LazyViewFallback>
      <AssetManager appConfig={appConfig} assets={assets} setAssets={setAssets} taskRecords={taskRecords} showToast={showToast} actionRequest={assetActionRequest} />
    </LazyViewFallback>
  );
  if (currentView === "account") return (
    <LazyViewFallback>
      <AccountManager appConfig={appConfig} user={currentUser} setAuthSession={setAuthSession} modelConfig={modelConfig} brandProfile={brandProfile} setBrandProfile={setBrandProfile} showToast={showToast} onLogout={onLogout} />
    </LazyViewFallback>
  );
  return <RewriteWorkbench state={rewriteState} appConfig={appConfig} />;
}

function LazyViewFallback({ children }) {
  return (
    <Suspense fallback={<RouteLoading />}>
      {children}
    </Suspense>
  );
}

function RouteLoading() {
  return (
    <div className="centered-workspace view-panel">
      <div className="rounded-3xl border border-border-subtle/70 bg-surface-card p-8 text-center shadow-soft">
        <span className="material-symbols-outlined animate-spin text-[32px] text-on-surface-variant">sync</span>
        <p className="mt-4 text-base font-semibold text-on-surface">正在加载页面</p>
        <p className="mt-2 text-sm text-on-surface-variant">稍等一下，工作台正在准备当前模块。</p>
      </div>
    </div>
  );
}

function loadAuthSession() {
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed?.token || !parsed?.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

function defaultModelConfig() {
  const provider = modelProviderOptions[0];
  return {
    provider: provider.id,
    label: provider.label,
    icon: provider.icon,
    baseUrl: provider.baseUrl,
    textModel: provider.textModel,
    apiKey: "",
    description: provider.description,
    usesServerConfig: true
  };
}

function defaultTtsConfig() {
  return {
    baseUrl: "",
    apiKey: "",
    model: "gpt-4o-mini-tts",
    voice: naturalTaiwanFemaleVoicePrompt(),
    usesServerConfig: true
  };
}

function defaultAvatarConfig() {
  return {
    provider: "sync",
    endpoint: "https://api.sync.so/v2/generate",
    apiKey: "",
    model: "lipsync-2",
    usesServerConfig: true
  };
}

function loadModelConfig() {
  const fallback = defaultModelConfig();
  const saved = readStoredConfig(MODEL_CONFIG_STORAGE_KEY);
  if (!saved) return fallback;
  const provider = modelProviderOptions.find((item) => item.id === saved.provider) || modelProviderOptions[0];
  return {
    ...fallback,
    ...saved,
    provider: provider.id,
    label: provider.label,
    icon: provider.icon,
    description: provider.description,
    baseUrl: typeof saved.baseUrl === "string" ? saved.baseUrl : provider.baseUrl,
    textModel: typeof saved.textModel === "string" ? saved.textModel : provider.textModel,
    apiKey: typeof saved.apiKey === "string" ? saved.apiKey : "",
    usesServerConfig: Boolean(saved.usesServerConfig)
  };
}

function loadTtsConfig() {
  const fallback = defaultTtsConfig();
  const saved = readStoredConfig(TTS_CONFIG_STORAGE_KEY);
  if (!saved) return fallback;
  const savedVoice = typeof saved.voice === "string" ? saved.voice : fallback.voice;
  const savedModel = upgradeMiniMaxTtsModel(saved.model) || (typeof saved.model === "string" ? saved.model : fallback.model);
  const savedBaseUrl = normalizeSavedTtsBaseUrl(saved.baseUrl, savedModel, saved.provider);
  return {
    ...fallback,
    baseUrl: savedBaseUrl || fallback.baseUrl,
    apiKey: typeof saved.apiKey === "string" ? saved.apiKey : "",
    model: savedModel,
    voice: upgradeMiniMaxTtsVoice(saved.model, savedVoice) || (shouldUpgradeTtsVoicePrompt(savedVoice) ? naturalTaiwanFemaleVoicePrompt() : savedVoice),
    usesServerConfig: Boolean(saved.usesServerConfig)
  };
}

function normalizeSavedTtsBaseUrl(baseUrl, model, provider) {
  if (typeof baseUrl !== "string") return "";
  const clean = baseUrl.trim().replace(/\/+$/u, "");
  const isMiniMax = provider === "minimax" || /^speech-/i.test(model || "") || /minimax/i.test(clean);
  if (isMiniMax && /api\.minimax\.io/i.test(clean)) return clean.replace(/api\.minimax\.io/i, "api.minimax.chat");
  return clean;
}

function upgradeMiniMaxTtsModel(model) {
  return model === "speech-02-hd" ? "speech-2.8-hd" : "";
}

function upgradeMiniMaxTtsVoice(model, voice) {
  if (/^speech-/i.test(model || "") && (!voice || voice === "female-qn-qingse")) return "female-shaonv";
  return "";
}

function naturalTaiwanFemaleVoicePrompt() {
  return "28岁左右台湾女生自拍视频口播声线，普通话自然，带一点轻微台湾口音。声音偏真实生活化，有轻微气声和自然呼吸感，语速中等略快，句尾自然下落，不要播音腔、不要客服腔、不要过度甜美、不要夸张情绪，像朋友认真分享一件好用的东西。";
}

function shouldUpgradeTtsVoicePrompt(voice) {
  return /甜美自然|亲切有活力|适合电商短视频口播|年轻台湾女性声音/u.test(voice || "");
}

function loadAvatarConfig() {
  const fallback = defaultAvatarConfig();
  const saved = readStoredConfig(AVATAR_CONFIG_STORAGE_KEY);
  if (!saved) return fallback;
  return {
    ...fallback,
    provider: typeof saved.provider === "string" ? saved.provider : fallback.provider,
    endpoint: typeof saved.endpoint === "string" ? saved.endpoint : fallback.endpoint,
    apiKey: typeof saved.apiKey === "string" ? saved.apiKey : "",
    model: typeof saved.model === "string" ? saved.model : fallback.model,
    usesServerConfig: Boolean(saved.usesServerConfig)
  };
}

function readStoredConfig(key) {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function persistConfig(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore localStorage quota or privacy-mode failures.
  }
}

function defaultWorkbenchPreferences() {
  return {
    selectedRole: roleOptions[0].label,
    productType: "服饰穿搭",
    conversionGoal: goalOptions[0].value
  };
}

function loadWorkbenchPreferences(userId = "anonymous") {
  const fallback = defaultWorkbenchPreferences();
  try {
    const raw = window.localStorage.getItem(userStorageKey(WORKBENCH_PREF_STORAGE_KEY, userId)) || window.localStorage.getItem(WORKBENCH_PREF_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return fallback;
    const selectedRole = roleOptions.some((role) => role.label === parsed.selectedRole) ? parsed.selectedRole : fallback.selectedRole;
    const productType = categoryOptions.some((category) => category.value === parsed.productType || category.label === parsed.productType) ? parsed.productType : fallback.productType;
    const conversionGoal = goalOptions.some((goal) => goal.value === parsed.conversionGoal || goal.label === parsed.conversionGoal) ? parsed.conversionGoal : fallback.conversionGoal;
    return { selectedRole, productType, conversionGoal };
  } catch {
    return fallback;
  }
}

function persistWorkbenchPreferences(userId, preferences) {
  const value = {
    selectedRole: preferences.selectedRole,
    productType: preferences.productType,
    conversionGoal: preferences.conversionGoal
  };
  try {
    window.localStorage.setItem(userStorageKey(WORKBENCH_PREF_STORAGE_KEY, userId), JSON.stringify(value));
    window.localStorage.setItem(WORKBENCH_PREF_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Ignore localStorage quota or privacy-mode failures.
  }
}

function loadHistoryRecords(userId = "anonymous") {
  try {
    const raw = window.localStorage.getItem(userStorageKey(HISTORY_STORAGE_KEY, userId)) || window.localStorage.getItem(HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedAssets(userId = "anonymous") {
  try {
    const raw = window.localStorage.getItem(userStorageKey(ASSET_STORAGE_KEY, userId)) || window.localStorage.getItem(ASSET_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return { voice: null, avatar: null };
    return {
      voice: restoreSavedAsset(parsed.voice),
      avatar: restoreSavedAsset(parsed.avatar)
    };
  } catch {
    return { voice: null, avatar: null };
  }
}

function loadDeliveryRecords(userId = "anonymous") {
  try {
    const raw = window.localStorage.getItem(userStorageKey(DELIVERY_STORAGE_KEY, userId));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function loadVideoQueue(userId = "anonymous") {
  try {
    const raw = window.localStorage.getItem(userStorageKey(VIDEO_QUEUE_STORAGE_KEY, userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item?.id && item?.text).slice(0, 20) : [];
  } catch {
    return [];
  }
}

function loadBrandProfile(userId = "anonymous") {
  const fallback = { brandName: "", tone: "", forbiddenWords: "", defaultCta: "", complianceNote: "" };
  try {
    const raw = window.localStorage.getItem(userStorageKey(BRAND_PROFILE_STORAGE_KEY, userId));
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return fallback;
    return {
      brandName: typeof parsed.brandName === "string" ? parsed.brandName : "",
      tone: typeof parsed.tone === "string" ? parsed.tone : "",
      forbiddenWords: typeof parsed.forbiddenWords === "string" ? parsed.forbiddenWords : "",
      defaultCta: typeof parsed.defaultCta === "string" ? parsed.defaultCta : "",
      complianceNote: typeof parsed.complianceNote === "string" ? parsed.complianceNote : ""
    };
  } catch {
    return fallback;
  }
}

function userStorageKey(baseKey, userId) {
  return `${baseKey}.${userId || "anonymous"}`;
}

function restoreSavedAsset(asset) {
  if (!asset || typeof asset !== "object") return null;
  const url = asset.fileUrl || asset.url;
  if (!asset.id || !url) return null;
  return {
    ...asset,
    url,
    fileUrl: url,
    status: asset.status === "verified" ? "verified" : asset.status || "verified"
  };
}

function toFrontendAsset(asset, type) {
  if (!asset) return null;
  return {
    id: asset.id,
    name: resolveAssetDisplayName(asset),
    size: typeof asset.file_size === "number" ? formatFileSize(asset.file_size) : "已登记",
    url: asset.file_url,
    fileUrl: asset.file_url,
    type,
    status: asset.status
  };
}

function formatFileSize(size) {
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function resolveAssetDisplayName(asset) {
  const rawName = asset?.file_name || decodeAssetName(asset?.file_url) || asset?.id || "";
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

function durationValueFromSeconds(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 20) return "15s";
  if (value <= 35) return "30s";
  if (value <= 50) return "45s";
  return "60s";
}
