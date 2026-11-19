// ภาพแนบในเอกสาร: ส่งรูปเข้าไลน์ แล้วสั่งเลขที่เอกสารเองว่าแนบใบไหน
// ที่ต้องคุมให้แน่คือ (1) ไม่มีเลขที่ = ไม่แนบเข้าใบไหนเอง รอไว้ก่อน
// (2) ภาพโผล่ในหน้าเอกสารจริง (3) เดา id ข้ามเอกสารไม่ได้ (4) คำสั่งเรื่องภาพ
// ไม่ไปกินข้อความอื่นที่ขึ้นต้นด้วย "รูป..." หรือ "ภาพ..."
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './d1.js';
import {
  issueDocument, docByNo, docImages, pendingDocImages, docImageById, addDocImage,
} from '../src/db.js';
import { parseImageCmd, readDocNo, doImageCommand, doLineImage, IMAGE_MAX_PER_DOC } from '../src/images.js';
import { readImageSize } from '../src/image-size.js';
import { renderDoc, fitImages } from '../src/render.js';
import { compute } from '../src/money.js';

const UID = 'U-owner';

/** PNG ปลอมที่มีแค่หัวไฟล์ — readImageSize อ่าน IHDR พอ ไม่ต้องมีเนื้อภาพจริง */
function png(w, h) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 0);
  b.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}

/** JPEG ปลอม: SOI + SOF0 ที่บอกขนาด */
function jpg(w, h) {
  const b = new Uint8Array(40);
  b.set([0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x11, 0x08], 0);
  const dv = new DataView(b.buffer);
  dv.setUint16(7, h);
  dv.setUint16(9, w);
  return b;
}

/** ให้ fetch คืนรูปตามขนาดที่สั่ง — ค่าเริ่มต้นเป็นภาพแนวนอน */
const mockImage = (t, bytes = png(1600, 1200), mime = 'image/png') =>
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes, { headers: { 'content-type': mime } }));

/** env จำลอง: D1 ในหน่วยความจำ + R2 เป็น Map + ไลน์คืนไบต์ปลอม */
function fakeEnv(db) {
  const bucket = new Map();
  return {
    DB: db,
    BASE_URL: 'https://example.test',
    ALLOWED_USER_IDS: UID,
    LINE_CHANNEL_ACCESS_TOKEN: 'x',
    IMG: {
      put: async (k, v, o) => { bucket.set(k, { v, o }); },
      get: async (k) => (bucket.has(k) ? { body: bucket.get(k).v, httpEtag: '"e"' } : null),
      delete: async (k) => { bucket.delete(k); },
    },
    _bucket: bucket,
  };
}

/**
 * ออกเอกสารจริงด้วย issueDocument — เลขที่จึงเป็นของระบบเอง
 * ใบแรกของฐานข้อมูลใหม่ที่ออกวันที่ 19/11/2569 ได้ QT191169001 เสมอ (ดู numbering.js)
 */
async function newDoc(db) {
  const totals = compute({ items: [{ name: 'โบว์ ML', qty: 1, unit_price: 2900 }], vat_mode: 'none' });
  return issueDocument(db, {
    type: 'quotation',
    issue_date: '2026-11-19',
    valid_until: '2026-12-04',
    customer: { name: 'คุณเอ' },
    lines: totals.lines,
    discount: totals.discount,
    vat_mode: totals.vat_mode,
    subtotal: totals.subtotal,
    base: totals.base,
    vat: totals.vat,
    wht_rate: totals.wht_rate,
    wht: totals.wht,
    total: totals.total,
    net_payable: totals.net_payable,
    seller: 'baanbow',
  });
}

// ---------- อ่านคำสั่ง ----------

test('เลขที่เอกสารรับได้ทั้งมีขีด มีเว้นวรรค และพิมพ์เล็ก', () => {
  assert.equal(readDocNo('QT191169001'), 'QT191169001');
  assert.equal(readDocNo('qt-191169-001'), 'QT191169001');
  assert.equal(readDocNo('QT 191169 001'), 'QT191169001');
  assert.equal(readDocNo('191169001'), null, 'ไม่มีคำนำหน้าประเภท = อ่านไม่ออก');
});

test('แยกคำสั่งแนบ ดู ลบ และทิ้งออกจากกันได้', () => {
  assert.deepEqual(parseImageCmd('แนบภาพ QT191169001'), { kind: 'attach', docNo: 'QT191169001' });
  assert.deepEqual(parseImageCmd('ใส่รูป qt-191169-001'), { kind: 'attach', docNo: 'QT191169001' });
  assert.deepEqual(parseImageCmd('ภาพ QT191169001'), { kind: 'view', docNo: 'QT191169001' });
  assert.deepEqual(parseImageCmd('ลบภาพ QT191169001'), { kind: 'delete', docNo: 'QT191169001', n: null });
  assert.deepEqual(parseImageCmd('ลบภาพ QT191169001 2'), { kind: 'delete', docNo: 'QT191169001', n: 2 });
  assert.equal(parseImageCmd('ทิ้งภาพ').kind, 'drop');
  assert.equal(parseImageCmd('วิธีแนบภาพ').kind, 'help');
});

test('สั่งแนบแต่ไม่ใส่เลขที่ = บอกให้ใส่ ไม่ใช่เดาใบให้', () => {
  assert.match(parseImageCmd('แนบภาพ 3').error, /เลขที่/);
  assert.equal(parseImageCmd('แนบภาพ').kind, 'help');
});

test('ข้อความอื่นที่ขึ้นต้นด้วยรูป/ภาพ ไม่ถูกกินเป็นคำสั่งเรื่องภาพ', () => {
  assert.equal(parseImageCmd('รูปแบบคำสั่งมีอะไรบ้าง'), null);
  assert.equal(parseImageCmd('ภาพรวมเดือนนี้'), null);
  assert.equal(parseImageCmd('รูป 3 ชิ้นนี้ทำเสร็จแล้ว'), null);
  assert.equal(parseImageCmd('สั่งโบว์ ML แดงทอง 10 ชิ้น'), null);
});

// ---------- รับภาพแล้วแนบ ----------

test('ส่งรูปมาเฉยๆ ไม่แนบเข้าใบไหนเอง รอจนสั่งเลขที่', async (t) => {
  const db = freshDb();
  const env = fakeEnv(db);
  const doc = await newDoc(db);
  mockImage(t);

  const got = await doLineImage(env, UID, 'm1');
  assert.match(got, /รอแนบ 1 ภาพ/);
  assert.equal((await docImages(db, doc.id)).length, 0, 'ยังไม่สั่งเลขที่ = ยังไม่ผูกกับใบไหน');
  assert.equal((await pendingDocImages(db, UID)).length, 1);
  assert.equal(env._bucket.size, 1, 'ไฟล์ขึ้น R2 แล้ว รอแค่ผูกเลขที่');

  const ans = await doImageCommand(env, UID, 'แนบภาพ QT191169001');
  assert.match(ans, /แนบ 1 ภาพ/);
  assert.match(ans, /QT191169001/);
  assert.equal((await docImages(db, doc.id)).length, 1);
  assert.equal((await pendingDocImages(db, UID)).length, 0);
});

test('สั่งเลขที่ไว้ก่อนแล้วส่งรูป = แนบทันที', async (t) => {
  const db = freshDb();
  const env = fakeEnv(db);
  const doc = await newDoc(db);
  mockImage(t);

  const first = await doImageCommand(env, UID, 'แนบภาพ QT191169001');
  assert.match(first, /ส่งรูปเข้ามาได้เลย/);

  const got = await doLineImage(env, UID, 'm1');
  assert.match(got, /แนบภาพที่ 1 กับ QT191169001/);
  assert.equal((await docImages(db, doc.id)).length, 1);
});

test('เลขที่ไม่มีจริงหรือถูกยกเลิก = ไม่แนบ และบอกเลขที่ล่าสุดให้', async () => {
  const db = freshDb();
  const env = fakeEnv(db);
  await newDoc(db);
  const ans = await doImageCommand(env, UID, 'แนบภาพ QT999999999');
  assert.match(ans, /ไม่พบเอกสาร/);
  assert.match(ans, /QT191169001/, 'ต้องบอกเลขที่ที่มีอยู่จริงให้คัดลอกไปใช้');
});

test('ลบภาพทีละใบได้ และไฟล์บน R2 หายไปด้วย', async (t) => {
  const db = freshDb();
  const env = fakeEnv(db);
  const doc = await newDoc(db);
  mockImage(t);
  await doImageCommand(env, UID, 'แนบภาพ QT191169001');
  await doLineImage(env, UID, 'm1');
  await doLineImage(env, UID, 'm2');
  assert.equal((await docImages(db, doc.id)).length, 2);
  assert.equal(env._bucket.size, 2);

  const ans = await doImageCommand(env, UID, 'ลบภาพ QT191169001 1');
  assert.match(ans, /เหลือ 1 ภาพ/);
  assert.equal((await docImages(db, doc.id)).length, 1);
  assert.equal(env._bucket.size, 1, 'ไฟล์ต้องหายจาก R2 ไม่ค้างเป็นขยะ');
});

test('เกินเพดานภาพต่อใบ ส่วนที่เกินค้างรอไว้ ไม่ถูกทิ้ง', async (t) => {
  const db = freshDb();
  const env = fakeEnv(db);
  const doc = await newDoc(db);
  mockImage(t);
  for (let i = 0; i <= IMAGE_MAX_PER_DOC; i++) await doLineImage(env, UID, 'm' + i);

  const ans = await doImageCommand(env, UID, 'แนบภาพ QT191169001');
  assert.match(ans, new RegExp(`แนบ ${IMAGE_MAX_PER_DOC} ภาพ`));
  assert.match(ans, /อีก 1 ภาพยังค้างรออยู่/);
  assert.equal((await docImages(db, doc.id)).length, IMAGE_MAX_PER_DOC);
  assert.equal((await pendingDocImages(db, UID)).length, 1);
});

// ---------- หน้าเอกสาร ----------

test('ภาพอยู่ในตารางรายการสินค้า ไม่มีหน้าสอง', async () => {
  const db = freshDb();
  const doc = await newDoc(db);
  const a = await addDocImage(db, { user_id: UID, doc_id: doc.id, r2_key: 'doc/a.jpg', mime: 'image/jpeg', bytes: 10 });
  const b = await addDocImage(db, { user_id: UID, doc_id: doc.id, r2_key: 'doc/b.jpg', mime: 'image/jpeg', bytes: 10 });

  const row = await docByNo(db, 'QT191169001');
  const htmlOut = renderDoc(row, await docImages(db, doc.id));
  assert.ok(htmlOut.includes(`/d/${row.token}/img/${a.id}`));
  assert.ok(htmlOut.includes(`/d/${row.token}/img/${b.id}`));
  assert.ok(htmlOut.includes('<tr class="imgrow">'), 'ภาพต้องอยู่ในตารางรายการ');
  assert.equal(htmlOut.match(/class="page/g).length, 1, 'ต้องมีหน้าเดียว ไม่มีหน้าสอง');
  assert.ok(!htmlOut.includes('<tr class="fill">'), 'มีภาพแล้วไม่ต้องเติมแถวเปล่าอีก ภาพกินที่ตรงนั้น');

  const plain = renderDoc(row);
  assert.ok(!plain.includes('<tr class="imgrow">'), 'ไม่มีภาพ = ไม่มีแถวภาพ');
  assert.ok(plain.includes('<tr class="fill">'), 'ไม่มีภาพ = เติมแถวเปล่าเหมือนเดิม');
});

test('รายการน้อยได้ภาพใหญ่ รายการเยอะได้ภาพเล็ก แต่ไม่เล็กเกินจนดูไม่ออก', async () => {
  const db = freshDb();
  const doc = await newDoc(db);
  await addDocImage(db, { user_id: UID, doc_id: doc.id, r2_key: 'doc/a.jpg', mime: 'image/jpeg', bytes: 10 });
  const images = await docImages(db, doc.id);
  const row = await docByNo(db, 'QT191169001');

  const heightOf = (nItems) => {
    const many = Array.from({ length: nItems }, (_, i) => ({
      name: 'โบว์ ' + i, note: null, qty: 1, unit_price: 100000, amount: 100000,
    }));
    const out = renderDoc({ ...row, items: JSON.stringify(many) }, images);
    return Number(out.match(/--imgh:([\d.]+)mm/)[1]);
  };

  assert.ok(heightOf(1) > heightOf(4), 'รายการน้อยกว่าต้องได้ภาพสูงกว่า');
  assert.ok(heightOf(9) >= 20, 'ตารางเต็มแล้วก็ยังต้องเหลือที่ให้ภาพขนาดพอดูออก');
  assert.ok(heightOf(1) <= 72, 'ใบที่มีรายการเดียวต้องไม่ได้ภาพใหญ่จนล้นหน้า');
});

test('ภาพของใบอื่นเปิดด้วย token ของใบนี้ไม่ได้', async () => {
  const db = freshDb();
  const mine = await newDoc(db);
  const other = await newDoc(db);
  const im = await addDocImage(db, { user_id: UID, doc_id: other.id, r2_key: 'doc/x.jpg', mime: 'image/jpeg', bytes: 10 });

  assert.equal(await docImageById(db, mine.id, im.id), null);
  assert.ok(await docImageById(db, other.id, im.id));
});

// ---------- ขนาดภาพ: รับได้ทุกแนว ----------

test('อ่านขนาดภาพจากหัวไฟล์ได้ทั้ง PNG และ JPEG', () => {
  assert.deepEqual(readImageSize(png(1600, 1200)), { width: 1600, height: 1200 });
  assert.deepEqual(readImageSize(jpg(800, 600)), { width: 800, height: 600 });
  assert.equal(readImageSize(new Uint8Array(40)), null, 'ไฟล์ที่ไม่ใช่ภาพต้องคืน null');
});

test('ภาพแนวตั้งก็แนบได้ — รูปหน้างานถ่ายจากมือถือเป็นแนวตั้งเป็นปกติ', async (t) => {
  const db = freshDb();
  const env = fakeEnv(db);
  const doc = await newDoc(db);
  mockImage(t, png(1200, 1600));
  await doImageCommand(env, UID, 'แนบภาพ QT191169001');

  const ans = await doLineImage(env, UID, 'm1');
  assert.match(ans, /แนบภาพที่ 1/);
  const [im] = await docImages(db, doc.id);
  assert.equal(im.height > im.width, true, 'เก็บขนาดจริงไว้ ไม่ได้กลับด้านให้');
  assert.equal(env._bucket.size, 1);
});

test('ภาพแนวตั้งได้กรอบแคบกว่าแนวนอนที่สูงเท่ากัน', () => {
  const tall = fitImages([{ width: 1200, height: 1600 }], 40);
  const wide = fitImages([{ width: 1600, height: 1200 }], 40);
  assert.equal(Math.round(tall.widths[0]), 30);
  assert.equal(Math.round(wide.widths[0]), 53);
  assert.equal(Math.round(tall.height), Math.round(wide.height), 'สูงเท่ากัน เรียงแล้วไม่เหลื่อม');
});

test('อ่านขนาดไม่ออกก็ยังรับ แล้วถือเป็น 4:3', async (t) => {
  const db = freshDb();
  const env = fakeEnv(db);
  const doc = await newDoc(db);
  mockImage(t, new Uint8Array(40), 'image/jpeg');
  await doImageCommand(env, UID, 'แนบภาพ QT191169001');
  await doLineImage(env, UID, 'm1');

  const [im] = await docImages(db, doc.id);
  assert.equal(im.width, null);
  assert.equal(Math.round(fitImages([im], 30).widths[0]), 40);
});

test('เก็บขนาดภาพไว้ในฐานข้อมูลด้วย', async (t) => {
  const db = freshDb();
  const env = fakeEnv(db);
  const doc = await newDoc(db);
  mockImage(t, png(1600, 900));
  await doImageCommand(env, UID, 'แนบภาพ QT191169001');
  await doLineImage(env, UID, 'm1');

  const [im] = await docImages(db, doc.id);
  assert.equal(im.width, 1600);
  assert.equal(im.height, 900);
});

test('แนบได้มากสุด 3 ภาพต่อใบ', async (t) => {
  const db = freshDb();
  const env = fakeEnv(db);
  const doc = await newDoc(db);
  mockImage(t);
  assert.equal(IMAGE_MAX_PER_DOC, 3);

  await doImageCommand(env, UID, 'แนบภาพ QT191169001');
  for (let i = 0; i < 3; i++) await doLineImage(env, UID, 'm' + i);
  assert.equal((await docImages(db, doc.id)).length, 3);

  // ภาพที่ 4 ไม่ไปทับใบที่เต็มแล้ว แต่ค้างรอไว้ให้สั่งใบอื่น
  const extra = await doLineImage(env, UID, 'm4');
  assert.match(extra, /รอแนบ 1 ภาพ/);
  assert.equal((await docImages(db, doc.id)).length, 3);
  assert.match(await doImageCommand(env, UID, 'แนบภาพ QT191169001'), /มีภาพครบ 3 ภาพแล้ว/);
});

test('แนบภาพเดียวก็ได้ ไม่ได้บังคับให้ครบ 3', async (t) => {
  const db = freshDb();
  const env = fakeEnv(db);
  const doc = await newDoc(db);
  mockImage(t);
  await doLineImage(env, UID, 'm1');
  await doImageCommand(env, UID, 'แนบภาพ QT191169001');

  const row = await docByNo(db, 'QT191169001');
  const out = renderDoc(row, await docImages(db, doc.id));
  assert.equal((out.match(/<figure/g) || []).length, 1);
});

test('กรอบภาพกว้างตามสัดส่วนจริง และย่อลงเมื่อรวมกันเกินความกว้างตาราง', () => {
  // ภาพ 16:9 ใบเดียว สูง 45mm -> กว้าง 80mm ยังไม่ชนขอบตาราง
  const one = fitImages([{ width: 1600, height: 900 }], 45);
  assert.equal(Math.round(one.height), 45);
  assert.equal(Math.round(one.widths[0]), 80);

  // สามใบเรียงกันรวม 240mm เกิน 184mm -> ย่อทั้งแถบ ไม่ให้ล้นตาราง
  const three = fitImages(Array(3).fill({ width: 1600, height: 900 }), 45);
  assert.ok(three.height < 45);
  const total = three.widths.reduce((a, b) => a + b, 0) + 3 * 2;
  assert.ok(total <= 184.5, 'รวมความกว้างต้องไม่เกินตาราง แต่ได้ ' + total.toFixed(1));

  // แถวเก่าที่ยังไม่มีขนาดในฐานข้อมูล ให้ถือเป็น 4:3 ไม่ใช่พัง
  assert.equal(Math.round(fitImages([{}], 30).widths[0]), 40);
});
