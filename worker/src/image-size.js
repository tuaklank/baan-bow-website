// อ่านความกว้าง/สูงของไฟล์ภาพจากหัวไฟล์ตรงๆ — Worker ไม่มีไลบรารีอ่านภาพ
// และเราต้องรู้แค่สองตัวเลขนี้เพื่อบอกว่าเป็นภาพแนวนอนหรือแนวตั้ง จึงไม่ต้องถอดภาพทั้งใบ
// คืน { width, height } หรือ null ถ้าอ่านไม่ออก (อ่านไม่ออกให้ผู้เรียกตัดสินใจเอง)

const be16 = (b, i) => (b[i] << 8) | b[i + 1];
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le16 = (b, i) => b[i] | (b[i + 1] << 8);
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const tag = (b, i, s) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));

/** JPEG: ไล่ marker จนเจอ SOF (C0-CF ยกเว้น C4/C8/CC ที่ไม่ใช่ขนาดภาพ) */
function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xFF) { i++; continue; }          // ข้าม padding FF ซ้อน
    const m = b[i + 1];
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    const len = be16(b, i + 2);
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { height: be16(b, i + 5), width: be16(b, i + 7) };
    }
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

/** WebP: ได้ทั้งสามแบบ VP8 (lossy) VP8L (lossless) VP8X (extended) */
function webpSize(b) {
  if (tag(b, 12, 'VP8 ')) return { width: le16(b, 26) & 0x3FFF, height: le16(b, 28) & 0x3FFF };
  if (tag(b, 12, 'VP8L')) {
    const n = le32(b, 21);
    return { width: (n & 0x3FFF) + 1, height: ((n >> 14) & 0x3FFF) + 1 };
  }
  if (tag(b, 12, 'VP8X')) {
    const w = b[24] | (b[25] << 8) | (b[26] << 16);
    const h = b[27] | (b[28] << 8) | (b[29] << 16);
    return { width: w + 1, height: h + 1 };
  }
  return null;
}

export function readImageSize(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 32) return null;

  // PNG: ขนาดอยู่ใน IHDR ซึ่งเป็น chunk แรกเสมอ
  if (b[0] === 0x89 && tag(b, 1, 'PNG')) return { width: be32(b, 16), height: be32(b, 20) };
  if (tag(b, 0, 'GIF8')) return { width: le16(b, 6), height: le16(b, 8) };
  if (tag(b, 0, 'RIFF') && tag(b, 8, 'WEBP')) return webpSize(b);
  if (b[0] === 0xFF && b[1] === 0xD8) return jpegSize(b);
  return null;
}

/** ภาพแนวนอน = กว้างมากกว่าสูง (จัตุรัสไม่นับ) */
export const isLandscape = (size) => Boolean(size && size.width > size.height);
