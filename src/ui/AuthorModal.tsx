import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import douyinQrDataUrl from '../assets/author-douyin-qr.webp?inline';
import {
  AUTHOR_PROFILE,
  type AuthorCardLocale,
  type AuthorCardPreset,
  type AuthorProfileLink,
} from '../config/brand';

export const BUNDLED_DOUYIN_QR_DATA_URL: string = douyinQrDataUrl;

export type { AuthorCardLocale, AuthorCardPreset };

export interface AuthorModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Project-specific subtitle shown under the author title */
  subtitle?: string;
  /** Short badge text on the top-left emblem (e.g. "大圣", "DS", or project monogram) */
  badgeText?: string;
  /** Optional custom emblem element (overrides badgeText) */
  badgeNode?: ReactNode;
  /** Platform selection preset: defaults to 'all' (all 5 links + Douyin QR) */
  preset?: AuthorCardPreset;
  /** UI language: defaults to 'zh' */
  locale?: AuthorCardLocale;
  /** Path to Douyin QR image inside the extension or web root */
  qrImageSrc?: string;
  /** Compact layout for narrow surfaces like the 340px extension popup */
  compact?: boolean;
}

interface LinkVisualStyle {
  cardClass: string;
  titleClass: string;
  badgeClass: string;
  badgeStyle?: CSSProperties;
  iconClass: string;
}

const LINK_STYLES: Record<AuthorProfileLink['id'], LinkVisualStyle> = {
  xiaohongshu: {
    cardClass:
      'border-rose-400/35 bg-gradient-to-br from-rose-600/25 via-red-700/20 to-slate-900/60 hover:border-rose-300/70 hover:from-rose-600/35 hover:via-red-600/30',
    titleClass: 'text-rose-100',
    badgeClass: 'bg-rose-500/85 text-white',
    iconClass: 'text-rose-200/80',
  },
  bilibili: {
    cardClass:
      'border-sky-400/35 bg-gradient-to-br from-pink-500/20 via-sky-500/20 to-slate-900/60 hover:border-sky-300/70 hover:from-pink-500/30 hover:via-sky-500/30',
    titleClass: 'text-sky-100',
    badgeClass: 'bg-sky-400 text-slate-950',
    badgeStyle: {
      backgroundImage: 'linear-gradient(135deg, #f472b6, #38bdf8)',
    },
    iconClass: 'text-sky-200/80',
  },
  github: {
    cardClass:
      'border-indigo-400/35 bg-gradient-to-br from-slate-700/35 via-indigo-900/25 to-slate-900/70 hover:border-indigo-300/70 hover:from-slate-700/45 hover:via-indigo-800/35',
    titleClass: 'text-slate-100',
    badgeClass: 'bg-slate-200 text-slate-950',
    iconClass: 'text-slate-300/80',
  },
  x: {
    cardClass:
      'border-zinc-400/35 bg-gradient-to-br from-zinc-700/30 via-slate-800/35 to-slate-950/75 hover:border-zinc-200/70 hover:from-zinc-700/45 hover:via-slate-800/45',
    titleClass: 'text-zinc-100',
    badgeClass: 'bg-zinc-950 text-white ring-1 ring-white/25',
    iconClass: 'text-zinc-300/80',
  },
  youtube: {
    cardClass:
      'border-red-400/35 bg-gradient-to-br from-red-600/25 via-amber-700/15 to-slate-900/65 hover:border-red-300/70 hover:from-red-600/35 hover:via-amber-600/25',
    titleClass: 'text-red-100',
    badgeClass: 'bg-red-600 text-white',
    iconClass: 'text-red-200/80',
  },
};

export function resolveExtensionAsset(path: string): string {
  const normalized = path.replace(/^\/+/, '');
  if (
    typeof chrome !== 'undefined' &&
    typeof chrome.runtime?.getURL === 'function'
  ) {
    return chrome.runtime.getURL(normalized);
  }
  return `/${normalized}`;
}

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function ExternalLinkIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  );
}

function ZoomInIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
      <path d="M11 8v6" />
      <path d="M8 11h6" />
    </svg>
  );
}

function CopyIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export function AuthorModal({
  isOpen,
  onClose,
  subtitle,
  badgeText,
  badgeNode,
  preset = 'all',
  locale = 'zh',
  qrImageSrc,
  compact = false,
}: AuthorModalProps) {
  const [copied, setCopied] = useState(false);
  const [qrZoomed, setQrZoomed] = useState(false);
  const [qrExpanded, setQrExpanded] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const isZh = locale === 'zh';
  const titleText = isZh
    ? `关于作者 · ${AUTHOR_PROFILE.nameZh}`
    : `About Author · ${AUTHOR_PROFILE.displayEn}`;
  const resolvedSubtitle =
    subtitle ??
    (isZh
      ? 'DeskCamo · 100% 免费开源 · 零接口纯本地'
      : 'DeskCamo · 100% Free & Open Source · Zero-API Local Only');
  const resolvedBadge =
    badgeText ??
    (isZh ? AUTHOR_PROFILE.defaultBadgeZh : AUTHOR_PROFILE.defaultBadgeEn);
  const resolvedQrSrc = qrImageSrc ?? BUNDLED_DOUYIN_QR_DATA_URL;

  const visibleLinks = AUTHOR_PROFILE.links.filter((item) =>
    (item.regions as readonly AuthorCardPreset[]).includes(preset),
  );
  const showDouyin = preset === 'all' || preset === 'cn';

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (qrZoomed) {
        setQrZoomed(false);
      } else {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [isOpen, onClose, qrZoomed]);

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
      setQrZoomed(false);
      setQrExpanded(false);
    }
    return () => {
      if (copyTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopyDouyin = async () => {
    const handle = AUTHOR_PROFILE.douyinHandle;
    let didCopy = false;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(handle);
        didCopy = true;
      }
    } catch {
      // Fallback to hidden textarea copy below in restricted contexts
    }

    if (!didCopy && typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = handle;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        didCopy = document.execCommand('copy');
      } catch {
        didCopy = false;
      } finally {
        document.body.removeChild(textarea);
      }
    }

    if (!didCopy) {
      return;
    }

    setCopied(true);
    if (copyTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(copyTimerRef.current);
    }
    if (typeof window !== 'undefined') {
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titleText}
        onClick={onClose}
        onPointerDown={(e) => e.stopPropagation()}
        className={`fixed inset-0 z-[2147483645] flex items-center justify-center bg-slate-950/75 backdrop-blur-md pointer-events-auto ${
          compact ? 'p-2.5' : 'p-4'
        }`}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className={`relative overflow-y-auto border border-white/15 bg-slate-950/95 text-white shadow-2xl backdrop-blur-xl dc-scroll-dark ${
            compact
              ? 'max-h-[calc(100vh-20px)] w-full rounded-2xl p-3.5'
              : 'max-h-[90vh] w-full max-w-md rounded-3xl p-5'
          }`}
        >
          {/* Header */}
          <div
            className={`flex items-start justify-between gap-3 border-b border-white/10 ${
              compact ? 'pb-3' : 'pb-4'
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              {badgeNode ?? (
                <div
                  style={{
                    backgroundImage:
                      'linear-gradient(135deg, #b91c1c, #7f1d1d)',
                  }}
                  className={`flex shrink-0 items-center justify-center bg-red-800 font-serif font-bold text-amber-200 shadow-lg ring-1 ring-amber-300/45 ${
                    compact
                      ? 'h-9 w-9 rounded-xl text-xs'
                      : 'h-11 w-11 rounded-2xl text-sm'
                  }`}
                >
                  {resolvedBadge}
                </div>
              )}
              <div className="min-w-0">
                <h2
                  className={`truncate font-bold text-slate-50 ${
                    compact ? 'text-sm' : 'text-base'
                  }`}
                >
                  {titleText}
                </h2>
                <p
                  className={`mt-0.5 truncate text-slate-300 ${
                    compact ? 'text-[11px]' : 'text-xs'
                  }`}
                >
                  {resolvedSubtitle}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={isZh ? '关闭作者弹窗' : 'Close author modal'}
              className="shrink-0 rounded-xl border border-white/10 bg-white/5 p-1.5 text-slate-300 transition hover:bg-white/15 hover:text-white cursor-pointer"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>

          {/* External Social Links */}
          <div
            className={
              compact
                ? 'mt-3 grid grid-cols-2 gap-2'
                : 'mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2'
            }
          >
            {visibleLinks.map((item, idx) => {
              const style = LINK_STYLES[item.id];
              const spanFull =
                visibleLinks.length % 2 === 1 && idx === visibleLinks.length - 1;
              return (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`group flex items-center justify-between gap-2 border no-underline transition ${style.cardClass} ${
                    compact
                      ? 'rounded-xl px-2.5 py-2'
                      : 'rounded-2xl px-3.5 py-3'
                  } ${spanFull ? (compact ? 'col-span-2' : 'sm:col-span-2') : ''}`}
                >
                  <div
                    className={`flex min-w-0 items-center gap-2 font-bold ${style.titleClass} ${
                      compact ? 'text-xs' : 'text-sm'
                    }`}
                  >
                    <span
                      style={style.badgeStyle}
                      className={`inline-flex shrink-0 items-center justify-center rounded-md font-extrabold ${style.badgeClass} ${
                        compact
                          ? 'h-4 w-4 text-[9px]'
                          : 'h-5 w-5 text-[10px]'
                      }`}
                    >
                      {item.badge}
                    </span>
                    <span className="truncate">
                      {isZh ? item.labelZh : item.labelEn}
                    </span>
                  </div>
                  <ExternalLinkIcon
                    className={`shrink-0 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white ${style.iconClass} ${
                      compact ? 'h-3.5 w-3.5' : 'h-4 w-4'
                    }`}
                  />
                </a>
              );
            })}
          </div>

          {/* Douyin QR Card */}
          {showDouyin && (
            <div
              className={`rounded-2xl border border-white/15 bg-white/[0.04] ${
                compact ? 'mt-3 p-2.5' : 'mt-4 p-4'
              }`}
            >
              {!compact ? (
                <>
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-100">
                      {isZh ? '抖音扫码关注' : 'Douyin (Scan QR)'}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                      <ZoomInIcon className="h-3 w-3" />
                      {isZh ? '点击二维码放大' : 'Click to enlarge'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setQrZoomed(true)}
                    className="group mx-auto flex w-fit justify-center overflow-hidden rounded-2xl border border-white/15 bg-slate-900/75 p-2 shadow-inner transition hover:border-amber-300/60 cursor-pointer"
                    title={
                      isZh ? '点击放大查看抖音二维码' : 'Click to enlarge Douyin QR'
                    }
                  >
                    <img
                      src={resolvedQrSrc}
                      alt="抖音扫码关注 · 花果山大圣 (itdasheng)"
                      className="block h-[240px] w-[161px] rounded-xl object-contain transition duration-200 group-hover:scale-[1.02]"
                    />
                  </button>
                </>
              ) : (
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-[11px] font-bold text-slate-100">
                    {isZh ? '抖音关注' : 'Douyin'}
                  </div>
                  <button
                    type="button"
                    onClick={() => setQrExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-medium text-slate-300 transition hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <ZoomInIcon className="h-3 w-3" />
                    <span>
                      {qrExpanded
                        ? isZh
                          ? '收起二维码'
                          : 'Hide QR'
                        : isZh
                          ? '展开抖音二维码'
                          : 'Show Douyin QR'}
                    </span>
                  </button>
                </div>
              )}

              {compact && qrExpanded && (
                <div className="mb-2.5 flex flex-col items-center">
                  <button
                    type="button"
                    onClick={() => setQrZoomed(true)}
                    className="group mx-auto flex w-fit justify-center overflow-hidden rounded-xl border border-white/15 bg-slate-900/75 p-1.5 shadow-inner transition hover:border-amber-300/60 cursor-pointer"
                    title={
                      isZh ? '点击放大查看抖音二维码' : 'Click to enlarge Douyin QR'
                    }
                  >
                    <img
                      src={resolvedQrSrc}
                      alt="抖音扫码关注 · 花果山大圣 (itdasheng)"
                      className="block h-[190px] w-[127px] rounded-lg object-contain transition duration-200 group-hover:scale-[1.02]"
                    />
                  </button>
                  <span className="mt-1 text-[10px] text-slate-400">
                    {isZh ? '点击二维码放大' : 'Click to enlarge'}
                  </span>
                </div>
              )}

              <div
                className={`flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2 ${
                  compact ? '' : 'mt-3'
                }`}
              >
                <div
                  className={`text-slate-200 ${compact ? 'text-[11px]' : 'text-xs'}`}
                >
                  {isZh ? '抖音号：' : 'Douyin ID: '}
                  <span className="font-mono font-bold text-amber-200">
                    {AUTHOR_PROFILE.douyinHandle}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyDouyin()}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 cursor-pointer ${
                    copied
                      ? 'border-emerald-300/70 bg-emerald-500/25 text-emerald-100'
                      : 'border-amber-300/45 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30'
                  }`}
                >
                  {copied ? (
                    <>
                      <CheckIcon className="h-3.5 w-3.5" />
                      <span>{isZh ? '已复制' : 'Copied'}</span>
                    </>
                  ) : (
                    <>
                      <CopyIcon className="h-3.5 w-3.5" />
                      <span>{isZh ? '复制抖音号' : 'Copy ID'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Built-in Lightbox for Douyin QR Zoom */}
      {qrZoomed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="抖音二维码大图"
          onClick={() => setQrZoomed(false)}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-[2147483646] flex items-center justify-center bg-slate-950/90 p-6 backdrop-blur-lg pointer-events-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="relative max-w-sm"
          >
            <button
              type="button"
              onClick={() => setQrZoomed(false)}
              aria-label={isZh ? '关闭放大预览' : 'Close preview'}
              className="absolute -right-2 -top-2 rounded-full border border-white/20 bg-slate-900/90 p-1.5 text-slate-200 shadow-lg hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
            <img
              src={resolvedQrSrc}
              alt="抖音扫码关注 · 花果山大圣 (itdasheng)"
              className="max-h-[82vh] w-auto rounded-2xl border border-white/15 shadow-2xl"
            />
          </div>
        </div>
      )}
    </>
  );
}
