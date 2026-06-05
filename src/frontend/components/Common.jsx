import { useEffect, useMemo, useRef, useState } from "react";

export function FieldSelect({ label, value, options, onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef(null);
  const normalizedOptions = useMemo(() => options.map(normalizeOption), [options]);
  const selected = normalizedOptions.find((option) => option.value === value || option.label === value) || normalizedOptions[0];

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleSelect = (nextValue) => {
    onChange(nextValue);
    setIsOpen(false);
  };

  return (
    <div className="relative block rounded-2xl border border-border-subtle/70 bg-white p-3.5 shadow-[0_1px_8px_rgba(15,23,42,0.04)]" ref={wrapperRef}>
      <span className="block text-sm font-semibold uppercase tracking-[0.08em] text-on-surface-variant mb-2.5">{label}</span>
      <button
        aria-expanded={isOpen}
        className={`w-full min-h-[82px] rounded-xl border px-4 py-3.5 text-left transition-all flex items-center gap-3 ${isOpen ? "border-primary bg-white shadow-bloom ring-2 ring-primary/10" : "border-transparent bg-surface-container-low hover:bg-white hover:border-border-subtle"}`}
        onClick={() => setIsOpen((current) => !current)}
        type="button"
      >
        <span className="h-11 w-11 shrink-0 rounded-xl bg-white border border-border-subtle/70 flex items-center justify-center text-primary material-symbols-outlined text-[22px]">{selected.icon}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-[17px] font-semibold text-on-surface truncate">{selected.label}</span>
            {selected.badge && <span className="shrink-0 rounded-full bg-surface-container-high text-on-surface-variant px-2.5 py-0.5 text-xs font-medium">{selected.badge}</span>}
          </span>
          <span className="mt-1.5 block text-[15px] leading-6 text-on-surface-variant line-clamp-2">{selected.description}</span>
        </span>
        <span className={`shrink-0 text-on-surface-variant material-symbols-outlined transition-transform ${isOpen ? "rotate-180" : ""}`}>expand_more</span>
      </button>
      {isOpen && (
        <div className="absolute z-30 left-0 right-0 top-[calc(100%+8px)] rounded-2xl border border-border-subtle bg-surface-card shadow-menu p-2.5 select-menu-enter max-h-[420px] overflow-y-auto custom-scrollbar">
          {normalizedOptions.map((option) => {
            const isSelected = option.value === selected.value;
            return (
              <button
                className={`w-full rounded-xl px-4 py-4 text-left flex items-start gap-3.5 transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/15 ${isSelected ? "border-border-subtle bg-surface-container-low text-on-surface" : "border-transparent text-on-surface hover:bg-surface-container-low"}`}
                key={option.value}
                onClick={() => handleSelect(option.value)}
                type="button"
              >
                <span className={`mt-0.5 h-11 w-11 shrink-0 rounded-xl flex items-center justify-center material-symbols-outlined text-[22px] ${isSelected ? "bg-surface-card text-primary" : "bg-surface-container-low text-primary"}`}>{option.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-[17px] font-semibold leading-6">{option.label}</span>
                    {option.badge && <span className="rounded-full px-2.5 py-0.5 text-xs font-medium bg-surface-container-high text-on-surface-variant">{option.badge}</span>}
                  </span>
                  <span className="mt-1.5 block text-[15px] leading-6 text-on-surface-variant">{option.description}</span>
                </span>
                {isSelected && <span className="material-symbols-outlined text-[18px] mt-1 text-primary">check_circle</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function normalizeOption(option) {
  if (typeof option === "string") {
    return {
      value: option,
      label: option,
      badge: "",
      icon: "tune",
      description: "使用通用策略处理该选项。"
    };
  }
  return {
    value: option.value,
    label: option.label,
    badge: option.badge || "",
    icon: option.icon || "tune",
    description: option.description || ""
  };
}

export function SkeletonResult() {
  return (
    <div className="space-y-5 w-full" aria-label="正在生成结果">
      <div className="h-5 rounded-full skeleton-line w-3/4" />
      <div className="h-5 rounded-full skeleton-line w-full" />
      <div className="h-5 rounded-full skeleton-line w-11/12" />
      <div className="h-5 rounded-full skeleton-line w-5/6" />
      <div className="h-5 rounded-full skeleton-line w-2/3" />
    </div>
  );
}

export function ViewShell({ eyebrow, title, description, children }) {
  return (
    <div className="max-w-[1120px] mx-auto w-full view-panel pb-12">
      <section className="mb-6 rounded-lg border border-border-subtle/70 bg-surface-card px-5 py-5 shadow-soft md:px-6">
        <p className="text-xs font-semibold tracking-[0.08em] text-on-surface-variant uppercase">{eyebrow}</p>
        <h2 className="mt-2 text-[28px] leading-[1.2] font-bold text-on-surface tracking-tight md:text-[34px]">{title}</h2>
        <p className="mt-3 max-w-[680px] text-base leading-[1.7] text-on-surface-variant">{description}</p>
      </section>
      <div className="grid gap-5">{children}</div>
    </div>
  );
}
