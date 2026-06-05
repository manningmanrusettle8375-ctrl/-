import { useMemo } from "react";
import { countSpokenChars } from "../lib/speechMetrics.js";

export function Dashboard({ records = [], taskRecords = [], deliveryRecords = {}, onNavigate, onUseVariantForVideo }) {
  const analytics = useMemo(() => buildAnalytics(records, taskRecords, deliveryRecords), [records, taskRecords, deliveryRecords]);
  const snapshot = useMemo(() => buildDashboardSnapshot(records, taskRecords, deliveryRecords, analytics), [records, taskRecords, deliveryRecords, analytics]);

  return (
    <div className="mx-auto w-full max-w-[1520px] min-w-0 pt-2 pb-10 view-panel">
      <div className="w-full">
        <section className="rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-end">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Today Board</p>
              <h2 className="mt-2 text-4xl font-bold tracking-tight">今日看板</h2>
              <p className="mt-3 max-w-[780px] text-lg leading-8 text-on-surface-variant">只看真实历史数据：今天产出了什么、哪里卡住、下一步做什么。这里应该像老板每天扫一眼的经营驾驶舱。</p>
            </div>
            <div className="rounded-2xl bg-surface-container-low p-4">
              <p className="text-sm font-semibold text-on-surface-variant">下一步</p>
              <p className="mt-1 line-clamp-2 text-base font-bold text-on-surface">{snapshot.nextSteps[0]?.title || "继续创作"}</p>
              <button className="mt-3 h-11 w-full rounded-xl bg-primary px-5 text-base font-semibold text-on-primary shadow-soft hover:bg-primary-container" type="button" onClick={() => onNavigate?.(snapshot.nextSteps[0]?.target || "rewrite")}>{snapshot.nextSteps[0]?.action || "开始生成"}</button>
            </div>
          </div>
          <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {snapshot.cards.map((card) => <FocusCard key={card.label} card={card} />)}
          </div>
        </section>

        <section className="mt-5 grid gap-5 xl:grid-cols-2">
            <div className="rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
            <PanelTitle icon="priority_high" title="待处理问题" text="只显示会影响继续生成或发布的真实问题。" />
            <div className="mt-5 grid gap-3">
              {snapshot.issues.length ? snapshot.issues.map((issue) => (
                <IssueCard key={issue.title} issue={issue} onNavigate={onNavigate} />
              )) : <EmptyInline text="当前没有必须处理的问题，可以继续生成下一条。" />}
            </div>
          </div>

            <div className="rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
            <PanelTitle icon="route" title="下一步建议" text="把看板结果转成一个明确动作。" />
            <div className="mt-5 grid gap-3">
              {snapshot.nextSteps.slice(0, 2).map((item) => (
                <NextStepCard key={item.id} item={item} onRun={() => onNavigate?.(item.target || "rewrite")} />
              ))}
            </div>
          </div>
        </section>

        <details className="mt-5 rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
            <PanelTitle icon="query_stats" title="展开运营明细" text="发布状态、进度漏斗和提醒。" />
            <span className="material-symbols-outlined text-[22px] text-on-surface-variant">expand_more</span>
          </summary>
          <div className="mt-6 grid gap-5 xl:grid-cols-[420px_minmax(0,1fr)]">
            <div>
              <PanelTitle icon="public" title="发布状态" text="看成片视频有没有继续往发布推进。" />
              <div className="mt-5 grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
                <MiniInsight label="待审核" value={analytics.deliveryStats.reviewing} />
                <MiniInsight label="已交付" value={analytics.deliveryStats.delivered} />
                <MiniInsight label="已发布" value={analytics.deliveryStats.published} tone="dark" />
              </div>
              <p className="mt-5 rounded-2xl bg-surface-container-low p-4 text-base leading-7 text-on-surface-variant">{snapshot.publishSummary}</p>
              <div className="mt-4 grid gap-3">
                {snapshot.deliveryAlerts.length ? snapshot.deliveryAlerts.map((alert) => (
                  <DeliveryAlertCard key={alert.id} alert={alert} onNavigate={onNavigate} />
                )) : <EmptyInline text="暂无发布提醒。给成片设置计划时间后，这里会提示今天要发和逾期任务。" />}
              </div>
            </div>
            <div>
              <PanelTitle icon="filter_alt" title="真实进度" text="从文案到生成记录，再到最终成片。" />
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                {snapshot.progress.map((item) => <ProgressRow key={item.label} item={item} />)}
              </div>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}

function buildAnalytics(records, taskRecords = [], deliveryRecords = {}) {
  const recordsCount = records.length;
  const videoTaskCount = taskRecords.length;
  const completedVideoCount = taskRecords.filter((task) => task.state === "completed_url" || task.video_url).length;
  const deliveryStats = buildDeliveryStats(taskRecords, deliveryRecords);
  const failedVideoCount = taskRecords.filter((task) => task.state === "failed").length;
  const runningVideoCount = taskRecords.filter((task) => task.state !== "completed_url" && task.state !== "failed").length;
  const copiedCount = records.filter((record) => record.copied).length;
  const variantStats = buildVariantStats(records);
  const avgSpokenChars = recordsCount ? Math.round(records.reduce((sum, record) => sum + countSpokenChars(record.content || ""), 0) / recordsCount) : 0;
  const copyRate = recordsCount ? Math.round((copiedCount / recordsCount) * 100) : 0;
  const videoConversionRate = recordsCount ? Math.round((videoTaskCount / recordsCount) * 100) : 0;
  const videoSuccessRate = videoTaskCount ? Math.round((completedVideoCount / videoTaskCount) * 100) : 0;
  const categories = countBy(records, "category");
  const segments = Object.entries(categories)
    .map(([label, value]) => ({ label, value, percent: recordsCount ? Math.round((value / recordsCount) * 100) : 0 }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 4);
  const hasEnoughData = recordsCount >= 3;

  return {
    recordsCount,
    videoTaskCount,
    metrics: [
      { id: "generated", label: "真实生成", value: recordsCount, unit: "条", trend: hasEnoughData ? "可分析" : "样本少", icon: "edit_note", health: recordsCount ? "真实" : "为空", target: Math.max(3, recordsCount || 3) },
      { id: "copyRate", label: "复制率", value: copyRate, unit: "%", trend: copiedCount ? `${copiedCount} 条` : "未复制", icon: "content_copy", health: copiedCount ? "有使用" : "待验证", target: 70 },
      { id: "readyVariants", label: "可投版本", value: variantStats.ready, unit: "个", trend: variantStats.total ? `${variantStats.total} 个版本` : "未标记", icon: "science", health: variantStats.ready ? "可推进" : "待复盘", target: Math.max(3, variantStats.total || 3) },
      { id: "videoRate", label: "视频转化", value: videoConversionRate, unit: "%", trend: videoTaskCount ? `${videoTaskCount} 个任务` : "未生成", icon: "movie", health: videoTaskCount ? "真实" : "为空", target: 60 },
      { id: "videoSuccess", label: "成片率", value: videoSuccessRate, unit: "%", trend: failedVideoCount ? `${failedVideoCount} 失败` : completedVideoCount ? `${completedVideoCount} 成片` : runningVideoCount ? "生成中" : "无任务", icon: "play_circle", health: completedVideoCount ? "有成片" : failedVideoCount ? "需排查" : "待生成", target: 90 }
    ],
    funnel: [
      { label: "真实生成", value: recordsCount, rate: recordsCount ? 100 : 0 },
      { label: "创建视频任务", value: videoTaskCount, rate: recordsCount ? Math.min(100, videoConversionRate) : videoTaskCount ? 100 : 0 },
      { label: "成片视频", value: completedVideoCount, rate: videoTaskCount ? videoSuccessRate : 0 },
      { label: "失败任务", value: failedVideoCount, rate: videoTaskCount ? Math.round((failedVideoCount / videoTaskCount) * 100) : 0 }
    ],
    variantStats,
    deliveryStats,
    deliveryFunnel: [
      { label: "成片视频", value: completedVideoCount, rate: completedVideoCount ? 100 : 0 },
      { label: "待审核", value: deliveryStats.reviewing, rate: completedVideoCount ? Math.round((deliveryStats.reviewing / completedVideoCount) * 100) : 0 },
      { label: "已交付", value: deliveryStats.delivered, rate: completedVideoCount ? Math.round((deliveryStats.delivered / completedVideoCount) * 100) : 0 },
      { label: "已发布", value: deliveryStats.published, rate: completedVideoCount ? Math.round((deliveryStats.published / completedVideoCount) * 100) : 0 }
    ],
    segments,
    playbooks: buildPlaybooks(records, avgSpokenChars, hasEnoughData, { videoTaskCount, completedVideoCount, failedVideoCount }, variantStats),
    checklist: buildChecklist(recordsCount, copiedCount, videoTaskCount, completedVideoCount, variantStats, deliveryStats)
  };
}

function buildDashboardSnapshot(records, taskRecords, deliveryRecords, analytics) {
  const todayKey = new Date().toDateString();
  const isToday = (value) => {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) && date.toDateString() === todayKey;
  };
  const todayScripts = records.filter((record) => isToday(record.createdAt));
  const todayTasks = taskRecords.filter((task) => isToday(task.created_at));
  const completedVideos = taskRecords.filter((task) => task.video_url || task.state === "completed_url");
  const failedTasks = taskRecords.filter((task) => task.state === "failed");
  const runningTasks = taskRecords.filter((task) => task.state !== "completed_url" && task.state !== "failed");
  const successRate = taskRecords.length ? Math.round((completedVideos.length / taskRecords.length) * 100) : 0;
  const pendingPublish = completedVideos.filter((task) => (deliveryRecords?.[task.id]?.status || "reviewing") === "reviewing").length;
  const deliveryAlerts = buildDeliveryAlerts(completedVideos, deliveryRecords);
  const latestReadyVariant = records
    .flatMap((record) => Array.isArray(record.variants) ? record.variants.map((variant) => ({ ...variant, record })) : [])
    .find((variant) => variant.verdict === "ready");

  const issues = [
    failedTasks.length ? { title: `${failedTasks.length} 个生成失败`, text: "优先查看失败原因，通常和素材、TTS 或对口型模型配置有关。", icon: "error", target: "history" } : null,
    runningTasks.length ? { title: `${runningTasks.length} 个任务生成中`, text: "有任务还没结束，可以去生成记录查看进度。", icon: "sync", target: "history" } : null,
    pendingPublish ? { title: `${pendingPublish} 条成片待确认`, text: "成片已经生成，但还没标记发布状态。", icon: "rate_review", target: "history" } : null,
    deliveryAlerts.some((alert) => alert.level === "overdue") ? { title: "有成片发布逾期", text: "计划发布时间已经过去，建议先处理高优先级成片。", icon: "event_busy", target: "history" } : null,
    records.length && !taskRecords.length ? { title: "文案还没生成视频", text: "已有文案记录，可以选择一条推进到视频生成。", icon: "movie", target: "rewrite" } : null
  ].filter(Boolean);

  const nextSteps = [
    failedTasks.length
      ? { id: "fix_failed", title: "先修复失败任务", text: "避免重复消耗时间和算力，先处理失败原因。", action: "查看生成记录", target: "history", icon: "build" }
      : null,
    latestReadyVariant
      ? { id: "ready_variant", title: "推进可投版本", text: `“${latestReadyVariant.title}”已标记可投放，可以拿去生成视频。`, action: "去生成视频", target: "rewrite", icon: "movie_edit" }
      : null,
    !records.length
      ? { id: "first_script", title: "先生成第一条文案", text: "有了真实文案后，看板才会开始产生有效数据。", action: "开始生成", target: "rewrite", icon: "edit_note" }
      : null,
    records.length && !completedVideos.length
      ? { id: "first_video", title: "生成第一条成片", text: "把已有文案推进到视频，验证完整闭环。", action: "去生成视频", target: "rewrite", icon: "play_circle" }
      : null,
    { id: "next_script", title: "继续下一轮创作", text: "保持短周期实验，继续补充文案和素材样本。", action: "继续生成", target: "rewrite", icon: "add_circle" }
  ].filter(Boolean).slice(0, 3);

  return {
    cards: [
      { label: "今日文案", value: todayScripts.length, unit: "条", icon: "text_snippet", text: records.length ? `累计 ${records.length} 条` : "还没有文案" },
      { label: "今日生成", value: todayTasks.length, unit: "次", icon: "movie", text: taskRecords.length ? `累计 ${taskRecords.length} 次` : "还没有视频任务" },
      { label: "成片成功率", value: successRate, unit: "%", icon: "verified", text: completedVideos.length ? `${completedVideos.length} 条成片` : "暂无成片" },
      { label: "待处理", value: issues.length, unit: "项", icon: "priority_high", text: issues.length ? "需要看一眼" : "状态正常" }
    ],
    issues,
    nextSteps,
    progress: [
      { label: "文案", value: records.length, rate: records.length ? 100 : 0 },
      { label: "生成记录", value: taskRecords.length, rate: records.length ? Math.min(100, Math.round((taskRecords.length / records.length) * 100)) : taskRecords.length ? 100 : 0 },
      { label: "成片", value: completedVideos.length, rate: taskRecords.length ? successRate : 0 },
      { label: "失败", value: failedTasks.length, rate: taskRecords.length ? Math.round((failedTasks.length / taskRecords.length) * 100) : 0 }
    ],
    publishSummary: analytics.deliveryStats.total
      ? `当前有 ${analytics.deliveryStats.total} 条成片进入发布状态管理。待审核多，说明需要人工确认；已发布越多，说明闭环越完整。`
      : "还没有成片进入发布状态管理。生成第一条成片后，可以在历史页标记发布状态。",
    deliveryAlerts
  };
}

function buildDeliveryStats(taskRecords, deliveryRecords) {
  const completed = taskRecords.filter((task) => task.video_url);
  return completed.reduce((acc, task) => {
    const status = deliveryRecords?.[task.id]?.status || "reviewing";
    acc.total += 1;
    if (status === "published") acc.published += 1;
    else if (status === "delivered") acc.delivered += 1;
    else acc.reviewing += 1;
    return acc;
  }, { total: 0, reviewing: 0, delivered: 0, published: 0 });
}

function buildDeliveryAlerts(completedVideos, deliveryRecords) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = startOfToday + 24 * 60 * 60 * 1000 - 1;
  return completedVideos
    .map((task) => {
      const delivery = deliveryRecords?.[task.id] || {};
      if ((delivery.status || "reviewing") === "published") return null;
      const planned = delivery.planned_at ? new Date(delivery.planned_at) : null;
      const plannedTime = planned && !Number.isNaN(planned.getTime()) ? planned.getTime() : null;
      const highPriority = delivery.priority === "high";
      const level = plannedTime && plannedTime < now.getTime()
        ? "overdue"
        : plannedTime && plannedTime >= startOfToday && plannedTime <= endOfToday
          ? "today"
          : highPriority
            ? "high"
            : "normal";
      return {
        id: task.id,
        level,
        title: safeTaskTitle(task),
        platform: delivery.platform || "未选平台",
        owner: delivery.owner || "未分配",
        plannedLabel: plannedTime ? formatDeliveryDateTime(delivery.planned_at) : "未安排时间",
        status: delivery.status || "reviewing",
        priority: delivery.priority || "normal",
        sortScore: alertSortScore(level, plannedTime)
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.sortScore - a.sortScore)
    .slice(0, 4);
}

function alertSortScore(level, plannedTime) {
  const base = level === "overdue" ? 400 : level === "today" ? 300 : level === "high" ? 200 : 100;
  return base - Math.floor((plannedTime || Date.now()) / 1000000000);
}

function buildVariantStats(records) {
  const variants = records.flatMap((record) => Array.isArray(record.variants) ? record.variants.map((variant) => ({ ...variant, record })) : []);
  const ready = variants.filter((variant) => variant.verdict === "ready").length;
  const revise = variants.filter((variant) => variant.verdict === "revise").length;
  const reject = variants.filter((variant) => variant.verdict === "reject").length;
  const directionMap = variants.reduce((acc, variant) => {
    const title = variant.title || "未命名版本";
    const current = acc[title] || { title, total: 0, ready: 0, revise: 0, reject: 0 };
    current.total += 1;
    if (variant.verdict === "ready") current.ready += 1;
    if (variant.verdict === "revise") current.revise += 1;
    if (variant.verdict === "reject") current.reject += 1;
    if (variant.verdict === "ready" && !current.readyVariant) current.readyVariant = variant;
    acc[title] = current;
    return acc;
  }, {});
  const directions = Object.values(directionMap)
    .map((item) => ({ ...item, readyRate: item.total ? Math.round((item.ready / item.total) * 100) : 0 }))
    .sort((a, b) => b.readyRate - a.readyRate || b.ready - a.ready);
  return {
    total: variants.length,
    ready,
    revise,
    reject,
    rejectRate: variants.length ? Math.round((reject / variants.length) * 100) : 0,
    directions
  };
}

function buildPlaybooks(records, avgSpokenChars, hasEnoughData, videoStats, variantStats) {
  if (!records.length) {
    return [
      { id: "first", title: "先建立第一条真实样本", role: "爆款脚本策划师", goal: "提升开头留存", reason: "当前没有历史任务，无法判断哪类策略更有效。先生成一条真实脚本作为分析起点。", action: "去生成脚本", icon: "rocket_launch" }
    ];
  }
  const latest = records[0];
  const items = [
    { id: "variant", title: "围绕最新脚本做变体", role: latest.role, goal: latest.goal, reason: `最新任务是「${latest.title}」。建议用同品类再生成一个不同角色版本，比较复制意愿。`, action: "生成对照版", icon: "science" },
    { id: "length", title: avgSpokenChars < 180 ? "补足信任与行动理由" : "压缩脚本进入短视频节奏", role: avgSpokenChars < 180 ? "专业测评主播" : "爆款脚本策划师", goal: avgSpokenChars < 180 ? "建立信任背书" : "提升开头留存", reason: avgSpokenChars < 180 ? "当前平均可朗读字偏短，可能缺少判断标准和购买理由。" : "当前脚本实际朗读内容偏长时，建议先压缩开头和卖点顺序。", action: "优化长度", icon: "short_text" },
    { id: "data", title: hasEnoughData ? "提炼高频品类模板" : "继续累积样本", role: "亲和种草顾问", goal: "降低广告感", reason: hasEnoughData ? "历史样本已能初步观察品类倾向，可以沉淀复用模板。" : "样本还少，先累积到 3 条以上再判断趋势更稳。", action: "继续实验", icon: "category" }
  ];
  if (variantStats.ready) {
    items.unshift({ id: "ready-variant", title: "推进可投放版本成片", role: "投放运营", goal: "验证创意", reason: `当前有 ${variantStats.ready} 个版本被标记为可投放，建议优先选择其中一版生成视频。`, action: "去生成视频", icon: "movie_edit" });
  } else if (variantStats.total) {
    items.unshift({ id: "review-variant", title: "先完成版本取舍", role: "内容运营", goal: "减少无效测试", reason: `已有 ${variantStats.total} 个测试版本，但还没有可投放标记。先标记版本，避免盲目生成视频。`, action: "查看历史", icon: "rate_review" });
  }
  if (videoStats.failedVideoCount) {
    items.unshift({ id: "repair-video", title: "优先排查失败的视频任务", role: "技术运营", goal: "提高成片率", reason: `当前有 ${videoStats.failedVideoCount} 个失败视频任务，建议先检查 TTS、对口型模型配置和素材公网访问。`, action: "查看历史", icon: "build" });
  } else if (!videoStats.videoTaskCount) {
    items.unshift({ id: "first-video", title: "把可用脚本推进到视频", role: "成片运营", goal: "验证闭环", reason: "已经有脚本记录，但还没有真实视频任务。下一步应选择收藏素材生成第一条成片。", action: "生成视频", icon: "movie" });
  }
  return items.slice(0, 4);
}

function buildChecklist(recordsCount, copiedCount, videoTaskCount, completedVideoCount, variantStats, deliveryStats) {
  return [
    { text: "生成至少 3 条真实脚本样本", done: recordsCount >= 3 },
    { text: "标记 1 个可投放版本", done: variantStats.ready >= 1 },
    { text: "复制 1 条可直接使用的脚本", done: copiedCount >= 1 },
    { text: "创建 1 个真实视频生成任务", done: videoTaskCount >= 1 },
    { text: "完成 1 条可预览成片", done: completedVideoCount >= 1 },
    { text: "发布 1 条成片链接", done: deliveryStats.published >= 1 }
  ];
}

function buildDiagnosis(metric, analytics) {
  if (!analytics.recordsCount) {
    return {
      title: "暂无真实样本",
      text: "目前还没有真实历史任务，任何趋势判断都不可靠。",
      action: "先生成第一条脚本，再回来查看诊断。"
    };
  }
  if (metric.id === "videoRate") {
    return {
      title: metric.value ? "脚本已进入成片链路" : "脚本还没推进到视频",
      text: metric.value ? "已有脚本被提交为视频任务，可以开始观察成片率和失败原因。" : "目前脚本记录还没有转化成视频任务，建议选择收藏素材生成第一条成片。",
      action: metric.value ? "查看历史任务里的成片和失败日志。" : "从最新脚本开始生成视频。"
    };
  }
  if (metric.id === "readyVariants") {
    return {
      title: metric.value ? "已有可推进创意" : "版本还没有完成取舍",
      text: metric.value ? `当前有 ${metric.value} 个版本被标记为可投放，可以优先推进成片和素材测试。` : "多版本生成后需要标记可投放、需修改或废弃，否则看板无法判断哪个方向值得继续。",
      action: metric.value ? "把可投放版本生成视频。" : "去历史任务完成版本标记。"
    };
  }
  if (metric.id === "videoSuccess") {
    return {
      title: metric.value >= 80 ? "成片链路较稳定" : "成片链路需要排查",
      text: metric.value ? "已有视频任务成功完成，下一步可以提高素材质量和脚本批量实验。" : "还没有完成的视频结果，优先检查素材公网访问、TTS 和对口型配置。",
      action: metric.value ? "沉淀收藏素材和高转化脚本。" : "去历史任务查看失败原因。"
    };
  }
  if (metric.id === "copyRate") {
    return {
      title: metric.value ? "已有复用信号" : "缺少复用验证",
      text: metric.value ? "已有脚本被复制，说明至少有部分输出可直接使用。" : "还没有复制记录，建议先从结果页复制一条满意脚本验证可用性。",
      action: metric.value ? "把被复制脚本沉淀成模板。" : "优化开头和行动号召后再尝试复制。"
    };
  }
  if (metric.id === "avgWords") {
    return {
      title: "脚本长度可参考",
      text: metric.value < 180 ? "平均可朗读字偏短，适合短钩子，但可能缺少信任背书。" : "平均可朗读字较充分，后续要关注开头是否足够快。",
      action: metric.value < 180 ? "补充适配人群和购买理由。" : "压缩前 3 秒表达。"
    };
  }
  return {
    title: "真实生成已记录",
    text: `当前共有 ${analytics.recordsCount} 条真实历史任务，已经可以开始做基础复盘。`,
    action: "继续补充不同角色和品类的样本。"
  };
}

function countBy(records, key) {
  return records.reduce((acc, record) => {
    const value = record[key] || "未分类";
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {});
}

function safeTaskTitle(task) {
  const raw = String(task?.script_text || task?.project?.rewritten_text || "").trim();
  return raw ? raw.slice(0, 42) : renderModeLabel(task?.mode);
}

function renderModeLabel(mode) {
  if (mode === "avatar") return "数字人口播视频";
  if (mode === "remix") return "现有视频配音";
  return "无脸视频";
}

function formatDeliveryDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function wordTrend(value) {
  if (value < 160) return "偏短";
  if (value > 320) return "偏长";
  return "适中";
}

function MiniInsight({ label, value, tone = "light" }) {
  return (
    <div className={`rounded-2xl border p-5 ${tone === "dark" ? "border-on-surface bg-on-surface text-on-primary" : "border-border-subtle/70 bg-white text-on-surface"}`}>
      <p className={`text-sm ${tone === "dark" ? "text-on-primary/70" : "text-on-surface-variant"}`}>{label}</p>
      <p className="mt-2 text-3xl font-bold">{value}</p>
    </div>
  );
}

function FocusCard({ card }) {
  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-surface-container-low material-symbols-outlined text-[22px]">{card.icon}</span>
        <span className="text-sm text-on-surface-variant">{card.text}</span>
      </div>
      <p className="mt-5 text-sm font-medium text-on-surface-variant">{card.label}</p>
      <p className="mt-1 text-4xl font-bold">{card.value}<span className="ml-1 text-base font-semibold text-on-surface-variant">{card.unit}</span></p>
    </div>
  );
}

function IssueCard({ issue, onNavigate }) {
  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-container-low material-symbols-outlined text-[20px]">{issue.icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-on-surface">{issue.title}</p>
          <p className="mt-1 text-sm leading-6 text-on-surface-variant">{issue.text}</p>
        </div>
        <button className="h-9 shrink-0 rounded-xl bg-surface-container-low px-3 text-sm font-semibold text-on-surface-variant hover:bg-surface-container-high" type="button" onClick={() => onNavigate?.(issue.target)}>
          处理
        </button>
      </div>
    </div>
  );
}

function NextStepCard({ item, onRun }) {
  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-white p-4">
      <div className="flex items-start gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-surface-container-low material-symbols-outlined text-[24px]">{item.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-base font-semibold">{item.title}</p>
              <p className="mt-1 text-sm leading-6 text-on-surface-variant">{item.text}</p>
            </div>
            <button className="h-10 shrink-0 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-container" onClick={onRun} type="button">{item.action}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DeliveryAlertCard({ alert, onNavigate }) {
  const meta = deliveryAlertMeta(alert.level);
  return (
    <div className={`rounded-2xl border p-4 ${meta.className}`}>
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined mt-0.5 text-[22px]">{meta.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="line-clamp-1 text-base font-bold">{alert.title}</p>
            <span className="rounded-full bg-white/75 px-2 py-0.5 text-xs font-semibold">{meta.label}</span>
          </div>
          <p className="mt-1 text-sm leading-6 opacity-85">{alert.platform} · {alert.plannedLabel} · 负责人：{alert.owner}</p>
        </div>
        <button className="h-9 shrink-0 rounded-xl bg-white/80 px-3 text-sm font-semibold text-on-surface hover:bg-white" type="button" onClick={() => onNavigate?.("history")}>处理</button>
      </div>
    </div>
  );
}

function deliveryAlertMeta(level) {
  if (level === "overdue") return { label: "已逾期", icon: "event_busy", className: "border-red-100 bg-red-50 text-red-950" };
  if (level === "today") return { label: "今天发布", icon: "today", className: "border-amber-200 bg-amber-50 text-amber-950" };
  if (level === "high") return { label: "高优先级", icon: "priority_high", className: "border-blue-100 bg-blue-50 text-blue-950" };
  return { label: "待安排", icon: "event_note", className: "border-border-subtle bg-white text-on-surface" };
}

function ProgressRow({ item }) {
  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-white p-4">
      <div className="flex items-center justify-between text-base">
        <span className="font-medium">{item.label}</span>
        <span className="text-on-surface-variant">{item.value} · {item.rate}%</span>
      </div>
      <div className="mt-3 h-2.5 rounded-full bg-surface-container-high">
        <div className="h-full rounded-full bg-primary" style={{ width: `${item.rate}%` }} />
      </div>
    </div>
  );
}

function DirectionRow({ item, onUseVariantForVideo }) {
  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-base font-semibold text-on-surface">{item.title}</p>
          <p className="mt-1 text-sm text-on-surface-variant">{item.ready} 可投放 / {item.revise} 需修改 / {item.reject} 废弃</p>
        </div>
        <p className="text-2xl font-bold">{item.readyRate}%</p>
      </div>
      <div className="mt-3 h-2.5 rounded-full bg-surface-container-high">
        <div className="h-full rounded-full bg-primary" style={{ width: `${item.readyRate}%` }} />
      </div>
      {item.readyVariant && (
        <button className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-surface-container-low px-4 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={() => onUseVariantForVideo?.(item.readyVariant.record, item.readyVariant)}>
          <span className="material-symbols-outlined text-[18px]">movie_edit</span>
          推进成片
        </button>
      )}
    </div>
  );
}

function MetricCard({ metric, active, onClick }) {
  const progress = metric.target ? Math.min(100, Math.round((metric.value / metric.target) * 100)) : 0;
  return (
    <button className={`rounded-2xl border p-5 text-left transition-all ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white hover:bg-surface-container-low"}`} onClick={onClick} type="button">
      <div className="flex items-center justify-between">
        <span className="material-symbols-outlined text-[25px]">{metric.icon}</span>
        <span className="rounded-full bg-white px-2.5 py-1 text-xs text-on-surface-variant">{metric.health}</span>
      </div>
      <p className="mt-4 text-base text-on-surface-variant">{metric.label}</p>
      <p className="mt-1 text-3xl font-bold">{metric.value}<span className="ml-1 text-base font-medium text-on-surface-variant">{metric.unit}</span></p>
      <div className="mt-3 h-1.5 rounded-full bg-surface-container-high">
        <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
      </div>
      <p className="mt-2 text-sm text-on-surface-variant">{metric.trend}</p>
    </button>
  );
}

function PlaybookCard({ item, onRun }) {
  return (
    <div className="rounded-2xl border border-border-subtle/70 bg-white p-4">
      <div className="flex items-start gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-container-low material-symbols-outlined text-[24px]">{item.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-base font-semibold">{item.title}</p>
              <p className="mt-1 text-sm text-on-surface-variant">{item.role} · {item.goal}</p>
            </div>
            <button className="h-10 shrink-0 rounded-full bg-surface-container-low px-4 text-sm font-medium text-on-surface-variant hover:bg-surface-container-high" onClick={onRun} type="button">{item.action}</button>
          </div>
          <p className="mt-3 text-base leading-7 text-on-surface-variant">{item.reason}</p>
        </div>
      </div>
    </div>
  );
}

function PanelTitle({ icon, title, text }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-container-low material-symbols-outlined text-[22px]">{icon}</span>
      <div>
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="mt-1 text-base text-on-surface-variant">{text}</p>
      </div>
    </div>
  );
}

function ChecklistItem({ text, done = false }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-surface-container-low p-4">
      <span className={`material-symbols-outlined text-[22px] ${done ? "text-emerald-700" : "text-on-surface-variant"}`}>{done ? "check_circle" : "radio_button_unchecked"}</span>
      <span className="text-base">{text}</span>
    </div>
  );
}

function EmptyInline({ text }) {
  return <div className="rounded-2xl border border-dashed border-border-subtle bg-surface-container-low p-6 text-center text-base text-on-surface-variant">{text}</div>;
}
