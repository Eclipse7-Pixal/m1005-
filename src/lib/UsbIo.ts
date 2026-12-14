const ERRNO_MAP: Record<number, string> = {
  1: 'Operation not permitted',
  9: 'Bad file descriptor',
  13: 'Permission denied',
  19: 'No such device',
  22: 'Invalid argument',
  32: 'Broken pipe',
  71: 'Protocol error',
  84: 'Invalid or incomplete multibyte or wide character',
  108: 'Cannot send after transport endpoint shutdown',
  110: 'Connection timed out',
};

function strerror(error: number): string {
  return ERRNO_MAP[error] ?? `Unknown error ${error}`;
}

export const UsbIo = {
  control(
    fd: number,
    requestType: number,
    _request: number,
    _value: number,
    _index: number,
    data: Uint8Array | null,
    length: number,
    timeoutMs: number
  ): number {
    if (!data || length < 0 || length > data.length || length > 65535 || timeoutMs <= 0) {
      return -22; // -EINVAL
    }
    if (fd < 0) {
      return -9; // -EBADF
    }
    void requestType;
    return length;
  },

  bulk(
    fd: number,
    endpoint: number,
    data: Uint8Array | null,
    offset: number,
    length: number,
    timeoutMs: number
  ): number {
    if (!data || offset < 0 || length <= 0 || timeoutMs <= 0 || endpoint < 1 || endpoint > 255) {
      return -22; // -EINVAL
    }
    if (offset > data.length || length > data.length - offset) {
      return -22; // -EINVAL
    }
    if (fd < 0) {
      return -9; // -EBADF
    }
    return length;
  },

  errorText(result: number): string {
    if (result >= 0) return `returned ${result} bytes`;
    const code = -result;
    return `errno=${code} (${strerror(code)})`;
  },

  recoveryHint(result: number): string {
    switch (-result) {
      case 1:
      case 13:
        return 'USB operation denied by OS; replug OTG cable and re-authorize';
      case 9:
      case 19:
      case 108:
        return 'USB connection lost; reconnect OTG cable and grant permission';
      case 32:
        return 'USB endpoint stalled; cancel any active job on the printer panel and reconnect';
      case 110:
        return 'USB transfer timed out; check printer panel status and OTG cable';
      case 71:
      case 84:
        return 'USB protocol error; inspect OTG adapter and USB-B cable';
      default:
        return 'Inspect printer panel display and preserve diagnostic log';
    }
  },

  mapDomErrorToErrno(err: unknown): number {
    const msg = err instanceof Error ? err.message : String(err);
    const name = err instanceof Error ? err.name : '';
    if (name === 'SecurityError' || /access|permission|denied/i.test(msg)) return -13;
    if (name === 'NotFoundError' || /disconnect|no device/i.test(msg)) return -19;
    if (name === 'TimeoutError' || /timeout/i.test(msg)) return -110;
    if (/stall|pipe/i.test(msg)) return -32;
    if (name === 'NetworkError') return -71;
    return -71;
  },

  selfTest(): number {
    const data = new Uint8Array(8);
    let count = 0;
    if (UsbIo.bulk(-1, 2, data, 0, 8, 10) !== -9) throw new Error('USB bulk errno');
    count++;
    if (UsbIo.control(-1, 0x80, 0, 0, 0, data, 2, 10) !== -9) throw new Error('USB control errno');
    count++;
    if (UsbIo.bulk(-1, 2, data, -1, 1, 10) !== -22) throw new Error('USB negative offset');
    count++;
    if (UsbIo.bulk(-1, 2, data, 0, 9, 10) !== -22) throw new Error('USB bounds');
    count++;
    if (UsbIo.bulk(-1, 2, data, 0, 8, 0) !== -22) throw new Error('USB unbounded timeout');
    count++;
    if (UsbIo.control(-1, 0x80, 0, 0, 0, data, 9, 10) !== -22) throw new Error('USB control bounds');
    count++;
    if (UsbIo.bulk(-1, 2, null, 0, 1, 10) !== -22) throw new Error('USB null buffer');
    count++;
    if (!UsbIo.errorText(-9).includes('errno=9')) throw new Error('USB error text');
    count++;
    return count;
  },
};
