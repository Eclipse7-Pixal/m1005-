export type PaperSizeId = 'A4' | 'Letter';
export type PageSelectionMode = 'all' | 'current' | 'odd' | 'even' | 'custom';
export type SizingMode = 'fit' | 'actual' | 'shrink' | 'multiple' | 'booklet';
export type MultipleOrder = 'horizontal' | 'horizontal_reverse' | 'vertical' | 'vertical_reverse';
export type BookletSubset = 'both' | 'front' | 'back';
export type BookletBinding = 'left' | 'right';
export type OrientationMode = 'auto' | 'portrait' | 'landscape';
export type TraySource = 'auto' | 'tray1' | 'manual';
export type DitherMode = 'bayer' | 'floyd' | 'threshold';
export type DuplexMode = 'simplex' | 'manual_duplex';

export interface PaperSpec {
  id: PaperSizeId;
  label: string;
  dimensionsLabel: string;
  width: number;
  height: number;
  paddedWidth: number;
  xqxPaperCode: number;
  pointW: number;
  pointH: number;
}

export const PAPER_SPECS: Record<PaperSizeId, PaperSpec> = {
  A4: {
    id: 'A4',
    label: 'A4',
    dimensionsLabel: '210 × 297 mm',
    width: 4960,
    height: 7016,
    paddedWidth: 4992,
    xqxPaperCode: 9,
    pointW: 595,
    pointH: 842,
  },
  Letter: {
    id: 'Letter',
    label: 'Letter',
    dimensionsLabel: '8.5 × 11 in',
    width: 5100,
    height: 6600,
    paddedWidth: 5120,
    xqxPaperCode: 1,
    pointW: 612,
    pointH: 792,
  },
};

export const TRAY_SOURCE_CODES: Record<TraySource, { label: string; shortLabel: string; xqxCode: number }> = {
  auto: { label: 'Auto Select', shortLabel: 'Auto', xqxCode: 7 },
  tray1: { label: 'Main Cassette (Tray 1)', shortLabel: 'Tray 1', xqxCode: 1 },
  manual: { label: 'Priority / Manual Feed', shortLabel: 'Manual', xqxCode: 4 },
};

export interface PrintSettings {
  paperSize: PaperSizeId;
  copies: number;
  pageSelection: PageSelectionMode;
  customRange: string;
  reversePages: boolean;
  sizingMode: SizingMode;
  pagesPerSheet: 1 | 2 | 4 | 6;
  multipleOrder: MultipleOrder;
  printPageBorder: boolean;
  bookletSubset: BookletSubset;
  bookletBinding: BookletBinding;
  orientation: OrientationMode;
  traySource: TraySource;
  duplexMode: DuplexMode;
  ditherMode: DitherMode;
  contrastThreshold: number;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paperSize: 'A4',
  copies: 1,
  pageSelection: 'all',
  customRange: '',
  reversePages: false,
  sizingMode: 'fit',
  pagesPerSheet: 4,
  multipleOrder: 'horizontal',
  printPageBorder: true,
  bookletSubset: 'both',
  bookletBinding: 'left',
  orientation: 'auto',
  traySource: 'auto',
  duplexMode: 'simplex',
  ditherMode: 'bayer',
  contrastThreshold: 128,
};

export interface ImposedSheet {
  sheetNumber: number; // 1-based display index
  sideLabel: string; // e.g. "Sheet 1", "Sig 1 Front", "Sig 1 Back"
  isBackSide: boolean;
  cols: number;
  rows: number;
  landscape: boolean;
  slots: Array<number | null>; // 0-based source page indices or null for blank
}

export const PrintOptions = {
  WIDTH: 4960,
  HEIGHT: 7016,
  DPI: 600,
  MAX_PAGES: 50,

  parsePages(value: string | null | undefined, count: number): number[] {
    if (count < 1) {
      throw new Error('Document has no pages');
    }
    const result = new Set<number>();
    const text = (value ?? '').trim();
    if (text.length === 0) {
      if (count > PrintOptions.MAX_PAGES) {
        throw new Error('Maximum 50 pages per job. Please specify a page range.');
      }
      for (let i = 0; i < count; i++) {
        result.add(i);
      }
    } else {
      if (!/^[0-9,\-\s]+$/.test(text)) {
        throw new Error('Invalid page range format (expected e.g. 1-3, 5, 8-10)');
      }
      for (const part of text.split(',')) {
        const range = part.trim().split('-');
        if (range.length > 2 || range[0].trim().length === 0) {
          throw new Error('Invalid page range format (expected e.g. 1-3, 5, 8-10)');
        }
        const firstStr = range[0].trim();
        const lastStr = range.length === 1 ? firstStr : range[1].trim();
        if (!/^\d+$/.test(firstStr) || !/^\d+$/.test(lastStr)) {
          throw new Error('Invalid page range format (expected e.g. 1-3, 5, 8-10)');
        }
        const first = Number(firstStr);
        const last = Number(lastStr);
        if (
          !Number.isSafeInteger(first) ||
          !Number.isSafeInteger(last) ||
          first > 2147483647 ||
          last > 2147483647
        ) {
          throw new Error('Invalid page range format (expected e.g. 1-3, 5, 8-10)');
        }
        if (first < 1 || last > count || first > last) {
          throw new Error('Page number is outside document page count');
        }
        if (last - first + 1 > PrintOptions.MAX_PAGES) {
          throw new Error('Maximum 50 pages per print job');
        }
        for (let i = first; i <= last; i++) {
          result.add(i - 1);
          if (result.size > PrintOptions.MAX_PAGES) {
            throw new Error('Maximum 50 pages per print job');
          }
        }
      }
    }
    return Array.from(result);
  },

  copies(value: string): number {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const count = Number(trimmed);
      if (count >= 1 && count <= 9) {
        return count;
      }
    }
    throw new Error('Copies must be between 1 and 9');
  },

  resolveSelectedPages(
    settings: PrintSettings,
    pageCount: number,
    currentPage: number
  ): number[] {
    if (pageCount < 1) throw new Error('Document has no pages');
    let selected: number[] = [];

    switch (settings.pageSelection) {
      case 'all': {
        if (pageCount > PrintOptions.MAX_PAGES) {
          throw new Error('Maximum 50 pages per job. Switch to Custom Range or Odd/Even.');
        }
        for (let i = 0; i < pageCount; i++) selected.push(i);
        break;
      }
      case 'current': {
        const clamped = Math.max(0, Math.min(pageCount - 1, currentPage));
        selected = [clamped];
        break;
      }
      case 'odd': {
        for (let i = 0; i < pageCount; i += 2) {
          selected.push(i);
          if (selected.length > PrintOptions.MAX_PAGES) {
            throw new Error('Maximum 50 pages per print job');
          }
        }
        break;
      }
      case 'even': {
        for (let i = 1; i < pageCount; i += 2) {
          selected.push(i);
          if (selected.length > PrintOptions.MAX_PAGES) {
            throw new Error('Maximum 50 pages per print job');
          }
        }
        if (selected.length === 0) {
          throw new Error('No even pages exist in a 1-page document');
        }
        break;
      }
      case 'custom': {
        selected = PrintOptions.parsePages(settings.customRange, pageCount);
        break;
      }
    }

    if (settings.reversePages) {
      selected = [...selected].reverse();
    }
    return selected;
  },

  resolveSheetLandscape(
    settings: PrintSettings,
    firstPageAspect?: number
  ): boolean {
    if (settings.orientation === 'landscape') return true;
    if (settings.orientation === 'portrait') return false;
    // Auto orientation
    if (settings.sizingMode === 'booklet') return true;
    if (settings.sizingMode === 'multiple') {
      return settings.pagesPerSheet === 2 || settings.pagesPerSheet === 6;
    }
    return firstPageAspect !== undefined ? firstPageAspect > 1.05 : false;
  },

  buildImposedSheets(
    selectedPages: number[],
    settings: PrintSettings,
    firstPageAspect?: number
  ): ImposedSheet[] {
    const landscape = PrintOptions.resolveSheetLandscape(settings, firstPageAspect);

    if (settings.sizingMode === 'booklet') {
      const n = selectedPages.length;
      const totalSlots = Math.max(4, Math.ceil(n / 4) * 4);
      const getSlot = (idx: number): number | null =>
        idx >= 0 && idx < n ? selectedPages[idx] : null;
      const numSignatures = totalSlots / 4;
      const sheets: ImposedSheet[] = [];

      for (let s = 0; s < numSignatures; s++) {
        const frontLeft =
          settings.bookletBinding === 'left'
            ? getSlot(totalSlots - 1 - 2 * s)
            : getSlot(2 * s);
        const frontRight =
          settings.bookletBinding === 'left'
            ? getSlot(2 * s)
            : getSlot(totalSlots - 1 - 2 * s);

        const backLeft =
          settings.bookletBinding === 'left'
            ? getSlot(2 * s + 1)
            : getSlot(totalSlots - 2 - 2 * s);
        const backRight =
          settings.bookletBinding === 'left'
            ? getSlot(totalSlots - 2 - 2 * s)
            : getSlot(2 * s + 1);

        if (settings.bookletSubset === 'both' || settings.bookletSubset === 'front') {
          sheets.push({
            sheetNumber: sheets.length + 1,
            sideLabel: `Signature ${s + 1} Front`,
            isBackSide: false,
            cols: 2,
            rows: 1,
            landscape,
            slots: [frontLeft, frontRight],
          });
        }
        if (settings.bookletSubset === 'both' || settings.bookletSubset === 'back') {
          sheets.push({
            sheetNumber: sheets.length + 1,
            sideLabel: `Signature ${s + 1} Back`,
            isBackSide: true,
            cols: 2,
            rows: 1,
            landscape,
            slots: [backLeft, backRight],
          });
        }
      }
      return sheets;
    }

    if (settings.sizingMode === 'multiple' && settings.pagesPerSheet > 1) {
      const perSheet = settings.pagesPerSheet;
      let cols = 1;
      let rows = 1;
      if (perSheet === 2) {
        cols = landscape ? 2 : 1;
        rows = landscape ? 1 : 2;
      } else if (perSheet === 4) {
        cols = 2;
        rows = 2;
      } else if (perSheet === 6) {
        cols = landscape ? 3 : 2;
        rows = landscape ? 2 : 3;
      }

      const sheets: ImposedSheet[] = [];
      for (let i = 0; i < selectedPages.length; i += perSheet) {
        const slice = selectedPages.slice(i, i + perSheet);
        const orderedSlots: Array<number | null> = new Array(cols * rows).fill(null);

        for (let idx = 0; idx < slice.length; idx++) {
          let col = 0;
          let row = 0;
          if (settings.multipleOrder === 'horizontal') {
            row = Math.floor(idx / cols);
            col = idx % cols;
          } else if (settings.multipleOrder === 'horizontal_reverse') {
            row = Math.floor(idx / cols);
            col = cols - 1 - (idx % cols);
          } else if (settings.multipleOrder === 'vertical') {
            col = Math.floor(idx / rows);
            row = idx % rows;
          } else {
            col = cols - 1 - Math.floor(idx / rows);
            row = idx % rows;
          }
          orderedSlots[row * cols + col] = slice[idx];
        }

        sheets.push({
          sheetNumber: sheets.length + 1,
          sideLabel: `Sheet ${sheets.length + 1} (${perSheet}-up)`,
          isBackSide: false,
          cols,
          rows,
          landscape,
          slots: orderedSlots,
        });
      }
      return sheets;
    }

    // Standard 1-up sheets
    return selectedPages.map((pageIdx, idx) => ({
      sheetNumber: idx + 1,
      sideLabel: `Sheet ${idx + 1} (Page ${pageIdx + 1})`,
      isBackSide: false,
      cols: 1,
      rows: 1,
      landscape,
      slots: [pageIdx],
    }));
  },
};
