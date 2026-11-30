// ใบที่รับเงินมาแล้ว ห้ามมีช่องทางโอนเงินบนกระดาษ
// ใบเสร็จที่ยังพิมพ์เลขบัญชีไว้ ทำให้ลูกค้าเข้าใจว่ายังต้องโอนอีกรอบ
//
// และบัญชีที่พิมพ์ ต้องเป็นของผู้ขายที่ขึ้นหัวบิลใบนั้นเสมอ
// บิลหัวบริษัทหนึ่งแต่ให้โอนเข้าบัญชีอีกบริษัทหนึ่ง ลูกค้าบริษัทตั้งเบิกไม่ผ่าน
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderDoc, esc } from '../src/render.js';
import { PAYMENTS, BRANDS, TYPES } from '../src/config.js';
import { LOGOS } from '../src/brand.js';

const row = (type, seller = 'baanbow') => ({
  type,
  doc_no: TYPES[type].prefix + '211069001',
  token: 'a'.repeat(32),
  issue_date: '2026-10-21',
  valid_until: type === 'quotation' ? '2026-11-20' : null,
  customer: JSON.stringify({
    name: 'บริษัท ก จำกัด', address: 'ที่อยู่เต็ม', tax_id: '0-4355-69001-41-3',
    branch: 'สำนักงานใหญ่', contact: null, phone: null,
  }),
  items: JSON.stringify([{ name: 'โบว์วางหน้ารถยนต์', note: null, qty: 1, unit_price: 290000, amount: 290000 }]),
  discount: 0, vat_mode: 'exclusive',
  subtotal: 290000, base: 290000, vat: 20300, wht_rate: 0, wht: 0,
  total: 310300, net_payable: 310300,
  note: null, payment_terms: null, ref_doc_no: null,
  seller, status: 'issued',
});

const BB = PAYMENTS.baanbow;
const BANK_MARKS = [BB.bank, BB.bank_account, 'ช่องทางชำระเงิน', 'โอนเงิน'];

test('ใบเสร็จและใบกำกับภาษี ไม่มีข้อมูลรับโอนเลย', () => {
  for (const type of ['receipt', 'receipt_tax_invoice', 'tax_invoice']) {
    const html = renderDoc(row(type, 'tuaklang'));
    for (const mark of BANK_MARKS) {
      assert.ok(!html.includes(mark), `${type} ยังมี "${mark}" อยู่บนเอกสาร`);
    }
    // โลโก้ธนาคารก็ต้องหายไปด้วย ไม่ใช่แค่ตัวหนังสือ
    assert.ok(!html.includes(`alt="${BB.bank}"`), `${type} ยังมีโลโก้ธนาคารอยู่`);
    // ส่วนอื่นของใบต้องอยู่ครบ ไม่ได้ตัดทั้งบล็อกล่างไปด้วย
    assert.ok(html.includes('รวมทั้งสิ้น'), type);
    assert.ok(html.includes('สามพันหนึ่งร้อยสามบาทถ้วน'), type);
  }
});

test('ใบเสนอราคากับใบแจ้งหนี้คือใบที่ยังตามเงิน — ต้องมีเลขบัญชีและ QR', () => {
  for (const type of ['quotation', 'invoice']) {
    const html = renderDoc(row(type, 'baanbow'));
    assert.ok(html.includes(BB.bank_account), `${type} ไม่มีเลขบัญชี`);
    assert.ok(html.includes('ช่องทางชำระเงิน'), `${type} ไม่มีหัวข้อช่องทางชำระเงิน`);
    assert.ok(html.includes(`alt="${BB.bank}"`), `${type} ไม่มีโลโก้ธนาคาร`);
  }
});

test('แต่ละผู้ขายพิมพ์บัญชีของตัวเอง ไม่ยืมบัญชีของอีกเจ้ามาใส่', () => {
  // บิลหัวบริษัทหนึ่งแต่ให้โอนเข้าบัญชีอีกบริษัทหนึ่ง ลูกค้าบริษัทตั้งเบิกไม่ผ่าน
  const TK = PAYMENTS.tuaklang;
  assert.notEqual(TK.bank_account, BB.bank_account, 'สองเจ้าต้องคนละบัญชี');

  const tk = renderDoc(row('invoice', 'tuaklang'));
  assert.ok(tk.includes(TK.bank_account), 'ใบหัวตัวกลางไม่มีบัญชีของตัวกลาง');
  assert.ok(tk.includes(TK.bank_account_name), 'ใบหัวตัวกลางไม่มีชื่อบัญชีของตัวกลาง');
  assert.ok(!tk.includes(BB.bank_account), 'ใบหัวตัวกลางมีบัญชีบ้านโบว์ติดมา');
  assert.ok(!tk.includes(BB.bank_account_name), 'ใบหัวตัวกลางมีชื่อบัญชีบ้านโบว์ติดมา');
  // สองเจ้าเปิดบัญชีกับกสิกรเหมือนกัน โลโก้ธนาคารจึงขึ้นทั้งคู่
  assert.equal(TK.bank, BB.bank);
  assert.ok(tk.includes(`alt="${TK.bank}"`), 'ใบหัวตัวกลางไม่มีโลโก้ธนาคาร');

  const bb = renderDoc(row('invoice', 'baanbow'));
  assert.ok(bb.includes(BB.bank_account), 'ใบหัวบ้านโบว์ไม่มีบัญชีบ้านโบว์');
  assert.ok(!bb.includes(TK.bank_account), 'ใบหัวบ้านโบว์มีบัญชีตัวกลางติดมา');
});

test('หัวกระดาษกับท้ายกระดาษเปลี่ยนตามผู้ขาย ไม่ใช่บ้านโบว์ทุกใบอีกแล้ว', () => {
  // ท้ายกระดาษบ้านโบว์มี ' อยู่ จึงต้องเทียบกับข้อความที่ผ่าน esc() แล้ว ไม่ใช่ตัวดิบ
  const foot = (k) => esc(BRANDS[k].footer);

  const tk = renderDoc(row('quotation', 'tuaklang'));
  assert.ok(tk.includes(foot('tuaklang')), 'ท้ายกระดาษยังไม่ใช่ของตัวกลาง');
  assert.ok(tk.includes(LOGOS.tuaklang), 'โลโก้ยังไม่ใช่ของตัวกลาง');
  // โลโก้ตัวกลางมีชื่อบริษัทอยู่ในรูปแล้ว จึงต้องไม่พิมพ์ชื่อข้างโลโก้ซ้ำอีก
  assert.equal(BRANDS.tuaklang.brand_th, null);
  assert.ok(!tk.includes('class="n"'), 'ใบหัวตัวกลางยังมีชื่อข้างโลโก้ซ้ำอยู่');
  assert.ok(!tk.includes(LOGOS.baanbow), 'ใบหัวตัวกลางมีโลโก้บ้านโบว์ติดมา');
  assert.ok(!tk.includes(foot('baanbow')), 'ยังมีท้ายกระดาษบ้านโบว์ติดมา');
  assert.ok(!tk.includes(BRANDS.baanbow.brand_tagline), 'ยังมีชื่อหัวกระดาษบ้านโบว์ติดมา');

  const bb = renderDoc(row('quotation', 'baanbow'));
  assert.ok(bb.includes(foot('baanbow')), 'ท้ายกระดาษบ้านโบว์หายไป');
  assert.ok(bb.includes(BRANDS.baanbow.brand_tagline), 'ชื่อหัวกระดาษบ้านโบว์หายไป');
  assert.ok(!bb.includes(foot('tuaklang')), 'ใบบ้านโบว์มีท้ายกระดาษตัวกลางติดมา');
  assert.ok(bb.includes(LOGOS.baanbow), 'โลโก้บ้านโบว์หายไป');
  assert.ok(!bb.includes(LOGOS.tuaklang), 'ใบบ้านโบว์มีโลโก้ตัวกลางติดมา');
});
