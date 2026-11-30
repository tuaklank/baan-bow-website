// ผู้ขาย 2 บริษัท เลือกได้ทีละบิล
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SELLERS, DEFAULT_SELLER, getSeller, sellerCanIssue, TYPES,
  BRANDS, PAYMENTS, getBrand, getPayment,
} from '../src/config.js';

test('มีผู้ขาย 2 บริษัท และไม่ระบุชื่อ = ออกในนามบ้านโบว์', () => {
  assert.deepEqual(Object.keys(SELLERS).sort(), ['baanbow', 'tuaklang']);
  // หัวกระดาษแยกตามผู้ขายแล้ว ค่าตั้งต้นจึงต้องเป็นร้าน ไม่ใช่บริษัท
  // ไม่อย่างนั้นบิลที่ไม่ได้สั่งอะไรจะกลายเป็นหัวบิลตัวกลางไปเองทุกใบ
  assert.equal(DEFAULT_SELLER, 'baanbow');
  assert.equal(getSeller(DEFAULT_SELLER).tax_id, null);
});

test('ทุกผู้ขายมีหัวกระดาษของตัวเอง ไม่ใช้ของเจ้าอื่น', () => {
  assert.deepEqual(Object.keys(BRANDS).sort(), Object.keys(SELLERS).sort());
  for (const [key, b] of Object.entries(BRANDS)) {
    for (const f of ['logo', 'logo_w', 'footer']) {
      assert.ok(b[f] && String(b[f]).trim() !== '', `${key} ขาด ${f}`);
    }
    // ชื่อข้างโลโก้มีหรือไม่มีก็ได้ (โลโก้บางเจ้ามีชื่ออยู่ในรูปแล้ว)
    // แต่ถ้ามี ต้องมาคู่กันทั้งชื่อและคำโปรย ไม่ใช่มีอันเดียวแล้วอีกอันโผล่เป็น null บนกระดาษ
    assert.equal(Boolean(b.brand_th), Boolean(b.brand_tagline), `${key} มีชื่อกับคำโปรยไม่ครบคู่`);
    assert.equal(getBrand(key), b);
  }
  // โลโก้คนละก้อน ไม่ใช่ชี้ไปที่รูปเดียวกันทั้งสองเจ้า
  assert.notEqual(BRANDS.baanbow.logo, BRANDS.tuaklang.logo);
});

test('บัญชีรับเงินผูกกับผู้ขาย คนละเจ้าคนละบัญชี', () => {
  assert.deepEqual(Object.keys(PAYMENTS).sort(), Object.keys(SELLERS).sort());
  assert.equal(getPayment('baanbow').bank_account, '142-199-255-6');
  assert.equal(getPayment('tuaklang').bank_account, '241-8-67162-1');
  assert.equal(getPayment('tuaklang').bank_account_name, 'บจก. ตัวกลาง');
  // ไม่ระบุผู้ขาย = ค่าตั้งต้น ไม่ใช่บัญชีของใครก็ได้ที่เจอก่อน
  assert.equal(getPayment(null), PAYMENTS[DEFAULT_SELLER]);
  // ชื่อบัญชีต้องเป็นของเจ้าของหัวบิล ไม่ใช่ชื่อเดียวกันทั้งสองเจ้า
  assert.notEqual(PAYMENTS.baanbow.bank_account, PAYMENTS.tuaklang.bank_account);
  assert.notEqual(PAYMENTS.baanbow.bank_account_name, PAYMENTS.tuaklang.bank_account_name);
});

test('key ของแต่ละรายการตรงกับชื่อช่อง กันพิมพ์ผิดแล้วหากันไม่เจอ', () => {
  for (const [key, s] of Object.entries(SELLERS)) assert.equal(s.key, key);
});

test('ทุกบริษัทมีข้อมูลที่ต้องขึ้นหัวเอกสารครบ', () => {
  for (const s of Object.values(SELLERS)) {
    for (const f of ['label', 'name', 'address_line1', 'address_line2', 'phone']) {
      assert.ok(s[f] && String(s[f]).trim() !== '', `${s.key} ขาด ${f}`);
    }
  }
});

test('getSeller คืนค่าเริ่มต้นเมื่อไม่ระบุหรือระบุผิด', () => {
  assert.equal(getSeller(null).key, DEFAULT_SELLER);
  assert.equal(getSeller(undefined).key, DEFAULT_SELLER);
  assert.equal(getSeller('').key, DEFAULT_SELLER);
  assert.equal(getSeller('ไม่มีบริษัทนี้').key, DEFAULT_SELLER);
  assert.equal(getSeller('baanbow').key, 'baanbow');
});

test('ข้อมูล BAANBOW ตรงกับหัวกระดาษที่ให้มา', () => {
  const s = SELLERS.baanbow;
  assert.equal(s.name, 'BAANBOW');
  assert.equal(s.address_line1, '209 หมู่ที่ 3 ตำบลโพธิ์ชัย');
  assert.equal(s.address_line2, 'อำเภอเมือง จังหวัดหนองคาย 43000');
  assert.equal(s.email, 'Tirachai_love_@hotmail.com');
  assert.equal(s.phone, '086-362-4117');
});

test('ผู้ขายที่ไม่มีเลขภาษี ออกใบกำกับภาษีไม่ได้ แต่ออกใบเสนอราคา/ใบเสร็จได้', () => {
  const baanbow = SELLERS.baanbow;
  assert.equal(baanbow.tax_id, null);
  assert.equal(sellerCanIssue(baanbow, 'tax_invoice'), false);
  assert.equal(sellerCanIssue(baanbow, 'receipt_tax_invoice'), false);
  assert.equal(sellerCanIssue(baanbow, 'quotation'), true);
  assert.equal(sellerCanIssue(baanbow, 'receipt'), true);
});

test('ผู้ขายที่มีเลขภาษี ออกได้ทุกประเภท', () => {
  for (const type of Object.keys(TYPES)) {
    assert.equal(sellerCanIssue(SELLERS.tuaklang, type), true, type);
  }
});

test('ไม่มีผู้ขาย (undefined) ก็ต้องไม่หลุดออกเอกสารภาษี', () => {
  assert.equal(sellerCanIssue(undefined, 'tax_invoice'), false);
  assert.equal(sellerCanIssue({}, 'receipt_tax_invoice'), false);
});
