import type jsPDF from 'jspdf';
import { formatDateID, formatRp, getJakartaTodayYmd } from './api.ts';

async function loadPdfLibs() {
  const [{ default: JsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  return { JsPDF, autoTable };
}

export interface KadokanPdfCustomerRow {
  name: string;
  is_paid: boolean;
  total_billed?: number;
  total_paid?: number;
  total_unpaid?: number;
  note: string;
}

export interface KadokanPdfPayoutRow {
  payment_date: string;
  expense_number: string;
  journal_number: string;
  source_coa_code: string;
  source_coa_name: string;
  paid_customer_count: number;
  fee_per_customer: number;
  total_fee_amount: number;
  admin_fee?: number;
  recipient_name?: string;
  notes?: string;
  expense_status: string;
}

export interface KadokanRecapPdfParams {
  companyName?: string;
  companyAddress?: string;
  companyPhone?: string;
  kadokanName: string;
  periodLabel: string;
  periodSlug: string;
  recapNote: string;
  recipientBankInfo?: string;
  feeSentDate?: string;
  totalCustomers: number;
  paidCustomersCount: number;
  unpaidCustomersCount: number;
  feePerCustomer: number;
  totalFee: number;
  customers: KadokanPdfCustomerRow[];
}

export interface KadokanInternalPdfParams extends KadokanRecapPdfParams {
  totalBilled: number;
  totalPaid: number;
  totalUnpaid: number;
  paidFeeAmount: number;
  paidAdminFeeAmount: number;
  netRevenue: number;
  payouts: KadokanPdfPayoutRow[];
}

function drawReportHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  companyName: string,
  companySub: string,
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;

  // Company letterhead
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(companyName.toUpperCase(), marginX, 15);

  if (companySub) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(companySub, marginX, 19.5);
  }

  // Print date top right
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Tanggal Cetak: ${formatDateID(getJakartaTodayYmd())}`, pageWidth - marginX, 15, {
    align: 'right',
  });

  // Top divider line
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(marginX, 23, pageWidth - marginX, 23);
  doc.setLineWidth(0.2);
  doc.setDrawColor(203, 213, 225);
  doc.line(marginX, 24.2, pageWidth - marginX, 24.2);

  // Formal centered report title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(title, pageWidth / 2, 32, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, pageWidth / 2, 37.5, { align: 'center' });

  return 43;
}

function addPageFooters(doc: jsPDF, footerLeft: string) {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(footerLeft, 14, pageHeight - 8.5);
    doc.text(`Halaman ${i} dari ${pageCount}`, pageWidth - 14, pageHeight - 8.5, { align: 'right' });
  }
}

export async function exportKadokanFeeRecapPdf(params: KadokanRecapPdfParams) {
  const { JsPDF, autoTable } = await loadPdfLibs();
  const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  const companyName = (params.companyName || 'Perwira Media ISP').trim();
  const companySub = [params.companyAddress, params.companyPhone].filter(Boolean).join(' · ');

  let y = drawReportHeader(
    doc,
    'PEMBAYARAN FEE KOMPENSASI',
    `Periode Bulan: ${params.periodLabel}`,
    companyName,
    companySub,
  );

  // Clean dynamic metadata info box
  const metaRows: Array<{ label: string; value: string; wrapped: string[] }> = [
    { label: 'Kadokan / Wilayah', value: params.kadokanName, wrapped: [] },
    { label: 'Rekap Bulan', value: params.periodLabel, wrapped: [] },
  ];
  if (params.recipientBankInfo?.trim()) {
    metaRows.push({
      label: 'Nama & Rekening',
      value: params.recipientBankInfo.trim(),
      wrapped: [],
    });
  }
  if (params.feeSentDate?.trim()) {
    metaRows.push({
      label: 'Tgl. Pengiriman Fee',
      value: formatDateID(params.feeSentDate.trim()),
      wrapped: [],
    });
  }
  if (params.recapNote.trim()) {
    metaRows.push({
      label: 'Keterangan',
      value: params.recapNote.trim(),
      wrapped: [],
    });
  }

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  let totalMetaLines = 0;
  for (const row of metaRows) {
    const lines = doc.splitTextToSize(`: ${row.value}`, contentWidth - 46) as string[];
    row.wrapped = lines.length > 0 ? lines : [': -'];
    totalMetaLines += row.wrapped.length;
  }

  const lineHeight = 5.2;
  const metaHeight = 4 + totalMetaLines * lineHeight + 1.5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, y, contentWidth, metaHeight, 1.5, 1.5, 'FD');

  let curMetaY = y + 5.5;
  for (const row of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(51, 65, 85);
    doc.text(row.label, marginX + 4, curMetaY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    row.wrapped.forEach((line, idx) => {
      doc.text(line, marginX + 41, curMetaY + idx * lineHeight);
    });
    curMetaY += row.wrapped.length * lineHeight;
  }

  y += metaHeight + 4;

  // 4-column summary report strip (no invoice nominal!)
  const boxGap = 3;
  const smallW = 36;
  const wideW = contentWidth - smallW * 3 - boxGap * 3;
  const boxes = [
    {
      label: 'Total Pelanggan',
      value: String(params.totalCustomers),
      w: smallW,
      bg: [241, 245, 249] as [number, number, number],
      border: [203, 213, 225] as [number, number, number],
      valColor: [15, 23, 42] as [number, number, number],
    },
    {
      label: 'Belum Bayar',
      value: String(params.unpaidCustomersCount),
      w: smallW,
      bg: [255, 241, 242] as [number, number, number],
      border: [254, 205, 211] as [number, number, number],
      valColor: [190, 18, 60] as [number, number, number],
    },
    {
      label: 'Sudah Bayar',
      value: String(params.paidCustomersCount),
      w: smallW,
      bg: [236, 253, 245] as [number, number, number],
      border: [167, 243, 208] as [number, number, number],
      valColor: [4, 120, 87] as [number, number, number],
    },
    {
      label: 'Rincian Fee Dibayarkan',
      value: `${params.paidCustomersCount} x ${formatRp(params.feePerCustomer)} = ${formatRp(params.totalFee)}`,
      w: wideW,
      bg: [255, 251, 235] as [number, number, number],
      border: [253, 230, 138] as [number, number, number],
      valColor: [146, 64, 14] as [number, number, number],
    },
  ];

  let bx = marginX;
  for (const box of boxes) {
    doc.setFillColor(...box.bg);
    doc.setDrawColor(...box.border);
    doc.roundedRect(bx, y, box.w, 15.5, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text(box.label, bx + 3, y + 5.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...box.valColor);
    doc.text(box.value, bx + 3, y + 11.8);
    bx += box.w + boxGap;
  }

  y += 20;

  // Sort paid first then unpaid, alphabetical inside
  const sorted = [...params.customers].sort((a, b) => {
    if (Boolean(a.is_paid) !== Boolean(b.is_paid)) return a.is_paid ? -1 : 1;
    return String(a.name || '').localeCompare(String(b.name || ''), 'id');
  });

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 20 },
    head: [['No', 'Nama Pelanggan', 'Status', 'Keterangan']],
    body: sorted.map((c, idx) => [
      String(idx + 1),
      c.name,
      c.is_paid ? 'Sudah Bayar' : 'Belum Bayar',
      c.note || '',
    ]),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.8,
      cellPadding: { top: 2.5, right: 3, bottom: 2.5, left: 3 },
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.8,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      1: { cellWidth: 74, fontStyle: 'bold' },
      2: { halign: 'center', cellWidth: 34 },
      3: { cellWidth: 'auto' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const val = String(data.cell.raw || '');
        if (val === 'Sudah Bayar') {
          data.cell.styles.textColor = [4, 120, 87];
          data.cell.styles.fontStyle = 'bold';
        } else {
          data.cell.styles.textColor = [190, 18, 60];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });

  const finalY = (doc as any).lastAutoTable?.finalY || y + 30;
  const pageHeight = doc.internal.pageSize.getHeight();
  let sigY = finalY + 10;
  if (sigY + 28 > pageHeight - 16) {
    doc.addPage();
    sigY = 24;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Disiapkan oleh,', marginX + 12, sigY);
  doc.text('Diterima oleh (Ketua Kadokan),', pageWidth - marginX - 58, sigY);

  doc.setDrawColor(148, 163, 184);
  doc.line(marginX + 6, sigY + 19, marginX + 54, sigY + 19);
  doc.line(pageWidth - marginX - 58, sigY + 19, pageWidth - marginX - 6, sigY + 19);

  doc.setFontSize(8);
  doc.text(companyName, marginX + 30, sigY + 23.5, { align: 'center' });
  doc.text(params.kadokanName, pageWidth - marginX - 32, sigY + 23.5, { align: 'center' });

  addPageFooters(doc, `PEMBAYARAN FEE KOMPENSASI — ${params.kadokanName} (${params.periodLabel})`);

  const slug = String(params.kadokanName || 'kompensasi').toLowerCase().replace(/[^a-z0-9]+/gi, '-');
  doc.save(`pembayaran-fee-kompensasi-${slug}-${params.periodSlug}.pdf`);
}

export async function exportInternalFeeRecapPdf(params: KadokanInternalPdfParams) {
  const { JsPDF, autoTable } = await loadPdfLibs();
  const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  const companyName = (params.companyName || 'Perwira Media ISP').trim();
  const companySub = [params.companyAddress, params.companyPhone].filter(Boolean).join(' · ');

  let y = drawReportHeader(
    doc,
    'REKAP INTERNAL PEMBAYARAN FEE KOMPENSASI',
    `${params.kadokanName} · Periode: ${params.periodLabel}`,
    companyName,
    companySub,
  );

  const summaryRows: Array<[string, string, string, string]> = [
    [
      'Total Pelanggan',
      `${params.totalCustomers} (${params.paidCustomersCount} Lunas / ${params.unpaidCustomersCount} Belum)`,
      'Nominal Tagihan Bruto',
      formatRp(params.totalBilled),
    ],
    [
      'Sudah Dibayar Pelanggan',
      formatRp(params.totalPaid),
      'Belum Dibayar Pelanggan',
      formatRp(params.totalUnpaid),
    ],
    [
      `Potongan Fee (${params.paidCustomersCount} × ${formatRp(params.feePerCustomer)})`,
      formatRp(params.totalFee),
      'Admin Transfer Tercatat',
      formatRp(params.paidAdminFeeAmount),
    ],
    [
      'Fee Sudah Dicatat/Dibayar',
      formatRp(params.paidFeeAmount),
      'Netto Internal (Setelah Fee)',
      formatRp(params.netRevenue),
    ],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    body: [
      ...summaryRows,
      ...(params.recipientBankInfo?.trim()
        ? [
            [
              { content: 'Nama & Rekening', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
              { content: params.recipientBankInfo.trim(), colSpan: 3 },
            ] as any,
          ]
        : []),
      ...(params.feeSentDate?.trim()
        ? [
            [
              { content: 'Tgl. Pengiriman Fee', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
              { content: formatDateID(params.feeSentDate.trim()), colSpan: 3 },
            ] as any,
          ]
        : []),
      ...(params.recapNote.trim()
        ? [
            [
              { content: 'Keterangan', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
              { content: params.recapNote.trim(), colSpan: 3 },
            ] as any,
          ]
        : []),
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      cellPadding: 2.2,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      textColor: [15, 23, 42],
    },
    columnStyles: {
      0: { cellWidth: 48, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [51, 65, 85] },
      1: { cellWidth: contentWidth / 2 - 48 },
      2: { cellWidth: 46, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [51, 65, 85] },
      3: { cellWidth: contentWidth / 2 - 46, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = ((doc as any).lastAutoTable?.finalY || y + 30) + 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Rincian Pelanggan & Potongan Fee', marginX, y);

  autoTable(doc, {
    startY: y + 2.5,
    margin: { left: marginX, right: marginX, bottom: 18 },
    head: [['No', 'Nama Pelanggan', 'Status', 'Tagihan', 'Terbayar', 'Fee', 'Netto', 'Keterangan']],
    body: params.customers.map((c, idx) => {
      const feeDed = c.is_paid ? params.feePerCustomer : 0;
      const paidAmt = Number(c.total_paid || 0);
      return [
        String(idx + 1),
        c.name,
        c.is_paid ? 'Sudah Bayar' : 'Belum Bayar',
        formatRp(c.total_billed || 0),
        formatRp(paidAmt),
        feeDed > 0 ? `-${formatRp(feeDed)}` : '-',
        formatRp(paidAmt - feeDed),
        c.note || '',
      ];
    }),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: 2,
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      1: { cellWidth: 40, fontStyle: 'bold' },
      2: { halign: 'center', cellWidth: 21 },
      3: { halign: 'right', cellWidth: 21 },
      4: { halign: 'right', cellWidth: 21 },
      5: { halign: 'right', cellWidth: 18 },
      6: { halign: 'right', cellWidth: 21, fontStyle: 'bold' },
      7: { cellWidth: 'auto' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const val = String(data.cell.raw || '');
        data.cell.styles.textColor = val === 'Sudah Bayar' ? [4, 120, 87] : [190, 18, 60];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  if (params.payouts.length > 0) {
    let py = ((doc as any).lastAutoTable?.finalY || 120) + 7;
    if (py > doc.internal.pageSize.getHeight() - 45) {
      doc.addPage();
      py = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Riwayat Pencatatan Fee & Admin Transfer (Pengeluaran & Jurnal)', marginX, py);

    autoTable(doc, {
      startY: py + 2.5,
      margin: { left: marginX, right: marginX, bottom: 18 },
      head: [['Tanggal', 'No. Pengeluaran', 'Kas/Bank', 'Fee', 'Admin Tf', 'Total Keluar', 'Penerima', 'Status']],
      body: params.payouts.map((p) => {
        const feeVal = Number(p.total_fee_amount || 0);
        const admVal = Number(p.admin_fee || 0);
        return [
          formatDateID(p.payment_date),
          `${p.expense_number}\n(${p.journal_number})`,
          `${p.source_coa_code} ${p.source_coa_name}`,
          formatRp(feeVal),
          formatRp(admVal),
          formatRp(feeVal + admVal),
          p.recipient_name || '-',
          p.expense_status,
        ];
      }),
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        cellPadding: 2,
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [51, 65, 85],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right', fontStyle: 'bold' },
      },
    });
  }

  addPageFooters(doc, `REKAP INTERNAL FEE KOMPENSASI — ${params.kadokanName} (${params.periodLabel})`);
  const slug = String(params.kadokanName || 'kompensasi').toLowerCase().replace(/[^a-z0-9]+/gi, '-');
  doc.save(`rekap-internal-fee-kompensasi-${slug}-${params.periodSlug}.pdf`);
}
