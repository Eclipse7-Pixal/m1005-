import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InspectorDock } from './components/InspectorDock';
import {
  AboutLicensesModal,
  ConfirmPrintModal,
  ManualDuplexModal,
  SimulatedUsbModal,
} from './components/Modals';
import { PreviewStage } from './components/PreviewStage';
import {
  DEFAULT_PRINT_SETTINGS,
  ImposedSheet,
  PAPER_SPECS,
  PrintOptions,
  PrintSettings,
  TRAY_SOURCE_CODES,
} from './lib/PrintOptions';
import {
  createTestPageFile,
  encodeImposedJob,
  estimateXqxPayloadBytes,
  inspectDocument,
  LoadedDocument,
  renderSheetPreviewDataUrl,
} from './lib/RasterJob';
import { runUnitAssertions } from './lib/selfTest';
import {
  findAuthorizedWebUsbDevice,
  isWebUsbSupported,
  M1005_PRODUCT_ID,
  M1005_VENDOR_ID,
  openSimulatedPrinter,
  openWebUsbPrinter,
  PrinterConnectionHandle,
  requestWebUsbDevice,
  subscribeUsbDisconnect,
  UsbConnectionMode,
  WebUsbDeviceLike,
} from './lib/UsbPrinter';
import { XqxValidator } from './lib/XqxValidator';

const VERSION = '0.2.0';
const LOG_STORAGE_KEY = 'm1005_otg_diagnostic_log_en';

function formatTime(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
}

function loadSavedRecords(): string {
  try {
    const saved = localStorage.getItem(LOG_STORAGE_KEY);
    if (saved && saved.length <= 32768) return saved;
  } catch {
    // ignore
  }
  return '';
}

export function App() {
  const [records, setRecords] = useState<string>(() => loadSavedRecords());
  const [busy, setBusy] = useState(false);
  const [stageText, setStageText] = useState('Idle — Ready for USB OTG print job');
  const [progressPercent, setProgressPercent] = useState<number | null>(null);
  const [bytesTransferred, setBytesTransferred] = useState(0);

  const [usbMode, setUsbMode] = useState<UsbConnectionMode>('disconnected');
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [settings, setSettings] = useState<PrintSettings>(DEFAULT_PRINT_SETTINGS);
  const [copiesText, setCopiesText] = useState('1');
  const [currentSourcePage, setCurrentSourcePage] = useState(0);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [monochromePreview, setMonochromePreview] = useState(true);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [lastXqx, setLastXqx] = useState<Uint8Array | null>(null);

  const [aboutOpen, setAboutOpen] = useState(false);
  const [copyingText, setCopyingText] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [manualDuplexState, setManualDuplexState] = useState<{
    passTwoSheets: ImposedSheet[];
    copies: number;
    isBooklet: boolean;
  } | null>(null);
  const [simPromptOpen, setSimPromptOpen] = useState<{ reason: string } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const cancelRef = useRef(false);
  const webUsbDeviceRef = useRef<WebUsbDeviceLike | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const docRef = useRef<LoadedDocument | null>(null);
  docRef.current = doc;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const log = useCallback((value: string) => {
    const line = `${formatTime()}  ${value}\n`;
    setRecords((prev) => {
      let next = prev + line;
      if (next.length > 16000) {
        next = next.slice(next.length - 12000);
      }
      try {
        localStorage.setItem(LOG_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const failure = useCallback(
    (err: unknown) => {
      const msg =
        err instanceof Error
          ? err.message || err.name
          : typeof err === 'string'
          ? err
          : 'Unknown error';
      log(`ERROR: ${msg}`);
      setStageText(msg);
      showToast(msg);
    },
    [log, showToast]
  );

  const closeDocResources = useCallback((target: LoadedDocument | null) => {
    if (!target) return;
    target.imageBitmap?.close();
    target.pdfDoc?.cleanup().catch(() => {});
  }, []);

  const updateSettings = useCallback((patch: Partial<PrintSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Compute live selected pages, imposed sheets, and estimated XQX bytes
  const imposition = useMemo(() => {
    if (!doc) {
      return {
        valid: false,
        selectedPages: [] as number[],
        sheets: [] as ImposedSheet[],
        copies: 1,
        error: null as string | null,
      };
    }
    try {
      const selectedPages = PrintOptions.resolveSelectedPages(
        settings,
        doc.pageCount,
        currentSourcePage
      );
      const copies = PrintOptions.copies(copiesText);
      const sheets = PrintOptions.buildImposedSheets(
        selectedPages,
        settings,
        doc.firstPageAspect
      );
      if (sheets.length * copies > PrintOptions.MAX_PAGES) {
        return {
          valid: false,
          selectedPages,
          sheets,
          copies,
          error: 'Maximum 50 physical sheets per job. Reduce page range or copies.',
        };
      }
      return { valid: true, selectedPages, sheets, copies, error: null };
    } catch (e) {
      return {
        valid: false,
        selectedPages: [],
        sheets: [],
        copies: 1,
        error: e instanceof Error ? e.message : 'Invalid print settings',
      };
    }
  }, [doc, settings, currentSourcePage, copiesText]);

  // Clamp activeSheetIndex whenever sheet list shrinks
  useEffect(() => {
    if (imposition.sheets.length === 0) {
      if (activeSheetIndex !== 0) setActiveSheetIndex(0);
    } else if (activeSheetIndex >= imposition.sheets.length) {
      setActiveSheetIndex(imposition.sheets.length - 1);
    }
  }, [imposition.sheets.length, activeSheetIndex]);

  // Re-render sheet preview whenever document, active sheet, imposition, or halftone options change
  useEffect(() => {
    const activeSheet = imposition.sheets[activeSheetIndex];
    if (!doc || !activeSheet) {
      setPreviewUrl(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    renderSheetPreviewDataUrl(doc, activeSheet, settings, monochromePreview)
      .then((url) => {
        if (!cancelled) {
          setPreviewUrl(url);
          setPreviewLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPreviewLoading(false);
          failure(err);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [doc, imposition.sheets, activeSheetIndex, settings, monochromePreview, failure]);

  const estimatedXqxBytes = useMemo(() => {
    if (!doc || !imposition.valid || imposition.sheets.length === 0) return 0;
    return estimateXqxPayloadBytes(imposition.sheets.length, imposition.copies, settings);
  }, [doc, imposition.valid, imposition.sheets.length, imposition.copies, settings]);

  const acquirePrinter = useCallback(async (): Promise<PrinterConnectionHandle> => {
    if (usbMode === 'simulated') {
      return openSimulatedPrinter();
    }
    const dev = webUsbDeviceRef.current ?? (await findAuthorizedWebUsbDevice());
    if (!dev) {
      throw new Error('HP LaserJet M1005 MFP is disconnected');
    }
    webUsbDeviceRef.current = dev;
    return openWebUsbPrinter(dev);
  }, [usbMode]);

  const inspectPrinter = useCallback(
    async (modeOverride?: UsbConnectionMode, devOverride?: WebUsbDeviceLike) => {
      if (busy) return;
      setBusy(true);
      setProgressPercent(null);
      cancelRef.current = false;
      try {
        const printer =
          modeOverride === 'simulated'
            ? openSimulatedPrinter()
            : devOverride
            ? await openWebUsbPrinter(devOverride)
            : await acquirePrinter();

        try {
          log(`Opened USB printer interface (no print data sent); ${printer.description()}`);
          await printer.checkLink();
          const devId = await printer.deviceId();
          log(`IEEE 1284 ID: ${devId}`);
          const bits = await printer.status();
          const detail = printer.statusDetail(bits);
          log(`Status: ${detail}`);
          setStageText(detail);
          showToast(detail);
        } finally {
          await printer.close();
        }
      } catch (err) {
        failure(err);
      } finally {
        setBusy(false);
      }
    },
    [acquirePrinter, busy, failure, log, showToast]
  );

  const runSelfTest = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setProgressPercent(null);
    cancelRef.current = false;
    try {
      setStageText('Running offline diagnostic self-test...');
      const { printChecks, xqxChecks, usbChecks } = runUnitAssertions();
      const testFile = await createTestPageFile(1);
      const loaded = await inspectDocument(testFile, cancelRef);
      try {
        const singleSheet = PrintOptions.buildImposedSheets([0], settings, loaded.firstPageAspect);
        const encoded = await encodeImposedJob(
          loaded,
          singleSheet,
          1,
          settings,
          cancelRef,
          setStageText
        );
        const spec = PAPER_SPECS[settings.paperSize];
        const sourceCode = TRAY_SOURCE_CODES[settings.traySource].xqxCode;
        XqxValidator.validate(
          encoded.xqxBytes,
          1,
          spec.width,
          spec.height,
          spec.xqxPaperCode,
          sourceCode
        );
        if (encoded.xqxBytes.byteLength < 100) {
          throw new Error('Self-test XQX output unexpectedly small');
        }
        const message = `SELFTEST_OK USB_IO=${usbChecks} checks; PRINT_OPTS=${printChecks} checks; XQX_VALIDATOR=${xqxChecks} checks; PDF=1 ${spec.label} sheet / ${encoded.xqxBytes.byteLength} bytes`;
        log(message);
        setStageText('All diagnostic checks passed (no data sent to printer)');
        showToast('Self-test passed');
      } finally {
        closeDocResources(loaded);
      }
    } catch (err) {
      failure(err);
    } finally {
      setBusy(false);
    }
  }, [busy, closeDocResources, failure, log, settings, showToast]);

  useEffect(() => {
    const platformLabel = navigator.platform || 'Web';
    log(`M1005 OTG Studio v${VERSION} initialized (${platformLabel}, offline mode)`);

    findAuthorizedWebUsbDevice().then((dev) => {
      if (dev) {
        webUsbDeviceRef.current = dev;
        setUsbMode('webusb');
        log('Found authorized M1005 device (03f0:3b17)');
      }
    });

    const unsub = subscribeUsbDisconnect(() => {
      cancelRef.current = true;
      webUsbDeviceRef.current = null;
      setUsbMode('disconnected');
      log('Printer USB OTG disconnected');
      setStageText('USB OTG disconnected');
    });

    const params = new URLSearchParams(window.location.search);
    if (params.get('diagnosticSelfTest') === 'true') {
      void runSelfTest();
    }

    return () => {
      unsub();
      closeDocResources(docRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connectOrTestUsb = async () => {
    if (busy) return;
    if (usbMode !== 'disconnected') {
      await inspectPrinter();
      return;
    }

    if (!isWebUsbSupported()) {
      log(
        `WebUSB unavailable in this browser/iframe context (${M1005_VENDOR_ID.toString(16).padStart(
          4,
          '0'
        )}:${M1005_PRODUCT_ID.toString(16).padStart(4, '0')})`
      );
      setSimPromptOpen({
        reason:
          'WebUSB hardware access is unavailable in this browser or sandboxed preview. Connect the Simulated M1005 OTG bridge to test Acrobat imposition, XQX validation, and telemetry?',
      });
      return;
    }

    const existing = await findAuthorizedWebUsbDevice();
    if (existing) {
      webUsbDeviceRef.current = existing;
      setUsbMode('webusb');
      log(`USB detected: ${existing.productName || 'M1005'} (authorized)`);
      await inspectPrinter('webusb', existing);
      return;
    }

    try {
      const requested = await requestWebUsbDevice();
      webUsbDeviceRef.current = requested;
      setUsbMode('webusb');
      log(`USB authorized: ${requested.productName || 'M1005'} (03f0:3b17)`);
      await inspectPrinter('webusb', requested);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log(`M1005 (03f0:3b17) not selected or denied: ${msg}`);
      setSimPromptOpen({
        reason:
          'No physical HP LaserJet M1005 MFP was detected or selected. Connect the Simulated M1005 OTG bridge to test full rasterization and USB telemetry?',
      });
    }
  };

  const enableSimulatedDevice = async () => {
    setSimPromptOpen(null);
    setUsbMode('simulated');
    log('Connected Simulated M1005 OTG device (VID 0x03f0, PID 0x3b17)');
    await inspectPrinter('simulated');
  };

  const loadDocumentFile = async (file: File) => {
    if (busy) return;
    setBusy(true);
    setProgressPercent(null);
    cancelRef.current = false;
    setStageText(`Loading ${file.name}...`);
    try {
      const loaded = await inspectDocument(file, cancelRef);
      closeDocResources(doc);
      setDoc(loaded);
      setCurrentSourcePage(0);
      setActiveSheetIndex(0);
      setLastXqx(null);
      setStageText(
        `Loaded "${loaded.name}" (${loaded.pageCount} page${loaded.pageCount > 1 ? 's' : ''})`
      );
      log(
        `Loaded document: ${loaded.name}, ${loaded.pageCount} page(s), ${
          loaded.isPdf ? 'PDF' : 'Image'
        }`
      );
    } catch (err) {
      failure(err);
    } finally {
      setBusy(false);
    }
  };

  const prepareTest = async () => {
    if (busy) return;
    setBusy(true);
    setProgressPercent(null);
    cancelRef.current = false;
    setStageText('Generating 4-page 600 DPI calibration PDF...');
    try {
      const file = await createTestPageFile(4);
      const loaded = await inspectDocument(file, cancelRef);
      closeDocResources(doc);
      setDoc(loaded);
      setCurrentSourcePage(0);
      setActiveSheetIndex(0);
      setLastXqx(null);
      setStageText('4-page calibration PDF ready');
      log('Loaded built-in M1005 4-page calibration PDF');
      showToast('4-page calibration PDF loaded');
    } catch (err) {
      failure(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePrintClick = () => {
    if (!doc || busy) return;
    if (usbMode === 'disconnected') {
      void connectOrTestUsb();
      return;
    }
    if (!imposition.valid || imposition.sheets.length === 0) {
      failure(new Error(imposition.error ?? 'Invalid print options'));
      return;
    }
    setConfirmOpen(true);
  };

  const sendSheetsToPrinter = async (
    sheetsToPrint: ImposedSheet[],
    copies: number,
    phaseLabel: string
  ) => {
    if (!doc) return;
    const printer = await acquirePrinter();
    try {
      log(`${phaseLabel}: ${printer.description()}`);
      await printer.checkLink();
      const bits = await printer.status();
      log(printer.statusDetail(bits));
      if (bits >= 0 && ((bits & 0x20) !== 0 || (bits & 0x08) === 0)) {
        throw new Error(printer.statusDetail(bits));
      }

      const encoded = await encodeImposedJob(
        doc,
        sheetsToPrint,
        copies,
        settings,
        cancelRef,
        setStageText
      );
      setLastXqx(encoded.xqxBytes);
      const spec = PAPER_SPECS[settings.paperSize];
      const tray = TRAY_SOURCE_CODES[settings.traySource];
      log(
        `XQX stream validated (${encoded.totalPages} sheet(s), ${encoded.xqxBytes.byteLength} bytes, ${spec.label}, ${tray.shortLabel})`
      );

      setBytesTransferred(0);
      setProgressPercent(0);
      await printer.send(encoded.xqxBytes, cancelRef, (msg, pct, sent) => {
        setStageText(msg);
        setProgressPercent(pct);
        setBytesTransferred(sent);
      });
      log(`USB bulk transfer complete (${encoded.xqxBytes.byteLength} bytes sent)`);
    } finally {
      await printer.close();
    }
  };

  const executePrint = async () => {
    if (!doc || busy || !imposition.valid) return;
    setConfirmOpen(false);
    setBusy(true);
    setProgressPercent(null);
    cancelRef.current = false;

    const { sheets, copies } = imposition;

    try {
      const isBookletBoth =
        settings.sizingMode === 'booklet' && settings.bookletSubset === 'both';

      if (isBookletBoth) {
        const frontSheets = sheets.filter((s) => !s.isBackSide);
        const backSheets = sheets.filter((s) => s.isBackSide);
        await sendSheetsToPrinter(frontSheets, copies, 'Booklet Pass 1 (Front Signatures)');
        if (backSheets.length > 0) {
          setStageText('Front booklet sides sent — flip stack & reload tray for Back sides');
          setManualDuplexState({
            passTwoSheets: backSheets,
            copies,
            isBooklet: true,
          });
        } else {
          setStageText('Booklet transmission complete');
        }
      } else if (settings.duplexMode === 'manual_duplex' && sheets.length > 1) {
        const passOne = sheets.filter((_, idx) => idx % 2 === 0);
        const passTwo = sheets.filter((_, idx) => idx % 2 === 1);
        await sendSheetsToPrinter(passOne, copies, 'Manual Duplex Pass 1 (Odd Sheets)');
        setStageText('Pass 1 sent — flip stack & reload tray for Pass 2');
        setManualDuplexState({
          passTwoSheets: passTwo,
          copies,
          isBooklet: false,
        });
      } else {
        await sendSheetsToPrinter(sheets, copies, 'Preparing USB print job');
        setStageText('Transmission complete — verify physical paper output');
        showToast('Print job sent via USB OTG');
      }
    } catch (err) {
      failure(err);
    } finally {
      setBusy(false);
    }
  };

  const continueManualDuplex = async () => {
    if (!manualDuplexState || !doc || busy) return;
    const { passTwoSheets, copies, isBooklet } = manualDuplexState;
    setManualDuplexState(null);
    setBusy(true);
    cancelRef.current = false;
    try {
      await sendSheetsToPrinter(
        passTwoSheets,
        copies,
        isBooklet ? 'Booklet Pass 2 (Back Signatures)' : 'Manual Duplex Pass 2 (Even Sheets)'
      );
      setStageText(
        isBooklet
          ? 'Booklet duplex complete — fold sheets along center guide'
          : 'Manual duplex complete — verify physical paper output'
      );
      showToast('Pass 2 complete');
    } catch (err) {
      failure(err);
    } finally {
      setBusy(false);
    }
  };

  const openAboutModal = async () => {
    setAboutOpen(true);
    if (!copyingText) {
      try {
        const res = await fetch('/COPYING');
        if (res.ok) setCopyingText(await res.text());
      } catch {
        // fallback
      }
    }
  };

  const exportLog = () => {
    const content = `M1005 OTG Studio v${VERSION}\nPlatform: ${
      navigator.platform || 'Browser'
    }\n${records}`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'M1005-diagnostic.txt';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Diagnostic log exported');
  };

  const downloadLastXqx = () => {
    if (!lastXqx) return;
    const copy = new Uint8Array(lastXqx.byteLength);
    copy.set(lastXqx);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc?.name.replace(/\.[^.]+$/, '') || 'm1005-job'}.xqx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const resetDefaults = () => {
    setSettings(DEFAULT_PRINT_SETTINGS);
    setCopiesText('1');
    setActiveSheetIndex(0);
    setZoom(100);
    setMonochromePreview(true);
    showToast('Print settings reset to defaults');
  };

  const isConnected = usbMode !== 'disconnected';

  return (
    <div className="relative min-h-screen bg-[#050507] text-[#F1F5F9]">
      {/* Ambient Radial Silver / Obsidian Studio Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(241,245,249,0.06),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(148,163,184,0.05),transparent_55%)]"
      />

      <div className="relative mx-auto max-w-[1380px] px-4 pt-4 pb-10 sm:px-6">
        {/* TOP STUDIO HEADER */}
        <header className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/14 bg-[rgba(14,16,21,0.88)] px-5 py-3.5 shadow-[0_14px_42px_rgba(0,0,0,0.75)] backdrop-blur-xl">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/25 bg-white/8 text-slate-100 shadow-[0_0_18px_rgba(255,255,255,0.09)]">
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                <rect x="6" y="14" width="12" height="8" rx="1" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white">
                  M1005 OTG Studio
                </h1>
                <span className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                  v{VERSION}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                HP LaserJet M1005 MFP • Offline USB Host & XQX Print Workstation
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Live Hardware Badge */}
            <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isConnected
                    ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.75)]'
                    : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]'
                }`}
              />
              <div>
                <p
                  className={`text-xs font-semibold ${
                    isConnected ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {isConnected
                    ? usbMode === 'simulated'
                      ? 'Connected: HP LaserJet M1005 MFP (Simulated OTG)'
                      : 'Connected: HP LaserJet M1005 MFP (03f0:3b17)'
                    : 'Waiting for USB OTG Connection...'}
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  VID 03F0 • PID 3B17 • Zero Cloud
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={connectOrTestUsb}
              className="rounded-xl border border-white/28 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/18 active:scale-[0.98] disabled:opacity-45"
            >
              {isConnected ? 'Test USB & Printer' : 'Connect / Authorize USB'}
            </button>

            <button
              type="button"
              onClick={openAboutModal}
              aria-label="Open-Source Licenses & Info"
              title="Open-Source Licenses & Info"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-white/5 text-slate-300 transition hover:border-white/40 hover:text-white"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
              </svg>
            </button>
          </div>
        </header>

        {/* TWO-COLUMN STUDIO WORKSPACE */}
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.95fr)]">
          <PreviewStage
            doc={doc}
            settings={settings}
            sheets={imposition.sheets}
            activeSheetIndex={activeSheetIndex}
            onChangeSheetIndex={setActiveSheetIndex}
            previewUrl={previewUrl}
            previewLoading={previewLoading}
            monochromePreview={monochromePreview}
            onToggleMonochrome={setMonochromePreview}
            zoom={zoom}
            onChangeZoom={setZoom}
            currentSourcePage={currentSourcePage}
            onChangeCurrentSourcePage={setCurrentSourcePage}
            estimatedXqxBytes={estimatedXqxBytes}
            busy={busy}
            fileInputRef={fileInputRef}
            onLoadFile={(file) => void loadDocumentFile(file)}
            onLoadTestPage={() => void prepareTest()}
            records={records}
            lastXqx={lastXqx}
            onDownloadXqx={downloadLastXqx}
            onExportLog={exportLog}
            onClearLog={() => {
              setRecords('');
              try {
                localStorage.removeItem(LOG_STORAGE_KEY);
              } catch {
                // ignore
              }
              showToast('Diagnostic log cleared');
            }}
            onRunSelfTest={() => void runSelfTest()}
          />

          <InspectorDock
            doc={doc}
            settings={settings}
            onUpdateSettings={updateSettings}
            copiesText={copiesText}
            onChangeCopiesText={setCopiesText}
            selectedPages={imposition.selectedPages}
            sheetCount={imposition.sheets.length}
            selectionError={imposition.error}
            busy={busy}
            progressPercent={progressPercent}
            bytesTransferred={bytesTransferred}
            stageText={stageText}
            isConnected={isConnected}
            onPrint={handlePrintClick}
            onCancel={() => {
              cancelRef.current = true;
              log('Cancellation requested; waiting for active transfer step');
            }}
            onLoadTestPage={() => void prepareTest()}
            onExportLog={exportLog}
            onResetDefaults={resetDefaults}
          />
        </div>
      </div>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-white/25 bg-[#101218]/95 px-4 py-2.5 text-xs font-medium text-slate-100 shadow-[0_8px_28px_rgba(0,0,0,0.85)] backdrop-blur-md">
          {toastMessage}
        </div>
      )}

      {confirmOpen && (
        <ConfirmPrintModal
          sheetsCount={imposition.sheets.length}
          copies={imposition.copies}
          settings={settings}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => void executePrint()}
        />
      )}

      {manualDuplexState && (
        <ManualDuplexModal
          passTwoSheets={manualDuplexState.passTwoSheets}
          isBooklet={manualDuplexState.isBooklet}
          onStop={() => {
            setManualDuplexState(null);
            setStageText('Duplex job stopped after Pass 1');
          }}
          onContinue={() => void continueManualDuplex()}
        />
      )}

      {simPromptOpen && (
        <SimulatedUsbModal
          reason={simPromptOpen.reason}
          onCancel={() => setSimPromptOpen(null)}
          onConnectSimulated={() => void enableSimulatedDevice()}
        />
      )}

      {aboutOpen && (
        <AboutLicensesModal
          version={VERSION}
          copyingText={copyingText}
          onClose={() => setAboutOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
