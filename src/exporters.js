// Export helpers for the ZS Tech admin: one Excel workbook, JSON backup and a
// real invoice PDF generated in the browser (no server or third-party library).

export const invoiceTotals = (invoice) => {
  const items = Array.isArray(invoice?.items) ? invoice.items : [];
  const subtotal = items.reduce(
    (sum, item) => sum + (Number(item.qty) || 0) * (Number(item.rate) || 0),
    0,
  );
  const discount = Number(invoice?.discount) || 0;
  const taxRate = invoice?.tax_rate == null ? 18 : Number(invoice.tax_rate) || 0;
  const discountAmount = subtotal * (discount / 100);
  const taxable = subtotal - discountAmount;
  const taxAmount = taxable * (taxRate / 100);
  const total = taxable + taxAmount;
  return { subtotal, discountAmount, taxable, taxAmount, total, discount, taxRate };
};

export const invoiceTotal = (invoice) =>
  Array.isArray(invoice?.items) && invoice.items.length
    ? invoiceTotals(invoice).total
    : Number(invoice?.amount) || 0;

export const inrValue = (value, decimals = 0) =>
  new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number(value) || 0);

export const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
};

const xml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const cell = (value, type = 'String') => {
  if (value === null || value === undefined || value === '') return '<Cell/>';
  if (type === 'Number') return `<Cell><Data ss:Type="Number">${Number(value) || 0}</Data></Cell>`;
  return `<Cell><Data ss:Type="String">${xml(value)}</Data></Cell>`;
};

const sheet = (name, headers, rows, widths = []) => {
  const columns = widths.map((width) => `<Column ss:Width="${width}"/>`).join('');
  const head = `<Row>${headers.map((header) => cell(header)).join('')}</Row>`;
  const body = rows
    .map((row) => `<Row>${row.map((value) => (typeof value === 'number' ? cell(value, 'Number') : cell(value))).join('')}</Row>`)
    .join('');
  return `<Worksheet ss:Name="${xml(name)}"><Table>${columns}${head}${body}</Table></Worksheet>`;
};

export function buildWorkbook({ clients = [], invoices = [], summary = [] }) {
  const clientRows = clients.map((client) => [
    client.business_name || client.full_name || '',
    client.full_name || '',
    client.email || '',
    client.phone || '',
    client.city || '',
    client.state || '',
    client.gstin || '',
    (client.services || []).join(' + '),
    String(client.created_at || '').slice(0, 10),
  ]);

  const invoiceRows = [];
  const itemRows = [];
  for (const invoice of invoices) {
    const totals = invoiceTotals(invoice);
    const client = clients.find((item) => item.id === invoice.client_id) || {};
    invoiceRows.push([
      invoice.invoice_number || '',
      client.business_name || client.full_name || '',
      String(invoice.invoice_date || '').slice(0, 10),
      String(invoice.due_date || '').slice(0, 10),
      invoice.status || '',
      ({
        unpaid: 'Not paid',
        half_advance: '50% paid - advance',
        half_final: '50% paid - final',
        full: '100% paid',
      })[invoice.payment_stage] || 'Not paid',
      totals.subtotal,
      totals.discountAmount,
      totals.taxAmount,
      invoice.amount || totals.total,
      String(invoice.paid_at || '').slice(0, 10),
    ]);
    for (const item of Array.isArray(invoice.items) ? invoice.items : []) {
      itemRows.push([
        invoice.invoice_number || '',
        client.business_name || client.full_name || '',
        item.description || '',
        Number(item.qty) || 0,
        Number(item.rate) || 0,
        (Number(item.qty) || 0) * (Number(item.rate) || 0),
      ]);
    }
  }

  const workbook = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Top"/><Font ss:FontName="Calibri" ss:Size="11"/></Style>
 </Styles>
 ${sheet('Clients', ['Business', 'Contact', 'Email', 'Phone', 'City', 'State', 'GSTIN', 'Services', 'Client since'], clientRows, [150, 110, 170, 100, 80, 80, 100, 180, 80])}
 ${sheet('Invoices', ['Invoice', 'Client', 'Issued', 'Due', 'Status', 'Payment', 'Subtotal', 'Discount', 'Tax', 'Total', 'Paid on'], invoiceRows, [110, 150, 75, 75, 65, 120, 80, 80, 70, 80, 75])}
 ${sheet('Invoice Items', ['Invoice', 'Client', 'Description', 'Qty', 'Rate', 'Amount'], itemRows, [110, 150, 240, 45, 80, 90])}
 ${sheet('Summary', ['Metric', 'Value'], summary, [220, 160])}
</Workbook>`;

  return new Blob([workbook], { type: 'application/vnd.ms-excel;charset=utf-8' });
}

export function downloadWorkbook(data, filename = `zstech-admin-${new Date().toISOString().slice(0, 10)}.xls`) {
  downloadBlob(buildWorkbook(data), filename);
}

// ---------- minimal PDF writer ----------

const pdfEscape = (value) =>
  String(value ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

const text = (x, y, value, size = 10, bold = false, color = '0 0 0') =>
  `BT ${color} rg /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${pdfEscape(value)}) Tj ET`;

const line = (x1, y1, x2, y2, gray = 0.82, width = 0.7) =>
  `${gray} ${gray} ${gray} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`;

const fill = (x, y, width, height, gray = 0.95) =>
  `${gray} ${gray} ${gray} rg ${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f 0 0 0 rg`;

const truncate = (value, length) => {
  const clean = String(value ?? '');
  return clean.length > length ? `${clean.slice(0, length - 1)}…` : clean;
};

export function buildInvoicePdf(invoice, client, settings = {}) {
  const totals = invoiceTotals(invoice);
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const pages = [];
  let commands = [];
  let y = 790;

  const newPage = () => {
    pages.push(commands);
    commands = [];
    y = 790;
  };

  const header = () => {
    commands.push(fill(0, 780, 595, 62, 0.96));
    commands.push(text(42, 807, settings.business_name || 'ZS Tech', 19, true, '0.04 0.06 0.15'));
    commands.push(text(42, 789, 'INVOICE', 9, true, '0.35 0.4 0.5'));
    commands.push(text(402, 807, 'INR', 11, true, '0.04 0.06 0.15'));
    commands.push(text(402, 790, settings.gstin ? `GSTIN: ${settings.gstin}` : 'Tax invoice', 8.5, false, '0.35 0.4 0.5'));
    y = 752;
  };

  header();

  commands.push(text(42, y, 'Billed to', 8.5, true, '0.35 0.4 0.5'));
  commands.push(text(42, y - 17, client?.business_name || client?.full_name || 'Client', 12, true));
  const clientLines = [
    client?.full_name && client.full_name !== client.business_name ? client.full_name : '',
    [client?.address, client?.city, client?.state].filter(Boolean).join(', '),
    client?.phone || '',
    client?.email || '',
    client?.gstin ? `GSTIN: ${client.gstin}` : '',
  ].filter(Boolean);
  clientLines.slice(0, 4).forEach((value, index) => commands.push(text(42, y - 34 - index * 13, value, 8.5, false, '0.28 0.32 0.4')));

  commands.push(text(402, y, 'Invoice details', 8.5, true, '0.35 0.4 0.5'));
  const meta = [
    ['Invoice', invoice.invoice_number || ''],
    ['Issued', String(invoice.invoice_date || '').slice(0, 10)],
    ['Due', String(invoice.due_date || '').slice(0, 10)],
    ['Status', String(invoice.status || '').toUpperCase()],
    ['Payment', ({
      unpaid: 'Not paid',
      half_advance: '50% paid - advance',
      half_final: '50% paid - final',
      full: '100% paid',
    })[invoice.payment_stage] || 'Not paid'],
  ];
  meta.forEach(([label, value], index) => {
    commands.push(text(402, y - 17 - index * 14, label, 8.5, false, '0.45 0.5 0.58'));
    commands.push(text(462, y - 17 - index * 14, value, 8.5, true));
  });

  y -= 118;
  commands.push(fill(42, y, 511, 20, 0.94));
  commands.push(text(48, y + 6, 'DESCRIPTION', 7.5, true, '0.3 0.35 0.42'));
  commands.push(text(370, y + 6, 'QTY', 7.5, true, '0.3 0.35 0.42'));
  commands.push(text(415, y + 6, 'RATE', 7.5, true, '0.3 0.35 0.42'));
  commands.push(text(487, y + 6, 'AMOUNT', 7.5, true, '0.3 0.35 0.42'));
  y -= 20;

  if (!items.length) {
    commands.push(line(42, y, 553, y));
    commands.push(text(48, y - 15, invoice.notes || `Invoice ${invoice.invoice_number || ''}`, 9));
    y -= 34;
  }

  for (const item of items) {
    if (y < 210) {
      commands.push(line(42, 120, 553, 120));
      commands.push(text(42, 100, `${settings.business_name || 'ZS Tech'} · ${invoice.invoice_number || ''}`, 7.5, false, '0.5 0.55 0.62'));
      newPage();
    }
    const qty = Number(item.qty) || 0;
    const rate = Number(item.rate) || 0;
    commands.push(line(42, y, 553, y));
    commands.push(text(48, y - 17, truncate(item.description, 58), 9.2));
    commands.push(text(370, y - 17, String(qty), 9.2));
    commands.push(text(415, y - 17, inrValue(rate), 9.2));
    commands.push(text(487, y - 17, inrValue(qty * rate), 9.2, true));
    y -= 30;
  }

  commands.push(line(42, y, 553, y));
  y -= 22;

  const rows = [
    ['Subtotal', totals.subtotal],
    totals.discount ? [`Discount (${totals.discount}%)`, -totals.discountAmount] : null,
    totals.taxAmount ? [`GST (${totals.taxRate}%)`, totals.taxAmount] : null,
    ['Total', totals.total],
  ].filter(Boolean);

  for (const [label, value] of rows) {
    const isTotal = label === 'Total';
    commands.push(text(430, y, label, isTotal ? 9.5 : 9, isTotal, isTotal ? '0.04 0.06 0.15' : '0.35 0.4 0.5'));
    commands.push(text(487, y, `Rs. ${inrValue(value)}`, isTotal ? 11 : 9, isTotal));
    y -= isTotal ? 20 : 16;
  }

  if (y < 270) newPage();
  y -= 20;
  commands.push(fill(42, y - 104, 511, 104, 0.975));
  commands.push(text(52, y - 18, 'PAYMENT DETAILS', 7.5, true, '0.3 0.35 0.42'));
  const bank = [
    settings.bank_name ? `Bank: ${settings.bank_name}` : '',
    settings.account_name ? `Account name: ${settings.account_name}` : '',
    settings.account_number ? `Account number: ${settings.account_number}` : '',
    settings.ifsc ? `IFSC: ${settings.ifsc}` : '',
    settings.upi_id ? `UPI: ${settings.upi_id}` : '',
  ].filter(Boolean);
  const bankTop = y - 36;
  bank.forEach((value, index) => commands.push(text(52, bankTop - index * 13, value, 8.5)));
  if (settings.terms) commands.push(text(52, bankTop - Math.max(bank.length, 1) * 13 - 6, truncate(settings.terms, 120), 7.8, false, '0.4 0.45 0.52'));

  commands.push(text(42, 58, 'Thank you for working with ZS Tech.', 8.5, true, '0.04 0.06 0.15'));
  commands.push(text(42, 44, 'This is a computer-generated invoice. GST is charged at the rate shown above.', 7.5, false, '0.5 0.55 0.62'));
  pages.push(commands);

  // Build PDF objects.
  const objects = [];
  const font1 = objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const font2 = objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pageIds = [];
  const pageObjectStart = objects.length + 2; // catalog + pages placeholders
  const contentIds = [];

  for (const page of pages) {
    const stream = page.join('\n');
    contentIds.push(objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`));
  }

  pages.forEach((_, index) => {
    pageIds.push(objects.push(`<< /Type /Page /Parent PAGES_ID 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font1} 0 R /F2 ${font2} 0 R >> >> /Contents ${contentIds[index]} 0 R >>`));
  });

  const pagesId = objects.push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
  const catalogId = objects.push('<< /Type /Catalog /Pages PAGES_ID 0 R >>');

  // Replace placeholders now that IDs are known.
  const pageIndex = pageObjectStart - 1;
  for (let i = 0; i < objects.length; i += 1) {
    objects[i] = objects[i].replaceAll('PAGES_ID', String(pagesId));
  }

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}

export function downloadInvoicePdf(invoice, client, settings) {
  const blob = buildInvoicePdf(invoice, client, settings);
  downloadBlob(blob, `${(invoice.invoice_number || 'invoice').replace(/[^a-zA-Z0-9._-]+/g, '-')}.pdf`);
}

export function printInvoicePdf(invoice, client, settings) {
  const blob = buildInvoicePdf(invoice, client, settings);
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (win) {
    window.setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {
        // The browser's PDF viewer can still print manually.
      }
    }, 800);
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
