export function Toast({ toast }) {
  if (!toast) return null;
  return (
    <div className="fixed left-1/2 top-4 z-[10050] w-fit max-w-[min(320px,calc(100vw-32px))] -translate-x-1/2 toast-enter">
      <div className={`flex min-h-10 items-center justify-center gap-2 rounded-full border bg-surface-card/96 px-4 py-2 text-sm font-semibold shadow-soft backdrop-blur-xl ${toast.type === "error" ? "border-error-red/20 text-error-red" : toast.type === "success" ? "border-emerald-200 text-emerald-700" : "border-border-subtle text-on-surface"}`}>
        <span className="material-symbols-outlined shrink-0 text-[17px]">{toast.type === "error" ? "error" : toast.type === "success" ? "check_circle" : "info"}</span>
        <span className="min-w-0 truncate text-center">{toast.message}</span>
      </div>
    </div>
  );
}
