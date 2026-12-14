package org.local.m1005otg;

import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;

final class UsbIo {
    private UsbIo() {}

    static int control(
            UsbDeviceConnection connection,
            int requestType,
            int request,
            int value,
            int index,
            byte[] data,
            int length,
            int timeoutMs) {
        if (data == null || length < 0 || length > data.length || length > 65535 || timeoutMs <= 0) {
            return -22; // -EINVAL
        }
        if (connection == null) {
            return -9; // -EBADF
        }
        int result = connection.controlTransfer(requestType, request, value, index, data, length, timeoutMs);
        return result < 0 ? -71 : result;
    }

    static int bulk(
            UsbDeviceConnection connection,
            UsbEndpoint endpoint,
            byte[] data,
            int offset,
            int length,
            int timeoutMs) {
        if (data == null || offset < 0 || length <= 0 || timeoutMs <= 0 || offset > data.length || length > data.length - offset) {
            return -22; // -EINVAL
        }
        if (connection == null || endpoint == null) {
            return -9; // -EBADF
        }
        int result = connection.bulkTransfer(endpoint, data, offset, length, timeoutMs);
        return result < 0 ? -71 : result;
    }

    static String errorText(int result) {
        if (result >= 0) return "returned " + result + " bytes";
        int code = -result;
        String desc;
        switch (code) {
            case 1: desc = "Operation not permitted"; break;
            case 9: desc = "Bad file descriptor"; break;
            case 13: desc = "Permission denied"; break;
            case 19: desc = "No such device"; break;
            case 22: desc = "Invalid argument"; break;
            case 32: desc = "Broken pipe"; break;
            case 71: desc = "Protocol error"; break;
            case 110: desc = "Connection timed out"; break;
            default: desc = "USB I/O error"; break;
        }
        return "errno=" + code + " (" + desc + ")";
    }

    static String recoveryHint(int result) {
        switch (-result) {
            case 1:
            case 13:
                return "USB operation denied by OS; replug OTG cable and re-authorize";
            case 9:
            case 19:
            case 108:
                return "USB connection lost; reconnect OTG cable and grant permission";
            case 32:
                return "USB endpoint stalled; cancel active job on printer panel and reconnect";
            case 110:
                return "USB transfer timed out; check printer panel status and OTG cable";
            case 71:
            case 84:
                return "USB protocol error; inspect OTG adapter and USB-B cable";
            default:
                return "Inspect printer panel display and preserve diagnostic log";
        }
    }

    static int selfTest() {
        byte[] data = new byte[8];
        int count = 0;
        if (bulk(null, null, data, 0, 8, 10) != -9) throw new AssertionError("USB bulk errno");
        count++;
        if (control(null, 0x80, 0, 0, 0, data, 2, 10) != -9) throw new AssertionError("USB control errno");
        count++;
        if (bulk(null, null, data, -1, 1, 10) != -22) throw new AssertionError("USB negative offset");
        count++;
        if (bulk(null, null, data, 0, 9, 10) != -22) throw new AssertionError("USB bounds");
        count++;
        if (bulk(null, null, data, 0, 8, 0) != -22) throw new AssertionError("USB unbounded timeout");
        count++;
        if (control(null, 0x80, 0, 0, 0, data, 9, 10) != -22) throw new AssertionError("USB control bounds");
        count++;
        if (bulk(null, null, null, 0, 1, 10) != -22) throw new AssertionError("USB null buffer");
        count++;
        if (!errorText(-9).contains("errno=9")) throw new AssertionError("USB error text");
        count++;
        return count;
    }
}
