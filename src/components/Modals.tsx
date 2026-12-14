import { ImposedSheet, PAPER_SPECS, PrintSettings, TRAY_SOURCE_CODES } from '../lib/PrintOptions';

interface ConfirmDialogProps {
  sheetsCount: number;
  copies: number;
  settings: PrintSettings;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmPrintModal({
  sheetsCount,
  copies,
  settings,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const spec = PAPER_SPECS[settings.paperSize];
  const tray = TRAY_SOURCE_CODES[settings.traySource];
  const totalSheets = sheetsCount * copies;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-sm rounded-2xl border border-white/20 bg-[#0F1116] p-6 shadow-2xl">
        <h3 className="text-base font-bold text-white">Send Print Job to M1005?</h3>
        <div className="mt-3 space-y-1.5 rounded-xl border border-white/8 bg-[#08090D] p-3 text-xs text-slate-300">
          <p>
            <span className="text-slate-400">Output:</span>{' '}
            <strong className="text-white">
              {sheetsCount} sheet(s) × {copies} cop{copies === 1 ? 'y' : 'ies'} = {totalSheets}{' '}
              physical sheet(s)
            </strong>
          </p>
          <p>
            <span className="text-slate-400">Paper & Tray:</span> {spec.label} ({tray.label})
          </p>
          <p>
            <span className="text-slate-400">Duplex:</span>{' '}
            {settings.sizingMode === 'booklet'
              ? `Booklet (${settings.bookletSubset}, ${settings.bookletBinding} bind)`
              : settings.duplexMode === 'manual_duplex'
              ? 'Manual Duplex (Pass 1 then flip)'
              : 'One-Sided (Simplex)'}
          </p>
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Verify the M1005 input tray is loaded with {spec.label} paper and no jam or cover
          alerts are active.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-lg bg-gradient-to-b from-white to-slate-200 px-4 py-2 text-xs font-bold text-[#050507] hover:from-white hover:to-slate-100"
          >
            Start USB Print
          </button>
        </div>
      </div>
    </div>
  );
}

interface ManualDuplexModalProps {
  passTwoSheets: ImposedSheet[];
  isBooklet: boolean;
  onStop: () => void;
  onContinue: () => void;
}

export function ManualDuplexModal({
  passTwoSheets,
  isBooklet,
  onStop,
  onContinue,
}: ManualDuplexModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-sm rounded-2xl border border-white/25 bg-[#0F1116] p-6 shadow-2xl">
        <h3 className="text-base font-bold text-white">
          {isBooklet ? 'Booklet Duplex — Flip Signatures' : 'Manual Duplex — Flip Stack'}
        </h3>
        <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
          {isBooklet
            ? 'Front booklet sides have been sent. Once the M1005 finishes printing them, take the output stack, flip it along the short edge, and reload into the input tray.'
            : 'Pass 1 (odd/front sides) has been sent. Once the M1005 finishes printing them, flip the printed stack without rotating, reload into the input tray, and continue.'}
        </p>
        <p className="mt-2 font-mono text-[11px] text-slate-400">
          Pass 2 queued: {passTwoSheets.length} sheet(s)
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={onStop}
            className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5"
          >
            Stop Here
          </button>
          <button
            type="button"
            onClick={onContinue}
            className="rounded-lg bg-gradient-to-b from-white to-slate-200 px-4 py-2 text-xs font-bold text-[#050507] hover:from-white hover:to-slate-100"
          >
            Print Pass 2
          </button>
        </div>
      </div>
    </div>
  );
}

export function SimulatedUsbModal({
  reason,
  onCancel,
  onConnectSimulated,
}: {
  reason: string;
  onCancel: () => void;
  onConnectSimulated: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-sm rounded-2xl border border-white/20 bg-[#0F1116] p-6 shadow-2xl">
        <h3 className="text-base font-bold text-white">USB OTG Connection</h3>
        <p className="mt-2.5 text-xs leading-relaxed text-slate-300">{reason}</p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConnectSimulated}
            className="rounded-lg bg-gradient-to-b from-white to-slate-200 px-4 py-2 text-xs font-bold text-[#050507] hover:from-white hover:to-slate-100"
          >
            Connect Simulated M1005
          </button>
        </div>
      </div>
    </div>
  );
}

export function AboutLicensesModal({
  version,
  copyingText,
  onClose,
}: {
  version: string;
  copyingText: string;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[80vh] w-full max-w-md flex-col rounded-2xl border border-white/20 bg-[#0F1116] p-6 shadow-2xl">
        <h3 className="text-base font-bold text-white">Open-Source Licenses</h3>
        <div className="mt-3 flex-1 overflow-y-auto pr-1 font-mono text-xs leading-relaxed text-slate-300 whitespace-pre-wrap">
          {`M1005 OTG Studio v${version}\nLicense: GPL-2.0-or-later\n\nfoo2xqx: Rick Richardson\nJBIG-KIT: Markus Kuhn\nUpstream: OpenPrinting/foo2zjs\n100% Offline USB Host Processing • Zero Internet / Cloud Permissions\n\n${copyingText}`}
        </div>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-gradient-to-b from-white to-slate-200 px-4 py-2 text-xs font-bold text-[#050507]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
