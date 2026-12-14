import { UsbIo } from './UsbIo';

export const M1005_VENDOR_ID = 0x03f0;
export const M1005_PRODUCT_ID = 0x3b17;
const USB_CLASS_PRINTER = 0x07;

export interface WebUsbDeviceLike {
  vendorId: number;
  productId: number;
  productName?: string;
  manufacturerName?: string;
  serialNumber?: string;
  opened: boolean;
  configuration: {
    configurationValue: number;
    interfaces: Array<{
      interfaceNumber: number;
      alternates: Array<{
        alternateSetting: number;
        interfaceClass: number;
        interfaceSubclass: number;
        interfaceProtocol: number;
        endpoints: Array<{
          endpointNumber: number;
          direction: 'in' | 'out';
          type: 'bulk' | 'interrupt' | 'isochronous';
          packetSize: number;
        }>;
      }>;
    }>;
  } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  selectAlternateInterface(interfaceNumber: number, alternateSetting: number): Promise<void>;
  controlTransferIn(
    setup: {
      requestType: 'standard' | 'class' | 'vendor';
      recipient: 'device' | 'interface' | 'endpoint' | 'other';
      request: number;
      value: number;
      index: number;
    },
    length: number
  ): Promise<{ data?: DataView; status: string }>;
  transferOut(
    endpointNumber: number,
    data: BufferSource
  ): Promise<{ bytesWritten: number; status: string }>;
}

interface NavigatorWithUsb extends Navigator {
  usb?: {
    getDevices(): Promise<WebUsbDeviceLike[]>;
    requestDevice(options: {
      filters: Array<{ vendorId: number; productId: number }>;
    }): Promise<WebUsbDeviceLike>;
    addEventListener?(
      type: string,
      listener: (ev: Event & { device?: WebUsbDeviceLike }) => void
    ): void;
    removeEventListener?(
      type: string,
      listener: (ev: Event & { device?: WebUsbDeviceLike }) => void
    ): void;
  };
}

export type UsbConnectionMode = 'disconnected' | 'webusb' | 'simulated';

export interface PrinterConnectionHandle {
  mode: UsbConnectionMode;
  deviceName: string;
  interfaceNumber: number;
  alternateSetting: number;
  protocol: number;
  endpointAddress: number;
  maxPacketSize: number;
  description(): string;
  checkLink(): Promise<void>;
  deviceId(): Promise<string>;
  status(): Promise<number>;
  statusDetail(bits: number): string;
  send(
    job: Uint8Array,
    cancel: { current: boolean },
    onProgress: (stage: string, percent: number, bytesSent: number) => void
  ): Promise<void>;
  close(): Promise<void>;
}

export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithUsb).usb);
}

export async function findAuthorizedWebUsbDevice(): Promise<WebUsbDeviceLike | null> {
  const nav = navigator as NavigatorWithUsb;
  if (!nav.usb) return null;
  try {
    const devices = await nav.usb.getDevices();
    return (
      devices.find(
        (d) => d.vendorId === M1005_VENDOR_ID && d.productId === M1005_PRODUCT_ID
      ) ?? null
    );
  } catch {
    return null;
  }
}

export async function requestWebUsbDevice(): Promise<WebUsbDeviceLike> {
  const nav = navigator as NavigatorWithUsb;
  if (!nav.usb) {
    throw new Error('WebUSB API is not supported in this browser environment');
  }
  return nav.usb.requestDevice({
    filters: [{ vendorId: M1005_VENDOR_ID, productId: M1005_PRODUCT_ID }],
  });
}

export function subscribeUsbDisconnect(
  onDisconnect: (device: WebUsbDeviceLike | undefined) => void
): () => void {
  const nav = navigator as NavigatorWithUsb;
  if (!nav.usb?.addEventListener) return () => {};
  const handler = (ev: Event & { device?: WebUsbDeviceLike }) => {
    const dev = ev.device;
    if (!dev || (dev.vendorId === M1005_VENDOR_ID && dev.productId === M1005_PRODUCT_ID)) {
      onDisconnect(dev);
    }
  };
  nav.usb.addEventListener('disconnect', handler);
  return () => {
    nav.usb?.removeEventListener?.('disconnect', handler);
  };
}

export function statusText(bits: number): string {
  if (bits < 0) return 'Connected; printer paper-path status unavailable';
  if ((bits & 0x20) !== 0) return 'Printer reports Paper Out — check printer tray & display';
  if ((bits & 0x08) === 0) return 'Printer reports Error — check paper jam, toner, and top cover';
  return `USB Ready — Status 0x${bits.toString(16).padStart(2, '0')}`;
}

export function checkCancelled(cancel: { current: boolean }): void {
  if (cancel.current) {
    throw new Error(
      'Job cancelled. If pages already reached the printer buffer, press Cancel on the M1005 panel.'
    );
  }
}

export async function openWebUsbPrinter(
  device: WebUsbDeviceLike
): Promise<PrinterConnectionHandle> {
  if (device.vendorId !== M1005_VENDOR_ID || device.productId !== M1005_PRODUCT_ID) {
    throw new Error('Only HP LaserJet M1005 MFP (03f0:3b17) is supported');
  }

  await device.open();
  if (!device.configuration) {
    await device.selectConfiguration(1);
  }

  let selectedIface = -1;
  let selectedAlt = 0;
  let selectedProtocol = 2;
  let selectedEp = -1;
  let maxPacket = 64;

  for (const iface of device.configuration?.interfaces ?? []) {
    for (const alt of iface.alternates) {
      if (alt.interfaceClass !== USB_CLASS_PRINTER) continue;
      for (const ep of alt.endpoints) {
        if (ep.type === 'bulk' && ep.direction === 'out') {
          selectedIface = iface.interfaceNumber;
          selectedAlt = alt.alternateSetting;
          selectedProtocol = alt.interfaceProtocol;
          selectedEp = ep.endpointNumber;
          maxPacket = ep.packetSize;
          break;
        }
      }
      if (selectedEp >= 0) break;
    }
    if (selectedEp >= 0) break;
  }

  if (selectedIface < 0 || selectedEp < 0) {
    await device.close().catch(() => {});
    throw new Error('M1005 detected, but no USB Printer Class bulk OUT interface was found');
  }

  try {
    await device.claimInterface(selectedIface);
    if (selectedAlt !== 0) {
      await device.selectAlternateInterface(selectedIface, selectedAlt);
    }
  } catch {
    await device.close().catch(() => {});
    throw new Error('USB printer interface is busy; close other printing apps and retry');
  }

  let closed = false;
  let lastStatusResult = 0;

  const desc = (): string =>
    `iface=${selectedIface}, alt=${selectedAlt}, proto=${selectedProtocol}, OUT=0x${selectedEp.toString(
      16
    )}, maxPacket=${maxPacket}`;

  const handle: PrinterConnectionHandle = {
    mode: 'webusb',
    deviceName: device.productName || 'HP LaserJet M1005 MFP (WebUSB)',
    interfaceNumber: selectedIface,
    alternateSetting: selectedAlt,
    protocol: selectedProtocol,
    endpointAddress: selectedEp,
    maxPacketSize: maxPacket,
    description: desc,

    async checkLink() {
      try {
        const res = await device.controlTransferIn(
          {
            requestType: 'standard',
            recipient: 'device',
            request: 0x00,
            value: 0,
            index: 0,
          },
          2
        );
        if (!res.data || res.data.byteLength !== 2) {
          throw new Error('USB link check failed: unexpected response length; no data sent');
        }
      } catch (err) {
        const errno = UsbIo.mapDomErrorToErrno(err);
        throw new Error(
          `USB link check failed: ${UsbIo.errorText(errno)}; ${UsbIo.recoveryHint(
            errno
          )}; no print data sent`
        );
      }
    },

    async deviceId() {
      try {
        const index = (selectedIface << 8) | selectedAlt;
        const res = await device.controlTransferIn(
          {
            requestType: 'class',
            recipient: 'interface',
            request: 0x00,
            value: 0,
            index,
          },
          1024
        );
        if (!res.data || res.data.byteLength < 3) {
          return 'IEEE 1284 Device ID unavailable';
        }
        const bytes = new Uint8Array(
          res.data.buffer,
          res.data.byteOffset + 2,
          res.data.byteLength - 2
        );
        return new TextDecoder('ascii')
          .decode(bytes)
          .replace(/[^\x20-\x7e]/g, '');
      } catch (err) {
        const errno = UsbIo.mapDomErrorToErrno(err);
        return `IEEE 1284 Device ID error: ${UsbIo.errorText(errno)}`;
      }
    },

    async status() {
      try {
        const res = await device.controlTransferIn(
          {
            requestType: 'class',
            recipient: 'interface',
            request: 0x01,
            value: 0,
            index: selectedIface,
          },
          1
        );
        if (res.data && res.data.byteLength === 1) {
          lastStatusResult = 1;
          return res.data.getUint8(0);
        }
        lastStatusResult = -71;
        return -1;
      } catch (err) {
        lastStatusResult = UsbIo.mapDomErrorToErrno(err);
        return -1;
      }
    },

    statusDetail(bits: number) {
      return statusText(bits) + (bits < 0 ? `: ${UsbIo.errorText(lastStatusResult)}` : '');
    },

    async send(job, cancel, onProgress) {
      checkCancelled(cancel);
      await handle.checkLink();
      const bits = await handle.status();
      if (bits >= 0 && ((bits & 0x20) !== 0 || (bits & 0x08) === 0)) {
        throw new Error(statusText(bits));
      }

      let sent = 0;
      let lastPercent = -10;
      const chunkSize = 16384;

      while (sent < job.byteLength) {
        checkCancelled(cancel);
        const end = Math.min(sent + chunkSize, job.byteLength);
        const slice = job.slice(sent, end);
        const started = performance.now();
        try {
          const res = await device.transferOut(selectedEp, slice);
          if (res.status !== 'ok' || res.bytesWritten <= 0) {
            throw new Error(`USB transfer status=${res.status}`);
          }
          sent += res.bytesWritten;
        } catch (err) {
          const errno = UsbIo.mapDomErrorToErrno(err);
          const elapsed = Math.round(performance.now() - started);
          throw new Error(
            `USB bulk transfer failed: ${UsbIo.errorText(errno)}; confirmed ${sent}/${
              job.byteLength
            } bytes, chunk ${slice.byteLength} bytes in ${elapsed} ms; ${desc()}; ${UsbIo.recoveryHint(
              errno
            )}. Partial block may have reached printer; auto-retry disabled.`
          );
        }

        const percent = Math.floor((sent * 100) / Math.max(1, job.byteLength));
        if (Math.floor(percent / 10) !== Math.floor(lastPercent / 10) || percent === 100) {
          onProgress(`Sending via USB OTG... ${percent}%`, percent, sent);
          lastPercent = percent;
        }
      }
    },

    async close() {
      if (!closed) {
        closed = true;
        try {
          await device.releaseInterface(selectedIface);
        } catch {
          // ignore
        }
        try {
          await device.close();
        } catch {
          // ignore
        }
      }
    },
  };

  return handle;
}

export function openSimulatedPrinter(): PrinterConnectionHandle {
  const statusBits = 0x18;
  const desc = () =>
    'iface=0, alt=0, proto=2, OUT=0x02, maxPacket=512, transport=Simulated-OTG';

  return {
    mode: 'simulated',
    deviceName: 'HP LaserJet M1005 MFP (Simulated OTG)',
    interfaceNumber: 0,
    alternateSetting: 0,
    protocol: 2,
    endpointAddress: 2,
    maxPacketSize: 512,
    description: desc,

    async checkLink() {
      await new Promise((r) => setTimeout(r, 40));
    },

    async deviceId() {
      return 'MFG:Hewlett-Packard;MDL:HP LaserJet M1005;CMD:ZJS,PJL,ACL,HTTP;CLS:PRINTER;DES:HP LaserJet M1005;';
    },

    async status() {
      return statusBits;
    },

    statusDetail(bits: number) {
      return statusText(bits);
    },

    async send(job, cancel, onProgress) {
      checkCancelled(cancel);
      await this.checkLink();
      const bits = await this.status();
      if (bits >= 0 && ((bits & 0x20) !== 0 || (bits & 0x08) === 0)) {
        throw new Error(statusText(bits));
      }

      let sent = 0;
      let lastPercent = -10;
      const chunkSize = 16384;

      while (sent < job.byteLength) {
        checkCancelled(cancel);
        const end = Math.min(sent + chunkSize, job.byteLength);
        sent = end;
        const percent = Math.floor((sent * 100) / Math.max(1, job.byteLength));
        if (Math.floor(percent / 10) !== Math.floor(lastPercent / 10) || percent === 100) {
          onProgress(`Sending via USB OTG... ${percent}%`, percent, sent);
          lastPercent = percent;
          await new Promise((r) => setTimeout(r, 20));
        }
      }
    },

    async close() {
      // no-op
    },
  };
}
