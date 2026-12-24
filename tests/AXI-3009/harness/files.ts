import { crc32, deflateSync } from 'node:zlib';

/** AXI-3097: papers written by hand, so that a test knows which page holds which words. All of it is invented. */
const HELVETICA = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

const textStream = (text: string) => Buffer.from(`BT /F1 12 Tf 14 TL 72 720 Td ${text.split('\n').map((line) => `(${line}) Tj T*`).join(' ')} ET`, 'latin1');

/** One text for each page. No text may hold a bracket or a backslash. */
export const pdfOf = (pages: string[]): Buffer => pdfWith(pages.map(textStream));

/** One page of 300,000 pieces of text, in a file of a few kilobytes. */
export const densePdf = (): Buffer => pdfWith([Buffer.from(`BT /F1 9 Tf ${'1 0 0 1 20 20 Tm (a) Tj 1 0 0 1 300 400 Tm (b) Tj '.repeat(150_000)} ET`)]);

function pdfWith(streams: Buffer[]): Buffer {
  const pages = streams.flatMap((stream, index) => {
    const packed = deflateSync(stream);
    const page = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * index} 0 R >>`;
    return [Buffer.from(page), Buffer.concat([Buffer.from(`<< /Length ${packed.length} /Filter /FlateDecode >>\nstream\n`), packed, Buffer.from('\nendstream')])];
  });
  const kids = streams.map((_, index) => `${4 + 2 * index} 0 R`).join(' ');
  const catalog = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${streams.length} >>`, HELVETICA];
  return assembled([...catalog.map((each) => Buffer.from(each)), ...pages]);
}

function assembled(objects: Buffer[]): Buffer {
  const parts = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [];
  let size = parts[0].length;
  objects.forEach((object, index) => {
    offsets.push(size);
    const whole = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from('\nendobj\n')]);
    parts.push(whole);
    size += whole.length;
  });
  const count = objects.length + 1;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  return Buffer.concat([...parts, Buffer.from(`xref\n0 ${count}\n0000000000 65535 f \n${entries}trailer << /Size ${count} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF`)]);
}

const WORD_NAMES = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const TYPES = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';

/** A Word file with these paragraphs. */
export function docxOf(paragraphs: string[]): Buffer {
  const body = paragraphs.map((text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`).join('');
  const document = `<?xml version="1.0"?><w:document ${WORD_NAMES}><w:body>${body}</w:body></w:document>`;
  return zipOf({ '[Content_Types].xml': TYPES, 'word/document.xml': document });
}

/** Stored, not packed: that is all a small Word file needs. */
function zipOf(files: Record<string, string>): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt32LE(crc32(data), 10);
    facts.writeUInt32LE(data.length, 14);
    facts.writeUInt32LE(data.length, 18);
    facts.writeUInt16LE(name.length, 22);
    const entry = Buffer.concat([Buffer.from('PK\x03\x04'), facts, Buffer.from(name), data]);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), facts, rest, Buffer.from(name)]));
    local.push(entry);
    offset += entry.length;
  }
  const list = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(central.length, 4);
  end.writeUInt16LE(central.length, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...local, list, Buffer.from('PK\x05\x06'), end]);
}
