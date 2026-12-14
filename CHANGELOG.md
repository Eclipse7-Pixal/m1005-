# Changelog

## 0.1.1-test - 2026-10-18

- Preserve native USB errno and include interface, endpoint, byte-count, and duration details.
- Check the USB link before encoding and sending print data.
- Persist local diagnostic records across application restarts.
- Keep one activity instance when reconnecting USB devices or receiving shared files.
- Verify eight native USB error/bounds cases without opening a printer.
- Validate PDF/image encoding and complete USB output on OnePlus PJA110 / Android 16.
- Publish the Android application and complete upstream encoder sources under GPL-2.0-or-later.

Known limits: ARM64 only, M1005 MFP only, A4 monochrome 600 dpi simplex,
foreground operation, no manual duplex wizard or scanner support.
Successful USB writes do not automatically confirm physical paper output.

## 0.1.0-test - 2026-10-18

- Initial PDF/image rasterization, ARM64 foo2xqx encoding, and USB Host implementation.
- Page ranges, copies, preview, generated test page, cancellation, and diagnostic export.
