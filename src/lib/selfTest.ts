import { DEFAULT_PRINT_SETTINGS, PrintOptions } from './PrintOptions';
import { XqxValidator } from './XqxValidator';
import { UsbIo } from './UsbIo';

function assertEqual<T>(actual: T, expected: T, label: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${label}: ${a} != ${e}`);
  }
}

function buildXqxFixture(
  pages: number,
  videoWidth: number,
  height: number,
  paddedWidth: number,
  paper: number,
  source: number
): Uint8Array {
  const bytes: number[] = [];
  const writeAscii = (s: string) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const writeInt = (v: number) => {
    bytes.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  };
  const item = (key: number, value: number) => {
    writeInt(key);
    writeInt(4);
    writeInt(value);
  };

  writeAscii('@PJL JOB\n,XQX');
  writeInt(1);
  writeInt(0);
  for (let i = 0; i < pages; i++) {
    writeInt(3);
    writeInt(6);
    item(0x2000000d, paddedWidth);
    item(0x2000000f, videoWidth);
    item(0x2000000e, height);
    item(0x20000001, paper);
    item(0x20000006, source);
    item(0x20000000, 1);
    writeInt(4);
    writeInt(0);
  }
  writeInt(2);
  writeInt(0);
  return new Uint8Array(bytes);
}

export function runUnitAssertions(): { printChecks: number; xqxChecks: number; usbChecks: number } {
  let printChecks = 0;

  const eq = (actual: unknown, expected: unknown, tag = 'PrintOptions') => {
    printChecks++;
    assertEqual(actual, expected, tag);
  };
  const invalidPages = (input: string, pages: number) => {
    printChecks++;
    let threw = false;
    try {
      PrintOptions.parsePages(input, pages);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error(`Accepted invalid pages: ${input}`);
  };

  eq(PrintOptions.parsePages('', 3), [0, 1, 2]);
  eq(PrintOptions.parsePages('1-3,5,2', 5), [0, 1, 2, 4]);
  eq(PrintOptions.parsePages(' 3, 1 ', 3), [2, 0]);
  eq(PrintOptions.parsePages('50', 100), [49]);
  for (const s of ['0', '4', '2-1', '1,', '1,,2', '-1', '1-', '1--2', 'x', '2147483648', '1/2']) {
    invalidPages(s, 3);
  }
  invalidPages('', 51);
  invalidPages('1-51', 100);
  invalidPages('1', 0);

  eq(PrintOptions.copies('9'), 9);
  eq(PrintOptions.copies(' 1 '), 1);
  for (const s of ['', '0', '10', 'x', '-1']) {
    printChecks++;
    let threw = false;
    try {
      PrintOptions.copies(s);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error(`Accepted invalid copies: ${s}`);
  }

  // Verify Acrobat-style page filtering & booklet signature imposition
  eq(
    PrintOptions.resolveSelectedPages(
      { ...DEFAULT_PRINT_SETTINGS, pageSelection: 'odd', reversePages: true },
      6,
      0
    ),
    [4, 2, 0],
    'OddReversed'
  );
  eq(
    PrintOptions.resolveSelectedPages(
      { ...DEFAULT_PRINT_SETTINGS, pageSelection: 'even' },
      6,
      0
    ),
    [1, 3, 5],
    'EvenPages'
  );
  const bookletSheets = PrintOptions.buildImposedSheets([0, 1, 2, 3], {
    ...DEFAULT_PRINT_SETTINGS,
    sizingMode: 'booklet',
    bookletBinding: 'left',
    bookletSubset: 'both',
  });
  eq(bookletSheets.map((s) => s.slots), [[3, 0], [1, 2]], 'Booklet4Up');

  let xqxChecks = 0;
  const checkXqx = (
    data: Uint8Array,
    count: number,
    valid: boolean,
    w = 4960,
    h = 7016,
    paper = 9,
    source = 7
  ) => {
    xqxChecks++;
    try {
      XqxValidator.validate(data, count, w, h, paper, source);
      if (!valid) throw new Error('Accepted invalid XQX stream');
    } catch (e) {
      if (valid) throw e;
    }
  };

  checkXqx(buildXqxFixture(2, 4960, 7016, 4992, 9, 7), 2, true);
  checkXqx(buildXqxFixture(1, 5100, 6600, 5120, 1, 4), 1, true, 5100, 6600, 1, 4);
  checkXqx(buildXqxFixture(1, 4960, 7016, 4992, 9, 7), 2, false);
  checkXqx(buildXqxFixture(1, 4992, 7016, 4992, 9, 7), 1, false);
  checkXqx(buildXqxFixture(1, 4960, 7016, 4992, 1, 7), 1, false);
  checkXqx(buildXqxFixture(1, 4960, 7016, 4992, 9, 4), 1, false);
  checkXqx(buildXqxFixture(1, 4960, 7016, 4992, 9, 7).slice(0, 15), 1, false);

  const usbChecks = UsbIo.selfTest();

  return { printChecks, xqxChecks, usbChecks };
}
