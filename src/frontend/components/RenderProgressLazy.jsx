import { modelConsoleTabForDiagnosis, resolveTaskDiagnosis } from "../lib/taskDiagnosis.js";

export function RenderProgressLazy({ task, onNavigate, onOpenRemixConfig, onOpenModelConsole }) {
  if (!task || task.status === "idle") return null;
  const diagnosis = task.status === "failed" || task.error ? resolveTaskDiagnosis(task) : null;
  const latestEvent = task.events?.length ? task.events[task.events.length - 1]?.event : task.status === "creating" ? "pending" : "";
  const currentStage = resolveRenderStage(latestEvent, task.status);
  const progress = renderProgressPercent(currentStage.id, task.status);
  const isRunning = task.status === "creating" || task.status === "streaming";
  return (
    <div className="mt-4 rounded-3xl bg-white p-4 shadow-soft">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-base font-bold text-on-surface">生成进度</p>
          <p className="mt-1 text-xs leading-5 text-on-surface-variant">{currentStage.help}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${task.status === "failed" ? "bg-red-50 text-error-red" : task.status === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-primary/10 text-primary"}`}>{currentStage.label}</span>
      </div>

      <div className="mt-4">
        <div className="h-2 overflow-hidden rounded-full bg-surface-container-high">
          <div className={`h-full rounded-full transition-all duration-500 ${task.status === "failed" ? "bg-error-red" : "bg-primary"}`} style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {renderStages().map((stage) => {
            const state = renderStageState(stage.id, currentStage.id, task.status);
            return (
              <div key={stage.id} className={`rounded-2xl border px-2 py-3 text-center transition-all ${state === "done" ? "border-emerald-100 bg-emerald-50 text-emerald-800" : state === "active" ? "border-primary/30 bg-primary/5 text-primary" : state === "failed" ? "border-red-100 bg-red-50 text-error-red" : "border-border-subtle bg-surface-container-low text-on-surface-variant"}`}>
                <span className={`material-symbols-outlined text-[18px] ${state === "active" && isRunning ? "animate-spin" : ""}`}>{state === "done" ? "check_circle" : state === "failed" ? "error" : stage.icon}</span>
                <p className="mt-1 truncate text-[11px] font-semibold">{stage.label}</p>
              </div>
            );
          })}
        </div>
      </div>

      {task.events?.length > 0 && (
        <div className="mt-4 grid gap-1.5 rounded-2xl bg-surface-container-low p-3">
          <p className="text-xs font-semibold text-on-surface">最近动态</p>
          {task.events.slice(-4).map((item, index) => (
            <p key={`${item.event}-${index}`} className="text-xs leading-5 text-on-surface-variant">
              <span className="font-semibold text-on-surface">{stateLabel(item.event)}</span> · {item.message}
            </p>
          ))}
        </div>
      )}
      {task.audioUrl && <p className="mt-2 truncate text-xs text-on-surface-variant">音频：{task.audioUrl}</p>}
      {task.videoUrl && (
        <a className="mt-2 inline-flex text-xs font-semibold text-on-surface underline" href={task.videoUrl} target="_blank" rel="noreferrer">
          打开生成结果
        </a>
      )}
      {diagnosis && <InlineFailureDiagnosis diagnosis={diagnosis} error={task.error} onNavigate={onNavigate} onOpenRemixConfig={onOpenRemixConfig} onOpenModelConsole={onOpenModelConsole} />}
    </div>
  );
}

function InlineFailureDiagnosis({ diagnosis, error, onNavigate, onOpenRemixConfig, onOpenModelConsole }) {
  const steps = Array.isArray(diagnosis.fix_steps) ? diagnosis.fix_steps : [];
  const tone = diagnosis.severity === "warning"
    ? "border-amber-200 bg-amber-50 text-amber-900"
    : "border-red-100 bg-red-50 text-red-950";
  const buttonClass = diagnosis.severity === "warning"
    ? "bg-amber-700 text-white hover:bg-amber-800"
    : "bg-error-red text-white hover:bg-red-700";
  const handleAction = () => {
    if (diagnosis.action_target === "assets") onNavigate?.("assets");
    else if (diagnosis.action_target === "rewrite") {
      if (diagnosis.code === "audio_metadata_unreadable" && onOpenRemixConfig) onOpenRemixConfig();
      else onNavigate?.("rewrite");
    }
    else if (diagnosis.action_target === "history") onNavigate?.("history");
    else if (diagnosis.action_target === "account") onNavigate?.("account");
    else if (diagnosis.action_target === "model_console") onOpenModelConsole?.(modelConsoleTabForDiagnosis(diagnosis));
  };
  const actionable = ["assets", "rewrite", "history", "account", "model_console"].includes(diagnosis.action_target);

  return (
    <div className={`mt-3 rounded-xl border p-3 ${tone}`}>
      <div className="flex gap-2.5">
        <span className="material-symbols-outlined mt-0.5 text-[20px]">troubleshoot</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{diagnosis.title}</p>
          <p className="mt-1 text-xs leading-5 opacity-90">{diagnosis.message}</p>
          {diagnosis.reason && <p className="mt-2 rounded-lg bg-white/70 px-3 py-2 text-xs leading-5 opacity-90">可能原因：{diagnosis.reason}</p>}
          {steps.length > 0 && (
            <div className="mt-2 grid gap-1 rounded-lg bg-white/70 px-3 py-2">
              {steps.slice(0, 3).map((step, index) => (
                <p key={`${step}-${index}`} className="text-xs leading-5 opacity-90">{index + 1}. {step}</p>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {actionable ? (
              <button className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all ${buttonClass}`} type="button" onClick={handleAction}>
                <span className="material-symbols-outlined text-[16px]">{diagnosis.action_target === "model_console" ? "tune" : diagnosis.action_target === "assets" ? "inventory_2" : "arrow_forward"}</span>
                {diagnosis.action_label}
              </button>
            ) : (
              <span className="rounded-lg bg-white/70 px-3 py-2 text-xs font-semibold">{diagnosis.action_label}</span>
            )}
            {quickActionsForDiagnosis(diagnosis).map((action) => (
              <button className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/80 px-3 text-xs font-semibold transition-all hover:bg-white" key={action.id} type="button" onClick={() => runQuickAction(action, { onNavigate, onOpenRemixConfig, onOpenModelConsole })}>
                <span className="material-symbols-outlined text-[16px]">{action.icon}</span>
                {action.label}
              </button>
            ))}
            {diagnosis.action_target === "model_console" && !onOpenModelConsole && <span className="text-xs opacity-80">请打开右上角模型控制台。</span>}
          </div>
          {error && (
            <details className="mt-3 rounded-lg bg-white/70 px-3 py-2">
              <summary className="cursor-pointer text-xs font-semibold">原始错误</summary>
              <p className="mt-1 break-words text-xs leading-5 opacity-80">{error}</p>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}

function quickActionsForDiagnosis(diagnosis) {
  const code = diagnosis?.code || "";
  const actions = [];
  if (/tts|audio|配音|音频/i.test(code)) {
    actions.push({ id: "tts", label: "配置配音", icon: "record_voice_over", target: "model_console", tab: "tts" });
  }
  if (/avatar|sync|render|video|对口型|生成/i.test(`${code} ${diagnosis?.title || ""}`)) {
    actions.push({ id: "avatar", label: "配置对口型", icon: "person_play", target: "model_console", tab: "avatar" });
  }
  if (/asset|public|metadata|generation|素材/i.test(`${code} ${diagnosis?.title || ""}`)) {
    actions.push({ id: "assets", label: "查看素材库", icon: "inventory_2", target: "assets" });
  }
  if (/duration|timeout|metadata/i.test(code)) {
    actions.push({ id: "rewrite", label: "回到生成页", icon: "edit_note", target: "rewrite" });
  }
  const seen = new Set();
  return actions.filter((action) => {
    if (seen.has(action.id)) return false;
    seen.add(action.id);
    return true;
  }).slice(0, 3);
}

function runQuickAction(action, { onNavigate, onOpenRemixConfig, onOpenModelConsole }) {
  if (action.target === "model_console") onOpenModelConsole?.(action.tab);
  else if (action.target === "assets") onNavigate?.("assets");
  else if (action.target === "rewrite") onNavigate?.("rewrite");
}

function stateLabel(event) {
  const map = {
    pending: "已提交",
    fetching_assets: "校验素材",
    rendering_audio: "合成音频",
    rendering_video: "渲染视频",
    completed_url: "已完成",
    failed: "失败"
  };
  return map[event] || event;
}

function renderStages() {
  return [
    { id: "pending", label: "提交", icon: "pending", help: "任务已进入队列，系统正在准备生成资源。" },
    { id: "fetching_assets", label: "素材", icon: "inventory_2", help: "正在校验视频、音频和模型配置是否可用。" },
    { id: "rendering_audio", label: "音频", icon: "graphic_eq", help: "正在生成或读取口播音频，这是对口型的输入。" },
    { id: "rendering_video", label: "视频", icon: "movie_edit", help: "正在进行对口型渲染、字幕封装和成片上传。" }
  ];
}

function resolveRenderStage(event, status) {
  if (status === "failed") return { id: event || "pending", label: "生成失败", help: "任务没有完成，下面会给出可处理的原因和下一步。" };
  if (status === "completed" || event === "completed_url") return { id: "completed_url", label: "已完成", help: "成片已经生成，可以预览、下载或复制链接。" };
  return renderStages().find((item) => item.id === event) || renderStages()[0];
}

function renderProgressPercent(stageId, status) {
  if (status === "failed") return 100;
  if (status === "completed" || stageId === "completed_url") return 100;
  const order = ["pending", "fetching_assets", "rendering_audio", "rendering_video"];
  const index = Math.max(0, order.indexOf(stageId));
  return [18, 38, 64, 84][index] || 18;
}

function renderStageState(stageId, currentStageId, status) {
  if (status === "failed" && stageId === currentStageId) return "failed";
  if (status === "completed" || currentStageId === "completed_url") return "done";
  const order = ["pending", "fetching_assets", "rendering_audio", "rendering_video"];
  const stageIndex = order.indexOf(stageId);
  const currentIndex = order.indexOf(currentStageId);
  if (stageIndex < currentIndex) return "done";
  if (stageIndex === currentIndex) return "active";
  return "todo";
}
