import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ImposedSheet,
  PAPER_SPECS,
  PrintOptions,
  PrintSettings,
  TRAY_SOURCE_CODES,
} from './PrintOptions';
import { checkCancelled } from './UsbPrinter';
import { XqxValidator } from './XqxValidator';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const BAND = 128;
const FIT_MARGIN = 118;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export interface LoadedDocument {
  name: string;
  isPdf: boolean;
  pageCount: number;
  firstPageAspect: number;
  bytes: Uint8Array;
  pdfDoc?: pdfjsLib.PDFDocumentProxy;
  imageBitmap?: ImageBitmap;
}

export async function inspectDocument(
  file: File,
  cancel: { current: boolean }
): Promise<LoadedDocument> {
  checkCancelled(cancel);
  if (file.size > 64 * 1024 * 1024) {
    throw new Error('File exceeds 64 MB limit. Please compress or split the document.');
  }
  const buffer = await file.arrayBuffer();
  checkCancelled(cancel);
  const bytes = new Uint8Array(buffer);
  const isPdf =
    bytes.byteLength >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d;

  if (isPdf) {
    const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
    const pdfDoc = await loadingTask.promise;
    if (pdfDoc.numPages < 1) {
      throw new Error('PDF document contains zero pages');
    }
    const p1 = await pdfDoc.getPage(1);
    const vp = p1.getViewport({ scale: 1 });
    return {
      name: file.name || 'Shared Document.pdf',
      isPdf: true,
      pageCount: pdfDoc.numPages,
      firstPageAspect: vp.width / Math.max(1, vp.height),
      bytes,
      pdfDoc,
    };
  } else {
    const blob = new Blob([bytes], { type: file.type || 'image/*' });
    const bitmap = await createImageBitmap(blob);
    if (bitmap.width <= 0 || bitmap.height <= 0) {
      bitmap.close();
      throw new Error('Unable to decode selected image file');
    }
    return {
      name: file.name || 'Shared Image',
      isPdf: false,
      pageCount: 1,
      firstPageAspect: bitmap.width / Math.max(1, bitmap.height),
      bytes,
      imageBitmap: bitmap,
    };
  }
}

async function renderSourcePageToCanvas(
  doc: LoadedDocument,
  pageIndex: number,
  targetCellW: number,
  targetCellH: number
): Promise<HTMLCanvasElement> {
  if (doc.isPdf && doc.pdfDoc) {
    const safePage = Math.max(0, Math.min(doc.pageCount - 1, pageIndex));
    const page = await doc.pdfDoc.getPage(safePage + 1);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.max(
      0.25,
      Math.min(targetCellW / vp1.width, targetCellH / vp1.height)
    );
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(vp.width));
    c.height = Math.max(1, Math.round(vp.height));
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Unable to create PDF page canvas');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise;
    return c;
  }

  const bmp = doc.imageBitmap;
  if (!bmp) throw new Error('Document source unavailable');
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Unable to create image canvas');
  ctx.drawImage(bmp, 0, 0);
  return c;
}

function drawPageIntoCell(
  ctx: CanvasRenderingContext2D,
  pageCanvas: HTMLCanvasElement,
  cellX: number,
  cellY: number,
  cellW: number,
  cellH: number,
  settings: PrintSettings,
  referenceScaleDpiRatio: number
): void {
  const srcW = pageCanvas.width;
  const srcH = pageCanvas.height;

  ctx.save();
  ctx.beginPath();
  ctx.rect(cellX, cellY, cellW, cellH);
  ctx.clip();

  let drawW = srcW;
  let drawH = srcH;

  if (settings.sizingMode === 'actual') {
    // 100% scale: map pixel/point baseline cleanly onto target canvas DPI
    drawW = srcW * referenceScaleDpiRatio;
    drawH = srcH * referenceScaleDpiRatio;
  } else if (settings.sizingMode === 'shrink') {
    const scale = Math.min(1, cellW / srcW, cellH / srcH);
    drawW = srcW * scale;
    drawH = srcH * scale;
  } else {
    // fit, multiple, booklet -> fit cleanly inside cell
    const scale = Math.min(cellW / srcW, cellH / srcH);
    drawW = srcW * scale;
    drawH = srcH * scale;
  }

  const dx = cellX + (cellW - drawW) / 2;
  const dy = cellY + (cellH - drawH) / 2;
  ctx.drawImage(pageCanvas, dx, dy, drawW, drawH);
  ctx.restore();
}

async function composeSheetCanvas(
  doc: LoadedDocument,
  sheet: ImposedSheet,
  settings: PrintSettings,
  sheetW: number,
  sheetH: number,
  marginPx: number,
  pageCache?: Map<string, HTMLCanvasElement>
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = sheetW;
  canvas.height = sheetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to initialize sheet canvas');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sheetW, sheetH);

  const innerX = marginPx;
  const innerY = marginPx;
  const innerW = sheetW - marginPx * 2;
  const innerH = sheetH - marginPx * 2;

  const gutter = sheet.cols > 1 || sheet.rows > 1 ? Math.max(8, Math.round(marginPx * 0.65)) : 0;
  const cellW = (innerW - gutter * (sheet.cols - 1)) / sheet.cols;
  const cellH = (innerH - gutter * (sheet.rows - 1)) / sheet.rows;

  // Ratio for "Actual Size" so preview and 600DPI raster match proportionally
  const actualRatio = settings.sizingMode === 'actual' ? 0.92 : 1;

  for (let row = 0; row < sheet.rows; row++) {
    for (let col = 0; col < sheet.cols; col++) {
      const slotIndex = row * sheet.cols + col;
      const pageIdx = sheet.slots[slotIndex];
      const cx = innerX + col * (cellW + gutter);
      const cy = innerY + row * (cellH + gutter);

      if (pageIdx !== null && pageIdx !== undefined) {
        const cacheKey = `${pageIdx}_${Math.round(cellW)}_${Math.round(cellH)}`;
        let pageCanvas = pageCache?.get(cacheKey);
        if (!pageCanvas) {
          pageCanvas = await renderSourcePageToCanvas(
            doc,
            pageIdx,
            Math.max(120, Math.round(cellW)),
            Math.max(120, Math.round(cellH))
          );
          pageCache?.set(cacheKey, pageCanvas);
        }
        drawPageIntoCell(ctx, pageCanvas, cx, cy, cellW, cellH, settings, actualRatio);
      }

      if (
        (settings.sizingMode === 'multiple' && settings.pagesPerSheet > 1 && settings.printPageBorder) ||
        (settings.sizingMode === 'booklet' && settings.printPageBorder)
      ) {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.lineWidth = Math.max(1, Math.round(sheetW / 620));
        ctx.strokeRect(cx + 0.5, cy + 0.5, cellW - 1, cellH - 1);
      }
    }
  }

  return canvas;
}

function applyDitheringToImageData(
  imgData: ImageData,
  settings: PrintSettings,
  monochromeHalftone: boolean
): void {
  const { width, height, data: d } = imgData;
  const bias = settings.contrastThreshold - 128;

  if (!monochromeHalftone) {
    // Crisp grayscale reference preview
    for (let i = 0; i < d.length; i += 4) {
      const gray = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
      const adjusted = Math.max(0, Math.min(255, gray - Math.round(bias * 0.5)));
      d[i] = adjusted;
      d[i + 1] = adjusted;
      d[i + 2] = adjusted;
    }
    return;
  }

  if (settings.ditherMode === 'floyd') {
    const lum = new Float32Array(width * height);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const gray = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
      lum[p] = Math.max(0, Math.min(255, gray - bias));
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const oldVal = lum[idx];
        const newVal = oldVal < 128 ? 0 : 255;
        const err = oldVal - newVal;
        const outByte = newVal === 0 ? 16 : 255;
        const p = idx * 4;
        d[p] = outByte;
        d[p + 1] = outByte;
        d[p + 2] = outByte;

        if (x + 1 < width) lum[idx + 1] += (err * 7) / 16;
        if (y + 1 < height) {
          if (x - 1 >= 0) lum[idx + width - 1] += (err * 3) / 16;
          lum[idx + width] += (err * 5) / 16;
          if (x + 1 < width) lum[idx + width + 1] += (err * 1) / 16;
        }
      }
    }
    return;
  }

  for (let y = 0; y < height; y++) {
    const bayerRow = (y & 3) * 4;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const grayRaw = (d[idx] * 77 + d[idx + 1] * 150 + d[idx + 2] * 29) >> 8;
      const adjusted = Math.max(0, Math.min(255, grayRaw - bias));
      const threshold =
        settings.ditherMode === 'threshold' ? 128 : BAYER[bayerRow + (x & 3)] * 16 + 8;
      const outVal = adjusted < threshold ? 16 : 255;
      d[idx] = outVal;
      d[idx + 1] = outVal;
      d[idx + 2] = outVal;
    }
  }
}

export async function renderSheetPreviewDataUrl(
  doc: LoadedDocument,
  sheet: ImposedSheet,
  settings: PrintSettings,
  monochromeHalftone: boolean
): Promise<string> {
  const spec = PAPER_SPECS[settings.paperSize];
  const baseShort = 620;
  const baseLong = Math.round((baseShort * spec.height) / spec.width);
  const previewW = sheet.landscape ? baseLong : baseShort;
  const previewH = sheet.landscape ? baseShort : baseLong;
  const marginPx = Math.round((FIT_MARGIN * baseShort) / spec.width);

  const canvas = await composeSheetCanvas(doc, sheet, settings, previewW, previewH, marginPx);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to read preview canvas');

  const imgData = ctx.getImageData(0, 0, previewW, previewH);
  applyDitheringToImageData(imgData, settings, monochromeHalftone);
  ctx.putImageData(imgData, 0, 0);

  return canvas.toDataURL('image/png');
}

export function estimateXqxPayloadBytes(
  sheetCount: number,
  copies: number,
  settings: PrintSettings
): number {
  const spec = PAPER_SPECS[settings.paperSize];
  const rawPageBytes = Math.ceil(spec.width / 8) * spec.height;
  const densityFactor =
    settings.ditherMode === 'floyd' ? 0.022 : settings.ditherMode === 'bayer' ? 0.017 : 0.013;
  const estimatedPerSheet = Math.round(rawPageBytes * densityFactor) + 128;
  return 20 + sheetCount * copies * estimatedPerSheet;
}

export async function createTestPageFile(pagesCount = 4): Promise<File> {
  const pageCanvases: HTMLCanvasElement[] = [];

  for (let p = 0; p < pagesCount; p++) {
    const canvas = document.createElement('canvas');
    canvas.width = 1190;
    canvas.height = 1684;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create test page canvas');

    ctx.scale(2, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 595, 842);

    ctx.fillStyle = '#000000';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(`M1005 OTG — Page ${p + 1}/${pagesCount}`, 45, 85);

    ctx.font = '14px sans-serif';
    ctx.fillText('HP LaserJet M1005 MFP • 600 DPI Monochrome Calibration Sheet', 45, 118);
    const platform = typeof navigator !== 'undefined' ? navigator.platform || 'WebUSB' : 'WebUSB';
    ctx.fillText(`Host: ${platform}  •  Stream: foo2xqx / XQX`, 45, 144);

    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(45, 175, 505, 570);

    // Large corner page marker for easy booklet / N-up orientation verification
    ctx.font = 'bold 96px sans-serif';
    ctx.fillStyle = '#e5e7eb';
    ctx.fillText(`${p + 1}`, 455, 290);

    // 10-step grayscale calibration ramp
    for (let i = 0; i < 10; i++) {
      const v = i * 25;
      ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
      ctx.fillRect(65 + i * 46, 215, 42, 70);
    }

    ctx.fillStyle = '#000000';
    ctx.font = 'bold 16px sans-serif';
    const labels = [
      'Sheet 1: Halftone Ramp & Typography Verification',
      'Sheet 2: Duplex Back-Side Alignment & Margin Grid',
      'Sheet 3: Multi-Up Scaling & Booklet Folding Test',
      'Sheet 4: Fine Line Contrast & Reverse-Order Check',
    ];
    ctx.fillText(labels[p % labels.length], 65, 335);

    ctx.font = '15px sans-serif';
    ctx.fillText('ABCDEFGHIJKLMNOPQRSTUVWXYZ  abcdefghijklmnopqrstuvwxyz', 65, 375);
    ctx.fillText('0123456789  !@#$%^&*()  Paper: A4 / Letter  •  600 DPI', 65, 405);

    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      ctx.beginPath();
      ctx.moveTo(65, 455 + i * 24);
      ctx.lineTo(530, 455 + i * 24);
      ctx.stroke();
    }

    pageCanvases.push(canvas);
  }

  const pdfBytes = await canvasesToMultiPagePdf(pageCanvases, 595, 842);
  const pdfCopy = new Uint8Array(pdfBytes.byteLength);
  pdfCopy.set(pdfBytes);
  return new File([pdfCopy.buffer], 'M1005-Calibration-4Page.pdf', { type: 'application/pdf' });
}

async function canvasesToMultiPagePdf(
  canvases: HTMLCanvasElement[],
  pageW: number,
  pageH: number
): Promise<Uint8Array> {
  const jpegs: Array<{ bytes: Uint8Array; w: number; h: number }> = [];
  for (const canvas of canvases) {
    const jpegBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode test page image'))),
        'image/jpeg',
        0.9
      );
    });
    jpegs.push({
      bytes: new Uint8Array(await jpegBlob.arrayBuffer()),
      w: canvas.width,
      h: canvas.height,
    });
  }

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let total = 0;

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    total += b.byteLength;
  };
  const pushText = (s: string) => pushBytes(enc.encode(s));

  pushText('%PDF-1.4\n%\xff\xff\xff\xff\n');
  const objStart = () => offsets.push(total);

  const count = jpegs.length;
  // Object IDs: 1 = Catalog, 2 = Pages, then for each page i:
  // pageObj = 3 + i*3, imgObj = 4 + i*3, contentObj = 5 + i*3
  const kidsRefs = jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ');

  objStart();
  pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  objStart();
  pushText(`2 0 obj\n<< /Type /Pages /Kids [${kidsRefs}] /Count ${count} >>\nendobj\n`);

  for (let i = 0; i < count; i++) {
    const pageId = 3 + i * 3;
    const imgId = 4 + i * 3;
    const contentId = 5 + i * 3;
    const img = jpegs[i];

    objStart();
    pushText(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    objStart();
    pushText(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.byteLength} >>\nstream\n`
    );
    pushBytes(img.bytes);
    pushText('\nendstream\nendobj\n');

    const contentStr = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
    objStart();
    pushText(
      `${contentId} 0 obj\n<< /Length ${contentStr.length} >>\nstream\n${contentStr}endstream\nendobj\n`
    );
  }

  const xrefPos = total;
  pushText(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushText(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushText(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
  );

  const result = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    result.set(c, pos);
    pos += c.byteLength;
  }
  return result;
}

export interface EncodedPrintJob {
  xqxBytes: Uint8Array;
  pbmBytesTotal: number;
  totalPages: number;
}

function packBitsRle(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < input.length) {
    let runLen = 1;
    while (i + runLen < input.length && runLen < 128 && input[i + runLen] === input[i]) {
      runLen++;
    }
    if (runLen >= 3) {
      out.push((257 - runLen) & 0xff, input[i]);
      i += runLen;
    } else {
      const litStart = i;
      let litLen = 0;
      while (i < input.length && litLen < 128) {
        if (
          i + 2 < input.length &&
          input[i] === input[i + 1] &&
          input[i] === input[i + 2]
        ) {
          break;
        }
        i++;
        litLen++;
      }
      out.push((litLen - 1) & 0xff);
      for (let k = 0; k < litLen; k++) {
        out.push(input[litStart + k]);
      }
    }
  }
  return new Uint8Array(out);
}

export async function encodeImposedJob(
  doc: LoadedDocument,
  sheets: ImposedSheet[],
  copies: number,
  settings: PrintSettings,
  cancel: { current: boolean },
  onStage: (stage: string) => void
): Promise<EncodedPrintJob> {
  const spec = PAPER_SPECS[settings.paperSize];
  const sourceCode = TRAY_SOURCE_CODES[settings.traySource].xqxCode;
  const totalSheets = sheets.length * copies;
  const bytesPerRow = (spec.width + 7) >> 3;

  const portraitRenderW = Math.round(spec.width / 4);
  const portraitRenderH = Math.round(spec.height / 4);
  const marginScaled = Math.round(FIT_MARGIN / 4);

  const sourcePageCache = new Map<string, HTMLCanvasElement>();
  const encodedSheetCache = new Map<number, Uint8Array>();

  const chunks: Uint8Array[] = [];
  const pushInt = (arr: number[], v: number) => {
    arr.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  };
  const pushItem = (arr: number[], key: number, value: number) => {
    pushInt(arr, key);
    pushInt(arr, 4);
    pushInt(arr, value);
  };

  chunks.push(new TextEncoder().encode('@PJL JOB\n,XQX'));

  const jobStart: number[] = [];
  pushInt(jobStart, 1);
  pushInt(jobStart, 0);
  chunks.push(new Uint8Array(jobStart));

  let done = 0;
  let pbmBytesTotal = 0;

  for (let copy = 0; copy < copies; copy++) {
    for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
      const sheet = sheets[sIdx];
      checkCancelled(cancel);
      done++;
      onStage(
        `Rasterizing ${sheet.sideLabel} (${done}/${totalSheets} @ ${PrintOptions.DPI} DPI)...`
      );

      let compressedSheet = encodedSheetCache.get(sIdx);
      if (!compressedSheet) {
        const compW = sheet.landscape ? portraitRenderH : portraitRenderW;
        const compH = sheet.landscape ? portraitRenderW : portraitRenderH;
        const composed = await composeSheetCanvas(
          doc,
          sheet,
          settings,
          compW,
          compH,
          marginScaled,
          sourcePageCache
        );

        // Rotate landscape sheet 90° clockwise onto physical portrait feed for M1005
        let feedCanvas = composed;
        if (sheet.landscape) {
          const rot = document.createElement('canvas');
          rot.width = portraitRenderW;
          rot.height = portraitRenderH;
          const rCtx = rot.getContext('2d', { willReadFrequently: true });
          if (!rCtx) throw new Error('Unable to rotate landscape sheet for M1005 feed');
          rCtx.fillStyle = '#ffffff';
          rCtx.fillRect(0, 0, portraitRenderW, portraitRenderH);
          rCtx.translate(portraitRenderW, 0);
          rCtx.rotate(Math.PI / 2);
          rCtx.drawImage(composed, 0, 0);
          feedCanvas = rot;
        }

        const fCtx = feedCanvas.getContext('2d', { willReadFrequently: true });
        if (!fCtx) throw new Error('Unable to read raster canvas');
        const imgData = fCtx.getImageData(0, 0, portraitRenderW, portraitRenderH);
        // Apply chosen dithering (Floyd-Steinberg / Bayer / Threshold) at raster resolution
        applyDitheringToImageData(imgData, settings, true);

        const srcData = imgData.data;
        const pbmPage = new Uint8Array(bytesPerRow * spec.height);

        for (let y = 0; y < spec.height; y += BAND) {
          checkCancelled(cancel);
          const rows = Math.min(BAND, spec.height - y);
          for (let r = 0; r < rows; r++) {
            const fullY = y + r;
            const sy = Math.min(portraitRenderH - 1, fullY >> 2);
            const srcRowOffset = sy * portraitRenderW * 4;
            const dstRowOffset = fullY * bytesPerRow;
            for (let x = 0; x < spec.width; x++) {
              const sx = Math.min(portraitRenderW - 1, x >> 2);
              const lum = srcData[srcRowOffset + sx * 4];
              if (lum < 128) {
                pbmPage[dstRowOffset + (x >> 3)] |= 0x80 >> (x & 7);
              }
            }
          }
          if ((y / BAND) % 8 === 0) {
            await new Promise((r) => setTimeout(r, 0));
          }
        }

        compressedSheet = packBitsRle(pbmPage);
        encodedSheetCache.set(sIdx, compressedSheet);
      }

      pbmBytesTotal += bytesPerRow * spec.height + 17;

      const pageStart: number[] = [];
      pushInt(pageStart, 3);
      pushInt(pageStart, 6);
      pushItem(pageStart, 0x2000000d, spec.paddedWidth);
      pushItem(pageStart, 0x2000000f, spec.width);
      pushItem(pageStart, 0x2000000e, spec.height);
      pushItem(pageStart, 0x20000001, spec.xqxPaperCode);
      pushItem(pageStart, 0x20000006, sourceCode);
      pushItem(pageStart, 0x20000000, 1); // Plain paper
      chunks.push(new Uint8Array(pageStart));

      const dataHeader: number[] = [];
      pushInt(dataHeader, 7);
      pushInt(dataHeader, compressedSheet.byteLength);
      chunks.push(new Uint8Array(dataHeader));
      chunks.push(compressedSheet);

      const pageEnd: number[] = [];
      pushInt(pageEnd, 4);
      pushInt(pageEnd, 0);
      chunks.push(new Uint8Array(pageEnd));
    }
  }

  checkCancelled(cancel);
  onStage('Encoding & validating XQX stream...');
  await new Promise((r) => setTimeout(r, 0));

  const jobEnd: number[] = [];
  pushInt(jobEnd, 2);
  pushInt(jobEnd, 0);
  chunks.push(new Uint8Array(jobEnd));

  const totalBytes = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const xqxBytes = new Uint8Array(totalBytes);
  let pos = 0;
  for (const c of chunks) {
    xqxBytes.set(c, pos);
    pos += c.byteLength;
  }

  XqxValidator.validate(
    xqxBytes,
    totalSheets,
    spec.width,
    spec.height,
    spec.xqxPaperCode,
    sourceCode
  );

  return {
    xqxBytes,
    pbmBytesTotal,
    totalPages: totalSheets,
  };
}
