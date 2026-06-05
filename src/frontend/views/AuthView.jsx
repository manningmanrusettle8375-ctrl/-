import { useState } from "react";
import { loginUser, registerUser } from "../lib/api.js";

export function AuthView({ appConfig, onAuthenticated, onDemoAccess, showToast }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isRegister = mode === "register";
  const passwordStrongEnough = password.length >= 8;
  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email.trim());
  const canSubmit = emailLooksValid && passwordStrongEnough && !isSubmitting;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!emailLooksValid) {
      showToast?.("请输入有效邮箱。", "error");
      return;
    }
    if (!passwordStrongEnough) {
      showToast?.("密码至少需要 8 位。", "error");
      return;
    }
    setIsSubmitting(true);
    try {
      const session = isRegister
        ? await registerUser({ apiBaseUrl: appConfig.apiBaseUrl, email, password, displayName })
        : await loginUser({ apiBaseUrl: appConfig.apiBaseUrl, email, password });
      onAuthenticated(session);
      showToast(isRegister ? "注册成功，已进入工作台。" : "登录成功，欢迎回来。", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "登录失败，请稍后重试。", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#f3f4ef] px-4 py-5 text-on-surface md:px-6 md:py-7">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_13%_18%,rgba(255,255,255,0.95),transparent_24%),radial-gradient(circle_at_84%_12%,rgba(202,218,205,0.46),transparent_27%),linear-gradient(145deg,#f7f7f1_0%,#ebece6_52%,#f9faf7_100%)]" />
      <div className="relative mx-auto grid min-h-[calc(100vh-3.5rem)] w-full max-w-[1240px] items-center gap-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(400px,0.72fr)]">
        <section className="relative order-2 min-h-[360px] overflow-hidden rounded-[2.25rem] bg-[#202124] text-on-primary shadow-menu lg:order-1 lg:min-h-[580px]">
          <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.18),rgba(255,255,255,0.03)_38%,rgba(84,154,119,0.18)_100%)]" />
          <div className="absolute -right-20 top-12 h-64 w-64 rounded-full border border-white/10" />
          <div className="absolute bottom-[-7rem] left-[-5rem] h-80 w-80 rounded-full border border-white/10" />
          <div className="relative flex min-h-[360px] flex-col justify-between p-6 md:p-8 lg:min-h-[580px] lg:p-10">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-on-surface shadow-sm">
                  <span className="material-symbols-outlined text-[27px]">auto_awesome</span>
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/58">Marvis Studio</p>
                  <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">AI 电商口播工作台</h1>
                </div>
              </div>
              <span className="hidden rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/70 md:inline-flex">
                Demo Ready
              </span>
            </div>

            <div className="max-w-[720px] py-8 lg:py-14">
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-white/56">Script · Voice · Lip-sync</p>
              <h2 className="mt-4 max-w-[690px] text-3xl font-bold leading-[1.08] tracking-tight text-white md:text-4xl lg:mt-5 lg:text-6xl">
                从一条想法，到一支可复盘的电商口播视频。
              </h2>
              <p className="mt-5 max-w-[620px] text-base leading-7 text-white/70 lg:mt-6 lg:text-lg lg:leading-8">
                登录后，脚本版本、素材收藏、模型配置、生成任务和成片记录会绑定到你的账号。跑 demo 时不丢素材，交付时也能追踪每一步。
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <AuthFeature icon="draw" title="脚本可追溯" text="洗稿、生成、版本都能找回" />
              <AuthFeature icon="video_library" title="素材收藏库" text="音频和视频长期保留" />
              <AuthFeature icon="query_stats" title="任务可诊断" text="失败原因用人话说明" />
            </div>
          </div>
        </section>

        <section className="order-1 mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-[460px] flex-col justify-center px-1 md:px-2 lg:order-2 lg:min-h-0">
          <div className="mb-9 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-on-surface-variant">{isRegister ? "Create Account" : "Sign In"}</p>
              <h2 className="mt-3 text-4xl font-bold tracking-tight md:text-[2.65rem]">{isRegister ? "创建账号" : "欢迎回来"}</h2>
              <p className="mt-3 text-base leading-7 text-on-surface-variant">
                {isRegister ? "注册后获得测试额度，直接开始跑首条口播视频。" : "继续你的素材、脚本和成片任务。"}
              </p>
            </div>
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/76 text-on-surface shadow-sm">
              <span className="material-symbols-outlined text-[24px]">{isRegister ? "person_add" : "login"}</span>
            </span>
          </div>

          <form onSubmit={handleSubmit}>
            {isRegister && (
              <AuthField icon="badge" label="昵称" value={displayName} onChange={setDisplayName} placeholder="例如：Marvis 用户" autoComplete="name" />
            )}
            <AuthField icon="alternate_email" label="邮箱" value={email} onChange={setEmail} placeholder="you@example.com" type="email" autoComplete="email" error={email && !emailLooksValid ? "邮箱格式不正确" : ""} />
            <AuthField icon="lock" label="密码" value={password} onChange={setPassword} placeholder="至少 8 位" type={showPassword ? "text" : "password"} autoComplete={isRegister ? "new-password" : "current-password"} error={password && !passwordStrongEnough ? "至少 8 位" : ""} trailing={(
              <button className="shrink-0 rounded-xl px-2.5 py-1.5 text-sm font-semibold text-on-surface-variant transition-colors hover:bg-white/80 hover:text-on-surface" type="button" onClick={() => setShowPassword((current) => !current)}>
                {showPassword ? "隐藏" : "显示"}
              </button>
            )} />

            <div className="mt-1 rounded-[1.4rem] bg-white/54 px-4 py-3.5 text-sm leading-6 text-on-surface-variant">
              <div className="flex items-start gap-2.5">
                <span className="material-symbols-outlined mt-0.5 text-[18px]">shield_lock</span>
                <p>账号只用于隔离素材、历史任务和额度；模型密钥保存在当前浏览器或服务端环境变量中。</p>
              </div>
            </div>

            <button
              className="mt-5 flex h-[58px] w-full items-center justify-center gap-2 rounded-[1.35rem] bg-[#202124] px-5 text-base font-semibold text-on-primary shadow-sm transition-all hover:-translate-y-0.5 hover:bg-primary disabled:translate-y-0 disabled:cursor-not-allowed disabled:bg-surface-container-high disabled:text-on-surface-variant"
              disabled={!canSubmit}
              type="submit"
            >
              <span className={`material-symbols-outlined text-[20px] ${isSubmitting ? "animate-spin" : ""}`}>{isSubmitting ? "sync" : isRegister ? "person_add" : "login"}</span>
              {isSubmitting ? "处理中..." : isRegister ? "注册并进入" : "登录工作台"}
            </button>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button
                className="h-12 rounded-[1.15rem] bg-white/54 text-sm font-semibold text-on-surface-variant transition-all hover:bg-white hover:text-on-surface"
                type="button"
                onClick={() => setMode(isRegister ? "login" : "register")}
              >
                {isRegister ? "已有账号？去登录" : "创建新账号"}
              </button>

              {onDemoAccess && (
                <button
                  className="h-12 rounded-[1.15rem] bg-white/54 text-sm font-semibold text-on-surface-variant transition-all hover:bg-white hover:text-on-surface"
                  type="button"
                  onClick={onDemoAccess}
                >
                  先体验演示
                </button>
              )}
            </div>
          </form>

          <div className="mt-7 grid grid-cols-3 gap-2">
            <AuthMetric value="15s" label="默认口播" />
            <AuthMetric value="SSE" label="进度推送" />
            <AuthMetric value="Ready" label="素材归档" />
          </div>
        </section>
      </div>
    </main>
  );
}

function AuthField({ icon, label, value, onChange, placeholder, type = "text", autoComplete, error = "", trailing = null }) {
  return (
    <label className="mb-5 block">
      <span className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-on-surface-variant">{label}</span>
        {error && <span className="text-xs font-semibold text-error-red">{error}</span>}
      </span>
      <span className={`mt-2 flex h-[58px] items-center gap-3 rounded-[1.35rem] bg-white/62 px-4 shadow-sm transition-all focus-within:bg-white ${error ? "ring-1 ring-error-red" : "focus-within:shadow-md"}`}>
        <span className="material-symbols-outlined text-[20px] text-on-surface-variant">{icon}</span>
        <input
          className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 text-base font-semibold text-on-surface shadow-none outline-none placeholder:font-medium placeholder:text-text-placeholder focus:border-transparent focus:outline-none focus:ring-0"
          autoComplete={autoComplete}
          type={type}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          required
        />
        {trailing}
      </span>
    </label>
  );
}

function AuthFeature({ icon, title, text }) {
  return (
    <div className="rounded-[1.35rem] bg-white/10 p-4 text-white ring-1 ring-white/10 backdrop-blur">
      <span className="material-symbols-outlined text-[24px] text-white/86">{icon}</span>
      <p className="mt-2 text-base font-semibold">{title}</p>
      <p className="mt-1 text-sm leading-5 text-white/60">{text}</p>
    </div>
  );
}

function AuthMetric({ value, label }) {
  return (
    <div className="rounded-[1.25rem] bg-white/54 p-3 text-center shadow-sm">
      <p className="text-base font-bold text-on-surface">{value}</p>
      <p className="mt-0.5 text-xs font-semibold text-on-surface-variant">{label}</p>
    </div>
  );
}
