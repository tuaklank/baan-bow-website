// ใบแจ้งหนี้ (IV) — ใบที่ขาดไปใบเดียว ระหว่างใบเสนอราคากับใบเสร็จรับเงิน
// ลูกค้าบริษัทต้องได้ใบวางบิลก่อนถึงตั้งเบิกจ่ายได้ เดิมต้องออกใบกำกับภาษีไปแทน
// ซึ่งผิด เพราะใบกำกับภาษีบังคับมี VAT และผู้ขายที่ไม่มีเลขภาษีออกไม่ได้
import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, DOC_ROLE, roleOf, INCOME_TYPES, PREFIX_TO_TYPE, sellerCanIssue, SELLERS } from '../src/config.js';
import { formatDocNo, parseDocNo, nextRunningNo } from '../src/numbering.js';
import { readDocType } from '../src/draft.js';
import { freshDb } from './d1.js';

test('ใบแจ้งหนี้อยู่ในรายชื่อประเภทเอกสาร และไม่บังคับ VAT', () => {
  const t = TYPES.invoice;
  assert.equal(t.prefix, 'IV');
  assert.equal(t.th, 'ใบแจ้งหนี้');
  assert.equal(t.en, 'INVOICE');
  // ใบแจ้งหนี้ไม่ใช่เอกสารภาษี ร้านที่ไม่ได้จด VAT ก็วางบิลได้
  assert.equal(t.tax, false);
  assert.equal(PREFIX_TO_TYPE.IV, 'invoice');
});

test('ผู้ขายที่ไม่มีเลขภาษีก็ออกใบแจ้งหนี้ได้ — นี่คือเหตุผลที่ต้องมีใบนี้', () => {
  assert.equal(SELLERS.baanbow.tax_id, null);
  assert.equal(sellerCanIssue(SELLERS.baanbow, 'invoice'), true);
  assert.equal(sellerCanIssue(SELLERS.baanbow, 'tax_invoice'), false);
});

test('ใบแจ้งหนี้เป็นค้างรับ ไม่ใช่รายรับ — ยังไม่ได้เงิน', () => {
  assert.equal(DOC_ROLE.invoice, 'due');
  assert.equal(roleOf('invoice'), 'due');
  // นับเป็นรายรับเมื่อไหร่ ยอดเดือนจะซ้ำกับใบเสร็จที่ออกตามมาทีหลัง
  assert.ok(!INCOME_TYPES.includes('invoice'));
});

test('เลขที่เอกสารขึ้นต้นด้วย IV และถอดกลับได้', () => {
  const no = formatDocNo('invoice', '2026-11-30', 7);
  assert.equal(no, 'IV301169007');
  assert.deepEqual(parseDocNo(no), {
    type: 'invoice', prefix: 'IV', ddmmyy: '301169', n: 7, doc_no: 'IV301169007',
  });
});

test('คำที่เจ้าของร้านพิมพ์จริง อ่านออกเป็นใบแจ้งหนี้ทุกแบบ', () => {
  for (const word of ['ใบแจ้งหนี้', 'แจ้งหนี้', 'ใบวางบิล', 'วางบิล', 'invoice', 'IV', 'iv']) {
    assert.equal(readDocType(word), 'invoice', word);
  }
  // ไม่ไปกินคำของประเภทอื่น
  assert.equal(readDocType('ใบเสนอราคา'), 'quotation');
  assert.equal(readDocType('ใบเสร็จ'), 'receipt');
  assert.equal(readDocType('ใบกำกับภาษี'), 'tax_invoice');
});

test('เลขรันของใบแจ้งหนี้แยกของตัวเอง ไม่ไปกินเลขของประเภทอื่น', async () => {
  const db = freshDb();
  assert.equal(await nextRunningNo(db, 'invoice'), 1);
  assert.equal(await nextRunningNo(db, 'invoice'), 2);
  assert.equal(await nextRunningNo(db, 'quotation'), 1);
  assert.equal(await nextRunningNo(db, 'invoice'), 3);
});

test('ฐานข้อมูลรับ type = invoice ได้ (CHECK ของตารางถูกแก้ตาม)', () => {
  const db = freshDb();
  const insert = (type) => db.prepare(`
    INSERT INTO documents (type, doc_no, token, issue_date, customer, items,
      vat_mode, subtotal, base, total, net_payable, seller)
    VALUES (?, ?, ?, '2026-11-30', '{}', '[]', 'none', 0, 0, 0, 0, 'baanbow')
  `).bind(type, TYPES[type].prefix + '301169001', type.padEnd(32, 'x')).run();

  insert('invoice');
  const row = db.prepare("SELECT type, doc_no FROM documents WHERE type = 'invoice'").first();
  assert.equal(row.type, 'invoice');
  assert.equal(row.doc_no, 'IV301169001');

  // แถวเก่าทุกประเภทยังใส่ได้เหมือนเดิม ไม่ได้ทำ CHECK หายไปทั้งก้อน
  for (const type of ['quotation', 'receipt', 'tax_invoice', 'receipt_tax_invoice']) insert(type);
  assert.throws(() => insert2(db), undefined, 'ต้องยังมี CHECK คุมอยู่');
});

/** ประเภทที่ไม่มีในระบบ ต้องยังถูก CHECK ปฏิเสธ ไม่ใช่เปิดรับทุกคำ */
function insert2(db) {
  db.prepare(`
    INSERT INTO documents (type, doc_no, token, issue_date, customer, items,
      vat_mode, subtotal, base, total, net_payable, seller)
    VALUES ('delivery_note', 'DN301169001', 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz',
      '2026-11-30', '{}', '[]', 'none', 0, 0, 0, 0, 'baanbow')
  `).run();
}
