package org.local.m1005otg;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

public final class XqxValidator {
    private XqxValidator() {}

    public static void validate(File file, int pages, int width, int height) throws IOException {
        validate(file, pages, width, height, 9, 7);
    }

    public static void validate(
            File file,
            int pages,
            int width,
            int height,
            int expectedPaperCode,
            int expectedSourceCode) throws IOException {
        try (DataInputStream in = new DataInputStream(new BufferedInputStream(new FileInputStream(file)))) {
            byte[] magic = {44, 88, 81, 88};
            int matched = 0;
            int read = 0;
            while (matched < magic.length && read++ < 16384) {
                int b = in.read();
                if (b < 0) throw new IOException("XQX stream is missing protocol header");
                matched = b == magic[matched] ? matched + 1 : b == magic[0] ? 1 : 0;
            }
            if (matched != magic.length) throw new IOException("Invalid XQX protocol header");

            int starts = 0;
            int ends = 0;
            boolean pageOpen = false;
            while (true) {
                int type = in.readInt();
                int size = in.readInt();
                if (size < 0 || size > 64 * 1024 * 1024) {
                    throw new IOException("Invalid XQX segment length");
                }
                if (type == 7) {
                    skip(in, size);
                    continue;
                }
                if (type < 1 || type > 6 || size > 1000) {
                    throw new IOException("Invalid XQX segment type or header size");
                }
                if (type == 3) {
                    if (pageOpen) throw new IOException("Invalid XQX page start boundary");
                    pageOpen = true;
                    starts++;
                }
                if (type == 4) {
                    if (!pageOpen) throw new IOException("Invalid XQX page end boundary");
                    pageOpen = false;
                    ends++;
                }
                boolean hasWidth = false;
                boolean hasVideoWidth = false;
                boolean hasHeight = false;
                boolean hasPaper = false;
                boolean hasSource = false;
                boolean hasMedia = false;

                for (int i = 0; i < size; i++) {
                    int item = in.readInt();
                    int length = in.readInt();
                    if (length < 0 || length > 65536) {
                        throw new IOException("Invalid XQX parameter length");
                    }
                    if (length == 4) {
                        int value = in.readInt();
                        // foo2xqx pads the encoded JBIG raster to 128 pixels; VIDEO_X retains the real width.
                        if (type == 3 && item == 0x2000000d) hasWidth = value == ((width + 127) & ~127);
                        if (type == 3 && item == 0x2000000f) hasVideoWidth = value == width;
                        if (type == 3 && item == 0x2000000e) hasHeight = value == height;
                        if (type == 3 && item == 0x20000001) hasPaper = value == expectedPaperCode;
                        if (type == 3 && item == 0x20000006) hasSource = value == expectedSourceCode;
                        if (type == 3 && item == 0x20000000) hasMedia = value == 1;
                    } else {
                        skip(in, length);
                    }
                }
                if (type == 3 && (!hasWidth || !hasVideoWidth || !hasHeight || !hasPaper || !hasSource || !hasMedia)) {
                    throw new IOException("Invalid XQX page dimensions or paper configuration");
                }
                if (type == 2) {
                    if (pageOpen || starts != pages || ends != pages) {
                        throw new IOException("XQX encoded page count mismatch");
                    }
                    return;
                }
            }
        } catch (EOFException e) {
            throw new IOException("Incomplete or truncated XQX stream", e);
        }
    }

    private static void skip(DataInputStream in, int size) throws IOException {
        while (size > 0) {
            int n = in.skipBytes(size);
            if (n == 0) {
                if (in.read() < 0) throw new EOFException();
                n = 1;
            }
            size -= n;
        }
    }
}
