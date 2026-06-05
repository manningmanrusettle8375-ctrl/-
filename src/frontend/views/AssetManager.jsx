import { useEffect, useMemo, useRef, useState } from "react";
import { deleteAsset, listAssets, registerAsset, updateAsset } from "../lib/api.js";

const assetTabs = [
  { id: "video", label: "视频素材", icon: "videocam" },
  { id: "audio", label: "音频素材", icon: "graphic_eq" },
  { id: "favorites", label: "收藏库", icon: "star" }
];

const assetSortOptions = [
  { id: "smart", label: "智能排序" },
  { id: "recent_upload", label: "最近上传" },
  { id: "recent_used", label: "最近使用" },
  { id: "most_used", label: "使用最多" },
  { id: "name", label: "名称 A-Z" }
];

const assetStatusFilters = [
  { id: "all", label: "全部" },
  { id: "verified", label: "可用" },
  { id: "favorites", label: "收藏" },
  { id: "used", label: "已使用" },
  { id: "attention", label: "需处理" }
];

export function AssetManager({ appConfig, assets, setAssets, taskRecords = [], showToast, actionRequest }) {
  const audioInputRef = useRef(null);
  const videoInputRef = useRef(null);
  const handledActionRef = useRef(null);
  const [assetRecords, setAssetRecords] = useState([]);
  const [selectedId, setSelectedId] = useState(assets?.avatar?.id || assets?.voice?.id || "");
  const [uploading, setUploading] = useState("");
  const [activeTab, setActiveTab] = useState("video");
  const [editingId, setEditingId] = useState("");
  const [draftName, setDraftName] = useState("");
  const [busyId, setBusyId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortMode, setSortMode] = useState("smart");

  const selectedAsset = assetRecords.find((asset) => asset.id === selectedId) || assetRecords[0] || null;
  const audioRecords = useMemo(() => assetRecords.filter((asset) => asset.type === "audio"), [assetRecords]);
  const videoRecords = useMemo(() => assetRecords.filter((asset) => asset.type === "video"), [assetRecords]);
  const usageStats = useMemo(() => buildAssetUsageStats(taskRecords), [taskRecords]);
  const filteredRecords = useMemo(() => {
    const scoped = activeTab === "favorites"
      ? assetRecords.filter((asset) => asset.isDefault)
      : activeTab === "audio"
        ? audioRecords
        : videoRecords;
    return sortAssetRecords(
      filterAssetRecords(scoped, { searchQuery, statusFilter, usageStats }),
      { sortMode, usageStats }
    );
  }, [activeTab, assetRecords, audioRecords, videoRecords, searchQuery, statusFilter, sortMode, usageStats]);

  const refreshAssets = async () => {
    const records = await listAssets({ apiBaseUrl: appConfig.apiBaseUrl, userId: appConfig.userId });
    const normalized = records
      .map((asset) => toFrontendAsset(asset, asset.type === "voice_model" ? "audio" : "video"))
      .sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) || (b.createdAt || "").localeCompare(a.createdAt || ""));
    setAssetRecords(normalized);
    const defaultVoice = normalized.find((asset) => asset.type === "audio" && asset.isDefault) || normalized.find((asset) => asset.type === "audio" && asset.status === "verified");
    const defaultAvatar = normalized.find((asset) => asset.type === "video" && asset.isDefault) || normalized.find((asset) => asset.type === "video" && asset.status === "verified");
    setAssets?.((current) => ({
      voice: restoreChoice(current.voice, normalized) || defaultVoice || null,
      avatar: restoreChoice(current.avatar, normalized) || defaultAvatar || null
    }));
    setSelectedId((current) => current && normalized.some((asset) => asset.id === current) ? current : defaultAvatar?.id || defaultVoice?.id || normalized[0]?.id || "");
    return normalized;
  };

  useEffect(() => {
    let cancelled = false;
    refreshAssets().catch((error) => {
      if (!cancelled) showToast?.(error instanceof Error ? `读取资产库失败：${error.message}` : "读取资产库失败。", "error");
    });
    return () => {
      cancelled = true;
    };
  }, [appConfig.apiBaseUrl, appConfig.userId]);

  useEffect(() => {
    if (!actionRequest?.id || handledActionRef.current === actionRequest.id) return;
    handledActionRef.current = actionRequest.id;
    if (actionRequest.action === "upload_video") {
      setActiveTab("video");
      showToast?.("请选择一段正脸清晰的人物视频素材。", "info");
      window.setTimeout(() => videoInputRef.current?.click(), 250);
    }
    if (actionRequest.action === "upload_audio") {
      setActiveTab("audio");
      showToast?.("请选择一段清晰口播音频，可作为现成音频或声音克隆参考。", "info");
      window.setTimeout(() => audioInputRef.current?.click(), 250);
    }
    if (actionRequest.action === "library") {
      showToast?.("已打开素材库，可以选择、收藏或上传素材。", "info");
    }
  }, [actionRequest?.id, actionRequest?.action]);

  const handleAssetChange = async (event, type) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const validation = validateAssetFile(file, type);
    if (!validation.ok) {
      showToast?.(validation.message, "error");
      event.target.value = "";
      return;
    }
    if (validation.message) showToast?.(validation.message, "info");
    setUploading(type);
    const localUrl = URL.createObjectURL(file);
    const localAsset = {
      id: `local-${Date.now()}`,
      name: file.name,
      displayName: file.name,
      size: formatFileSize(file.size),
      url: localUrl,
      fileUrl: localUrl,
      type,
      status: "uploading",
      createdAt: new Date().toISOString()
    };
    setAssetRecords((current) => [localAsset, ...current]);
    setSelectedId(localAsset.id);
    try {
      const remoteAsset = await registerAsset({
        apiBaseUrl: appConfig.apiBaseUrl,
        userId: appConfig.userId,
        file,
        type: type === "audio" ? "voice_model" : "video_avatar"
      });
      const defaulted = await updateAsset({
        apiBaseUrl: appConfig.apiBaseUrl,
        userId: appConfig.userId,
        assetId: remoteAsset.id,
        patch: { is_default: true }
      });
      const nextAsset = toFrontendAsset(defaulted, type);
      setAssetRecords((current) => [nextAsset, ...current.filter((asset) => asset.id !== localAsset.id && asset.id !== nextAsset.id)]);
      setSelectedId(nextAsset.id);
      setAssets?.((current) => ({ ...current, [type === "audio" ? "voice" : "avatar"]: nextAsset }));
      showToast?.(`${type === "audio" ? "音频" : "视频"}素材已上传，并加入收藏库。`, "success");
    } catch (error) {
      setAssetRecords((current) => current.map((asset) => asset.id === localAsset.id ? { ...asset, status: "failed" } : asset));
      showToast?.(error instanceof Error ? error.message : "素材上传失败。", "error");
    } finally {
      setUploading("");
      event.target.value = "";
    }
  };

  const selectAsset = (asset) => {
    setSelectedId(asset.id);
    setAssets?.((current) => ({
      ...current,
      [asset.type === "audio" ? "voice" : "avatar"]: asset
    }));
  };

  const toggleFavoriteAsset = async (asset) => {
    if (!asset.id || asset.id.startsWith("local-")) return;
    setBusyId(asset.id);
    try {
      const updated = await updateAsset({
        apiBaseUrl: appConfig.apiBaseUrl,
        userId: appConfig.userId,
        assetId: asset.id,
        patch: { is_default: !asset.isDefault }
      });
      const normalized = toFrontendAsset(updated, asset.type);
      setAssetRecords((current) => current.map((item) => item.id === asset.id ? normalized : item));
      selectAsset(normalized);
      showToast?.(normalized.isDefault ? "已加入收藏库。" : "已从收藏库移除。", "success");
      void refreshAssets();
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : "更新收藏状态失败。", "error");
    } finally {
      setBusyId("");
    }
  };

  const startRename = (asset) => {
    setEditingId(asset.id);
    setDraftName(asset.displayName || asset.name || "");
  };

  const saveRename = async (asset) => {
    const nextName = draftName.trim();
    if (!nextName) {
      showToast?.("素材名称不能为空。", "error");
      return;
    }
    setBusyId(asset.id);
    try {
      const updated = await updateAsset({
        apiBaseUrl: appConfig.apiBaseUrl,
        userId: appConfig.userId,
        assetId: asset.id,
        patch: { file_name: nextName }
      });
      const normalized = toFrontendAsset(updated, asset.type);
      setAssetRecords((current) => current.map((item) => item.id === asset.id ? normalized : item));
      setAssets?.((current) => ({
        voice: current.voice?.id === asset.id ? normalized : current.voice,
        avatar: current.avatar?.id === asset.id ? normalized : current.avatar
      }));
      setEditingId("");
      setDraftName("");
      showToast?.("素材名称已更新。", "success");
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : "重命名失败。", "error");
    } finally {
      setBusyId("");
    }
  };

  const removeAsset = async (asset) => {
    if (!asset.id || asset.id.startsWith("local-")) return;
    setBusyId(asset.id);
    try {
      await deleteAsset({ apiBaseUrl: appConfig.apiBaseUrl, userId: appConfig.userId, assetId: asset.id });
      const remaining = assetRecords.filter((item) => item.id !== asset.id);
      setAssetRecords(remaining);
      setSelectedId((current) => current === asset.id ? remaining[0]?.id || "" : current);
      setAssets?.((current) => ({
        voice: current.voice?.id === asset.id ? remaining.find((item) => item.type === "audio") || null : current.voice,
        avatar: current.avatar?.id === asset.id ? remaining.find((item) => item.type === "video") || null : current.avatar
      }));
      showToast?.("素材已删除。", "success");
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : "删除素材失败。", "error");
    } finally {
      setBusyId("");
    }
  };

  const currentCount = assetRecords.filter((asset) => asset.status === "verified").length;

  return (
    <div className="mx-auto w-full max-w-[1560px] overflow-x-hidden pt-2 pb-12 view-panel">
      <input ref={audioInputRef} className="hidden" type="file" accept="audio/*" onChange={(event) => handleAssetChange(event, "audio")} />
      <input ref={videoInputRef} className="hidden" type="file" accept="video/*" onChange={(event) => handleAssetChange(event, "video")} />

      <section className="rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Asset Library</p>
            <h2 className="mt-2 text-4xl font-bold">素材库</h2>
            <p className="mt-3 max-w-[760px] text-lg leading-8 text-on-surface-variant">视频素材用于数字人口播；音频素材主要用于现成音频或声音克隆。上传过的素材会持续保留，新上传不会覆盖旧文件。</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <button className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-surface-container-low px-5 text-base font-semibold text-on-surface hover:bg-surface-container-high" type="button" onClick={() => audioInputRef.current?.click()}>
              <span className={`material-symbols-outlined text-[20px] ${uploading === "audio" ? "animate-spin" : ""}`}>{uploading === "audio" ? "sync" : "upload_file"}</span>
              添加音频
            </button>
            <button className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-base font-semibold text-on-primary hover:bg-primary-container" type="button" onClick={() => videoInputRef.current?.click()}>
              <span className={`material-symbols-outlined text-[20px] ${uploading === "video" ? "animate-spin" : ""}`}>{uploading === "video" ? "sync" : "video_call"}</span>
              添加视频
            </button>
          </div>
        </div>

        <div className="mt-6 grid gap-3 md:grid-cols-4">
          <StatCard label="可用于生成" value={currentCount} icon="verified" dark />
          <StatCard label="音频素材" value={audioRecords.length} icon="graphic_eq" />
          <StatCard label="视频素材" value={videoRecords.length} icon="videocam" />
          <button className="text-left" type="button" onClick={() => setActiveTab("favorites")}>
            <StatCard label="收藏库" value={assetRecords.filter((asset) => asset.isDefault).length} icon="star" />
          </button>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <CurrentAssetCard label="当前视频素材" asset={assets?.avatar} empty="还没有选择视频素材" icon="videocam" />
          <CurrentAssetCard label="当前音频素材" asset={assets?.voice} empty="未选择时会按文案自动配音" icon="graphic_eq" />
        </div>
      </section>

      <div className="mt-5 grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_480px] 2xl:grid-cols-[minmax(0,1fr)_520px]">
        <section className="min-w-0 rounded-[28px] border border-border-subtle/70 bg-surface-card p-5 shadow-soft">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex rounded-2xl bg-surface-container-low p-1.5">
              {assetTabs.map((tab) => (
                <button key={tab.id} className={`flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all ${activeTab === tab.id ? "bg-white text-on-surface shadow-[0_1px_8px_rgba(15,23,42,0.06)]" : "text-on-surface-variant hover:text-on-surface"}`} type="button" onClick={() => setActiveTab(tab.id)}>
                  <span className="material-symbols-outlined text-[18px]">{tab.icon}</span>
                  {tab.label}
                </button>
              ))}
            </div>
            <p className="text-sm text-on-surface-variant">{filteredRecords.length} 条素材</p>
          </div>

          <AssetToolbar
            searchQuery={searchQuery}
            sortMode={sortMode}
            statusFilter={statusFilter}
            totalCount={filteredRecords.length}
            onSearchQuery={setSearchQuery}
            onSortMode={setSortMode}
            onStatusFilter={setStatusFilter}
          />

          <UploadQualityTips activeTab={activeTab} />

          <div className="mt-5 grid gap-3 2xl:grid-cols-2">
            {filteredRecords.length === 0 && <EmptyAssetList activeTab={activeTab} onAddAudio={() => audioInputRef.current?.click()} onAddVideo={() => videoInputRef.current?.click()} />}
            {filteredRecords.map((asset) => (
              <AssetRow
                key={asset.id}
                asset={asset}
                busy={busyId === asset.id}
                editing={editingId === asset.id}
                draftName={draftName}
                selected={selectedAsset?.id === asset.id}
                onDraftName={setDraftName}
                onCancelEdit={() => setEditingId("")}
                onDelete={() => removeAsset(asset)}
                onRename={() => startRename(asset)}
                onSaveRename={() => saveRename(asset)}
                onSelect={() => selectAsset(asset)}
                onToggleFavorite={() => toggleFavoriteAsset(asset)}
                usage={usageStats[asset.id]}
              />
            ))}
          </div>
        </section>

        <aside className="min-w-0 overflow-hidden rounded-[28px] border border-border-subtle/70 bg-surface-card p-5 shadow-soft xl:sticky xl:top-5 xl:max-h-[calc(100vh-120px)] xl:overflow-y-auto custom-scrollbar">
          <AssetPreview asset={selectedAsset} usage={selectedAsset ? usageStats[selectedAsset.id] : null} />
        </aside>
      </div>
    </div>
  );
}

function AssetRow({ asset, selected, editing, draftName, busy, usage, onSelect, onRename, onSaveRename, onCancelEdit, onDraftName, onToggleFavorite, onDelete }) {
  const readiness = assetReadiness(asset);
  const fit = assetFitMeta(asset, usage);
  const lipSyncFit = lipSyncFitMeta(asset, usage);
  return (
    <div className={`rounded-2xl border p-4 transition-all ${selected ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white"}`}>
      <div className="grid gap-3">
        <button className="flex min-w-0 flex-1 items-start gap-3 text-left" type="button" onClick={onSelect}>
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl material-symbols-outlined text-[23px] ${asset.type === "audio" ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"}`}>{asset.type === "audio" ? "graphic_eq" : "videocam"}</span>
          <span className="min-w-0 flex-1">
            {editing ? (
              <input className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-base font-semibold outline-none focus:border-primary focus:ring-4 focus:ring-primary/10" value={draftName} onChange={(event) => onDraftName(event.target.value)} onClick={(event) => event.stopPropagation()} />
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <span className="truncate text-base font-semibold text-on-surface">{asset.displayName || asset.name}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${readiness.className}`}>{readiness.label}</span>
                {asset.isDefault && <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-on-primary">收藏</span>}
                {selected && <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-on-surface-variant">Current</span>}
              </span>
            )}
            <span className="mt-1 block text-sm text-on-surface-variant">{asset.size} · {formatDateTime(asset.createdAt)} · {readiness.hint}</span>
            <span className="mt-2 flex flex-wrap gap-1.5">
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${lipSyncFit.className}`}>{lipSyncFit.label}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${fit.className}`}>{fit.label}</span>
              <span className="rounded-full bg-surface-container-low px-2 py-0.5 text-xs text-on-surface-variant">{usage?.count || 0} 个作品使用</span>
              <span className="rounded-full bg-surface-container-low px-2 py-0.5 text-xs text-on-surface-variant">{usage?.lastUsedAt ? `最近 ${formatDateTime(usage.lastUsedAt)}` : "暂未使用"}</span>
            </span>
          </span>
        </button>

        <div className="flex flex-wrap gap-2 border-t border-border-subtle/70 pt-3">
          {editing ? (
            <>
              <IconButton icon="check" label="保存" onClick={onSaveRename} disabled={busy} />
              <IconButton icon="close" label="取消" onClick={onCancelEdit} disabled={busy} />
            </>
          ) : (
            <>
              <IconButton icon="star" label="收藏" onClick={onToggleFavorite} disabled={busy || asset.status !== "verified"} active={asset.isDefault} />
              <IconButton icon="edit" label="重命名" onClick={onRename} disabled={busy || asset.id?.startsWith("local-")} />
              <IconButton icon="delete" label="删除" onClick={onDelete} disabled={busy || asset.id?.startsWith("local-")} danger />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function AssetToolbar({ searchQuery, statusFilter, sortMode, totalCount, onSearchQuery, onStatusFilter, onSortMode }) {
  return (
    <div className="mt-4 rounded-2xl border border-border-subtle/70 bg-white p-3">
      <div className="grid gap-3 lg:grid-cols-[minmax(220px,1fr)_220px]">
        <label className="flex h-11 items-center gap-2 rounded-xl bg-surface-container-low px-3">
          <span className="material-symbols-outlined text-[18px] text-on-surface-variant">search</span>
          <input
            className="min-w-0 flex-1 bg-transparent text-sm text-on-surface outline-none placeholder-text-placeholder"
            value={searchQuery}
            onChange={(event) => onSearchQuery(event.target.value)}
            placeholder="搜索素材名称、ID 或链接"
          />
          {searchQuery && (
            <button className="material-symbols-outlined text-[17px] text-on-surface-variant" type="button" onClick={() => onSearchQuery("")}>close</button>
          )}
        </label>
        <label className="flex h-11 items-center gap-2 rounded-xl bg-surface-container-low px-3">
          <span className="material-symbols-outlined text-[18px] text-on-surface-variant">sort</span>
          <select className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-on-surface outline-none" value={sortMode} onChange={(event) => onSortMode(event.target.value)}>
            {assetSortOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {assetStatusFilters.map((filter) => (
          <button key={filter.id} className={`h-9 rounded-full px-3 text-xs font-semibold transition-all ${statusFilter === filter.id ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => onStatusFilter(filter.id)}>
            {filter.label}
          </button>
        ))}
        <span className="ml-auto text-xs text-on-surface-variant">当前 {totalCount} 条</span>
      </div>
    </div>
  );
}

function AssetPreview({ asset, usage }) {
  if (!asset) {
    return (
      <div className="flex min-h-[520px] flex-col items-center justify-center text-center text-on-surface-variant">
        <span className="material-symbols-outlined text-[42px]">inventory_2</span>
        <p className="mt-4 text-xl font-semibold text-on-surface">选择一个素材</p>
        <p className="mt-2 max-w-[300px] text-base leading-7">素材预览、文件信息和收藏状态会显示在这里。</p>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Preview</p>
          <h3 className="mt-2 truncate text-2xl font-bold">{asset.displayName || asset.name}</h3>
          <p className="mt-2 text-sm text-on-surface-variant">{asset.type === "audio" ? "音频素材" : "视频素材"} · {asset.size}</p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium ${asset.status === "verified" ? "bg-emerald-50 text-emerald-700" : asset.status === "failed" ? "bg-red-50 text-red-700" : "bg-surface-container-low text-on-surface-variant"}`}>{asset.status === "verified" ? "Ready" : asset.status}</span>
      </div>

      <div className="mt-5 rounded-2xl bg-surface-container-low p-3">
        {asset.type === "audio" ? (
          <div className="flex min-h-[220px] flex-col justify-center rounded-xl bg-white p-4">
            <span className="material-symbols-outlined text-[38px] text-on-surface-variant">graphic_eq</span>
            <audio className="mt-5 w-full" src={asset.url} controls />
          </div>
        ) : (
          <video className="mx-auto block max-h-[440px] max-w-full rounded-xl bg-black object-contain" src={asset.url} controls />
        )}
      </div>

      {(() => {
        const fit = assetFitMeta(asset, usage);
        const lipSyncFit = lipSyncFitMeta(asset, usage);
        return (
          <div className="mt-4 grid gap-3">
            <div className={`rounded-2xl border p-4 ${lipSyncFit.panelClassName}`}>
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined mt-0.5 text-[22px]">{lipSyncFit.icon}</span>
                <div>
                  <p className="text-base font-bold">{lipSyncFit.title}</p>
                  <p className="mt-1 text-sm leading-6 opacity-85">{lipSyncFit.text}</p>
                </div>
              </div>
            </div>
            <div className={`rounded-2xl border p-4 ${fit.panelClassName}`}>
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined mt-0.5 text-[22px]">{fit.icon}</span>
                <div>
                  <p className="text-base font-bold">{fit.label}</p>
                  <p className="mt-1 text-sm leading-6 opacity-85">{fit.text}</p>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        <InfoLine label="关联作品" value={`${usage?.count || 0} 个`} />
        <InfoLine label="最近使用" value={usage?.lastUsedAt ? formatDateTime(usage.lastUsedAt) : "暂未使用"} />
        <InfoLine label="素材 ID" value={asset.id} />
        <InfoLine label="上传时间" value={formatDateTime(asset.createdAt)} />
        <InfoLine label="文件链接" value={asset.url} link />
        <InfoLine label="收藏状态" value={asset.isDefault ? "已收藏" : "未收藏"} />
      </div>
    </div>
  );
}

function CurrentAssetCard({ label, asset, empty, icon }) {
  const ready = asset?.status === "verified";
  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-white p-4">
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[20px] ${ready ? "bg-emerald-50 text-emerald-700" : "bg-surface-container-low text-on-surface-variant"}`}>{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-on-surface-variant">{label}</p>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ready ? "bg-emerald-50 text-emerald-700" : "bg-surface-container-low text-on-surface-variant"}`}>{ready ? "可用" : "待选择"}</span>
          </div>
          <p className="mt-1 truncate text-base font-semibold text-on-surface">{asset?.displayName || asset?.name || empty}</p>
        </div>
      </div>
    </div>
  );
}

function UploadQualityTips({ activeTab }) {
  const isAudio = activeTab === "audio";
  const isFavorites = activeTab === "favorites";
  const title = isAudio ? "音频素材建议" : isFavorites ? "收藏库使用建议" : "视频素材建议";
  const tips = isAudio
    ? ["现成音频必须和文案内容一致，否则口型和字幕会错位。", "声音克隆参考音频建议 10-60 秒清晰人声。", "没有音频素材也能生成，系统会按文案自动配音。"]
    : isFavorites
      ? ["把常用视频和音频点亮星标，生成时能更快切换。", "收藏不是覆盖旧素材，所有上传过的素材仍会保留。", "建议收藏一组验证成功的素材组合，后续批量出片更稳。"]
      : ["建议使用 15-20 秒、正脸清晰、嘴部无遮挡的人物视频。", "优先 mp4，竖屏 9:16 更适合电商短视频。", "文件需小于 25MB；素材地址上线时必须能公网访问。"];
  return (
    <div className="mt-4 rounded-2xl border border-border-subtle/70 bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined mt-0.5 text-[21px] text-on-surface-variant">{isAudio ? "graphic_eq" : isFavorites ? "star" : "video_camera_front"}</span>
        <div className="min-w-0">
          <p className="text-sm font-bold text-on-surface">{title}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {tips.map((tip) => (
              <span key={tip} className="rounded-full bg-surface-container-low px-3 py-1 text-xs font-semibold text-on-surface-variant">{tip}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, icon, dark = false }) {
  return (
    <div className={`rounded-2xl border p-4 ${dark ? "border-on-surface bg-on-surface text-on-primary" : "border-border-subtle/70 bg-white text-on-surface"}`}>
      <span className="material-symbols-outlined text-[22px]">{icon}</span>
      <p className="mt-2 text-3xl font-bold">{value}</p>
      <p className={`mt-1 text-sm ${dark ? "text-on-primary/70" : "text-on-surface-variant"}`}>{label}</p>
    </div>
  );
}

function validateAssetFile(file, type) {
  const maxBytes = 25 * 1024 * 1024;
  if (file.size > maxBytes) {
    return { ok: false, message: "测试素材请控制在 25MB 以内，建议先压缩后再上传。" };
  }
  if (type === "video") {
    if (!file.type.startsWith("video/")) return { ok: false, message: "请上传视频文件，例如 mp4、mov 或 webm。" };
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext && !["mp4", "mov", "webm", "m4v"].includes(ext)) {
      return { ok: true, message: "这个视频格式可能不够稳定，建议优先使用 mp4。" };
    }
    return { ok: true, message: "视频建议 15-20 秒、正脸清晰、嘴部无遮挡，对口型成功率更高。" };
  }
  if (!file.type.startsWith("audio/")) return { ok: false, message: "请上传音频文件，例如 mp3、wav 或 m4a。" };
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext && !["mp3", "wav", "m4a", "aac", "ogg"].includes(ext)) {
    return { ok: true, message: "这个音频格式可能不够稳定，建议优先使用 mp3 或 wav。" };
  }
  return { ok: true, message: "音频可作为现成音频或声音克隆参考；若用于现成音频，请确保内容和文案一致。" };
}

function IconButton({ icon, label, onClick, disabled, danger = false, active = false }) {
  return (
    <button className={`inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-45 ${danger ? "bg-red-50 text-red-700 hover:bg-red-100" : active ? "bg-white text-on-surface ring-1 ring-border-subtle" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"}`} type="button" onClick={onClick} disabled={disabled}>
      <span className="material-symbols-outlined text-[17px]" style={active ? { fontVariationSettings: "'FILL' 1" } : undefined}>{icon}</span>
      {label}
    </button>
  );
}

function InfoLine({ label, value, link = false }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-2xl bg-surface-container-low p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-on-surface-variant">{label}</p>
      {link && value ? (
        <a className="mt-2 block max-w-full break-all text-sm font-medium leading-6 text-on-surface underline" href={value} target="_blank" rel="noreferrer">{value}</a>
      ) : (
        <p className="mt-2 truncate text-sm font-medium text-on-surface">{value || "暂无"}</p>
      )}
    </div>
  );
}

function EmptyAssetList({ activeTab, onAddAudio, onAddVideo }) {
  const title = activeTab === "audio" ? "还没有音频素材" : activeTab === "favorites" ? "收藏库还是空的" : "还没有视频素材";
  const text = activeTab === "audio"
    ? "上传一段口播音频后，可以作为现成音频或声音克隆参考；没有音频也可以按文案自动配音。"
    : activeTab === "favorites"
      ? "点亮素材右侧的星标，就会进入收藏库，生成时更容易切换。"
      : "上传一段女生或数字人正脸视频，生成对口型口播时会优先使用它。";
  return (
    <div className="rounded-3xl border border-dashed border-border-subtle bg-surface-container-low p-10 text-center">
      <span className="material-symbols-outlined text-[38px] text-on-surface-variant">inventory_2</span>
      <p className="mt-4 text-xl font-semibold text-on-surface">{title}</p>
      <p className="mx-auto mt-2 max-w-[420px] text-base leading-7 text-on-surface-variant">{text}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        {activeTab !== "video" && <button className="h-11 rounded-xl bg-surface-card px-4 text-sm font-semibold text-on-surface" type="button" onClick={onAddAudio}>添加音频</button>}
        {activeTab !== "audio" && <button className="h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary" type="button" onClick={onAddVideo}>添加视频</button>}
      </div>
    </div>
  );
}

function assetReadiness(asset) {
  if (asset.status === "verified") {
    return { label: "可用于生成", hint: "Ready", className: "bg-emerald-50 text-emerald-700" };
  }
  if (asset.status === "failed") {
    return { label: "不可用", hint: "上传或登记失败", className: "bg-red-50 text-red-700" };
  }
  return { label: "处理中", hint: asset.status || "处理中", className: "bg-amber-50 text-amber-700" };
}

function assetFitMeta(asset, usage) {
  if (asset.status !== "verified") {
    return {
      label: "暂不可用",
      text: asset.status === "failed" ? "这个素材登记失败，建议删除后重新上传。" : "素材还在处理中，暂时不能用于生成视频。",
      icon: asset.status === "failed" ? "error" : "hourglass_top",
      className: asset.status === "failed" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700",
      panelClassName: asset.status === "failed" ? "border-red-100 bg-red-50 text-red-950" : "border-amber-200 bg-amber-50 text-amber-950"
    };
  }
  if (asset.type === "video") {
    return {
      label: usage?.count ? "常用口播素材" : "适合对口型",
      text: usage?.count ? `已经关联 ${usage.count} 个作品，适合继续生成同风格电商口播。` : "视频素材已就绪，可用于数字人口播和对口型生成。",
      icon: "person_play",
      className: "bg-emerald-50 text-emerald-700",
      panelClassName: "border-emerald-100 bg-emerald-50 text-emerald-900"
    };
  }
  return {
    label: usage?.count ? "常用音频素材" : "可用于口播音频",
    text: usage?.count ? `已经关联 ${usage.count} 个作品，适合复用固定声音风格。` : "音频素材已就绪，可作为现成音频或声音克隆参考。",
    icon: "record_voice_over",
    className: "bg-blue-50 text-blue-700",
    panelClassName: "border-blue-100 bg-blue-50 text-blue-950"
  };
}

function lipSyncFitMeta(asset, usage) {
  if (asset.status !== "verified") {
    return {
      label: "不建议",
      title: "不建议对口型",
      text: "素材还不可用，先处理上传或登记问题，再用于生成。",
      icon: "error",
      className: "bg-red-50 text-red-700",
      panelClassName: "border-red-100 bg-red-50 text-red-950"
    };
  }
  if (asset.type === "audio") {
    return {
      label: "参考音频",
      title: "适合做声音参考",
      text: "音频本身不决定嘴型质量。用作现成音频时必须和文案一致；用作声音克隆时建议清晰人声、少背景音乐。",
      icon: "record_voice_over",
      className: "bg-blue-50 text-blue-700",
      panelClassName: "border-blue-100 bg-blue-50 text-blue-950"
    };
  }
  const name = `${asset.displayName || asset.name || ""}`.toLowerCase();
  const weakName = /(broll|空镜|风景|商品|手部|背影|侧脸|遮挡|蒙版|远景|mask|side|back|product)/i.test(name);
  if (weakName) {
    return {
      label: "一般",
      title: "对口型适配一般",
      text: "文件名看起来不像标准正脸口播素材。可以生成 demo，但建议先预览确认人物正脸清晰、嘴部无遮挡。",
      icon: "visibility",
      className: "bg-amber-50 text-amber-700",
      panelClassName: "border-amber-200 bg-amber-50 text-amber-950"
    };
  }
  return {
    label: usage?.count ? "适合" : "适合",
    title: usage?.count ? "适合对口型，已验证使用" : "适合对口型",
    text: usage?.count ? `这个视频已被 ${usage.count} 个作品使用过，适合继续复用。` : "建议仍人工预览一次：正脸清晰、嘴部无遮挡、15-30 秒，会更适合电商口播对口型。",
    icon: "verified",
    className: "bg-emerald-50 text-emerald-700",
    panelClassName: "border-emerald-100 bg-emerald-50 text-emerald-900"
  };
}

function buildAssetUsageStats(taskRecords = []) {
  const stats = {};
  const touch = (assetId, task) => {
    if (!assetId) return;
    const current = stats[assetId] || { count: 0, lastUsedAt: "", works: [] };
    const usedAt = task.updated_at || task.created_at || "";
    stats[assetId] = {
      count: current.count + 1,
      lastUsedAt: !current.lastUsedAt || usedAt > current.lastUsedAt ? usedAt : current.lastUsedAt,
      works: [...current.works, task.id].slice(-8)
    };
  };
  taskRecords.forEach((task) => {
    touch(task.voice_asset_id, task);
    touch(task.avatar_asset_id, task);
  });
  return stats;
}

function filterAssetRecords(records, { searchQuery, statusFilter, usageStats }) {
  const query = searchQuery.trim().toLowerCase();
  return records.filter((asset) => {
    if (query) {
      const haystack = [asset.displayName, asset.name, asset.id, asset.url].filter(Boolean).join(" ").toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (statusFilter === "verified" && asset.status !== "verified") return false;
    if (statusFilter === "favorites" && !asset.isDefault) return false;
    if (statusFilter === "used" && !usageStats[asset.id]?.count) return false;
    if (statusFilter === "attention" && asset.status === "verified") return false;
    return true;
  });
}

function sortAssetRecords(records, { sortMode, usageStats }) {
  return [...records].sort((a, b) => {
    if (sortMode === "recent_upload") return compareDateDesc(a.createdAt, b.createdAt);
    if (sortMode === "recent_used") return compareDateDesc(usageStats[b.id]?.lastUsedAt, usageStats[a.id]?.lastUsedAt);
    if (sortMode === "most_used") return (usageStats[b.id]?.count || 0) - (usageStats[a.id]?.count || 0) || compareDateDesc(a.createdAt, b.createdAt);
    if (sortMode === "name") return String(a.displayName || a.name || "").localeCompare(String(b.displayName || b.name || ""), "zh-CN");
    return Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault))
      || Number(b.status === "verified") - Number(a.status === "verified")
      || (usageStats[b.id]?.count || 0) - (usageStats[a.id]?.count || 0)
      || compareDateDesc(a.createdAt, b.createdAt);
  });
}

function compareDateDesc(a, b) {
  return String(b || "").localeCompare(String(a || ""));
}

function restoreChoice(choice, records) {
  if (!choice?.id) return null;
  return records.find((asset) => asset.id === choice.id) || null;
}

function toFrontendAsset(asset, type) {
  if (!asset) return null;
  return {
    id: asset.id,
    name: asset.file_name || asset.file_url.split("/").pop() || asset.id,
    displayName: resolveAssetName(asset.file_name || asset.file_url.split("/").pop() || asset.id, type, asset.created_at),
    size: typeof asset.file_size === "number" ? formatFileSize(asset.file_size) : "已登记",
    url: asset.file_url,
    fileUrl: asset.file_url,
    type,
    status: asset.status,
    isDefault: Boolean(asset.is_default),
    createdAt: asset.created_at,
    updatedAt: asset.updated_at
  };
}

function formatFileSize(size) {
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function resolveAssetName(rawName, type, createdAt) {
  const cleaned = typeof rawName === "string" ? rawName.trim() : "";
  if (cleaned && !looksCorruptedName(cleaned)) return cleaned;
  const fallbackType = type === "audio" ? "音频素材" : "视频素材";
  const suffix = createdAt ? ` · ${formatDateTime(createdAt)}` : "";
  return `${fallbackType}${suffix}`;
}

function looksCorruptedName(name) {
  if (!name) return true;
  if (/^\?+(\.[a-z0-9]+)?$/i.test(name)) return true;
  if (/^[\uFFFD?._\-\s0-9a-zA-Z]+$/.test(name) && !/[a-zA-Z\u4e00-\u9fa5]/.test(name)) return true;
  return false;
}
