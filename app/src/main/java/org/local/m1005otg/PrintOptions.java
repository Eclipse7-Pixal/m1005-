package org.local.m1005otg;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;

public final class PrintOptions {
    public static final int WIDTH = 4960;
    public static final int HEIGHT = 7016;
    public static final int DPI = 600;
    public static final int MAX_PAGES = 50;

    public enum PaperSize {
        A4("A4", "210 x 297 mm", 4960, 7016, 4992, 9),
        LETTER("Letter", "8.5 x 11 in", 5100, 6600, 5120, 1);

        public final String label;
        public final String dimensionsLabel;
        public final int width;
        public final int height;
        public final int paddedWidth;
        public final int xqxPaperCode;

        PaperSize(String label, String dimensionsLabel, int width, int height, int paddedWidth, int xqxPaperCode) {
            this.label = label;
            this.dimensionsLabel = dimensionsLabel;
            this.width = width;
            this.height = height;
            this.paddedWidth = paddedWidth;
            this.xqxPaperCode = xqxPaperCode;
        }
    }

    public enum PageSelection {
        ALL, CURRENT, ODD, EVEN, CUSTOM
    }

    public enum SizingMode {
        FIT, ACTUAL, SHRINK, MULTIPLE, BOOKLET
    }

    public enum MultipleOrder {
        HORIZONTAL("Horizontal (L to R)"),
        HORIZONTAL_REVERSE("Horizontal Reverse (R to L)"),
        VERTICAL("Vertical (T to B)"),
        VERTICAL_REVERSE("Vertical Reverse");

        public final String label;

        MultipleOrder(String label) {
            this.label = label;
        }
    }

    public enum BookletSubset {
        BOTH("Both Sides"),
        FRONT("Front Only"),
        BACK("Back Only");

        public final String label;

        BookletSubset(String label) {
            this.label = label;
        }
    }

    public enum BookletBinding {
        LEFT("Left Binding"),
        RIGHT("Right Binding");

        public final String label;

        BookletBinding(String label) {
            this.label = label;
        }
    }

    public enum OrientationMode {
        AUTO("Auto"),
        PORTRAIT("Portrait"),
        LANDSCAPE("Landscape");

        public final String label;

        OrientationMode(String label) {
            this.label = label;
        }
    }

    public enum TraySource {
        AUTO("Auto Select (Code 7)", "Auto", 7),
        TRAY1("Main Cassette - Tray 1 (Code 1)", "Tray 1", 1),
        MANUAL("Priority / Manual Feed (Code 4)", "Manual", 4);

        public final String label;
        public final String shortLabel;
        public final int xqxCode;

        TraySource(String label, String shortLabel, int xqxCode) {
            this.label = label;
            this.shortLabel = shortLabel;
            this.xqxCode = xqxCode;
        }
    }

    public enum DuplexMode {
        SIMPLEX("One Side (Simplex)"),
        MANUAL_DUPLEX("Both Sides (Manual)");

        public final String label;

        DuplexMode(String label) {
            this.label = label;
        }
    }

    public enum DitherMode {
        BAYER("Bayer 4x4"),
        FLOYD("Floyd-Steinberg"),
        THRESHOLD("Threshold");

        public final String label;

        DitherMode(String label) {
            this.label = label;
        }
    }

    public static final class PrintSettings {
        public PaperSize paperSize = PaperSize.A4;
        public int copies = 1;
        public PageSelection pageSelection = PageSelection.ALL;
        public String customRange = "";
        public boolean reversePages = false;
        public SizingMode sizingMode = SizingMode.FIT;
        public int pagesPerSheet = 4;
        public MultipleOrder multipleOrder = MultipleOrder.HORIZONTAL;
        public boolean printPageBorder = true;
        public BookletSubset bookletSubset = BookletSubset.BOTH;
        public BookletBinding bookletBinding = BookletBinding.LEFT;
        public OrientationMode orientation = OrientationMode.AUTO;
        public TraySource traySource = TraySource.AUTO;
        public DuplexMode duplexMode = DuplexMode.SIMPLEX;
        public DitherMode ditherMode = DitherMode.BAYER;
        public int contrastThreshold = 128;

        public void reset() {
            paperSize = PaperSize.A4;
            copies = 1;
            pageSelection = PageSelection.ALL;
            customRange = "";
            reversePages = false;
            sizingMode = SizingMode.FIT;
            pagesPerSheet = 4;
            multipleOrder = MultipleOrder.HORIZONTAL;
            printPageBorder = true;
            bookletSubset = BookletSubset.BOTH;
            bookletBinding = BookletBinding.LEFT;
            orientation = OrientationMode.AUTO;
            traySource = TraySource.AUTO;
            duplexMode = DuplexMode.SIMPLEX;
            ditherMode = DitherMode.BAYER;
            contrastThreshold = 128;
        }
    }

    public static final class ImposedSheet {
        public final int sheetNumber;
        public final String sideLabel;
        public final boolean isBackSide;
        public final int cols;
        public final int rows;
        public final boolean landscape;
        public final List<Integer> slots; // -1 represents a blank slot

        public ImposedSheet(
                int sheetNumber,
                String sideLabel,
                boolean isBackSide,
                int cols,
                int rows,
                boolean landscape,
                List<Integer> slots) {
            this.sheetNumber = sheetNumber;
            this.sideLabel = sideLabel;
            this.isBackSide = isBackSide;
            this.cols = cols;
            this.rows = rows;
            this.landscape = landscape;
            this.slots = slots;
        }
    }

    private PrintOptions() {}

    public static List<Integer> parsePages(String value, int count) {
        if (count < 1) throw new IllegalArgumentException("Document has no pages");
        LinkedHashSet<Integer> result = new LinkedHashSet<>();
        String text = value == null ? "" : value.trim();
        if (text.isEmpty()) {
            if (count > MAX_PAGES) {
                throw new IllegalArgumentException("Maximum 50 pages per job. Please specify a page range.");
            }
            for (int i = 0; i < count; i++) result.add(i);
        } else {
            if (!text.matches("[0-9,\\-\\s]+")) {
                throw new IllegalArgumentException("Invalid page range format (expected e.g. 1-3, 5, 8-10)");
            }
            for (String part : text.split(",", -1)) {
                String[] range = part.trim().split("-", -1);
                if (range.length > 2 || range[0].trim().isEmpty()) {
                    throw new IllegalArgumentException("Invalid page range format (expected e.g. 1-3, 5, 8-10)");
                }
                int first;
                int last;
                try {
                    first = Integer.parseInt(range[0].trim());
                    last = range.length == 1 ? first : Integer.parseInt(range[1].trim());
                } catch (NumberFormatException e) {
                    throw new IllegalArgumentException("Invalid page range format (expected e.g. 1-3, 5, 8-10)");
                }
                if (first < 1 || last > count || first > last) {
                    throw new IllegalArgumentException("Page number is outside document page count");
                }
                if (last - first + 1 > MAX_PAGES) {
                    throw new IllegalArgumentException("Maximum 50 pages per print job");
                }
                for (int i = first; i <= last; i++) {
                    result.add(i - 1);
                    if (result.size() > MAX_PAGES) {
                        throw new IllegalArgumentException("Maximum 50 pages per print job");
                    }
                }
            }
        }
        return new ArrayList<>(result);
    }

    public static int copies(String value) {
        try {
            int count = Integer.parseInt(value.trim());
            if (count >= 1 && count <= 9) return count;
        } catch (RuntimeException ignored) {}
        throw new IllegalArgumentException("Copies must be between 1 and 9");
    }

    public static List<Integer> resolveSelectedPages(PrintSettings settings, int pageCount, int currentPage) {
        if (pageCount < 1) throw new IllegalArgumentException("Document has no pages");
        List<Integer> selected = new ArrayList<>();
        switch (settings.pageSelection) {
            case ALL:
                if (pageCount > MAX_PAGES) {
                    throw new IllegalArgumentException("Maximum 50 pages per job. Switch to Custom Range or Odd/Even.");
                }
                for (int i = 0; i < pageCount; i++) selected.add(i);
                break;
            case CURRENT:
                selected.add(Math.max(0, Math.min(pageCount - 1, currentPage)));
                break;
            case ODD:
                for (int i = 0; i < pageCount; i += 2) {
                    selected.add(i);
                    if (selected.size() > MAX_PAGES) {
                        throw new IllegalArgumentException("Maximum 50 pages per print job");
                    }
                }
                break;
            case EVEN:
                for (int i = 1; i < pageCount; i += 2) {
                    selected.add(i);
                    if (selected.size() > MAX_PAGES) {
                        throw new IllegalArgumentException("Maximum 50 pages per print job");
                    }
                }
                if (selected.isEmpty()) {
                    throw new IllegalArgumentException("No even pages exist in a 1-page document");
                }
                break;
            case CUSTOM:
                selected = parsePages(settings.customRange, pageCount);
                break;
        }
        if (settings.reversePages) {
            Collections.reverse(selected);
        }
        return selected;
    }

    public static boolean resolveSheetLandscape(PrintSettings settings, float firstPageAspect) {
        if (settings.orientation == OrientationMode.LANDSCAPE) return true;
        if (settings.orientation == OrientationMode.PORTRAIT) return false;
        if (settings.sizingMode == SizingMode.BOOKLET) return true;
        if (settings.sizingMode == SizingMode.MULTIPLE) {
            return settings.pagesPerSheet == 2 || settings.pagesPerSheet == 6;
        }
        return firstPageAspect > 1.05f;
    }

    public static List<ImposedSheet> buildImposedSheets(
            List<Integer> selectedPages, PrintSettings settings, float firstPageAspect) {
        boolean landscape = resolveSheetLandscape(settings, firstPageAspect);
        List<ImposedSheet> sheets = new ArrayList<>();

        if (settings.sizingMode == SizingMode.BOOKLET) {
            int n = selectedPages.size();
            int totalSlots = Math.max(4, ((n + 3) / 4) * 4);
            int numSignatures = totalSlots / 4;

            for (int s = 0; s < numSignatures; s++) {
                int frontLeftIdx = settings.bookletBinding == BookletBinding.LEFT ? totalSlots - 1 - 2 * s : 2 * s;
                int frontRightIdx = settings.bookletBinding == BookletBinding.LEFT ? 2 * s : totalSlots - 1 - 2 * s;
                int backLeftIdx = settings.bookletBinding == BookletBinding.LEFT ? 2 * s + 1 : totalSlots - 2 - 2 * s;
                int backRightIdx = settings.bookletBinding == BookletBinding.LEFT ? totalSlots - 2 - 2 * s : 2 * s + 1;

                int fl = frontLeftIdx >= 0 && frontLeftIdx < n ? selectedPages.get(frontLeftIdx) : -1;
                int fr = frontRightIdx >= 0 && frontRightIdx < n ? selectedPages.get(frontRightIdx) : -1;
                int bl = backLeftIdx >= 0 && backLeftIdx < n ? selectedPages.get(backLeftIdx) : -1;
                int br = backRightIdx >= 0 && backRightIdx < n ? selectedPages.get(backRightIdx) : -1;

                if (settings.bookletSubset == BookletSubset.BOTH || settings.bookletSubset == BookletSubset.FRONT) {
                    List<Integer> slots = new ArrayList<>(2);
                    slots.add(fl);
                    slots.add(fr);
                    sheets.add(new ImposedSheet(sheets.size() + 1, "Signature " + (s + 1) + " Front", false, 2, 1, landscape, slots));
                }
                if (settings.bookletSubset == BookletSubset.BOTH || settings.bookletSubset == BookletSubset.BACK) {
                    List<Integer> slots = new ArrayList<>(2);
                    slots.add(bl);
                    slots.add(br);
                    sheets.add(new ImposedSheet(sheets.size() + 1, "Signature " + (s + 1) + " Back", true, 2, 1, landscape, slots));
                }
            }
            return sheets;
        }

        if (settings.sizingMode == SizingMode.MULTIPLE && settings.pagesPerSheet > 1) {
            int perSheet = settings.pagesPerSheet;
            int cols = 1;
            int rows = 1;
            if (perSheet == 2) {
                cols = landscape ? 2 : 1;
                rows = landscape ? 1 : 2;
            } else if (perSheet == 4) {
                cols = 2;
                rows = 2;
            } else if (perSheet == 6) {
                cols = landscape ? 3 : 2;
                rows = landscape ? 2 : 3;
            }

            for (int i = 0; i < selectedPages.size(); i += perSheet) {
                int end = Math.min(i + perSheet, selectedPages.size());
                int count = end - i;
                List<Integer> ordered = new ArrayList<>(Collections.nCopies(cols * rows, -1));
                for (int idx = 0; idx < count; idx++) {
                    int col;
                    int row;
                    switch (settings.multipleOrder) {
                        case HORIZONTAL_REVERSE:
                            row = idx / cols;
                            col = cols - 1 - (idx % cols);
                            break;
                        case VERTICAL:
                            col = idx / rows;
                            row = idx % rows;
                            break;
                        case VERTICAL_REVERSE:
                            col = cols - 1 - (idx / rows);
                            row = idx % rows;
                            break;
                        case HORIZONTAL:
                        default:
                            row = idx / cols;
                            col = idx % cols;
                            break;
                    }
                    ordered.set(row * cols + col, selectedPages.get(i + idx));
                }
                sheets.add(new ImposedSheet(
                        sheets.size() + 1,
                        "Sheet " + (sheets.size() + 1) + " (" + perSheet + "-up)",
                        false,
                        cols,
                        rows,
                        landscape,
                        ordered));
            }
            return sheets;
        }

        for (int i = 0; i < selectedPages.size(); i++) {
            int pageIdx = selectedPages.get(i);
            List<Integer> single = new ArrayList<>(1);
            single.add(pageIdx);
            sheets.add(new ImposedSheet(
                    i + 1,
                    "Sheet " + (i + 1) + " (Page " + (pageIdx + 1) + ")",
                    false,
                    1,
                    1,
                    landscape,
                    single));
        }
        return sheets;
    }

    public static int estimateXqxBytes(int sheetCount, int copies, PrintSettings settings) {
        int rawPageBytes = ((settings.paperSize.width + 7) / 8) * settings.paperSize.height;
        double factor = settings.ditherMode == DitherMode.FLOYD ? 0.022
                : settings.ditherMode == DitherMode.BAYER ? 0.017 : 0.013;
        int perSheet = (int) Math.round(rawPageBytes * factor) + 128;
        return 20 + sheetCount * copies * perSheet;
    }
}
