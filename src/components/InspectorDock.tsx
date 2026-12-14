import { useState } from 'react';
import {
  BookletBinding,
  BookletSubset,
  DitherMode,
  DuplexMode,
  MultipleOrder,
  OrientationMode,
  PAPER_SPECS,
  PageSelectionMode,
  PaperSizeId,
  PrintSettings,
  SizingMode,
  TRAY_SOURCE_CODES,
  TraySource,
} from '../lib/PrintOptions';
import { LoadedDocument } from '../lib/RasterJob';

interface InspectorDockProps {
  doc: LoadedDocument | null;
  settings: PrintSettings;
  onUpdateSettings: (patch: Partial<PrintSettings>) => void;
  copiesText: string;
  onChangeCopiesText: (v: string) => void;
  selectedPages: number[];
  sheetCount: number;
  selectionError: string | null;
  busy: boolean;
  progressPercent: number | null;
  bytesTransferred: number;
  stageText: string;
  isConnected: boolean;
  onPrint: () => void;
  onCancel: () => void;
  onLoadTestPage: () => void;
  onExportLog: () => void;
  onResetDefaults: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function InspectorDock({
  doc,
  settings,
  onUpdateSettings,
  copiesText,
  onChangeCopiesText,
  selectedPages,
  sheetCount,
  selectionError,
  busy,
  progressPercent,
  bytesTransferred,
  stageText,
  isConnected,
  onPrint,
  onCancel,
  onLoadTestPage,
  onExportLog,
  onResetDefaults,
}: InspectorDockProps) {
  const [openSections, setOpenSections] = useState({
    pages: true,
    sizing: true,
    paper: true,
    halftone: false,
  });

  const toggle = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const pagesSummary =
    settings.pageSelection === 'all'
      ? `All${settings.reversePages ? ' • Rev' : ''}`
      : settings.pageSelection === 'current'
      ? 'Current'
      : settings.pageSelection === 'odd'
      ? `Odd${settings.reversePages ? ' • Rev' : ''}`
      : settings.pageSelection === 'even'
      ? `Even${settings.reversePages ? ' • Rev' : ''}`
      : `Custom${settings.reversePages ? ' • Rev' : ''}`;

  const sizingSummary =
    settings.sizingMode === 'multiple'
      ? `${settings.pagesPerSheet}-up`
      : settings.sizingMode === 'booklet'
      ? `Booklet (${settings.bookletBinding})`
      : settings.sizingMode === 'shrink'
      ? 'Shrink'
      : settings.sizingMode === 'actual'
      ? 'Actual'
      : 'Fit';

  const paperSummary = `${settings.paperSize} • ${
    settings.duplexMode === 'manual_duplex' ? '2-Sided' : '1-Sided'
  } • ${TRAY_SOURCE_CODES[settings.traySource].shortLabel}`;

  const halftoneSummary = `${
    settings.ditherMode === 'floyd'
      ? 'Floyd-Steinberg'
      : settings.ditherMode === 'bayer'
      ? 'Bayer 4×4'
      : 'Threshold'
  } (${settings.contrastThreshold})`;

  return (
    <aside className="flex flex-col gap-3 rounded-2xl border border-[rgba(0,240,255,0.18)] bg-[rgba(17,20,29,0.85)] p-4 shadow-[0_14px_44px_rgba(0,0,0,0.7)] backdrop-blur-xl lg:sticky lg:top-4">
      <div className="flex items-center justify-between border-b border-white/8 pb-2.5">
        <h2 className="text-sm font-semibold tracking-wide text-white uppercase">
          Print Settings
        </h2>
        <span className="font-mono text-[11px] text-[#00F0FF]">
          {doc ? `${sheetCount} sheet${sheetCount === 1 ? '' : 's'} × ${copiesText || '1'}` : 'Ready'}
        </span>
      </div>

      {/* SECTION 1: PAGES TO PRINT */}
      <div className="rounded-xl border border-white/8 bg-[#090B10]/90">
        <button
          type="button"
          onClick={() => toggle('pages')}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left"
        >
          <span className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
            Pages to Print
          </span>
          <span className="flex items-center gap-2 text-[11px] font-mono text-[#00F0FF]">
            {pagesSummary}
            <span className="text-slate-500">{openSections.pages ? '▾' : '▸'}</span>
          </span>
        </button>

        {openSections.pages && (
          <div className="space-y-2.5 border-t border-white/8 px-3.5 py-3">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Pages' },
                  { id: 'current', label: 'Current' },
                  { id: 'odd', label: 'Odd Only' },
                  { id: 'even', label: 'Even Only' },
                  { id: 'custom', label: 'Custom' },
                ] as Array<{ id: PageSelectionMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={busy}
                  onClick={() => onUpdateSettings({ pageSelection: opt.id })}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                    settings.pageSelection === opt.id
                      ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                      : 'border-white/8 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {settings.pageSelection === 'custom' && (
              <div>
                <input
                  type="text"
                  disabled={busy}
                  maxLength={128}
                  placeholder="e.g. 1-3, 5, 8-10"
                  value={settings.customRange}
                  onChange={(e) => onUpdateSettings({ customRange: e.target.value })}
                  className="w-full rounded-lg border border-white/12 bg-[#050507] px-3 py-2 font-mono text-xs text-white placeholder-slate-500 outline-none focus:border-[#00F0FF]/60"
                />
              </div>
            )}

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2">
              <div>
                <span className="block text-xs font-medium text-slate-200">Reverse Pages</span>
                <span className="block text-[10px] text-slate-500">
                  Ideal for M1005 face-up output stack
                </span>
              </div>
              <input
                type="checkbox"
                disabled={busy}
                checked={settings.reversePages}
                onChange={(e) => onUpdateSettings({ reversePages: e.target.checked })}
                className="h-4 w-4 accent-[#00F0FF]"
              />
            </label>

            {doc && !selectionError && (
              <p className="font-mono text-[11px] text-slate-400">
                Order: [{selectedPages.slice(0, 8).map((p) => p + 1).join(', ')}
                {selectedPages.length > 8 ? `, ... +${selectedPages.length - 8}` : ''}]
              </p>
            )}
            {doc && selectionError && (
              <p className="text-xs font-medium text-amber-400">{selectionError}</p>
            )}
          </div>
        )}
      </div>

      {/* SECTION 2: PAGE SIZING & HANDLING (ACROBAT-STYLE) */}
      <div className="rounded-xl border border-white/8 bg-[#090B10]/90">
        <button
          type="button"
          onClick={() => toggle('sizing')}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left"
        >
          <span className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
            Page Sizing & Handling
          </span>
          <span className="flex items-center gap-2 text-[11px] font-mono text-[#00F0FF]">
            {sizingSummary}
            <span className="text-slate-500">{openSections.sizing ? '▾' : '▸'}</span>
          </span>
        </button>

        {openSections.sizing && (
          <div className="space-y-3 border-t border-white/8 px-3.5 py-3">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'fit', label: 'Fit' },
                  { id: 'actual', label: 'Actual Size' },
                  { id: 'shrink', label: 'Shrink Oversized' },
                  { id: 'multiple', label: 'Multiple' },
                  { id: 'booklet', label: 'Booklet' },
                ] as Array<{ id: SizingMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={busy}
                  onClick={() => onUpdateSettings({ sizingMode: m.id })}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                    settings.sizingMode === m.id
                      ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                      : 'border-white/8 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {settings.sizingMode === 'multiple' && (
              <div className="space-y-2.5 rounded-lg border border-white/8 bg-[#050507]/80 p-2.5">
                <div>
                  <span className="mb-1 block text-[11px] text-slate-400">Pages per Sheet</span>
                  <div className="grid grid-cols-4 gap-1">
                    {([1, 2, 4, 6] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={busy}
                        onClick={() => onUpdateSettings({ pagesPerSheet: n })}
                        className={`rounded border py-1 font-mono text-xs transition ${
                          settings.pagesPerSheet === n
                            ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'border-white/10 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1 block text-[11px] text-slate-400">Page Order</span>
                  <select
                    disabled={busy}
                    value={settings.multipleOrder}
                    onChange={(e) =>
                      onUpdateSettings({ multipleOrder: e.target.value as MultipleOrder })
                    }
                    className="w-full rounded-lg border border-white/12 bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-[#00F0FF]/50"
                  >
                    <option value="horizontal">Horizontal (Left to Right)</option>
                    <option value="horizontal_reverse">Horizontal Reversed (Right to Left)</option>
                    <option value="vertical">Vertical (Top to Bottom)</option>
                    <option value="vertical_reverse">Vertical Reversed</option>
                  </select>
                </div>

                <label className="flex cursor-pointer items-center justify-between text-xs text-slate-300">
                  <span>Print Page Borders</span>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={settings.printPageBorder}
                    onChange={(e) => onUpdateSettings({ printPageBorder: e.target.checked })}
                    className="h-4 w-4 accent-[#00F0FF]"
                  />
                </label>
              </div>
            )}

            {settings.sizingMode === 'booklet' && (
              <div className="space-y-2.5 rounded-lg border border-[#00F0FF]/20 bg-[#050507]/80 p-2.5">
                <div>
                  <span className="mb-1 block text-[11px] text-slate-400">Booklet Subset</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'both', label: 'Both Sides' },
                        { id: 'front', label: 'Front Only' },
                        { id: 'back', label: 'Back Only' },
                      ] as Array<{ id: BookletSubset; label: string }>
                    ).map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        disabled={busy}
                        onClick={() => onUpdateSettings({ bookletSubset: sub.id })}
                        className={`rounded border py-1 text-[11px] transition ${
                          settings.bookletSubset === sub.id
                            ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'border-white/10 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1 block text-[11px] text-slate-400">Binding Edge</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(['left', 'right'] as BookletBinding[]).map((bind) => (
                      <button
                        key={bind}
                        type="button"
                        disabled={busy}
                        onClick={() => onUpdateSettings({ bookletBinding: bind })}
                        className={`rounded border py-1 text-[11px] capitalize transition ${
                          settings.bookletBinding === bind
                            ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'border-white/10 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {bind} Binding
                      </button>
                    ))}
                  </div>
                </div>

                <p className="text-[10px] leading-relaxed text-slate-400">
                  Automatic 4-up signature imposition arranges pages so folded sheets read in
                  sequential order.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 3: ORIENTATION, PAPER, TRAY & DUPLEX */}
      <div className="rounded-xl border border-white/8 bg-[#090B10]/90">
        <button
          type="button"
          onClick={() => toggle('paper')}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left"
        >
          <span className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
            Orientation, Paper & Tray
          </span>
          <span className="flex items-center gap-2 text-[11px] font-mono text-[#00F0FF]">
            {paperSummary}
            <span className="text-slate-500">{openSections.paper ? '▾' : '▸'}</span>
          </span>
        </button>

        {openSections.paper && (
          <div className="space-y-3 border-t border-white/8 px-3.5 py-3">
            {/* Orientation */}
            <div>
              <span className="mb-1 block text-[11px] text-slate-400">Orientation</span>
              <div className="grid grid-cols-3 gap-1">
                {(['auto', 'portrait', 'landscape'] as OrientationMode[]).map((ori) => (
                  <button
                    key={ori}
                    type="button"
                    disabled={busy}
                    onClick={() => onUpdateSettings({ orientation: ori })}
                    className={`rounded-lg border py-1.5 text-[11px] capitalize transition ${
                      settings.orientation === ori
                        ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                        : 'border-white/8 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {ori}
                  </button>
                ))}
              </div>
            </div>

            {/* Paper Size & Copies */}
            <div className="flex gap-2.5">
              <div className="flex-[2]">
                <span className="mb-1 block text-[11px] text-slate-400">Paper Size</span>
                <div className="grid grid-cols-2 gap-1">
                  {(['A4', 'Letter'] as PaperSizeId[]).map((size) => (
                    <button
                      key={size}
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateSettings({ paperSize: size })}
                      className={`rounded-lg border py-1.5 text-xs font-medium transition ${
                        settings.paperSize === size
                          ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                          : 'border-white/8 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {PAPER_SPECS[size].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1">
                <span className="mb-1 block text-[11px] text-slate-400">Copies</span>
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={busy}
                  maxLength={1}
                  value={copiesText}
                  onChange={(e) => onChangeCopiesText(e.target.value.replace(/\D/g, '').slice(0, 1))}
                  className="w-full rounded-lg border border-white/12 bg-[#050507] py-1.5 text-center font-mono text-xs text-white outline-none focus:border-[#00F0FF]/60"
                />
              </div>
            </div>

            {/* Tray / Source */}
            <div>
              <span className="mb-1 block text-[11px] text-slate-400">Paper Source / Tray</span>
              <select
                disabled={busy}
                value={settings.traySource}
                onChange={(e) =>
                  onUpdateSettings({ traySource: e.target.value as TraySource })
                }
                className="w-full rounded-lg border border-white/12 bg-[#050507] px-2.5 py-2 text-xs text-slate-200 outline-none focus:border-[#00F0FF]/50"
              >
                <option value="auto">Auto Select (XQX Code 7)</option>
                <option value="tray1">Main Cassette — Tray 1 (XQX Code 1)</option>
                <option value="manual">Priority / Manual Feed Slot (XQX Code 4)</option>
              </select>
            </div>

            {/* Duplex */}
            <div>
              <span className="mb-1 block text-[11px] text-slate-400">Two-Sided Printing</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'simplex', label: 'One Side (Simplex)' },
                    { id: 'manual_duplex', label: 'Both Sides (Manual)' },
                  ] as Array<{ id: DuplexMode; label: string }>
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    disabled={busy}
                    onClick={() => onUpdateSettings({ duplexMode: d.id })}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                      settings.duplexMode === d.id
                        ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                        : 'border-white/8 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <p className="rounded-lg border border-white/6 bg-white/[0.02] px-2.5 py-2 text-[10px] leading-relaxed text-slate-400">
              Hardware Note: HP LaserJet M1005 MFP uses its main 150-sheet cassette and priority
              feed slot. Two-sided & booklet duplex jobs pause for manual sheet flipping.
            </p>
          </div>
        )}
      </div>

      {/* SECTION 4: HALFTONE & LASER QUALITY */}
      <div className="rounded-xl border border-white/8 bg-[#090B10]/90">
        <button
          type="button"
          onClick={() => toggle('halftone')}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left"
        >
          <span className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
            Halftone & Contrast
          </span>
          <span className="flex items-center gap-2 text-[11px] font-mono text-[#00F0FF]">
            {halftoneSummary}
            <span className="text-slate-500">{openSections.halftone ? '▾' : '▸'}</span>
          </span>
        </button>

        {openSections.halftone && (
          <div className="space-y-3 border-t border-white/8 px-3.5 py-3">
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'bayer', label: 'Bayer 4×4' },
                  { id: 'floyd', label: 'Floyd-Steinberg' },
                  { id: 'threshold', label: 'Threshold' },
                ] as Array<{ id: DitherMode; label: string }>
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  disabled={busy}
                  onClick={() => onUpdateSettings({ ditherMode: d.id })}
                  className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-medium transition ${
                    settings.ditherMode === d.id
                      ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                      : 'border-white/8 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Contrast / Threshold</span>
                <span className="font-mono text-[#00F0FF]">{settings.contrastThreshold}</span>
              </div>
              <input
                type="range"
                min={48}
                max={208}
                step={4}
                disabled={busy}
                value={settings.contrastThreshold}
                onChange={(e) =>
                  onUpdateSettings({ contrastThreshold: Number(e.target.value) })
                }
                className="mt-1.5 h-1.5 w-full cursor-pointer accent-[#00F0FF]"
              />
            </div>
          </div>
        )}
      </div>

      {/* PRIMARY ACTION & PROGRESS */}
      <div className="pt-1">
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy || !doc}
            onClick={onPrint}
            className="flex-1 rounded-xl bg-[#00F0FF] px-4 py-3.5 text-sm font-bold tracking-wider text-[#050507] uppercase shadow-[0_0_28px_rgba(0,240,255,0.35)] transition hover:bg-[#3BF4FF] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none"
          >
            {isConnected ? 'PRINT VIA USB OTG' : 'CONNECT & PRINT VIA USB'}
          </button>
          {busy && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-3.5 text-xs font-semibold text-red-300 transition hover:bg-red-500/25"
            >
              Cancel
            </button>
          )}
        </div>

        {/* Real-time progress bar & byte telemetry */}
        <div className="mt-3">
          {busy && (
            <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              {progressPercent !== null ? (
                <div
                  className="h-full bg-[#00F0FF] transition-all duration-150"
                  style={{ width: `${progressPercent}%` }}
                />
              ) : (
                <div className="h-full w-2/5 rounded-full bg-[#00F0FF] animate-scan" />
              )}
            </div>
          )}
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium text-[#00F0FF]">{stageText}</span>
            {bytesTransferred > 0 && (
              <span className="shrink-0 font-mono text-[11px] text-slate-400">
                {formatBytes(bytesTransferred)}
              </span>
            )}
          </div>
        </div>

        {/* Quick Actions Footer */}
        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/8 pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={onLoadTestPage}
            className="rounded-lg border border-white/10 bg-white/[0.03] py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-white/25 hover:text-white disabled:opacity-40"
          >
            Test Page
          </button>
          <button
            type="button"
            onClick={onExportLog}
            className="rounded-lg border border-white/10 bg-white/[0.03] py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-white/25 hover:text-white"
          >
            Export Log
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onResetDefaults}
            className="rounded-lg border border-white/10 bg-white/[0.03] py-1.5 text-[11px] font-medium text-slate-400 transition hover:border-white/25 hover:text-slate-200 disabled:opacity-40"
          >
            Reset Defaults
          </button>
        </div>
      </div>
    </aside>
  );
}
