import { useEffect, useMemo, useState } from "react";
import { listRenderTasks } from "../lib/api.js";
import { scanScriptCompliance } from "../lib/compliance.js";
import { modelConsoleTabForDiagnosis, resolveTaskDiagnosis } from "../lib/taskDiagnosis.js";

const tabs = [
  { id: "works", label: "成片", icon: "video_library" },
  { id: "videos", label: "生成记录", icon: "movie" },
  { id: "scripts", label: "文案", icon: "text_snippet" }
];

const taskFilters = [
  { id: "all", label: "全部" },
  { id: "completed_url", label: "已完成" },
  { id: "failed", label: "失败" },
  { id: "running", label: "生成中" }
];

export function HistoryView({ appConfig, records = [], taskRecords = [], deliveryRecords = {}, brandProfile, onUpdateDelivery, onNavigate, onOpenModelConsole, onRetryTask, onUseVariantForVideo, onCopied }) {
  const [activeTab, setActiveTab] = useState(taskRecords.some((task) => task.video_url) ? "works" : "videos");
  const [taskFilter, setTaskFilter] = useState("all");
  const [liveTaskRecords, setLiveTaskRecords] = useState(taskRecords);
  const [activeTaskId, setActiveTaskId] = useState(taskRecords[0]?.id || "");
  const [activeScriptId, setActiveScriptId] = useState(records[0]?.id || "");
  const [copied, setCopied] = useState("");
  const [isLoadingTasks, setIsLoadingTasks] = useState(false);

  useEffect(() => {
    setLiveTaskRecords(taskRecords);
  }, [taskRecords]);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingTasks(true);
    listRenderTasks({ apiBaseUrl: appConfig.apiBaseUrl, userId: appConfig.userId })
      .then((items) => {
        if (!cancelled) setLiveTaskRecords(Array.isArray(items) ? items : []);
      })
      .catch(() => {
        if (!cancelled) setLiveTaskRecords(taskRecords);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingTasks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [appConfig.apiBaseUrl, appConfig.userId, taskRecords]);

  const filteredTasks = useMemo(() => {
    if (taskFilter === "all") return liveTaskRecords;
    if (taskFilter === "running") return liveTaskRecords.filter((task) => task.state !== "completed_url" && task.state !== "failed");
    return liveTaskRecords.filter((task) => task.state === taskFilter);
  }, [liveTaskRecords, taskFilter]);
  const completedWorks = useMemo(() => liveTaskRecords.filter((task) => task.video_url), [liveTaskRecords]);
  const [activeWorkId, setActiveWorkId] = useState(taskRecords.find((task) => task.video_url)?.id || "");

  const activeTask = filteredTasks.find((task) => task.id === activeTaskId) || filteredTasks[0] || null;
  const activeWork = completedWorks.find((task) => task.id === activeWorkId) || completedWorks[0] || null;
  const activeScript = records.find((record) => record.id === activeScriptId) || records[0] || null;

  useEffect(() => {
    if (!activeTaskId && filteredTasks[0]?.id) setActiveTaskId(filteredTasks[0].id);
    if (activeTaskId && filteredTasks.length && !filteredTasks.some((task) => task.id === activeTaskId)) setActiveTaskId(filteredTasks[0].id);
  }, [activeTaskId, filteredTasks]);

  useEffect(() => {
    if (!activeWorkId && completedWorks[0]?.id) setActiveWorkId(completedWorks[0].id);
    if (activeWorkId && completedWorks.length && !completedWorks.some((task) => task.id === activeWorkId)) setActiveWorkId(completedWorks[0].id);
  }, [activeWorkId, completedWorks]);

  useEffect(() => {
    if (!activeScriptId && records[0]?.id) setActiveScriptId(records[0].id);
  }, [activeScriptId, records]);

  const copyText = async (key, text) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      setCopied("");
    }
  };

  const handleCopyScript = async () => {
    if (!activeScript) return;
    await copyText(`script-${activeScript.id}`, activeScript.content);
    onCopied?.(activeScript.id);
  };

  if (!records.length && !liveTaskRecords.length) {
    return (
      <div className="centered-workspace view-panel">
        <section className="w-full max-w-[1080px] rounded-3xl border border-border-subtle/70 bg-surface-card p-12 text-center shadow-soft">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-container-low material-symbols-outlined text-[32px]">history</span>
          <p className="mt-6 text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Production Library</p>
          <h2 className="mt-3 text-4xl font-bold">还没有历史记录</h2>
          <p className="mx-auto mt-4 max-w-[640px] text-lg leading-8 text-on-surface-variant">这里会保存文案、生成记录和成片视频。先去剧本重构页生成一次，完成后会自动出现在这里。</p>
          <button className="mt-8 h-12 rounded-2xl bg-primary px-6 text-base font-semibold text-on-primary shadow-soft hover:bg-primary-container" type="button" onClick={() => onNavigate?.("rewrite")}>去生成第一条脚本</button>
        </section>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 pt-2 pb-8 view-panel">
      <section className="rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Production Library</p>
            <h2 className="mt-2 text-4xl font-bold">作品历史</h2>
            <p className="mt-3 text-lg leading-8 text-on-surface-variant">集中查看文案、生成过程、成片视频和失败原因。</p>
          </div>
          <div className="grid grid-cols-3 gap-3 md:w-[420px]">
            <SummaryCard label="文案" value={records.length} icon="text_snippet" />
            <SummaryCard label="生成记录" value={liveTaskRecords.length} icon="movie" />
            <SummaryCard label="成片" value={liveTaskRecords.filter((task) => task.video_url).length} icon="play_circle" />
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex rounded-2xl bg-surface-container-low p-1.5">
            {tabs.map((tab) => (
              <button key={tab.id} className={`flex h-11 items-center gap-2 rounded-xl px-5 text-base font-semibold transition-all ${activeTab === tab.id ? "bg-white text-on-surface shadow-[0_1px_8px_rgba(15,23,42,0.06)]" : "text-on-surface-variant hover:text-on-surface"}`} type="button" onClick={() => setActiveTab(tab.id)}>
                <span className="material-symbols-outlined text-[19px]">{tab.icon}</span>
                {tab.label}
              </button>
            ))}
          </div>
          {activeTab === "videos" && (
            <div className="flex flex-wrap gap-2">
              {taskFilters.map((filter) => (
                <button key={filter.id} className={`h-10 rounded-full px-4 text-sm font-medium transition-all ${taskFilter === filter.id ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"}`} type="button" onClick={() => setTaskFilter(filter.id)}>{filter.label}</button>
              ))}
            </div>
          )}
        </div>
      </section>

      {activeTab === "works" ? (
        <WorksLibrary
          activeWork={activeWork}
          brandProfile={brandProfile}
          copied={copied}
          isLoading={isLoadingTasks}
          works={completedWorks}
          onCopy={copyText}
          onNavigate={onNavigate}
          onRetryTask={onRetryTask}
          onSelect={setActiveWorkId}
          deliveryRecords={deliveryRecords}
          onUpdateDelivery={onUpdateDelivery}
        />
      ) : activeTab === "videos" ? (
        <VideoTaskCenter
          activeTask={activeTask}
          copied={copied}
          isLoading={isLoadingTasks}
          tasks={filteredTasks}
          onCopy={copyText}
          onSelect={setActiveTaskId}
          onNavigate={onNavigate}
          onOpenModelConsole={onOpenModelConsole}
          onRetryTask={onRetryTask}
        />
      ) : (
        <ScriptHistoryCenter
          activeScript={activeScript}
          copied={copied}
          records={records}
          onCopy={handleCopyScript}
          onSelect={setActiveScriptId}
          onNavigate={onNavigate}
          onUseVariantForVideo={onUseVariantForVideo}
        />
      )}
    </div>
  );
}

function VideoTaskCenter({ tasks, activeTask, isLoading, copied, onSelect, onCopy, onNavigate, onOpenModelConsole, onRetryTask }) {
  return (
    <div className="mt-5 grid min-w-0 gap-5 xl:grid-cols-[380px_minmax(0,1fr)] 2xl:grid-cols-[420px_minmax(0,1fr)]">
      <section className="min-w-0 rounded-3xl border border-border-subtle/70 bg-surface-card p-5 shadow-soft">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-xl font-bold">生成记录</h3>
            <p className="mt-1 text-sm text-on-surface-variant">查看生成中、失败和已完成的视频记录。</p>
          </div>
          {isLoading && <span className="material-symbols-outlined animate-spin text-[20px] text-on-surface-variant">sync</span>}
        </div>
        <div className="mt-4 grid max-h-[calc(100vh-290px)] gap-3 overflow-y-auto pr-1 custom-scrollbar">
          {tasks.length === 0 && <EmptyList icon="movie" title="暂无匹配任务" text="切换筛选条件，或先去生成一个视频。" action="去生成" onAction={() => onNavigate?.("rewrite")} />}
          {tasks.map((task) => (
            <TaskCard key={task.id} task={task} active={activeTask?.id === task.id} onClick={() => onSelect(task.id)} />
          ))}
        </div>
      </section>

      <section className="min-w-0 overflow-hidden rounded-3xl border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
        {activeTask ? (
          <TaskDetail task={activeTask} copied={copied} onCopy={onCopy} onNavigate={onNavigate} onOpenModelConsole={onOpenModelConsole} onRetryTask={onRetryTask} />
        ) : (
          <EmptyDetail icon="movie" title="选择一条生成记录" text="生成状态、预览、下载和错误信息会显示在这里。" />
        )}
      </section>
    </div>
  );
}

function WorksLibrary({ works, activeWork, brandProfile, isLoading, copied, onSelect, onCopy, onNavigate, onRetryTask, deliveryRecords, onUpdateDelivery }) {
  return (
    <div className="mt-5 grid min-w-0 gap-5 xl:grid-cols-[minmax(760px,1fr)_430px] 2xl:grid-cols-[minmax(820px,1fr)_460px]">
      <section className="min-w-0 rounded-[28px] border border-border-subtle/70 bg-surface-card p-5 shadow-soft sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-2xl font-bold">成片</h3>
            <p className="mt-1 max-w-[680px] text-base leading-7 text-on-surface-variant">按“能不能直接复用”组织成片，运营可以快速预览、下载、复制链接和继续生成同款。</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-surface-container-low px-3 py-1.5 text-sm font-semibold text-on-surface-variant">{works.length} 条成片</span>
            {isLoading && <span className="inline-flex items-center gap-2 text-sm text-on-surface-variant"><span className="material-symbols-outlined animate-spin text-[18px]">sync</span>同步中</span>}
          </div>
        </div>

        {works.length === 0 ? (
          <div className="mt-5">
            <EmptyList icon="video_library" title="还没有成片视频" text="生成成功的视频会自动进入这里，方便预览、复制链接和复用配置。" action="去生成视频" onAction={() => onNavigate?.("rewrite")} />
          </div>
        ) : (
          <div className="mt-5 grid gap-4">
            {works.map((work) => (
              <WorkCard key={work.id} work={work} delivery={deliveryRecords?.[work.id]} active={activeWork?.id === work.id} onClick={() => onSelect(work.id)} />
            ))}
          </div>
        )}
      </section>

      <section className="min-w-0 overflow-hidden rounded-[28px] border border-border-subtle/70 bg-surface-card p-4 shadow-soft xl:sticky xl:top-5 xl:max-h-[calc(100vh-120px)] xl:overflow-y-auto custom-scrollbar">
        {activeWork ? (
          <WorkDetail work={activeWork} brandProfile={brandProfile} delivery={deliveryRecords?.[activeWork.id]} copied={copied} onCopy={onCopy} onRetryTask={onRetryTask} onUpdateDelivery={onUpdateDelivery} />
        ) : (
          <EmptyDetail icon="play_circle" title="选择一个成片" text="视频预览、链接和复用入口会显示在这里。" />
        )}
      </section>
    </div>
  );
}

function WorkCard({ work, delivery, active, onClick }) {
  const deliveryMeta = deliveryStatusMeta(delivery?.status);
  const script = cleanScriptPreview(work.script_text || work.project?.rewritten_text || "");
  return (
    <button className={`group grid min-h-[212px] overflow-hidden rounded-[24px] border bg-white p-3 text-left transition-all sm:grid-cols-[160px_minmax(0,1fr)] lg:grid-cols-[176px_minmax(0,1fr)] ${active ? "border-primary ring-2 ring-primary/10 shadow-soft" : "border-border-subtle/70 hover:border-primary/50 hover:shadow-soft"}`} type="button" onClick={onClick}>
      <div className="relative h-full min-h-[188px] overflow-hidden rounded-[18px] bg-black">
        <video className="aspect-[9/16] h-full max-h-[260px] w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" src={work.video_url} muted preload="metadata" />
        <span className="absolute bottom-2 left-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-black/72 px-2.5 text-xs font-semibold text-white backdrop-blur">
          <span className="material-symbols-outlined text-[15px]">play_arrow</span>
          预览
        </span>
      </div>
      <div className="flex min-w-0 flex-col p-3 sm:pl-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${deliveryMeta.className}`}>{deliveryMeta.label}</span>
            <span className="rounded-full bg-surface-container-low px-2.5 py-1 text-xs font-medium text-on-surface-variant">{renderModeShortLabel(work.mode)}</span>
          </div>
          <span className="material-symbols-outlined hidden text-[20px] text-on-surface-variant transition-transform group-hover:translate-x-0.5 sm:block">chevron_right</span>
        </div>
        <p className="mt-4 line-clamp-2 text-xl font-bold leading-8 text-on-surface">{safeTaskTitle(work)}</p>
        <p className="mt-3 line-clamp-2 max-w-[760px] text-base leading-7 text-on-surface-variant">{script || "暂无脚本摘要"}</p>
        <div className="mt-auto grid grid-cols-3 gap-3 pt-5">
          <WorkMiniMeta label="画幅" value={work.aspect_ratio || "9:16"} />
          <WorkMiniMeta label="时长" value={`${work.estimated_seconds || 0}s`} />
          <WorkMiniMeta label="日期" value={formatShortDate(work.created_at)} />
        </div>
      </div>
    </button>
  );
}

function WorkMiniMeta({ label, value }) {
  return (
    <span className="min-w-0 rounded-2xl bg-surface-container-low px-4 py-3">
      <span className="block text-[11px] font-medium text-on-surface-variant">{label}</span>
      <span className="mt-1 block truncate text-base font-bold text-on-surface">{value}</span>
    </span>
  );
}

function WorkDetail({ work, brandProfile, delivery, copied, onCopy, onRetryTask, onUpdateDelivery }) {
  const script = work.script_text || work.project?.rewritten_text || "";
  const currentDelivery = delivery || { status: "reviewing", platform_url: "", note: "" };
  const publishHints = buildPublishHints(work, currentDelivery, script, brandProfile);
  const deliveryMeta = deliveryStatusMeta(currentDelivery.status);
  return (
    <div className="min-w-0">
      <div className="rounded-[24px] bg-surface-container-low p-3">
        <div className="grid min-w-0 gap-4 sm:grid-cols-[190px_minmax(0,1fr)] xl:grid-cols-1">
          <div className="relative mx-auto w-full max-w-[240px] overflow-hidden rounded-[20px] bg-black xl:max-w-[240px] 2xl:max-w-[260px]">
            <video className="aspect-[9/16] max-h-[370px] w-full bg-black object-contain" src={work.video_url} controls />
          </div>
          <div className="flex min-w-0 flex-col justify-between rounded-[20px] bg-white p-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-3 py-1.5 text-sm font-semibold ${deliveryMeta.className}`}>{deliveryMeta.label}</span>
                <span className="rounded-full bg-surface-container-low px-3 py-1.5 text-sm font-medium text-on-surface-variant">{renderModeFullLabel(work.mode)}</span>
              </div>
              <h3 className="mt-3 line-clamp-2 text-xl font-bold leading-tight 2xl:text-2xl">{safeTaskTitle(work)}</h3>
              <p className="mt-2 text-sm text-on-surface-variant">{formatDate(work.created_at)} · {work.aspect_ratio || "9:16"} · {work.estimated_seconds || 0} 秒</p>
            </div>
            <WorkActionBar work={work} script={script} delivery={currentDelivery} copied={copied} onCopy={onCopy} onRetryTask={onRetryTask} />
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <InfoCard compact label="模式" value={renderModeShortLabel(work.mode)} />
        <InfoCard compact label="画幅" value={work.aspect_ratio || "9:16"} />
        <InfoCard compact label="时长" value={`${work.estimated_seconds || 0} 秒`} />
      </div>

      <PublishHintPanel hints={publishHints} compact />

      <DetailsCard title="本次口播稿" subtitle="用于复查字幕和口播节奏" icon="format_quote" defaultOpen>
        <p className="max-h-[220px] overflow-y-auto whitespace-pre-wrap rounded-xl bg-surface-container-low p-4 text-base leading-[1.85] text-on-surface custom-scrollbar">{script || "暂无脚本内容"}</p>
      </DetailsCard>

      <GenerationArchivePanel task={work} compact />

      <DeliveryPanel workId={work.id} delivery={currentDelivery} onUpdateDelivery={onUpdateDelivery} compact />
    </div>
  );
}

function WorkActionBar({ work, script, delivery, copied, onCopy, onRetryTask }) {
  return (
    <div className="mt-4 grid gap-3">
      <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-3">
        <ActionLink icon="open_in_new" label="打开视频" href={work.video_url} />
        <ActionDownloadLink icon="download" label="下载视频" href={work.video_url} fileName={createVideoFileName(work)} />
        <ActionButton icon="link" label={copied === `work-${work.id}` ? "已复制" : "复制链接"} disabled={!work.video_url} onClick={() => onCopy(`work-${work.id}`, work.video_url)} />
      </div>
      <details className="rounded-2xl border border-border-subtle/70 bg-surface-container-low px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-on-surface-variant">
          <span className="inline-flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">more_horiz</span>
            更多操作
          </span>
          <span className="material-symbols-outlined text-[18px]">expand_more</span>
        </summary>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <ActionButton icon="content_copy" label={copied === `work-script-${work.id}` ? "已复制脚本" : "复制脚本"} disabled={!script} onClick={() => onCopy(`work-script-${work.id}`, script)} />
          <ActionButton icon="archive" label="导出作品包" onClick={() => exportWorkPackage(work, delivery)} />
          <ActionButton icon="replay" label="生成同款" disabled={!script} onClick={() => onRetryTask?.(work)} />
        </div>
      </details>
    </div>
  );
}

function GenerationArchivePanel({ task, compact = false }) {
  const provider = task.mode === "avatar" ? task.avatar_config?.provider || "视频生成模型" : task.mode === "remix" ? "本地合成引擎" : "无脸字幕引擎";
  const archiveItems = [
    { icon: "confirmation_number", label: "任务 ID", value: task.id || "未记录", copyable: true },
    { icon: "folder", label: "项目 ID", value: task.project_id || "未记录", copyable: true },
    { icon: "account_tree", label: "生成模式", value: renderModeFullLabel(task.mode) },
    { icon: "tune", label: "模型/引擎", value: provider },
    { icon: "graphic_eq", label: "音频素材", value: task.voice_asset_id || (task.audio_url ? "系统 TTS 已生成" : "系统 TTS / 未记录"), copyable: Boolean(task.voice_asset_id) },
    { icon: "person_play", label: "视频素材", value: task.mode === "faceless" ? "无脸模式无需视频素材" : task.avatar_asset_id || "未记录视频素材", copyable: Boolean(task.avatar_asset_id) },
    { icon: "paid", label: "冻结/扣费", value: `${task.locked_credits || 0} 点` },
    { icon: "schedule", label: "创建时间", value: formatDate(task.created_at) || "未记录" },
    { icon: "update", label: "更新时间", value: formatDate(task.updated_at) || "未记录" },
    { icon: "fingerprint", label: "溯源水印", value: task.trace_watermark || "未记录", copyable: Boolean(task.trace_watermark) }
  ];
  const visibleItems = compact ? archiveItems.slice(0, 6) : archiveItems;

  return (
    <details className="mt-4 rounded-2xl border border-border-subtle/70 bg-white p-5" open={!compact}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
        <span>
          <span className="block text-base font-semibold text-on-surface">生成档案</span>
          <span className="mt-1 block text-sm text-on-surface-variant">素材、模型、扣费和溯源信息集中在这里。</span>
        </span>
        <span className="material-symbols-outlined text-[20px] text-on-surface-variant">expand_more</span>
      </summary>
      <div className="mt-4 grid gap-2">
        {visibleItems.map((item) => (
          <ArchiveRow key={item.label} item={item} />
        ))}
      </div>
      {(task.audio_url || task.video_url || task.error_log) && (
        <details className="mt-3 rounded-xl bg-surface-container-low px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-on-surface-variant">链接与错误详情</summary>
          <div className="mt-3 grid gap-2 text-sm leading-6">
            <ArchiveValue label="音频链接" value={task.audio_url} />
            <ArchiveValue label="视频链接" value={task.video_url} />
            <ArchiveValue label="失败原因" value={task.error_log} />
          </div>
        </details>
      )}
    </details>
  );
}

function DetailsCard({ title, subtitle, icon, defaultOpen = false, children }) {
  return (
    <details className="mt-4 rounded-2xl border border-border-subtle/70 bg-white p-5" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-container-low material-symbols-outlined text-[20px] text-on-surface-variant">{icon}</span>
          <span className="min-w-0">
            <span className="block text-base font-semibold text-on-surface">{title}</span>
            <span className="mt-1 block truncate text-sm text-on-surface-variant">{subtitle}</span>
          </span>
        </span>
        <span className="material-symbols-outlined text-[20px] text-on-surface-variant">expand_more</span>
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

function ArchiveRow({ item }) {
  const copy = async () => {
    if (!item.copyable || !item.value) return;
    try {
      await navigator.clipboard.writeText(item.value);
    } catch {
      // Ignore clipboard failures in passive archive rows.
    }
  };
  return (
    <button className={`flex min-w-0 items-center gap-3 rounded-xl bg-surface-container-low px-3 py-2 text-left ${item.copyable ? "hover:bg-surface-container-high" : "cursor-default"}`} type="button" onClick={copy}>
      <span className="material-symbols-outlined text-[18px] text-on-surface-variant">{item.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-on-surface-variant">{item.label}</span>
        <span className="block max-w-full truncate text-sm font-semibold text-on-surface">{item.value || "暂无"}</span>
      </span>
      {item.copyable && <span className="material-symbols-outlined text-[16px] text-on-surface-variant">content_copy</span>}
    </button>
  );
}

function ArchiveValue({ label, value }) {
  if (!value) return null;
  return (
    <div className="grid min-w-0 gap-1 rounded-lg bg-white px-3 py-2">
      <span className="text-xs font-semibold text-on-surface-variant">{label}</span>
      <span className="block max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-sm text-on-surface" title={value}>{value}</span>
    </div>
  );
}

function DeliveryPanel({ workId, delivery, onUpdateDelivery, compact = false }) {
  const statusOptions = [
    { id: "reviewing", label: "待审核", icon: "rate_review" },
    { id: "delivered", label: "已交付", icon: "send" },
    { id: "published", label: "已发布", icon: "public" }
  ];
  const platformOptions = ["", "抖音", "小红书", "快手", "视频号", "淘宝直播", "京东", "其他"];
  const priorityOptions = [
    { id: "low", label: "低" },
    { id: "normal", label: "普通" },
    { id: "high", label: "高" }
  ];
  const content = (
    <>
      <div className="flex items-center justify-between gap-3">
        <div>
          {!compact && <p className="text-base font-semibold">发布状态</p>}
          <p className="mt-1 text-sm text-on-surface-variant">记录这条视频现在发到哪一步。</p>
        </div>
        <span className={`rounded-full px-3 py-1.5 text-sm font-semibold ${deliveryStatusMeta(delivery.status).className}`}>{deliveryStatusMeta(delivery.status).label}</span>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        {statusOptions.map((option) => (
          <button key={option.id} className={`flex h-11 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-all ${delivery.status === option.id ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle bg-white hover:bg-surface-container-low"}`} type="button" onClick={() => onUpdateDelivery?.(workId, { status: option.id })}>
            <span className="material-symbols-outlined text-[18px]">{option.icon}</span>
            {option.label}
          </button>
        ))}
      </div>
      <details className="mt-4 rounded-2xl bg-surface-container-low px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-on-surface-variant">
          <span className="inline-flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">edit_note</span>
            发布信息
          </span>
          <span className="material-symbols-outlined text-[18px]">expand_more</span>
        </summary>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-semibold text-on-surface-variant">发布平台</span>
            <select className="mt-2 h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-on-surface outline-none focus:border-primary focus:ring-4 focus:ring-primary/10" value={delivery.platform || ""} onChange={(event) => onUpdateDelivery?.(workId, { platform: event.target.value })}>
              {platformOptions.map((platform) => <option key={platform || "empty"} value={platform}>{platform || "未选择"}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-on-surface-variant">计划发布时间</span>
            <input className="mt-2 h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-on-surface outline-none focus:border-primary focus:ring-4 focus:ring-primary/10" type="datetime-local" value={delivery.planned_at || ""} onChange={(event) => onUpdateDelivery?.(workId, { planned_at: event.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-on-surface-variant">负责人</span>
            <input className="mt-2 h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-on-surface outline-none placeholder-text-placeholder focus:border-primary focus:ring-4 focus:ring-primary/10" value={delivery.owner || ""} placeholder="例如：小王 / 运营 A" onChange={(event) => onUpdateDelivery?.(workId, { owner: event.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-on-surface-variant">优先级</span>
            <select className="mt-2 h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-on-surface outline-none focus:border-primary focus:ring-4 focus:ring-primary/10" value={delivery.priority || "normal"} onChange={(event) => onUpdateDelivery?.(workId, { priority: event.target.value })}>
              {priorityOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
        </div>
        <label className="mt-3 block">
          <span className="text-sm font-semibold text-on-surface-variant">平台链接</span>
          <input className="mt-2 h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-on-surface outline-none placeholder-text-placeholder focus:border-primary focus:ring-4 focus:ring-primary/10" value={delivery.platform_url || ""} placeholder="例如：抖音/小红书/快手发布链接" onChange={(event) => onUpdateDelivery?.(workId, { platform_url: event.target.value })} />
        </label>
        <label className="mt-3 block">
          <span className="text-sm font-semibold text-on-surface-variant">备注</span>
          <textarea className="mt-2 min-h-[78px] w-full resize-none rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm leading-6 text-on-surface outline-none placeholder-text-placeholder focus:border-primary focus:ring-4 focus:ring-primary/10" value={delivery.note || ""} placeholder="例如：等客户确认；周五发布；素材口型还要复查。" onChange={(event) => onUpdateDelivery?.(workId, { note: event.target.value })} />
        </label>
        {delivery.platform_url && (
          <a className="mt-3 inline-flex text-sm font-semibold text-on-surface underline" href={delivery.platform_url} target="_blank" rel="noreferrer">打开发布链接</a>
        )}
      </details>
    </>
  );

  if (compact) {
    return (
      <DetailsCard title="发布管理" subtitle="平台、负责人和发布时间" icon="send">
        {content}
      </DetailsCard>
    );
  }

  return (
    <div className="mt-5 rounded-2xl border border-border-subtle/70 bg-white p-5">
      {content}
    </div>
  );
}

function PublishHintPanel({ hints, compact = false }) {
  const tone = hints.level === "ready"
    ? "border-emerald-100 bg-emerald-50 text-emerald-900"
    : hints.level === "blocked"
      ? "border-red-100 bg-red-50 text-red-950"
      : "border-amber-200 bg-amber-50 text-amber-950";
  const icon = hints.level === "ready" ? "task_alt" : hints.level === "blocked" ? "error" : "tips_and_updates";
  return (
    <div className={`mt-4 rounded-2xl border p-4 sm:p-5 ${tone}`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex gap-3">
          <span className="material-symbols-outlined mt-0.5 text-[24px]">{icon}</span>
          <div>
            <p className="text-base font-bold">发布前提示</p>
            <p className="mt-1 text-sm leading-6 opacity-85">{hints.summary}</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-white/75 px-3 py-1.5 text-sm font-semibold">{hints.statusLabel}</span>
      </div>

      <div className={`mt-4 grid gap-2 ${compact ? "sm:grid-cols-3" : "md:grid-cols-3"}`}>
        {hints.primary.map((item) => (
          <div key={item.id} className="rounded-xl bg-white/75 px-3 py-3">
            <div className="flex items-center gap-2">
              <span className={`material-symbols-outlined text-[18px] ${item.tone}`}>{item.icon}</span>
              <p className="text-sm font-bold text-on-surface">{item.label}</p>
            </div>
            <p className="mt-2 text-sm leading-6 text-on-surface-variant">{item.value}</p>
          </div>
        ))}
      </div>

      <details className="mt-3 rounded-xl bg-white/75 px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-on-surface">
          <span>展开技术详情</span>
          <span className="material-symbols-outlined text-[18px]">expand_more</span>
        </summary>
        <div className="mt-3 grid gap-2 text-sm leading-6 text-on-surface-variant">
          {hints.details.map((item) => (
            <div key={item.label} className="flex justify-between gap-3 border-t border-border-subtle/70 pt-2 first:border-t-0 first:pt-0">
              <span>{item.label}</span>
              <span className="max-w-[62%] truncate text-right font-medium text-on-surface">{item.value}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function TaskDetail({ task, copied, onCopy, onNavigate, onOpenModelConsole, onRetryTask }) {
  const status = taskStatusMeta(task.state);
  const project = task.project || {};
  const events = Array.isArray(task.events) ? task.events : [];
  const script = task.script_text || project.rewritten_text || "";

  return (
    <div>
      <div className="flex flex-col gap-4 border-b border-border-subtle/70 pb-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ${status.className}`}>
              <span className="material-symbols-outlined text-[17px]">{status.icon}</span>
              {status.label}
            </span>
            <span className="rounded-full bg-surface-container-low px-3 py-1.5 text-sm text-on-surface-variant">{renderModeFullLabel(task.mode)}</span>
            <span className="rounded-full bg-surface-container-low px-3 py-1.5 text-sm text-on-surface-variant">{task.aspect_ratio || "9:16"}</span>
            <span className="rounded-full bg-surface-container-low px-3 py-1.5 text-sm text-on-surface-variant">{task.subtitles_enabled === false ? "字幕关闭" : "动态字幕"}</span>
            <span className="rounded-full bg-surface-container-low px-3 py-1.5 text-sm text-on-surface-variant">{task.locked_credits || 0} 点</span>
          </div>
          <h3 className="mt-4 line-clamp-2 text-3xl font-bold leading-tight">{safeTaskTitle(task)}</h3>
          <p className="mt-2 text-sm text-on-surface-variant">{task.id} · {formatDate(task.created_at)}</p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <ActionLink icon="open_in_new" label="打开视频" href={task.video_url} />
          <details className="relative">
            <summary className="flex h-11 cursor-pointer list-none items-center gap-2 rounded-xl bg-surface-container-low px-4 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high">
              <span className="material-symbols-outlined text-[18px]">more_horiz</span>
              更多操作
            </summary>
            <div className="absolute right-0 top-[calc(100%+8px)] z-20 grid w-[220px] gap-2 rounded-2xl border border-border-subtle bg-white p-2 shadow-menu">
              <ActionButton icon="content_copy" label={copied === `task-${task.id}` ? "已复制脚本" : "复制脚本"} onClick={() => onCopy(`task-${task.id}`, script)} />
              <ActionButton icon="replay" label="修复后重试" disabled={!script} onClick={() => onRetryTask?.(task)} />
              <ActionButton icon="link" label={copied === `video-${task.id}` ? "已复制链接" : "复制视频链接"} disabled={!task.video_url} onClick={() => onCopy(`video-${task.id}`, task.video_url)} />
              <ActionDownloadLink icon="download" label="下载视频" href={task.video_url} fileName={createVideoFileName(task)} />
              <ActionButton icon="archive" label="导出作品包" disabled={!task.video_url} onClick={() => exportWorkPackage(task)} />
            </div>
          </details>
        </div>
      </div>

      <div className="mt-5 grid min-w-0 gap-5 2xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid min-w-0 gap-5">
          <div className="rounded-2xl border border-border-subtle/70 bg-white p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-base font-semibold">成片预览</p>
              <span className="text-sm text-on-surface-variant">{task.video_url ? "视频已生成" : "等待视频结果"}</span>
            </div>
            <div className="mt-4 grid min-w-0 gap-5 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
              <div className="min-w-0 rounded-2xl bg-surface-container-low p-3">
                {task.video_url ? (
                  <video className="mx-auto aspect-[9/16] max-h-[420px] w-full max-w-[300px] rounded-xl bg-black object-contain" src={task.video_url} controls />
                ) : (
                  <PreviewPlaceholder icon="movie" title="暂无视频预览" text={task.state === "failed" ? "任务失败，未生成视频。" : "任务完成后会自动显示视频。"} />
                )}
              </div>
              <div className="grid min-w-0 content-start gap-4">
                <div className="grid grid-cols-3 gap-3">
                  <InfoCard label="预计时长" value={`${task.estimated_seconds || 0} 秒`} />
                  <InfoCard label="输出画幅" value={task.aspect_ratio || "9:16"} />
                  <InfoCard label="字幕" value={task.subtitles_enabled === false ? "关闭" : "开启"} />
                </div>
                <div className="grid gap-3 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
                  <MediaBox label="音频试听" url={task.audio_url} type="audio" />
                  <MediaBox label="视频链接" url={task.video_url} type="link" />
                </div>
                {(task.error_diagnosis || task.error_log) && <FailureDiagnosisCard task={task} onNavigate={onNavigate} onOpenModelConsole={onOpenModelConsole} onRetryTask={onRetryTask} />}
              </div>
            </div>
          </div>

          <GenerationArchivePanel task={task} />
          <TaskReviewPanel task={task} onRetryTask={onRetryTask} onNavigate={onNavigate} onOpenModelConsole={onOpenModelConsole} />

          <div className="rounded-2xl border border-border-subtle/70 bg-white p-5">
            <p className="text-base font-semibold">口播脚本</p>
            <p className="mt-4 max-h-[260px] overflow-y-auto whitespace-pre-wrap rounded-xl bg-surface-container-low p-4 text-base leading-[1.85] text-on-surface custom-scrollbar">{script || "暂无脚本内容"}</p>
          </div>
        </div>

        <aside className="min-w-0 rounded-2xl border border-border-subtle/70 bg-white p-5">
          <p className="text-base font-semibold">任务进度</p>
          <div className="mt-4 grid gap-3">
            {events.length === 0 && <p className="rounded-xl bg-surface-container-low px-4 py-3 text-sm text-on-surface-variant">暂无事件记录</p>}
            {[...events].reverse().map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

function TaskReviewPanel({ task, onRetryTask, onNavigate, onOpenModelConsole }) {
  const review = buildTaskReview(task);
  const diagnosis = task.state === "failed" || task.error_log ? resolveTaskDiagnosis(task) : null;
  const canRetry = Boolean(task.script_text || task.project?.rewritten_text);
  const handlePrimaryAction = () => {
    if (diagnosis?.action_target === "assets") onNavigate?.("assets");
    else if (diagnosis?.action_target === "model_console") onOpenModelConsole?.(modelConsoleTabForDiagnosis(diagnosis));
    else if (diagnosis?.action_target === "account") onNavigate?.("account");
    else if (canRetry) onRetryTask?.(task);
  };

  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-base font-semibold">生成复盘</p>
          <p className="mt-1 text-sm leading-6 text-on-surface-variant">{review.summary}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${review.toneClass}`}>{review.label}</span>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3">
        <MiniMetric icon="timer" label="总耗时" value={review.elapsedLabel} />
        <MiniMetric icon="paid" label="算力" value={`${task.locked_credits || 0} 点`} />
        <MiniMetric icon="movie_edit" label="模式" value={renderModeShortLabel(task.mode)} />
      </div>

      <div className="mt-4 grid gap-2">
        {review.stageRows.map((row) => (
          <div key={row.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-container-low px-3 py-2">
            <span className="inline-flex min-w-0 items-center gap-2">
              <span className={`material-symbols-outlined text-[17px] ${row.done ? "text-emerald-700" : "text-on-surface-variant"}`}>{row.done ? "check_circle" : row.icon}</span>
              <span className="truncate text-sm font-medium text-on-surface">{row.label}</span>
            </span>
            <span className="shrink-0 text-xs font-semibold text-on-surface-variant">{row.durationLabel}</span>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-xl bg-surface-container-low p-3">
        <p className="text-sm font-semibold text-on-surface">下次建议</p>
        <p className="mt-1 text-sm leading-6 text-on-surface-variant">{review.nextStep}</p>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {diagnosis ? (
          <button className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary transition-all hover:bg-primary-container" type="button" onClick={handlePrimaryAction}>
            <span className="material-symbols-outlined text-[18px]">{diagnosis.action_target === "model_console" ? "tune" : diagnosis.action_target === "assets" ? "inventory_2" : "arrow_forward"}</span>
            {diagnosis.action_label}
          </button>
        ) : (
          <ActionButton icon="replay" label="复用同款配置" disabled={!canRetry} onClick={() => onRetryTask?.(task)} />
        )}
        <ActionButton icon="inventory_2" label="查看素材库" onClick={() => onNavigate?.("assets")} />
      </div>
    </div>
  );
}

function MiniMetric({ icon, label, value }) {
  return (
    <div className="rounded-xl bg-surface-container-low p-3">
      <span className="material-symbols-outlined text-[18px] text-on-surface-variant">{icon}</span>
      <p className="mt-1 text-xs text-on-surface-variant">{label}</p>
      <p className="mt-1 truncate text-sm font-bold text-on-surface">{value}</p>
    </div>
  );
}

function FailureDiagnosisCard({ task, onNavigate, onOpenModelConsole, onRetryTask }) {
  const diagnosis = resolveTaskDiagnosis(task);
  const steps = Array.isArray(diagnosis.fix_steps) ? diagnosis.fix_steps : [];
  const tone = diagnosis.severity === "warning" ? {
    wrap: "border-amber-200 bg-amber-50",
    icon: "bg-amber-100 text-amber-700",
    badge: "bg-white text-amber-700",
    button: "bg-amber-700 text-white hover:bg-amber-800",
    label: "需要注意"
  } : {
    wrap: "border-red-100 bg-red-50",
    icon: "bg-red-100 text-error-red",
    badge: "bg-white text-error-red",
    button: "bg-error-red text-white hover:bg-red-700",
    label: "需要处理"
  };
  const canNavigate = ["assets", "rewrite", "account"].includes(diagnosis.action_target);
  const canOpenModelConsole = diagnosis.action_target === "model_console";
  const canRetry = diagnosis.action_target === "rewrite" || diagnosis.code === "provider_timeout";
  const primaryIcon = diagnosis.action_target === "model_console"
    ? "tune"
    : diagnosis.action_target === "assets"
      ? "inventory_2"
      : diagnosis.action_target === "account"
        ? "manage_accounts"
        : canRetry
          ? "replay"
          : "arrow_forward";

  return (
    <div className={`rounded-[24px] border p-5 ${tone.wrap}`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl material-symbols-outlined text-[22px] ${tone.icon}`}>troubleshoot</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${tone.badge}`}>{tone.label}</span>
            <span className="rounded-full bg-white/70 px-3 py-1 text-xs font-semibold text-on-surface-variant">{shortFailureReason(diagnosis)}</span>
          </div>
          <p className="mt-3 text-lg font-bold text-on-surface">{diagnosis.title}</p>
          <p className="mt-2 text-sm leading-6 text-on-surface-variant">{diagnosis.message}</p>
          {diagnosis.reason && (
            <div className="mt-4 rounded-2xl bg-white/75 px-4 py-3">
              <p className="text-sm font-semibold text-on-surface">为什么会这样</p>
              <p className="mt-1 text-sm leading-6 text-on-surface-variant">{diagnosis.reason}</p>
            </div>
          )}
          {steps.length > 0 && (
            <div className="mt-3 rounded-2xl bg-white/75 px-4 py-3">
              <p className="text-sm font-semibold text-on-surface">按这个顺序处理</p>
              <div className="mt-2 grid gap-1.5">
                {steps.map((step, index) => (
                  <div key={`${step}-${index}`} className="flex gap-2 text-sm leading-6 text-on-surface-variant">
                    <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-xs font-bold text-on-surface">{index + 1}</span>
                    <span className="min-w-0">{step}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {canRetry ? (
              <button className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all ${tone.button}`} type="button" onClick={() => onRetryTask?.(task)}>
                <span className="material-symbols-outlined text-[18px]">{primaryIcon}</span>
                {diagnosis.action_label}
              </button>
            ) : canNavigate ? (
              <button className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all ${tone.button}`} type="button" onClick={() => onNavigate?.(diagnosis.action_target)}>
                <span className="material-symbols-outlined text-[18px]">{primaryIcon}</span>
                {diagnosis.action_label}
              </button>
            ) : canOpenModelConsole ? (
              <button className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all ${tone.button}`} type="button" onClick={() => onOpenModelConsole?.(modelConsoleTabForDiagnosis(diagnosis))}>
                <span className="material-symbols-outlined text-[18px]">{primaryIcon}</span>
                {diagnosis.action_label}
              </button>
            ) : (
              <span className="inline-flex min-h-10 items-center rounded-xl bg-white/70 px-4 text-sm font-semibold">{diagnosis.action_label}</span>
            )}
            <ActionButton icon="replay" label="修复后重试" disabled={!(task.script_text || task.project?.rewritten_text)} onClick={() => onRetryTask?.(task)} />
            {diagnosis.action_target === "model_console" && !onOpenModelConsole && <span className="text-sm leading-6 text-on-surface-variant">请打开右上角“模型控制台”检查配置。</span>}
            {diagnosis.action_target === "account" && <span className="text-sm leading-6 text-on-surface-variant">请到账户管理页检查部署配置或算力点数。</span>}
          </div>
          {task.error_log && (
            <details className="mt-4 rounded-2xl bg-white/75 px-4 py-3">
              <summary className="cursor-pointer text-sm font-semibold text-on-surface">展开原始错误</summary>
              <p className="mt-2 break-words text-sm leading-6 text-on-surface-variant">{task.error_log}</p>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}

function ScriptHistoryCenter({ records, activeScript, copied, onSelect, onCopy, onNavigate, onUseVariantForVideo }) {
  return (
    <div className="mt-5 grid gap-5 xl:grid-cols-[460px_minmax(0,1fr)]">
      <section className="rounded-3xl border border-border-subtle/70 bg-surface-card p-5 shadow-soft">
        <h3 className="text-xl font-bold">文案</h3>
        <p className="mt-1 text-sm text-on-surface-variant">保存最近生成的口播文案和多版本结果。</p>
        <div className="mt-4 grid max-h-[calc(100vh-290px)] gap-3 overflow-y-auto pr-1 custom-scrollbar">
          {records.length === 0 && <EmptyList icon="text_snippet" title="暂无文案" text="先生成一条口播文案。" action="去生成" onAction={() => onNavigate?.("rewrite")} />}
          {records.map((record) => (
            <ScriptCard key={record.id} record={record} active={activeScript?.id === record.id} onClick={() => onSelect(record.id)} />
          ))}
        </div>
      </section>

      <section className="rounded-3xl border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
        {activeScript ? (
          <div>
            <div className="flex flex-col gap-4 border-b border-border-subtle/70 pb-5 md:flex-row md:items-start md:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Script Detail</p>
                <h3 className="mt-2 text-3xl font-bold">{activeScript.title}</h3>
                <p className="mt-3 text-base text-on-surface-variant">{activeScript.mode} · {activeScript.duration} · {activeScript.role} · {activeScript.category} · {activeScript.goal}</p>
              </div>
              <ActionButton icon="content_copy" label={copied === `script-${activeScript.id}` ? "已复制" : "复制脚本"} onClick={onCopy} />
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-3">
              <InfoCard label="模型" value={activeScript.model || "服务端模型"} />
              <InfoCard label="状态" value={activeScript.status || "已完成"} />
              <InfoCard label="时间" value={formatDate(activeScript.createdAt)} />
            </div>
            <div className="mt-5 rounded-2xl bg-surface-container-low p-5">
              <p className="text-base font-semibold">原始输入</p>
              <p className="mt-3 max-h-[160px] overflow-y-auto whitespace-pre-wrap text-base leading-7 text-on-surface-variant custom-scrollbar">{activeScript.originalText}</p>
            </div>
            <div className="mt-5 rounded-2xl border border-border-subtle/70 bg-white p-6">
              <p className="text-base font-semibold">重构结果</p>
              <p className="mt-5 max-h-[520px] overflow-y-auto whitespace-pre-wrap text-lg leading-[1.9] text-on-surface custom-scrollbar">{activeScript.content}</p>
            </div>
            {Array.isArray(activeScript.variants) && activeScript.variants.length > 0 && (
              <div className="mt-5 rounded-2xl border border-border-subtle/70 bg-white p-6">
                <p className="text-base font-semibold">版本复盘</p>
                <div className="mt-4 grid gap-3">
                  {activeScript.variants.map((variant) => (
                    <VariantReviewCard key={variant.id} record={activeScript} variant={variant} onUseVariantForVideo={onUseVariantForVideo} />
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <EmptyDetail icon="text_snippet" title="选择一条文案" text="文案内容和原始输入会显示在这里。" />
        )}
      </section>
    </div>
  );
}

function VariantReviewCard({ record, variant, onUseVariantForVideo }) {
  const meta = variantReviewMeta(variant.verdict);
  return (
    <div className="rounded-2xl bg-surface-container-low p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[19px]">{variant.icon || "science"}</span>
          <p className="text-sm font-bold text-on-surface">{variant.title}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${meta.className}`}>{meta.label}</span>
      </div>
      {variant.note && <p className="mt-2 rounded-xl bg-white px-3 py-2 text-sm leading-6 text-on-surface-variant">备注：{variant.note}</p>}
      <p className="mt-3 max-h-[150px] overflow-y-auto whitespace-pre-wrap text-sm leading-6 text-on-surface-variant custom-scrollbar">{variant.text}</p>
      {variant.verdict === "ready" && (
        <button className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary transition-all hover:bg-primary-container" type="button" onClick={() => onUseVariantForVideo?.(record, variant)}>
          <span className="material-symbols-outlined text-[18px]">movie_edit</span>
          用此版本生成视频
        </button>
      )}
    </div>
  );
}

function variantReviewMeta(value) {
  if (value === "ready") return { label: "可投放", className: "bg-emerald-50 text-emerald-700" };
  if (value === "revise") return { label: "需修改", className: "bg-amber-50 text-amber-700" };
  if (value === "reject") return { label: "废弃", className: "bg-red-50 text-error-red" };
  return { label: "未标记", className: "bg-white text-on-surface-variant" };
}

function SummaryCard({ label, value, icon }) {
  return (
    <div className="rounded-2xl bg-surface-container-low p-4">
      <span className="material-symbols-outlined text-[21px]">{icon}</span>
      <p className="mt-2 text-2xl font-bold">{value}</p>
      <p className="mt-0.5 text-sm text-on-surface-variant">{label}</p>
    </div>
  );
}

function TaskCard({ task, active, onClick }) {
  const status = taskStatusMeta(task.state);
  const diagnosis = task.state === "failed" || task.error_log ? resolveTaskDiagnosis(task) : null;
  return (
    <button className={`rounded-2xl border p-4 text-left transition-all ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white hover:bg-surface-container-low"}`} onClick={onClick} type="button">
      <div className="flex items-start gap-3">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[20px] ${status.className}`}>{status.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="line-clamp-2 text-sm font-semibold leading-5 text-on-surface">{safeTaskTitle(task)}</p>
            <span className="shrink-0 text-xs text-on-surface-variant">{formatDate(task.created_at)}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-surface-container-low px-2 py-0.5 text-xs text-on-surface-variant">{status.label}</span>
            <span className="rounded-full bg-surface-container-low px-2 py-0.5 text-xs text-on-surface-variant">{renderModeShortLabel(task.mode)}</span>
            {task.video_url && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">可预览</span>}
            {diagnosis && <FailureReasonBadge diagnosis={diagnosis} />}
          </div>
          {diagnosis && (
            <p className="mt-2 line-clamp-2 text-xs leading-5 text-error-red">{diagnosis.title}：{diagnosis.message}</p>
          )}
        </div>
      </div>
    </button>
  );
}

function FailureReasonBadge({ diagnosis }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${diagnosis.severity === "warning" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-error-red"}`}>
      原因：{shortFailureReason(diagnosis)}
    </span>
  );
}

function shortFailureReason(diagnosis) {
  const code = diagnosis?.code || "";
  const title = diagnosis?.title || "";
  if (/duration|时长|20/.test(`${code} ${title}`)) return "时长限制";
  if (/quota|额度|billing|付费/.test(`${code} ${title}`)) return "平台额度";
  if (/public|公网|url|metadata/.test(`${code} ${title}`)) return "公网素材";
  if (/tts|配音|音频配置/.test(`${code} ${title}`)) return "配音配置";
  if (/audio|音频/.test(`${code} ${title}`)) return "音频异常";
  if (/avatar|对口型|视频生成|render/.test(`${code} ${title}`)) return "对口型配置";
  if (/asset|素材/.test(`${code} ${title}`)) return "素材异常";
  if (/auth|key|鉴权|密钥/.test(`${code} ${title}`)) return "密钥权限";
  if (/timeout|超时/.test(`${code} ${title}`)) return "平台超时";
  return title ? title.slice(0, 8) : "待排查";
}

function ScriptCard({ record, active, onClick }) {
  return (
    <button className={`rounded-2xl border p-4 text-left transition-all ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white hover:bg-surface-container-low"}`} onClick={onClick} type="button">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-container-low material-symbols-outlined text-[20px]">text_snippet</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="line-clamp-2 text-sm font-semibold leading-5 text-on-surface">{record.title}</p>
            <span className="shrink-0 text-xs text-on-surface-variant">{formatDate(record.createdAt)}</span>
          </div>
          <p className="mt-2 truncate text-xs text-on-surface-variant">{record.role} · {record.goal}</p>
        </div>
      </div>
    </button>
  );
}

function EventRow({ event }) {
  const status = taskStatusMeta(event.state);
  return (
    <div className="flex gap-3 rounded-xl bg-surface-container-low p-3">
      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg material-symbols-outlined text-[17px] ${status.className}`}>{status.icon}</span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-on-surface">{status.label}</p>
        <p className="mt-1 text-sm leading-5 text-on-surface-variant">{event.message}</p>
        <p className="mt-1 text-xs text-on-surface-variant">{formatDate(event.created_at)}</p>
      </div>
    </div>
  );
}

function MediaBox({ label, url, type }) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface-container-low p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-on-surface">{label}</p>
        <span className="material-symbols-outlined text-[18px] text-on-surface-variant">{type === "audio" ? "graphic_eq" : "link"}</span>
      </div>
      {type === "audio" && url ? (
        <div className="mt-3 max-w-full overflow-hidden rounded-xl bg-white px-2 py-1.5">
          <audio className="block h-9 w-full max-w-full" src={url} controls />
        </div>
      ) : null}
      {type === "link" && url ? (
        <a className="mt-3 flex h-11 min-w-0 items-center justify-between gap-3 rounded-xl bg-white px-3 text-sm font-medium text-on-surface hover:bg-surface-card" href={url} target="_blank" rel="noreferrer">
          <span className="truncate">{url}</span>
          <span className="material-symbols-outlined shrink-0 text-[17px] text-on-surface-variant">open_in_new</span>
        </a>
      ) : null}
      {!url && <p className="mt-2 text-sm text-on-surface-variant">暂无</p>}
    </div>
  );
}

function PreviewPlaceholder({ icon, title, text }) {
  return (
    <div className="flex aspect-[9/16] max-h-[520px] w-full flex-col items-center justify-center rounded-xl border border-dashed border-border-subtle bg-white text-center text-on-surface-variant">
      <span className="material-symbols-outlined text-[34px]">{icon}</span>
      <p className="mt-3 text-base font-semibold text-on-surface">{title}</p>
      <p className="mt-2 max-w-[240px] text-sm leading-6">{text}</p>
    </div>
  );
}

function ActionButton({ icon, label, onClick, disabled = false }) {
  return (
    <button className="inline-flex h-11 items-center gap-2 rounded-xl bg-surface-container-low px-4 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-50" type="button" onClick={onClick} disabled={disabled}>
      <span className="material-symbols-outlined text-[18px]">{icon}</span>
      {label}
    </button>
  );
}

function ActionLink({ icon, label, href }) {
  if (!href) {
    return <ActionButton icon={icon} label={label} disabled />;
  }
  return (
    <a className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary transition-all hover:bg-primary-container" href={href} target="_blank" rel="noreferrer">
      <span className="material-symbols-outlined text-[18px]">{icon}</span>
      {label}
    </a>
  );
}

function ActionDownloadLink({ icon, label, href, fileName }) {
  if (!href) {
    return <ActionButton icon={icon} label={label} disabled />;
  }
  return (
    <a className="inline-flex h-11 items-center gap-2 rounded-xl bg-surface-container-low px-4 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" href={href} download={fileName || true}>
      <span className="material-symbols-outlined text-[18px]">{icon}</span>
      {label}
    </a>
  );
}

function EmptyList({ icon, title, text, action, onAction }) {
  return (
    <div className="rounded-2xl border border-dashed border-border-subtle bg-surface-container-low p-6 text-center">
      <span className="material-symbols-outlined text-[32px] text-on-surface-variant">{icon}</span>
      <p className="mt-3 text-base font-semibold text-on-surface">{title}</p>
      <p className="mt-2 text-sm leading-6 text-on-surface-variant">{text}</p>
      {action && <button className="mt-4 h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary" type="button" onClick={onAction}>{action}</button>}
    </div>
  );
}

function EmptyDetail({ icon, title, text }) {
  return (
    <div className="flex min-h-[520px] flex-col items-center justify-center text-center text-on-surface-variant">
      <span className="material-symbols-outlined text-[42px]">{icon}</span>
      <p className="mt-4 text-xl font-semibold text-on-surface">{title}</p>
      <p className="mt-2 max-w-[360px] text-base leading-7">{text}</p>
    </div>
  );
}

function InfoCard({ label, value }) {
  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-white p-5">
      <p className="text-sm text-on-surface-variant">{label}</p>
      <p className="mt-2 truncate text-lg font-semibold">{value}</p>
    </div>
  );
}

function taskStatusMeta(state) {
  if (state === "completed_url") return { label: "已完成", icon: "check_circle", className: "bg-emerald-50 text-emerald-700" };
  if (state === "failed") return { label: "失败", icon: "error", className: "bg-red-50 text-error-red" };
  if (state === "rendering_video") return { label: "渲染视频", icon: "movie_edit", className: "bg-blue-50 text-blue-700" };
  if (state === "rendering_audio") return { label: "合成音频", icon: "graphic_eq", className: "bg-blue-50 text-blue-700" };
  if (state === "fetching_assets") return { label: "校验素材", icon: "inventory_2", className: "bg-amber-50 text-amber-700" };
  return { label: "已提交", icon: "pending", className: "bg-surface-container-high text-on-surface-variant" };
}

function buildTaskReview(task) {
  const events = Array.isArray(task.events) ? [...task.events].sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0)) : [];
  const startedAt = firstValidDate([events[0]?.created_at, task.created_at]);
  const finishedAt = firstValidDate([lastTerminalEvent(events)?.created_at, task.updated_at, task.completed_at]);
  const elapsedMs = startedAt && finishedAt ? Math.max(0, finishedAt - startedAt) : 0;
  const stageRows = buildStageRows(events);
  const completed = task.state === "completed_url" || Boolean(task.video_url);
  const failed = task.state === "failed" || Boolean(task.error_log);
  const diagnosis = failed ? resolveTaskDiagnosis(task) : null;
  const modeLabel = renderModeFullLabel(task.mode);
  const hasCustomVoice = Boolean(task.voice_asset_id);
  const hasAvatar = Boolean(task.avatar_asset_id);
  const slowAvatarHint = task.mode === "avatar" && (task.estimated_seconds || 0) >= 20;

  if (failed) {
    return {
      label: "需要处理",
      toneClass: "bg-red-50 text-error-red",
      summary: diagnosis?.message || "任务未完成，建议先根据失败原因处理配置或素材，再复用同款配置重试。",
      elapsedLabel: elapsedMs ? formatDuration(elapsedMs) : "未完成",
      stageRows,
      nextStep: diagnosis?.action_label || "处理失败原因后，点击“修复后重试”复用脚本和素材配置。"
    };
  }

  if (completed) {
    return {
      label: "可复用",
      toneClass: "bg-emerald-50 text-emerald-700",
      summary: `${modeLabel}已生成，${elapsedMs ? `本次总耗时约 ${formatDuration(elapsedMs)}，` : ""}可直接复用同款配置继续批量出片。`,
      elapsedLabel: elapsedMs ? formatDuration(elapsedMs) : "已完成",
      stageRows,
      nextStep: slowAvatarHint
        ? "如果只是测试文案转化，下一条可以先用无脸模式快速出片；确认有效后再切回数字人口播。"
        : hasCustomVoice || hasAvatar
          ? "素材链路已跑通，建议复用同款配置，连续测试不同开头和成交钩子。"
          : "当前主要依赖系统能力生成，建议收藏表现好的素材组合，后续批量生成更稳定。"
    };
  }

  return {
    label: "生成中",
    toneClass: "bg-blue-50 text-blue-700",
    summary: `${modeLabel}正在生成，进度会根据任务事件自动刷新。`,
    elapsedLabel: startedAt ? formatDuration(Date.now() - startedAt) : "进行中",
    stageRows,
    nextStep: "先保持页面打开或稍后到历史页查看，完成后这里会显示视频预览和完整复盘。"
  };
}

function buildStageRows(events) {
  const stages = [
    { id: "pending", label: "提交任务", icon: "pending" },
    { id: "fetching_assets", label: "校验素材", icon: "inventory_2" },
    { id: "rendering_audio", label: "生成音频", icon: "graphic_eq" },
    { id: "rendering_video", label: "生成视频", icon: "movie_edit" },
    { id: "completed_url", label: "交付成片", icon: "check_circle" }
  ];
  const byState = new Map(events.map((event) => [event.state, event]));
  return stages.map((stage, index) => {
    const current = byState.get(stage.id);
    const next = stages.slice(index + 1).map((item) => byState.get(item.id)).find(Boolean);
    const currentTime = parseDate(current?.created_at);
    const nextTime = parseDate(next?.created_at);
    return {
      ...stage,
      done: Boolean(current),
      durationLabel: currentTime && nextTime ? formatDuration(nextTime - currentTime) : current ? "已到达" : "未到达"
    };
  });
}

function lastTerminalEvent(events) {
  return [...events].reverse().find((event) => event.state === "completed_url" || event.state === "failed") || events[events.length - 1] || null;
}

function firstValidDate(values) {
  for (const value of values) {
    const parsed = parseDate(value);
    if (parsed) return parsed;
  }
  return null;
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "0 秒";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const minuteRest = minutes % 60;
  return minuteRest ? `${hours} 小时 ${minuteRest} 分` : `${hours} 小时`;
}

function deliveryStatusMeta(status) {
  if (status === "published") return { label: "已发布", className: "bg-emerald-50 text-emerald-700" };
  if (status === "delivered") return { label: "已交付", className: "bg-blue-50 text-blue-700" };
  return { label: "待审核", className: "bg-amber-50 text-amber-700" };
}

function deliveryPriorityLabel(priority) {
  if (priority === "high") return "高";
  if (priority === "low") return "低";
  return "普通";
}

function formatDeliveryDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function buildPublishHints(work, delivery, script, brandProfile) {
  const compliance = scanScriptCompliance(script, brandProfile);
  const videoReady = Boolean(work.video_url);
  const complianceOk = compliance.level !== "high";
  const deliveryMeta = deliveryStatusMeta(delivery.status);
  const level = !videoReady || !complianceOk ? "blocked" : delivery.status === "published" || delivery.status === "delivered" ? "ready" : "review";
  return {
    level,
    statusLabel: level === "ready" ? "可归档" : level === "blocked" ? "需复核" : "待确认",
    summary: !videoReady
      ? "视频还没有生成，暂时不能发布。"
      : !complianceOk
        ? `文案存在 ${compliance.issues.length} 项高风险提示，建议先改稿再发布。`
        : delivery.status === "published"
          ? "视频已标记发布，后续可以补充平台链接和数据。"
        : "视频已生成，发布前再快速确认文案和发布状态即可。",
    primary: [
    {
      id: "video",
      label: "视频",
      value: videoReady ? "已生成，可预览下载" : "未生成",
      icon: videoReady ? "check_circle" : "cancel",
      tone: videoReady ? "text-emerald-700" : "text-error-red"
    },
    {
      id: "compliance",
      label: "文案风险",
      value: compliance.issues.length ? `${compliance.label}，${compliance.issues.length} 项提示` : "低风险",
      icon: complianceOk ? "verified_user" : "gpp_maybe",
      tone: complianceOk ? "text-emerald-700" : "text-error-red"
    },
    {
      id: "delivery",
      label: "发布状态",
      value: deliveryMeta.label,
      icon: delivery.status === "published" ? "public" : delivery.status === "delivered" ? "send" : "rate_review",
      tone: delivery.status === "published" ? "text-emerald-700" : delivery.status === "delivered" ? "text-blue-700" : "text-amber-700"
    }
    ],
    details: [
      { label: "平台", value: delivery.platform || "未选择" },
      { label: "计划时间", value: formatDeliveryDateTime(delivery.planned_at) || "未安排" },
      { label: "负责人", value: delivery.owner || "未填写" },
      { label: "优先级", value: deliveryPriorityLabel(delivery.priority) },
      { label: "音频", value: work.audio_url ? "已生成" : "未返回独立音频" },
      { label: "素材", value: work.mode === "faceless" ? "无脸模式" : work.avatar_asset_id || "未记录视频素材 ID" },
      { label: "算力", value: `${work.locked_credits || 0} 点` },
      { label: "字幕", value: work.subtitles_enabled === false ? "关闭" : "开启" },
      { label: "追踪", value: work.trace_watermark ? "已记录" : "未读取到" },
      { label: "风险词", value: compliance.issues[0]?.term || "无" }
    ]
  };
}

function safeTaskTitle(task) {
  const raw = String(task?.script_text || task?.project?.rewritten_text || "").trim();
  const clean = cleanScriptPreview(raw);
  if (clean && !looksCorruptedName(clean)) return clean.slice(0, 80);
  return `${renderModeFullLabel(task?.mode)}任务`;
}

function cleanScriptPreview(text) {
  return String(text || "")
    .replace(/\[\s*(?:break|pause)\s*[:：][^\]]*\]/giu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function renderModeShortLabel(mode) {
  if (mode === "avatar") return "数字人";
  if (mode === "remix") return "配音";
  return "无脸";
}

function renderModeFullLabel(mode) {
  if (mode === "avatar") return "数字人口播 / 对口型";
  if (mode === "remix") return "现有视频配音";
  return "无脸字幕视频";
}

function createVideoFileName(task) {
  const date = String(task?.created_at || "").slice(0, 10).replaceAll("-", "");
  const mode = task?.mode === "avatar" ? "avatar" : task?.mode === "remix" ? "remix" : "faceless";
  return `marvis-${mode}-${date || "video"}-${task?.id || "work"}.mp4`;
}

function exportWorkPackage(work, delivery = {}) {
  const script = work.script_text || work.project?.rewritten_text || "";
  const payload = {
    exported_at: new Date().toISOString(),
    package_type: "marvis_work_package",
    version: 1,
    work: {
      id: work.id,
      project_id: work.project_id,
      mode: work.mode,
      state: work.state,
      created_at: work.created_at,
      completed_at: work.updated_at,
      aspect_ratio: work.aspect_ratio || "9:16",
      subtitles_enabled: work.subtitles_enabled !== false,
      estimated_seconds: work.estimated_seconds || 0,
      locked_credits: work.locked_credits || 0,
      video_url: work.video_url || "",
      audio_url: work.audio_url || "",
      source_url: work.source_url || work.project?.source_url || "",
      trace_watermark: work.trace_watermark || ""
    },
    assets: {
      voice_asset_id: work.voice_asset_id || "",
      avatar_asset_id: work.avatar_asset_id || ""
    },
    delivery: {
      status: delivery.status || "",
      platform: delivery.platform || "",
      platform_url: delivery.platform_url || "",
      planned_at: delivery.planned_at || "",
      owner: delivery.owner || "",
      priority: delivery.priority || "",
      note: delivery.note || ""
    },
    script
  };
  downloadJson(payload, createPackageFileName(work));
}

function createPackageFileName(task) {
  const date = String(task?.created_at || "").slice(0, 10).replaceAll("-", "");
  return `marvis-work-package-${date || "export"}-${task?.id || "work"}.json`;
}

function downloadJson(payload, fileName) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function looksCorruptedName(name) {
  if (!name) return true;
  if (/^\?+(\.[a-z0-9]+)?$/i.test(name)) return true;
  if (/^[\uFFFD?._\-\s0-9a-zA-Z]+$/.test(name) && !/[a-zA-Z\u4e00-\u9fa5]/.test(name)) return true;
  return false;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function formatShortDate(value) {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return date.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}
