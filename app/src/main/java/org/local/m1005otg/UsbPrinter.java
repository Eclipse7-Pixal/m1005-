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

    public UsbPrinter(UsbManager manager, UsbDevice device) throws IOException {
        if (device.getVendorId() != VENDOR || device.getProductId() != PRODUCT) {
            throw new IOException("Only HP LaserJet M1005 MFP (03f0:3b17) is supported");
        }
        if (!manager.hasPermission(device)) {
            throw new IOException("USB permission has not been granted");
        }
        UsbInterface selected = null;
        UsbEndpoint endpoint = null;
        for (int i = 0; i < device.getInterfaceCount(); i++) {
            UsbInterface candidate = device.getInterface(i);
            if (candidate.getInterfaceClass() != UsbConstants.USB_CLASS_PRINTER) continue;
            for (int j = 0; j < candidate.getEndpointCount(); j++) {
                UsbEndpoint ep = candidate.getEndpoint(j);
                if (ep.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK
                        && ep.getDirection() == UsbConstants.USB_DIR_OUT) {
                    selected = candidate;
                    endpoint = ep;
                    break;
                }
            }
            if (endpoint != null) break;
        }
        if (selected == null) {
            throw new IOException("M1005 detected, but no USB Printer Class bulk OUT interface was found");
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
        output = endpoint;
    }

    public String description() {
        return "iface=" + printerInterface.getId()
                + ", alt=" + printerInterface.getAlternateSetting()
                + ", proto=" + printerInterface.getInterfaceProtocol()
                + ", OUT=0x" + Integer.toHexString(output.getAddress())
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
