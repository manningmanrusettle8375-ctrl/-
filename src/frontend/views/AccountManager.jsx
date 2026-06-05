import { useEffect, useMemo, useState } from "react";
import { getBillingSummary, getCapabilities } from "../lib/api.js";

export function AccountManager({ appConfig, user, setAuthSession, modelConfig, brandProfile, setBrandProfile, showToast, onLogout }) {
  const [billingRecords, setBillingRecords] = useState([]);
  const [isBillingLoading, setIsBillingLoading] = useState(true);
  const [billingError, setBillingError] = useState("");
  const [capabilities, setCapabilities] = useState(null);
  const [capabilityError, setCapabilityError] = useState("");
  const modelReady = modelConfig?.usesServerConfig || Boolean(modelConfig?.baseUrl && modelConfig?.apiKey && modelConfig?.textModel);
  const userName = user?.display_name || user?.email || user?.id || "当前用户";
  const userId = user?.id || "";

  useEffect(() => {
    let cancelled = false;
    setIsBillingLoading(true);
    setBillingError("");
    getBillingSummary({ apiBaseUrl: appConfig.apiBaseUrl, userId: appConfig.userId })
      .then((summary) => {
        if (cancelled) return;
        setBillingRecords(Array.isArray(summary.records) ? summary.records : []);
        if (summary.user) {
          setAuthSession?.((current) => current ? { ...current, user: { ...current.user, ...summary.user } } : current);
        }
      })
      .catch((error) => {
        if (!cancelled) setBillingError(error instanceof Error ? error.message : "额度明细读取失败。");
      })
      .finally(() => {
        if (!cancelled) setIsBillingLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [appConfig.apiBaseUrl, appConfig.userId, setAuthSession]);

  useEffect(() => {
    let cancelled = false;
    setCapabilityError("");
    getCapabilities({ apiBaseUrl: appConfig.apiBaseUrl })
      .then((value) => {
        if (!cancelled) setCapabilities(value);
      })
      .catch((error) => {
        if (!cancelled) setCapabilityError(error instanceof Error ? error.message : "上线配置读取失败。");
      });
    return () => {
      cancelled = true;
    };
  }, [appConfig.apiBaseUrl]);

  const billingStats = useMemo(() => {
    const committed = billingRecords.filter((record) => record.type === "commit").reduce((sum, record) => sum + record.credits, 0);
    const released = billingRecords.filter((record) => record.type === "release").reduce((sum, record) => sum + record.credits, 0);
    const locked = billingRecords.filter((record) => record.type === "lock").reduce((sum, record) => sum + record.credits, 0);
    return { committed, released, locked, count: billingRecords.length };
  }, [billingRecords]);

  return (
    <div className="mx-auto w-full max-w-[1560px] pt-2 pb-24 md:pb-12 view-panel">
      <section className="rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Account Center</p>
            <h2 className="mt-2 text-4xl font-bold">账号设置</h2>
            <p className="mt-3 max-w-[780px] text-lg leading-8 text-on-surface-variant">管理账号套餐、品牌口径和模型接入。日常用户先看账号和品牌，技术配置收在右侧，避免一进来就被配置项淹没。</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <a className="inline-flex h-12 items-center justify-center rounded-2xl bg-surface-container-low px-5 text-base font-medium text-on-surface-variant hover:bg-surface-container-high" href="#production-readiness">部署检查</a>
            <button className="h-12 rounded-2xl bg-on-surface px-5 text-base font-semibold text-on-primary hover:bg-primary-container" type="button" onClick={onLogout}>退出登录</button>
          </div>
        </div>
      </section>

      <section className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_500px] 2xl:grid-cols-[minmax(0,1fr)_540px]">
        <div className="grid min-w-0 gap-5">
          <AccountPlanPanel
            billingError={billingError}
            billingRecords={billingRecords}
            billingStats={billingStats}
            isBillingLoading={isBillingLoading}
            user={user}
            userId={userId}
            userName={userName}
          />
          <BrandProfileSettings brandProfile={brandProfile} setBrandProfile={setBrandProfile} showToast={showToast} />
        </div>

        <aside className="grid min-w-0 gap-5 xl:sticky xl:top-5 xl:max-h-[calc(100vh-120px)] xl:overflow-y-auto custom-scrollbar">
          <ModelConfigPanel capabilities={capabilities} capabilityError={capabilityError} modelConfig={modelConfig} modelReady={modelReady} />
          <ProductionReadinessPanel capabilities={capabilities} capabilityError={capabilityError} user={user} modelReady={modelReady} showToast={showToast} />
        </aside>
      </section>
    </div>
  );
}

function AccountPlanPanel({ user, userName, userId, billingStats, billingRecords, billingError, isBillingLoading }) {
  return (
    <div className="rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
      <PanelHeader icon="account_circle" title="账号与套餐" text="查看当前账号、算力余额和套餐状态。" />
      <div className="mt-6 grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="rounded-2xl bg-surface-container-low p-5">
          <p className="text-base text-on-surface-variant">{user?.email || "User ID"}</p>
          <h3 className="mt-2 truncate text-3xl font-semibold">{userName}</h3>
          <p className="mt-2 truncate text-sm text-on-surface-variant">{userId}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <MiniStat label="可用额度" value={String(user?.credits ?? 0)} tone="dark" />
          <MiniStat label="冻结额度" value={String(user?.locked_credits ?? 0)} />
          <MiniStat label="累计扣除" value={String(billingStats.committed)} />
          <MiniStat label="累计退回" value={String(billingStats.released)} />
        </div>
      </div>
      <div className="mt-5 hidden gap-4 md:grid-cols-4">
        <MiniStat label="可用额度" value={String(user?.credits ?? 0)} tone="dark" />
        <MiniStat label="冻结额度" value={String(user?.locked_credits ?? 0)} />
        <MiniStat label="累计扣除" value={String(billingStats.committed)} />
        <MiniStat label="累计退回" value={String(billingStats.released)} />
      </div>
      <details className="mt-5 rounded-2xl border border-border-subtle/70 bg-white p-5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
          <span>
            <span className="block text-base font-semibold text-on-surface">套餐权益与点数规则</span>
            <span className="mt-1 block text-sm text-on-surface-variant">商业化入口和扣费规则集中在这里。</span>
          </span>
          <span className="material-symbols-outlined text-[20px] text-on-surface-variant">expand_more</span>
        </summary>
        <PlanAndCredits user={user} embedded />
      </details>
      <BillingDetails records={billingRecords} error={billingError} loading={isBillingLoading} count={billingStats.count} />
    </div>
  );
}

function ModelConfigPanel({ capabilities, capabilityError, modelConfig, modelReady }) {
  const ttsReady = Boolean(capabilities?.system_tts?.configured && capabilities?.system_tts?.enabled);
  const avatarReady = Boolean(capabilities?.avatar_render?.configured);
  return (
    <div className="rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <PanelHeader icon={modelReady ? "cloud_done" : "cloud_off"} title="模型配置" text="文案、配音和视频生成模型都在这里确认。具体密钥仍通过顶部模型控制台或服务端环境变量配置。" />
        <span className={`w-fit rounded-full px-3 py-1.5 text-sm font-semibold ${modelReady ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{modelReady ? "文案模型已连接" : "待配置"}</span>
      </div>
      <div className="mt-6 grid gap-3">
        <ModelStatusCard
          label="文案模型"
          value={modelConfig?.usesServerConfig ? "服务端环境变量" : modelConfig?.textModel || "待配置"}
          status={modelReady ? "ready" : "warning"}
          message={modelReady ? "可以生成和改写口播文案。" : "未配置时无法稳定生成文案。"}
        />
        <ModelStatusCard
          label="按文案配音 / TTS"
          value={ttsReady ? capabilities.system_tts.model : "未完整启用"}
          status={ttsReady ? "ready" : "warning"}
          message={ttsReady ? "可以按当前文案合成口播音频。" : "未配置时仍可用现成音频，但一键按文案出片会受限。"}
        />
        <ModelStatusCard
          label="视频生成 / 对口型"
          value={avatarReady ? capabilities.avatar_render.model : "未配置"}
          status={avatarReady ? "ready" : "error"}
          message={avatarReady ? "可以生成数字人口播和对口型视频。" : "未配置时不能生成对口型数字人口播。"}
        />
      </div>
      <details className="mt-5 rounded-2xl bg-surface-container-low px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-on-surface-variant">
          <span className="inline-flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">fact_check</span>
            展开上线配置体检
          </span>
          <span className="material-symbols-outlined text-[18px]">expand_more</span>
        </summary>
        <div className="mt-4">
          <ProductionChecklist capabilities={capabilities} error={capabilityError} compact />
        </div>
      </details>
    </div>
  );
}

function ModelStatusCard({ label, value, status = "ready", message }) {
  const meta = modelStatusMeta(status);
  return (
    <div className={`rounded-2xl border p-5 ${meta.panelClass}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-base font-semibold">{label}</p>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${meta.badgeClass}`}>{meta.label}</span>
      </div>
      <p className="mt-3 truncate text-sm font-semibold text-on-surface">{value}</p>
      <p className="mt-2 text-sm leading-6 text-on-surface-variant">{message}</p>
    </div>
  );
}

function modelStatusMeta(status) {
  if (status === "ready") {
    return {
      label: "Ready",
      panelClass: "border-emerald-100 bg-emerald-50/70",
      badgeClass: "bg-emerald-100 text-emerald-700"
    };
  }
  if (status === "error") {
    return {
      label: "必须配置",
      panelClass: "border-red-100 bg-red-50",
      badgeClass: "bg-red-100 text-error-red"
    };
  }
  return {
    label: "建议配置",
    panelClass: "border-amber-200 bg-amber-50",
    badgeClass: "bg-amber-100 text-amber-700"
  };
}

function ProductionReadinessPanel({ capabilities, capabilityError, user, modelReady, showToast }) {
  const checks = buildProductionChecks(capabilities, { user, modelReady, includeCredits: true });
  const summary = summarizeProductionChecks(checks, capabilities?.production_readiness?.summary);
  const demoStatus = buildDemoRunStatus(checks, summary);
  const priorityChecks = checks.filter((check) => check.status !== "pass").slice(0, 4);
  const copyDeploymentChecklist = async () => {
    const text = buildDeploymentChecklistText({ checks, summary, capabilities });
    try {
      await navigator.clipboard.writeText(text);
      showToast?.("部署缺失清单已复制。", "success");
    } catch {
      showToast?.("复制失败，请手动展开部署体检查看。", "error");
    }
  };
  return (
    <div id="production-readiness" className="scroll-mt-6 rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <PanelHeader icon="rocket_launch" title="Demo 出片自检" text="先判断今天能不能跑完整 demo，再把上线风险收进详细体检。" />
        <button className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-2xl bg-surface-container-low px-4 text-sm font-semibold text-on-surface-variant transition-all hover:bg-surface-container-high" type="button" onClick={copyDeploymentChecklist}>
          <span className="material-symbols-outlined text-[18px]">content_copy</span>
          复制缺失清单
        </button>
      </div>
      <div className={`mt-6 rounded-[24px] border p-5 ${demoStatus.panelClass}`}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <span className={`inline-flex rounded-full px-3 py-1.5 text-sm font-semibold ${demoStatus.badgeClass}`}>{demoStatus.badge}</span>
            <h4 className="mt-4 text-2xl font-bold text-on-surface">{demoStatus.title}</h4>
            <p className="mt-2 text-base leading-7 text-on-surface-variant">{demoStatus.message}</p>
          </div>
          <div className="grid shrink-0 grid-cols-3 gap-2 rounded-2xl bg-white/70 p-2 text-center">
            <ReadinessMiniCount label="已就绪" value={summary.pass} tone="pass" />
            <ReadinessMiniCount label="注意" value={summary.warning} tone="warning" />
            <ReadinessMiniCount label="待配置" value={summary.fail} tone="fail" />
          </div>
        </div>
      </div>
      {capabilityError && <p className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm leading-6 text-error-red">{capabilityError}</p>}

      <div className="mt-5 rounded-2xl bg-surface-container-low p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-base font-semibold text-on-surface">{priorityChecks.length ? "下一步先处理这些" : "下一步建议"}</p>
          <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-on-surface-variant">{summary.pass}/{checks.length} Ready</span>
        </div>
        <div className="mt-4 grid gap-3">
          {(priorityChecks.length ? priorityChecks : demoStatus.nextChecks).map((check) => <PriorityActionRow key={check.id} check={check} />)}
        </div>
      </div>

      <details className="mt-5 rounded-2xl border border-border-subtle/70 bg-white px-5 py-4">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
          <span>
            <span className="block text-base font-semibold text-on-surface">展开完整部署体检</span>
            <span className="mt-1 block text-sm text-on-surface-variant">查看模型、公网地址、存储、CORS、额度等全部检查项。</span>
          </span>
          <span className="material-symbols-outlined text-[20px] text-on-surface-variant">expand_more</span>
        </summary>
        <div className="mt-5 grid gap-3">
          {checks.map((check) => <ProductionCheckRow key={check.id} check={check} />)}
        </div>
        <div className="mt-5 rounded-2xl bg-surface-container-low p-5">
          <p className="text-base font-semibold text-on-surface">上线建议</p>
          <div className="mt-3 grid gap-2 text-sm leading-6 text-on-surface-variant">
            {summary.actions.map((action) => (
              <p key={action} className="flex gap-2">
                <span className="material-symbols-outlined mt-0.5 text-[17px] text-on-surface">arrow_right_alt</span>
                <span>{action}</span>
              </p>
            ))}
          </div>
        </div>
      </details>
    </div>
  );
}

function BillingDetails({ records, error, loading, count }) {
  return (
    <details className="mt-5 rounded-2xl bg-surface-container-low px-4 py-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-on-surface-variant">
        <span className="inline-flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px]">receipt_long</span>
          扣费明细
        </span>
        <span className="inline-flex items-center gap-2">
          {loading && <span className="material-symbols-outlined animate-spin text-[18px]">sync</span>}
          <span>{count} 条</span>
          <span className="material-symbols-outlined text-[18px]">expand_more</span>
        </span>
      </summary>
      <div className="mt-4 max-h-[360px] overflow-y-auto custom-scrollbar rounded-2xl bg-white p-3">
        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-error-red">{error}</p>}
        {!error && !loading && records.length === 0 && (
          <div className="flex min-h-[160px] flex-col items-center justify-center text-center text-on-surface-variant">
            <span className="material-symbols-outlined text-[30px]">receipt_long</span>
            <p className="mt-3 text-base font-semibold text-on-surface">暂无扣费流水</p>
            <p className="mt-2 max-w-[320px] text-sm leading-6">生成第一个口播视频后，这里会显示冻结、扣除或退回记录。</p>
          </div>
        )}
        <div className="grid gap-2">
          {records.map((record) => <BillingRow key={record.id} record={record} />)}
        </div>
      </div>
    </details>
  );
}

function PlanAndCredits({ user, embedded = false }) {
  const currentTier = user?.tier || "free";
  const plans = [
    {
      id: "free",
      name: "免费版",
      price: "¥0",
      badge: "体验",
      description: "适合试跑脚本生成和少量视频测试。",
      features: ["基础脚本重构", "上传素材测试", "有限算力点数", "本地/开发环境适配"]
    },
    {
      id: "pro",
      name: "专业版",
      price: "¥199/月",
      badge: "推荐",
      description: "适合内容团队稳定产出和多素材测试。",
      features: ["更高月度点数", "多版本 A/B 复盘", "成片交付管理", "优先视频生成队列"]
    }
  ];
  return (
    <div className={embedded ? "mt-5" : "mt-6 rounded-3xl border border-border-subtle/70 bg-white p-6"}>
      {!embedded && (
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Plans & Credits</p>
            <h3 className="mt-2 text-2xl font-bold">套餐权益与点数规则</h3>
            <p className="mt-2 text-base leading-7 text-on-surface-variant">当前是产品预览模式，充值和升级按钮为商业化入口占位。</p>
          </div>
          <span className="w-fit rounded-full bg-surface-container-low px-3 py-1.5 text-sm font-semibold text-on-surface-variant">当前：{currentTier === "pro" ? "专业版" : "免费版"}</span>
        </div>
      )}

      {embedded && <span className="w-fit rounded-full bg-surface-container-low px-3 py-1.5 text-sm font-semibold text-on-surface-variant">当前：{currentTier === "pro" ? "专业版" : "免费版"}</span>}

      <div className="mt-5 grid gap-4 min-[1180px]:grid-cols-2">
        {plans.map((plan) => (
          <PlanCard key={plan.id} plan={plan} active={currentTier === plan.id} />
        ))}
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-3">
        <CreditRule icon="edit_note" title="脚本生成" text="文案重构当前不扣视频点数，适合多版本测试。" />
        <CreditRule icon="subtitles" title="无脸视频" text="按预计秒数低倍率冻结点数，失败自动退回。" />
        <CreditRule icon="person_play" title="数字人口播" text="对口型成本更高，按预计秒数高倍率冻结点数。" />
      </div>
    </div>
  );
}

function BrandProfileSettings({ brandProfile, setBrandProfile, showToast }) {
  const [draft, setDraft] = useState(brandProfile || {});

  useEffect(() => {
    setDraft(brandProfile || {});
  }, [brandProfile]);

  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const save = () => {
    setBrandProfile?.({
      brandName: draft.brandName || "",
      tone: draft.tone || "",
      forbiddenWords: draft.forbiddenWords || "",
      defaultCta: draft.defaultCta || "",
      complianceNote: draft.complianceNote || ""
    });
    showToast?.("品牌资产已保存，后续脚本生成会自动应用。", "success");
  };

  return (
    <div className="rounded-[28px] border border-border-subtle/70 bg-surface-card p-6 shadow-soft">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <PanelHeader icon="storefront" title="品牌资产设置" text="沉淀品牌口吻、禁用词和默认行动号召，自动进入脚本生成提示词。" />
        <button className="h-11 rounded-2xl bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-container" type="button" onClick={save}>保存品牌资产</button>
      </div>
      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <BrandField label="品牌名" value={draft.brandName} placeholder="例如：Marvis 好物研究所" onChange={(value) => update("brandName", value)} />
        <BrandField label="默认 CTA" value={draft.defaultCta} placeholder="例如：想试试的话，可以先领券从小规格开始" onChange={(value) => update("defaultCta", value)} />
        <BrandField label="默认口吻" value={draft.tone} placeholder="例如：真诚、专业、少套路，像资深买手给朋友建议" onChange={(value) => update("tone", value)} />
        <BrandField label="禁用词/禁用表达" value={draft.forbiddenWords} placeholder="例如：全网最低、永久有效、100%见效、闭眼入" onChange={(value) => update("forbiddenWords", value)} />
        <div className="lg:col-span-2">
          <BrandField label="合规提示" value={draft.complianceNote} placeholder="例如：美妆不承诺医疗功效；食品不夸大健康效果；不编造销量和认证" onChange={(value) => update("complianceNote", value)} multiline />
        </div>
      </div>
    </div>
  );
}

function BrandField({ label, value, placeholder, onChange, multiline = false }) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-on-surface-variant">{label}</span>
      {multiline ? (
        <textarea className="mt-2 min-h-[86px] w-full resize-none rounded-2xl border border-border-subtle bg-surface-container-low px-4 py-3 text-base leading-7 text-on-surface outline-none placeholder-text-placeholder focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10" value={value || ""} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <input className="mt-2 h-12 w-full rounded-2xl border border-border-subtle bg-surface-container-low px-4 text-base text-on-surface outline-none placeholder-text-placeholder focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10" value={value || ""} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      )}
    </label>
  );
}

function PlanCard({ plan, active }) {
  return (
    <div className={`rounded-2xl border p-5 ${active ? "border-primary bg-surface-container-low ring-2 ring-primary/10" : "border-border-subtle/70 bg-white"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xl font-bold">{plan.name}</p>
          <p className="mt-1 text-sm leading-6 text-on-surface-variant">{plan.description}</p>
        </div>
        <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${active ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface-variant"}`}>{active ? "当前套餐" : plan.badge}</span>
      </div>
      <p className="mt-4 text-3xl font-bold">{plan.price}</p>
      <div className="mt-4 grid gap-2">
        {plan.features.map((feature) => (
          <p key={feature} className="flex items-center gap-2 text-sm text-on-surface-variant">
            <span className="material-symbols-outlined text-[17px] text-emerald-700">check_circle</span>
            {feature}
          </p>
        ))}
      </div>
      <button className={`mt-5 h-11 w-full rounded-xl px-4 text-sm font-semibold transition-all ${active ? "bg-white text-on-surface-variant" : "bg-primary text-on-primary hover:bg-primary-container"}`} type="button">
        {active ? "已启用" : "升级占位"}
      </button>
    </div>
  );
}

function CreditRule({ icon, title, text }) {
  return (
    <div className="rounded-2xl bg-surface-container-low p-4">
      <span className="material-symbols-outlined text-[22px]">{icon}</span>
      <p className="mt-2 text-base font-semibold">{title}</p>
      <p className="mt-1 text-sm leading-6 text-on-surface-variant">{text}</p>
    </div>
  );
}

function PanelHeader({ icon, title, text }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-container-low material-symbols-outlined text-[24px]">{icon}</span>
      <div>
        <h3 className="text-xl font-semibold">{title}</h3>
        <p className="mt-1 text-base text-on-surface-variant">{text}</p>
      </div>
    </div>
  );
}

function ProductionChecklist({ capabilities, error, compact = false }) {
  const checks = buildProductionChecks(capabilities);
  const readyCount = checks.filter((check) => check.status === "pass").length;
  const failedCount = checks.filter((check) => check.status === "fail").length;
  const content = (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <PanelHeader icon="fact_check" title="上线配置体检" text="部署前确认公网地址、模型、配音和视频生成链路。" />
        <span className={`w-fit rounded-full px-3 py-1.5 text-sm font-semibold ${failedCount ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
          {capabilities ? `${readyCount}/${checks.length} Ready` : "读取中"}
        </span>
      </div>
      {error && <p className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm leading-6 text-error-red">{error}</p>}
      <div className="mt-5 grid gap-3">
        {checks.map((check) => (
          <ProductionCheckRow key={check.id} check={check} />
        ))}
      </div>
    </>
  );
  if (compact) return content;
  return (
    <div className="rounded-3xl border border-border-subtle/70 bg-surface-card p-7 shadow-soft">
      {content}
    </div>
  );
}

function ProductionCheckRow({ check }) {
  const meta = checkStatusMeta(check.status);
  return (
    <div className="flex gap-3 rounded-2xl bg-surface-container-low p-4">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[20px] ${meta.className}`}>{meta.icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-base font-semibold text-on-surface">{check.label}</p>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${meta.badgeClass}`}>{meta.label}</span>
        </div>
        <p className="mt-1 text-sm leading-6 text-on-surface-variant">{check.message}</p>
      </div>
    </div>
  );
}

function PriorityActionRow({ check }) {
  const meta = checkStatusMeta(check.status);
  return (
    <div className="flex gap-3 rounded-2xl bg-white p-4">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[19px] ${meta.className}`}>{meta.icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-base font-semibold text-on-surface">{check.label}</p>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${meta.badgeClass}`}>{meta.label}</span>
        </div>
        <p className="mt-1 text-sm leading-6 text-on-surface-variant">{check.message}</p>
      </div>
    </div>
  );
}

function ReadinessMiniCount({ label, value, tone }) {
  const toneClass = tone === "pass" ? "text-emerald-700" : tone === "fail" ? "text-error-red" : "text-amber-700";
  return (
    <div className="min-w-[72px] rounded-xl bg-white px-3 py-2">
      <p className={`text-2xl font-bold ${toneClass}`}>{value}</p>
      <p className="mt-0.5 whitespace-nowrap text-xs font-semibold text-on-surface-variant">{label}</p>
    </div>
  );
}

function buildProductionChecks(capabilities, context = {}) {
  if (!capabilities) {
    return [
      { id: "loading", label: "读取服务端配置", status: "warning", message: "正在读取 /api/v1/capabilities。" }
    ];
  }
  const backendChecks = Array.isArray(capabilities.production_readiness?.checks)
    ? capabilities.production_readiness.checks
    : [];
  const checks = backendChecks.length ? backendChecks : legacyProductionChecks(capabilities, context);
  if (!context.includeCredits) return checks;
  return [
    ...checks,
    {
      id: "credits",
      label: "算力余额",
      status: Number(context.user?.credits || 0) > 0 ? "pass" : "fail",
      message: Number(context.user?.credits || 0) > 0 ? `当前可用 ${context.user?.credits || 0} 点，冻结 ${context.user?.locked_credits || 0} 点。` : "当前账号点数不足，生产环境需要接入充值或人工加点流程。"
    }
  ];
}

function buildDemoRunStatus(checks, summary) {
  if (checks.some((check) => check.id === "loading")) {
    return {
      badge: "读取中",
      title: "正在检查当前配置",
      message: "稍等一下，我在确认文案模型、配音、视频生成和公网素材地址。",
      panelClass: "border-amber-100 bg-amber-50/70",
      badgeClass: "bg-white text-amber-700",
      nextChecks: [{ id: "loading-action", label: "等待服务端返回", status: "warning", message: "如果长时间没有结果，请确认后端服务是否正常运行。" }]
    };
  }
  const blocking = checks.filter((check) => check.status === "fail");
  const warnings = checks.filter((check) => check.status === "warning");
  if (blocking.length) {
    return {
      badge: "暂不能完整出片",
      title: "还有关键配置没接上",
      message: `当前有 ${summary.fail} 个阻断项。先处理前面的必配项，再跑 30 秒对口型 demo，会更稳。`,
      panelClass: "border-red-100 bg-red-50/80",
      badgeClass: "bg-white text-error-red",
      nextChecks: blocking.slice(0, 3)
    };
  }
  if (warnings.length) {
    return {
      badge: "可以跑 demo",
      title: "核心链路能跑，正式上线前还有风险",
      message: `当前没有阻断项，但有 ${summary.warning} 个上线注意项。今天跑样片可以继续，部署前建议逐项处理。`,
      panelClass: "border-amber-100 bg-amber-50/80",
      badgeClass: "bg-white text-amber-700",
      nextChecks: warnings.slice(0, 3)
    };
  }
  return {
    badge: "可交付",
    title: "核心配置已经就绪",
    message: "可以先跑一条完整样片验证效果，再进入部署和真实用户测试。",
    panelClass: "border-emerald-100 bg-emerald-50/80",
    badgeClass: "bg-white text-emerald-700",
    nextChecks: [{ id: "demo-run", label: "跑完整样片", status: "pass", message: "建议用 15-30 秒脚本、公开视频素材和默认字幕样式做一次端到端验证。" }]
  };
}

function legacyProductionChecks(capabilities, context = {}) {
  return [
    {
      id: "text_model",
      label: "文案模型",
      status: capabilities.text_model?.configured || context.modelReady ? "pass" : "fail",
      message: capabilities.text_model?.configured ? `服务端文案模型已配置：${capabilities.text_model.model}` : "缺少 OPENAI_API_KEY，服务端文案模型不可用。"
    },
    {
      id: "avatar_model",
      label: "视频生成模型",
      status: capabilities.avatar_render?.configured ? "pass" : "fail",
      message: capabilities.avatar_render?.configured ? `视频生成模型已配置：${capabilities.avatar_render.model}` : "缺少 AVATAR_RENDER_*，数字人口播无法生成。"
    }
  ];
}

function summarizeProductionChecks(checks, backendSummary) {
  const pass = checks.filter((check) => check.status === "pass").length;
  const fail = checks.filter((check) => check.status === "fail").length;
  const warning = checks.filter((check) => check.status === "warning").length;
  const actions = (Array.isArray(backendSummary?.actions) && backendSummary.actions.length ? backendSummary.actions : checks
    .filter((check) => check.status !== "pass")
    .map((check) => check.message)
    .slice(0, 5));
  if (!actions.length) actions.push("核心链路已就绪，可以先做一次完整试生成，再部署到 Cloud Run 或正式环境。");
  if (!actions.some((item) => item.includes("PUBLIC_BASE_URL"))) actions.push("部署后确认 PUBLIC_BASE_URL 指向后端公网 HTTPS 地址，确保第三方视频平台能拉取素材。");
  const ready = fail === 0 && warning === 0;
  const title = backendSummary?.title && !fail && warning === backendSummary.warning ? backendSummary.title : ready ? "可正式上线" : fail > 0 ? "上线前必须处理" : "可内测，需注意";
  return { pass, fail, warning, ready, title, actions };
}

function buildDeploymentChecklistText({ checks, summary, capabilities }) {
  const failures = checks.filter((check) => check.status === "fail");
  const warnings = checks.filter((check) => check.status === "warning");
  const lines = [
    "Marvis Studio 部署缺失清单",
    `状态：${summary.title}`,
    `结果：${summary.pass}/${checks.length} Ready，${summary.fail} 项需配置，${summary.warning} 项注意`,
    "",
    "一、上线前必须处理"
  ];
  if (failures.length) {
    failures.forEach((check, index) => {
      lines.push(`${index + 1}. ${check.label}：${check.message}`);
    });
  } else {
    lines.push("无阻断项。");
  }
  lines.push("", "二、上线前建议处理");
  if (warnings.length) {
    warnings.forEach((check, index) => {
      lines.push(`${index + 1}. ${check.label}：${check.message}`);
    });
  } else {
    lines.push("暂无提醒项。");
  }
  lines.push("", "三、建议动作");
  summary.actions.forEach((action, index) => {
    lines.push(`${index + 1}. ${action}`);
  });
  lines.push("", "四、重点环境变量");
  deploymentEnvHints(capabilities).forEach((item) => lines.push(`- ${item}`));
  return lines.join("\n");
}

function deploymentEnvHints(capabilities) {
  const hints = [
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "OPENAI_TEXT_MODEL",
    "OPENAI_TTS_BASE_URL",
    "OPENAI_TTS_API_KEY",
    "OPENAI_TTS_MODEL",
    "OPENAI_TTS_VOICE",
    "AVATAR_RENDER_PROVIDER",
    "AVATAR_RENDER_ENDPOINT",
    "AVATAR_RENDER_API_KEY",
    "AVATAR_RENDER_MODEL",
    "PUBLIC_BASE_URL",
    "CORS_ORIGIN",
    "STORE_DRIVER",
    "REQUIRE_PRODUCTION_READY"
  ];
  if (capabilities?.deployment?.store_driver === "firestore") hints.push("GOOGLE_CLOUD_PROJECT / Firestore 权限");
  return hints;
}

function checkStatusMeta(status) {
  if (status === "pass") return { label: "Ready", icon: "check_circle", className: "bg-emerald-50 text-emerald-700", badgeClass: "bg-emerald-50 text-emerald-700" };
  if (status === "warning") return { label: "注意", icon: "warning", className: "bg-amber-50 text-amber-700", badgeClass: "bg-amber-50 text-amber-700" };
  return { label: "需配置", icon: "error", className: "bg-red-50 text-error-red", badgeClass: "bg-red-50 text-error-red" };
}

function MiniStat({ label, value, tone = "light" }) {
  return (
    <div className={`rounded-2xl border p-5 ${tone === "dark" ? "border-on-surface bg-on-surface text-on-primary" : "border-border-subtle/70 bg-white text-on-surface"}`}>
      <p className={`text-sm ${tone === "dark" ? "text-on-primary/70" : "text-on-surface-variant"}`}>{label}</p>
      <p className="mt-2 text-3xl font-bold">{value}</p>
    </div>
  );
}

function BillingRow({ record }) {
  const meta = billingTypeMeta(record.type);
  return (
    <div className="flex items-center gap-3 rounded-xl bg-surface-container-low px-4 py-3">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl material-symbols-outlined text-[20px] ${meta.className}`}>{meta.icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold text-on-surface">{meta.label}</p>
          <span className="rounded-full bg-white px-2 py-0.5 text-xs text-on-surface-variant">{formatTime(record.created_at)}</span>
        </div>
        <p className="mt-1 truncate text-sm text-on-surface-variant">{record.description}</p>
      </div>
      <div className="shrink-0 text-right">
        <p className={`text-base font-bold ${meta.amountClass}`}>{meta.sign}{record.credits}</p>
        <p className="mt-1 text-xs text-on-surface-variant">余 {record.balance_after} / 冻 {record.locked_after}</p>
      </div>
    </div>
  );
}

function billingTypeMeta(type) {
  if (type === "commit") return { label: "正式扣除", icon: "check_circle", sign: "-", className: "bg-surface-card text-on-surface", amountClass: "text-on-surface" };
  if (type === "release") return { label: "失败退回", icon: "undo", sign: "+", className: "bg-emerald-50 text-emerald-700", amountClass: "text-emerald-700" };
  return { label: "额度冻结", icon: "lock", sign: "", className: "bg-amber-50 text-amber-700", amountClass: "text-amber-700" };
}

function formatTime(value) {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(value));
  } catch {
    return value;
  }
}
