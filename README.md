# M1005 OTG — USB Host Printer

Offline browser & USB OTG printing utility for **HP LaserJet M1005 MFP** (`03f0:3b17`), migrated from the original Android/Java/C repository to run in a React + Vite + TypeScript Web runtime.

## Features

- **English Localization**: Complete English UI, live status badges, diagnostic logs, and validation alerts.
- **USB OTG / WebUSB Host Transport**: Targets `0x03f0:0x3b17` (USB Printer Class `0x07` bulk OUT), performs link checks, reads IEEE 1284 Device ID, polls paper/cover/error status bits, and streams 16 KB chunks — with a Simulated OTG mode when running in sandboxed or non-WebUSB environments.
- **PDF & Image Rasterization**: Client-side PDF rendering via `pdfjs-dist` and image decoding at 600 DPI monochrome with live page-by-page preview and printable margin overlay.
- **Print Options**: Paper Size (`A4`, `Letter`), Scaling (`Fit`, `Fill`, `Actual`), Dithering (`Bayer 4×4`, `Threshold`) with Contrast Threshold slider (`48–208`), Page Range (`All` or `1-3,5`), Copies (`1–9`), and Manual Duplex interactive prompt.
- **XQX Stream Validator & Diagnostics**: Generates and validates `,XQX` streams (matching `foo2xqx` header/segment rules), persists logs in `localStorage`, and exports `M1005-diagnostic.txt` or `.xqx` payloads.

## Development

```bash
npm install
npm run dev
```

Runs on `http://0.0.0.0:3000`.
