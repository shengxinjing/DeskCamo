import {
  DEFAULT_BOSS_CODE_LINES,
  DEFAULT_BOSS_SHEET_ROWS,
  type BossSheetRow,
} from '../core/bossKey';
import type { SkinMode } from '../types';

export interface BossScreenOverlayProps {
  active: boolean;
  skin: SkinMode;
  customBossCode: string;
  customBossSheet: string;
  onResume: () => void;
}

function parseCustomSheetRows(raw: string): string[][] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) =>
      line.includes('\t') ? line.split('\t') : line.split(',').map((c) => c.trim()),
    );
}

function toGridRows(rows: readonly BossSheetRow[]): string[][] {
  return rows.map((r) => [
    r.id,
    r.module,
    r.owner,
    r.target,
    r.actual,
    r.status,
    r.notes,
  ]);
}

export function BossScreenOverlay({
  active,
  skin,
  customBossCode,
  customBossSheet,
  onResume,
}: BossScreenOverlayProps) {
  if (!active) {
    return null;
  }

  if (skin === 'ide') {
    const codeLines = customBossCode.trim()
      ? customBossCode.replace(/\r\n/g, '\n').split('\n')
      : DEFAULT_BOSS_CODE_LINES;

    return (
      <div
        role="dialog"
        aria-label="Workspace Boss Screen"
        className="fixed inset-0 z-[2147483647] flex flex-col bg-[#1e1e1e] text-[#d4d4d4] pointer-events-auto dc-mono"
      >
        <div className="flex h-[38px] shrink-0 items-center justify-between border-b border-[#2d2d2d] bg-[#252526] px-[12px] text-[12px]">
          <div className="flex items-center gap-[8px]">
            <span className="border-t-2 border-[#007acc] bg-[#1e1e1e] px-[10px] py-[6px] text-[#ffffff]">
              boundedTtlCache.ts
            </span>
            <span className="px-[8px] py-[6px] text-[#858585]">
              cache.spec.ts
            </span>
          </div>
          <button
            type="button"
            onClick={onResume}
            className="rounded border border-[#3c3c3c] bg-[#2d2d2d] px-[8px] py-[3px] text-[11px] text-[#cccccc] hover:bg-[#3c3c3c]"
          >
            Resume (Alt+V)
          </button>
        </div>

        <div className="flex flex-1 min-h-0 overflow-hidden">
          <div className="w-[210px] shrink-0 border-r border-[#2d2d2d] bg-[#252526] p-[10px] text-[11px] text-[#cccccc]">
            <div className="mb-[8px] text-[10px] font-semibold tracking-wider text-[#858585]">
              EXPLORER
            </div>
            <div className="space-y-[4px]">
              <div className="text-[#cccccc]">core-runtime</div>
              <div className="pl-[12px] text-[#9cdcfe]">src/utils</div>
              <div className="rounded bg-[#37373d] pl-[22px] py-[2px] text-[#ffffff]">
                boundedTtlCache.ts
              </div>
              <div className="pl-[22px] py-[2px] text-[#9ca3af]">
                ringBuffer.ts
              </div>
              <div className="pl-[22px] py-[2px] text-[#9ca3af]">
                mutexQueue.ts
              </div>
              <div className="pl-[12px] text-[#9cdcfe]">tests</div>
              <div className="pl-[22px] py-[2px] text-[#9ca3af]">
                cache.spec.ts
              </div>
            </div>
          </div>

          <div className="flex flex-1 flex-col min-w-0">
            <div className="flex-1 overflow-y-auto px-[14px] py-[12px] text-[12.5px] leading-[1.6] dc-scroll-dark">
              {codeLines.map((line, index) => (
                <div key={index} className="flex hover:bg-[#2a2d2e]">
                  <span className="w-[38px] shrink-0 select-none pr-[12px] text-right text-[#858585]">
                    {index + 1}
                  </span>
                  <span className="whitespace-pre-wrap break-all text-[#d4d4d4]">
                    {line || ' '}
                  </span>
                </div>
              ))}
            </div>

            <div className="h-[140px] shrink-0 border-t border-[#3c3c3c] bg-[#181818] px-[14px] py-[8px] text-[11.5px] overflow-y-auto dc-scroll-dark">
              <div className="mb-[6px] flex items-center gap-[16px] text-[11px] text-[#858585]">
                <span className="border-b border-[#007acc] pb-[2px] text-[#ffffff]">
                  TERMINAL
                </span>
                <span>PROBLEMS (0)</span>
                <span>OUTPUT</span>
              </div>
              <div className="text-[#9ca3af]">$ pnpm test -- cache.spec.ts</div>
              <div className="mt-[2px] text-[#4ec9b0]">
                PASS tests/cache.spec.ts (14 tests) 28ms
              </div>
              <div className="text-[#6a9955]">
                [14:08:22 INFO] All invariants verified. Heap delta: +0.2 MB.
              </div>
            </div>
          </div>
        </div>

        <div className="flex h-[24px] shrink-0 items-center justify-between bg-[#007acc] px-[10px] text-[11px] text-[#ffffff]">
          <div className="flex items-center gap-[12px]">
            <span>main*</span>
            <span>TypeScript 5.7</span>
            <span>0 errors, 0 warnings</span>
          </div>
          <span>Alt+V / Esc x2 to resume</span>
        </div>
      </div>
    );
  }

  const customRows = customBossSheet.trim()
    ? parseCustomSheetRows(customBossSheet)
    : [];
  const hasCustom = customRows.length > 0;
  const headers = hasCustom
    ? customRows[0] ?? []
    : ['ID', 'Module', 'Owner', 'Target', 'Actual', 'Status', 'Notes'];
  const bodyRows = hasCustom
    ? customRows.slice(1)
    : toGridRows(DEFAULT_BOSS_SHEET_ROWS);

  return (
    <div
      role="dialog"
      aria-label="Metrics Sheet Boss Screen"
      className="fixed inset-0 z-[2147483647] flex flex-col bg-[#ffffff] text-[#0f172a] pointer-events-auto"
    >
      <div className="flex h-[40px] shrink-0 items-center justify-between border-b border-[#e2e8f0] bg-[#f8fafc] px-[14px]">
        <div className="flex items-center gap-[10px]">
          <span className="inline-flex h-[20px] w-[20px] items-center justify-center rounded bg-[#16a34a] text-[11px] font-bold text-white">
            S
          </span>
          <span className="text-[13px] font-semibold">Q4-Metrics-Sheet</span>
          <span className="rounded bg-[#dcfce7] px-[6px] py-[1px] text-[10px] font-medium text-[#15803d]">
            Saved locally
          </span>
        </div>
        <button
          type="button"
          onClick={onResume}
          className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[10px] py-[4px] text-[11px] text-[#334155] hover:bg-[#f1f5f9]"
        >
          Resume (Alt+V)
        </button>
      </div>

      <div className="flex h-[30px] shrink-0 items-center border-b border-[#e2e8f0] bg-[#ffffff] px-[12px] text-[12px] text-[#475569]">
        <span className="w-[46px] border-r border-[#e2e8f0] pr-[8px] font-mono text-[11px]">
          A1
        </span>
        <span className="px-[8px] font-serif italic text-[#64748b]">fx</span>
        <span className="truncate font-mono text-[11.5px]">
          =AVERAGE(D2:E7)
        </span>
      </div>

      <div className="flex-1 overflow-auto dc-scroll-light">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead className="sticky top-0 bg-[#f1f5f9] text-[#475569]">
            <tr>
              <th className="w-[40px] border-b border-r border-[#cbd5e1] px-[8px] py-[6px] text-center font-medium">
                #
              </th>
              {headers.map((col, idx) => (
                <th
                  key={idx}
                  className="border-b border-r border-[#cbd5e1] px-[10px] py-[6px] font-semibold"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bodyRows.map((row, rowIdx) => (
              <tr
                key={rowIdx}
                className={rowIdx % 2 === 0 ? 'bg-[#ffffff]' : 'bg-[#f8fafc]'}
              >
                <td className="border-b border-r border-[#e2e8f0] bg-[#f8fafc] px-[8px] py-[7px] text-center font-mono text-[11px] text-[#64748b]">
                  {rowIdx + 1}
                </td>
                {headers.map((_, colIdx) => (
                  <td
                    key={colIdx}
                    className="border-b border-r border-[#e2e8f0] px-[10px] py-[7px] text-[#1e293b]"
                  >
                    {row[colIdx] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex h-[28px] shrink-0 items-center justify-between border-t border-[#cbd5e1] bg-[#f1f5f9] px-[12px] text-[11px] text-[#475569]">
        <div className="flex items-center gap-[8px]">
          <span className="rounded-t border border-b-0 border-[#cbd5e1] bg-[#ffffff] px-[10px] py-[3px] font-semibold text-[#15803d]">
            Q4 Summary
          </span>
          <span className="px-[8px] py-[3px] text-[#64748b]">
            Latency Breakdown
          </span>
          <span className="px-[8px] py-[3px] text-[#64748b]">
            Release Checklist
          </span>
        </div>
        <span>Alt+V / Esc x2 to resume</span>
      </div>
    </div>
  );
}
