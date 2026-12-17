import type { IncomeTransaction, SchoolProfile } from '../types';
import { formatRupiah, formatTanggalIndonesia } from './finance';

export const THERMAL_58MM_COLUMNS = 32;

export type ReceiptPrintMode = 'standard' | 'thermal_58mm';

export interface ThermalReceiptLineItem {
  label: string;
  value: string;
  emphasize?: boolean;
}

export interface Thermal58mmReceiptData {
  schoolNameLines: string[];
  schoolInfoLines: string[];
  title: string;
  metaItems: ThermalReceiptLineItem[];
  paymentItems: ThermalReceiptLineItem[];
  totalPaidItem: ThermalReceiptLineItem;
  remainingItem: ThermalReceiptLineItem;
  notesLines: string[];
  officerName: string;
  footerLines: string[];
  printedAtLabel: string;
}

export function wrapThermalText(text: string, width: number = THERMAL_58MM_COLUMNS): string[] {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > width) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += width) {
        lines.push(word.slice(i, i + width));
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= width) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }

  if (current) lines.push(current);
  return lines;
}

export function centerThermalText(text: string, width: number = THERMAL_58MM_COLUMNS): string[] {
  return wrapThermalText(text, width).map((line) => {
    const padLeft = Math.max(0, Math.floor((width - line.length) / 2));
    return `${' '.repeat(padLeft)}${line}`;
  });
}

export function formatThermalKeyValue(
  label: string,
  value: string,
  width: number = THERMAL_58MM_COLUMNS
): string[] {
  const cleanLabel = label.trim();
  const cleanValue = String(value ?? '').trim() || '-';
  const combinedSingle = `${cleanLabel} ${cleanValue}`;

  if (combinedSingle.length <= width) {
    const spaces = Math.max(1, width - cleanLabel.length - cleanValue.length);
    return [`${cleanLabel}${' '.repeat(spaces)}${cleanValue}`];
  }

  const prefix = `${cleanLabel}: `;
  if (prefix.length < width - 8) {
    const valueWidth = width - prefix.length;
    const wrapped = wrapThermalText(cleanValue, valueWidth);
    return wrapped.map((chunk, idx) =>
      idx === 0 ? `${prefix}${chunk}` : `${' '.repeat(prefix.length)}${chunk}`
    );
  }

  return [cleanLabel, ...wrapThermalText(`  ${cleanValue}`, width)];
}

function resolveReceiptGroup(
  tx: IncomeTransaction,
  relatedTransactions?: IncomeTransaction[]
): IncomeTransaction[] {
  if (!relatedTransactions || relatedTransactions.length <= 1) return [tx];
  const sameReceipt = relatedTransactions.filter(
    (item) => item.receiptNumber === tx.receiptNumber && item.status !== 'Dibatalkan'
  );
  if (sameReceipt.length <= 1 || tx.status === 'Dibatalkan') {
    return [tx];
  }
  const hasPrimary = sameReceipt.some((item) => item.id === tx.id);
  const group = hasPrimary ? sameReceipt : [tx, ...sameReceipt];
  return [...group].sort((a, b) => a.txNumber.localeCompare(b.txNumber));
}

export function buildThermal58mmReceiptData(
  tx: IncomeTransaction,
  school: SchoolProfile,
  relatedTransactions?: IncomeTransaction[]
): Thermal58mmReceiptData {
  const group = resolveReceiptGroup(tx, relatedTransactions);
  const isBatch = group.length > 1;
  const totalPaid = group.reduce((sum, item) => sum + item.paidAmount, 0);
  const totalRemaining = group.reduce((sum, item) => sum + item.remainingAfter, 0);
  const combinedStatus = isBatch
    ? group.every((item) => item.status === 'Lunas')
      ? 'Lunas'
      : 'Sebagian/Gabungan'
    : tx.status;

  const schoolName = (school.name || 'SD ISLAM TAHFIZHUL QUR\'AN AL IKHLASH').toUpperCase();
  const addressParts = [school.address, school.city].filter(Boolean).join(', ');
  const contactLine = school.phone ? `Telp: ${school.phone}` : '';

  const schoolNameLines = wrapThermalText(schoolName, THERMAL_58MM_COLUMNS);
  const schoolInfoLines = [
    ...(addressParts ? wrapThermalText(addressParts, THERMAL_58MM_COLUMNS) : []),
    ...(contactLine ? wrapThermalText(contactLine, THERMAL_58MM_COLUMNS) : []),
  ];

  const metaItems: ThermalReceiptLineItem[] = [
    { label: 'No. Kwt', value: tx.receiptNumber },
    {
      label: 'No. Trx',
      value: isBatch ? `${group[0].txNumber}..(${group.length})` : tx.txNumber,
    },
    { label: 'Tanggal', value: formatTanggalIndonesia(tx.txDate) },
    { label: 'Siswa', value: tx.studentName || 'Umum / Donatur' },
  ];

  if (tx.nisn) {
    metaItems.push({
      label: 'NISN/Kls',
      value: `${tx.nisn}${tx.className ? ` / ${tx.className}` : ''}`,
    });
  } else if (tx.className) {
    metaItems.push({ label: 'Kelas', value: tx.className });
  }

  const paymentItems: ThermalReceiptLineItem[] = isBatch
    ? [
        { label: 'Pembayaran', value: `${group.length} item tagihan` },
        ...group.map((item) => ({
          label: `- ${item.category} ${item.period}`.slice(0, 19),
          value: formatRupiah(item.paidAmount),
        })),
        { label: 'Metode', value: tx.paymentMethod },
        { label: 'Status', value: combinedStatus },
      ]
    : [
        { label: 'Jenis', value: tx.category },
        { label: 'Periode', value: tx.period },
        { label: 'Metode', value: tx.paymentMethod },
        { label: 'Status', value: tx.status },
      ];

  const totalPaidItem: ThermalReceiptLineItem = {
    label: 'TOTAL BAYAR',
    value: formatRupiah(totalPaid),
    emphasize: true,
  };

  const remainingItem: ThermalReceiptLineItem = {
    label: 'Sisa Tagihan',
    value: formatRupiah(totalRemaining),
  };

  const notesLines = tx.notes ? wrapThermalText(`Ket: ${tx.notes}`, THERMAL_58MM_COLUMNS) : [];

  return {
    schoolNameLines,
    schoolInfoLines,
    title: 'BUKTI PEMBAYARAN RESMI',
    metaItems,
    paymentItems,
    totalPaidItem,
    remainingItem,
    notesLines,
    officerName: tx.officerName || 'Bendahara Sekolah',
    footerLines: [
      'Terima kasih. Simpan struk ini',
      'sebagai bukti pembayaran sah.',
      'SIAK AL IKHLASH',
    ],
    printedAtLabel: formatTanggalIndonesia(new Date()),
  };
}

export function formatThermal58mmPlainText(
  tx: IncomeTransaction,
  school: SchoolProfile,
  relatedTransactions?: IncomeTransaction[]
): string {
  const data = buildThermal58mmReceiptData(tx, school, relatedTransactions);
  const sepDouble = '='.repeat(THERMAL_58MM_COLUMNS);
  const sepSingle = '-'.repeat(THERMAL_58MM_COLUMNS);

  const lines: string[] = [
    ...data.schoolNameLines.flatMap((l) => centerThermalText(l)),
    ...data.schoolInfoLines.flatMap((l) => centerThermalText(l)),
    sepDouble,
    ...centerThermalText(data.title),
    sepSingle,
    ...data.metaItems.flatMap((item) => formatThermalKeyValue(item.label, item.value)),
    sepSingle,
    ...data.paymentItems.flatMap((item) => formatThermalKeyValue(item.label, item.value)),
    sepSingle,
    ...formatThermalKeyValue(data.totalPaidItem.label, data.totalPaidItem.value),
    ...formatThermalKeyValue(data.remainingItem.label, data.remainingItem.value),
    ...(data.notesLines.length > 0 ? [sepSingle, ...data.notesLines] : []),
    sepSingle,
    ...formatThermalKeyValue('Petugas', data.officerName),
    '',
    ...data.footerLines.flatMap((l) => centerThermalText(l)),
  ];

  return lines.join('\n');
}

function encodeAsciiSafeBytes(text: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 10) {
      bytes.push(0x0a);
    } else if (code >= 32 && code <= 126) {
      bytes.push(code);
    } else {
      // Map common Unicode dashes/quotes gracefully for ESC/POS CP437 printers
      const ch = text[i];
      if (ch === '·') bytes.push(0x2d);
      else if (ch === '–' || ch === '—') bytes.push(0x2d);
      else if (ch === '’' || ch === '‘') bytes.push(0x27);
      else if (ch === '“' || ch === '”') bytes.push(0x22);
      else bytes.push(0x3f);
    }
  }
  return bytes;
}

export function buildEscPos58mmBytes(
  tx: IncomeTransaction,
  school: SchoolProfile,
  relatedTransactions?: IncomeTransaction[]
): Uint8Array {
  const data = buildThermal58mmReceiptData(tx, school, relatedTransactions);
  const sepDouble = `${'='.repeat(THERMAL_58MM_COLUMNS)}\n`;
  const sepSingle = `${'-'.repeat(THERMAL_58MM_COLUMNS)}\n`;
  const out: number[] = [];

  const pushCmd = (...cmd: number[]) => out.push(...cmd);
  const pushText = (txt: string) => out.push(...encodeAsciiSafeBytes(txt));
  const pushLine = (txt: string) => pushText(`${txt}\n`);

  // Initialize printer (ESC @)
  pushCmd(0x1b, 0x40);

  // Header centered + bold school name
  pushCmd(0x1b, 0x61, 0x01); // Center
  pushCmd(0x1b, 0x45, 0x01); // Bold on
  for (const line of data.schoolNameLines) {
    pushLine(line);
  }
  pushCmd(0x1b, 0x45, 0x00); // Bold off
  for (const line of data.schoolInfoLines) {
    pushLine(line);
  }

  pushCmd(0x1b, 0x61, 0x00); // Left align
  pushText(sepDouble);

  pushCmd(0x1b, 0x61, 0x01); // Center title
  pushCmd(0x1b, 0x45, 0x01);
  pushLine(data.title);
  pushCmd(0x1b, 0x45, 0x00);

  pushCmd(0x1b, 0x61, 0x00); // Left
  pushText(sepSingle);

  for (const item of data.metaItems) {
    for (const line of formatThermalKeyValue(item.label, item.value)) {
      pushLine(line);
    }
  }
  pushText(sepSingle);

  for (const item of data.paymentItems) {
    for (const line of formatThermalKeyValue(item.label, item.value)) {
      pushLine(line);
    }
  }
  pushText(sepSingle);

  // Emphasized total payment
  pushCmd(0x1b, 0x45, 0x01); // Bold on
  pushCmd(0x1d, 0x21, 0x01); // Double height
  for (const line of formatThermalKeyValue(data.totalPaidItem.label, data.totalPaidItem.value)) {
    pushLine(line);
  }
  pushCmd(0x1d, 0x21, 0x00); // Normal size
  pushCmd(0x1b, 0x45, 0x00); // Bold off

  for (const line of formatThermalKeyValue(data.remainingItem.label, data.remainingItem.value)) {
    pushLine(line);
  }

  if (data.notesLines.length > 0) {
    pushText(sepSingle);
    for (const line of data.notesLines) {
      pushLine(line);
    }
  }

  pushText(sepSingle);
  for (const line of formatThermalKeyValue('Petugas', data.officerName)) {
    pushLine(line);
  }

  pushLine('');
  pushCmd(0x1b, 0x61, 0x01); // Center footer
  for (const line of data.footerLines) {
    pushLine(line);
  }

  // Feed 4 lines & partial cut (GS V 66 3)
  pushCmd(0x1b, 0x64, 0x04);
  pushCmd(0x1d, 0x56, 0x42, 0x03);

  return new Uint8Array(out);
}

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  writable: WritableStream<Uint8Array> | null;
}

interface NavigatorWithSerial {
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
}

export function isWebSerialSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as unknown as NavigatorWithSerial).serial);
}

export async function printReceiptViaWebSerial(
  tx: IncomeTransaction,
  school: SchoolProfile,
  baudRate: number = 9600,
  relatedTransactions?: IncomeTransaction[]
): Promise<void> {
  const nav = navigator as unknown as NavigatorWithSerial;
  if (!nav.serial) {
    throw new Error(
      'Browser ini belum mendukung Web Serial USB. Gunakan tombol Cetak Thermal 58mm atau Unduh PDF 58mm.'
    );
  }

  const port = await nav.serial.requestPort();
  await port.open({ baudRate });
  try {
    if (!port.writable) {
      throw new Error('Port printer tidak siap menerima data.');
    }
    const writer = port.writable.getWriter();
    try {
      const payload = buildEscPos58mmBytes(tx, school, relatedTransactions);
      await writer.write(payload);
    } finally {
      writer.releaseLock();
    }
  } finally {
    await port.close().catch(() => undefined);
  }
}

export function triggerReceiptPrint(mode: ReceiptPrintMode): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const bodyAttr = mode === 'thermal_58mm' ? 'receipt-thermal-58mm' : 'receipt-standard';
  const styleId = 'siak-dynamic-print-page-style';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }

  styleEl.textContent =
    mode === 'thermal_58mm'
      ? `@page { size: 58mm auto; margin: 2mm 2mm 4mm 2mm; }`
      : `@page { size: auto; margin: 12mm; }`;

  document.body.setAttribute('data-print-mode', bodyAttr);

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
  // Fallback cleanup for browsers that do not fire afterprint consistently
  window.setTimeout(cleanup, 1500);
  window.print();
}
