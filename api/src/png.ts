import { crc32, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
/** Far more than a drawn signature needs. Stops a small file that unpacks to an enormous one. */
const MAX_UNPACKED_BYTES = 64 * 1024 * 1024;

/** Whether the bytes are one complete PNG: every chunk intact, image data that unpacks, nothing after it. */
export function isPng(file: Buffer): boolean {
  if (!file.subarray(0, 8).equals(SIGNATURE)) return false;
  const imageData: Buffer[] = [];
  let at = 8;
  while (at + 12 <= file.length) {
    const length = file.readUInt32BE(at);
    const end = at + 12 + length;
    if (end > file.length) return false;
    const type = file.toString('latin1', at + 4, at + 8);
    const data = file.subarray(at + 8, end - 4);
    if (crc32(file.subarray(at + 4, end - 4)) !== file.readUInt32BE(end - 4)) return false;
    if ((at === 8) !== (type === 'IHDR')) return false;
    if (type === 'IHDR' && (length !== 13 || !data.readUInt32BE(0) || !data.readUInt32BE(4))) return false;
    if (type === 'IDAT') imageData.push(data);
    if (type === 'IEND') return end === file.length && unpacks(Buffer.concat(imageData));
    at = end;
  }
  return false;
}

function unpacks(imageData: Buffer): boolean {
  try {
    return inflateSync(imageData, { maxOutputLength: MAX_UNPACKED_BYTES }).length > 0;
  } catch {
    return false;
  }
}
