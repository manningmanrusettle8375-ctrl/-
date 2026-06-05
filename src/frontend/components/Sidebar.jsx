import { navItems } from "../lib/constants.js";

export function Sidebar({ currentView, onNavigate, modelConfig }) {
  const isConnected = modelConfig.usesServerConfig || Boolean(modelConfig.baseUrl && modelConfig.apiKey && modelConfig.textModel);
  return (
    <aside className="hidden md:flex h-screen w-[260px] flex-col shrink-0 border-r border-border-subtle/60 sidebar-surface">
      <div className="px-5 pt-6 pb-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-on-surface text-on-primary flex items-center justify-center shrink-0 shadow-soft">
            <span className="material-symbols-outlined text-[25px]">auto_awesome</span>
          </div>
          <div className="min-w-0">
            <h2 className="text-2xl font-bold leading-tight">Marvis</h2>
            <p className="mt-1 text-sm text-on-surface-variant">电商口播中台</p>
          </div>
        </div>
      </div>

      <div className="px-4 py-3">
        <p className="px-2 text-xs font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Workspace</p>
        <nav className="mt-3 flex flex-col gap-2">
          {navItems.map((item) => (
            <button key={item.id} className={`group flex h-12 items-center gap-3 px-4 rounded-xl text-base font-medium transition-all text-left ${currentView === item.id ? "bg-white text-on-surface shadow-soft ring-1 ring-border-subtle/70" : "text-on-surface-variant hover:bg-white/70 hover:text-on-surface"}`} onClick={() => onNavigate(item.id)} type="button">
              <span className={`material-symbols-outlined text-[23px] ${currentView === item.id ? "text-on-surface" : "text-on-surface-variant"}`}>{item.icon}</span>
              <span className="truncate">{item.label}</span>
              {currentView === item.id && <span className="ml-auto h-2 w-2 rounded-full bg-primary" />}
            </button>
          ))}
        </nav>
      </div>

      <div className="mt-auto p-5">
        <div className="rounded-2xl border border-border-subtle/70 bg-white/76 p-4 shadow-soft">
          <div className="flex items-center gap-3">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${isConnected ? "bg-emerald-50 text-emerald-700" : "bg-surface-container-low text-on-surface-variant"}`}>
              <span className="material-symbols-outlined text-[21px]">{isConnected ? "cloud_done" : "cloud_off"}</span>
            </span>
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-on-surface">{modelConfig.label}{isConnected ? " 文案已连接" : " 待配置"}</p>
              <p className="mt-1 truncate text-sm text-on-surface-variant">{modelConfig.usesServerConfig ? "服务端环境变量" : isConnected ? `${modelConfig.textModel} · 视频/TTS 看控制台` : "填写 Base URL 和 API Key"}</p>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
