import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEscPos58mmBytes,
  buildThermal58mmReceiptData,
  centerThermalText,
  formatThermal58mmPlainText,
  formatThermalKeyValue,
  THERMAL_58MM_COLUMNS,
  wrapThermalText,
} from './thermalPrint';
import type { IncomeTransaction, SchoolProfile } from '../types';

const sampleSchool: SchoolProfile = {
  id: 'default',
  name: "SD Islam Tahfizhul Qur'an Al Ikhlash",
  logoUrl: '',
  npsn: '69912345',
  nss: '',
  address: 'Jl. Masjid Al Ikhlash No. 12',
  village: 'Mekarjaya',
  district: 'Sukmajaya',
  city: 'Depok',
  province: 'Jawa Barat',
  postalCode: '16411',
  phone: '021-77889900',
  email: 'tu@sditalikhlash.sch.id',
  principalName: 'Ustadz Ahmad',
  treasurerName: 'Ibu Siti',
  activeAcademicYear: '2026/2027',
  activeSemester: 'Ganjil',
  letterheadUrl: '',
  updatedAt: '2026-12-01T00:00:00Z',
};

const sampleTx: IncomeTransaction = {
  id: 'inc-thermal-1',
  txNumber: 'MSK-202612-001',
  txDate: '2026-12-09',
  studentId: 'stu-1',
  studentName: 'Muhammad Zaidan Alfarizi',
  nisn: '0141234567',
  className: '4A',
  invoiceId: 'inv-1',
  category: 'SPP',
  period: 'Desember 2026',
  billAmount: 140000,
  paidAmount: 140000,
  remainingAfter: 0,
  paymentMethod: 'Tunai',
  notes: 'Pembayaran lunas tepat waktu bulan Desember',
  officerName: 'Ibu Siti Rahmawati',
  officerId: 'u-bendahara',
  status: 'Lunas',
  receiptNumber: 'KWT-202612-001',
  createdAt: '2026-12-09T09:00:00Z',
};

test('wrapThermalText and centerThermalText respect 32-column 58mm width', () => {
  const wrapped = wrapThermalText("SD ISLAM TAHFIZHUL QUR'AN AL IKHLASH", THERMAL_58MM_COLUMNS);
  assert.ok(wrapped.length >= 2);
  assert.ok(wrapped.every((line) => line.length <= THERMAL_58MM_COLUMNS));

  const centered = centerThermalText('BUKTI PEMBAYARAN', THERMAL_58MM_COLUMNS);
  assert.equal(centered.length, 1);
  assert.ok(centered[0].startsWith('        BUKTI PEMBAYARAN'));
});

test('formatThermalKeyValue aligns short lines to 32 chars and wraps long values cleanly', () => {
  const shortLine = formatThermalKeyValue('Status', 'Lunas', THERMAL_58MM_COLUMNS);
  assert.equal(shortLine.length, 1);
  assert.equal(shortLine[0].length, THERMAL_58MM_COLUMNS);
  assert.ok(shortLine[0].startsWith('Status'));
  assert.ok(shortLine[0].endsWith('Lunas'));

  const longLines = formatThermalKeyValue(
    'Siswa',
    'Muhammad Zaidan Alfarizi Putra Nusantara',
    THERMAL_58MM_COLUMNS
  );
  assert.ok(longLines.length >= 2);
  assert.ok(longLines.every((l) => l.length <= THERMAL_58MM_COLUMNS));
});

test('buildThermal58mmReceiptData & formatThermal58mmPlainText include all required receipt fields within 32 columns', () => {
  const data = buildThermal58mmReceiptData(sampleTx, sampleSchool);
  assert.equal(data.totalPaidItem.value, 'Rp140.000');
  assert.equal(data.remainingItem.value, 'Rp0');

  const plain = formatThermal58mmPlainText(sampleTx, sampleSchool);
  const lines = plain.split('\n');
  assert.ok(lines.every((line) => line.length <= THERMAL_58MM_COLUMNS));
  assert.ok(plain.includes('KWT-202612-001'));
  assert.ok(plain.includes('MSK-202612-001'));
  assert.ok(plain.includes('Muhammad Zaidan Alfarizi'));
  assert.ok(plain.includes('Rp140.000'));
  assert.ok(plain.includes('Ibu Siti Rahmawati'));
});

test('buildEscPos58mmBytes produces valid ESC/POS init, text payload, and partial cut command', () => {
  const bytes = buildEscPos58mmBytes(sampleTx, sampleSchool);
  assert.ok(bytes instanceof Uint8Array);
  // Starts with ESC @ (0x1b, 0x40)
  assert.equal(bytes[0], 0x1b);
  assert.equal(bytes[1], 0x40);
  // Ends with GS V 66 3 partial cut (0x1d, 0x56, 0x42, 0x03)
  assert.deepEqual(Array.from(bytes.slice(-4)), [0x1d, 0x56, 0x42, 0x03]);
  // Contains receipt number ASCII bytes
  const decoded = new TextDecoder().decode(bytes);
  assert.ok(decoded.includes('KWT-202612-001'));
  assert.ok(decoded.includes('Rp140.000'));
});

test('buildThermal58mmReceiptData aggregates multiple batch items sharing one receiptNumber within 32 columns', () => {
  const secondTx: IncomeTransaction = {
    ...sampleTx,
    id: 'inc-thermal-2',
    txNumber: 'MSK-202612-002',
    invoiceId: 'inv-2',
    period: 'Januari 2027',
    paidAmount: 140000,
  };
  const data = buildThermal58mmReceiptData(sampleTx, sampleSchool, [sampleTx, secondTx]);
  assert.equal(data.totalPaidItem.value, 'Rp280.000');
  assert.equal(data.remainingItem.value, 'Rp0');
  assert.ok(data.paymentItems.some((item) => item.value === '2 item tagihan'));

  const plain = formatThermal58mmPlainText(sampleTx, sampleSchool, [sampleTx, secondTx]);
  assert.ok(plain.split('\n').every((line) => line.length <= THERMAL_58MM_COLUMNS));
  assert.ok(plain.includes('Rp280.000'));
});
