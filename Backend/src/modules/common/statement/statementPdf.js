/** The billing statement as a PDF, and the reply both apps use: JSON, or the PDF for `?format=pdf`. */
import PDFDocument from 'pdfkit';
import { FONTS, formatDate, money, resolveLogoPath } from '../invoice/invoicePdf.js';
import { sendResponse } from '../../../utils/response.js';
import { istDayEnd, istDayStart } from './statement.js';

const INK = '#1F2937';
const MUTED = '#6B7280';
const M = 48;

export const periodText = (query = {}) => {
  const from = istDayStart(query.startDate);
  const to = istDayEnd(query.endDate);
  if (!from && !to) return `All time, till ${formatDate()}`;
  return `${from ? formatDate(from) : 'Beginning'} - ${formatDate(to || undefined)}`;
};

export const renderStatement = (st, { name = '', period = '', company = {} } = {}) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: M });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const width = doc.page.width - M * 2;
    const amountW = 130;
    const rs = (v) => `${v < 0 ? '-' : ''}${money(Math.abs(v), FONTS.unicode ? '₹' : 'Rs.')}`;

    const row = (label, amount, { bold = false, indent = 0, size = 10, color = INK } = {}) => {
      doc.font(bold ? FONTS.bold : FONTS.regular).fontSize(size).fillColor(color);
      const labelW = width - amountW - indent - 8;
      const h = doc.heightOfString(label, { width: labelW });
      if (doc.y + h > doc.page.height - M) doc.addPage();
      const y = doc.y;
      doc.text(label, M + indent, y, { width: labelW });
      doc.text(rs(amount), M + width - amountW, y, { width: amountW, align: 'right' });
      doc.y = y + h + 7;
    };
    const rule = () => {
      doc.moveTo(M, doc.y).lineTo(M + width, doc.y).lineWidth(0.7).strokeColor('#D1D5DB').stroke();
      doc.y += 10;
    };
    const text = (value, size, { bold = false, color = INK } = {}) =>
      doc.font(bold ? FONTS.bold : FONTS.regular).fontSize(size).fillColor(color).text(value, M, doc.y, { width });

    const logo = company.logo || resolveLogoPath();
    if (logo) {
      try {
        doc.image(logo, M, M, { fit: [120, 38] });
        doc.y = M + 50;
      } catch {
        // a statement without a logo is fine
      }
    }
    text('Billing statement', 20, { bold: true });
    text([name, st.subtitle].filter(Boolean).join('  |  '), 10, { color: MUTED });
    text(`${period}  |  ${st.orders} completed`, 10, { color: MUTED });
    doc.y += 12;
    rule();

    const draw = (s) => {
      row(s.title, s.amount, { bold: true, size: 11 });
      for (const l of s.lines) row(l.label, l.amount, { indent: 22 });
      rule();
    };
    st.sections.filter((s) => s.inNet).forEach(draw);
    row(st.netLabel, st.net, { bold: true, size: 13 });
    doc.y += 14;
    text('For your information (not part of the earning)', 10, { color: MUTED });
    doc.y += 8;
    st.sections.filter((s) => !s.inNet).forEach(draw);
    text([company.name, company.email, company.phone].filter(Boolean).join('  |  '), 8.5, { color: MUTED });
    doc.end();
  });

export async function sendStatement(res, query, statement, name) {
  if (query?.format !== 'pdf') return sendResponse(res, 200, 'Statement fetched successfully', statement);
  const { loadCompany } = await import('../../taxi/services/invoiceService.js');
  const { company } = await loadCompany();
  const pdf = await renderStatement(statement, { name, period: periodText(query), company });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="Billing-statement.pdf"');
  return res.send(pdf);
}
