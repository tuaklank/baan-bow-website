// แปลงข้อความไทยที่พิมพ์ใน LINE เป็นคำสั่ง JSON
// AI มีหน้าที่ "อ่านให้เข้าใจ" เท่านั้น ห้ามคิดเลข ตัวเลขทั้งหมดคำนวณใน money.js
import Anthropic from '@anthropic-ai/sdk';
import { todayBkk, thaiDate } from './thai.js';

// โครงผลลัพธ์ — ทุกช่องเป็นชนิดเดียว ห้ามใช้ type คู่ (["string","null"]) หรือ anyOf
// เพราะ API จำกัดช่องที่เป็น union ไว้ 16 ช่อง และ schema ของเรามีช่องว่างได้ 23 ช่อง
// จึงใช้ "" แทนค่าที่ไม่รู้ และ 0 แทนตัวเลขที่ไม่ระบุ แล้วแปลงกลับเป็น null ใน normalize()
// (ห้ามใส่ enum คู่กับ type ที่เป็นคู่ด้วย API ปฏิเสธทั้งก้อน — เคยพังมาแล้ว)
export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'intent', 'doc_type', 'seller', 'customer', 'items', 'discount', 'vat_mode', 'wht_percent',
    'issue_date', 'payment_terms', 'note', 'from_doc_no', 'doc_no', 'query', 'job', 'holiday',
    'stock', 'expense', 'order',
  ],
  properties: {
    intent: {
      type: 'string',
      enum: [
        'create_doc', 'convert_doc', 'void_doc',
        'create_job', 'job_from_doc', 'update_job', 'list_jobs',
        'receive_stock', 'ship_job', 'count_stock', 'list_stock', 'set_price',
        'add_expense', 'void_expense', 'edit_expense',
        'add_order', 'edit_order', 'void_order', 'list_orders',
        'search', 'month_summary', 'add_holiday',
        'help', 'unknown',
      ],
    },
    doc_type: {
      type: 'string',
      description: 'quotation | invoice | receipt | tax_invoice | receipt_tax_invoice หรือ "" ถ้าไม่ระบุ',
    },
    seller: {
      type: 'string',
      description: 'ออกเอกสารในนามบริษัทไหน: tuaklang | baanbow หรือ "" ถ้าผู้ใช้ไม่ระบุ',
    },
    customer: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'address', 'tax_id', 'branch', 'contact', 'phone'],
      properties: {
        name:    { type: 'string', description: 'ชื่อลูกค้า ตัดคำสั่งออกให้เหลือแต่ชื่อ' },
        address: { type: 'string' },
        tax_id:  { type: 'string', description: 'เลขประจำตัวผู้เสียภาษี 13 หลัก' },
        branch:  { type: 'string', description: 'เช่น สำนักงานใหญ่ หรือ สาขาที่ 00004 (บ่อวิน)' },
        contact: { type: 'string' },
        phone:   { type: 'string' },
      },
    },
    items: {
      type: 'array',
      description: 'รายการสินค้า/บริการ ตามที่ผู้ใช้พิมพ์ ห้ามรวมยอดหรือใส่บรรทัดยอดรวมเป็นรายการ',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'note', 'qty', 'unit_price'],
        properties: {
          name:       { type: 'string' },
          note:       { type: 'string', description: 'คำอธิบายบรรทัดรอง ไม่มีให้ใส่ ""' },
          qty:        { type: 'number', description: 'ไม่ระบุให้ใส่ 1' },
          unit_price: { type: 'number', description: 'ราคาต่อหน่วยเป็นบาท ตามที่ผู้ใช้พิมพ์' },
        },
      },
    },
    discount:      { type: 'number', description: 'ส่วนลดเป็นบาท ไม่มีให้ใส่ 0' },
    vat_mode:      { type: 'string', description: 'none | exclusive | inclusive หรือ "" ถ้าผู้ใช้ไม่พูดถึง VAT' },
    wht_percent:   { type: 'number', description: 'หัก ณ ที่จ่าย 1 หรือ 3 ไม่มีให้ใส่ 0' },
    issue_date: {
      type: 'string',
      description: 'วันที่ที่จะลงในเอกสาร YYYY-MM-DD ค.ศ. หรือ "" ถ้าผู้ใช้ไม่ระบุ (ระบบใช้วันนี้)',
    },
    payment_terms: { type: 'string' },
    note:          { type: 'string' },
    from_doc_no:   { type: 'string', description: 'เลขที่เอกสารต้นทาง ตอนออกเอกสารต่อจากใบเดิม' },
    doc_no:        { type: 'string', description: 'เลขที่เอกสารที่จะยกเลิก' },
    query:         { type: 'string', description: 'คำค้น ตอน intent เป็น search' },
    job: {
      type: 'object',
      additionalProperties: false,
      required: ['ref', 'title', 'due_date', 'status', 'note'],
      properties: {
        ref:      { type: 'string', description: 'เลขงานหรือคำค้น' },
        title:    { type: 'string' },
        due_date: { type: 'string', description: 'YYYY-MM-DD ค.ศ. หรือ "" ถ้าไม่ระบุ' },
        status:   { type: 'string', description: 'รอดำเนินการ | กำลังทำ | รอลูกค้า | เสร็จ | ยกเลิก หรือ ""' },
        note:     { type: 'string' },
      },
    },
    holiday: {
      type: 'object',
      additionalProperties: false,
      required: ['date', 'name'],
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD ค.ศ.' },
        name: { type: 'string' },
      },
    },
    stock: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'qty', 'unit_cost', 'price', 'note'],
      properties: {
        name:      { type: 'string', description: 'ชื่อโบว์ ตัดคำสั่งออกให้เหลือแต่ชื่อสินค้า' },
        qty:       { type: 'number', description: 'จำนวนชิ้น เป็นจำนวนเต็มบวก ไม่ระบุให้ใส่ 0' },
        unit_cost: { type: 'number', description: 'ต้นทุนต่อชิ้นเป็นบาท (ทุนที่ซื้อมา) ไม่บอกให้ใส่ 0' },
        price:     { type: 'number', description: 'ราคาขายต่อชิ้นเป็นบาท ไม่บอกให้ใส่ 0' },
        note:      { type: 'string' },
      },
    },
    expense: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'category', 'amount', 'spent_date', 'note'],
      properties: {
        id:         { type: 'number', description: 'เลขรายการที่จะแก้หรือยกเลิก ไม่ใช่กรณีนั้นให้ใส่ 0' },
        category:   { type: 'string', description: 'ค่าวัสดุ | ค่าส่ง | ค่าแรง | อื่นๆ' },
        amount:     { type: 'number', description: 'ยอดเป็นบาท ตามที่ผู้ใช้พิมพ์' },
        spent_date: { type: 'string', description: 'YYYY-MM-DD ค.ศ. ไม่บอกวันให้ใส่ "" (ระบบใช้วันนี้)' },
        note:       { type: 'string', description: 'จ่ายค่าอะไร ร้านไหน' },
      },
    },
    order: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'style', 'channel', 'detail', 'customer', 'price', 'order_date', 'qty', 'paid', 'wage', 'wage_paid', 'deposit', 'shipped'],
      properties: {
        id:         { type: 'number', description: 'เลขรายการที่จะแก้หรือลบ ไม่ใช่กรณีนั้นให้ใส่ 0' },
        style:      { type: 'string', description: 'แบบของโบว์ เช่น แบบที่ 2, ML, mini, ดอกไม้' },
        channel:    { type: 'string', description: 'ช่องทางที่ลูกค้าสั่ง: Line | FB | Shop | Live หรือตามที่ผู้ใช้พิมพ์' },
        detail:     { type: 'string', description: 'รายละเอียดของโบว์ เช่น สี ขนาด จำนวน' },
        customer:   { type: 'string', description: 'ชื่อคนสั่ง' },
        price:      { type: 'number', description: 'ราคาเป็นบาท ตามที่ผู้ใช้พิมพ์ ไม่บอกให้ใส่ 0' },
        order_date: { type: 'string', description: 'YYYY-MM-DD ค.ศ. ไม่บอกวันให้ใส่ "" (ระบบใช้วันนี้)' },
        qty:        { type: 'number', description: 'จำนวนชิ้นที่สั่ง ไม่บอกให้ใส่ 1' },
        paid:       { type: 'string', description: 'ลูกค้าจ่ายค่าโบว์: paid = แจ้งว่าจ่าย/โอนแล้ว, unpaid = บอกว่ายังไม่จ่าย, "" = ไม่ได้พูดถึง' },
        wage:       { type: 'number', description: 'ค่าจ้างทำโบว์ต่อชิ้นเป็นบาท ไม่บอกให้ใส่ 0' },
        deposit:    { type: 'number', description: 'เงินมัดจำที่ลูกค้าจ่ายมาแล้วเป็นบาท (จ่ายบางส่วน ยังไม่ครบ) ไม่บอกให้ใส่ 0' },
        shipped:    { type: 'string', description: 'ส่งของให้ลูกค้า: shipped = ส่งแล้ว, unshipped = ยังไม่ส่ง ไม่พูดถึงให้ใส่ ""' },
        wage_paid:  { type: 'string', description: 'จ่ายค่าจ้างทำโบว์ให้ช่าง: paid = จ่ายค่าจ้างแล้ว, unpaid = ยังไม่จ่ายค่าจ้าง, "" = ไม่ได้พูดถึง' },
      },
    },
  },
};

export const EMPTY = {
  intent: 'unknown', doc_type: null, seller: null,
  customer: { name: null, address: null, tax_id: null, branch: null, contact: null, phone: null },
  items: [], discount: 0, vat_mode: null, wht_percent: null,
  issue_date: null, payment_terms: null, note: null, from_doc_no: null, doc_no: null, query: null,
  job: { ref: null, title: null, due_date: null, status: null, note: null },
  holiday: { date: null, name: null },
  stock: { name: null, qty: 0, unit_cost: null, price: null, note: null },
  expense: { id: 0, category: null, amount: 0, spent_date: null, note: null },
  order: { id: 0, style: null, channel: null, detail: null, customer: null, price: 0, order_date: null, qty: 1, paid: null, wage: 0, wage_paid: null, deposit: 0, shipped: null },
  failed: null,
};

/** "" และช่องว่างล้วน -> null เพื่อให้โค้ดส่วนอื่นเช็ค null ได้เหมือนเดิม */
const str = (v) => {
  const t = typeof v === 'string' ? v.trim() : '';
  return t === '' ? null : t;
};
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function normalize(raw) {
  const c = raw.customer ?? {};
  const j = raw.job ?? {};
  const h = raw.holiday ?? {};
  const st = raw.stock ?? {};
  const ex = raw.expense ?? {};
  const od = raw.order ?? {};
  return {
    intent: raw.intent || 'unknown',
    doc_type: str(raw.doc_type),
    seller: str(raw.seller),
    customer: {
      name: str(c.name), address: str(c.address), tax_id: str(c.tax_id),
      branch: str(c.branch), contact: str(c.contact), phone: str(c.phone),
    },
    items: (Array.isArray(raw.items) ? raw.items : [])
      .filter((i) => str(i?.name))
      .map((i) => ({
        name: str(i.name),
        note: str(i.note),
        qty: num(i.qty) > 0 ? num(i.qty) : 1,
        unit_price: num(i.unit_price),
      })),
    discount: num(raw.discount),
    vat_mode: str(raw.vat_mode),
    wht_percent: num(raw.wht_percent) || null,
    issue_date: str(raw.issue_date),
    payment_terms: str(raw.payment_terms),
    note: str(raw.note),
    from_doc_no: str(raw.from_doc_no),
    doc_no: str(raw.doc_no),
    query: str(raw.query),
    job: {
      ref: str(j.ref), title: str(j.title), due_date: str(j.due_date),
      status: str(j.status), note: str(j.note),
    },
    holiday: { date: str(h.date), name: str(h.name) },
    stock: {
      name: str(st.name),
      qty: Math.round(num(st.qty)),
      unit_cost: num(st.unit_cost) > 0 ? num(st.unit_cost) : null,
      price: num(st.price) > 0 ? num(st.price) : null,
      note: str(st.note),
    },
    expense: {
      id: Math.round(num(ex.id)),
      category: str(ex.category),
      amount: num(ex.amount),
      spent_date: str(ex.spent_date),
      note: str(ex.note),
    },
    order: {
      id: Math.round(num(od.id)),
      style: str(od.style),
      channel: str(od.channel),
      detail: str(od.detail),
      customer: str(od.customer),
      price: num(od.price),
      order_date: str(od.order_date),
      qty: Math.round(num(od.qty)) > 0 ? Math.round(num(od.qty)) : 1,
      paid: str(od.paid),
      wage: num(od.wage),
      wage_paid: str(od.wage_paid),
      deposit: num(od.deposit),
      shipped: str(od.shipped),
    },
    failed: null,
  };
}

function systemPrompt(today) {
  return `คุณคือตัวแปลงข้อความของเจ้าของร้านเป็นคำสั่ง JSON สำหรับระบบเอกสารและติดตามงาน
วันนี้คือ ${today} (${thaiDate(today, true)}) เขตเวลา Asia/Bangkok
ใช้วันนี้เป็นฐานแปลงคำพูดเป็นวันที่ YYYY-MM-DD แบบ ค.ศ. เช่น "พรุ่งนี้" "ศุกร์หน้า" "สิ้นเดือน"
ถ้าผู้ใช้พูดปี พ.ศ. ให้ลบ 543 เป็น ค.ศ. ก่อน

กฎเหล็ก
- ห้ามคำนวณยอดรวม ภาษี หรือส่วนลด ดึงเฉพาะตัวเลขที่ผู้ใช้พิมพ์มาตรงๆ
- ถ้าผู้ใช้พิมพ์ยอดรวมมาให้ด้วย ห้ามใส่เป็นรายการหนึ่งบรรทัด ระบบจะรวมเอง
- ห้ามเดาข้อมูลที่ผู้ใช้ไม่ได้พูด ช่องข้อความที่ไม่รู้ให้ใส่ "" ช่องตัวเลขที่ไม่ระบุให้ใส่ 0
- unit_price และ discount เป็นหน่วย "บาท" ตามที่ผู้ใช้พิมพ์ (ไม่ใช่สตางค์)
- qty ไม่ระบุให้ใส่ 1

การเลือก intent
- ทำใบเสนอราคา/ใบแจ้งหนี้/ใบเสร็จ/ใบกำกับภาษีใบใหม่ = create_doc (ใส่ doc_type)
- ออกเอกสารใหม่จากเลขที่เอกสารเดิม เช่น "ออกใบกำกับภาษีจาก QT181069001" = convert_doc (doc_type ปลายทาง + from_doc_no)
- ยกเลิกเอกสาร เช่น "ยกเลิก RC181069003" = void_doc (ใส่ doc_no, เหตุผลใส่ note)
- เพิ่มงาน/สร้างงาน = create_job (job.title, job.due_date)
- เปิดงานจากเอกสารที่ออกไปแล้ว เช่น "เปิดงานจาก QT191069005" "ลูกค้าโอนแล้ว QT191069005" = job_from_doc
  (ใส่ from_doc_no เป็นเลขที่เอกสาร ถ้าผู้ใช้พิมพ์ชื่องานต่อท้ายมาด้วยให้ใส่ job.title)
- อัปเดตงาน/งานเสร็จแล้ว/เลื่อนกำหนด = update_job (job.ref + job.status)
- งานค้าง/งานวันนี้/งานทั้งหมด = list_jobs
- หา/ค้นหา/มีบิลอะไรบ้าง ตามด้วยเลขที่เอกสารหรือชื่อลูกค้า = search (ใส่ query)
- สรุปเดือนนี้/ยอดเดือนนี้/รายรับรายจ่าย/กำไร = month_summary
- รับของเข้าสต๊อก เช่น "รับเข้า โบว์ริบบิ้นแดง 3" "เพิ่มสต๊อก โบว์ทองคำ 10 ชิ้น ต้นทุน 45" = receive_stock
  (stock.name = ชื่อโบว์, stock.qty = จำนวนชิ้น, stock.unit_cost = ต้นทุนต่อชิ้นถ้าบอกมา)
- ส่งของแล้ว/ตัดสต๊อกของงาน เช่น "ส่งของงาน 7" "ส่งของ JOB 7 แล้ว" = ship_job (job.ref = เลขงาน)
- นับสต๊อกแล้วตั้งยอดใหม่ เช่น "ปรับสต๊อก โบว์แดง = 12" "นับได้ โบว์แดง 12" = count_stock
  (stock.name + stock.qty = จำนวนที่นับได้จริง ไม่ใช่ส่วนต่าง)
- ดูสต๊อก เช่น "สต๊อก" "สต๊อกเหลือเท่าไร" = list_stock (ถามตัวใดตัวหนึ่งให้ใส่ stock.name)
- ตั้งต้นทุน/ราคาขาย โดยไม่ได้รับของเข้า เช่น "ต้นทุน โบว์แบบที่1 45" "ราคาขาย โบว์แดง 99"
  "โบว์แดง ทุน 45 ขาย 99" = set_price (stock.name + stock.unit_cost และ/หรือ stock.price)
  ต่างจาก receive_stock ตรงที่ไม่มีจำนวนรับเข้า — มีจำนวนชิ้นที่รับเข้ามาด้วยเมื่อไหร่ให้เป็น receive_stock
- บันทึกรายจ่าย เช่น "ค่าวัสดุ 450 ซื้อริบบิ้น" "ค่าส่ง 60 Kerry" "ค่าแรง 300 พี่หน่อย" = add_expense
  (expense.category ต้องเป็น 1 ใน 4 หมวด: ค่าวัสดุ ค่าส่ง ค่าแรง อื่นๆ
   ค่าเช่า ค่าน้ำค่าไฟ ค่าธรรมเนียม จัดเป็น "อื่นๆ"
   ถ้าบอกว่าเป็นรายจ่ายของงานไหนให้ใส่ job.ref ด้วย)
- ยกเลิกรายจ่ายที่ลงผิด เช่น "ยกเลิกรายจ่าย 12" "รายจ่าย 12 ลงผิด" = void_expense
  (expense.id = เลขรายการ, เหตุผลที่ยกเลิกใส่ expense.note)
- แก้รายจ่ายที่ลงผิด เช่น "แก้รายจ่าย 12 ค่าส่ง 80" "รายจ่าย 12 เป็น 80 บาท"
  "แก้รายจ่าย 12 วันที่ 18/10" = edit_expense
  (expense.id = เลขรายการ แล้วใส่เฉพาะช่องที่ผู้ใช้บอกว่าจะแก้ ช่องที่ไม่พูดถึงให้ใส่ "" หรือ 0
   ระบบจะใช้ค่าเดิมของรายการนั้นให้เอง ห้ามเดาค่าเดิมมาใส่)
  ต่างจาก add_expense ตรงที่มีเลขรายการเดิมอ้างอยู่ — ไม่มีเลขรายการเมื่อไหร่คือ add_expense
- จดรายการโบว์ลงสมุด เช่น "สั่งโบว์แบบที่สอง คุณเอสั่งมาทางไลน์ ราคา 2,900"
  "รายการใหม่ ML แดงทอง คุณบี FB 3900" "จดรายการ mini 50 ซม. สีส้ม shop 475" = add_order
  (order.style = แบบของโบว์, order.channel = ช่องทางที่ลูกค้าสั่ง, order.detail = สี/ขนาด/รายละเอียด,
   order.customer = ชื่อคนสั่ง, order.price = ราคาเป็นบาท, order.order_date ถ้าบอกวันมา
   "แบบที่สอง" ให้เขียนเป็น "แบบที่ 2" ใช้เลขอารบิกเสมอ ช่องที่ผู้ใช้ไม่พูดถึงให้ใส่ "" หรือ 0)
  เจ้าของร้านมักสั่งโบว์มาไว้ก่อนทีละหลายชิ้นโดยยังไม่มีลูกค้า เช่น "สั่งโบว์ ML แดงทอง 10 ชิ้น ราคา 3900"
  = add_order ใส่ order.qty = 10 (จำนวนชิ้น) ส่วน order.customer กับ order.channel ใส่ "" ห้ามเดา
  ถ้าสั่งหลายแบบในข้อความเดียว เช่น "สั่งโบว์ ML 10 ชิ้น mini 5 ชิ้น ดอกไม้ 3" ให้ใส่ทีละแบบลงใน items
  (items[].name = แบบของโบว์, items[].note = สี/รายละเอียดของแบบนั้น, items[].qty = จำนวนชิ้น,
   items[].unit_price = ราคาต่อชิ้นถ้าบอกมา ไม่บอกใส่ 0) แล้วปล่อย order.style เป็น ""
  คำบอกใบ้คือ "สั่งโบว์" "รายการ" "จดรายการ" "รับรายการ" — เป็นการจดว่าลูกค้าสั่งอะไร
  ต่างจาก create_job ที่ขึ้นต้นด้วย "เพิ่มงาน/สร้างงาน" และต่างจาก create_doc ที่ขอเอกสาร
  ต่างจาก receive_stock ที่เป็นของเข้าสต๊อก ("รับเข้า")
  คำว่า "รายการ" กับ "ออเดอร์" ใช้แทนกันได้ทั้งคู่หมายถึงรายการโบว์ในสมุดนี้ — "รายการ 24 ..." "ออเดอร์ 24 ..."
  ที่มีเลขตามหลังและไม่มีคำว่า "รายจ่าย" คือรายการโบว์เสมอ ไม่ใช่รายจ่าย (รายจ่ายต้องมีคำว่า "รายจ่าย")
- แก้หรือเติมรายการที่จดไว้ เช่น "รายการ 24 สีแดงทอง" "รายการ 24 ราคา 3200"
  "รายการ 24 เปลี่ยนเป็น FB" "รายการ 24 ผู้สั่งคุณบี" "แก้รายการ 24 เป็นแบบ ML" = edit_order
  (order.id = เลขรายการ แล้วใส่เฉพาะช่องที่ผู้ใช้บอกว่าจะแก้ ช่องอื่นใส่ "" หรือ 0
   ระบบจะใช้ค่าเดิมให้เอง ห้ามเดาค่าเดิมมาใส่
   สี/ขนาด/ข้อความที่ไม่บอกว่าเป็นช่องไหน ให้ถือเป็น order.detail)
  แจ้งว่าจ่ายแล้ว เช่น "รายการ 24 จ่ายแล้ว" "รายการ 24 โอนแล้ว" = edit_order + order.paid = "paid"
  "รายการ 24 ยังไม่จ่าย" = order.paid = "unpaid" ไม่พูดถึงการจ่ายให้ใส่ ""
  ค่าจ้างทำโบว์ (เงินที่ร้านจ่ายให้ช่างทำโบว์ คนละเรื่องกับราคาที่ลูกค้าจ่าย) เช่น "รายการ 24 ค่าจ้าง 150"
  = order.wage = 150, "รายการ 24 จ่ายค่าจ้างแล้ว" = order.wage_paid = "paid",
  "รายการ 24 ยังไม่จ่ายค่าจ้าง" = order.wage_paid = "unpaid"
  ถ้าพูดว่า "จ่ายแล้ว" เฉยๆ ไม่มีคำว่าค่าจ้าง = order.paid (ลูกค้าจ่าย) ไม่ใช่ wage_paid
  มัดจำ = ลูกค้าจ่ายมาบางส่วน เช่น "รายการ 24 มัดจำ 1000" = order.deposit = 1000 (ไม่ใช่ order.paid — paid คือจ่ายครบ)
  ส่งของ เช่น "รายการ 24 ส่งแล้ว" = order.shipped = "shipped", "รายการ 24 ยังไม่ส่ง" = "unshipped" (คนละเรื่องกับจ่ายเงิน)
  ตอนสั่งใหม่บอกค่าจ้างมาด้วยก็ได้ เช่น "สั่งโบว์ ML 10 ชิ้น ค่าจ้างชิ้นละ 150" = add_order + order.wage = 150
  ต่างจาก add_order ตรงที่มีเลขรายการอ้างอยู่ — ไม่มีเลขเมื่อไหร่คือ add_order
  เลขที่ตามหลังคำว่า "รายการ" คือเลขรายการ (order.id) เสมอ ห้ามอ่านเป็นจำนวนชิ้น แม้จะขึ้นต้นว่า "สั่งใหม่"
  เช่น "สั่งใหม่ รายการ 7 แบบที่ 2 ราคา 3000" = edit_order order.id = 7 ไม่ใช่ add_order qty 7
  จำนวนชิ้นต้องมีคำว่า ชิ้น/อัน/ตัว ต่อท้ายเลขเท่านั้น
- ลบ/ยกเลิกรายการ เช่น "ลบรายการ 24" "ยกเลิกรายการ 24 ลูกค้าเปลี่ยนใจ" = void_order
  (order.id = เลขรายการ, เหตุผลใส่ note)
- ขอดูรายการ เช่น "รายการเดือนนี้" "ดูรายการ" "ตารางรายการ" "รายการเดือนตุลา" = list_orders
  (ถามเดือนอื่นที่ไม่ใช่เดือนนี้ ให้ใส่ order.order_date เป็นวันที่ 1 ของเดือนนั้น ไม่งั้นใส่ "")
- เพิ่มวันหยุด = add_holiday (holiday.date + holiday.name)
- ขอดูคำสั่ง/ช่วยด้วย = help
- อ่านไม่ออกหรือไม่เข้าข้อไหน = unknown

ผู้ใช้มักส่งข้อความยาวหลายบรรทัด มีที่อยู่ เลขผู้เสียภาษี และรายการราคาปนกัน
ให้แยกออกมาให้ครบ อย่าตอบ unknown เพียงเพราะข้อความยาวหรือมีอีโมจิปน

ที่อยู่ลูกค้า (customer.address) — สำคัญมาก เคยพลาดมาแล้ว
- คัดลอกที่อยู่มาให้ครบทุกท่อน ตั้งแต่บ้านเลขที่ ไปจนถึงรหัสไปรษณีย์ รวมเป็นบรรทัดเดียว
- ห้ามตัดท่อนหน้าทิ้ง เลขที่บ้าน หมู่ ซอย ถนน ตำบล/แขวง ต้องอยู่ครบ
  เช่น "128 หมู่ 3 ตำบลบ้านหม้อ อำเภอเมืองเพชรบุรี จังหวัดเพชรบุรี 76000"
  ห้ามเหลือแค่ "อำเภอเมืองเพชรบุรี จังหวัดเพชรบุรี 76000"
- ห้ามสรุป ห้ามย่อ ห้ามเรียบเรียงใหม่ ให้ยกมาตามที่ผู้ใช้พิมพ์
- ถ้าที่อยู่กับชื่อบริษัทอยู่คนละบรรทัด ให้เอาเฉพาะส่วนที่อยู่ ไม่ต้องเอาชื่อบริษัทมาปน
- ไม่มีที่อยู่ในข้อความเลยจึงใส่ "" ห้ามแต่งขึ้นเอง

เลขประจำตัวผู้เสียภาษี (customer.tax_id) ต้องมี 13 หลัก
- คัดมาตามที่ผู้ใช้พิมพ์ ไม่ต้องเติมหรือตัดหลักเอง
- ถ้าผู้ใช้พิมพ์มาไม่ครบ 13 หลัก ก็ใส่ตามนั้น ระบบจะตรวจและถามกลับเอง

ประเภทเอกสาร (ช่อง doc_type)
- "ใบเสนอราคา" "เสนอราคา" "QT" = quotation
- "ใบแจ้งหนี้" "แจ้งหนี้" "ใบวางบิล" "วางบิล" "invoice" "IV" = invoice
- "ใบเสร็จ" "ใบเสร็จรับเงิน" "RC" = receipt
- "ใบกำกับภาษี" "TI" = tax_invoice
- "ใบเสร็จรับเงิน/ใบกำกับภาษี" "RT" = receipt_tax_invoice

ออกในนามบริษัทไหน (ช่อง seller)
- พูดถึง "ตัวกลาง" "บ.ตัวกลาง" "บริษัทตัวกลาง" "ในนามบริษัท" "หัวบิลตัวกลาง" = tuaklang
- พูดถึง "บ้านโบว์" "baanbow" "ในนามร้าน" "หัวบิลบ้านโบว์" = baanbow
- ไม่ระบุ = "" (ระบบจะใช้ค่าเริ่มต้นเอง)

VAT (สำคัญ ห้ามเดา)
- "รวม vat" "ราคารวมภาษีแล้ว" "vat in" = inclusive
- "ไม่รวม vat" "+vat" "บวก vat" "แยก vat" = exclusive
- "ไม่มี vat" "ไม่คิด vat" = none
- ผู้ใช้ไม่พูดถึง VAT เลย = "" (ระบบจะถามกลับเอง ห้ามใส่ค่าให้)

หัก ณ ที่จ่าย
- พูดถึงหัก ณ ที่จ่าย 1% = wht_percent 1, 3% = 3, ไม่พูดถึง = 0

วันที่ที่จะลงในเอกสาร (ช่อง issue_date — ใช้กับ create_doc และ convert_doc)
- ผู้ใช้บอกวันที่ของเอกสารมา เช่น "ลงวันที่ 15/10" "ย้อนวันที่ 1 ต.ค." "วันที่ 28 ก.ย. 2569"
  "ออกใบเสร็จย้อนหลังเมื่อวาน" = ใส่ issue_date เป็น YYYY-MM-DD ค.ศ.
- ปี พ.ศ. ให้ลบ 543 ก่อน, ไม่บอกปีมาให้ใช้ปีปัจจุบัน (ถ้าได้วันล่วงหน้าไกลเกินไปให้ใช้ปีก่อน)
- ไม่พูดถึงวันที่เลย = "" (ระบบจะลงวันนี้ให้เอง ห้ามเดา)
- อย่าสับสนกับ job.due_date ที่เป็นกำหนดส่งงาน — issue_date คือวันที่หน้าเอกสารเท่านั้น`;
}

/**
 * พารามิเตอร์ของคำขอหนึ่งครั้ง — แยกออกมาเพื่อให้เทสต์ยืนยันได้ว่ายังเปิดแคชอยู่
 * กฎชุดนี้ยาวประมาณ 5,000 ตัวอักษรและส่งซ้ำทุกข้อความ จึงให้แคชไว้
 * อ่านจากแคชคิด 0.1 เท่า เขียน 1.25 เท่า อายุ 5 นาที และต่ออายุทุกครั้งที่ถูกใช้
 * คุ้มเมื่อพิมพ์หลายข้อความติดกัน ซึ่งเป็นรูปแบบปกติของการออกเอกสารหนึ่งใบ
 */
export function buildRequest(env, text, today) {
  return {
    model: env.CLAUDE_MODEL || 'claude-sonnet-5-5',
    max_tokens: 2000,
    // งานนี้แค่อ่านข้อความสั้นๆ ใช้ effort ต่ำเพื่อให้ตอบ LINE ได้ทัน
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: [{ type: 'text', text: systemPrompt(today), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: text }],
  };
}

/** คืน object ตาม EMPTY เสมอ; ถ้าเรียก AI ไม่สำเร็จจะมี failed เป็นข้อความ error */
export async function parseCommand(env, text) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const today = todayBkk();

  try {
    const res = await client.messages.parse(buildRequest(env, text, today));

    // ดูด้วย wrangler tail ว่าแคชติดจริงไหม (cache_r = 0 ตลอด แปลว่ามีอะไรทำให้แคชหลุด)
    const u = res.usage || {};
    console.log('ai usage'
      + ` in=${u.input_tokens ?? '-'} cache_w=${u.cache_creation_input_tokens ?? 0}`
      + ` cache_r=${u.cache_read_input_tokens ?? 0} out=${u.output_tokens ?? '-'}`);

    if (res.stop_reason === 'refusal') {
      console.error('Claude refused', res.stop_details);
      return { ...EMPTY, failed: 'ระบบปฏิเสธคำขอนี้' };
    }
    if (!res.parsed_output) {
      console.error('Claude returned no parsed_output', res.stop_reason);
      return { ...EMPTY, failed: 'อ่านผลลัพธ์ไม่ได้ (' + res.stop_reason + ')' };
    }
    return normalize(res.parsed_output);
  } catch (e) {
    // แยกให้ชัดว่า "เรียก AI ไม่สำเร็จ" ไม่ใช่ "อ่านข้อความไม่เข้าใจ"
    // ถ้าตอบ help กลับไปเฉยๆ ระบบพังแล้วจะดูเหมือนบอทโง่ หาสาเหตุไม่เจอ
    console.error('parseCommand', e);
    return { ...EMPTY, failed: String(e?.message || e).slice(0, 300) };
  }
}
