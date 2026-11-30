// ย้ายตาราง documents ตอนที่ "มีข้อมูลอยู่จริง" — เคสที่ทำให้ migration รอบแรกโดน D1 ตีกลับ
//
// freshDb ของเทสอื่นรัน migration บนฐานเปล่า ลบ documents ทิ้งได้สบายเพราะไม่มีแถวลูกชี้อยู่
// ของจริงมีภาพแนบ 12 แถวใน doc_images ที่ชี้มาที่ documents พอถึงคำสั่ง DROP TABLE documents
// foreign key เลยพัง แล้ว D1 ย้อนทั้งก้อนกลับ (PRAGMA defer_foreign_keys ไม่ถูกนำมาใช้ตอนลง migration)
//
// เทสนี้จึงลงข้อมูลให้ครบก่อนแล้วค่อยรัน 0010 โดยเปิดบังคับ foreign key ไว้เหมือน D1
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

const MIG_DIR = new URL('../migrations/', import.meta.url);
const files = readdirSync(MIG_DIR).filter((x) => x.endsWith('.sql')).sort();
const sqlOf = (f) => readFileSync(new URL(f, MIG_DIR), 'utf8');

/** ฐานที่รัน migration ถึงก่อน 0010 แล้วใส่ข้อมูลตัวอย่างที่มีตารางลูกชี้หากัน */
function dbBefore0010() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const f of files) {
    if (f.startsWith('0010')) break;
    db.exec(sqlOf(f));
  }

  db.exec(`
    INSERT INTO customers (name, name_key) VALUES ('บริษัท ก จำกัด', 'บริษัทกจำกัด');
    INSERT INTO documents (type, doc_no, token, issue_date, customer_id, customer, items,
      vat_mode, subtotal, base, total, net_payable, seller)
    VALUES ('quotation', 'QT301169001', 'tok1', '2026-11-30', 1, '{"name":"บริษัท ก จำกัด"}', '[]',
      'none', 100, 100, 100, 100, 'tuaklang');
    INSERT INTO doc_images (doc_id, user_id, r2_key, mime, bytes, width, height)
    VALUES (1, 'U1', 'img/1.jpg', 'image/jpeg', 1234, 800, 600);
    INSERT INTO doc_images (doc_id, user_id, r2_key, mime, bytes, width, height)
    VALUES (NULL, 'U1', 'img/2.jpg', 'image/jpeg', 2345, 900, 700);
    INSERT INTO image_target (user_id, doc_id) VALUES ('U1', 1);
  `);
  return db;
}

test('0010 ย้ายตารางได้ทั้งที่มีภาพแนบชี้อยู่ และข้อมูลไม่หาย', () => {
  const db = dbBefore0010();
  db.exec(sqlOf('0010_invoice_type.sql'));

  const one = (sql) => db.prepare(sql).get();
  assert.equal(one('SELECT COUNT(*) AS n FROM documents').n, 1, 'เอกสารหาย');
  assert.equal(one('SELECT COUNT(*) AS n FROM doc_images').n, 2, 'ภาพแนบหาย');
  assert.equal(one('SELECT COUNT(*) AS n FROM image_target').n, 1, 'เลขที่ที่สั่งแนบไว้หาย');
  assert.equal(one('SELECT doc_no FROM documents').doc_no, 'QT301169001');
  assert.equal(one('SELECT doc_id FROM doc_images WHERE id = 1').doc_id, 1, 'ภาพหลุดจากใบเดิม');
  assert.equal(one('SELECT doc_id FROM doc_images WHERE id = 2').doc_id, null, 'ภาพที่ยังไม่ผูกใบเพี้ยน');
});

test('ตารางลูกชี้กลับมาที่ documents หลังเปลี่ยนชื่อ ไม่ได้ค้างที่ documents_new', () => {
  const db = dbBefore0010();
  db.exec(sqlOf('0010_invoice_type.sql'));

  for (const t of ['doc_images', 'image_target']) {
    const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(t).sql;
    // sqlite ใส่เครื่องหมายคำพูดให้เองตอนแก้ REFERENCES ของตารางลูก รับได้ทั้งมีและไม่มี
    assert.match(sql, /REFERENCES "?documents"?\(id\)/, `${t} ยังชี้ผิดตาราง: ${sql}`);
  }
  // ชี้ถูกจริงไหม ลองใส่แถวที่อ้างใบที่ไม่มีอยู่ ต้องโดนปฏิเสธ
  assert.throws(() => db.exec(
    "INSERT INTO doc_images (doc_id, user_id, r2_key, mime, bytes) VALUES (999, 'U1', 'x', 'image/jpeg', 1)",
  ), /FOREIGN KEY/);
});

test('หลังย้ายเสร็จ ใส่ใบแจ้งหนี้ได้ และยังมีภาพแนบผูกกับใบใหม่ได้', () => {
  const db = dbBefore0010();
  db.exec(sqlOf('0010_invoice_type.sql'));

  db.exec(`
    INSERT INTO documents (type, doc_no, token, issue_date, customer, items,
      vat_mode, subtotal, base, total, net_payable, seller)
    VALUES ('invoice', 'IV301169002', 'tok2', '2026-11-30', '{}', '[]', 'none', 0, 0, 0, 0, 'baanbow');
  `);
  const iv = db.prepare("SELECT id, type FROM documents WHERE doc_no = 'IV301169002'").get();
  assert.equal(iv.type, 'invoice');
  // id ต้องเดินต่อจากของเดิม ไม่ใช่ย้อนกลับไปชนแถวเก่า (sqlite_sequence ต้องถูกย้ายมาด้วย)
  assert.ok(iv.id > 1, 'เลข id ย้อนกลับไปทับของเดิม');

  db.exec(`INSERT INTO doc_images (doc_id, user_id, r2_key, mime, bytes) VALUES (${iv.id}, 'U1', 'img/3.jpg', 'image/jpeg', 10)`);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM doc_images').get().n, 3);
});
