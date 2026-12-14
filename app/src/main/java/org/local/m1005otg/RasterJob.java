package org.local.m1005otg;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.pdf.PdfDocument;
import android.graphics.pdf.PdfRenderer;
import android.media.ExifInterface;
import android.os.ParcelFileDescriptor;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

public final class RasterJob {
    private static final int BAND = 128;
    private static final int FIT_MARGIN = 118;
    private static final int[] BAYER = {0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5};

    public interface StageCallback {
        void update(String stage);
    }

    private RasterJob() {}

    public static Bitmap decodeImage(File file, int limit) throws IOException {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getPath(), options);
        if (options.outWidth <= 0 || options.outHeight <= 0) {
            throw new IOException("Unable to read image dimensions");
        }
        int sample = 1;
        while (Math.max(options.outWidth, options.outHeight) / sample > limit) {
            sample *= 2;
        }
        options.inJustDecodeBounds = false;
        options.inSampleSize = sample;
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap image = BitmapFactory.decodeFile(file.getPath(), options);
        if (image == null) {
            throw new IOException("Failed to decode image file");
        }
        try {
            ExifInterface exif = new ExifInterface(file.getPath());
            int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
            Matrix matrix = new Matrix();
            switch (orientation) {
                case 2: matrix.setScale(-1, 1); break;
                case 3: matrix.setRotate(180); break;
                case 4: matrix.setScale(1, -1); break;
                case 5: matrix.setRotate(90); matrix.postScale(-1, 1); break;
                case 6: matrix.setRotate(90); break;
                case 7: matrix.setRotate(90); matrix.postScale(1, -1); break;
                case 8: matrix.setRotate(270); break;
                default: break;
            }
            if (!matrix.isIdentity()) {
                Bitmap rotated = Bitmap.createBitmap(image, 0, 0, image.getWidth(), image.getHeight(), matrix, true);
                if (rotated != image) image.recycle();
                image = rotated;
            }
        } catch (IOException ignored) {}
        return image;
    }

    public static float getFirstPageAspect(File source, boolean pdf) throws IOException {
        if (pdf) {
            try (ParcelFileDescriptor fd = ParcelFileDescriptor.open(source, ParcelFileDescriptor.MODE_READ_ONLY);
                 PdfRenderer renderer = new PdfRenderer(fd);
                 PdfRenderer.Page page = renderer.openPage(0)) {
                return (float) page.getWidth() / Math.max(1, page.getHeight());
            }
        } else {
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(source.getPath(), options);
            return (float) Math.max(1, options.outWidth) / Math.max(1, options.outHeight);
        }
    }

    private static Bitmap renderPdfPageBitmap(PdfRenderer renderer, int pageIndex, int maxW, int maxH) {
        try (PdfRenderer.Page page = renderer.openPage(pageIndex)) {
            float scale = Math.max(0.25f, Math.min((float) maxW / page.getWidth(), (float) maxH / page.getHeight()));
            int w = Math.max(1, Math.round(page.getWidth() * scale));
            int h = Math.max(1, Math.round(page.getHeight() * scale));
            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            bmp.eraseColor(Color.WHITE);
            Matrix matrix = new Matrix();
            matrix.setScale(scale, scale);
            page.render(bmp, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
            return bmp;
        }
    }

    private static void drawBitmapInCell(
            Canvas canvas,
            Bitmap src,
            float cellX,
            float cellY,
            float cellW,
            float cellH,
            PrintOptions.PrintSettings settings,
            float actualRatio) {
        int srcW = src.getWidth();
        int srcH = src.getHeight();
        canvas.save();
        canvas.clipRect(cellX, cellY, cellX + cellW, cellY + cellH);

        float drawW;
        float drawH;
        if (settings.sizingMode == PrintOptions.SizingMode.ACTUAL) {
            drawW = srcW * actualRatio;
            drawH = srcH * actualRatio;
        } else if (settings.sizingMode == PrintOptions.SizingMode.SHRINK) {
            float scale = Math.min(1f, Math.min(cellW / srcW, cellH / srcH));
            drawW = srcW * scale;
            drawH = srcH * scale;
        } else {
            float scale = Math.min(cellW / srcW, cellH / srcH);
            drawW = srcW * scale;
            drawH = srcH * scale;
        }

        float dx = cellX + (cellW - drawW) / 2f;
        float dy = cellY + (cellH - drawH) / 2f;
        Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        canvas.drawBitmap(src, null, new RectF(dx, dy, dx + drawW, dy + drawH), paint);
        canvas.restore();
    }

    private static Bitmap composeSheetBitmap(
            File source,
            boolean pdf,
            PrintOptions.ImposedSheet sheet,
            PrintOptions.PrintSettings settings,
            int sheetW,
            int sheetH,
            int marginPx,
            PdfRenderer sharedRenderer,
            Bitmap sharedImage,
            Map<String, Bitmap> pageCache) throws IOException {
        Bitmap result = Bitmap.createBitmap(sheetW, sheetH, Bitmap.Config.ARGB_8888);
        result.eraseColor(Color.WHITE);
        Canvas canvas = new Canvas(result);

        float innerX = marginPx;
        float innerY = marginPx;
        float innerW = sheetW - marginPx * 2f;
        float innerH = sheetH - marginPx * 2f;
        float gutter = (sheet.cols > 1 || sheet.rows > 1) ? Math.max(8f, marginPx * 0.65f) : 0f;
        float cellW = (innerW - gutter * (sheet.cols - 1)) / sheet.cols;
        float cellH = (innerH - gutter * (sheet.rows - 1)) / sheet.rows;
        float actualRatio = settings.sizingMode == PrintOptions.SizingMode.ACTUAL ? 0.92f : 1f;

        Paint borderPaint = new Paint();
        borderPaint.setStyle(Paint.Style.STROKE);
        borderPaint.setColor(0x55000000);
        borderPaint.setStrokeWidth(Math.max(1f, sheetW / 620f));

        for (int row = 0; row < sheet.rows; row++) {
            for (int col = 0; col < sheet.cols; col++) {
                int slotIdx = row * sheet.cols + col;
                int pageIdx = slotIdx < sheet.slots.size() ? sheet.slots.get(slotIdx) : -1;
                float cx = innerX + col * (cellW + gutter);
                float cy = innerY + row * (cellH + gutter);

                if (pageIdx >= 0) {
                    if (pdf) {
                        String key = pageIdx + "_" + Math.round(cellW) + "_" + Math.round(cellH);
                        Bitmap pageBmp = pageCache != null ? pageCache.get(key) : null;
                        if (pageBmp == null) {
                            pageBmp = renderPdfPageBitmap(sharedRenderer, pageIdx, Math.max(120, Math.round(cellW)), Math.max(120, Math.round(cellH)));
                            if (pageCache != null) pageCache.put(key, pageBmp);
                        }
                        drawBitmapInCell(canvas, pageBmp, cx, cy, cellW, cellH, settings, actualRatio);
                        if (pageCache == null) pageBmp.recycle();
                    } else if (sharedImage != null) {
                        drawBitmapInCell(canvas, sharedImage, cx, cy, cellW, cellH, settings, actualRatio);
                    }
                }

                boolean drawBorder = (settings.sizingMode == PrintOptions.SizingMode.MULTIPLE && settings.pagesPerSheet > 1 && settings.printPageBorder)
                        || (settings.sizingMode == PrintOptions.SizingMode.BOOKLET && settings.printPageBorder);
                if (drawBorder) {
                    canvas.drawRect(cx, cy, cx + cellW, cy + cellH, borderPaint);
                }
            }
        }
        return result;
    }

    private static void applyDithering(
            Bitmap bitmap,
            PrintOptions.PrintSettings settings,
            boolean monochromeHalftone) {
        int w = bitmap.getWidth();
        int h = bitmap.getHeight();
        int[] pixels = new int[w * h];
        bitmap.getPixels(pixels, 0, w, 0, 0, w, h);
        int bias = settings.contrastThreshold - 128;

        if (!monochromeHalftone) {
            for (int i = 0; i < pixels.length; i++) {
                int c = pixels[i];
                int gray = (((c >> 16) & 255) * 77 + ((c >> 8) & 255) * 150 + (c & 255) * 29) >> 8;
                int adj = Math.max(0, Math.min(255, gray - Math.round(bias * 0.5f)));
                pixels[i] = Color.rgb(adj, adj, adj);
            }
            bitmap.setPixels(pixels, 0, w, 0, 0, w, h);
            return;
        }

        if (settings.ditherMode == PrintOptions.DitherMode.FLOYD) {
            float[] lum = new float[w * h];
            for (int i = 0; i < pixels.length; i++) {
                int c = pixels[i];
                int gray = (((c >> 16) & 255) * 77 + ((c >> 8) & 255) * 150 + (c & 255) * 29) >> 8;
                lum[i] = Math.max(0, Math.min(255, gray - bias));
            }
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    int idx = y * w + x;
                    float oldVal = lum[idx];
                    float newVal = oldVal < 128f ? 0f : 255f;
                    float err = oldVal - newVal;
                    int out = newVal == 0f ? 0xFF101010 : Color.WHITE;
                    pixels[idx] = out;
                    if (x + 1 < w) lum[idx + 1] += err * (7f / 16f);
                    if (y + 1 < h) {
                        if (x - 1 >= 0) lum[idx + w - 1] += err * (3f / 16f);
                        lum[idx + w] += err * (5f / 16f);
                        if (x + 1 < w) lum[idx + w + 1] += err * (1f / 16f);
                    }
                }
            }
            bitmap.setPixels(pixels, 0, w, 0, 0, w, h);
            return;
        }

        for (int y = 0; y < h; y++) {
            int bayerRow = (y & 3) * 4;
            for (int x = 0; x < w; x++) {
                int idx = y * w + x;
                int c = pixels[idx];
                int gray = (((c >> 16) & 255) * 77 + ((c >> 8) & 255) * 150 + (c & 255) * 29) >> 8;
                int adj = Math.max(0, Math.min(255, gray - bias));
                int threshold = settings.ditherMode == PrintOptions.DitherMode.THRESHOLD
                        ? 128
                        : BAYER[bayerRow + (x & 3)] * 16 + 8;
                pixels[idx] = adj < threshold ? 0xFF101010 : Color.WHITE;
            }
        }
        bitmap.setPixels(pixels, 0, w, 0, 0, w, h);
    }

    public static Bitmap previewSheet(
            File source,
            boolean pdf,
            PrintOptions.ImposedSheet sheet,
            PrintOptions.PrintSettings settings,
            boolean monochromeHalftone) throws IOException {
        PrintOptions.PaperSize paper = settings.paperSize;
        int baseShort = 620;
        int baseLong = Math.round((float) baseShort * paper.height / paper.width);
        int previewW = sheet.landscape ? baseLong : baseShort;
        int previewH = sheet.landscape ? baseShort : baseLong;
        int marginPx = Math.round((float) FIT_MARGIN * baseShort / paper.width);

        ParcelFileDescriptor fd = null;
        PdfRenderer renderer = null;
        Bitmap image = null;
        try {
            if (pdf) {
                fd = ParcelFileDescriptor.open(source, ParcelFileDescriptor.MODE_READ_ONLY);
                renderer = new PdfRenderer(fd);
            } else {
                image = decodeImage(source, 1600);
            }
            Bitmap bmp = composeSheetBitmap(source, pdf, sheet, settings, previewW, previewH, marginPx, renderer, image, null);
            applyDithering(bmp, settings, monochromeHalftone);

            // Overlay printable margin & optional booklet fold line
            Canvas overlay = new Canvas(bmp);
            Paint guide = new Paint(Paint.ANTI_ALIAS_FLAG);
            guide.setStyle(Paint.Style.STROKE);
            guide.setColor(0x8800B8CC);
            guide.setStrokeWidth(2f);
            guide.setPathEffect(new DashPathEffect(new float[]{10f, 8f}, 0f));
            overlay.drawRect(marginPx, marginPx, previewW - marginPx, previewH - marginPx, guide);

            if (settings.sizingMode == PrintOptions.SizingMode.BOOKLET) {
                Paint fold = new Paint(Paint.ANTI_ALIAS_FLAG);
                fold.setStyle(Paint.Style.STROKE);
                fold.setColor(0xCCEA8C00);
                fold.setStrokeWidth(2.5f);
                fold.setPathEffect(new DashPathEffect(new float[]{12f, 8f}, 0f));
                overlay.drawLine(previewW / 2f, 8f, previewW / 2f, previewH - 8f, fold);
            }
            return bmp;
        } finally {
            if (image != null) image.recycle();
            if (renderer != null) renderer.close();
            if (fd != null) fd.close();
        }
    }

    private static byte[] packBitsRle(byte[] input) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(input.length / 4);
        int i = 0;
        while (i < input.length) {
            int runLen = 1;
            while (i + runLen < input.length && runLen < 128 && input[i + runLen] == input[i]) {
                runLen++;
            }
            if (runLen >= 3) {
                out.write((257 - runLen) & 0xff);
                out.write(input[i] & 0xff);
                i += runLen;
            } else {
                int litStart = i;
                int litLen = 0;
                while (i < input.length && litLen < 128) {
                    if (i + 2 < input.length && input[i] == input[i + 1] && input[i] == input[i + 2]) {
                        break;
                    }
                    i++;
                    litLen++;
                }
                out.write((litLen - 1) & 0xff);
                out.write(input, litStart, litLen);
            }
        }
        return out.toByteArray();
    }

    public static void encodeImposedJob(
            File source,
            boolean pdf,
            List<PrintOptions.ImposedSheet> sheets,
            int copies,
            PrintOptions.PrintSettings settings,
            File outputXqx,
            AtomicBoolean cancel,
            StageCallback onStage) throws IOException {
        PrintOptions.PaperSize paper = settings.paperSize;
        int sourceCode = settings.traySource.xqxCode;
        int totalSheets = sheets.size() * copies;
        int bytesPerRow = (paper.width + 7) / 8;

        int portraitRenderW = paper.width / 4;
        int portraitRenderH = paper.height / 4;
        int marginScaled = FIT_MARGIN / 4;

        Map<String, Bitmap> pageCache = new HashMap<>();
        Map<Integer, byte[]> sheetCache = new HashMap<>();
        ParcelFileDescriptor fd = null;
        PdfRenderer renderer = null;
        Bitmap image = null;

        try (DataOutputStream out = new DataOutputStream(new BufferedOutputStream(new FileOutputStream(outputXqx), 65536))) {
            if (pdf) {
                fd = ParcelFileDescriptor.open(source, ParcelFileDescriptor.MODE_READ_ONLY);
                renderer = new PdfRenderer(fd);
            } else {
                image = decodeImage(source, 3072);
            }

            out.write("@PJL JOB\n,XQX".getBytes(StandardCharsets.US_ASCII));
            out.writeInt(1);
            out.writeInt(0);

            int done = 0;
            for (int copy = 0; copy < copies; copy++) {
                for (int sIdx = 0; sIdx < sheets.size(); sIdx++) {
                    UsbPrinter.checkCancelled(cancel);
                    PrintOptions.ImposedSheet sheet = sheets.get(sIdx);
                    done++;
                    onStage.update("Rasterizing " + sheet.sideLabel + " (" + done + "/" + totalSheets + " @ 600 DPI)...");

                    byte[] compressedSheet = sheetCache.get(sIdx);
                    if (compressedSheet == null) {
                        int compW = sheet.landscape ? portraitRenderH : portraitRenderW;
                        int compH = sheet.landscape ? portraitRenderW : portraitRenderH;
                        Bitmap composed = composeSheetBitmap(
                                source, pdf, sheet, settings, compW, compH, marginScaled, renderer, image, pageCache);
                        Bitmap feedBitmap = composed;
                        if (sheet.landscape) {
                            Matrix m = new Matrix();
                            m.postRotate(90f);
                            feedBitmap = Bitmap.createBitmap(composed, 0, 0, compW, compH, m, true);
                            composed.recycle();
                        }
                        applyDithering(feedBitmap, settings, true);

                        int[] srcPixels = new int[portraitRenderW * portraitRenderH];
                        feedBitmap.getPixels(srcPixels, 0, portraitRenderW, 0, 0, portraitRenderW, portraitRenderH);
                        feedBitmap.recycle();

                        byte[] pbmPage = new byte[bytesPerRow * paper.height];
                        for (int y = 0; y < paper.height; y += BAND) {
                            UsbPrinter.checkCancelled(cancel);
                            int rows = Math.min(BAND, paper.height - y);
                            for (int r = 0; r < rows; r++) {
                                int fullY = y + r;
                                int sy = Math.min(portraitRenderH - 1, fullY >> 2);
                                int srcRowOffset = sy * portraitRenderW;
                                int dstRowOffset = fullY * bytesPerRow;
                                for (int x = 0; x < paper.width; x++) {
                                    int sx = Math.min(portraitRenderW - 1, x >> 2);
                                    int lum = srcPixels[srcRowOffset + sx] & 0xff;
                                    if (lum < 128) {
                                        pbmPage[dstRowOffset + (x >> 3)] |= (byte) (0x80 >> (x & 7));
                                    }
                                }
                            }
                        }
                        compressedSheet = packBitsRle(pbmPage);
                        sheetCache.put(sIdx, compressedSheet);
                    }

                    // XQX Start Page (type 3)
                    out.writeInt(3);
                    out.writeInt(6);
                    writeXqxItem(out, 0x2000000d, paper.paddedWidth);
                    writeXqxItem(out, 0x2000000f, paper.width);
                    writeXqxItem(out, 0x2000000e, paper.height);
                    writeXqxItem(out, 0x20000001, paper.xqxPaperCode);
                    writeXqxItem(out, 0x20000006, sourceCode);
                    writeXqxItem(out, 0x20000000, 1);

                    // XQX Data Packet (type 7)
                    out.writeInt(7);
                    out.writeInt(compressedSheet.length);
                    out.write(compressedSheet);

                    // XQX End Page (type 4)
                    out.writeInt(4);
                    out.writeInt(0);
                }
            }

            UsbPrinter.checkCancelled(cancel);
            onStage.update("Encoding & validating XQX stream...");
            out.writeInt(2);
            out.writeInt(0);
        } finally {
            for (Bitmap b : pageCache.values()) {
                if (b != null && !b.isRecycled()) b.recycle();
            }
            if (image != null) image.recycle();
            if (renderer != null) renderer.close();
            if (fd != null) fd.close();
        }

        XqxValidator.validate(outputXqx, totalSheets, paper.width, paper.height, paper.xqxPaperCode, sourceCode);
    }

    private static void writeXqxItem(DataOutputStream out, int key, int value) throws IOException {
        out.writeInt(key);
        out.writeInt(4);
        out.writeInt(value);
    }

    public static void createCalibrationPdf(File target, int pagesCount) throws IOException {
        PdfDocument document = new PdfDocument();
        String[] labels = {
                "Sheet 1: Halftone Ramp & Typography Verification",
                "Sheet 2: Duplex Back-Side Alignment & Margin Grid",
                "Sheet 3: Multi-Up Scaling & Booklet Folding Test",
                "Sheet 4: Fine Line Contrast & Reverse-Order Check"
        };
        try {
            for (int p = 0; p < pagesCount; p++) {
                PdfDocument.Page page = document.startPage(new PdfDocument.PageInfo.Builder(595, 842, p + 1).create());
                Canvas canvas = page.getCanvas();
                canvas.drawColor(Color.WHITE);
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
                paint.setColor(Color.BLACK);

                paint.setTextSize(26);
                paint.setTypeface(Typeface.DEFAULT_BOLD);
                canvas.drawText("M1005 OTG — Page " + (p + 1) + "/" + pagesCount, 45, 85, paint);

                paint.setTextSize(13);
                paint.setTypeface(Typeface.DEFAULT);
                canvas.drawText("HP LaserJet M1005 MFP • 600 DPI Monochrome Calibration Sheet", 45, 118, paint);
                canvas.drawText("Stream: foo2xqx / XQX • Offline USB Host Driver", 45, 142, paint);

                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(1.2f);
                canvas.drawRect(45, 175, 550, 745, paint);

                paint.setStyle(Paint.Style.FILL);
                paint.setColor(0xFFE5E7EB);
                paint.setTextSize(92);
                paint.setTypeface(Typeface.DEFAULT_BOLD);
                canvas.drawText(String.valueOf(p + 1), 455, 290, paint);

                for (int i = 0; i < 10; i++) {
                    paint.setColor(Color.rgb(i * 25, i * 25, i * 25));
                    canvas.drawRect(65 + i * 46, 215, 107 + i * 46, 285, paint);
                }

                paint.setColor(Color.BLACK);
                paint.setTextSize(15);
                canvas.drawText(labels[p % labels.length], 65, 335, paint);
                paint.setTypeface(Typeface.DEFAULT);
                paint.setTextSize(14);
                canvas.drawText("ABCDEFGHIJKLMNOPQRSTUVWXYZ  abcdefghijklmnopqrstuvwxyz", 65, 375, paint);
                canvas.drawText("0123456789  !@#$%^&*()  Paper: A4 / Letter  •  600 DPI", 65, 405, paint);

                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(1f);
                for (int i = 0; i < 10; i++) {
                    canvas.drawLine(65, 455 + i * 24, 530, 455 + i * 24, paint);
                }
                document.finishPage(page);
            }
            try (FileOutputStream out = new FileOutputStream(target)) {
                document.writeTo(out);
            }
        } finally {
            document.close();
        }
    }
}
