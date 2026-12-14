package org.local.m1005otg;

import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.SystemClock;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

public final class UsbPrinter implements AutoCloseable {
    public static final int VENDOR = 0x03f0;
    public static final int PRODUCT = 0x3b17;
    private final UsbDeviceConnection connection;
    private final UsbInterface printerInterface;
    private final UsbEndpoint output;
    private final UsbEndpoint input;
    private boolean closed;
    private int lastStatusResult;

    public interface Progress {
        void update(String message, int percent, long bytesSent);
    }

    public static UsbDevice find(UsbManager manager) {
        if (manager == null) return null;
        for (UsbDevice device : manager.getDeviceList().values()) {
            if (device.getVendorId() == VENDOR && device.getProductId() == PRODUCT) {
                return device;
            }
        }
        return null;
    }

    public static String scanDiagnostics(UsbManager manager) {
        if (manager == null) return "UsbManager unavailable";
        if (manager.getDeviceList().isEmpty()) {
            return "USB scan: 0 USB host devices attached";
        }
        StringBuilder sb = new StringBuilder();
        sb.append("USB scan (").append(manager.getDeviceList().size()).append(" device(s)): ");
        boolean first = true;
        for (UsbDevice device : manager.getDeviceList().values()) {
            if (!first) sb.append(" | ");
            first = false;
            String vidPid = String.format(java.util.Locale.US, "%04x:%04x", device.getVendorId(), device.getProductId());
            boolean isM1005 = device.getVendorId() == VENDOR && device.getProductId() == PRODUCT;
            boolean hasPrinterClass = false;
            for (int i = 0; i < device.getInterfaceCount(); i++) {
                if (device.getInterface(i).getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) {
                    hasPrinterClass = true;
                    break;
                }
            }
            String productName = device.getProductName();
            sb.append(vidPid);
            if (productName != null && !productName.trim().isEmpty()) {
                sb.append(" \"").append(productName.trim()).append("\"");
            }
            sb.append(" [ifaces=").append(device.getInterfaceCount());
            if (hasPrinterClass) sb.append(", PRINTER_CLASS");
            if (isM1005) sb.append(", TARGET_M1005");
            sb.append(", perm=").append(manager.hasPermission(device)).append("]");
        }
        return sb.toString();
    }

    public UsbPrinter(UsbManager manager, UsbDevice device) throws IOException {
        if (device.getVendorId() != VENDOR || device.getProductId() != PRODUCT) {
            throw new IOException(String.format(
                    java.util.Locale.US,
                    "Unsupported USB device %04x:%04x (expected HP LaserJet M1005 MFP 03f0:3b17)",
                    device.getVendorId(),
                    device.getProductId()));
        }
        if (!manager.hasPermission(device)) {
            throw new IOException("USB permission has not been granted");
        }
        UsbInterface selected = null;
        UsbEndpoint outEp = null;
        UsbEndpoint inEp = null;

        // Prefer USB_CLASS_PRINTER interface with bulk OUT (and optional bulk IN)
        for (int i = 0; i < device.getInterfaceCount(); i++) {
            UsbInterface candidate = device.getInterface(i);
            if (candidate.getInterfaceClass() != UsbConstants.USB_CLASS_PRINTER) continue;
            UsbEndpoint foundOut = null;
            UsbEndpoint foundIn = null;
            for (int j = 0; j < candidate.getEndpointCount(); j++) {
                UsbEndpoint ep = candidate.getEndpoint(j);
                if (ep.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                    if (ep.getDirection() == UsbConstants.USB_DIR_OUT && foundOut == null) {
                        foundOut = ep;
                    } else if (ep.getDirection() == UsbConstants.USB_DIR_IN && foundIn == null) {
                        foundIn = ep;
                    }
                }
            }
            if (foundOut != null) {
                selected = candidate;
                outEp = foundOut;
                inEp = foundIn;
                break;
            }
        }

        // Fallback to interface 0 if it exposes a bulk OUT endpoint
        if (selected == null && device.getInterfaceCount() > 0) {
            UsbInterface iface0 = device.getInterface(0);
            UsbEndpoint foundOut = null;
            UsbEndpoint foundIn = null;
            for (int j = 0; j < iface0.getEndpointCount(); j++) {
                UsbEndpoint ep = iface0.getEndpoint(j);
                if (ep.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                    if (ep.getDirection() == UsbConstants.USB_DIR_OUT && foundOut == null) {
                        foundOut = ep;
                    } else if (ep.getDirection() == UsbConstants.USB_DIR_IN && foundIn == null) {
                        foundIn = ep;
                    }
                }
            }
            if (foundOut != null) {
                selected = iface0;
                outEp = foundOut;
                inEp = foundIn;
            }
        }

        if (selected == null || outEp == null) {
            throw new IOException("M1005 detected (03f0:3b17), but no USB bulk OUT endpoint was found");
        }
        connection = manager.openDevice(device);
        if (connection == null) {
            throw new IOException("Unable to open USB device; replug OTG cable and grant permission");
        }
        if (!connection.claimInterface(selected, true)) {
            connection.close();
            throw new IOException("USB printer interface is busy; close other printing apps and retry");
        }
        if (selected.getAlternateSetting() != 0 && !connection.setInterface(selected)) {
            connection.releaseInterface(selected);
            connection.close();
            throw new IOException("Failed to activate USB printer alternate interface setting");
        }
        printerInterface = selected;
        output = outEp;
        input = inEp;
    }

    public String description() {
        return "VID:PID=03f0:3b17"
                + ", iface=" + printerInterface.getId()
                + ", class=" + printerInterface.getInterfaceClass()
                + ", alt=" + printerInterface.getAlternateSetting()
                + ", proto=" + printerInterface.getInterfaceProtocol()
                + ", OUT=0x" + Integer.toHexString(output.getAddress())
                + ", IN=" + (input != null ? "0x" + Integer.toHexString(input.getAddress()) : "none")
                + ", maxPacket=" + output.getMaxPacketSize()
                + ", fd=" + connection.getFileDescriptor();
    }

    public void checkLink() throws IOException {
        byte[] buffer = new byte[2];
        int n = UsbIo.control(connection, 0x80, 0, 0, 0, buffer, 2, 1500);
        if (n != 2) {
            throw new IOException("USB link check failed: " + UsbIo.errorText(n)
                    + "; " + UsbIo.recoveryHint(n) + "; no print data sent");
        }
    }

    public String deviceId() {
        byte[] buffer = new byte[1024];
        int index = (printerInterface.getId() << 8) | printerInterface.getAlternateSetting();
        int n = UsbIo.control(connection, 0xa1, 0, 0, index, buffer, buffer.length, 1500);
        if (n < 3) return "IEEE 1284 Device ID unavailable: " + UsbIo.errorText(n);
        return new String(buffer, 2, n - 2, StandardCharsets.US_ASCII)
                .replaceAll("[^\\x20-\\x7e]", "");
    }

    public int status() {
        byte[] buffer = new byte[1];
        int n = UsbIo.control(connection, 0xa1, 1, 0, printerInterface.getId(), buffer, 1, 1500);
        lastStatusResult = n;
        return n == 1 ? (buffer[0] & 255) : -1;
    }

    public String statusDetail(int bits) {
        return statusText(bits) + (bits < 0 ? ": " + UsbIo.errorText(lastStatusResult) : "");
    }

    public static String statusText(int bits) {
        if (bits < 0) return "Connected; printer paper-path status unavailable";
        if ((bits & 0x20) != 0) return "Printer reports Paper Out — check printer tray & display";
        if ((bits & 0x08) == 0) return "Printer reports Error — check paper jam, toner, and top cover";
        return "USB Ready — Status 0x" + Integer.toHexString(bits);
    }

    public void send(File job, AtomicBoolean cancel, Progress progress) throws IOException {
        checkCancelled(cancel);
        checkLink();
        int bits = status();
        if (bits >= 0 && ((bits & 0x20) != 0 || (bits & 0x08) == 0)) {
            throw new IOException(statusText(bits));
        }
        long sent = 0;
        long totalLen = Math.max(1L, job.length());
        int lastPercent = -10;
        byte[] buffer = new byte[16384];
        try (InputStream input = new BufferedInputStream(new FileInputStream(job))) {
            int size;
            while ((size = input.read(buffer)) != -1) {
                int offset = 0;
                while (offset < size) {
                    checkCancelled(cancel);
                    long started = SystemClock.elapsedRealtime();
                    int n = UsbIo.bulk(connection, output, buffer, offset, size - offset, 10000);
                    if (n <= 0) {
                        throw new IOException("USB bulk transfer failed: " + UsbIo.errorText(n)
                                + "; confirmed " + sent + "/" + job.length() + " bytes, chunk " + (size - offset)
                                + " bytes in " + (SystemClock.elapsedRealtime() - started) + " ms; "
                                + description() + "; " + UsbIo.recoveryHint(n)
                                + ". Partial block may have reached printer; auto-retry disabled.");
                    }
                    offset += n;
                    sent += n;
                }
                int percent = (int) (sent * 100L / totalLen);
                if (percent / 10 != lastPercent / 10 || percent == 100) {
                    progress.update("Sending via USB OTG... " + percent + "%", percent, sent);
                    lastPercent = percent;
                }
            }
        }
    }

    public static void checkCancelled(AtomicBoolean cancel) throws IOException {
        if (cancel.get() || Thread.currentThread().isInterrupted()) {
            throw new IOException("Job cancelled. If pages already reached the printer buffer, press Cancel on the M1005 panel.");
        }
    }

    @Override
    public synchronized void close() {
        if (!closed) {
            closed = true;
            connection.releaseInterface(printerInterface);
            connection.close();
        }
    }
}
