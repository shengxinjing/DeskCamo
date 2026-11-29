import { BRAND_CONFIG } from '../config/brand';
import type { SkinMode } from '../types';

export interface FollowPopoverProps {
  open: boolean;
  skin: SkinMode;
  onClose: () => void;
}

export function FollowPopover({ open, skin, onClose }: FollowPopoverProps) {
  if (!open) {
    return null;
  }

  const isDark = skin === 'ide';

  return (
    <div
      role="dialog"
      aria-label={BRAND_CONFIG.followBarLabelZh}
      className={`fixed bottom-[34px] right-[12px] z-[2147483645] w-[280px] rounded-[6px] border p-[12px] shadow-xl pointer-events-auto ${
        isDark
          ? 'bg-[#252526] border-[#3c3c3c] text-[#d4d4d4]'
          : 'bg-[#ffffff] border-[#cbd5e1] text-[#0f172a]'
      }`}
    >
      <div className="flex items-start justify-between gap-[8px]">
        <div>
          <div className="text-[12px] font-semibold">
            {BRAND_CONFIG.zhName} · {BRAND_CONFIG.name} v{BRAND_CONFIG.version}
          </div>
          <div
            className={`mt-[2px] text-[11px] ${
              isDark ? 'text-[#9cdcfe]' : 'text-[#475569]'
            }`}
          >
            {BRAND_CONFIG.taglineZh}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`rounded px-[6px] py-[2px] text-[11px] ${
            isDark
              ? 'text-[#9ca3af] hover:bg-[#3c3c3c] hover:text-[#ffffff]'
              : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
          }`}
          aria-label="Close"
        >
          x
        </button>
      </div>

      <div className="mt-[10px] space-y-[6px]">
        {BRAND_CONFIG.links.map((item) => (
          <a
            key={item.id}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className={`flex items-center justify-between rounded-[4px] border px-[8px] py-[6px] text-[11px] no-underline transition-colors ${
              isDark
                ? 'border-[#3c3c3c] bg-[#1e1e1e] text-[#d4d4d4] hover:border-[#007acc] hover:text-[#ffffff]'
                : 'border-[#e2e8f0] bg-[#f8fafc] text-[#1e293b] hover:border-[#16a34a] hover:bg-[#f0fdf4]'
            }`}
          >
            <span>{item.label}</span>
            <span className="opacity-60">-&gt;</span>
          </a>
        ))}
      </div>

      <div
        className={`mt-[8px] text-[10px] ${
          isDark ? 'text-[#858585]' : 'text-[#64748b]'
        }`}
      >
        {BRAND_CONFIG.taglineEn}
      </div>
    </div>
  );
}
