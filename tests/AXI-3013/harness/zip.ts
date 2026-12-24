import { crc32, inflateRawSync } from 'node:zlib';

/** Just enough of the zip format to open a Word file and to pack a small table delivery. */
const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
type Files = Record<string, Buffer>;

function readEntry(zip: Buffer, at: number): { name: string; data: Buffer; next: number } {
  const [nameLength, extraLength, commentLength] = [28, 30, 32].map((offset) => zip.readUInt16LE(at + offset));
  const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
  const local = zip.readUInt32LE(at + 42);
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const packed = zip.subarray(start, start + zip.readUInt32LE(at + 20));
  const data = zip.readUInt16LE(at + 10) === 0 ? Buffer.from(packed) : inflateRawSync(packed);
  return { name, data, next: at + 46 + nameLength + extraLength + commentLength };
}

export function unzip(zip: Buffer): Files {
  const files: Files = {};
  const end = zip.lastIndexOf(Buffer.from('504b0506', 'hex'));
  let at = zip.readUInt32LE(end + 16);
  while (zip.readUInt32LE(at) === CENTRAL) {
    const { name, data, next } = readEntry(zip, at);
    files[name] = data;
    at = next;
  }
  return files;
}

function header(signature: number, name: Buffer, data: Buffer, offset: number): Buffer {
  const isCentral = signature === CENTRAL;
  const shift = isCentral ? 2 : 0;
  const head = Buffer.alloc(isCentral ? 46 : 30);
  head.writeUInt32LE(signature, 0);
  if (isCentral) head.writeUInt16LE(20, 4);
  head.writeUInt16LE(20, 4 + shift);
  head.writeUInt16LE(0x21, 12 + shift);
  head.writeUInt32LE(crc32(data), 14 + shift);
  head.writeUInt32LE(data.length, 18 + shift);
  head.writeUInt32LE(data.length, 22 + shift);
  head.writeUInt16LE(name.length, 26 + shift);
  if (isCentral) head.writeUInt32LE(offset, 42);
  return Buffer.concat([head, name]);
}

/** A zip whose entries are stored as they are. */
export function zipOf(files: Files): Buffer {
  const entries = Object.entries(files);
  const [parts, central]: [Buffer[], Buffer[]] = [[], []];
  let offset = 0;
  for (const [name, data] of entries) {
    const local = Buffer.concat([header(LOCAL, Buffer.from(name), data, 0), data]);
    central.push(header(CENTRAL, Buffer.from(name), data, offset));
    parts.push(local);
    offset += local.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(Buffer.concat(central).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}
