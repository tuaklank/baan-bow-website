-- ใบแจ้งหนี้ (IV) — เอกสารที่ขาดไปใบเดียว ระหว่าง "ใบเสนอราคา" กับ "ใบเสร็จรับเงิน"
-- ลูกค้าบริษัทส่วนใหญ่ต้องวางบิลก่อนถึงจะตั้งเบิกจ่ายได้ เดิมต้องออกใบกำกับภาษีไปแทน
-- ซึ่งผิด เพราะใบกำกับภาษีบังคับมี VAT และออกได้เฉพาะผู้ขายที่มีเลขประจำตัวผู้เสียภาษี
--
-- type ของ documents มี CHECK คุมรายชื่อไว้ และ sqlite แก้ CHECK ของตารางเดิมไม่ได้
-- จึงต้องสร้างตารางใหม่แล้วย้ายแถวมาทั้งหมด (ข้อมูลเดิมไม่หายสักแถว ชนิดและค่าเหมือนเดิมทุกช่อง)
-- defer_foreign_keys ให้ doc_images ที่ชี้มาที่ documents รอตรวจตอนจบ ไม่พังระหว่างสลับตาราง
PRAGMA defer_foreign_keys = true;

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
