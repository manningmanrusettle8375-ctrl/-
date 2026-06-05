import { navItems } from "../lib/constants.js";

export function MobileNavigation({ currentView, isOpen, onClose, onNavigate }) {
  const active = navItems.find((item) => item.id === currentView) || navItems[0];

  const navigate = (id) => {
    onNavigate(id);
    onClose?.();
  };

  return (
    <>
      {isOpen && (
        <div className="fixed inset-0 z-[90] md:hidden">
          <button className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" type="button" aria-label="关闭导航" onClick={onClose} />
          <aside className="absolute left-3 right-3 top-3 rounded-3xl border border-border-subtle bg-surface-card p-4 shadow-menu select-menu-enter">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-on-surface text-on-primary">
                  <span className="material-symbols-outlined text-[23px]">{active.icon}</span>
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-on-surface-variant">Marvis Studio</p>
                  <p className="truncate text-lg font-bold">{active.title}</p>
                </div>
              </div>
              <button className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant" type="button" onClick={onClose} aria-label="关闭导航">
                <span className="material-symbols-outlined text-[21px]">close</span>
              </button>
            </div>
            <nav className="mt-4 grid gap-2">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  className={`flex h-12 items-center gap-3 rounded-2xl px-4 text-left text-base font-semibold transition-all ${currentView === item.id ? "bg-on-surface text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"}`}
                  type="button"
                  onClick={() => navigate(item.id)}
                >
                  <span className="material-symbols-outlined text-[22px]">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </nav>
          </aside>
        </div>
      )}

      <nav className="fixed bottom-3 left-3 right-3 z-[70] grid grid-cols-5 gap-1 rounded-3xl border border-border-subtle/80 bg-surface-card/95 p-1.5 shadow-menu backdrop-blur-xl md:hidden">
        {navItems.map((item) => (
          <button
            key={item.id}
            className={`flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-semibold transition-all ${currentView === item.id ? "bg-on-surface text-on-primary" : "text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"}`}
            type="button"
            onClick={() => navigate(item.id)}
            aria-label={item.label}
          >
            <span className="material-symbols-outlined text-[22px]">{item.icon}</span>
            <span className="max-w-full truncate">{item.label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
