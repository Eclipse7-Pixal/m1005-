import { RefObject } from 'react';
import { ImposedSheet, PAPER_SPECS, PrintSettings } from '../lib/PrintOptions';
import { LoadedDocument } from '../lib/RasterJob';

interface PreviewStageProps {
  doc: LoadedDocument | null;
  settings: PrintSettings;
  sheets: ImposedSheet[];
  activeSheetIndex: number;
  onChangeSheetIndex: (idx: number) => void;
  previewUrl: string | null;
  previewLoading: boolean;
  monochromePreview: boolean;
  onToggleMonochrome: (val: boolean) => void;
  zoom: number;
  onChangeZoom: (z: number) => void;
  currentSourcePage: number;
  onChangeCurrentSourcePage: (p: number) => void;
  estimatedXqxBytes: number;
  busy: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onLoadFile: (file: File) => void;
  onLoadTestPage: () => void;
  records: string;
  lastXqx: Uint8Array | null;
  onDownloadXqx: () => void;
  onExportLog: () => void;
  onClearLog: () => void;
  onRunSelfTest: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PreviewStage({
  doc,
  settings,
  sheets,
  activeSheetIndex,
  onChangeSheetIndex,
  previewUrl,
  previewLoading,
  monochromePreview,
  onToggleMonochrome,
  zoom,
  onChangeZoom,
  currentSourcePage,
  onChangeCurrentSourcePage,
  estimatedXqxBytes,
  busy,
  fileInputRef,
  onLoadFile,
  onLoadTestPage,
  records,
  lastXqx,
  onDownloadXqx,
  onExportLog,
  onClearLog,
  onRunSelfTest,
}: PreviewStageProps) {
  const spec = PAPER_SPECS[settings.paperSize];
  const activeSheet = sheets[activeSheetIndex] ?? null;
  const totalPhysicalSheets = sheets.length * settings.copies;

  const impositionBadge =
    settings.sizingMode === 'booklet'
      ? `Booklet • ${settings.bookletBinding === 'left' ? 'Left Bind' : 'Right Bind'}`
      : settings.sizingMode === 'multiple'
      ? `${settings.pagesPerSheet}-up Sheet`
      : settings.sizingMode === 'actual'
      ? 'Actual Size 100%'
      : settings.sizingMode === 'shrink'
      ? 'Shrink Oversized'
      : 'Fit Printable';

  return (
    <div className="flex flex-col gap-4">
      {/* Main Interactive Sheet Preview Card */}
      <section className="rounded-2xl border border-[rgba(0,240,255,0.18)] bg-[rgba(17,20,29,0.85)] p-4 shadow-[0_14px_44px_rgba(0,0,0,0.7)] backdrop-blur-xl">
        {/* Document Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-wide text-white uppercase">
                Sheet Preview Studio
              </h2>
              {doc && (
                <span className="rounded-md border border-[#00F0FF]/30 bg-[#00F0FF]/10 px-2 py-0.5 text-[11px] font-medium text-[#00F0FF]">
                  {impositionBadge}
                </span>
              )}
              {settings.reversePages && doc && (
                <span className="rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                  Reversed
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-400">
              {doc
                ? `${doc.name} • ${doc.pageCount} source page${doc.pageCount > 1 ? 's' : ''}`
                : 'Load a PDF or JPG/PNG image to inspect 600 DPI sheet imposition'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onLoadTestPage}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-white/30 hover:bg-white/10 disabled:opacity-45"
            >
              4-Page Test PDF
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-3 py-1.5 text-xs font-semibold text-[#00F0FF] transition hover:bg-[#00F0FF]/20 disabled:opacity-45"
            >
              Open PDF / Image
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp,image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onLoadFile(f);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {/* Preview Toolbar: Zoom, Halftone Toggle, Source Page Picker */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#090B10] p-1">
            <button
              type="button"
              onClick={() => onToggleMonochrome(true)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                monochromePreview
                  ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Laser Halftone
            </button>
            <button
              type="button"
              onClick={() => onToggleMonochrome(false)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                !monochromePreview
                  ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Grayscale Ref
            </button>
          </div>

          {doc && settings.pageSelection === 'current' && (
            <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#090B10] px-2 py-1">
              <span className="text-[11px] text-slate-400">Source Page:</span>
              <button
                type="button"
                disabled={currentSourcePage <= 0}
                onClick={() => onChangeCurrentSourcePage(Math.max(0, currentSourcePage - 1))}
                className="rounded px-1.5 text-slate-300 hover:bg-white/10 disabled:opacity-35"
              >
                -
              </button>
              <span className="font-mono text-[11px] text-[#00F0FF]">
                {currentSourcePage + 1}/{doc.pageCount}
              </span>
              <button
                type="button"
                disabled={currentSourcePage >= doc.pageCount - 1}
                onClick={() =>
                  onChangeCurrentSourcePage(Math.min(doc.pageCount - 1, currentSourcePage + 1))
                }
                className="rounded px-1.5 text-slate-300 hover:bg-white/10 disabled:opacity-35"
              >
                +
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#090B10] p-1 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => onChangeZoom(Math.max(60, zoom - 20))}
              className="rounded px-2 py-0.5 text-slate-300 hover:bg-white/10"
              title="Zoom Out"
            >
              -
            </button>
            <button
              type="button"
              onClick={() => onChangeZoom(100)}
              className="px-1.5 text-slate-200 hover:text-[#00F0FF]"
              title="Reset Zoom"
            >
              {zoom}%
            </button>
            <button
              type="button"
              onClick={() => onChangeZoom(Math.min(180, zoom + 20))}
              className="rounded px-2 py-0.5 text-slate-300 hover:bg-white/10"
              title="Zoom In"
            >
              +
            </button>
          </div>
        </div>

        {/* Sheet Canvas Viewport */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f && !busy) onLoadFile(f);
          }}
          className="relative mt-3 flex h-[430px] w-full items-center justify-center overflow-auto rounded-xl border border-white/10 bg-[#06070B] p-4"
        >
          {previewUrl && activeSheet ? (
            <div
              className="relative flex items-center justify-center transition-transform duration-150"
              style={{
                height: `${Math.round(375 * (zoom / 100))}px`,
                maxWidth: zoom <= 100 ? '100%' : 'none',
              }}
            >
              <img
                src={previewUrl}
                alt={`Sheet ${activeSheet.sheetNumber} preview`}
                className="h-full w-auto rounded-xs bg-white object-contain shadow-[0_12px_36px_rgba(0,0,0,0.95)]"
              />
              {/* Printable 5mm laser margin guide */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-[2.4%] border border-dashed border-[#00F0FF]/40"
              />
              {/* Booklet fold guide */}
              {settings.sizingMode === 'booklet' && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-[2%] left-1/2 -translate-x-1/2 border-l border-dashed border-amber-400/70"
                >
                  <span className="absolute top-1.5 -translate-x-1/2 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-mono text-amber-300 whitespace-nowrap">
                    FOLD
                  </span>
                </div>
              )}
              {previewLoading && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[1px]">
                  <span className="rounded-md border border-[#00F0FF]/40 bg-[#090B10]/90 px-3 py-1 text-[11px] font-mono text-[#00F0FF]">
                    Rendering Sheet...
                  </span>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[rgba(0,240,255,0.25)] bg-[#090B10]/70 px-8 py-12 text-center transition hover:border-[#00F0FF]/60 hover:bg-[#0D111A]"
            >
              <span className="text-sm font-medium text-slate-200">
                Drop PDF or Image here, or click to select
              </span>
              <span className="text-xs text-slate-400">
                Supports multi-page PDFs, JPG, PNG • 100% local on-device rendering
              </span>
              <span className="mt-1 rounded border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-[#00F0FF]">
                {spec.label} ({spec.dimensionsLabel}) • {spec.width}×{spec.height} px @ 600 DPI
              </span>
            </button>
          )}
        </div>

        {/* Sheet Navigation & Live Payload Telemetry Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#090B10] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!doc || activeSheetIndex <= 0 || busy}
              onClick={() => onChangeSheetIndex(Math.max(0, activeSheetIndex - 1))}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300 transition hover:border-white/25 disabled:opacity-35"
            >
              Prev
            </button>
            <div className="px-1 text-center">
              <p className="font-mono text-xs font-medium text-white">
                {activeSheet
                  ? `Sheet ${activeSheetIndex + 1} of ${sheets.length}`
                  : 'No Sheets'}
              </p>
              {activeSheet && (
                <p className="text-[10px] text-slate-400">{activeSheet.sideLabel}</p>
              )}
            </div>
            <button
              type="button"
              disabled={!doc || activeSheetIndex >= sheets.length - 1 || busy}
              onClick={() =>
                onChangeSheetIndex(Math.min(sheets.length - 1, activeSheetIndex + 1))
              }
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300 transition hover:border-white/25 disabled:opacity-35"
            >
              Next
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            <span className="text-slate-400">
              {activeSheet?.landscape
                ? `${spec.label} Landscape (90° Portrait Feed)`
                : `${spec.label} Portrait`}
            </span>
            <span className="text-slate-300">
              {doc ? `${totalPhysicalSheets} sheet${totalPhysicalSheets === 1 ? '' : 's'}` : '--'}
            </span>
            <span className="rounded border border-[#00F0FF]/25 bg-[#00F0FF]/10 px-2 py-0.5 text-[#00F0FF]">
              {doc && estimatedXqxBytes > 0
                ? `Est. XQX ~${formatBytes(estimatedXqxBytes)}`
                : 'Est. XQX --'}
            </span>
          </div>
        </div>
      </section>

      {/* USB & XQX Telemetry Console */}
      <section className="rounded-2xl border border-[rgba(0,240,255,0.18)] bg-[rgba(17,20,29,0.85)] p-4 shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
              USB & XQX Telemetry Log
            </h3>
            <span className="font-mono text-[10px] text-slate-500">03f0:3b17</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {lastXqx && (
              <button
                type="button"
                onClick={onDownloadXqx}
                className="rounded-md border border-[#00F0FF]/35 bg-[#00F0FF]/10 px-2.5 py-1 text-[11px] font-medium text-[#00F0FF] hover:bg-[#00F0FF]/20"
              >
                Download .xqx
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={onRunSelfTest}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-white/25 disabled:opacity-40"
            >
              Self-Test
            </button>
            <button
              type="button"
              onClick={onExportLog}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-white/25"
            >
              Export Log
            </button>
            <button
              type="button"
              onClick={onClearLog}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-400 hover:border-white/25 hover:text-slate-200"
            >
              Clear
            </button>
          </div>
        </div>

        <pre className="mt-2.5 max-h-40 overflow-y-auto rounded-xl border border-white/8 bg-[#06070B] p-3 font-mono text-[11px] leading-relaxed text-slate-400 whitespace-pre-wrap break-words select-text">
          {records}
        </pre>
      </section>
    </div>
  );
}
