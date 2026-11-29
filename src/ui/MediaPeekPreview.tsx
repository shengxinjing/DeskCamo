import type { MediaPeekInfo, SkinMode } from '../types';

export interface MediaPeekPreviewProps {
  shiftHeld: boolean;
  media: MediaPeekInfo | null;
  skin: SkinMode;
}

export function MediaPeekPreview({
  shiftHeld,
  media,
  skin,
}: MediaPeekPreviewProps) {
  if (!shiftHeld || !media || !media.url) {
    return null;
  }

  const isDark = skin === 'ide';

  return (
    <div
      className={`fixed bottom-[34px] right-[16px] z-[2147483646] w-[160px] overflow-hidden rounded-[6px] border p-[6px] shadow-2xl pointer-events-none ${
        isDark
          ? 'bg-[#252526] border-[#3c3c3c] text-[#cccccc]'
          : 'bg-[#ffffff] border-[#cbd5e1] text-[#334155]'
      }`}
    >
      <div className="relative overflow-hidden rounded-[4px] bg-[#111827]">
        <img
          src={media.url}
          alt={media.alt ?? 'Media peek'}
          style={{ filter: 'grayscale(85%) contrast(0.92)' }}
          className="block max-h-[140px] w-full object-cover"
        />
        {media.type === 'video' ? (
          <span className="absolute right-[4px] top-[4px] rounded bg-black/70 px-[4px] py-[1px] text-[9px] text-white">
            VIDEO (MUTED)
          </span>
        ) : null}
      </div>
      <div className="mt-[4px] truncate text-[10px] opacity-80">
        {media.label ?? 'Shift held - release to hide'}
      </div>
    </div>
  );
}
