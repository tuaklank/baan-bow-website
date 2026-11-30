// หน้าเอกสาร A4 — โครงสร้างและ class ทุกตัวตรงกับแม่แบบ baanbow-doc-a4.html
// CSS อยู่ใน doc-style.js (คัดลอกมาจากแม่แบบทั้งบล็อก) ที่นี่แค่ใส่ข้อมูลจริงลงช่อง
// ของในแม่แบบที่เป็น JS ฝั่งหน้าเว็บ (ปุ่มสลับประเภท / ปุ่มลายน้ำ) ตัดออก
// เพราะเอกสารจริงประเภทเดียว สถานะเดียว ตายตัวแล้วตอน render
import { TYPES, getSeller, getBrand, getPayment } from './config.js';
import { thaiSlash, fmtBaht, bahtText, bahtTextEn } from './thai.js';
import { DOC_CSS } from './doc-style.js';
import { LOGOS, BANK_LOGOS } from './brand.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const dash = (s) => {
  const v = String(s ?? '').trim();
  return v === '' ? '-' : esc(v);
};

// แม่แบบมีแถวว่างไว้ให้หน้ากระดาษเต็ม — เติมให้ครบ 6 แถวเหมือนเดิม
const MIN_ROWS = 6;

/**
 * สองเรื่องที่แก้นอกไฟล์แม่แบบ เพื่อให้เปิดได้ทุกอุปกรณ์ — ไม่แตะ doc-style.js
 *
 * 1) text-size-adjust
 *    แม่แบบย่อหน้า A4 ด้วย zoom:.45 เมื่อจอแคบกว่า 820px แต่เบราว์เซอร์บนมือถือมี
 *    "font boosting" ที่ขยายตัวอักษรเองเมื่อหน้าถูกย่อ และขยายเฉพาะบล็อกแคบ
 *    กล่องที่อยู่ผู้ขายซึ่งแคบสุดจึงบวมจนตกบรรทัดดันหัวกระดาษสูงผิดสัดส่วน
 *    กฎนี้สั่งไม่ให้เบราว์เซอร์ขยายเอง ตัวอักษรจึงย่อตามกล่อง
 *
 * 2) ความสูงหน้าตอนพิมพ์ — วัดจากใบจริง QT191069005 (4 รายการ) ได้ 308.4mm
 *    ซึ่งสูงเกิน A4 (297mm) อยู่แล้ว 11mm ก่อนที่เบราว์เซอร์จะแทรกหัว/ท้ายกระดาษ
 *    ของตัวเอง (URL, วันที่, "หน้าที่ 1 จาก 2") ด้วยซ้ำ ลายเซ็นจึงตกไปหน้า 2
 *
 *    แก้สองชั้นรวมกัน (ตัวเลขจากการวัดจริง):
 *      บีบช่องว่างใต้โลโก้ + รอบลายเซ็น   308.4 -> 295.4mm
 *      ย่อทั้งหน้า 10% เฉพาะตอนพิมพ์      295.4 -> 265.9mm  เหลือที่ว่างล่าง 31mm
 *
 *    31mm พอสำหรับหัวท้ายกระดาษของทุกเบราว์เซอร์ ส่วน margin:0 auto ทำให้หน้าที่
 *    ย่อแล้ววางกลางกระดาษ ไม่เบียดไปทางซ้าย
 *    ระยะที่บีบใช้ทั้งบนจอและตอนพิมพ์ เห็นบนจออย่างไรก็พิมพ์ออกมาอย่างนั้น
 *    ส่วนการย่อใช้เฉพาะตอนพิมพ์ บนจอจึงยังเห็นขนาดเดิม
 *    height:auto ทำให้เอกสารที่มีรายการยาวจริงๆ ยังไหลไปหน้าสองได้ตามปกติ
 */
const PAGE_FIT_CSS = `
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}

header{margin-top:1mm}
.titlebar{margin:4mm 0 4mm}
.sign{padding-top:6mm}
footer{margin-top:3mm}

@media print{
  .page{height:auto;min-height:248mm;zoom:.9;margin:0 auto}
}
`;

/**
 * ภาพประกอบอยู่ในตารางรายการสินค้า ไม่สร้างหน้าสอง
 *
 * แม่แบบเติมแถวเปล่าให้ตารางดูเต็มหน้า (MIN_ROWS) ที่ว่างตรงนั้นแหละคือที่ของภาพ
 * รายการน้อย = แถวเปล่าเยอะ = ภาพใหญ่, รายการเยอะ = เหลือที่น้อย = ภาพเล็กลง
 * ความสูงจึงคิดจากจำนวนแถวที่เหลือ ไม่ได้ตั้งตายตัว หน้ากระดาษจะได้สูงเท่าเดิม
 * ไม่ว่าจะมีภาพหรือไม่มี (ROW_MM = ความสูงแถวเปล่าในแม่แบบ)
 *
 * ไม่เกิน 3 ภาพต่อใบ (กั้นไว้ตอนรับรูปใน images.js) แถบนี้จึงเป็นแถวเดียวเสมอ
 */
const ROW_MM = 9;        // ความสูงแถวเปล่าในแม่แบบ (tbody tr.fill td{height:9mm})
const TABLE_MM = 184;    // ความกว้างในตาราง = 210mm - ขอบซ้ายขวา 13mm - padding ของช่อง
const GAP_MM = 3;        // ช่องไฟระหว่างภาพ
const IMG_MAX_SHOWN = 3; // เพดานเดียวกับ IMAGE_MAX_PER_DOC ใน images.js
const IMG_MIN_MM = 20;   // เล็กสุดที่ยังพอดูออกว่าเป็นภาพอะไร
const IMG_MAX_MM = 50;   // ใหญ่สุด กันใบที่มีรายการเดียวแล้วภาพดันหน้าจนล้น

const IMG_CSS = `
tbody tr.imgrow td{padding:2.5mm 8px;background:transparent!important;border-bottom:1px solid var(--line)}
.imgstrip{display:flex;gap:3mm;justify-content:center;align-items:flex-start}
.imgstrip figure{text-align:center;min-width:0}
/* กล่องสูงเท่ากันทุกใบ ภาพวางกลางกล่องแบบ contain — ภาพคนละสัดส่วนจะได้ไม่เรียงเหลื่อมกัน
   และไม่มีส่วนไหนของภาพถูกตัดทิ้ง (เจ้าของร้านเลือกรูปมาแล้ว ไม่ควรไปครอปเอง) */
.imgstrip img{display:block;width:100%;height:var(--imgh);object-fit:cover;
  border:1px solid var(--line);border-radius:4px}
.imgstrip figcaption{margin-top:1mm;font-size:10px;color:var(--mute);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`;

/**
 * row     แถว documents
 * images  แถว doc_images ของใบนี้ (ไม่มีก็ส่ง [] มา หน้าเอกสารเหมือนเดิมเป๊ะ)
 */
/**
 * ขนาดกรอบภาพในแถบ: สูงเท่ากันทุกใบ กว้างตามสัดส่วนจริงของภาพนั้น
 * (ขนาดจริงเก็บไว้ตอนรับรูป — แถวเก่าที่ไม่มีให้ถือเป็น 4:3)
 * กรอบตรงกับสัดส่วนภาพ จึงไม่มีขอบว่างข้างภาพและไม่มีส่วนไหนถูกตัด
 * รวมแล้วกว้างเกินตารางเมื่อไหร่ ย่อทั้งแถบลงตามสัดส่วนเดียวกัน
 */
export function fitImages(images, height, tableMm = TABLE_MM) {
  if (!images.length) return { height, widths: [] };
  const ratio = (im) => (im.width > 0 && im.height > 0 ? im.width / im.height : 4 / 3);
  const avail = tableMm - GAP_MM * (images.length - 1);
  const sum = images.reduce((a, im) => a + ratio(im) * height, 0);
  const h = sum > avail ? height * (avail / sum) : height;
  return { height: h, widths: images.map((im) => ratio(im) * h) };
}

export function renderDoc(row, images = []) {
  const t = TYPES[row.type];
  const seller = getSeller(row.seller);
  const brand = getBrand(seller.key);
  const payment = getPayment(seller.key);
  const c = JSON.parse(row.customer);
  const items = JSON.parse(row.items);
  const isVoid = row.status === 'void';
  const hasVat = row.vat_mode !== 'none';

  const itemRows = items.map((l, i) => `      <tr><td class="c">${i + 1}</td><td>${esc(l.name)}${
    l.note ? `<small>${esc(l.note)}</small>` : ''
  }</td><td class="c">${esc(l.qty)}</td><td class="r">${fmtBaht(l.unit_price)}</td><td class="r">${fmtBaht(l.amount)}</td></tr>`).join('\n');

  // ที่ว่างท้ายตาราง: ไม่มีภาพก็เติมแถวเปล่าเหมือนเดิม มีภาพก็เอาที่ตรงนั้นให้ภาพ
  const freeRows = Math.max(0, MIN_ROWS - items.length);
  const fillRows = images.length ? '' : Array.from(
    { length: freeRows },
    () => '      <tr class="fill"><td></td><td></td><td></td><td></td><td></td></tr>',
  ).join('\n');

  // แถวภาพ — แถวเดียวเสมอ ไม่เกิน 3 ภาพ (ดู images.js) ภาพตั้งภาพนอนปนกันได้
  // สูงเท่าที่ว่างที่เหลือ แต่ไม่ต่ำกว่า IMG_MIN_MM แม้รายการจะเต็มตารางแล้ว
  const shown = images.slice(0, IMG_MAX_SHOWN);
  const box = fitImages(shown, Math.min(IMG_MAX_MM, Math.max(IMG_MIN_MM, freeRows * ROW_MM)));
  const imgRow = shown.length ? `      <tr class="imgrow"><td colspan="5">
        <div class="imgstrip" style="--imgh:${box.height.toFixed(1)}mm">
${shown.map((im, i) => `          <figure style="width:${box.widths[i].toFixed(1)}mm">
            <img src="/d/${esc(row.token)}/img/${im.id}" alt="ภาพประกอบ ${esc(row.doc_no)}">${
  im.caption ? `\n            <figcaption>${esc(im.caption)}</figcaption>` : ''}
          </figure>`).join('\n')}
        </div>
      </td></tr>` : '';

  // ช่องยอดเงินฝั่งขวา — บรรทัดภาษีและหัก ณ ที่จ่าย โชว์เฉพาะเมื่อมีจริง
  const totals = [
    `      <div><span>รวมเป็นเงิน</span><b>${fmtBaht(row.subtotal)}</b></div>`,
    `      <div><span>ส่วนลด</span><b>${fmtBaht(row.discount)}</b></div>`,
    hasVat ? `      <div><span>มูลค่าก่อนภาษี</span><b>${fmtBaht(row.base)}</b></div>` : '',
    hasVat ? `      <div><span>ภาษีมูลค่าเพิ่ม 7%</span><b>${fmtBaht(row.vat)}</b></div>` : '',
    `      <div class="grand"><span>รวมทั้งสิ้น</span><b>${fmtBaht(row.total)}</b></div>`,
    row.wht_rate
      ? `      <div class="wht" style="border:0;font-size:11px">หัก ณ ที่จ่าย ${row.wht_rate / 100}% −${fmtBaht(row.wht)}</div>
      <div><span><b>ยอดชำระสุทธิ</b></span><b>${fmtBaht(row.net_payable)}</b></div>`
      : '',
    row.vat_mode === 'inclusive'
      ? '      <div class="wht" style="border:0;font-size:11px">ราคารวมภาษีมูลค่าเพิ่มแล้ว</div>'
      : '',
  ].filter(Boolean).join('\n');

  /**
   * ช่องทางโอนเงิน (QR + เลขบัญชี) อยู่บนใบที่ยังต้องเก็บเงินเท่านั้น
   * คือใบเสนอราคา กับใบแจ้งหนี้ — สองใบนี้ส่งไปเพื่อให้ลูกค้าโอน
   * ใบเสร็จ (RC/RT) รับเงินมาแล้ว ส่วนใบกำกับภาษี (TI) ออกคู่กับใบเสร็จหรือออกตามหลัง
   * ทั้งสามใบจึงไม่ต้องบอกลูกค้าว่าโอนที่ไหน — มีเลขบัญชีอยู่ทำให้เข้าใจผิดว่ายังค้างจ่าย
   *
   * บัญชีต้องเป็นของผู้ขายที่ขึ้นหัวบิลใบนั้น ผู้ขายที่ยังไม่ได้ตั้งบัญชีไว้ (PAYMENTS = null)
   * จะไม่พิมพ์ช่องนี้เลย ดีกว่าพิมพ์บัญชีของอีกบริษัทใต้หัวกระดาษที่ไม่ใช่เจ้าของบัญชี
   */
  const wantsPayment = row.type === 'quotation' || row.type === 'invoice';
  const bankLogo = payment?.bank_logo ? BANK_LOGOS[payment.bank_logo] : null;
  const payBlock = !(wantsPayment && payment) ? '' : `      <div class="pay">${
  bankLogo ? `
        <img src="${bankLogo}" alt="${esc(payment.bank)}" style="width:30mm;height:auto;border-radius:6px;flex:none">` : ''}
        <div>
          <h4>ช่องทางชำระเงิน / Payment</h4>
          ${esc(payment.bank)}<br>เลขที่บัญชี <b>${esc(payment.bank_account)}</b><br>ชื่อบัญชี ${esc(payment.bank_account_name)}
        </div>
      </div>`;

  // บล็อกหมายเหตุ: QT โชว์เงื่อนไข — ตรงกับ data-only ของแม่แบบ
  const TERMS = {
    quotation: [
      'สินค้าสั่งทำพิเศษ จัดส่งภายใน 3–4 วันหลังชำระเงิน',
      'ชำระเต็มจำนวน หรือมัดจำ 50% ก่อนผลิต ส่วนที่เหลือชำระในวันที่สินค้าเสร็จ',
    ],
    invoice: [
      'กรุณาชำระเงินภายในวันที่ครบกำหนดตามที่ตกลงไว้',
      'ชำระแล้วส่งหลักฐานการโอนกลับมา ทางร้านจะออกใบเสร็จรับเงินให้ตามมา',
    ],
  };
  const terms = TERMS[row.type];
  const noteBlock = terms
    ? `      <div class="note">
        <h4>เงื่อนไข / Terms</h4>
        <ul>
${terms.map((x) => `          <li>${esc(x)}</li>`).join('\n')}
        </ul>
      </div>`
    : '';

  const termsLine = row.payment_terms
    ? `      <div class="note"><h4>เงื่อนไขการชำระเงิน / Payment terms</h4>${esc(row.payment_terms)}</div>`
    : '';

  const memoLine = row.note
    ? `      <div class="note"><h4>หมายเหตุ / Note</h4>${esc(row.note)}</div>`
    : '';

  // แถวที่ 3 ของกล่อง meta: QT โชว์วันยืนราคา, เอกสารอื่นโชว์เลขที่อ้างอิง
  const metaExtra = row.type === 'quotation'
    ? (row.valid_until ? `      <div><span>ยืนราคาถึง / Valid until</span><b>${thaiSlash(row.valid_until)}</b></div>` : '')
    : (row.ref_doc_no ? `      <div><span>อ้างอิง / Ref.</span><b>${esc(row.ref_doc_no)}</b></div>` : '');

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(t.th)} ${esc(row.doc_no)}</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@300;400;500;600;700&family=Prompt:wght@500;600;700&display=swap" rel="stylesheet">
<style>${DOC_CSS}</style>
<style>${PAGE_FIT_CSS}</style>
<style>${IMG_CSS}</style>
</head>
<body>
<div class="toolbar">
  <button class="print" onclick="print()">พิมพ์ / บันทึก PDF</button>
</div>

<div class="page${isVoid ? ' is-void' : ''}" id="pg">
  <div class="void"><span>ยกเลิก</span></div>

  <header>
    <div class="brand">
      <img src="${LOGOS[brand.logo]}" alt="${esc(brand.brand_th ?? seller.label)}" style="width:${brand.logo_w};height:30mm;object-fit:contain">
${brand.brand_th ? `      <div><div class="n" style="color:var(--wine)">${esc(brand.brand_th)}</div><div class="t">${esc(brand.brand_tagline)}</div></div>` : ''}
    </div>
    <div class="seller">
      <b>${esc(seller.name)}</b><br>
      ${esc(seller.address_line1)}<br>
      ${esc(seller.address_line2)}<br>
      ${seller.tax_id ? `เลขประจำตัวผู้เสียภาษี ${esc(seller.tax_id)}<br>` : ''}
      ${seller.email ? `E-mail: ${esc(seller.email)}<br>` : ''}
      โทร ${esc(seller.phone)}
    </div>
  </header>

  <div class="titlebar">
    <div class="title">
      <h1 id="en">${esc(t.en)}</h1>
      <h2 id="th">${esc(t.th)}</h2>
      ${t.tax ? '<span class="copy">ต้นฉบับ / ORIGINAL</span>' : ''}
    </div>
    <div class="meta">
      <div><span>เลขที่ / No.</span><b id="no">${esc(row.doc_no)}</b></div>
      <div><span>วันที่ / Date</span><b>${thaiSlash(row.issue_date)}</b></div>
${metaExtra}
    </div>
  </div>

  <section class="cust">
    <div class="h">ข้อมูลลูกค้า / Customer</div>
    <div class="full"><label>ชื่อลูกค้า / Customer name</label><p>${dash(c.name)}</p></div>
    <div class="full"><label>ที่อยู่ / Address</label><p>${dash(c.address)}</p></div>
    <div><label>เลขประจำตัวผู้เสียภาษี / Tax ID</label><p>${dash(c.tax_id)}</p></div>
    <div><label>สาขา / Branch</label><p>${dash(c.branch)}</p></div>
    <div><label>ผู้ติดต่อ / Contact</label><p>${dash(c.contact)}</p></div>
    <div><label>โทร / Tel.</label><p>${dash(c.phone)}</p></div>
  </section>

  <table>
    <thead><tr>
      <th style="width:12mm">ลำดับ<small>No.</small></th>
      <th style="text-align:left">รายการ<small>Description</small></th>
      <th style="width:16mm">จำนวน<small>Qty</small></th>
      <th style="width:26mm" class="r">ราคา/หน่วย<small>Unit price</small></th>
      <th style="width:28mm" class="r">จำนวนเงิน<small>Amount</small></th>
    </tr></thead>
    <tbody>
${itemRows}
${imgRow}
${fillRows}
    </tbody>
  </table>

  <div class="bottom">
    <div>
      <div class="words">(${esc(bahtText(row.total))})<small>${esc(bahtTextEn(row.total))}</small></div>
${payBlock}
${noteBlock}
${termsLine}
${memoLine}
    </div>
    <div class="tot">
${totals}
    </div>
  </div>

  <div class="sign">
    <div><div class="ln" id="s1">${esc(t.sign[0])}</div><small>วันที่ ____/____/______</small></div>
    <div><div class="ln" id="s2">${esc(t.sign[1])}</div><small>วันที่ ____/____/______</small></div>
  </div>
  <footer>${esc(brand.footer)}</footer>
</div>
</body>
</html>`;
}
