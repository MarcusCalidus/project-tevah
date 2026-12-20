import { crc32, deflateRawSync } from 'node:zlib';

/**
 * A ZIP file written with node:zlib alone (no dependency). The same entries give the same bytes: entries are sorted by path
 * (byte order), every entry has the same fixed time (1 January 1980, the earliest a ZIP can say), no extra fields, no comment, and
 * the same attributes. Names are UTF-8 (flag bit 11). No ZIP64: a package is far below 4 GiB (tools/itch/check.ts refuses more).
 */
export interface ZipEntry {
  /** Path with `/`, no leading slash. */
  path: string;
  data: Buffer;
}

/** Files that are compressed already: stored, not deflated again. */
const STORED_EXTENSIONS = new Set(['.aac', '.m4a', '.mp3', '.ogg', '.opus', '.woff', '.woff2', '.png', '.jpg', '.jpeg', '.webp', '.zip']);

const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
const VERSION_MADE_BY = (3 << 8) | 20; // Unix, ZIP 2.0
const VERSION_NEEDED = 20;
const UTF8_FLAG = 0x0800;
const EXTERNAL_ATTRIBUTES = (0o100644 << 16) >>> 0;

const extensionOf = (path: string): string => {
  const dot = path.lastIndexOf('.');
  return dot < 0 ? '' : path.slice(dot).toLowerCase();
};

/** Byte order of the UTF-8 names, so that the order does not depend on the machine's locale. */
const byPath = (a: ZipEntry, b: ZipEntry): number => Buffer.compare(Buffer.from(a.path, 'utf8'), Buffer.from(b.path, 'utf8'));

export function makeZip(entries: readonly ZipEntry[]): Buffer {
  const sorted = [...entries].sort(byPath);
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of sorted) {
    const name = Buffer.from(entry.path, 'utf8');
    const deflated = STORED_EXTENSIONS.has(extensionOf(entry.path)) ? undefined : deflateRawSync(entry.data, { level: 9 });
    const deflate = deflated !== undefined && deflated.length < entry.data.length;
    const body = deflate ? deflated : entry.data;
    const method = deflate ? 8 : 0;
    const crc = crc32(entry.data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(VERSION_NEEDED, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(VERSION_MADE_BY, 4);
    head.writeUInt16LE(VERSION_NEEDED, 6);
    head.writeUInt16LE(UTF8_FLAG, 8);
    head.writeUInt16LE(method, 10);
    head.writeUInt16LE(DOS_TIME, 12);
    head.writeUInt16LE(DOS_DATE, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(body.length, 20);
    head.writeUInt32LE(entry.data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt32LE(EXTERNAL_ATTRIBUTES, 38);
    head.writeUInt32LE(offset, 42);

    parts.push(local, name, body);
    central.push(head, name);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(sorted.length, 8);
  end.writeUInt16LE(sorted.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}
