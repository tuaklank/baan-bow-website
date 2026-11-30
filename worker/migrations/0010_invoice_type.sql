-- ใบแจ้งหนี้ (IV) — เอกสารที่ขาดไปใบเดียว ระหว่าง "ใบเสนอราคา" กับ "ใบเสร็จรับเงิน"
-- ลูกค้าบริษัทส่วนใหญ่ต้องวางบิลก่อนถึงจะตั้งเบิกจ่ายได้ เดิมต้องออกใบกำกับภาษีไปแทน
-- ซึ่งผิด เพราะใบกำกับภาษีบังคับมี VAT และออกได้เฉพาะผู้ขายที่มีเลขประจำตัวผู้เสียภาษี
--
-- type ของ documents มี CHECK คุมรายชื่อไว้ และ sqlite แก้ CHECK ของตารางเดิมไม่ได้
-- จึงต้องสร้างตารางใหม่แล้วย้ายแถวมาทั้งหมด (ข้อมูลเดิมไม่หายสักแถว ค่าทุกช่องเหมือนเดิม)
--
-- ย้ายตารางลูกที่ชี้มาที่ documents ไปด้วย (doc_images, image_target) ไม่ใช่เพราะตัวมันต้องเปลี่ยน
-- แต่เพราะ D1 ตรวจ foreign key ทุกคำสั่งและไม่รับ PRAGMA defer_foreign_keys ตอนลง migration
-- ถ้าลบ documents ทิ้งทั้งที่ยังมีแถวลูกชี้อยู่ จะโดนตีกลับทั้งก้อน (ลองมาแล้ว)
-- ทางออกคือชี้ลูกไปที่ตารางใหม่ก่อน ตัวเก่าจึงไม่มีใครอ้างถึงแล้วค่อยลบ
-- พอเปลี่ยนชื่อตารางใหม่เป็น documents ตอนท้าย sqlite แก้ REFERENCES ของลูกตามให้เอง

-- ---------- 1) ตาราง documents ตัวใหม่ (เพิ่ม 'invoice' ใน CHECK) ----------
CREATE TABLE documents_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  type          TEXT NOT NULL CHECK (type IN ('quotation','invoice','receipt','tax_invoice','receipt_tax_invoice')),
  doc_no        TEXT NOT NULL UNIQUE,
  token         TEXT NOT NULL UNIQUE,
  issue_date    TEXT NOT NULL,
  valid_until   TEXT,
  customer_id   INTEGER REFERENCES customers(id),
  customer      TEXT NOT NULL,
  items         TEXT NOT NULL,
  discount      INTEGER NOT NULL DEFAULT 0,
  vat_mode      TEXT NOT NULL CHECK (vat_mode IN ('none','exclusive','inclusive')),
  subtotal      INTEGER NOT NULL,
  base          INTEGER NOT NULL,
  vat           INTEGER NOT NULL DEFAULT 0,
  wht_rate      INTEGER NOT NULL DEFAULT 0,
  wht           INTEGER NOT NULL DEFAULT 0,
  total         INTEGER NOT NULL,
  net_payable   INTEGER NOT NULL,
  note          TEXT,
  payment_terms TEXT,
  ref_doc_no    TEXT,
  status        TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','void')),
  void_reason   TEXT,
  voided_at     TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  seller        TEXT NOT NULL DEFAULT 'tuaklang'
);

INSERT INTO documents_new (
  id, type, doc_no, token, issue_date, valid_until, customer_id, customer, items,
  discount, vat_mode, subtotal, base, vat, wht_rate, wht, total, net_payable,
  note, payment_terms, ref_doc_no, status, void_reason, voided_at, created_at, seller
)
SELECT
  id, type, doc_no, token, issue_date, valid_until, customer_id, customer, items,
  discount, vat_mode, subtotal, base, vat, wht_rate, wht, total, net_payable,
  note, payment_terms, ref_doc_no, status, void_reason, voided_at, created_at, seller
FROM documents;

-- ---------- 2) ย้ายตารางลูกให้ชี้ไปที่ตารางใหม่ (โครงสร้างเหมือนเดิมทุกช่อง) ----------
CREATE TABLE doc_images_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id     INTEGER REFERENCES documents_new(id),
  user_id    TEXT NOT NULL,
  r2_key     TEXT NOT NULL UNIQUE,
  mime       TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  width      INTEGER,
  height     INTEGER,
  caption    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO doc_images_new (id, doc_id, user_id, r2_key, mime, bytes, width, height, caption, created_at)
SELECT id, doc_id, user_id, r2_key, mime, bytes, width, height, caption, created_at FROM doc_images;

DROP TABLE doc_images;
ALTER TABLE doc_images_new RENAME TO doc_images;
CREATE INDEX idx_doc_images_doc     ON doc_images (doc_id, id);
CREATE INDEX idx_doc_images_pending ON doc_images (user_id, doc_id, id);

CREATE TABLE image_target_new (
  user_id TEXT PRIMARY KEY,
  doc_id  INTEGER NOT NULL REFERENCES documents_new(id),
  set_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO image_target_new (user_id, doc_id, set_at)
SELECT user_id, doc_id, set_at FROM image_target;

DROP TABLE image_target;
ALTER TABLE image_target_new RENAME TO image_target;

-- ---------- 3) ตอนนี้ไม่มีใครชี้มาที่ documents ตัวเก่าแล้ว ลบได้ ----------
DROP TABLE documents;
ALTER TABLE documents_new RENAME TO documents;

-- ดัชนีชุดเดิมทั้งหมด (0001 สามตัว + 0002 อีกหนึ่งตัว) หายไปพร้อมตารางเก่า ต้องสร้างคืน
CREATE INDEX idx_documents_issue   ON documents (issue_date DESC);
CREATE INDEX idx_documents_type    ON documents (type, status);
CREATE INDEX idx_documents_cust    ON documents (customer_id);
CREATE INDEX idx_documents_seller  ON documents (seller, issue_date DESC);

-- เลขรันของใบแจ้งหนี้ เริ่มที่ 0 เหมือนประเภทอื่นตอนตั้งระบบ
-- (nextRunningNo เป็น upsert อยู่แล้ว ใส่ไว้ให้ครบชุดเฉยๆ จะได้เห็นทุกประเภทในตาราง counters)
INSERT OR IGNORE INTO counters (key, n) VALUES ('invoice', 0);
