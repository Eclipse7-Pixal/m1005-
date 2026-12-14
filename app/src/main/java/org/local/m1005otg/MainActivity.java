package org.local.m1005otg;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.ColorStateList;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.pdf.PdfRenderer;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public final class MainActivity extends Activity {
    private static final String VERSION = "0.2.0";
    private static final String ACTION_USB_PERMISSION = "org.local.m1005otg.USB_PERMISSION";
    private static final int OPEN_FILE = 10;
    private static final int SAVE_LOG = 11;

    private static final int BG_OBSIDIAN = 0xFF050507;
    private static final int CARD_BG = 0xFF0F1116;
    private static final int INSET_BG = 0xFF08090D;
    private static final int BORDER_SILVER = 0x2AE2E8F0;
    private static final int SILVER_WHITE = 0xFFE2E8F0;
    private static final int PURE_WHITE = 0xFFF8FAFC;
    private static final int EMERALD = 0xFF34D399;
    private static final int AMBER = 0xFFFBBF24;
    private static final int TEXT_PRIMARY = 0xFFF1F5F9;
    private static final int TEXT_MUTED = 0xFF94A3B8;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicBoolean cancel = new AtomicBoolean(false);
    private final StringBuilder records = new StringBuilder();
    private final PrintOptions.PrintSettings settings = new PrintOptions.PrintSettings();
    private String lastAutoInspectedDeviceKey = null;
    private String lastPermissionRequestedKey = null;

    private UsbManager usb;
    private File source;
    private boolean isPdf;
    private boolean busy;
    private int pageCount;
    private float firstPageAspect = 0.707f;
    private String documentName = "No document loaded";
    private int currentSourcePage = 0;
    private int activeSheetIndex = 0;
    private boolean monochromePreview = true;
    private List<PrintOptions.ImposedSheet> currentSheets = Collections.emptyList();

    private TextView deviceBadgeText;
    private TextView fileText;
    private TextView sheetInfoText;
    private TextView payloadEstimateText;
    private TextView stageText;
    private TextView bytesText;
    private TextView logText;
    private TextView contrastLabel;
    private TextView selectionSummaryText;
    private EditText customRangeInput;
    private EditText copiesInput;
    private ImageView previewView;
    private Bitmap previewBitmap;
    private ProgressBar progressBar;

    private Button connectButton;
    private Button selectButton;
    private Button testPageButton;
    private Button prevSheetButton;
    private Button nextSheetButton;
    private Button halftoneToggleButton;
    private Button printButton;
    private Button cancelButton;
    private LinearLayout multipleOptionsPanel;
    private LinearLayout bookletOptionsPanel;

    private static UsbDevice extractUsbDevice(Intent intent) {
        if (intent == null) return null;
        if (Build.VERSION.SDK_INT >= 33) {
            return intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice.class);
        }
        @SuppressWarnings("deprecation")
        UsbDevice dev = intent.getParcelableExtra(UsbManager.EXTRA_DEVICE);
        return dev;
    }

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            if (ACTION_USB_PERMISSION.equals(action)) {
                UsbDevice device = extractUsbDevice(intent);
                if (device == null) device = UsbPrinter.find(usb);
                boolean granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                        || (device != null && usb != null && usb.hasPermission(device));
                log(granted ? "USB permission granted for HP LaserJet M1005 MFP (03f0:3b17)" : "USB permission denied");
                refreshDeviceLabel();
                if (granted && device != null) {
                    lastAutoInspectedDeviceKey = device.getDeviceName();
                    inspectPrinter();
                }
            } else if (UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(action)) {
                UsbDevice device = extractUsbDevice(intent);
                log(UsbPrinter.scanDiagnostics(usb));
                if (device != null && device.getVendorId() == UsbPrinter.VENDOR && device.getProductId() == UsbPrinter.PRODUCT) {
                    log("HP LaserJet M1005 MFP attached: " + device.getDeviceName());
                }
                scanAndRefreshUsb(false);
            } else if (UsbManager.ACTION_USB_DEVICE_DETACHED.equals(action)) {
                UsbDevice device = extractUsbDevice(intent);
                if (device == null || (device.getVendorId() == UsbPrinter.VENDOR && device.getProductId() == UsbPrinter.PRODUCT)) {
                    cancel.set(true);
                    lastAutoInspectedDeviceKey = null;
                    lastPermissionRequestedKey = null;
                    refreshDeviceLabel();
                    log("Printer USB OTG disconnected");
                    stage("USB OTG disconnected");
                }
            }
        }
    };

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        usb = (UsbManager) getSystemService(USB_SERVICE);
        restoreRecords();
        buildUi();

        IntentFilter filter = new IntentFilter(ACTION_USB_PERMISSION);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
        ContextCompat.registerReceiver(this, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);

        log("M1005 OTG Studio v" + VERSION + " initialized (Android " + Build.VERSION.RELEASE + ", offline)");
        log(UsbPrinter.scanDiagnostics(usb));
        if (getIntent().getBooleanExtra("diagnosticSelfTest", false)) {
            runSelfTest();
        } else if (Intent.ACTION_SEND.equals(getIntent().getAction())) {
            handleShare(getIntent());
        }
        scanAndRefreshUsb(true);
    }

    @Override
    protected void onResume() {
        super.onResume();
        scanAndRefreshUsb(false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent.getBooleanExtra("diagnosticSelfTest", false)) {
            if (!busy) runSelfTest();
        } else if (UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(intent.getAction())) {
            log("USB_DEVICE_ATTACHED intent received");
            log(UsbPrinter.scanDiagnostics(usb));
        } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            if (busy) {
                Toast.makeText(this, "Please wait for active print job to finish", Toast.LENGTH_SHORT).show();
            } else {
                handleShare(intent);
            }
        }
        scanAndRefreshUsb(false);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private GradientDrawable cardBg(int fillColor, int strokeColor, int radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setStroke(dp(1), strokeColor);
        d.setCornerRadius(dp(radiusDp));
        return d;
    }

    private LinearLayout card() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackground(cardBg(CARD_BG, BORDER_SILVER, 16));
        box.setPadding(dp(16), dp(14), dp(16), dp(14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.setMargins(0, 0, 0, dp(12));
        box.setLayoutParams(lp);
        return box;
    }

    private LinearLayout.LayoutParams marginTop(int topDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.setMargins(0, dp(topDp), 0, 0);
        return lp;
    }

    private LinearLayout.LayoutParams marginRight(int rightDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
        lp.setMargins(0, 0, dp(rightDp), 0);
        return lp;
    }

    private TextView label(String text, int sp, int color, boolean bold) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextSize(sp);
        tv.setTextColor(color);
        if (bold) tv.setTypeface(null, Typeface.BOLD);
        return tv;
    }

    private Button styledButton(String text, int bgColor, int strokeColor, int textColor, boolean bold) {
        Button btn = new Button(this);
        btn.setText(text);
        btn.setAllCaps(false);
        btn.setTextSize(13);
        btn.setTextColor(textColor);
        if (bold) btn.setTypeface(null, Typeface.BOLD);
        btn.setBackground(cardBg(bgColor, strokeColor, 10));
        btn.setPadding(dp(14), dp(8), dp(14), dp(8));
        btn.setMinHeight(dp(42));
        return btn;
    }

    private Spinner darkSpinner(String[] items) {
        Spinner spinner = new Spinner(this);
        ArrayAdapter<String> adapter = new ArrayAdapter<String>(this, android.R.layout.simple_spinner_item, items) {
            @Override
            public View getView(int position, View convertView, android.view.ViewGroup parent) {
                TextView tv = (TextView) super.getView(position, convertView, parent);
                tv.setTextColor(TEXT_PRIMARY);
                tv.setTextSize(13);
                return tv;
            }
        };
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinner.setAdapter(adapter);
        spinner.setBackground(cardBg(INSET_BG, 0x22FFFFFF, 10));
        spinner.setPadding(dp(8), dp(6), dp(8), dp(6));
        return spinner;
    }

    private void buildUi() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG_OBSIDIAN);
        scroll.setFillViewport(true);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(16), dp(14), dp(16), dp(24));
        scroll.addView(root, new ScrollView.LayoutParams(-1, -2));
        setContentView(scroll);

        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            int top = insets.getSystemWindowInsetTop();
            int bottom = insets.getSystemWindowInsetBottom();
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                top = bars.top;
                bottom = bars.bottom;
            }
            root.setPadding(dp(16), dp(14) + top, dp(16), dp(24) + bottom);
            return insets;
        });

        // 1. TOP STATUS HEADER CARD
        LinearLayout headerCard = card();
        LinearLayout titleRow = new LinearLayout(this);
        titleRow.setOrientation(LinearLayout.HORIZONTAL);
        titleRow.setGravity(Gravity.CENTER_VERTICAL);

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        titleCol.addView(label("M1005 OTG Studio  v" + VERSION, 19, Color.WHITE, true));
        titleCol.addView(label("HP LaserJet M1005 MFP • Offline USB Host (03f0:3b17)", 12, TEXT_MUTED, false));
        titleRow.addView(titleCol, new LinearLayout.LayoutParams(0, -2, 1));

        ImageButton aboutBtn = new ImageButton(this);
        aboutBtn.setImageResource(android.R.drawable.ic_menu_info_details);
        aboutBtn.setColorFilter(SILVER_WHITE);
        aboutBtn.setBackground(cardBg(INSET_BG, BORDER_SILVER, 10));
        aboutBtn.setContentDescription("Open-Source Licenses");
        aboutBtn.setOnClickListener(v -> showAbout());
        titleRow.addView(aboutBtn, new LinearLayout.LayoutParams(dp(42), dp(42)));
        headerCard.addView(titleRow);

        LinearLayout usbStatusRow = new LinearLayout(this);
        usbStatusRow.setOrientation(LinearLayout.HORIZONTAL);
        usbStatusRow.setGravity(Gravity.CENTER_VERTICAL);
        usbStatusRow.setBackground(cardBg(INSET_BG, 0x1AFFFFFF, 12));
        usbStatusRow.setPadding(dp(12), dp(10), dp(12), dp(10));
        LinearLayout.LayoutParams usbLp = new LinearLayout.LayoutParams(-1, -2);
        usbLp.setMargins(0, dp(12), 0, 0);

        deviceBadgeText = label("Waiting for USB OTG Connection (03f0:3b17)...", 13, AMBER, true);
        usbStatusRow.addView(deviceBadgeText, new LinearLayout.LayoutParams(0, -2, 1));

        connectButton = styledButton("Refresh / Connect USB", 0x1AE2E8F0, 0x55E2E8F0, PURE_WHITE, true);
        connectButton.setOnClickListener(v -> connectOrTest());
        usbStatusRow.addView(connectButton);
        headerCard.addView(usbStatusRow, usbLp);
        root.addView(headerCard);

        // 2. CENTER SHEET PREVIEW CARD
        LinearLayout previewCard = card();
        LinearLayout docHeader = new LinearLayout(this);
        docHeader.setOrientation(LinearLayout.HORIZONTAL);
        docHeader.setGravity(Gravity.CENTER_VERTICAL);

        LinearLayout docInfo = new LinearLayout(this);
        docInfo.setOrientation(LinearLayout.VERTICAL);
        docInfo.addView(label("SHEET PREVIEW STUDIO", 13, PURE_WHITE, true));
        fileText = label(documentName, 12, TEXT_MUTED, false);
        docInfo.addView(fileText);
        docHeader.addView(docInfo, new LinearLayout.LayoutParams(0, -2, 1));

        testPageButton = styledButton("4-Page Test", 0x10FFFFFF, 0x24FFFFFF, TEXT_PRIMARY, false);
        testPageButton.setOnClickListener(v -> prepareTest());
        docHeader.addView(testPageButton, marginRight(8));

        selectButton = styledButton("Open File", 0x1AE2E8F0, 0x55E2E8F0, PURE_WHITE, true);
        selectButton.setOnClickListener(v -> {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.setType("*/*");
            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/pdf", "image/*"});
            i.addCategory(Intent.CATEGORY_OPENABLE);
            startActivityForResult(i, OPEN_FILE);
        });
        docHeader.addView(selectButton);
        previewCard.addView(docHeader);

        previewView = new ImageView(this);
        previewView.setBackgroundColor(0xFF06070B);
        previewView.setScaleType(ImageView.ScaleType.FIT_CENTER);
        previewView.setPadding(dp(8), dp(8), dp(8), dp(8));
        previewView.setContentDescription("Monochrome sheet preview");
        LinearLayout.LayoutParams pvLp = new LinearLayout.LayoutParams(-1, dp(290));
        pvLp.setMargins(0, dp(10), 0, dp(10));
        previewCard.addView(previewView, pvLp);

        LinearLayout sheetNavRow = new LinearLayout(this);
        sheetNavRow.setOrientation(LinearLayout.HORIZONTAL);
        sheetNavRow.setGravity(Gravity.CENTER_VERTICAL);

        prevSheetButton = styledButton("Prev", INSET_BG, 0x22FFFFFF, TEXT_PRIMARY, false);
        prevSheetButton.setOnClickListener(v -> {
            if (activeSheetIndex > 0) {
                activeSheetIndex--;
                renderActiveSheetPreview();
            }
        });
        sheetNavRow.addView(prevSheetButton);

        LinearLayout navCenter = new LinearLayout(this);
        navCenter.setOrientation(LinearLayout.VERTICAL);
        navCenter.setGravity(Gravity.CENTER);
        sheetInfoText = label("No Sheets", 12, PURE_WHITE, true);
        sheetInfoText.setGravity(Gravity.CENTER);
        payloadEstimateText = label("Est. XQX: --", 11, SILVER_WHITE, false);
        payloadEstimateText.setGravity(Gravity.CENTER);
        navCenter.addView(sheetInfoText);
        navCenter.addView(payloadEstimateText);
        sheetNavRow.addView(navCenter, new LinearLayout.LayoutParams(0, -2, 1));

        nextSheetButton = styledButton("Next", INSET_BG, 0x22FFFFFF, TEXT_PRIMARY, false);
        nextSheetButton.setOnClickListener(v -> {
            if (activeSheetIndex < currentSheets.size() - 1) {
                activeSheetIndex++;
                renderActiveSheetPreview();
            }
        });
        sheetNavRow.addView(nextSheetButton);

        halftoneToggleButton = styledButton("Halftone", INSET_BG, BORDER_SILVER, SILVER_WHITE, false);
        halftoneToggleButton.setOnClickListener(v -> {
            monochromePreview = !monochromePreview;
            halftoneToggleButton.setText(monochromePreview ? "Halftone" : "Grayscale");
            renderActiveSheetPreview();
        });
        LinearLayout.LayoutParams htLp = new LinearLayout.LayoutParams(-2, -2);
        htLp.setMargins(dp(8), 0, 0, 0);
        sheetNavRow.addView(halftoneToggleButton, htLp);

        previewCard.addView(sheetNavRow);
        root.addView(previewCard);

        // 3. ACROBAT-STYLE PRINT SETTINGS CARD
        LinearLayout settingsCard = card();
        settingsCard.addView(label("PRINT SETTINGS (ACROBAT WORKFLOW)", 13, Color.WHITE, true));

        // Page Selection
        settingsCard.addView(sectionTitle("Pages to Print"));
        String[] pageModes = {"All Pages", "Current Page", "Odd Pages Only", "Even Pages Only", "Custom Range"};
        Spinner pageModeSpinner = darkSpinner(pageModes);
        pageModeSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.pageSelection = PrintOptions.PageSelection.values()[pos];
                customRangeInput.setVisibility(settings.pageSelection == PrintOptions.PageSelection.CUSTOM ? View.VISIBLE : View.GONE);
                recomputeImposition(true);
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        settingsCard.addView(pageModeSpinner);

        customRangeInput = new EditText(this);
        customRangeInput.setHint("e.g. 1-3, 5, 8-10");
        customRangeInput.setHintTextColor(0xFF64748B);
        customRangeInput.setTextColor(Color.WHITE);
        customRangeInput.setTextSize(14);
        customRangeInput.setSingleLine(true);
        customRangeInput.setBackground(cardBg(INSET_BG, 0x22FFFFFF, 10));
        customRangeInput.setPadding(dp(12), dp(10), dp(12), dp(10));
        customRangeInput.setFilters(new InputFilter[]{new InputFilter.LengthFilter(128)});
        customRangeInput.setVisibility(View.GONE);
        customRangeInput.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) {}
            @Override
            public void afterTextChanged(Editable s) {
                settings.customRange = s.toString();
                recomputeImposition(true);
            }
        });
        settingsCard.addView(customRangeInput, marginTop(8));

        CheckBox reverseCheck = new CheckBox(this);
        reverseCheck.setText("Reverse Pages (ideal for face-up M1005 tray)");
        reverseCheck.setTextColor(TEXT_PRIMARY);
        reverseCheck.setTextSize(13);
        reverseCheck.setButtonTintList(ColorStateList.valueOf(SILVER_WHITE));
        reverseCheck.setOnCheckedChangeListener((b, checked) -> {
            settings.reversePages = checked;
            recomputeImposition(true);
        });
        settingsCard.addView(reverseCheck);

        selectionSummaryText = label("", 11, TEXT_MUTED, false);
        settingsCard.addView(selectionSummaryText);

        // Page Sizing & Handling
        settingsCard.addView(sectionTitle("Page Sizing & Handling"));
        String[] sizingModes = {"Fit to Printable Area", "Actual Size (100%)", "Shrink Oversized Pages", "Multiple Pages per Sheet", "Booklet Printing"};
        Spinner sizingSpinner = darkSpinner(sizingModes);
        sizingSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.sizingMode = PrintOptions.SizingMode.values()[pos];
                multipleOptionsPanel.setVisibility(settings.sizingMode == PrintOptions.SizingMode.MULTIPLE ? View.VISIBLE : View.GONE);
                bookletOptionsPanel.setVisibility(settings.sizingMode == PrintOptions.SizingMode.BOOKLET ? View.VISIBLE : View.GONE);
                recomputeImposition(true);
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        settingsCard.addView(sizingSpinner);

        // Multiple options sub-panel
        multipleOptionsPanel = new LinearLayout(this);
        multipleOptionsPanel.setOrientation(LinearLayout.VERTICAL);
        multipleOptionsPanel.setBackground(cardBg(INSET_BG, 0x1AFFFFFF, 10));
        multipleOptionsPanel.setPadding(dp(10), dp(10), dp(10), dp(10));
        multipleOptionsPanel.setVisibility(View.GONE);
        LinearLayout.LayoutParams mpLp = new LinearLayout.LayoutParams(-1, -2);
        mpLp.setMargins(0, dp(8), 0, 0);

        Spinner perSheetSpinner = darkSpinner(new String[]{"1 per sheet", "2 per sheet", "4 per sheet", "6 per sheet"});
        perSheetSpinner.setSelection(2);
        perSheetSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                int[] counts = {1, 2, 4, 6};
                settings.pagesPerSheet = counts[pos];
                recomputeImposition(true);
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        multipleOptionsPanel.addView(perSheetSpinner);

        Spinner orderSpinner = darkSpinner(new String[]{
                "Order: Horizontal (L to R)",
                "Order: Horizontal Reverse (R to L)",
                "Order: Vertical (T to B)",
                "Order: Vertical Reverse"
        });
        orderSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.multipleOrder = PrintOptions.MultipleOrder.values()[pos];
                recomputeImposition(true);
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        multipleOptionsPanel.addView(orderSpinner, marginTop(6));

        CheckBox borderCheck = new CheckBox(this);
        borderCheck.setText("Print Page Borders");
        borderCheck.setChecked(true);
        borderCheck.setTextColor(TEXT_PRIMARY);
        borderCheck.setTextSize(12);
        borderCheck.setButtonTintList(ColorStateList.valueOf(SILVER_WHITE));
        borderCheck.setOnCheckedChangeListener((b, checked) -> {
            settings.printPageBorder = checked;
            renderActiveSheetPreview();
        });
        multipleOptionsPanel.addView(borderCheck);
        settingsCard.addView(multipleOptionsPanel, mpLp);

        // Booklet options sub-panel
        bookletOptionsPanel = new LinearLayout(this);
        bookletOptionsPanel.setOrientation(LinearLayout.VERTICAL);
        bookletOptionsPanel.setBackground(cardBg(INSET_BG, BORDER_SILVER, 10));
        bookletOptionsPanel.setPadding(dp(10), dp(10), dp(10), dp(10));
        bookletOptionsPanel.setVisibility(View.GONE);
        LinearLayout.LayoutParams bpLp = new LinearLayout.LayoutParams(-1, -2);
        bpLp.setMargins(0, dp(8), 0, 0);

        Spinner subsetSpinner = darkSpinner(new String[]{"Subset: Both Sides", "Subset: Front Side Only", "Subset: Back Side Only"});
        subsetSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.bookletSubset = PrintOptions.BookletSubset.values()[pos];
                recomputeImposition(true);
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        bookletOptionsPanel.addView(subsetSpinner);

        Spinner bindingSpinner = darkSpinner(new String[]{"Binding: Left", "Binding: Right"});
        bindingSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.bookletBinding = PrintOptions.BookletBinding.values()[pos];
                recomputeImposition(true);
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        bookletOptionsPanel.addView(bindingSpinner, marginTop(6));
        settingsCard.addView(bookletOptionsPanel, bpLp);

        // Orientation, Paper, Copies, Tray, Duplex
        settingsCard.addView(sectionTitle("Orientation, Paper & Tray"));
        LinearLayout paperRow = new LinearLayout(this);
        paperRow.setOrientation(LinearLayout.HORIZONTAL);
        Spinner paperSpinner = darkSpinner(new String[]{"A4 (210x297mm)", "Letter (8.5x11in)"});
        paperSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.paperSize = PrintOptions.PaperSize.values()[pos];
                recomputeImposition(true);
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        paperRow.addView(paperSpinner, new LinearLayout.LayoutParams(0, -2, 2));

        copiesInput = new EditText(this);
        copiesInput.setText("1");
        copiesInput.setHint("Copies");
        copiesInput.setTextColor(Color.WHITE);
        copiesInput.setGravity(Gravity.CENTER);
        copiesInput.setInputType(InputType.TYPE_CLASS_NUMBER);
        copiesInput.setFilters(new InputFilter[]{new InputFilter.LengthFilter(1)});
        copiesInput.setBackground(cardBg(INSET_BG, 0x22FFFFFF, 10));
        copiesInput.setPadding(dp(8), dp(8), dp(8), dp(8));
        copiesInput.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) {}
            @Override
            public void afterTextChanged(Editable s) {
                try {
                    settings.copies = PrintOptions.copies(s.toString());
                } catch (Exception ignored) {}
                updateSummaryTexts();
            }
        });
        LinearLayout.LayoutParams cpLp = new LinearLayout.LayoutParams(0, -2, 1);
        cpLp.setMargins(dp(8), 0, 0, 0);
        paperRow.addView(copiesInput, cpLp);
        settingsCard.addView(paperRow);

        Spinner orientationSpinner = darkSpinner(new String[]{"Orientation: Auto", "Orientation: Portrait", "Orientation: Landscape"});
        orientationSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.orientation = PrintOptions.OrientationMode.values()[pos];
                recomputeImposition(true);
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        settingsCard.addView(orientationSpinner, marginTop(8));

        Spinner traySpinner = darkSpinner(new String[]{
                "Tray: Auto Select (Code 7)",
                "Tray: Main Cassette - Tray 1 (Code 1)",
                "Tray: Priority / Manual Feed (Code 4)"
        });
        traySpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.traySource = PrintOptions.TraySource.values()[pos];
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        settingsCard.addView(traySpinner, marginTop(8));

        Spinner duplexSpinner = darkSpinner(new String[]{"Two-Sided: One Side (Simplex)", "Two-Sided: Both Sides (Manual Duplex)"});
        duplexSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.duplexMode = PrintOptions.DuplexMode.values()[pos];
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        settingsCard.addView(duplexSpinner, marginTop(8));

        settingsCard.addView(label(
                "Note: Physical M1005 feeds from its main cassette and priority slot; two-sided jobs prompt for manual flipping.",
                11, TEXT_MUTED, false));

        // Halftone & Contrast
        settingsCard.addView(sectionTitle("Dithering & Contrast"));
        Spinner ditherSpinner = darkSpinner(new String[]{"Dither: Bayer 4x4", "Dither: Floyd-Steinberg", "Dither: Threshold"});
        ditherSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> p, View v, int pos, long id) {
                settings.ditherMode = PrintOptions.DitherMode.values()[pos];
                renderActiveSheetPreview();
                updateSummaryTexts();
            }
            @Override public void onNothingSelected(AdapterView<?> p) {}
        });
        settingsCard.addView(ditherSpinner);

        contrastLabel = label("Contrast Threshold: 128", 12, TEXT_MUTED, false);
        contrastLabel.setPadding(0, dp(8), 0, dp(2));
        settingsCard.addView(contrastLabel);

        SeekBar contrastBar = new SeekBar(this);
        contrastBar.setMax(160); // maps 48..208
        contrastBar.setProgress(80); // 48 + 80 = 128
        contrastBar.setProgressTintList(ColorStateList.valueOf(SILVER_WHITE));
        contrastBar.setThumbTintList(ColorStateList.valueOf(PURE_WHITE));
        contrastBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                settings.contrastThreshold = 48 + progress;
                contrastLabel.setText("Contrast Threshold: " + settings.contrastThreshold);
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {}
            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {
                renderActiveSheetPreview();
            }
        });
        settingsCard.addView(contrastBar);

        // PRINT CTA & TELEMETRY PROGRESS
        LinearLayout actionRow = new LinearLayout(this);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams actLp = new LinearLayout.LayoutParams(-1, -2);
        actLp.setMargins(0, dp(14), 0, 0);

        printButton = styledButton("PRINT VIA USB OTG", SILVER_WHITE, PURE_WHITE, BG_OBSIDIAN, true);
        printButton.setTextSize(14);
        printButton.setOnClickListener(v -> confirmPrint());
        actionRow.addView(printButton, new LinearLayout.LayoutParams(0, dp(48), 1));

        cancelButton = styledButton("Cancel", 0x26EF4444, 0x66EF4444, 0xFFFCA5A5, true);
        cancelButton.setOnClickListener(v -> {
            cancel.set(true);
            log("Cancellation requested; waiting for active transfer step");
        });
        LinearLayout.LayoutParams cLp = new LinearLayout.LayoutParams(-2, dp(48));
        cLp.setMargins(dp(8), 0, 0, 0);
        actionRow.addView(cancelButton, cLp);
        settingsCard.addView(actionRow, actLp);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setIndeterminate(true);
        progressBar.setProgressTintList(ColorStateList.valueOf(PURE_WHITE));
        progressBar.setVisibility(View.GONE);
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(-1, dp(6));
        pbLp.setMargins(0, dp(10), 0, 0);
        settingsCard.addView(progressBar, pbLp);

        LinearLayout stageRow = new LinearLayout(this);
        stageRow.setOrientation(LinearLayout.HORIZONTAL);
        stageText = label("Idle — Ready for USB OTG print job", 12, SILVER_WHITE, false);
        bytesText = label("", 11, TEXT_MUTED, false);
        stageRow.addView(stageText, new LinearLayout.LayoutParams(0, -2, 1));
        stageRow.addView(bytesText);
        settingsCard.addView(stageRow, marginTop(8));
        root.addView(settingsCard);

        // 4. DIAGNOSTIC LOG CARD
        LinearLayout logCard = card();
        LinearLayout logHeader = new LinearLayout(this);
        logHeader.setOrientation(LinearLayout.HORIZONTAL);
        logHeader.setGravity(Gravity.CENTER_VERTICAL);
        logHeader.addView(label("USB & XQX DIAGNOSTIC LOG", 12, TEXT_PRIMARY, true), new LinearLayout.LayoutParams(0, -2, 1));

        Button selfTestBtn = styledButton("Self-Test", INSET_BG, 0x22FFFFFF, TEXT_PRIMARY, false);
        selfTestBtn.setOnClickListener(v -> runSelfTest());
        logHeader.addView(selfTestBtn, marginRight(8));

        Button exportBtn = styledButton("Export Log", INSET_BG, 0x22FFFFFF, TEXT_PRIMARY, false);
        exportBtn.setOnClickListener(v -> {
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_TITLE, "M1005-diagnostic.txt");
            i.addCategory(Intent.CATEGORY_OPENABLE);
            startActivityForResult(i, SAVE_LOG);
        });
        logHeader.addView(exportBtn);
        logCard.addView(logHeader);

        logText = label(records.toString(), 11, TEXT_MUTED, false);
        logText.setTypeface(Typeface.MONOSPACE);
        logText.setTextIsSelectable(true);
        logText.setBackground(cardBg(0xFF06070B, 0x18FFFFFF, 10));
        logText.setPadding(dp(10), dp(10), dp(10), dp(10));
        LinearLayout.LayoutParams ltLp = new LinearLayout.LayoutParams(-1, -2);
        ltLp.setMargins(0, dp(10), 0, 0);
        logCard.addView(logText, ltLp);
        root.addView(logCard);

        updateButtons();
    }

    private TextView sectionTitle(String text) {
        TextView tv = label(text.toUpperCase(Locale.ROOT), 11, SILVER_WHITE, true);
        tv.setPadding(0, dp(12), 0, dp(6));
        return tv;
    }

    private void log(String value) {
        runOnUiThread(() -> {
            if (isDestroyed()) return;
            records.append(new SimpleDateFormat("HH:mm:ss", Locale.ROOT).format(new Date()))
                    .append("  ").append(value).append('\n');
            if (records.length() > 16000) records.delete(0, records.length() - 12000);
            if (logText != null) logText.setText(records.toString());
            try (OutputStream out = new FileOutputStream(new File(getFilesDir(), "diagnostic.txt"))) {
                out.write(records.toString().getBytes(StandardCharsets.UTF_8));
            } catch (IOException ignored) {}
        });
    }

    private void restoreRecords() {
        File file = new File(getFilesDir(), "diagnostic.txt");
        if (!file.isFile() || file.length() > 32768) return;
        try (InputStream in = new FileInputStream(file); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            records.append(new String(out.toByteArray(), StandardCharsets.UTF_8));
        } catch (IOException ignored) {}
    }

    private void stage(String value) {
        runOnUiThread(() -> {
            if (!isDestroyed() && stageText != null) stageText.setText(value);
        });
    }

    private void updateButtons() {
        if (printButton == null) return;
        connectButton.setEnabled(!busy);
        selectButton.setEnabled(!busy);
        testPageButton.setEnabled(!busy);
        printButton.setEnabled(!busy && source != null && !currentSheets.isEmpty());
        printButton.setAlpha(printButton.isEnabled() ? 1f : 0.4f);
        cancelButton.setVisibility(busy ? View.VISIBLE : View.GONE);
        progressBar.setVisibility(busy ? View.VISIBLE : View.GONE);
        prevSheetButton.setEnabled(!busy && activeSheetIndex > 0);
        nextSheetButton.setEnabled(!busy && activeSheetIndex < currentSheets.size() - 1);
        if (busy) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void task(Runnable body) {
        if (busy) return;
        busy = true;
        cancel.set(false);
        updateButtons();
        worker.execute(() -> {
            try {
                body.run();
            } finally {
                runOnUiThread(() -> {
                    if (!isDestroyed()) {
                        busy = false;
                        updateButtons();
                    }
                });
            }
        });
    }

    private void failure(Exception e) {
        String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        log("ERROR: " + msg);
        stage(msg);
    }

    private void refreshDeviceLabel() {
        UsbDevice device = UsbPrinter.find(usb);
        if (device == null) {
            deviceBadgeText.setText("Waiting for USB OTG Connection (03f0:3b17)...");
            deviceBadgeText.setTextColor(AMBER);
            connectButton.setText("Refresh / Connect USB");
        } else if (usb.hasPermission(device)) {
            deviceBadgeText.setText("Connected: HP LaserJet M1005 MFP (03f0:3b17)");
            deviceBadgeText.setTextColor(EMERALD);
            connectButton.setText("Test USB & Printer");
        } else {
            deviceBadgeText.setText("M1005 Detected (03f0:3b17) — Awaiting Permission");
            deviceBadgeText.setTextColor(AMBER);
            connectButton.setText("Authorize USB");
        }
    }

    private void requestUsbPermission(UsbDevice device) {
        Intent permissionIntent = new Intent(ACTION_USB_PERMISSION);
        permissionIntent.setPackage(getPackageName());
        int flags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        PendingIntent pendingIntent = PendingIntent.getBroadcast(this, 0, permissionIntent, flags);
        log("Requesting USB host permission for " + device.getDeviceName() + " (03f0:3b17)");
        usb.requestPermission(device, pendingIntent);
    }

    private void scanAndRefreshUsb(boolean autoRequestIfNeeded) {
        refreshDeviceLabel();
        UsbDevice device = UsbPrinter.find(usb);
        if (device == null) {
            lastAutoInspectedDeviceKey = null;
            return;
        }
        String key = device.getDeviceName();
        if (usb.hasPermission(device)) {
            if (!key.equals(lastAutoInspectedDeviceKey) && !busy) {
                lastAutoInspectedDeviceKey = key;
                inspectPrinter();
            }
        } else if (autoRequestIfNeeded && !key.equals(lastPermissionRequestedKey)) {
            lastPermissionRequestedKey = key;
            requestUsbPermission(device);
        }
    }

    private void connectOrTest() {
        log(UsbPrinter.scanDiagnostics(usb));
        UsbDevice device = UsbPrinter.find(usb);
        refreshDeviceLabel();
        if (device == null) {
            log("HP LaserJet M1005 MFP (03f0:3b17) not detected; check OTG adapter and printer power");
            stage("Waiting for USB OTG Connection (03f0:3b17)...");
            return;
        }
        log("USB matched: " + device.getDeviceName() + ", authorized=" + usb.hasPermission(device));
        if (!usb.hasPermission(device)) {
            lastPermissionRequestedKey = device.getDeviceName();
            requestUsbPermission(device);
        } else {
            lastAutoInspectedDeviceKey = device.getDeviceName();
            inspectPrinter();
        }
    }

    private void inspectPrinter() {
        task(() -> {
            try {
                UsbDevice device = UsbPrinter.find(usb);
                if (device == null) throw new IOException("HP LaserJet M1005 MFP is disconnected");
                try (UsbPrinter printer = new UsbPrinter(usb, device)) {
                    log("Claimed USB printer interface (no print data sent); " + printer.description());
                    runOnUiThread(() -> {
                        if (!isDestroyed()) {
                            deviceBadgeText.setText("Connected: HP LaserJet M1005 MFP (03f0:3b17)");
                            deviceBadgeText.setTextColor(EMERALD);
                        }
                    });
                    printer.checkLink();
                    log("IEEE 1284 ID: " + printer.deviceId());
                    int bits = printer.status();
                    String detail = printer.statusDetail(bits);
                    log("Status: " + detail);
                    stage(detail);
                }
            } catch (Exception e) {
                failure(e);
            }
        });
    }

    private void recomputeImposition(boolean resetSheetIndex) {
        if (source == null || pageCount < 1) {
            currentSheets = Collections.emptyList();
            selectionSummaryText.setText("");
            updateSummaryTexts();
            updateButtons();
            return;
        }
        try {
            List<Integer> selected = PrintOptions.resolveSelectedPages(settings, pageCount, currentSourcePage);
            currentSheets = PrintOptions.buildImposedSheets(selected, settings, firstPageAspect);
            if (resetSheetIndex) activeSheetIndex = 0;
            if (activeSheetIndex >= currentSheets.size()) {
                activeSheetIndex = Math.max(0, currentSheets.size() - 1);
            }
            selectionSummaryText.setText("Selected: " + selected.size() + " page(s) -> " + currentSheets.size() + " sheet(s)");
            selectionSummaryText.setTextColor(TEXT_MUTED);
            renderActiveSheetPreview();
        } catch (IllegalArgumentException e) {
            currentSheets = Collections.emptyList();
            selectionSummaryText.setText(e.getMessage());
            selectionSummaryText.setTextColor(AMBER);
        }
        updateSummaryTexts();
        updateButtons();
    }

    private void updateSummaryTexts() {
        if (source == null || currentSheets.isEmpty()) {
            sheetInfoText.setText("No Sheets");
            payloadEstimateText.setText("Est. XQX: --");
            return;
        }
        PrintOptions.ImposedSheet sheet = currentSheets.get(activeSheetIndex);
        sheetInfoText.setText("Sheet " + (activeSheetIndex + 1) + " of " + currentSheets.size() + " • " + sheet.sideLabel);
        int est = PrintOptions.estimateXqxBytes(currentSheets.size(), settings.copies, settings);
        String estLabel = est < 1024 * 1024
                ? String.format(Locale.US, "%.1f KB", est / 1024f)
                : String.format(Locale.US, "%.2f MB", est / (1024f * 1024f));
        payloadEstimateText.setText("Est. XQX: ~" + estLabel + " (" + settings.paperSize.label + ")");
    }

    private void renderActiveSheetPreview() {
        if (source == null || currentSheets.isEmpty()) return;
        final File target = source;
        final boolean pdf = isPdf;
        final PrintOptions.ImposedSheet sheet = currentSheets.get(activeSheetIndex);
        final boolean mono = monochromePreview;
        worker.execute(() -> {
            try {
                Bitmap bmp = RasterJob.previewSheet(target, pdf, sheet, settings, mono);
                runOnUiThread(() -> {
                    if (isDestroyed()) {
                        bmp.recycle();
                        return;
                    }
                    Bitmap old = previewBitmap;
                    previewBitmap = bmp;
                    previewView.setImageBitmap(bmp);
                    if (old != null) old.recycle();
                    updateSummaryTexts();
                    updateButtons();
                });
            } catch (Exception e) {
                failure(e);
            }
        });
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (result != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        if (request == OPEN_FILE) {
            importFile(uri);
        } else if (request == SAVE_LOG) {
            try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                if (out == null) throw new IOException("Unable to export diagnostic log");
                String header = "M1005 OTG Studio " + VERSION + "\nAndroid " + Build.VERSION.RELEASE + " / " + Build.MODEL + "\n";
                out.write((header + records).getBytes(StandardCharsets.UTF_8));
                Toast.makeText(this, "Diagnostic log exported", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                failure(e);
            }
        }
    }

    private void handleShare(Intent intent) {
        @SuppressWarnings("deprecation")
        Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri != null) importFile(uri);
    }

    private void importFile(Uri uri) {
        task(() -> {
            File imported = null;
            try {
                stage("Reading selected document...");
                String name = "Shared Document";
                try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                }
                imported = new File(getCacheDir(), "import-" + UUID.randomUUID() + ".bin");
                try (InputStream in = getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(imported)) {
                    if (in == null) throw new IOException("Unable to open selected file");
                    byte[] buf = new byte[65536];
                    long total = 0;
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        UsbPrinter.checkCancelled(cancel);
                        total += n;
                        if (total > 64L * 1024 * 1024) {
                            throw new IOException("File exceeds 64 MB limit. Please compress or split it.");
                        }
                        out.write(buf, 0, n);
                    }
                }
                boolean pdf;
                try (InputStream in = new FileInputStream(imported)) {
                    byte[] h = new byte[5];
                    pdf = in.read(h) == 5 && new String(h, StandardCharsets.US_ASCII).equals("%PDF-");
                }
                int count = 1;
                if (pdf) {
                    try (ParcelFileDescriptor fd = ParcelFileDescriptor.open(imported, ParcelFileDescriptor.MODE_READ_ONLY);
                         PdfRenderer r = new PdfRenderer(fd)) {
                        count = r.getPageCount();
                    }
                } else {
                    Bitmap check = RasterJob.decodeImage(imported, 512);
                    check.recycle();
                }
                float aspect = RasterJob.getFirstPageAspect(imported, pdf);
                setDocument(imported, pdf, count, aspect, name);
                imported = null;
            } catch (Exception e) {
                failure(e);
            } finally {
                if (imported != null) imported.delete();
            }
        });
    }

    private void setDocument(File file, boolean pdf, int count, float aspect, String name) {
        runOnUiThread(() -> {
            if (isDestroyed()) {
                file.delete();
                return;
            }
            File old = source;
            source = file;
            isPdf = pdf;
            pageCount = count;
            firstPageAspect = aspect;
            documentName = name;
            currentSourcePage = 0;
            activeSheetIndex = 0;
            if (old != null && !old.equals(file)) old.delete();
            fileText.setText(name + " • " + count + " page(s)");
            stageText.setText("Document ready");
            log("Loaded document: " + name + ", " + count + " page(s)");
            recomputeImposition(true);
        });
    }

    private void prepareTest() {
        task(() -> {
            try {
                stage("Generating 4-page 600 DPI calibration PDF...");
                File file = new File(getCacheDir(), "calibration-" + UUID.randomUUID() + ".pdf");
                RasterJob.createCalibrationPdf(file, 4);
                float aspect = RasterJob.getFirstPageAspect(file, true);
                setDocument(file, true, 4, aspect, "M1005-Calibration-4Page.pdf");
            } catch (Exception e) {
                failure(e);
            }
        });
    }

    private void confirmPrint() {
        if (source == null || busy || currentSheets.isEmpty()) return;
        UsbDevice device = UsbPrinter.find(usb);
        if (device == null || !usb.hasPermission(device)) {
            connectOrTest();
            return;
        }
        try {
            int copies = PrintOptions.copies(copiesInput.getText().toString());
            settings.copies = copies;
            if (currentSheets.size() * copies > PrintOptions.MAX_PAGES) {
                throw new IllegalArgumentException("Maximum 50 physical sheets per job");
            }
            int total = currentSheets.size() * copies;
            new AlertDialog.Builder(this)
                    .setTitle("Send Print Job to M1005?")
                    .setMessage(currentSheets.size() + " sheet(s) x " + copies + " copy(ies) = " + total
                            + " physical sheet(s) on " + settings.paperSize.label
                            + " (" + settings.traySource.shortLabel + ").\nVerify no paper jam or cover alerts.")
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Start USB Print", (d, w) -> executePrint(new ArrayList<>(currentSheets), copies))
                    .show();
        } catch (Exception e) {
            failure(e);
        }
    }

    private void executePrint(List<PrintOptions.ImposedSheet> sheets, int copies) {
        boolean isBookletBoth = settings.sizingMode == PrintOptions.SizingMode.BOOKLET
                && settings.bookletSubset == PrintOptions.BookletSubset.BOTH;

        if (isBookletBoth) {
            List<PrintOptions.ImposedSheet> front = new ArrayList<>();
            List<PrintOptions.ImposedSheet> back = new ArrayList<>();
            for (PrintOptions.ImposedSheet s : sheets) {
                if (s.isBackSide) back.add(s);
                else front.add(s);
            }
            sendBatch(front, copies, "Booklet Pass 1 (Front)", () -> {
                if (!back.isEmpty()) showDuplexFlipDialog(back, copies, true);
                else stage("Booklet transmission complete");
            });
        } else if (settings.duplexMode == PrintOptions.DuplexMode.MANUAL_DUPLEX && sheets.size() > 1) {
            List<PrintOptions.ImposedSheet> odd = new ArrayList<>();
            List<PrintOptions.ImposedSheet> even = new ArrayList<>();
            for (int i = 0; i < sheets.size(); i++) {
                if (i % 2 == 0) odd.add(sheets.get(i));
                else even.add(sheets.get(i));
            }
            sendBatch(odd, copies, "Manual Duplex Pass 1 (Odd)", () -> showDuplexFlipDialog(even, copies, false));
        } else {
            sendBatch(sheets, copies, "USB OTG Print Job", () -> stage("Transmission complete — verify paper output"));
        }
    }

    private void showDuplexFlipDialog(List<PrintOptions.ImposedSheet> passTwo, int copies, boolean isBooklet) {
        runOnUiThread(() -> {
            if (isDestroyed()) return;
            new AlertDialog.Builder(this)
                    .setTitle(isBooklet ? "Booklet Duplex — Flip Signatures" : "Manual Duplex — Flip Stack")
                    .setMessage(isBooklet
                            ? "Front booklet sides sent. Flip the printed stack along the short edge, reload into the tray, and tap Continue."
                            : "Odd sides sent. Flip the printed stack without rotating, reload into the tray, and tap Continue for even sides.")
                    .setNegativeButton("Stop Here", (d, w) -> stage("Duplex job stopped after Pass 1"))
                    .setPositiveButton("Print Pass 2", (d, w) ->
                            sendBatch(passTwo, copies, isBooklet ? "Booklet Pass 2 (Back)" : "Manual Duplex Pass 2 (Even)",
                                    () -> stage("Two-sided print transmission complete")))
                    .show();
        });
    }

    private void sendBatch(List<PrintOptions.ImposedSheet> sheets, int copies, String label, Runnable onSuccess) {
        final File input = source;
        final boolean pdf = isPdf;
        task(() -> {
            File dir = new File(getCacheDir(), "job-" + UUID.randomUUID());
            try {
                if (!dir.mkdir()) throw new IOException("Unable to create print spool directory");
                UsbDevice device = UsbPrinter.find(usb);
                if (device == null) throw new IOException("HP LaserJet M1005 MFP is disconnected");

                try (UsbPrinter printer = new UsbPrinter(usb, device)) {
                    log(label + ": " + printer.description());
                    printer.checkLink();
                    int bits = printer.status();
                    log(printer.statusDetail(bits));
                    if (bits >= 0 && ((bits & 0x20) != 0 || (bits & 0x08) == 0)) {
                        throw new IOException(UsbPrinter.statusText(bits));
                    }

                    File job = new File(dir, "pages.xqx");
                    RasterJob.encodeImposedJob(input, pdf, sheets, copies, settings, job, cancel, this::stage);
                    log("XQX stream validated (" + job.length() + " bytes)");

                    runOnUiThread(() -> {
                        progressBar.setIndeterminate(false);
                        progressBar.setProgress(0);
                    });

                    printer.send(job, cancel, (msg, pct, sent) -> {
                        stage(msg);
                        runOnUiThread(() -> {
                            if (!isDestroyed()) {
                                progressBar.setProgress(pct);
                                bytesText.setText(sent + " B");
                            }
                        });
                    });
                    log("USB bulk transfer complete (" + job.length() + " bytes sent)");
                    onSuccess.run();
                }
            } catch (Exception e) {
                failure(e);
            } finally {
                runOnUiThread(() -> {
                    if (!isDestroyed()) progressBar.setIndeterminate(true);
                });
                File[] files = dir.listFiles();
                if (files != null) for (File f : files) f.delete();
                dir.delete();
            }
        });
    }

    private void runSelfTest() {
        task(() -> {
            try {
                int usbTests = UsbIo.selfTest();
                File pdf = new File(getCacheDir(), "selftest.pdf");
                File out = new File(getCacheDir(), "selftest.xqx");
                RasterJob.createCalibrationPdf(pdf, 2);
                List<PrintOptions.ImposedSheet> sheets = PrintOptions.buildImposedSheets(
                        PrintOptions.parsePages("", 2), settings, 0.707f);
                RasterJob.encodeImposedJob(pdf, true, sheets, 1, settings, out, cancel, this::stage);
                if (out.length() < 100) throw new IOException("Self-test XQX output too small");
                String message = "SELFTEST_OK USB_IO=" + usbTests + " checks; PDF=2 sheets/" + out.length() + " bytes";
                log(message);
                stage("All diagnostic checks passed (no data sent to printer)");
                pdf.delete();
                out.delete();
            } catch (Exception e) {
                failure(e);
            }
        });
    }

    private void showAbout() {
        StringBuilder licenses = new StringBuilder("M1005 OTG Studio " + VERSION
                + "\nLicense: GPL-2.0-or-later\n\nfoo2xqx: Rick Richardson\nJBIG-KIT: Markus Kuhn\nUpstream: OpenPrinting/foo2zjs\n\n");
        try (InputStream in = getAssets().open("COPYING"); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] b = new byte[4096];
            int n;
            while ((n = in.read(b)) != -1) out.write(b, 0, n);
            licenses.append(out.toString(StandardCharsets.UTF_8.name()));
        } catch (IOException ignored) {}
        TextView tv = label(licenses.toString(), 12, TEXT_PRIMARY, false);
        tv.setPadding(dp(20), dp(12), dp(20), dp(12));
        ScrollView scroll = new ScrollView(this);
        scroll.addView(tv);
        new AlertDialog.Builder(this)
                .setTitle("Open-Source Licenses")
                .setView(scroll)
                .setPositiveButton("Close", null)
                .show();
    }

    @Override
    protected void onDestroy() {
        cancel.set(true);
        worker.shutdownNow();
        try {
            unregisterReceiver(receiver);
        } catch (IllegalArgumentException ignored) {}
        if (source != null) source.delete();
        if (previewBitmap != null) previewBitmap.recycle();
        super.onDestroy();
    }
}
