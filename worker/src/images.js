// ภาพแนบของเอกสาร — ส่งรูปเข้าไลน์ แล้วสั่งเลขที่เอกสารว่าแนบใบไหน
//
// ทำไมต้องสั่งเลขที่เอง: ข้อความรูปของไลน์ไม่มีแคปชั่นติดมาด้วย บอทจึงรู้ไม่ได้เลย
// ว่ารูปที่เพิ่งส่งมาเป็นของใบไหน การเดาเอาจากใบล่าสุดเคยคิดไว้แต่ไม่เอา เพราะ
// เจ้าของร้านออกเอกสารหลายใบติดกันแล้วค่อยส่งรูป ภาพจะไปแปะผิดใบเงียบๆ
//
// สั่งได้สองทางให้เหมือนกันทุกอย่าง ใครถนัดทางไหนก็ทางนั้น
//   ส่งรูปก่อน -> "แนบภาพ QT191169001"   (รูปที่ค้างอยู่ทั้งหมดไปลงใบนั้น)
//   สั่งก่อน   -> "แนบภาพ QT191169001" แล้วส่งรูป (รูปที่ส่งเข้ามาลงใบนั้นทันที)
//
// ไฟล์ภาพเก็บบน R2 (binding IMG) ไม่เก็บลง D1 — เหตุผลอยู่ใน migration 0009
import {
  docByNo, docById, recentDocs, addDocImage, docImages, pendingDocImages,
  attachImages, deleteDocImages, setImageTarget, imageTarget, clearImageTarget,
} from './db.js';
import { fetchLineImage } from './line.js';
import { readImageSize, isLandscape } from './image-size.js';

export const IMAGE_MAX_BYTES = 8 * 1024 * 1024;   // รูปจากมือถือปกติ 0.2-3MB เผื่อไว้เยอะแล้ว
export const IMAGE_MAX_PER_DOC = 3;               // ภาพอยู่ในแถบเดียวในตาราง เกิน 3 ใบแต่ละใบแคบจนดูไม่ออก
const TARGET_TTL_MIN = 60;                        // เลขที่ที่สั่งไว้ล่วงหน้า อยู่ได้หนึ่งชั่วโมง
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const docUrl = (env, row) => `${env.BASE_URL || ''}/d/${row.token}`;

/** ที่อยู่ของภาพหนึ่งใบ — อยู่ใต้ /d/ เดิม จึงไม่ต้องผูก route ใหม่บน Cloudflare */
export const imageUrl = (token, id) => `/d/${token}/img/${id}`;

/**
 * เลขที่เอกสารที่คนพิมพ์มา -> รูปมาตรฐาน
 * รับทั้ง "qt191169001", "QT-191169-001", "QT 191169 001" — คนพิมพ์มีขีดมีเว้นวรรคปนกันหมด
 */
export function readDocNo(text) {
  const s = String(text ?? '').toUpperCase().replace(/[\s\-–—.]/g, '');
  return /^(QT|RC|TI|RT)\d{9,}$/.test(s) ? s : null;
}

// ต้องจบคำจริงๆ ไม่ให้ไปจับคำที่ขึ้นต้นเหมือนกันแต่คนละความหมาย
// ("รูปแบบคำสั่ง" / "ภาพรวมเดือนนี้" ต้องไม่ถูกอ่านเป็นคำสั่งเรื่องภาพ)
const IMG_RAW = '(?:ภาพประกอบ|รูปภาพ|ภาพ|รูป)';
const IMG_WORD = IMG_RAW + '(?![\\u0E00-\\u0E7F])';

/**
 * อ่านคำสั่งเรื่องภาพ — คืน null ถ้าไม่ใช่คำสั่งเรื่องภาพ ให้ข้อความไหลไปทางเดิม
 *   {kind:'attach', docNo}      แนบภาพ (หรือจำเลขที่ไว้รอภาพ)
 *   {kind:'view', docNo}        ดูว่าใบนั้นมีกี่ภาพ
 *   {kind:'delete', docNo, n}   ลบภาพที่ n ของใบนั้น (n = null คือลบทั้งใบ)
 *   {kind:'drop'}               ทิ้งภาพที่ค้างรอแนบ
 *   {kind:'help'}               วิธีแนบภาพ
 *   {error}                     เป็นคำสั่งเรื่องภาพแน่ แต่อ่านเลขที่ไม่ออก
 */
export function parseImageCmd(msg) {
  const s = String(msg).trim().replace(/\s*(?:นะครับ|นะคะ|ครับ|ค่ะ|คะ)$/u, '').trim();

  if (new RegExp(`^(?:วิธี(?:แนบ|ใส่)?|ช่วย)${IMG_RAW}$|^${IMG_RAW}\\s*\\?$`, 'u').test(s)) return { kind: 'help' };
  if (new RegExp(`^(?:ทิ้ง|ล้าง|ยกเลิก)${IMG_RAW}\\s*(?:ที่)?\\s*(?:ค้าง|รอ|รอแนบ)?$`, 'u').test(s)) return { kind: 'drop' };

  const del = s.match(new RegExp(`^ลบ${IMG_RAW}\\s*(.*)$`, 'su'));
  if (del) {
    const t = del[1].trim();
    // "ลบภาพ QT... 2" = ลบภาพที่สองของใบนั้น; ไม่มีเลขต่อท้าย = ลบทั้งใบ
    const m = t.match(/^(\S+)(?:\s+(?:ภาพ(?:ที่)?\s*)?#?(\d+))?$/su);
    const docNo = m && readDocNo(m[1]);
    if (!docNo) return { error: `ลบภาพของใบไหนครับ เช่น "ลบภาพ ${PREFIX_EG}"` };
    return { kind: 'delete', docNo, n: m[2] ? Number(m[2]) : null };
  }

  // คำกริยานำหน้า: แนบ/ใส่/เพิ่ม/ติด = สั่งแนบ, ดู หรือไม่มีคำกริยา = ขอดูว่ามีกี่ภาพ
  const att = s.match(new RegExp(`^(แนบ|ใส่|เพิ่ม|ติด|ขอดู|ดู)?\\s*${IMG_WORD}\\s*(?:แนบ)?\\s*(.*)$`, 'su'));
  if (!att) return null;
  const verb = att[1] ?? '';
  const rest = att[2].trim();
  const wantAttach = /^(?:แนบ|ใส่|เพิ่ม|ติด)$/.test(verb);
  if (!rest) return { kind: 'help' };
  const docNo = readDocNo(rest);
  // สั่งแนบแน่ๆ แต่เลขที่อ่านไม่ออก = บอกให้แก้; ไม่มีคำกริยาแล้วตามด้วยอย่างอื่น
  // ไม่ใช่คำสั่งเรื่องภาพ ปล่อยให้ไหลไปทางเดิม ("รูป 3 ชิ้นนี้ทำเสร็จแล้ว")
  if (!docNo) {
    return wantAttach
      ? { error: `อ่านเลขที่เอกสารไม่ออกครับ ("${rest}")\nพิมพ์เลขที่เต็มๆ เช่น "แนบภาพ ${PREFIX_EG}"` }
      : null;
  }
  return { kind: wantAttach ? 'attach' : 'view', docNo };
}

const PREFIX_EG = 'QT191169001';

/** วิธีใช้ — ส่งให้เมื่อพิมพ์ "วิธีแนบภาพ" และต่อท้ายข้อความตอนรับภาพใบแรก */
export const IMAGE_HELP = `📷 วิธีแนบภาพในเอกสาร

ส่งรูปเข้ามาในแชตนี้ แล้วบอกเลขที่เอกสาร
• แนบภาพ ${PREFIX_EG}

สั่งเลขที่ไว้ก่อนแล้วค่อยส่งรูปก็ได้ (จำไว้ ${TARGET_TTL_MIN} นาที)

⚠️ รับเฉพาะภาพแนวนอน (กว้างมากกว่าสูง) ภาพแนวตั้งส่งมาจะไม่รับ
แนบได้ใบละไม่เกิน ${IMAGE_MAX_PER_DOC} ภาพ จะแนบภาพเดียวก็ได้

👀 ดู / 🗑 ลบ
• ภาพ ${PREFIX_EG}          (มีกี่ภาพ + ลิงก์)
• ลบภาพ ${PREFIX_EG} 2      (ลบภาพที่ 2)
• ลบภาพ ${PREFIX_EG}        (ลบทุกภาพของใบนั้น)
• ทิ้งภาพ                     (ทิ้งรูปที่ส่งมาแล้วยังไม่ได้แนบ)

ภาพไปอยู่ในช่องรายการสินค้าของเอกสาร หน้าเดียวจบ ไม่มีหน้าสอง
รายการน้อย ที่ว่างเยอะ ภาพก็ใหญ่ตาม รายการเยอะ ภาพก็เล็กลงเอง`;

/** เลขที่เอกสารล่าสุด 3 ใบ — ต่อท้ายข้อความ "ไม่พบเลขที่" ให้คัดลอกไปใช้ได้เลย */
async function recentDocNos(db) {
  const rows = await recentDocs(db, 3);
  return rows.length ? `\n\nเลขที่ล่าสุด\n${rows.map((r) => `• ${r.doc_no}`).join('\n')}` : '';
}

async function findDoc(db, docNo) {
  const row = await docByNo(db, docNo);
  if (!row) return { error: `ไม่พบเอกสารเลขที่ ${docNo} ครับ${await recentDocNos(db)}` };
  if (row.status === 'void') return { error: `${docNo} ถูกยกเลิกไปแล้ว แนบภาพไม่ได้ครับ` };
  return { row };
}

const sizeTxt = (bytes) => (bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' : Math.round(bytes / 1024) + ' KB');


/**
 * คำสั่งเรื่องภาพทางข้อความ — คืน null ถ้าไม่ใช่คำสั่งเรื่องภาพ
 * เรียกจาก handleText ก่อนทาง AI เพราะรูปแบบตายตัว อ่านตรงๆ ได้ ไม่ต้องเสียค่าเรียก AI
 */
export async function doImageCommand(env, uid, msg) {
  const cmd = parseImageCmd(msg);
  if (!cmd) return null;
  if (cmd.error) return cmd.error;
  const db = env.DB;

  if (cmd.kind === 'help') return IMAGE_HELP;

  if (cmd.kind === 'drop') {
    const waiting = await pendingDocImages(db, uid);
    await clearImageTarget(db, uid);
    if (!waiting.length) return 'ไม่มีภาพค้างรอแนบอยู่ครับ';
    await removeImages(env, waiting);
    return `ทิ้งภาพที่รอแนบ ${waiting.length} ภาพแล้วครับ`;
  }

  const found = await findDoc(db, cmd.docNo);
  if (found.error) return found.error;
  const row = found.row;

  if (cmd.kind === 'view') {
    const images = await docImages(db, row.id);
    if (!images.length) return `${row.doc_no} ยังไม่มีภาพแนบครับ\nส่งรูปเข้ามาแล้วพิมพ์ "แนบภาพ ${row.doc_no}"`;
    return `📷 ${row.doc_no} มี ${images.length} ภาพ\n`
      + images.map((im, i) => `ภาพที่ ${i + 1} · ${sizeTxt(im.bytes)}`).join('\n')
      + `\n\n${docUrl(env, row)}`;
  }

  if (cmd.kind === 'delete') {
    const images = await docImages(db, row.id);
    if (!images.length) return `${row.doc_no} ไม่มีภาพให้ลบครับ`;
    if (cmd.n == null) {
      await removeImages(env, images);
      return `ลบภาพของ ${row.doc_no} ทั้ง ${images.length} ภาพแล้วครับ\n${docUrl(env, row)}`;
    }
    const one = images[cmd.n - 1];
    if (!one) return `${row.doc_no} มีแค่ ${images.length} ภาพครับ ไม่มีภาพที่ ${cmd.n}`;
    await removeImages(env, [one]);
    return `ลบภาพที่ ${cmd.n} ของ ${row.doc_no} แล้วครับ (เหลือ ${images.length - 1} ภาพ)\n${docUrl(env, row)}`;
  }

  // kind = attach
  const waiting = await pendingDocImages(db, uid);
  if (!waiting.length) {
    await setImageTarget(db, uid, row.id);
    return `จำไว้แล้วครับ — ส่งรูปเข้ามาได้เลย จะแนบกับ ${row.doc_no}\n(จำไว้ ${TARGET_TTL_MIN} นาที)`;
  }

  const have = (await docImages(db, row.id)).length;
  const room = IMAGE_MAX_PER_DOC - have;
  if (room <= 0) {
    return `${row.doc_no} มีภาพครบ ${IMAGE_MAX_PER_DOC} ภาพแล้วครับ\nลบภาพเก่าออกก่อน เช่น "ลบภาพ ${row.doc_no} 1"`;
  }
  // เกินโควตาใบนี้ให้แนบเท่าที่รับได้ ส่วนที่เหลือค้างรอไว้แนบใบอื่น ไม่ทิ้งรูปของเจ้าของร้านเอง
  const take = waiting.slice(0, room);
  const over = waiting.length - take.length;
  const n = await attachImages(db, take.map((r) => r.id), row.id);
  if (!over) await clearImageTarget(db, uid);
  const images = await docImages(db, row.id);
  return `📎 แนบ ${n} ภาพกับ ${row.doc_no} แล้วครับ (ใบนี้มี ${images.length} ภาพ)\n`
    + (over ? `อีก ${over} ภาพยังค้างรออยู่ — สั่งเลขที่ใบอื่นได้เลย\n` : '')
    + docUrl(env, row);
}

/** ลบทั้งไฟล์บน R2 และแถวใน D1 — ลบไฟล์ก่อน ถ้าแถวหายแต่ไฟล์ค้างจะไม่มีใครตามไปลบได้อีก */
async function removeImages(env, rows) {
  for (const r of rows) {
    try {
      await env.IMG?.delete(r.r2_key);
    } catch (e) {
      console.error('R2 delete', r.r2_key, e);
    }
  }
  await deleteDocImages(env.DB, rows.map((r) => r.id));
}

function newKey(mime) {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  const ext = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[mime] || 'jpg';
  return `doc/${[...b].map((x) => x.toString(16).padStart(2, '0')).join('')}.${ext}`;
}

/**
 * ทางเข้าของ webhook เมื่อมีคนส่งรูป — กั้นคนนอกแบบเดียวกับ handleText
 * คนที่ไม่อยู่ใน ALLOWED_USER_IDS ส่งรูปมาก็ไม่ตอบและไม่เก็บไฟล์ (ไม่เสียพื้นที่ R2 เปล่า)
 */
export async function handleImage(env, uid, messageId) {
  const allowed = (env.ALLOWED_USER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(uid)) {
    console.log('ไม่ได้รับอนุญาต (ภาพ) userId=' + uid);
    return null;
  }
  return doLineImage(env, uid, messageId);
}

/**
 * รับรูปที่ส่งเข้ามาในแชต — เรียกจาก handleImage
 * สั่งเลขที่ไว้ก่อนแล้วก็ลงใบนั้นทันที ไม่ได้สั่งก็เก็บไว้เป็น "รอแนบ"
 */
export async function doLineImage(env, uid, messageId) {
  const db = env.DB;
  if (!env.IMG) return '⚠️ ยังไม่ได้ผูกที่เก็บภาพ (R2) ครับ';

  const got = await fetchLineImage(env, messageId);
  if (!got) return '⚠️ ดึงรูปจากไลน์ไม่สำเร็จ ลองส่งใหม่อีกครั้งครับ';
  if (!ALLOWED_MIME.includes(got.mime)) return `ไฟล์ชนิด ${got.mime} แนบไม่ได้ครับ ใช้ได้เฉพาะรูปภาพ`;
  if (got.bytes.byteLength > IMAGE_MAX_BYTES) {
    return `รูปใหญ่ ${sizeTxt(got.bytes.byteLength)} เกินที่รับได้ (${sizeTxt(IMAGE_MAX_BYTES)}) ครับ`;
  }

  // รับเฉพาะภาพแนวนอน — ช่องรายการสินค้าเป็นแถบเตี้ยๆ ภาพแนวตั้งใส่ลงไปแล้วเหลือนิดเดียว
  // ไม่รับตั้งแต่ตอนส่ง ดีกว่าไปเห็นว่าเล็กจนดูไม่ออกตอนเปิดเอกสารให้ลูกค้าดู
  const size = readImageSize(got.bytes);
  if (!size) return 'อ่านขนาดรูปไม่ออกครับ ลองส่งใหม่เป็น JPG หรือ PNG';
  if (!isLandscape(size)) {
    return `รับเฉพาะภาพแนวนอนครับ (รูปนี้ ${size.width}×${size.height} เป็นแนว${size.width === size.height ? 'จัตุรัส' : 'ตั้ง'})\n`
      + 'ถ่ายใหม่แบบแนวนอน หรือครอบตัดให้กว้างกว่าสูงก่อนส่งมา';
  }

  // เลขที่ที่สั่งไว้ล่วงหน้า — เกินอายุแล้วไม่ใช้ กันรูปของงานวันนี้ไปลงใบของเมื่อวาน
  const t = await imageTarget(db, uid);
  let target = null;
  if (t) {
    const fresh = Date.now() - Date.parse(t.set_at.replace(' ', 'T') + 'Z') < TARGET_TTL_MIN * 60_000;
    const row = fresh ? await docById(db, t.doc_id) : null;
    if (row && row.status !== 'void') target = row;
    else await clearImageTarget(db, uid);
  }

  if (target && (await docImages(db, target.id)).length >= IMAGE_MAX_PER_DOC) {
    await clearImageTarget(db, uid);
    target = null;
  }

  const key = newKey(got.mime);
  await env.IMG.put(key, got.bytes, { httpMetadata: { contentType: got.mime } });
  await addDocImage(db, {
    user_id: uid, doc_id: target?.id ?? null, r2_key: key, mime: got.mime, bytes: got.bytes.byteLength,
    width: size.width, height: size.height,
  });

  if (target) {
    const images = await docImages(db, target.id);
    return `📎 แนบภาพที่ ${images.length} กับ ${target.doc_no} แล้วครับ\n${docUrl(env, target)}`;
  }

  const waiting = await pendingDocImages(db, uid);
  return `📷 รับรูปแล้วครับ (รอแนบ ${waiting.length} ภาพ)\n`
    + `แนบกับใบไหน พิมพ์เลขที่มาเลย เช่น "แนบภาพ ${PREFIX_EG}"`
    + (waiting.length === 1 ? `\n\nดูวิธีทั้งหมด พิมพ์ "วิธีแนบภาพ"` : '');
}

