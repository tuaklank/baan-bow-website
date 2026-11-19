-- ภาพแนบของเอกสาร — ไฟล์จริงอยู่บน R2 ตารางนี้เก็บแค่ว่าภาพไหนของเอกสารใบไหน
-- ทำไมไม่เก็บไฟล์ลง D1: ภาพจากไลน์ปกติ 200KB-2MB ยัดลงฐานข้อมูลแล้วแถวบวม
-- และทุก query ที่ SELECT * ต้องลากไบต์ภาพมาด้วยเปล่าๆ
--
-- doc_id เป็น NULL ได้ = รับภาพไว้แล้วแต่ยังไม่ได้สั่งว่าแนบใบไหน (ไลน์ไม่มีแคปชั่น
-- ติดมากับรูป จึงรู้ไม่ได้ตอนรับ) เจ้าของร้านพิมพ์ "แนบภาพ <เลขที่>" แล้วค่อยผูก
CREATE TABLE doc_images (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id     INTEGER REFERENCES documents(id),
  user_id    TEXT NOT NULL,                     -- คนที่ส่งภาพมา ใช้หาภาพที่รอแนบของคนนั้น
  r2_key     TEXT NOT NULL UNIQUE,              -- key ของไฟล์บน R2
  mime       TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  width      INTEGER,                           -- ขนาดจริงของภาพ อ่านจากหัวไฟล์ (image-size.js)
  height     INTEGER,                           -- รับเฉพาะภาพแนวนอน width > height
  caption    TEXT,                              -- คำบรรยายใต้ภาพ (ยังไม่มีคำสั่งใส่ เผื่อไว้)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_doc_images_doc     ON doc_images (doc_id, id);
CREATE INDEX idx_doc_images_pending ON doc_images (user_id, doc_id, id);

-- เลขที่เอกสารที่สั่งไว้ล่วงหน้า — พิมพ์ "แนบภาพ <เลขที่>" ก่อนแล้วค่อยส่งภาพก็ได้
-- หนึ่งแถวต่อหนึ่งคน สั่งใหม่ทับของเดิม หมดอายุตามเวลาใน images.js
CREATE TABLE image_target (
  user_id TEXT PRIMARY KEY,
  doc_id  INTEGER NOT NULL REFERENCES documents(id),
  set_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
