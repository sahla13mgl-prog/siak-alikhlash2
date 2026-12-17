import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { IncomeTransaction, SchoolProfile } from '../types';
import {
  formatRupiah,
  formatTanggalIndonesia,
  getAcademicStartYear,
  type CategoryInstallmentMatrixData,
  type SppMonthColumn,
  type SppMonthlyReportData,
  type StudentAllArrearsRow,
} from './finance';

export interface FormalReportPdfParams {
  school: SchoolProfile;
  title: string;
  periodLabel: string;
  columns: string[];
  rows: string[][];
  summary: {
    openingBalance: number;
    totalIncome: number;
    totalExpense: number;
    netAdjustment: number;
    endingBalance: number;
  };
  fileName: string;
}

export function exportFormalReportPdf(params: FormalReportPdfParams): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let cursorY = 14;

  // Kop Surat Header
  if (params.school.letterheadUrl && params.school.letterheadUrl.startsWith('data:image')) {
    try {
      doc.addImage(params.school.letterheadUrl, 'PNG', 14, 10, pageWidth - 28, 26);
      cursorY = 40;
    } catch {
      cursorY = 14;
    }
  }

  if (cursorY === 14) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(4, 120, 87);
    doc.text(params.school.name.toUpperCase(), pageWidth / 2, cursorY, { align: 'center' });
    cursorY += 5.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `NPSN: ${params.school.npsn} · ${params.school.address}, ${params.school.village}, Kec. ${params.school.district}`,
      pageWidth / 2,
      cursorY,
      { align: 'center' }
    );
    cursorY += 4.5;
    doc.text(
      `${params.school.city}, ${params.school.province} ${params.school.postalCode} · Telp: ${params.school.phone} · Email: ${params.school.email}`,
      pageWidth / 2,
      cursorY,
      { align: 'center' }
    );
    cursorY += 3;

    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(0.7);
    doc.line(14, cursorY, pageWidth - 14, cursorY);
    doc.setLineWidth(0.2);
    doc.line(14, cursorY + 1.2, pageWidth - 14, cursorY + 1.2);
    cursorY += 8;
  }

  // Title & Period
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(params.title.toUpperCase(), pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Periode: ${params.periodLabel}`, pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 7;

  // Summary Box
  autoTable(doc, {
    startY: cursorY,
    head: [['Saldo Awal', 'Total Pemasukan', 'Total Pengeluaran', 'Penyesuaian Bersih', 'Saldo Akhir']],
    body: [
      [
        formatRupiah(params.summary.openingBalance),
        formatRupiah(params.summary.totalIncome),
        formatRupiah(params.summary.totalExpense),
        formatRupiah(params.summary.netAdjustment),
        formatRupiah(params.summary.endingBalance),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [5, 150, 105], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 9, fontStyle: 'bold', halign: 'right' },
    margin: { left: 14, right: 14 },
  });

  const afterSummaryY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;

  // Transaction Table
  autoTable(doc, {
    startY: afterSummaryY,
    head: [params.columns],
    body: params.rows.length > 0 ? params.rows : [['Tidak ada transaksi pada periode ini']],
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    margin: { left: 14, right: 14 },
  });

  const finalTableY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  let signY = finalTableY + 12;
  if (signY > 250) {
    doc.addPage();
    signY = 20;
  }

  const todayId = formatTanggalIndonesia(new Date());
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`${params.school.city}, ${todayId}`, pageWidth - 14, signY, { align: 'right' });
  signY += 6;

  doc.text('Mengetahui,', 20, signY);
  doc.text('Dibuat Oleh,', pageWidth - 65, signY);
  signY += 4.5;
  doc.text('Kepala Sekolah', 20, signY);
  doc.text('Bendahara Sekolah', pageWidth - 65, signY);
  signY += 20;

  doc.setFont('helvetica', 'bold');
  doc.text(params.school.principalName, 20, signY);
  doc.text(params.school.treasurerName, pageWidth - 65, signY);

  doc.save(params.fileName);
}

function resolveReceiptGroup(
  tx: IncomeTransaction,
  relatedTransactions?: IncomeTransaction[]
): IncomeTransaction[] {
  if (!relatedTransactions || relatedTransactions.length <= 1 || tx.status === 'Dibatalkan') {
    return [tx];
  }
  const sameReceipt = relatedTransactions.filter(
    (item) => item.receiptNumber === tx.receiptNumber && item.status !== 'Dibatalkan'
  );
  if (sameReceipt.length <= 1) return [tx];
  return [...sameReceipt].sort((a, b) => a.txNumber.localeCompare(b.txNumber));
}

export function exportReceiptPdf(
  tx: IncomeTransaction,
  school: SchoolProfile,
  relatedTransactions?: IncomeTransaction[]
): void {
  const group = resolveReceiptGroup(tx, relatedTransactions);
  const isBatch = group.length > 1;
  const totalPaid = group.reduce((s, t) => s + t.paidAmount, 0);
  const totalRemaining = group.reduce((s, t) => s + t.remainingAfter, 0);
  const statusLabel = isBatch
    ? group.every((t) => t.status === 'Lunas')
      ? 'Lunas'
      : 'Sebagian/Gabungan'
    : tx.status;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a5' });
  const w = doc.internal.pageSize.getWidth();

  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(0.8);
  doc.rect(8, 8, w - 16, 132);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(4, 120, 87);
  doc.text(school.name.toUpperCase(), 14, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${school.address}, ${school.city} · Telp: ${school.phone}`, 14, 23);

  doc.setDrawColor(203, 213, 225);
  doc.line(14, 27, w - 14, 27);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('KUITANSI PEMBAYARAN RESMI', w / 2, 35, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const itemLabel = isBatch
    ? `${group.length} item (${group.map((i) => `${i.category} ${i.period}`).join(', ')})`
    : `${tx.category} (${tx.period})`;
  const rows: [string, string][] = [
    ['Nomor Kuitansi', tx.receiptNumber],
    [
      'Nomor Transaksi',
      isBatch ? `${group[0].txNumber} s.d. ${group[group.length - 1].txNumber}` : tx.txNumber,
    ],
    ['Tanggal Bayar', formatTanggalIndonesia(tx.txDate)],
    ['Nama Siswa', tx.studentName || 'Umum / Donatur'],
    ['NISN / Kelas', tx.nisn ? `${tx.nisn} · Kelas ${tx.className || '-'}` : '-'],
    ['Rincian Pembayaran', itemLabel],
    ['Nominal Dibayar', formatRupiah(totalPaid)],
    ['Sisa Tagihan', formatRupiah(totalRemaining)],
    ['Metode & Status', `${tx.paymentMethod} · ${statusLabel}`],
    ['Keterangan', tx.notes || '-'],
  ];

  autoTable(doc, {
    startY: 40,
    body: rows,
    theme: 'plain',
    styles: { fontSize: isBatch ? 8 : 9, cellPadding: isBatch ? 1.4 : 1.8 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 42, textColor: [71, 85, 105] },
      1: { textColor: [15, 23, 42] },
    },
    margin: { left: 14, right: 14 },
  });

  const endY = Math.min(115, (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6);
  doc.setFontSize(9);
  doc.text(`${school.city}, ${formatTanggalIndonesia(tx.txDate)}`, w - 16, endY, { align: 'right' });
  doc.text('Petugas Penerima,', w - 16, endY + 5, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.text(tx.officerName, w - 16, endY + 16, { align: 'right' });

  doc.save(`Kuitansi_${tx.receiptNumber}.pdf`);
}

export function exportThermal58mmReceiptPdf(
  tx: IncomeTransaction,
  school: SchoolProfile,
  relatedTransactions?: IncomeTransaction[]
): void {
  const lines = formatThermal58mmPdfLines(tx, school, relatedTransactions);
  const lineHeight = 3.8;
  const topMargin = 5;
  const bottomMargin = 6;
  const contentHeight = lines.reduce((sum, item) => sum + (item.large ? 5.2 : lineHeight), 0);
  const pageHeight = Math.max(85, Math.ceil(topMargin + contentHeight + bottomMargin));

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [58, pageHeight],
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  let y = topMargin + 2;

  for (const item of lines) {
    doc.setFont('courier', item.bold ? 'bold' : 'normal');
    doc.setFontSize(item.large ? 9.5 : 7.5);
    doc.setTextColor(0, 0, 0);

    if (item.align === 'center') {
      doc.text(item.text, pageWidth / 2, y, { align: 'center' });
    } else {
      doc.text(item.text, 3, y);
    }
    y += item.large ? 5.2 : lineHeight;
  }

  doc.save(`Struk_58mm_${tx.receiptNumber}.pdf`);
}

function formatThermal58mmPdfLines(
  tx: IncomeTransaction,
  school: SchoolProfile,
  relatedTransactions?: IncomeTransaction[]
): Array<{ text: string; bold?: boolean; large?: boolean; align?: 'left' | 'center' }> {
  const group = resolveReceiptGroup(tx, relatedTransactions);
  const isBatch = group.length > 1;
  const totalPaid = group.reduce((s, t) => s + t.paidAmount, 0);
  const totalRemaining = group.reduce((s, t) => s + t.remainingAfter, 0);
  const statusLabel = isBatch
    ? group.every((t) => t.status === 'Lunas')
      ? 'Lunas'
      : 'Sebagian/Gabungan'
    : tx.status;

  const padWidth = 31;
  const sepDouble = '='.repeat(padWidth);
  const sepSingle = '-'.repeat(padWidth);
  const out: Array<{ text: string; bold?: boolean; large?: boolean; align?: 'left' | 'center' }> =
    [];

  const pushWrapped = (text: string, opts?: { bold?: boolean; align?: 'left' | 'center' }) => {
    const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
    let cur = '';
    for (const w of words) {
      if (!w) continue;
      const next = cur ? `${cur} ${w}` : w;
      if (next.length <= padWidth) {
        cur = next;
      } else {
        if (cur) out.push({ text: cur, ...opts });
        cur = w.slice(0, padWidth);
      }
    }
    if (cur) out.push({ text: cur, ...opts });
  };

  const pushKv = (label: string, value: string, opts?: { bold?: boolean; large?: boolean }) => {
    const cleanVal = String(value || '-').trim();
    const maxChars = opts?.large ? 25 : padWidth;
    if (label.length + cleanVal.length + 1 <= maxChars) {
      const gap = Math.max(1, maxChars - label.length - cleanVal.length);
      out.push({ text: `${label}${' '.repeat(gap)}${cleanVal}`, ...opts });
      return;
    }
    out.push({ text: `${label}:`, ...opts });
    pushWrapped(`  ${cleanVal}`, { bold: opts?.bold });
  };

  pushWrapped((school.name || 'SIAK AL IKHLASH').toUpperCase(), { bold: true, align: 'center' });
  const addr = [school.address, school.city].filter(Boolean).join(', ');
  if (addr) pushWrapped(addr, { align: 'center' });
  if (school.phone) pushWrapped(`Telp: ${school.phone}`, { align: 'center' });

  out.push({ text: sepDouble, align: 'center' });
  out.push({ text: 'BUKTI PEMBAYARAN RESMI', bold: true, align: 'center' });
  out.push({ text: sepSingle, align: 'center' });

  pushKv('No. Kwt', tx.receiptNumber);
  pushKv('No. Trx', isBatch ? `${group[0].txNumber}..(${group.length})` : tx.txNumber);
  pushKv('Tanggal', formatTanggalIndonesia(tx.txDate));
  pushKv('Siswa', tx.studentName || 'Umum / Donatur');
  if (tx.nisn) {
    pushKv('NISN/Kls', `${tx.nisn}${tx.className ? ` / ${tx.className}` : ''}`);
  }
  out.push({ text: sepSingle, align: 'center' });
  if (isBatch) {
    pushKv('Pembayaran', `${group.length} item tagihan`);
    for (const item of group) {
      pushKv(`- ${item.category} ${item.period}`.slice(0, 18), formatRupiah(item.paidAmount));
    }
  } else {
    pushKv('Jenis', tx.category);
    pushKv('Periode', tx.period);
  }
  pushKv('Metode', tx.paymentMethod);
  pushKv('Status', statusLabel);
  out.push({ text: sepSingle, align: 'center' });
  pushKv('BAYAR', formatRupiah(totalPaid), { bold: true, large: true });
  pushKv('Sisa', formatRupiah(totalRemaining), { bold: true });
  if (tx.notes) {
    out.push({ text: sepSingle, align: 'center' });
    pushWrapped(`Ket: ${tx.notes}`);
  }
  out.push({ text: sepSingle, align: 'center' });
  pushKv('Petugas', tx.officerName || 'Bendahara');
  out.push({ text: '' });
  out.push({ text: 'Terima kasih. Simpan struk', align: 'center' });
  out.push({ text: 'ini sbg bukti sah.', align: 'center' });
  out.push({ text: 'SIAK AL IKHLASH', bold: true, align: 'center' });

  return out;
}

export function exportRowsToExcel(
  sheetName: string,
  headers: string[],
  rows: (string | number)[][],
  fileName: string
): void {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export async function parseStudentsExcelFile(
  file: File
): Promise<Array<Record<string, string>>> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  return XLSX.utils.sheet_to_json<Record<string, string>>(ws, { defval: '' });
}

export function exportCategoryMatrixPdf(
  matrix: CategoryInstallmentMatrixData,
  school: SchoolProfile,
  periodLabel: string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let cursorY = 12;

  if (school.letterheadUrl && school.letterheadUrl.startsWith('data:image')) {
    try {
      doc.addImage(school.letterheadUrl, 'PNG', 12, 8, pageWidth - 24, 22);
      cursorY = 34;
    } catch {
      cursorY = 12;
    }
  }

  if (cursorY === 12) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(4, 120, 87);
    doc.text(school.name.toUpperCase(), pageWidth / 2, cursorY, { align: 'center' });
    cursorY += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `NPSN: ${school.npsn} · ${school.address}, ${school.city} · Telp: ${school.phone}`,
      pageWidth / 2,
      cursorY,
      { align: 'center' }
    );
    cursorY += 3;

    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(0.6);
    doc.line(12, cursorY, pageWidth - 12, cursorY);
    cursorY += 6;
  }

  const title = `LAPORAN REKAPITULASI ANGSURAN ${matrix.category.toUpperCase()}`;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(title, pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(periodLabel, pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 5;

  const headRow1: Array<{
    content: string;
    rowSpan?: number;
    colSpan?: number;
    styles?: Record<string, unknown>;
  }> = [
    { content: 'NO', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
    { content: 'NAMA SISWA', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
    {
      content: matrix.category.toUpperCase(),
      rowSpan: 2,
      styles: { halign: 'right', valign: 'middle' },
    },
  ];
  const headRow2: Array<{ content: string; styles?: Record<string, unknown> }> = [];

  for (let i = 0; i < matrix.slotCount; i++) {
    headRow1.push({
      content: `ANGS ${i + 1}`,
      colSpan: 2,
      styles: { halign: 'center', fillColor: i % 2 === 0 ? [6, 95, 70] : [4, 120, 87] },
    });
    headRow2.push({ content: 'TGL', styles: { halign: 'center' } });
    headRow2.push({ content: 'NOM', styles: { halign: 'right' } });
  }

  headRow1.push({
    content: 'KEKURANGAN',
    rowSpan: 2,
    styles: { halign: 'right', valign: 'middle', fillColor: [180, 83, 9] },
  });

  const bodyRows = matrix.rows.map((row) => {
    const cells: string[] = [
      String(row.index),
      `${row.student.fullName} (${row.student.className})`,
      row.totalBill > 0 ? formatRupiah(row.totalBill) : 'Rp -',
    ];
    for (let i = 0; i < matrix.slotCount; i++) {
      const slot = row.installments[i];
      cells.push(slot ? slot.dateLabel : '');
      cells.push(slot ? formatRupiah(slot.amount) : '');
    }
    cells.push(row.shortfall > 0 ? formatRupiah(row.shortfall) : 'Rp -');
    return cells;
  });

  const footRow: string[] = [
    '',
    'TOTAL KESELURUHAN',
    formatRupiah(matrix.totals.totalBill),
  ];
  for (let i = 0; i < matrix.slotCount; i++) {
    footRow.push('');
    const slotSum = matrix.totals.slotTotals[i] || 0;
    footRow.push(slotSum > 0 ? formatRupiah(slotSum) : 'Rp -');
  }
  footRow.push(
    matrix.totals.totalShortfall > 0 ? formatRupiah(matrix.totals.totalShortfall) : 'Rp -'
  );

  const compactFont = matrix.slotCount > 6 ? 6.5 : 7.5;
  const colStyles: Record<number, Record<string, unknown>> = {
    0: { halign: 'center', cellWidth: 9 },
    1: { halign: 'left', cellWidth: 44 },
    2: { halign: 'right', fontStyle: 'bold' },
  };
  for (let i = 0; i < matrix.slotCount; i++) {
    const baseIdx = 3 + i * 2;
    colStyles[baseIdx] = { halign: 'center', textColor: [71, 85, 105] };
    colStyles[baseIdx + 1] = { halign: 'right' };
  }
  colStyles[3 + matrix.slotCount * 2] = { halign: 'right', fontStyle: 'bold' };

  autoTable(doc, {
    startY: cursorY,
    head: [headRow1 as never, headRow2 as never],
    body: bodyRows.length > 0 ? bodyRows : [['-', 'Belum ada data siswa', ...Array(matrix.slotCount * 2 + 1).fill('')]],
    foot: bodyRows.length > 0 ? [footRow] : undefined,
    theme: 'grid',
    headStyles: {
      fillColor: [6, 78, 59],
      textColor: 255,
      fontSize: compactFont,
      cellPadding: 1.5,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    bodyStyles: {
      fontSize: compactFont,
      cellPadding: 1.4,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    alternateRowStyles: {
      fillColor: [254, 252, 232],
    },
    footStyles: {
      fillColor: [236, 253, 245],
      textColor: [6, 78, 59],
      fontStyle: 'bold',
      fontSize: compactFont,
      cellPadding: 1.8,
      halign: 'right',
    },
    columnStyles: colStyles,
    margin: { left: 10, right: 10 },
  });

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  let signY = finalY + 10;
  if (signY > 175) {
    doc.addPage();
    signY = 20;
  }

  const todayId = formatTanggalIndonesia(new Date());
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${school.city}, ${todayId}`, pageWidth - 12, signY, { align: 'right' });
  signY += 5;

  doc.text('Mengetahui,', 18, signY);
  doc.text('Dibuat Oleh,', pageWidth - 65, signY);
  signY += 4;
  doc.text('Kepala Sekolah', 18, signY);
  doc.text('Bendahara Sekolah', pageWidth - 65, signY);
  signY += 16;

  doc.setFont('helvetica', 'bold');
  doc.text(school.principalName, 18, signY);
  doc.text(school.treasurerName, pageWidth - 65, signY);

  const safeName = `Laporan_${matrix.category.replace(/\s+/g, '_')}_Al_Ikhlash.pdf`;
  doc.save(safeName);
}

export function exportCategoryMatrixExcel(
  matrix: CategoryInstallmentMatrixData,
  school: SchoolProfile,
  periodLabel: string
): void {
  const totalCols = 3 + matrix.slotCount * 2 + 1;
  const aoa: Array<Array<string | number>> = [];

  aoa.push([school.name.toUpperCase()]);
  aoa.push([`LAPORAN REKAPITULASI ANGSURAN ${matrix.category.toUpperCase()} — ${periodLabel}`]);
  aoa.push([]);

  const header1: string[] = ['NO', 'NAMA SISWA', matrix.category.toUpperCase()];
  const header2: string[] = ['', '', ''];
  const merges: XLSX.Range[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: totalCols - 1 } },
    { s: { r: 3, c: 0 }, e: { r: 4, c: 0 } },
    { s: { r: 3, c: 1 }, e: { r: 4, c: 1 } },
    { s: { r: 3, c: 2 }, e: { r: 4, c: 2 } },
  ];

  for (let i = 0; i < matrix.slotCount; i++) {
    const startCol = 3 + i * 2;
    header1.push(`ANGS ${i + 1}`, '');
    header2.push('TGL', 'NOM');
    merges.push({ s: { r: 3, c: startCol }, e: { r: 3, c: startCol + 1 } });
  }

  const lastCol = totalCols - 1;
  header1.push('KEKURANGAN');
  header2.push('');
  merges.push({ s: { r: 3, c: lastCol }, e: { r: 4, c: lastCol } });

  aoa.push(header1, header2);

  for (const row of matrix.rows) {
    const line: Array<string | number> = [
      row.index,
      `${row.student.fullName} (${row.student.className})`,
      row.totalBill,
    ];
    for (let i = 0; i < matrix.slotCount; i++) {
      const slot = row.installments[i];
      line.push(slot ? slot.dateLabel : '');
      line.push(slot ? slot.amount : '');
    }
    line.push(row.shortfall);
    aoa.push(line);
  }

  const totalLine: Array<string | number> = [
    '',
    'TOTAL',
    matrix.totals.totalBill,
  ];
  for (let i = 0; i < matrix.slotCount; i++) {
    totalLine.push('');
    totalLine.push(matrix.totals.slotTotals[i] || 0);
  }
  totalLine.push(matrix.totals.totalShortfall);
  aoa.push(totalLine);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 6 },
    { wch: 30 },
    { wch: 15 },
    ...Array.from({ length: matrix.slotCount }, () => [{ wch: 12 }, { wch: 14 }]).flat(),
    { wch: 16 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, `Laporan ${matrix.category}`.slice(0, 31));
  XLSX.writeFile(wb, `Laporan_${matrix.category.replace(/\s+/g, '_')}_Al_Ikhlash.xlsx`);
}

export function triggerMatrixReportPrint(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const styleId = 'siak-dynamic-matrix-print-style';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }

  styleEl.textContent = `@page { size: A4 landscape; margin: 8mm; }`;
  document.body.setAttribute('data-print-mode', 'report-matrix');

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.body.removeAttribute('data-print-mode');
    if (styleEl && styleEl.parentNode) {
      styleEl.parentNode.removeChild(styleEl);
    }
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);
  window.setTimeout(cleanup, 1500);
  window.print();
}

export function exportSppMonthlyPdf(
  report: SppMonthlyReportData,
  school: SchoolProfile,
  periodLabel: string,
  semesterMode: 'both' | 'ganjil' | 'genap' = 'both'
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let cursorY = 11;

  if (school.letterheadUrl && school.letterheadUrl.startsWith('data:image')) {
    try {
      doc.addImage(school.letterheadUrl, 'PNG', 10, 7, pageWidth - 20, 20);
      cursorY = 30;
    } catch {
      cursorY = 11;
    }
  }

  if (cursorY === 11) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(4, 120, 87);
    doc.text(school.name.toUpperCase(), pageWidth / 2, cursorY, { align: 'center' });
    cursorY += 4.2;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `NPSN: ${school.npsn} · ${school.address}, ${school.city} · Telp: ${school.phone}`,
      pageWidth / 2,
      cursorY,
      { align: 'center' }
    );
    cursorY += 2.8;

    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(0.5);
    doc.line(10, cursorY, pageWidth - 10, cursorY);
    cursorY += 5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`LAPORAN PEMBAYARAN SPP BULANAN & TUNGGAKAN (TA ${report.academicYear})`, pageWidth / 2, cursorY, {
    align: 'center',
  });
  cursorY += 4.2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(periodLabel, pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 4.5;

  const renderSemesterSection = (title: string, months: SppMonthColumn[]) => {
    if (cursorY > 165) {
      doc.addPage();
      cursorY = 12;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(6, 78, 59);
    doc.text(title, 10, cursorY);
    cursorY += 2;

    const headCells: Array<{ content: string; styles?: Record<string, unknown> }> = [
      { content: 'NO', styles: { halign: 'center' } },
      { content: 'NAMA SISWA', styles: { halign: 'left' } },
      ...report.priorYearColumns.map((col) => ({
        content: `KURANG\n${col.shortLabel}`,
        styles: { halign: 'right', fillColor: [185, 28, 28] },
      })),
      {
        content: `KURANG\n${report.academicYearShort}`,
        styles: { halign: 'right', fillColor: [180, 83, 9] },
      },
    ];

    for (const m of months) {
      headCells.push({ content: 'TGL', styles: { halign: 'center', fillColor: [6, 95, 70] } });
      headCells.push({
        content: m.shortLabel,
        styles: { halign: 'right', fillColor: [4, 120, 87] },
      });
    }

    const bodyRows = report.rows.map((row) => {
      const cells: string[] = [
        String(row.index),
        `${row.student.fullName} (${row.student.className})`,
        ...report.priorYearColumns.map((col) => {
          const val = row.priorArrearsByYear[col.academicYear] || 0;
          return val > 0 ? formatRupiah(val) : '';
        }),
        row.currentYearShortfall > 0 ? formatRupiah(row.currentYearShortfall) : '',
      ];
      for (const m of months) {
        const cell = row.months[m.yearMonth];
        if (!cell) {
          cells.push('', '');
        } else if (cell.isDonation) {
          cells.push('', 'Donasi');
        } else {
          cells.push(cell.dateLabel, formatRupiah(cell.amount));
        }
      }
      return cells;
    });

    const footRow: string[] = [
      '',
      'TOTAL',
      ...report.priorYearColumns.map((col) => {
        const val = report.totals.priorArrearsByYear[col.academicYear] || 0;
        return val > 0 ? formatRupiah(val) : 'Rp -';
      }),
      report.totals.currentYearShortfall > 0 ? formatRupiah(report.totals.currentYearShortfall) : 'Rp -',
    ];
    for (const m of months) {
      const sum = report.totals.byMonth[m.yearMonth] || 0;
      footRow.push('', sum > 0 ? formatRupiah(sum) : 'Rp -');
    }

    const priorCount = report.priorYearColumns.length;
    const colStyles: Record<number, Record<string, unknown>> = {
      0: { halign: 'center', cellWidth: 7 },
      1: { halign: 'left', cellWidth: 34 },
    };
    for (let i = 0; i < priorCount; i++) {
      colStyles[2 + i] = { halign: 'right', fontStyle: 'bold', textColor: [185, 28, 28] };
    }
    colStyles[2 + priorCount] = { halign: 'right', fontStyle: 'bold', textColor: [180, 83, 9] };
    const monthStart = 3 + priorCount;
    for (let i = 0; i < months.length; i++) {
      colStyles[monthStart + i * 2] = { halign: 'center', textColor: [71, 85, 105] };
      colStyles[monthStart + i * 2 + 1] = { halign: 'right' };
    }

    autoTable(doc, {
      startY: cursorY,
      head: [headCells as never],
      body:
        bodyRows.length > 0
          ? bodyRows
          : [['-', 'Belum ada data siswa', ...Array(priorCount + 1 + months.length * 2).fill('')]],
      foot: bodyRows.length > 0 ? [footRow] : undefined,
      theme: 'grid',
      headStyles: {
        fillColor: [6, 78, 59],
        textColor: 255,
        fontSize: 6.4,
        cellPadding: 1.2,
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      bodyStyles: {
        fontSize: 6.3,
        cellPadding: 1.1,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      alternateRowStyles: {
        fillColor: [254, 252, 232],
      },
      footStyles: {
        fillColor: [236, 253, 245],
        textColor: [6, 78, 59],
        fontStyle: 'bold',
        fontSize: 6.4,
        cellPadding: 1.3,
        halign: 'right',
      },
      columnStyles: colStyles,
      margin: { left: 8, right: 8 },
    });

    cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  };

  const startYear = report.ganjilMonths[0]?.year || 2026;
  const endYear = report.genapMonths[0]?.year || startYear + 1;

  if (semesterMode === 'both' || semesterMode === 'ganjil') {
    renderSemesterSection(`SEMESTER GANJIL (JULI – DESEMBER ${startYear})`, report.ganjilMonths);
  }
  if (semesterMode === 'both' || semesterMode === 'genap') {
    renderSemesterSection(`SEMESTER GENAP (JANUARI – JUNI ${endYear})`, report.genapMonths);
  }

  let signY = cursorY + 4;
  if (signY > 175) {
    doc.addPage();
    signY = 20;
  }

  const todayId = formatTanggalIndonesia(new Date());
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${school.city}, ${todayId}`, pageWidth - 10, signY, { align: 'right' });
  signY += 4.5;

  doc.text('Mengetahui,', 14, signY);
  doc.text('Dibuat Oleh,', pageWidth - 62, signY);
  signY += 4;
  doc.text('Kepala Sekolah', 14, signY);
  doc.text('Bendahara Sekolah', pageWidth - 62, signY);
  signY += 15;

  doc.setFont('helvetica', 'bold');
  doc.text(school.principalName, 14, signY);
  doc.text(school.treasurerName, pageWidth - 62, signY);

  doc.save(`Laporan_SPP_Bulanan_TA_${report.academicYear.replace('/', '-')}_Al_Ikhlash.pdf`);
}

export function exportSppMonthlyExcel(
  report: SppMonthlyReportData,
  school: SchoolProfile,
  periodLabel: string,
  semesterMode: 'both' | 'ganjil' | 'genap' = 'both'
): void {
  const totalCols = 2 + report.priorYearColumns.length + 1 + 6 * 2;
  const aoa: Array<Array<string | number>> = [];
  const merges: XLSX.Range[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: totalCols - 1 } },
  ];

  aoa.push([school.name.toUpperCase()]);
  aoa.push([`LAPORAN PEMBAYARAN SPP BULANAN & TUNGGAKAN — ${periodLabel}`]);
  aoa.push([]);

  const appendSemesterBlock = (label: string, months: SppMonthColumn[]) => {
    const labelRowIdx = aoa.length;
    aoa.push([label]);
    merges.push({ s: { r: labelRowIdx, c: 0 }, e: { r: labelRowIdx, c: totalCols - 1 } });

    const header: string[] = [
      'NO',
      'NAMA',
      ...report.priorYearColumns.map((col) => `KURANG ${col.shortLabel}`),
      `KURANG ${report.academicYearShort}`,
    ];
    for (const m of months) {
      header.push('TGL', m.shortLabel);
    }
    aoa.push(header);

    for (const row of report.rows) {
      const line: Array<string | number> = [
        row.index,
        `${row.student.fullName} (${row.student.className})`,
        ...report.priorYearColumns.map((col) => {
          const val = row.priorArrearsByYear[col.academicYear] || 0;
          return val > 0 ? val : '';
        }),
        row.currentYearShortfall > 0 ? row.currentYearShortfall : '',
      ];
      for (const m of months) {
        const cell = row.months[m.yearMonth];
        if (!cell) {
          line.push('', '');
        } else if (cell.isDonation) {
          line.push('', 'Donasi');
        } else {
          line.push(cell.dateLabel, cell.amount);
        }
      }
      aoa.push(line);
    }

    const totalLine: Array<string | number> = [
      '',
      'TOTAL',
      ...report.priorYearColumns.map((col) => report.totals.priorArrearsByYear[col.academicYear] || 0),
      report.totals.currentYearShortfall,
    ];
    for (const m of months) {
      totalLine.push('', report.totals.byMonth[m.yearMonth] || 0);
    }
    aoa.push(totalLine);
  };

  const startYear = report.ganjilMonths[0]?.year || 2026;
  const endYear = report.genapMonths[0]?.year || startYear + 1;

  if (semesterMode === 'both' || semesterMode === 'ganjil') {
    appendSemesterBlock(`SEMESTER GANJIL (JULI – DESEMBER ${startYear})`, report.ganjilMonths);
  }
  if (semesterMode === 'both') {
    aoa.push([]);
  }
  if (semesterMode === 'both' || semesterMode === 'genap') {
    appendSemesterBlock(`SEMESTER GENAP (JANUARI – JUNI ${endYear})`, report.genapMonths);
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 5 },
    { wch: 28 },
    ...report.priorYearColumns.map(() => ({ wch: 15 })),
    { wch: 15 },
    ...Array.from({ length: 6 }, () => [{ wch: 12 }, { wch: 13 }]).flat(),
  ];

  XLSX.utils.book_append_sheet(wb, ws, `SPP ${report.academicYearShort.replace('/', '-')}`.slice(0, 31));
  XLSX.writeFile(wb, `Laporan_SPP_Bulanan_TA_${report.academicYear.replace('/', '-')}_Al_Ikhlash.xlsx`);
}

export function exportStudentArrearsNoticePdf(params: {
  school: SchoolProfile;
  summary: StudentAllArrearsRow;
  includeUpcoming?: boolean;
}): void {
  const { school, summary, includeUpcoming = false } = params;
  const { student } = summary;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let cursorY = 14;

  if (school.letterheadUrl && school.letterheadUrl.startsWith('data:image')) {
    try {
      doc.addImage(school.letterheadUrl, 'PNG', 14, 10, pageWidth - 28, 26);
      cursorY = 40;
    } catch {
      cursorY = 14;
    }
  }

  if (cursorY === 14) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(4, 120, 87);
    doc.text(school.name.toUpperCase(), pageWidth / 2, cursorY, { align: 'center' });
    cursorY += 5.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `NPSN: ${school.npsn} · ${school.address}, ${school.village}, Kec. ${school.district}`,
      pageWidth / 2,
      cursorY,
      { align: 'center' }
    );
    cursorY += 4.5;
    doc.text(
      `${school.city}, ${school.province} ${school.postalCode} · Telp: ${school.phone} · Email: ${school.email}`,
      pageWidth / 2,
      cursorY,
      { align: 'center' }
    );
    cursorY += 3;

    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(0.7);
    doc.line(14, cursorY, pageWidth - 14, cursorY);
    doc.setLineWidth(0.2);
    doc.line(14, cursorY + 1.2, pageWidth - 14, cursorY + 1.2);
    cursorY += 8;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('SURAT PEMBERITAHUAN TUNGGAKAN BIAYA SEKOLAH', pageWidth / 2, cursorY, {
    align: 'center',
  });
  cursorY += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Tahun Pelajaran ${school.activeAcademicYear} · Dicetak ${formatTanggalIndonesia(new Date())}`,
    pageWidth / 2,
    cursorY,
    { align: 'center' }
  );
  cursorY += 8;

  // Student Biodata Card
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, cursorY, pageWidth - 28, 24, 2, 2, 'FD');

  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  const leftX = 18;
  const rightX = pageWidth / 2 + 4;

  doc.setFont('helvetica', 'bold');
  doc.text('Nama Siswa', leftX, cursorY + 6.5);
  doc.text('Kelas', leftX, cursorY + 13);
  doc.text('NIS / NISN', leftX, cursorY + 19.5);

  doc.setFont('helvetica', 'normal');
  doc.text(`: ${student.fullName}`, leftX + 24, cursorY + 6.5);
  doc.text(`: ${student.className}`, leftX + 24, cursorY + 13);
  doc.text(`: ${student.nis} / ${student.nisn}`, leftX + 24, cursorY + 19.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Orang Tua/Wali', rightX, cursorY + 6.5);
  doc.text('No. WhatsApp', rightX, cursorY + 13);
  doc.text('Status Tagihan', rightX, cursorY + 19.5);

  doc.setFont('helvetica', 'normal');
  doc.text(`: ${student.guardianName || '-'}`, rightX + 27, cursorY + 6.5);
  doc.text(`: ${student.parentWhatsapp || '-'}`, rightX + 27, cursorY + 13);
  doc.text(
    `: ${summary.dueArrearsInvoices.length} jatuh tempo${
      summary.upcomingInvoices.length > 0 ? ` · ${summary.upcomingInvoices.length} mendatang` : ''
    }`,
    rightX + 27,
    cursorY + 19.5
  );
  cursorY += 29;

  // Summary KPI Box
  const kpiHead = includeUpcoming
    ? [['Tunggakan Tahun Lalu', 'Tunggakan Jatuh Tempo', 'Jadwal Mendatang', 'Total Tagihan']]
    : [['Tunggakan Tahun Lalu', 'Tunggakan Tahun Berjalan', 'Total Tunggakan Jatuh Tempo']];
  const currentYearDue = Math.max(0, summary.dueArrearsTotal - summary.previousYearArrearsTotal);
  const kpiBody = includeUpcoming
    ? [
        [
          formatRupiah(summary.previousYearArrearsTotal),
          formatRupiah(summary.dueArrearsTotal),
          formatRupiah(summary.upcomingTotal),
          formatRupiah(summary.grandTotalRemaining),
        ],
      ]
    : [
        [
          formatRupiah(summary.previousYearArrearsTotal),
          formatRupiah(currentYearDue),
          formatRupiah(summary.dueArrearsTotal),
        ],
      ];

  autoTable(doc, {
    startY: cursorY,
    head: kpiHead,
    body: kpiBody,
    theme: 'grid',
    headStyles: { fillColor: [6, 78, 59], textColor: 255, fontSize: 8.5, halign: 'center' },
    bodyStyles: { fontSize: 9.5, fontStyle: 'bold', halign: 'center', textColor: [15, 23, 42] },
    margin: { left: 14, right: 14 },
  });

  cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    "Assalamu'alaikum Wr. Wb. Berikut rincian kewajiban administrasi pendidikan yang belum diselesaikan:",
    14,
    cursorY
  );
  cursorY += 4.5;

  const targetList = includeUpcoming ? summary.allOpenInvoices : summary.dueArrearsInvoices;
  const activeStart = getAcademicStartYear(school.activeAcademicYear);
  const dueSet = new Set(summary.dueArrearsInvoices.map((i) => i.id));

  const bodyRows = targetList.map((inv, idx) => {
    const invStart = getAcademicStartYear(inv.academicYear);
    const isPrevYear = activeStart > 0 && invStart > 0 && invStart < activeStart;
    const isDue = dueSet.has(inv.id);
    const statusText = !isDue
      ? 'Jadwal Mendatang'
      : isPrevYear
      ? `Tunggakan TA ${inv.academicYear}`
      : inv.status;
    return [
      String(idx + 1),
      inv.category,
      inv.period,
      formatTanggalIndonesia(inv.dueDate),
      formatRupiah(inv.totalAmount),
      formatRupiah(inv.paidAmount),
      formatRupiah(inv.remainingAmount),
      statusText,
    ];
  });

  const totalBillTarget = targetList.reduce((s, i) => s + i.totalAmount, 0);
  const totalPaidTarget = targetList.reduce((s, i) => s + i.paidAmount, 0);
  const totalRemTarget = includeUpcoming ? summary.grandTotalRemaining : summary.dueArrearsTotal;

  autoTable(doc, {
    startY: cursorY,
    head: [['No', 'Kategori', 'Periode / Keterangan', 'Jatuh Tempo', 'Tagihan', 'Dibayar', 'Sisa', 'Status']],
    body: bodyRows.length > 0 ? bodyRows : [['-', 'Tidak ada tunggakan jatuh tempo', '', '', '', '', '', '']],
    foot:
      bodyRows.length > 0
        ? [
            [
              '',
              'TOTAL',
              `${targetList.length} tagihan`,
              '',
              formatRupiah(totalBillTarget),
              formatRupiah(totalPaidTarget),
              formatRupiah(totalRemTarget),
              '',
            ],
          ]
        : undefined,
    theme: 'striped',
    headStyles: { fillColor: [4, 120, 87], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [15, 23, 42] },
    footStyles: {
      fillColor: [236, 253, 245],
      textColor: [6, 78, 59],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  let noteY = finalY + 7;
  if (noteY > 235) {
    doc.addPage();
    noteY = 20;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  const closingNote = doc.splitTextToSize(
    'Mohon kiranya Bapak/Ibu Orang Tua/Wali dapat menyelesaikan administrasi tersebut melalui Bendahara Sekolah atau transfer ke rekening sekolah dengan menyertakan nama siswa. Apabila sudah melakukan pembayaran, mohon abaikan surat ini dan konfirmasi bukti setor kepada Bendahara.',
    pageWidth - 28
  );
  doc.text(closingNote, 14, noteY);

  let signY = noteY + closingNote.length * 4.5 + 8;
  if (signY > 250) {
    doc.addPage();
    signY = 22;
  }

  doc.setTextColor(15, 23, 42);
  doc.text(`${school.city}, ${formatTanggalIndonesia(new Date())}`, pageWidth - 14, signY, {
    align: 'right',
  });
  signY += 5.5;
  doc.text('Mengetahui,', 18, signY);
  doc.text('Bendahara Sekolah,', pageWidth - 65, signY);
  signY += 4.5;
  doc.text('Kepala Sekolah', 18, signY);
  signY += 18;
  doc.setFont('helvetica', 'bold');
  doc.text(school.principalName, 18, signY);
  doc.text(school.treasurerName, pageWidth - 65, signY);

  const safeStudent = student.fullName.replace(/[^a-zA-Z0-9]+/g, '_');
  doc.save(`Surat_Tagihan_${safeStudent}_${student.className}.pdf`);
}

function sumCategoryArrears(
  row: StudentAllArrearsRow,
  targetCategory: 'Daftar Ulang' | 'SPP' | 'OTHER',
  includeUpcoming: boolean
): number {
  let total = 0;
  for (const cat of row.categoryBreakdown) {
    const val = includeUpcoming ? cat.totalAmount : cat.dueAmount;
    if (targetCategory === 'OTHER') {
      if (cat.category !== 'Daftar Ulang' && cat.category !== 'SPP') {
        total += val;
      }
    } else if (cat.category === targetCategory) {
      total += val;
    }
  }
  return total;
}

export function exportAllArrearsRecapPdf(params: {
  school: SchoolProfile;
  rows: StudentAllArrearsRow[];
  periodLabel: string;
  includeUpcoming?: boolean;
}): void {
  const { school, rows, periodLabel, includeUpcoming = false } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let cursorY = 12;

  if (school.letterheadUrl && school.letterheadUrl.startsWith('data:image')) {
    try {
      doc.addImage(school.letterheadUrl, 'PNG', 12, 8, pageWidth - 24, 22);
      cursorY = 34;
    } catch {
      cursorY = 12;
    }
  }

  if (cursorY === 12) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(4, 120, 87);
    doc.text(school.name.toUpperCase(), pageWidth / 2, cursorY, { align: 'center' });
    cursorY += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `NPSN: ${school.npsn} · ${school.address}, ${school.city} · Telp: ${school.phone}`,
      pageWidth / 2,
      cursorY,
      { align: 'center' }
    );
    cursorY += 3;

    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(0.6);
    doc.line(12, cursorY, pageWidth - 12, cursorY);
    cursorY += 6;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('REKAPITULASI PENAGIHAN SELURUH TUNGGAKAN SISWA', pageWidth / 2, cursorY, {
    align: 'center',
  });
  cursorY += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(periodLabel, pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 5.5;

  const head = includeUpcoming
    ? [
        [
          'No',
          'Nama Siswa',
          'Kelas',
          'WA Wali',
          'Tunggakan Lalu',
          'Daftar Ulang',
          'SPP',
          'Lainnya',
          'Jatuh Tempo',
          'Mendatang',
          'Total Belum Lunas',
        ],
      ]
    : [
        [
          'No',
          'Nama Siswa',
          'Kelas',
          'WA Wali',
          'Tunggakan Lalu',
          'Daftar Ulang',
          'SPP',
          'Lainnya',
          'Total Tunggakan',
          'Status WA',
        ],
      ];

  let sumPrev = 0;
  let sumDu = 0;
  let sumSpp = 0;
  let sumOther = 0;
  let sumDue = 0;
  let sumUp = 0;
  let sumGrand = 0;

  const body = rows.map((row, idx) => {
    const du = sumCategoryArrears(row, 'Daftar Ulang', includeUpcoming);
    const spp = sumCategoryArrears(row, 'SPP', includeUpcoming);
    const other = sumCategoryArrears(row, 'OTHER', includeUpcoming);
    sumPrev += row.previousYearArrearsTotal;
    sumDu += du;
    sumSpp += spp;
    sumOther += other;
    sumDue += row.dueArrearsTotal;
    sumUp += row.upcomingTotal;
    sumGrand += row.grandTotalRemaining;

    if (includeUpcoming) {
      return [
        String(idx + 1),
        row.student.fullName,
        row.student.className,
        row.student.parentWhatsapp || '-',
        row.previousYearArrearsTotal > 0 ? formatRupiah(row.previousYearArrearsTotal) : '-',
        du > 0 ? formatRupiah(du) : '-',
        spp > 0 ? formatRupiah(spp) : '-',
        other > 0 ? formatRupiah(other) : '-',
        formatRupiah(row.dueArrearsTotal),
        row.upcomingTotal > 0 ? formatRupiah(row.upcomingTotal) : '-',
        formatRupiah(row.grandTotalRemaining),
      ];
    }
    return [
      String(idx + 1),
      row.student.fullName,
      row.student.className,
      row.student.parentWhatsapp || '-',
      row.previousYearArrearsTotal > 0 ? formatRupiah(row.previousYearArrearsTotal) : '-',
      du > 0 ? formatRupiah(du) : '-',
      spp > 0 ? formatRupiah(spp) : '-',
      other > 0 ? formatRupiah(other) : '-',
      formatRupiah(row.dueArrearsTotal),
      row.lastWaLog ? `${row.lastWaLog.messageType} (${formatTanggalIndonesia(row.lastWaLog.createdAt)})` : 'Belum ditagih',
    ];
  });

  const foot = includeUpcoming
    ? [
        [
          '',
          `TOTAL (${rows.length} siswa)`,
          '',
          '',
          formatRupiah(sumPrev),
          formatRupiah(sumDu),
          formatRupiah(sumSpp),
          formatRupiah(sumOther),
          formatRupiah(sumDue),
          formatRupiah(sumUp),
          formatRupiah(sumGrand),
        ],
      ]
    : [
        [
          '',
          `TOTAL (${rows.length} siswa)`,
          '',
          '',
          formatRupiah(sumPrev),
          formatRupiah(sumDu),
          formatRupiah(sumSpp),
          formatRupiah(sumOther),
          formatRupiah(sumDue),
          '',
        ],
      ];

  autoTable(doc, {
    startY: cursorY,
    head,
    body: body.length > 0 ? body : [['-', 'Tidak ada siswa menunggak', ...Array(head[0].length - 2).fill('')]],
    foot: body.length > 0 ? foot : undefined,
    theme: 'grid',
    headStyles: { fillColor: [6, 78, 59], textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5, textColor: [15, 23, 42] },
    footStyles: { fillColor: [236, 253, 245], textColor: [6, 78, 59], fontStyle: 'bold', fontSize: 7.5 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      2: { halign: 'center', cellWidth: 14 },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right', fontStyle: 'bold' },
      9: includeUpcoming ? { halign: 'right' } : { halign: 'left' },
      10: includeUpcoming ? { halign: 'right', fontStyle: 'bold' } : {},
    },
    margin: { left: 10, right: 10 },
  });

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  let signY = finalY + 10;
  if (signY > 175) {
    doc.addPage();
    signY = 20;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${school.city}, ${formatTanggalIndonesia(new Date())}`, pageWidth - 12, signY, {
    align: 'right',
  });
  signY += 5;
  doc.text('Mengetahui,', 18, signY);
  doc.text('Dibuat Oleh,', pageWidth - 65, signY);
  signY += 4;
  doc.text('Kepala Sekolah', 18, signY);
  doc.text('Bendahara Sekolah', pageWidth - 65, signY);
  signY += 16;
  doc.setFont('helvetica', 'bold');
  doc.text(school.principalName, 18, signY);
  doc.text(school.treasurerName, pageWidth - 65, signY);

  doc.save(`Rekap_Penagihan_Tunggakan_${school.activeAcademicYear.replace('/', '-')}.pdf`);
}

export function exportAllArrearsRecapExcel(params: {
  school: SchoolProfile;
  rows: StudentAllArrearsRow[];
  includeUpcoming?: boolean;
}): void {
  const { school, rows, includeUpcoming = false } = params;
  const headers = [
    'No',
    'Nama Siswa',
    'NISN',
    'Kelas',
    'Wali',
    'No. WhatsApp',
    'Tunggakan Tahun Lalu',
    'Daftar Ulang',
    'SPP',
    'Lainnya',
    'Tunggakan Jatuh Tempo',
    'Jadwal Mendatang',
    'Total Belum Lunas',
    'Penagihan WA Terakhir',
  ];

  const dataRows = rows.map((row, idx) => [
    idx + 1,
    row.student.fullName,
    row.student.nisn,
    row.student.className,
    row.student.guardianName,
    row.student.parentWhatsapp || '-',
    row.previousYearArrearsTotal,
    sumCategoryArrears(row, 'Daftar Ulang', includeUpcoming),
    sumCategoryArrears(row, 'SPP', includeUpcoming),
    sumCategoryArrears(row, 'OTHER', includeUpcoming),
    row.dueArrearsTotal,
    row.upcomingTotal,
    row.grandTotalRemaining,
    row.lastWaLog
      ? `${row.lastWaLog.messageType} (${formatTanggalIndonesia(row.lastWaLog.createdAt)})`
      : 'Belum ditagih',
  ]);

  exportRowsToExcel(
    'Penagihan Tunggakan',
    headers,
    dataRows,
    `Rekap_Penagihan_Tunggakan_${school.activeAcademicYear.replace('/', '-')}.xlsx`
  );
}



