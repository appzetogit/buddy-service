/**
 * The one invoice layout used by Food, Marketplace and Taxi.
 * Draws a ready-made model; it reads no database and calculates no charges.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const FONT_CANDIDATES = [
  ['C:/Windows/Fonts/arial.ttf', 'C:/Windows/Fonts/arialbd.ttf'],
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'],
  ['/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'],
];

const resolveFonts = () => {
  for (const [regular, bold] of FONT_CANDIDATES) {
    if (fs.existsSync(regular) && fs.existsSync(bold)) return { regular, bold, unicode: true };
  }
  return { regular: 'Helvetica', bold: 'Helvetica-Bold', unicode: false };
};

export const FONTS = resolveFonts();

export const resolveLogoPath = () =>
  [
    path.resolve(process.cwd(), 'src/assets/logo.png'),
    path.resolve(process.cwd(), 'Backend/src/assets/logo.png'),
    path.resolve(__dirname, '../../../assets/logo.png'),
    path.resolve(process.cwd(), 'Frontend/src/assets/logo.png'),
    path.resolve(process.cwd(), '../Frontend/src/assets/logo.png'),
  ].find((p) => fs.existsSync(p)) || null;

export const money = (amount, symbol = '₹') =>
  `${symbol} ${Number(amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatDate = (date) =>
  new Date(date || Date.now()).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

export const formatTime = (date) =>
  new Date(date || Date.now()).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

export const formatDateTime = (date) => (date ? `${formatDate(date)}, ${formatTime(date)}` : '-');

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const words = (n) => {
  if (n < 20) return ONES[n];
  if (n < 100) return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
  for (const [size, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']]) {
    if (n >= size) return [words(Math.floor(n / size)), name, words(n % size)].filter(Boolean).join(' ');
  }
  return '';
};

export const amountInWords = (amount) => {
  const paise = Math.round(Math.abs(Number(amount) || 0) * 100);
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return `Rupees ${words(rupees) || 'Zero'}${rest ? ` and ${words(rest)} Paise` : ''} Only`;
};

/** Intra-state tax is half CGST and half SGST; between two states it is all IGST. */
export const taxLines = (tax, supplierState, customerState) => {
  const total = Math.round((Number(tax) || 0) * 100) / 100;
  const norm = (s) => String(s || '').trim().toLowerCase();
  if (total > 0 && norm(supplierState) && norm(customerState) && norm(supplierState) !== norm(customerState)) {
    return [['Total IGST', total]];
  }
  const cgst = Math.round(total * 50) / 100;
  return [['Total CGST', cgst], ['Total SGST', Math.round((total - cgst) * 100) / 100]];
};

/** GSTIN / FSSAI of the platform itself, from Business setup (or the environment). */
export const platformTaxIds = (company = {}) => ({
  gstin: String(company.gstin || process.env.PLATFORM_GSTIN || '').trim(),
  fssai: String(company.fssai || process.env.PLATFORM_FSSAI || '').trim(),
});

const INK = '#0F172A';
const MUTED = '#64748B';
const BORDER = '#CBD5E1';
const SOFT = '#F1F5F9';
const M = 40;

/**
 * model = { symbol, company, orderType, meta: [[label, value]], customer: {name, lines},
 *   suppliersTitle, suppliers: [{name, category, lines}], tables: [{title, dark, columns, rows}],
 *   payment: [[label, value]], totals: [[label, value]], grand: [label, amount], notes, settlement }
 */
export const renderInvoice = (model) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: M, bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('r', FONTS.regular);
    doc.registerFont('b', FONTS.bold);

    const { company } = model;
    const width = doc.page.width - M * 2;
    const right = M + width;
    const bottom = () => doc.page.height - 70;
    let y = M;

    const set = (bold, size, color = INK) => doc.font(bold ? 'b' : 'r').fontSize(size).fillColor(color);
    const heightOf = (text, w, bold, size) => {
      set(bold, size);
      return doc.heightOfString(String(text), { width: w });
    };
    /** Writes and returns the new y. */
    const write = (text, x, top, w, { bold = false, size = 9, color = INK, align = 'left' } = {}) => {
      set(bold, size, color);
      doc.text(String(text), x, top, { width: w, align });
      return top + doc.heightOfString(String(text), { width: w }) + 2;
    };
    const ensure = (needed) => {
      if (y + needed <= bottom()) return false;
      doc.addPage();
      y = M;
      return true;
    };

    // Header: company on the left, invoice details on the right.
    const half = width / 2 - 8;
    let ly = y;
    const logo = company.logo || resolveLogoPath();
    if (logo) {
      try {
        doc.image(logo, M, ly, { fit: [120, 38] });
        ly += 46;
      } catch {
        // no logo is fine
      }
    }
    ly = write(company.name, M, ly, half, { bold: true, size: 12 });
    const ids = [company.gstin && `Platform GSTIN: ${company.gstin}`, company.fssai && `FSSAI (Food): ${company.fssai}`]
      .filter(Boolean).join('  |  ');
    for (const line of [company.address, ids, `Support: ${[company.email, company.phone].filter(Boolean).join('  |  ')}`]) {
      if (line) ly = write(line, M, ly, half, { size: 8.5, color: MUTED });
    }

    const rx = M + width / 2 + 8;
    let ry = write('TAX INVOICE', rx, y, half, { bold: true, size: 20, align: 'right' });
    ry = write(`Order Type: ${model.orderType}`, rx, ry + 2, half, { bold: true, size: 9, align: 'right' }) + 4;
    for (const [label, value] of model.meta) {
      set(true, 8.5);
      const h = Math.max(heightOf(value, half - 90, false, 8.5), 11);
      write(`${label}:`, rx, ry, 84, { bold: true, size: 8.5, color: MUTED, align: 'right' });
      write(value, rx + 90, ry, half - 90, { size: 8.5, align: 'right' });
      ry += h + 3;
    }
    y = Math.max(ly, ry) + 8;
    doc.moveTo(M, y).lineTo(right, y).lineWidth(2).strokeColor(INK).stroke();
    y += 14;

    // Customer and supplier boxes.
    const boxW = width / 2;
    const inner = boxW - 16;
    const blocks = [
      [
        { text: model.customer.name, bold: true },
        ...model.customer.lines.map((text) => ({ text, color: MUTED })),
      ],
      model.suppliers.flatMap((s, i) => [
        { text: `${model.suppliers.length > 1 ? `${i + 1}. ` : ''}${s.name}${s.category ? ` (${s.category})` : ''}`, bold: true },
        ...s.lines.filter(Boolean).map((text) => ({ text, color: MUTED })),
      ]),
    ];
    const bodyH = Math.max(...blocks.map((b) => b.reduce((h, l) => h + heightOf(l.text, inner, l.bold, 8.5) + 2, 0))) + 14;
    ensure(24 + bodyH);
    doc.rect(M, y, width, 22).fill(SOFT);
    doc.lineWidth(0.8).strokeColor(BORDER).rect(M, y, width, 22 + bodyH).stroke();
    doc.moveTo(M, y + 22).lineTo(right, y + 22).stroke();
    doc.moveTo(M + boxW, y).lineTo(M + boxW, y + 22 + bodyH).stroke();
    write('BILLED & DELIVERED TO (CUSTOMER)', M + 8, y + 6, inner, { bold: true, size: 9 });
    write(model.suppliersTitle, M + boxW + 8, y + 6, inner, { bold: true, size: 9 });
    blocks.forEach((block, i) => {
      let by = y + 29;
      for (const l of block) by = write(l.text, M + i * boxW + 8, by, inner, { bold: l.bold, size: 8.5, color: l.color || INK });
    });
    y += 22 + bodyH + 16;

    // Tables. A cell is a string, or [main, muted second line].
    const table = ({ title, dark, columns, rows }) => {
      const total = columns.reduce((s, c) => s + c.w, 0);
      const cols = columns.map((c) => ({ ...c, w: (c.w / total) * width }));
      // Tall enough for a heading that wraps in the server's wider font.
      const headH = Math.max(...cols.map((c) => heightOf(c.label, c.w - 10, true, 8))) + 13;
      const header = () => {
        doc.rect(M, y, width, headH).fill(dark ? INK : SOFT);
        let x = M;
        for (const c of cols) {
          write(c.label, x + 5, y + 7, c.w - 10, { bold: true, size: 8, color: dark ? '#FFFFFF' : INK, align: c.align });
          x += c.w;
        }
        y += headH;
      };
      ensure(70);
      y = write(title, M, y, width, { bold: true, size: 10.5 }) + 4;
      header();
      for (const row of rows) {
        const cells = cols.map((c, i) => (Array.isArray(row[i]) ? row[i] : [row[i] ?? '-']));
        const h = Math.max(...cells.map((parts, i) =>
          parts.filter(Boolean).reduce((sum, t) => sum + heightOf(t, cols[i].w - 10, false, 8.5) + 1, 0))) + 10;
        if (ensure(h)) header();
        let x = M;
        cells.forEach((parts, i) => {
          let cy = y + 6;
          parts.filter(Boolean).forEach((t, n) => {
            cy = write(t, x + 5, cy, cols[i].w - 10, { size: 8.5, color: n ? MUTED : INK, align: cols[i].align }) - 1;
          });
          x += cols[i].w;
        });
        y += h;
        doc.moveTo(M, y).lineTo(right, y).lineWidth(0.6).strokeColor(BORDER).stroke();
      }
      y += 14;
    };
    for (const t of model.tables) if (t.rows.length) table(t);

    // Payment on the left, totals on the right, kept together.
    const payW = width * 0.46;
    const totX = M + width * 0.52;
    const totW = width * 0.48;
    const payH = model.payment.reduce((h, [l, v]) => h + heightOf(`${l}: ${v}`, payW, false, 8.5) + 3, 22);
    const totH = model.totals.length * 18 + 30;
    ensure(Math.max(payH, totH) + 40);
    let py = write('PAYMENT & DELIVERY CONFIRMATION', M, y, payW, { bold: true, size: 9.5 }) + 2;
    doc.moveTo(M, py).lineTo(M + payW, py).lineWidth(1).strokeColor(BORDER).stroke();
    py += 6;
    for (const [label, value] of model.payment) py = write(`${label}: ${value}`, M, py, payW, { size: 8.5 }) + 1;

    let ty = y;
    for (const [label, value] of model.totals) {
      write(label, totX + 6, ty + 4, totW * 0.66, { size: 8.5 });
      write(value, totX + totW * 0.64, ty + 4, totW * 0.36 - 6, { size: 8.5, align: 'right' });
      ty += 18;
      doc.moveTo(totX, ty).lineTo(right, ty).lineWidth(0.6).strokeColor(BORDER).stroke();
    }
    doc.rect(totX, ty, totW, 26).fill(SOFT);
    write(model.grand[0], totX + 6, ty + 8, totW * 0.6, { bold: true, size: 10 });
    write(money(model.grand[1], model.symbol), totX + totW * 0.5, ty + 8, totW * 0.5 - 6, { bold: true, size: 10, align: 'right' });
    ty += 26;
    doc.moveTo(totX, ty).lineTo(right, ty).lineWidth(1.5).strokeColor(INK).stroke();
    y = Math.max(py, ty) + 14;

    // Amount in words.
    ensure(34);
    doc.rect(M, y, width, 26).fill('#F8FAFC');
    doc.rect(M, y, 3, 26).fill(INK);
    write(`Amount in Words: ${amountInWords(model.grand[1])}`, M + 12, y + 8, width - 20, { bold: true, size: 8.5 });
    y += 40;

    if (model.settlement?.length) {
      table({
        title: model.settlementTitle || 'SETTLEMENT (ADMIN COPY ONLY)',
        columns: [{ label: 'Particulars', w: 70 }, { label: 'Amount', w: 30, align: 'right' }],
        rows: model.settlement.map(([l, v]) => [l, money(v, model.symbol)]),
      });
    }

    // The admin copy's full record.
    for (const t of model.details || []) if (t.rows.length) table(t);

    // Notes on the left, signature on the right.
    const noteW = width * 0.62;
    ensure(model.notes.reduce((h, n) => h + heightOf(n, noteW, false, 8) + 3, 60));
    let ny = write('IMPORTANT NOTES', M, y, noteW, { bold: true, size: 9.5 }) + 3;
    model.notes.forEach((n, i) => {
      ny = write(`${i + 1}. ${n}`, M, ny, noteW, { size: 8, color: MUTED }) + 1;
    });
    const sx = M + width * 0.72;
    write(`For ${company.name}`, sx, y + 10, width * 0.28, { bold: true, size: 8.5, align: 'right' });
    doc.moveTo(sx, y + 52).lineTo(right, y + 52).lineWidth(0.8).strokeColor(INK).stroke();
    write('Authorized Signatory', sx, y + 56, width * 0.28, { bold: true, size: 8.5, align: 'right' });

    const pages = doc.bufferedPageRange().count;
    for (let i = 0; i < pages; i += 1) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // otherwise pdfkit opens a new page for the footer
      const fy = doc.page.height - 48;
      doc.moveTo(M, fy).lineTo(right, fy).lineWidth(0.6).strokeColor(BORDER).stroke();
      write(`Generated via ${company.name} Customer Invoice Portal  •  Support: ${company.email}`, M, fy + 8, width * 0.8, { size: 7.5, color: MUTED });
      write(`Page ${i + 1} of ${pages}`, M + width * 0.8, fy + 8, width * 0.2, { size: 7.5, color: MUTED, align: 'right' });
    }
    doc.end();
  });
