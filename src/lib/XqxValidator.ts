export const XqxValidator = {
  validate(
    data: Uint8Array,
    pages: number,
    width: number,
    height: number,
    expectedPaperCode = 9,
    expectedSourceCode = 7
  ): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = 0;

    const readByte = (): number => {
      if (offset >= data.byteLength) return -1;
      return data[offset++];
    };

    const readInt = (): number => {
      if (offset + 4 > data.byteLength) {
        throw new Error('Incomplete or truncated XQX stream');
      }
      const val = view.getInt32(offset, false);
      offset += 4;
      return val;
    };

    const skip = (size: number): void => {
      if (offset + size > data.byteLength) {
        throw new Error('Incomplete or truncated XQX stream');
      }
      offset += size;
    };

    const magic = [44, 88, 81, 88]; // ",XQX"
    let matched = 0;
    let read = 0;
    while (matched < magic.length && read++ < 16384) {
      const b = readByte();
      if (b < 0) {
        throw new Error('XQX stream is missing protocol header');
      }
      matched = b === magic[matched] ? matched + 1 : b === magic[0] ? 1 : 0;
    }
    if (matched !== magic.length) {
      throw new Error('Invalid XQX protocol header');
    }

    let starts = 0;
    let ends = 0;
    let pageOpen = false;

    while (true) {
      const type = readInt();
      const size = readInt();
      if (size < 0 || size > 64 * 1024 * 1024) {
        throw new Error('Invalid XQX segment length');
      }
      if (type === 7) {
        skip(size);
        continue;
      }
      if (type < 1 || type > 6 || size > 1000) {
        throw new Error('Invalid XQX segment type or header size');
      }
      if (type === 3) {
        if (pageOpen) throw new Error('Invalid XQX page start boundary');
        pageOpen = true;
        starts++;
      }
      if (type === 4) {
        if (!pageOpen) throw new Error('Invalid XQX page end boundary');
        pageOpen = false;
        ends++;
      }

      let hasWidth = false;
      let hasVideoWidth = false;
      let hasHeight = false;
      let hasPaper = false;
      let hasSource = false;
      let hasMedia = false;

      for (let i = 0; i < size; i++) {
        const item = readInt();
        const length = readInt();
        if (length < 0 || length > 65536) {
          throw new Error('Invalid XQX parameter length');
        }
        if (length === 4) {
          const value = readInt();
          // foo2xqx pads the encoded JBIG raster to 128 pixels; VIDEO_X retains the real width.
          if (type === 3 && item === 0x2000000d) {
            hasWidth = value === ((width + 127) & ~127);
          }
          if (type === 3 && item === 0x2000000f) {
            hasVideoWidth = value === width;
          }
          if (type === 3 && item === 0x2000000e) {
            hasHeight = value === height;
          }
          if (type === 3 && item === 0x20000001) {
            hasPaper = value === expectedPaperCode;
          }
          if (type === 3 && item === 0x20000006) {
            hasSource = value === expectedSourceCode;
          }
          if (type === 3 && item === 0x20000000) {
            hasMedia = value === 1;
          }
        } else {
          skip(length);
        }
      }

      if (
        type === 3 &&
        (!hasWidth || !hasVideoWidth || !hasHeight || !hasPaper || !hasSource || !hasMedia)
      ) {
        throw new Error('Invalid XQX page dimensions or paper configuration');
      }

      if (type === 2) {
        if (pageOpen || starts !== pages || ends !== pages) {
          throw new Error('XQX encoded page count mismatch');
        }
        return;
      }
    }
  },
};
