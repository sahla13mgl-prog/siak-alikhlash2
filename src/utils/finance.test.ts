import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBatchPaymentsToInvoices,
  applyExpenseTransactionEdit,
  applyIncomeTransactionDeletion,
  applyIncomeTransactionEdit,
  applyInvoiceEdits,
  applyPartialPaymentToInvoice,
  buildAllArrearsWhatsAppMessage,
  buildCategoryInstallmentMatrix,
  buildSppMonthlyReport,
  buildStudentAllArrearsSummaries,
  buildStudentCategoryLedger,
  buildWhatsAppClickToChatUrl,
  calculateCashSummary,
  calculateTotalArrears,
  canPerformAction,
  clearFinancialCollections,
  computeCosineSimilarity,
  computeInvoiceStatus,
  computeReportDateRange,
  extractGradeLevel,
  filterStudentsByBillingScope,
  findMatchingDuplicateInvoice,
  formatCompactDateSlash,
  formatRupiah,
  formatShortAcademicYear,
  formatTanggalIndonesia,
  generatePendingInvoicesForRules,
  getAvailableGradeLevels,
  hasDuplicateInvoice,
  listAcademicYearSppMonths,
  mutateStringMasterList,
  normalizeWhatsAppNumber,
  prepareFullAcademicYearSppInvoices,
  resolveSppYearMonth,
  safeReadJson,
  splitOpenInvoicesByDueStatus,
  validateInvoiceDeletion,
  validateStudentDeletion,
  validateUserAccountPayload,
  validateUserDeleteOrDemote,
} from './finance';
import type {
  CashAdjustment,
  ExpenseTransaction,
  IncomeTransaction,
  Invoice,
  RecurringBillingRule,
  Student,
  WhatsAppLog,
} from '../types';

test('formatRupiah formats Indonesian currency without decimals', () => {
  assert.equal(formatRupiah(150000), 'Rp150.000');
  assert.equal(formatRupiah(1250000), 'Rp1.250.000');
  assert.equal(formatRupiah(-50000), '-Rp50.000');
});

test('formatTanggalIndonesia formats Indonesian date strings properly', () => {
  assert.equal(formatTanggalIndonesia('2026-12-09'), '09 Desember 2026');
  assert.equal(formatTanggalIndonesia('2026-01-05'), '05 Januari 2026');
});

test('calculateCashSummary follows Saldo Awal + Pemasukan - Pengeluaran + Penyesuaian Bersih', () => {
  const summary = calculateCashSummary(
    [
      { paidAmount: 500000, status: 'Lunas' },
      { paidAmount: 100000, status: 'Dibayar Sebagian' },
      { paidAmount: 999999, status: 'Dibatalkan' }, // excluded
    ],
    [
      { amount: 250000, status: 'Sah' },
      { amount: 150000, status: 'Dibatalkan' }, // excluded
    ],
    [
      { signedAmount: 1000000, type: 'Saldo Awal' },
      { signedAmount: 50000, type: 'Penambahan Saldo' },
      { signedAmount: -20000, type: 'Pengurangan Saldo' },
    ]
  );

  assert.equal(summary.openingBalance, 1000000);
  assert.equal(summary.totalIncome, 600000);
  assert.equal(summary.totalExpense, 250000);
  assert.equal(summary.netAdjustment, 30000);
  assert.equal(summary.endingBalance, 1380000);
});

test('applyPartialPaymentToInvoice handles staged payments and prevents overpayment', () => {
  const baseInvoice: Invoice = {
    id: 'inv-1',
    invoiceNumber: 'INV-2026-001',
    studentId: 'stu-1',
    studentName: 'Ahmad Zaki',
    nisn: '0123456789',
    className: '4A',
    category: 'SPP',
    period: 'Desember 2026',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    totalAmount: 150000,
    paidAmount: 0,
    remainingAmount: 150000,
    dueDate: '2026-12-15',
    status: 'Belum Dibayar',
    createdBy: 'bendahara',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  // Step 1: Pay Rp100.000
  const first = applyPartialPaymentToInvoice(baseInvoice, 100000, '2026-12-09');
  assert.equal(first.appliedAmount, 100000);
  assert.equal(first.remainingAfter, 50000);
  assert.equal(first.paymentStatus, 'Dibayar Sebagian');
  assert.equal(first.updatedInvoice.status, 'Dibayar Sebagian');
  assert.equal(first.updatedInvoice.paidAmount, 100000);

  // Overpayment throws
  assert.throws(() => applyPartialPaymentToInvoice(first.updatedInvoice, 60000));

  // Step 2: Pay remaining Rp50.000
  const second = applyPartialPaymentToInvoice(first.updatedInvoice, 50000, '2026-12-09');
  assert.equal(second.remainingAfter, 0);
  assert.equal(second.paymentStatus, 'Lunas');
  assert.equal(second.updatedInvoice.status, 'Lunas');
  assert.equal(calculateTotalArrears([second.updatedInvoice]), 0);
});

test('hasDuplicateInvoice blocks double billing for same student, category, and period', () => {
  const existing = [
    { studentId: 'stu-1', category: 'SPP', period: 'Desember 2026', academicYear: '2026/2027' },
  ];
  assert.equal(hasDuplicateInvoice(existing, 'stu-1', 'spp', 'desember 2026', '2026/2027'), true);
  assert.equal(hasDuplicateInvoice(existing, 'stu-1', 'Infaq', 'Desember 2026', '2026/2027'), false);
  assert.equal(hasDuplicateInvoice(existing, 'stu-2', 'SPP', 'Desember 2026', '2026/2027'), false);
});

test('WhatsApp URL normalizer converts local Indonesian numbers to 62 format', () => {
  assert.equal(normalizeWhatsAppNumber('0812-3456-7890'), '6281234567890');
  const url = buildWhatsAppClickToChatUrl('081234567890', 'Assalamualaikum');
  assert.equal(url, 'https://wa.me/6281234567890?text=Assalamualaikum');
});

test('computeCosineSimilarity calculates exact vector similarity', () => {
  assert.equal(computeCosineSimilarity([1, 0, 0], [1, 0, 0]), 1);
  assert.equal(computeCosineSimilarity([1, 0], [0, 1]), 0);
});

test('RBAC permission matrix restricts Komite to read-only and protects admin settings/audit', () => {
  assert.equal(canPerformAction('komite', 'reports', 'read'), true);
  assert.equal(canPerformAction('komite', 'reports', 'export'), true);
  assert.equal(canPerformAction('komite', 'income', 'write'), false);
  assert.equal(canPerformAction('komite', 'students', 'read'), false);

  assert.equal(canPerformAction('bendahara', 'income', 'write'), true);
  assert.equal(canPerformAction('bendahara', 'audit_logs', 'delete'), false);
  assert.equal(canPerformAction('bendahara', 'settings', 'write'), false);

  assert.equal(canPerformAction('siswa', 'invoices', 'read'), true);
  assert.equal(canPerformAction('siswa', 'invoices', 'write'), false);
  assert.equal(canPerformAction('administrator', 'settings', 'write'), true);
});

test('buildStudentCategoryLedger separates prior-year arrears, current-year bills, and paid amounts', () => {
  const stu: Student = {
    id: 'stu-a',
    nis: '1001',
    nisn: '0140001001',
    fullName: 'Aisyah',
    gender: 'P',
    birthPlaceDate: 'Depok',
    className: '4A',
    entryYear: '2024',
    academicYear: '2026/2027',
    fatherName: 'Ayah',
    motherName: 'Ibu',
    guardianName: 'Ayah',
    parentWhatsapp: '08123456789',
    address: 'Depok',
    status: 'Aktif',
    accountUsername: '0140001001',
    createdAt: '2026-01-01T00:00:00Z',
  };
  const invPrev: Invoice = {
    id: 'inv-prev',
    invoiceNumber: 'TAG-2025-1',
    studentId: 'stu-a',
    studentName: 'Aisyah',
    nisn: '0140001001',
    className: '4A',
    category: 'SPP',
    period: 'Juni 2026',
    academicYear: '2025/2026',
    semester: 'Genap',
    totalAmount: 250000,
    paidAmount: 0,
    remainingAmount: 250000,
    dueDate: '2026-06-10',
    status: 'Terlambat',
    createdBy: 'Bendahara',
    createdAt: '2026-06-01T00:00:00Z',
    updatedAt: '2026-06-01T00:00:00Z',
  };
  const invCur: Invoice = {
    ...invPrev,
    id: 'inv-cur',
    invoiceNumber: 'TAG-2026-1',
    period: 'Desember 2026',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    paidAmount: 150000,
    remainingAmount: 100000,
    dueDate: '2026-12-10',
    status: 'Dibayar Sebagian',
  };
  const inc: IncomeTransaction[] = [
    {
      id: 'inc-1',
      txNumber: 'MSK-1',
      txDate: '2026-12-05',
      studentId: 'stu-a',
      studentName: 'Aisyah',
      invoiceId: 'inv-cur',
      category: 'SPP',
      period: 'Desember 2026',
      billAmount: 250000,
      paidAmount: 150000,
      remainingAfter: 100000,
      paymentMethod: 'Tunai',
      notes: '',
      officerName: 'Bendahara',
      officerId: 'u1',
      status: 'Dibayar Sebagian',
      receiptNumber: 'KWT-1',
      createdAt: '2026-12-05T00:00:00Z',
    },
  ];

  const rows = buildStudentCategoryLedger([stu], [invPrev, invCur], inc, 'SPP', '2026/2027');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].previousYearArrears, 250000);
  assert.equal(rows[0].currentYearTotalBill, 250000);
  assert.equal(rows[0].currentYearPaid, 150000);
  assert.equal(rows[0].currentYearRemaining, 100000);
  assert.equal(rows[0].totalPaidAllYears, 150000);
  assert.equal(rows[0].totalRemainingAllYears, 350000);
  assert.equal(rows[0].nextPayableInvoice?.id, 'inv-prev');
  assert.equal(rows[0].overallStatus, 'Ada Tunggakan');
});

const makeTestStudent = (
  id: string,
  fullName: string,
  className: string,
  status: Student['status'] = 'Aktif'
): Student => ({
  id,
  nis: `100-${id}`,
  nisn: `014000${id}`,
  fullName,
  gender: 'L',
  birthPlaceDate: 'Depok',
  className,
  entryYear: '2025',
  academicYear: '2026/2027',
  fatherName: 'Ayah',
  motherName: 'Ibu',
  guardianName: 'Ayah',
  parentWhatsapp: '081234567890',
  address: 'Depok',
  status,
  accountUsername: `014000${id}`,
  createdAt: '2026-01-01T00:00:00Z',
});

test('extractGradeLevel, getAvailableGradeLevels, and filterStudentsByBillingScope support per anak, per jenjang, per kelas, dan seluruh siswa aktif', () => {
  assert.equal(extractGradeLevel('4A'), '4');
  assert.equal(extractGradeLevel('1B'), '1');
  assert.deepEqual(getAvailableGradeLevels(['2B', '1A', '4A', '1B', '2A']), ['1', '2', '4']);

  const students: Student[] = [
    makeTestStudent('s1', 'Zaidan', '4A', 'Aktif'),
    makeTestStudent('s2', 'Aisyah', '4B', 'Aktif'),
    makeTestStudent('s3', 'Fathir', '2A', 'Aktif'),
    makeTestStudent('s4', 'Alumni', '4A', 'Lulus'),
  ];

  assert.deepEqual(
    filterStudentsByBillingScope(students, { scope: 'single', studentId: 's3' }).map((s) => s.id),
    ['s3']
  );
  assert.deepEqual(
    filterStudentsByBillingScope(students, { scope: 'grade', gradeLevel: '4' }).map((s) => s.id),
    ['s1', 's2']
  );
  assert.deepEqual(
    filterStudentsByBillingScope(students, { scope: 'class', className: '4A' }).map((s) => s.id),
    ['s1']
  );
  assert.deepEqual(
    filterStudentsByBillingScope(students, { scope: 'all' }).map((s) => s.id),
    ['s1', 's2', 's3']
  );
});

test('generatePendingInvoicesForRules auto-generates monthly SPP (Rp140.000) idempotently and respects per-anak/per-jenjang specificity', () => {
  const students: Student[] = [
    makeTestStudent('s1', 'Zaidan', '4A'),
    makeTestStudent('s2', 'Aisyah', '4B'),
    makeTestStudent('s3', 'Fathir', '2A'),
  ];

  const rules: RecurringBillingRule[] = [
    {
      id: 'rule-all',
      category: 'SPP',
      frequency: 'monthly',
      generateMode: 'auto_monthly',
      scope: 'all',
      amount: 250000,
      dueDay: 10,
      startYearMonth: '2026-10',
      isActive: true,
      createdBy: 'Bendahara',
      createdAt: '2026-10-01T00:00:00Z',
      updatedAt: '2026-10-01T00:00:00Z',
    },
    {
      id: 'rule-grade4',
      category: 'SPP',
      frequency: 'monthly',
      generateMode: 'auto_monthly',
      scope: 'grade',
      gradeLevel: '4',
      amount: 140000,
      dueDay: 10,
      startYearMonth: '2026-10',
      isActive: true,
      createdBy: 'Bendahara',
      createdAt: '2026-10-01T01:00:00Z',
      updatedAt: '2026-10-01T01:00:00Z',
    },
  ];

  // Run at 2026-12-15 -> creates Okt, Nov, Des 2026 for all 3 students (9 invoices),
  // with Grade 4 students getting Rp140.000 instead of Rp250.000!
  const decRun = generatePendingInvoicesForRules({
    rules,
    students,
    existingInvoices: [],
    referenceDateIso: '2026-12-15',
    invoicePrefix: 'TAG',
    startingInvoiceSeq: 10,
    nowIso: '2026-12-15T08:00:00Z',
  });

  assert.equal(decRun.newInvoices.length, 9);
  const s1Invoices = decRun.newInvoices.filter((i) => i.studentId === 's1');
  const s3Invoices = decRun.newInvoices.filter((i) => i.studentId === 's3');
  assert.equal(s1Invoices.length, 3);
  assert.ok(s1Invoices.every((i) => i.totalAmount === 140000));
  assert.ok(s3Invoices.every((i) => i.totalAmount === 250000));
  assert.equal(s1Invoices[0].dueDate, '2026-10-10');

  // Re-running on same date creates 0 duplicates
  const rerunSameMonth = generatePendingInvoicesForRules({
    rules,
    students,
    existingInvoices: decRun.newInvoices,
    referenceDateIso: '2026-12-20',
    invoicePrefix: 'TAG',
    startingInvoiceSeq: decRun.nextInvoiceSeq,
  });
  assert.equal(rerunSameMonth.newInvoices.length, 0);

  // Advancing to January 2027 automatically emits Januari 2027 bills for all 3 students
  const janRun = generatePendingInvoicesForRules({
    rules,
    students,
    existingInvoices: decRun.newInvoices,
    referenceDateIso: '2027-01-02',
    invoicePrefix: 'TAG',
    startingInvoiceSeq: decRun.nextInvoiceSeq,
  });
  assert.equal(janRun.newInvoices.length, 3);
  assert.ok(janRun.newInvoices.every((i) => i.period === 'Januari 2027'));
  assert.equal(
    janRun.newInvoices.find((i) => i.studentId === 's2')?.academicYear,
    '2026/2027'
  );
  assert.equal(
    janRun.newInvoices.find((i) => i.studentId === 's2')?.semester,
    'Genap'
  );
});

test('generatePendingInvoicesForRules generates yearly Daftar Ulang with December due date (lump_sum & monthly_installment)', () => {
  const students: Student[] = [makeTestStudent('s1', 'Zaidan', '4A')];

  const lumpRule: RecurringBillingRule = {
    id: 'rule-du-lump',
    category: 'Daftar Ulang',
    frequency: 'yearly',
    yearlyMode: 'lump_sum',
    generateMode: 'auto_monthly',
    scope: 'single',
    studentId: 's1',
    amount: 1200000,
    dueDay: 20,
    dueMonth: 12,
    startYearMonth: '2026-12',
    isActive: true,
    createdBy: 'Bendahara',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  const lumpRes = generatePendingInvoicesForRules({
    rules: [lumpRule],
    students,
    existingInvoices: [],
    referenceDateIso: '2026-12-15',
    invoicePrefix: 'TAG',
    startingInvoiceSeq: 0,
  });
  assert.equal(lumpRes.newInvoices.length, 1);
  assert.equal(lumpRes.newInvoices[0].dueDate, '2026-12-20');
  assert.equal(lumpRes.newInvoices[0].totalAmount, 1200000);

  // Monthly installment split from Oct-Dec 2026 (3 months) with total Rp1.000.000 -> exact sum 1.000.000, due 2026-12-20
  const instRule: RecurringBillingRule = {
    id: 'rule-du-inst',
    category: 'Daftar Ulang',
    frequency: 'yearly',
    yearlyMode: 'monthly_installment',
    generateMode: 'auto_monthly',
    scope: 'single',
    studentId: 's1',
    amount: 1000000,
    dueDay: 20,
    dueMonth: 12,
    startYearMonth: '2026-10',
    isActive: true,
    createdBy: 'Bendahara',
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
  };

  const instRes = generatePendingInvoicesForRules({
    rules: [instRule],
    students,
    existingInvoices: [],
    referenceDateIso: '2026-12-15',
    invoicePrefix: 'TAG',
    startingInvoiceSeq: 0,
  });
  assert.equal(instRes.newInvoices.length, 3);
  assert.ok(instRes.newInvoices.every((inv) => inv.dueDate === '2026-12-20'));
  const totalSum = instRes.newInvoices.reduce((s, inv) => s + inv.totalAmount, 0);
  assert.equal(totalSum, 1000000);
});

test('findMatchingDuplicateInvoice catches exact period duplicates and annual Daftar Ulang duplicates while supporting excludeInvoiceId', () => {
  const invoices: Pick<Invoice, 'id' | 'studentId' | 'category' | 'period' | 'academicYear'>[] = [
    {
      id: 'inv-spp-1',
      studentId: 's1',
      category: 'SPP',
      period: 'Desember 2026',
      academicYear: '2026/2027',
    },
    {
      id: 'inv-du-1',
      studentId: 's1',
      category: 'Daftar Ulang',
      period: 'Daftar Ulang TA 2026/2027',
      academicYear: '2026/2027',
    },
  ];

  assert.equal(
    findMatchingDuplicateInvoice(invoices, {
      studentId: 's1',
      category: 'SPP',
      period: 'desember 2026',
      academicYear: '2026/2027',
    })?.id,
    'inv-spp-1'
  );

  // Editing the same invoice excludes itself
  assert.equal(
    findMatchingDuplicateInvoice(invoices, {
      studentId: 's1',
      category: 'SPP',
      period: 'Desember 2026',
      academicYear: '2026/2027',
      excludeInvoiceId: 'inv-spp-1',
    }),
    undefined
  );

  // Annual Daftar Ulang for same student and academic year matches even if wording differs
  assert.equal(
    findMatchingDuplicateInvoice(invoices, {
      studentId: 's1',
      category: 'Daftar Ulang',
      period: 'Daftar Ulang Tahun 2026',
      academicYear: '2026/2027',
    })?.id,
    'inv-du-1'
  );

  // Different academic year does not collide
  assert.equal(
    findMatchingDuplicateInvoice(invoices, {
      studentId: 's1',
      category: 'Daftar Ulang',
      period: 'Daftar Ulang TA 2027/2028',
      academicYear: '2027/2028',
    }),
    undefined
  );
});

test('applyInvoiceEdits updates totals/dueDate/status and validateInvoiceDeletion protects paid invoices', () => {
  const inv: Invoice = {
    id: 'inv-edit-1',
    invoiceNumber: 'TAG-202612-099',
    studentId: 's1',
    studentName: 'Zaidan',
    nisn: '0140001',
    className: '4A',
    category: 'Daftar Ulang',
    period: 'Daftar Ulang TA 2026/2027',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    totalAmount: 1200000,
    paidAmount: 400000,
    remainingAmount: 800000,
    dueDate: '2026-12-20',
    status: 'Dibayar Sebagian',
    createdBy: 'Bendahara',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  // Cannot lower below already-paid amount
  assert.throws(() => applyInvoiceEdits(inv, { totalAmount: 300000 }, '2026-12-15'));

  // Lowering to exactly paid amount transitions status to Lunas
  const settled = applyInvoiceEdits(inv, { totalAmount: 400000 }, '2026-12-15');
  assert.equal(settled.remainingAmount, 0);
  assert.equal(settled.status, 'Lunas');

  // Cannot delete invoice with paidAmount > 0
  assert.throws(() => validateInvoiceDeletion(inv));

  // Unpaid invoice passes deletion validation
  assert.doesNotThrow(() => validateInvoiceDeletion({ ...inv, paidAmount: 0 }));
});

test('buildCategoryInstallmentMatrix builds chronological installment columns (ANGS 1..5+) with accurate totals and shortfalls', () => {
  assert.equal(formatCompactDateSlash('2026-12-06'), '06/12/2026');

  const students: Student[] = [
    makeTestStudent('s1', 'Abid Aqila', '4A'),
    makeTestStudent('s2', 'Kayla Athaya', '4A'),
    makeTestStudent('s3', 'Fatimah Putri', '2A'),
  ];

  const invoices: Invoice[] = [
    {
      id: 'inv-du-s1',
      invoiceNumber: 'TAG-1',
      studentId: 's1',
      studentName: 'Abid Aqila',
      nisn: '014000s1',
      className: '4A',
      category: 'Daftar Ulang',
      period: 'Daftar Ulang TA 2026/2027',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      totalAmount: 1948000,
      paidAmount: 1948000,
      remainingAmount: 0,
      dueDate: '2026-12-20',
      status: 'Lunas',
      createdBy: 'Bendahara',
      createdAt: '2026-07-01T00:00:00Z',
      updatedAt: '2026-08-05T00:00:00Z',
    },
    {
      id: 'inv-du-s2',
      invoiceNumber: 'TAG-2',
      studentId: 's2',
      studentName: 'Kayla Athaya',
      nisn: '014000s2',
      className: '4A',
      category: 'Daftar Ulang',
      period: 'Daftar Ulang TA 2026/2027',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      totalAmount: 2335000,
      paidAmount: 2100000,
      remainingAmount: 235000,
      dueDate: '2026-12-20',
      status: 'Dibayar Sebagian',
      createdBy: 'Bendahara',
      createdAt: '2026-07-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'inv-du-s3-old',
      invoiceNumber: 'TAG-3',
      studentId: 's3',
      studentName: 'Fatimah Putri',
      nisn: '014000s3',
      className: '2A',
      category: 'Daftar Ulang',
      period: 'Daftar Ulang TA 2025/2026',
      academicYear: '2025/2026',
      semester: 'Ganjil',
      totalAmount: 1500000,
      paidAmount: 1500000,
      remainingAmount: 0,
      dueDate: '2025-12-20',
      status: 'Lunas',
      createdBy: 'Bendahara',
      createdAt: '2025-07-01T00:00:00Z',
      updatedAt: '2025-07-01T00:00:00Z',
    },
  ];

  const makePay = (
    id: string,
    studentId: string,
    invoiceId: string,
    txDate: string,
    paidAmount: number
  ): IncomeTransaction => ({
    id,
    txNumber: `MSK-${id}`,
    txDate,
    studentId,
    studentName: studentId,
    invoiceId,
    category: 'Daftar Ulang',
    period: 'Daftar Ulang TA 2026/2027',
    billAmount: 0,
    paidAmount,
    remainingAfter: 0,
    paymentMethod: 'Tunai',
    notes: '',
    officerName: 'Bendahara',
    officerId: 'u1',
    status: 'Dibayar Sebagian',
    receiptNumber: `KWT-${id}`,
    createdAt: `${txDate}T08:00:00Z`,
  });

  // Deliberately unsorted input dates to verify chronological ANGS sorting
  const txs: IncomeTransaction[] = [
    makePay('p1b', 's1', 'inv-du-s1', '2026-08-05', 800000),
    makePay('p1a', 's1', 'inv-du-s1', '2026-03-21', 625000),
    makePay('p1c', 's1', 'inv-du-s1', '2026-05-27', 523000),
    makePay('p2a', 's2', 'inv-du-s2', '2026-03-16', 777000),
    makePay('p2b', 's2', 'inv-du-s2', '2026-05-28', 200000),
    makePay('p2c', 's2', 'inv-du-s2', '2026-09-08', 323000),
    makePay('p2d', 's2', 'inv-du-s2', '2026-12-23', 500000),
    makePay('p2e', 's2', 'inv-du-s2', '2027-03-10', 300000),
    // Cancelled payment must be excluded
    {
      ...makePay('p2-cancel', 's2', 'inv-du-s2', '2026-12-24', 999999),
      status: 'Dibatalkan',
    },
  ];

  const matrix = buildCategoryInstallmentMatrix({
    students,
    invoices,
    incomeTransactions: txs,
    category: 'Daftar Ulang',
    academicYearFilter: '2026/2027',
    classFilter: '4A',
  });

  assert.equal(matrix.slotCount, 5);
  assert.equal(matrix.rows.length, 2);
  // Sorted by name within class 4A -> Abid Aqila then Kayla Athaya
  assert.equal(matrix.rows[0].student.fullName, 'Abid Aqila');
  assert.deepEqual(
    matrix.rows[0].installments.map((i) => i.amount),
    [625000, 523000, 800000]
  );
  assert.equal(matrix.rows[0].installments[0].dateLabel, '21/03/2026');
  assert.equal(matrix.rows[0].shortfall, 0);
  assert.equal(matrix.rows[0].isSettled, true);

  assert.equal(matrix.rows[1].student.fullName, 'Kayla Athaya');
  assert.equal(matrix.rows[1].installments.length, 5);
  assert.equal(matrix.rows[1].shortfall, 235000);
  assert.equal(matrix.rows[1].isSettled, false);

  assert.equal(matrix.totals.totalBill, 4283000);
  assert.equal(matrix.totals.slotTotals[0], 625000 + 777000);
  assert.equal(matrix.totals.slotTotals[4], 300000);
  assert.equal(matrix.totals.totalShortfall, 235000);
  assert.equal(matrix.totals.settledCount, 1);
});

test('resolveSppYearMonth and buildSppMonthlyReport map prior arrears and Jul-Jun monthly SPP payments accurately', () => {
  assert.equal(formatShortAcademicYear('2026/2027'), '26/27');
  assert.equal(
    resolveSppYearMonth({ period: 'Juni 2026 (TA 2025/2026)', academicYear: '2025/2026' }),
    '2026-06'
  );
  assert.equal(
    resolveSppYearMonth({ period: 'Desember 2026', academicYear: '2026/2027' }),
    '2026-12'
  );
  assert.equal(
    resolveSppYearMonth({ period: 'Januari 2027', academicYear: '2026/2027' }),
    '2027-01'
  );

  const students: Student[] = [
    makeTestStudent('s1', 'Galang Ali Said', '4A'),
    makeTestStudent('s2', 'Abdullah Furqon', '4A'),
  ];

  const invoices: Invoice[] = [
    {
      id: 'inv-prev-2526',
      invoiceNumber: 'TAG-OLD',
      studentId: 's2',
      studentName: 'Abdullah Furqon',
      nisn: '014000s2',
      className: '4A',
      category: 'SPP',
      period: 'Juni 2026 (TA 2025/2026)',
      academicYear: '2025/2026',
      semester: 'Genap',
      totalAmount: 250000,
      paidAmount: 0,
      remainingAmount: 250000,
      dueDate: '2026-06-10',
      status: 'Terlambat',
      createdBy: 'Bendahara',
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    },
    {
      id: 'inv-jul-s2',
      invoiceNumber: 'TAG-DONASI',
      studentId: 's2',
      studentName: 'Abdullah Furqon',
      nisn: '014000s2',
      className: '4A',
      category: 'SPP',
      period: 'Juli 2026',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      totalAmount: 0,
      paidAmount: 0,
      remainingAmount: 0,
      dueDate: '2026-07-10',
      status: 'Lunas',
      createdBy: 'Bendahara',
      createdAt: '2026-07-01T00:00:00Z',
      updatedAt: '2026-07-01T00:00:00Z',
    },
    {
      id: 'inv-des-s2',
      invoiceNumber: 'TAG-DES-S2',
      studentId: 's2',
      studentName: 'Abdullah Furqon',
      nisn: '014000s2',
      className: '4A',
      category: 'SPP',
      period: 'Desember 2026',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      totalAmount: 250000,
      paidAmount: 100000,
      remainingAmount: 150000,
      dueDate: '2026-12-10',
      status: 'Dibayar Sebagian',
      createdBy: 'Bendahara',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-03T00:00:00Z',
    },
  ];

  const txs: IncomeTransaction[] = [
    {
      id: 'tx-s1-jul',
      txNumber: 'MSK-1',
      txDate: '2026-07-11',
      studentId: 's1',
      studentName: 'Galang Ali Said',
      category: 'SPP',
      period: 'Juli 2026',
      billAmount: 80000,
      paidAmount: 80000,
      remainingAfter: 0,
      paymentMethod: 'Tunai',
      notes: '',
      officerName: 'Bendahara',
      officerId: 'u1',
      status: 'Lunas',
      receiptNumber: 'KWT-1',
      createdAt: '2026-07-11T08:00:00Z',
    },
    // Advance payment made in Nov 2026 for Januari 2027
    {
      id: 'tx-s1-jan-adv',
      txNumber: 'MSK-2',
      txDate: '2026-11-23',
      studentId: 's1',
      studentName: 'Galang Ali Said',
      category: 'SPP',
      period: 'Januari 2027',
      billAmount: 80000,
      paidAmount: 80000,
      remainingAfter: 0,
      paymentMethod: 'Transfer Bank',
      notes: '',
      officerName: 'Bendahara',
      officerId: 'u1',
      status: 'Lunas',
      receiptNumber: 'KWT-2',
      createdAt: '2026-11-23T08:00:00Z',
    },
    {
      id: 'tx-s2-des',
      txNumber: 'MSK-3',
      txDate: '2026-12-03',
      studentId: 's2',
      studentName: 'Abdullah Furqon',
      invoiceId: 'inv-des-s2',
      category: 'SPP',
      period: 'Desember 2026',
      billAmount: 250000,
      paidAmount: 100000,
      remainingAfter: 150000,
      paymentMethod: 'Tunai',
      notes: '',
      officerName: 'Bendahara',
      officerId: 'u1',
      status: 'Dibayar Sebagian',
      receiptNumber: 'KWT-3',
      createdAt: '2026-12-03T08:00:00Z',
    },
  ];

  const report = buildSppMonthlyReport({
    students,
    invoices,
    incomeTransactions: txs,
    academicYear: '2026/2027',
  });

  assert.equal(report.academicYearShort, '26/27');
  assert.deepEqual(report.priorYearColumns, [{ academicYear: '2025/2026', shortLabel: '25/26' }]);
  assert.equal(report.ganjilMonths.length, 6);
  assert.equal(report.genapMonths.length, 6);

  // Sorted by name within 4A -> Abdullah Furqon, then Galang Ali Said
  const abdRow = report.rows[0];
  const galangRow = report.rows[1];

  assert.equal(abdRow.priorArrearsByYear['2025/2026'], 250000);
  assert.equal(abdRow.currentYearShortfall, 150000);
  assert.equal(abdRow.months['2026-07']?.isDonation, true);
  assert.equal(abdRow.months['2026-12']?.amount, 100000);
  assert.equal(abdRow.months['2026-12']?.dateLabel, '03/12/2026');

  assert.equal(galangRow.priorArrearsByYear['2025/2026'], 0);
  assert.equal(galangRow.months['2026-07']?.amount, 80000);
  assert.equal(galangRow.months['2026-07']?.dateLabel, '11/07/2026');
  // Advance payment lands in JAN 2027 with Nov 2026 payment date
  assert.equal(galangRow.months['2027-01']?.amount, 80000);
  assert.equal(galangRow.months['2027-01']?.dateLabel, '23/11/2026');

  assert.equal(report.totals.totalPriorArrears, 250000);
  assert.equal(report.totals.currentYearShortfall, 150000);
  assert.equal(report.totals.byMonth['2026-07'], 80000);
  assert.equal(report.totals.byMonth['2026-12'], 100000);
  assert.equal(report.totals.byMonth['2027-01'], 80000);
});

test('prepareFullAcademicYearSppInvoices issues Jul-Des and Jan-Jun SPP with monthly due dates and skips existing bills', () => {
  const specs = listAcademicYearSppMonths('2026/2027');
  assert.equal(specs.length, 12);
  assert.equal(specs[0].period, 'Juli 2026');
  assert.equal(specs[0].semester, 'Ganjil');
  assert.equal(specs[5].period, 'Desember 2026');
  assert.equal(specs[6].period, 'Januari 2027');
  assert.equal(specs[6].semester, 'Genap');
  assert.equal(specs[11].period, 'Juni 2027');

  const stu = makeTestStudent('s1', 'Muhammad Zaidan', '4A');
  const existingDec: Invoice = {
    id: 'inv-des-existing',
    invoiceNumber: 'TAG-EXIST-1',
    studentId: 's1',
    studentName: stu.fullName,
    nisn: stu.nisn,
    className: stu.className,
    category: 'SPP',
    period: 'Desember 2026',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    totalAmount: 250000,
    paidAmount: 250000,
    remainingAmount: 0,
    dueDate: '2026-12-10',
    status: 'Lunas',
    createdBy: 'Bendahara',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  const prep = prepareFullAcademicYearSppInvoices({
    students: [stu],
    existingInvoices: [existingDec],
    target: { scope: 'single', studentId: 's1' },
    academicYear: '2026/2027',
    scopePeriod: 'full_year',
    monthlyAmount: 250000,
    dueDay: 10,
    createdBy: 'Bendahara',
    invoicePrefix: 'TAG',
    startingInvoiceSeq: 20,
    referenceDateIso: '2026-12-16',
    nowIso: '2026-12-16T08:00:00Z',
  });

  // 12 months minus existing Desember 2026 = 11 new invoices
  assert.equal(prep.newInvoices.length, 11);
  assert.equal(prep.skippedExistingCount, 1);

  const jul = prep.newInvoices.find((i) => i.period === 'Juli 2026')!;
  const jan = prep.newInvoices.find((i) => i.period === 'Januari 2027')!;
  const jun = prep.newInvoices.find((i) => i.period === 'Juni 2027')!;

  // Due dates remain per-month
  assert.equal(jul.dueDate, '2026-07-10');
  assert.equal(jul.status, 'Terlambat');
  assert.equal(jan.dueDate, '2027-01-10');
  assert.equal(jan.status, 'Belum Dibayar'); // Future month is NOT marked Terlambat!
  assert.equal(jun.dueDate, '2027-06-10');
  assert.equal(jun.status, 'Belum Dibayar');

  const { dueOrOverdue, upcoming } = splitOpenInvoicesByDueStatus(
    prep.newInvoices,
    '2026/2027',
    '2026-12-16'
  );
  // Jul, Ags, Sep, Okt, Nov 2026 (5 months) <= 2026-12-16
  assert.equal(dueOrOverdue.length, 5);
  // Jan..Jun 2027 (6 months) > 2026-12-16
  assert.equal(upcoming.length, 6);
});

test('applyBatchPaymentsToInvoices settles multiple bills across categories or full-year SPP and supports single-bill partial payment', () => {
  const baseDu: Invoice = {
    id: 'inv-du',
    invoiceNumber: 'TAG-DU-1',
    studentId: 's1',
    studentName: 'Aisyah',
    nisn: '0140001',
    className: '4A',
    category: 'Daftar Ulang',
    period: 'Daftar Ulang TA 2026/2027',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    totalAmount: 1200000,
    paidAmount: 0,
    remainingAmount: 1200000,
    dueDate: '2026-12-20',
    status: 'Belum Dibayar',
    createdBy: 'Bendahara',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  const baseSpp: Invoice = {
    ...baseDu,
    id: 'inv-spp-1',
    invoiceNumber: 'TAG-SPP-1',
    category: 'SPP',
    period: 'Desember 2026',
    totalAmount: 250000,
    paidAmount: 100000,
    remainingAmount: 150000,
    dueDate: '2026-12-10',
    status: 'Dibayar Sebagian',
  };

  // Single selection allows partial payment
  const singlePartial = applyBatchPaymentsToInvoices({
    invoices: [baseDu, baseSpp],
    selectedInvoiceIds: ['inv-du'],
    paymentAmountRaw: 500000,
    referenceDateIso: '2026-12-16',
  });
  assert.equal(singlePartial.totalPaid, 500000);
  assert.equal(singlePartial.totalRemainingAfter, 700000);
  assert.equal(singlePartial.items[0].paymentStatus, 'Dibayar Sebagian');

  // Multi selection settles all selected items cleanly
  const multiAll = applyBatchPaymentsToInvoices({
    invoices: [baseDu, baseSpp],
    selectedInvoiceIds: ['inv-du', 'inv-spp-1'],
    referenceDateIso: '2026-12-16',
  });
  assert.equal(multiAll.items.length, 2);
  assert.equal(multiAll.totalPaid, 1350000);
  assert.equal(multiAll.totalRemainingAfter, 0);
  assert.ok(multiAll.items.every((item) => item.updatedInvoice.status === 'Lunas'));

  // Mismatched custom amount for multi selection throws
  assert.throws(() =>
    applyBatchPaymentsToInvoices({
      invoices: [baseDu, baseSpp],
      selectedInvoiceIds: ['inv-du', 'inv-spp-1'],
      paymentAmountRaw: 1000000,
      referenceDateIso: '2026-12-16',
    })
  );
});

test('buildStudentAllArrearsSummaries aggregates all unpaid arrears across categories per student and formats unified WA message', () => {
  const s1 = makeTestStudent('s1', 'Ahmad Fauzan', '4A');
  const s2 = makeTestStudent('s2', 'Budi Santoso', '5A');
  const s3 = makeTestStudent('s3', 'Citra Kirana', '4A');

  const invoices: Invoice[] = [
    // s1 has prior-year SPP + current-year Daftar Ulang + current-year SPP + upcoming SPP
    {
      id: 'inv-1',
      invoiceNumber: 'TAG-1',
      studentId: 's1',
      studentName: s1.fullName,
      nisn: s1.nisn,
      className: s1.className,
      category: 'SPP',
      period: 'Juni 2026 (TA 2025/2026)',
      academicYear: '2025/2026',
      semester: 'Genap',
      totalAmount: 140000,
      paidAmount: 0,
      remainingAmount: 140000,
      dueDate: '2026-06-10',
      status: 'Terlambat',
      createdBy: 'Bendahara',
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    },
    {
      id: 'inv-2',
      invoiceNumber: 'TAG-2',
      studentId: 's1',
      studentName: s1.fullName,
      nisn: s1.nisn,
      className: s1.className,
      category: 'Daftar Ulang',
      period: 'Daftar Ulang TA 2026/2027',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      totalAmount: 1200000,
      paidAmount: 500000,
      remainingAmount: 700000,
      dueDate: '2026-12-10',
      status: 'Dibayar Sebagian',
      createdBy: 'Bendahara',
      createdAt: '2026-07-01T00:00:00Z',
      updatedAt: '2026-08-01T00:00:00Z',
    },
    {
      id: 'inv-3',
      invoiceNumber: 'TAG-3',
      studentId: 's1',
      studentName: s1.fullName,
      nisn: s1.nisn,
      className: s1.className,
      category: 'SPP',
      period: 'Desember 2026',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      totalAmount: 140000,
      paidAmount: 0,
      remainingAmount: 140000,
      dueDate: '2026-12-10',
      status: 'Terlambat',
      createdBy: 'Bendahara',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'inv-4',
      invoiceNumber: 'TAG-4',
      studentId: 's1',
      studentName: s1.fullName,
      nisn: s1.nisn,
      className: s1.className,
      category: 'SPP',
      period: 'Januari 2027',
      academicYear: '2026/2027',
      semester: 'Genap',
      totalAmount: 140000,
      paidAmount: 0,
      remainingAmount: 140000,
      dueDate: '2027-01-10',
      status: 'Belum Dibayar',
      createdBy: 'Bendahara',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    // s2 only has an upcoming invoice in Jan 2027 (not yet due on 2026-12-16)
    {
      id: 'inv-5',
      invoiceNumber: 'TAG-5',
      studentId: 's2',
      studentName: s2.fullName,
      nisn: s2.nisn,
      className: s2.className,
      category: 'SPP',
      period: 'Januari 2027',
      academicYear: '2026/2027',
      semester: 'Genap',
      totalAmount: 140000,
      paidAmount: 0,
      remainingAmount: 140000,
      dueDate: '2027-01-10',
      status: 'Belum Dibayar',
      createdBy: 'Bendahara',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    // s3 is completely Lunas
    {
      id: 'inv-6',
      invoiceNumber: 'TAG-6',
      studentId: 's3',
      studentName: s3.fullName,
      nisn: s3.nisn,
      className: s3.className,
      category: 'SPP',
      period: 'Desember 2026',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      totalAmount: 140000,
      paidAmount: 140000,
      remainingAmount: 0,
      dueDate: '2026-12-10',
      status: 'Lunas',
      createdBy: 'Bendahara',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
  ];

  const logs: WhatsAppLog[] = [
    {
      id: 'wa-old',
      studentId: 's1',
      studentName: s1.fullName,
      phone: s1.parentWhatsapp,
      messageType: 'Pengingat',
      messagePreview: 'Pesan lama',
      channel: 'Click-to-Chat',
      deliveryStatus: 'Dibuka di WhatsApp Web',
      sentByName: 'Bendahara',
      createdAt: '2026-12-01T08:00:00Z',
    },
    {
      id: 'wa-new',
      studentId: 's1',
      studentName: s1.fullName,
      phone: s1.parentWhatsapp,
      messageType: 'Tunggakan',
      messagePreview: 'Pesan terbaru',
      channel: 'Click-to-Chat',
      deliveryStatus: 'Dibuka di WhatsApp Web',
      sentByName: 'Bendahara',
      createdAt: '2026-12-12T08:00:00Z',
    },
  ];

  const dueOnlySummaries = buildStudentAllArrearsSummaries({
    students: [s1, s2, s3],
    invoices,
    activeAcademicYear: '2026/2027',
    whatsappLogs: logs,
    referenceDateIso: '2026-12-16',
    includeUpcoming: false,
  });

  // Only s1 has due/overdue arrears (s2 is upcoming only, s3 is Lunas)
  assert.equal(dueOnlySummaries.length, 1);
  const ahmad = dueOnlySummaries[0];
  assert.equal(ahmad.dueArrearsTotal, 980000); // 140k + 700k + 140k
  assert.equal(ahmad.upcomingTotal, 140000);
  assert.equal(ahmad.grandTotalRemaining, 1120000);
  assert.equal(ahmad.previousYearArrearsTotal, 140000);
  assert.equal(ahmad.lastWaLog?.id, 'wa-new');
  // Category breakdown ordered: Daftar Ulang first, then SPP
  assert.deepEqual(
    ahmad.categoryBreakdown.map((c) => c.category),
    ['Daftar Ulang', 'SPP']
  );

  // Including upcoming returns s2 as well
  const withUpcoming = buildStudentAllArrearsSummaries({
    students: [s1, s2, s3],
    invoices,
    activeAcademicYear: '2026/2027',
    whatsappLogs: logs,
    referenceDateIso: '2026-12-16',
    includeUpcoming: true,
  });
  assert.equal(withUpcoming.length, 2);

  // Filtering by class or category works
  const class5 = buildStudentAllArrearsSummaries({
    students: [s1, s2, s3],
    invoices,
    activeAcademicYear: '2026/2027',
    referenceDateIso: '2026-12-16',
    includeUpcoming: true,
    classFilter: '5A',
  });
  assert.equal(class5.length, 1);
  assert.equal(class5[0].student.id, 's2');

  // Unified WhatsApp message without upcoming lists all due categories & totals
  const msgDue = buildAllArrearsWhatsAppMessage({
    summary: ahmad,
    schoolName: "SD Islam Tahfizhul Qur'an Al Ikhlash",
    activeAcademicYear: '2026/2027',
    messageType: 'Tunggakan',
    includeUpcoming: false,
    referenceDateIso: '2026-12-16',
  });
  assert.match(msgDue, /\*Daftar Ulang\*/);
  assert.match(msgDue, /\*SPP\*/);
  assert.match(msgDue, /Tunggakan TA 2025\/2026/);
  assert.match(msgDue, /Rp980\.000/);
  assert.match(msgDue, /jadwal tagihan bulan mendatang/i);

  // Unified WhatsApp message with upcoming includes Januari 2027 & grand total Rp1.120.000
  const msgAll = buildAllArrearsWhatsAppMessage({
    summary: ahmad,
    schoolName: "SD Islam Tahfizhul Qur'an Al Ikhlash",
    activeAcademicYear: '2026/2027',
    messageType: 'Tunggakan',
    includeUpcoming: true,
    referenceDateIso: '2026-12-16',
  });
  assert.match(msgAll, /Januari 2027/);
  assert.match(msgAll, /Rp1\.120\.000/);
});

test('computeReportDateRange handles semester year bounds, clamping, and opening balance boundaries accurately', () => {
  const ganjil2026 = computeReportDateRange({
    reportType: 'semester',
    filterMonth: '2026-12',
    filterSemester: 'Ganjil',
    filterYear: '2026',
  });
  assert.equal(ganjil2026.safeYear, 2026);
  assert.equal(ganjil2026.startBound, '2026-07-01');
  assert.equal(ganjil2026.endBound, '2026-12-31');
  assert.equal(ganjil2026.matchesDate('2026-07-15'), true);
  assert.equal(ganjil2026.matchesDate('2026-12-31'), true);
  assert.equal(ganjil2026.matchesDate('2025-12-15'), false);
  assert.equal(ganjil2026.matchesDate('2026-06-30'), false);

  const genap2026 = computeReportDateRange({
    reportType: 'semester',
    filterMonth: '2026-03',
    filterSemester: 'Genap',
    filterYear: '2026',
    dateStart: '2026-02-01',
    dateEnd: '2026-08-01',
  });
  assert.equal(genap2026.startBound, '2026-02-01');
  assert.equal(genap2026.endBound, '2026-06-30');
  assert.equal(genap2026.matchesDate('2026-01-20'), false);
  assert.equal(genap2026.matchesDate('2026-03-10'), true);
  assert.equal(genap2026.matchesDate('2026-07-05'), false);

  const feb2026 = computeReportDateRange({
    reportType: 'bulanan',
    filterMonth: '2026-02',
    filterSemester: 'Genap',
    filterYear: '2026',
  });
  assert.equal(feb2026.startBound, '2026-02-01');
  assert.equal(feb2026.endBound, '2026-02-28');
  assert.equal(feb2026.matchesDate('2026-02-28'), true);
  assert.equal(feb2026.matchesDate('2026-03-01'), false);
});

test('computeInvoiceStatus transitions accurately on payment reversal and settings:export stays Admin-only', () => {
  // Full reversal of overdue invoice reverts to Terlambat rather than Belum Dibayar
  assert.equal(computeInvoiceStatus(250000, 0, '2025-11-10', '2026-12-16'), 'Terlambat');
  // Full reversal of future invoice reverts to Belum Dibayar
  assert.equal(computeInvoiceStatus(250000, 0, '2099-01-10', '2026-12-16'), 'Belum Dibayar');
  // Partial reversal reverts to Dibayar Sebagian
  assert.equal(computeInvoiceStatus(250000, 100000, '2025-11-10', '2026-12-16'), 'Dibayar Sebagian');
  // Settled remains Lunas
  assert.equal(computeInvoiceStatus(250000, 250000, '2025-11-10', '2026-12-16'), 'Lunas');

  assert.equal(canPerformAction('administrator', 'settings', 'export'), true);
  assert.equal(canPerformAction('bendahara', 'settings', 'export'), false);
});

test('safeReadJson handles valid JSON, empty responses, and HTML responses cleanly without Unexpected end of JSON input', async () => {
  const validRes = new Response(JSON.stringify({ ok: true, token: 'abc' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const parsed = await safeReadJson<{ ok: boolean; token: string }>(validRes);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.token, 'abc');

  const emptyErrorRes = new Response('', { status: 404 });
  await assert.rejects(
    () => safeReadJson(emptyErrorRes),
    /Server merespons status 404 tanpa data/
  );

  const htmlFallbackRes = new Response('<!doctype html><html><body>Not Found</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => safeReadJson(htmlFallbackRes),
    /mengembalikan halaman HTML/
  );
});

test('validateUserAccountPayload enforces unique username/email, format, and password length rules', () => {
  const existing = [
    { id: 'u1', username: 'admin', email: 'admin@alikhlash.sch.id' },
    { id: 'u2', username: 'bendahara', email: 'bendahara@alikhlash.sch.id' },
  ];

  const dupUser = validateUserAccountPayload({
    mode: 'create',
    existingUsers: existing,
    username: 'ADMIN',
    displayName: 'Admin Kedua',
    role: 'administrator',
    password: 'Password123!',
  });
  assert.equal(dupUser.ok, false);

  const dupEmail = validateUserAccountPayload({
    mode: 'create',
    existingUsers: existing,
    username: 'bendahara2',
    displayName: 'Bendahara 2',
    email: 'BENDahara@alikhlash.sch.id',
    role: 'bendahara',
    password: 'Password123!',
  });
  assert.equal(dupEmail.ok, false);

  const editOk = validateUserAccountPayload({
    mode: 'edit',
    existingUsers: existing,
    targetUserId: 'u2',
    username: 'bendahara',
    displayName: 'Ibu Siti Aminah',
    email: 'bendahara@alikhlash.sch.id',
    role: 'bendahara',
    password: '',
  });
  assert.equal(editOk.ok, true);
  if (editOk.ok) {
    assert.equal(editOk.password, undefined);
  }
});

test('validateUserDeleteOrDemote protects self-account and the last active administrator', () => {
  const onlyOneAdmin = [
    { id: 'u1', role: 'administrator' as const, isActive: true },
    { id: 'u2', role: 'bendahara' as const, isActive: true },
  ];

  const delSelf = validateUserDeleteOrDemote({
    action: 'delete',
    actorUserId: 'u1',
    targetUser: onlyOneAdmin[0],
    allUsers: onlyOneAdmin,
  });
  assert.equal(delSelf.ok, false);

  const delLastAdmin = validateUserDeleteOrDemote({
    action: 'delete',
    actorUserId: 'u-other',
    targetUser: onlyOneAdmin[0],
    allUsers: onlyOneAdmin,
  });
  assert.equal(delLastAdmin.ok, false);

  const delBendahara = validateUserDeleteOrDemote({
    action: 'delete',
    actorUserId: 'u1',
    targetUser: onlyOneAdmin[1],
    allUsers: onlyOneAdmin,
  });
  assert.equal(delBendahara.ok, true);

  const twoAdmins = [
    ...onlyOneAdmin,
    { id: 'u3', role: 'administrator' as const, isActive: true },
  ];
  const demoteSecond = validateUserDeleteOrDemote({
    action: 'edit',
    actorUserId: 'u1',
    targetUser: twoAdmins[2],
    nextRole: 'bendahara',
    nextIsActive: true,
    allUsers: twoAdmins,
  });
  assert.equal(demoteSecond.ok, true);
});

test('validateStudentDeletion blocks paid history, requires cascade for unpaid bills, and allows clean deletion', () => {
  const student = makeTestStudent('stu-del-1', 'Rafa Azhar', '2A');

  const paidInvoice: Invoice = {
    id: 'inv-paid-1',
    invoiceNumber: 'TAG-001',
    studentId: student.id,
    studentName: student.fullName,
    nisn: student.nisn,
    className: '2A',
    category: 'SPP',
    period: 'Juli 2026',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    totalAmount: 250000,
    paidAmount: 100000,
    remainingAmount: 150000,
    dueDate: '2026-07-10',
    status: 'Dibayar Sebagian',
    createdBy: 'Admin',
    createdAt: '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-05T00:00:00Z',
  };

  const unpaidInvoice: Invoice = {
    ...paidInvoice,
    id: 'inv-unpaid-1',
    invoiceNumber: 'TAG-002',
    paidAmount: 0,
    remainingAmount: 250000,
    status: 'Belum Dibayar',
  };

  // Blocked if student has paid invoice
  const blockedPaid = validateStudentDeletion({
    student,
    invoices: [paidInvoice],
    incomeTransactions: [],
  });
  assert.equal(blockedPaid.ok, false);
  if (!blockedPaid.ok) {
    assert.equal(blockedPaid.reason, 'has_payments');
  }

  // Requires cascade confirmation if unpaid invoice exists
  const needsCascade = validateStudentDeletion({
    student,
    invoices: [unpaidInvoice],
    incomeTransactions: [],
    cascadeUnpaidInvoices: false,
  });
  assert.equal(needsCascade.ok, false);
  if (!needsCascade.ok) {
    assert.equal(needsCascade.reason, 'has_unpaid_invoices');
    assert.equal(needsCascade.unpaidCount, 1);
  }

  // Allowed when cascadeUnpaidInvoices is true (or cancelled tx only)
  const cancelledTx: IncomeTransaction = {
    id: 'tx-c-1',
    txNumber: 'MSK-C1',
    txDate: '2026-07-05',
    studentId: student.id,
    studentName: student.fullName,
    category: 'SPP',
    period: 'Juli 2026',
    billAmount: 250000,
    paidAmount: 100000,
    remainingAfter: 150000,
    paymentMethod: 'Tunai',
    notes: '',
    officerName: 'Bendahara',
    officerId: 'u2',
    status: 'Dibatalkan',
    receiptNumber: 'KWT-C1',
    createdAt: '2026-07-05T00:00:00Z',
  };

  const allowedCascade = validateStudentDeletion({
    student,
    invoices: [unpaidInvoice],
    incomeTransactions: [cancelledTx],
    cascadeUnpaidInvoices: true,
  });
  assert.equal(allowedCascade.ok, true);
  if (allowedCascade.ok) {
    assert.deepEqual(allowedCascade.unpaidInvoiceIds, ['inv-unpaid-1']);
  }
});

test('mutateStringMasterList supports add, edit, delete with duplicate and non-empty safeguards', () => {
  const classes = ['1A', '2A'];

  const added = mutateStringMasterList({
    items: classes,
    action: 'add',
    value: '3A',
    label: 'kelas',
  });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  assert.deepEqual(added.items, ['1A', '2A', '3A']);

  const dup = mutateStringMasterList({
    items: added.items,
    action: 'add',
    value: ' 2a ',
    label: 'kelas',
  });
  assert.equal(dup.ok, false);

  const edited = mutateStringMasterList({
    items: added.items,
    action: 'edit',
    targetValue: '3A',
    nextValue: '3B',
    label: 'kelas',
  });
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  assert.deepEqual(edited.items, ['1A', '2A', '3B']);

  const deleted = mutateStringMasterList({
    items: ['1A', '2A'],
    action: 'delete',
    targetValue: '2A',
    label: 'kelas',
  });
  assert.equal(deleted.ok, true);
  if (!deleted.ok) return;
  assert.deepEqual(deleted.items, ['1A']);

  const deleteLast = mutateStringMasterList({
    items: ['1A'],
    action: 'delete',
    targetValue: '1A',
    label: 'kelas',
  });
  assert.equal(deleteLast.ok, false);
});

test('audit_logs RBAC permission is restricted strictly to Administrator', () => {
  assert.equal(canPerformAction('administrator', 'audit_logs', 'read'), true);
  assert.equal(canPerformAction('administrator', 'audit_logs', 'export'), true);
  assert.equal(canPerformAction('bendahara', 'audit_logs', 'read'), false);
  assert.equal(canPerformAction('bendahara', 'audit_logs', 'export'), false);
  assert.equal(canPerformAction('komite', 'audit_logs', 'read'), false);
  assert.equal(canPerformAction('siswa', 'audit_logs', 'read'), false);
});

test('applyIncomeTransactionEdit and applyIncomeTransactionDeletion keep linked invoice balances accurate', () => {
  const invoice: Invoice = {
    id: 'inv-ed-1',
    invoiceNumber: 'TAG-ED-1',
    studentId: 's1',
    studentName: 'Ahmad',
    nisn: '0140001',
    className: '4A',
    category: 'SPP',
    period: 'Desember 2026',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    totalAmount: 250000,
    paidAmount: 100000,
    remainingAmount: 150000,
    dueDate: '2026-12-10',
    status: 'Dibayar Sebagian',
    createdBy: 'Bendahara',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  const tx: IncomeTransaction = {
    id: 'inc-ed-1',
    txNumber: 'MSK-ED-1',
    txDate: '2026-12-05',
    studentId: 's1',
    studentName: 'Ahmad',
    invoiceId: 'inv-ed-1',
    category: 'SPP',
    period: 'Desember 2026',
    billAmount: 250000,
    paidAmount: 100000,
    remainingAfter: 150000,
    paymentMethod: 'Tunai',
    notes: 'Cicilan 1',
    officerName: 'Bendahara',
    officerId: 'u2',
    status: 'Dibayar Sebagian',
    receiptNumber: 'KWT-ED-1',
    createdAt: '2026-12-05T00:00:00Z',
  };

  // Overpaying invoice throws
  assert.throws(() =>
    applyIncomeTransactionEdit({
      transaction: tx,
      linkedInvoice: invoice,
      updates: { paidAmount: 300000 },
      referenceDateIso: '2026-12-16',
    })
  );

  // Editing to full amount settles invoice
  const settled = applyIncomeTransactionEdit({
    transaction: tx,
    linkedInvoice: invoice,
    updates: {
      paidAmount: 250000,
      paymentMethod: 'Transfer Bank',
      txDate: '2026-12-06',
      notes: 'Dilunasi setelah koreksi',
    },
    referenceDateIso: '2026-12-16',
  });
  assert.equal(settled.updatedTransaction.paidAmount, 250000);
  assert.equal(settled.updatedTransaction.remainingAfter, 0);
  assert.equal(settled.updatedTransaction.status, 'Lunas');
  assert.equal(settled.updatedTransaction.paymentMethod, 'Transfer Bank');
  assert.equal(settled.updatedInvoice?.paidAmount, 250000);
  assert.equal(settled.updatedInvoice?.remainingAmount, 0);
  assert.equal(settled.updatedInvoice?.status, 'Lunas');

  // Deleting settled payment rolls invoice back cleanly
  const deleted = applyIncomeTransactionDeletion({
    targetId: tx.id,
    incomeTransactions: [settled.updatedTransaction],
    invoices: [settled.updatedInvoice!],
    referenceDateIso: '2026-12-16',
  });
  assert.equal(deleted.incomeTransactions.length, 0);
  assert.equal(deleted.invoices[0].paidAmount, 0);
  assert.equal(deleted.invoices[0].remainingAmount, 250000);
  assert.equal(deleted.invoices[0].status, 'Terlambat');
});

test('applyExpenseTransactionEdit updates fields and protects cancelled expense amounts', () => {
  const exp: ExpenseTransaction = {
    id: 'exp-ed-1',
    txNumber: 'KLR-ED-1',
    txDate: '2026-12-05',
    category: 'Operasional',
    recipientName: 'Toko Buku',
    description: 'Beli spidol',
    amount: 50000,
    paymentMethod: 'Tunai',
    fundingSource: 'Kas Utama Sekolah',
    proofImage: 'data:image/png;base64,AAA',
    officerName: 'Bendahara',
    officerId: 'u2',
    notes: '',
    status: 'Sah',
    createdAt: '2026-12-05T00:00:00Z',
  };

  const edited = applyExpenseTransactionEdit({
    expense: exp,
    updates: {
      amount: 75000,
      recipientName: 'Toko ATK Berkah',
      description: 'Beli spidol dan penghapus papan',
      paymentMethod: 'QRIS',
      proofImage: null,
    },
  });
  assert.equal(edited.amount, 75000);
  assert.equal(edited.recipientName, 'Toko ATK Berkah');
  assert.equal(edited.paymentMethod, 'QRIS');
  assert.equal(edited.proofImage, undefined);

  assert.throws(() =>
    applyExpenseTransactionEdit({
      expense: { ...exp, status: 'Dibatalkan' },
      updates: { amount: 90000 },
    })
  );
});

test('clearFinancialCollections clears scoped collections while preserving ledger consistency', () => {
  const invoice: Invoice = {
    id: 'inv-c1',
    invoiceNumber: 'TAG-C1',
    studentId: 's1',
    studentName: 'Ahmad',
    nisn: '0140001',
    className: '4A',
    category: 'SPP',
    period: 'Desember 2026',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    totalAmount: 250000,
    paidAmount: 250000,
    remainingAmount: 0,
    dueDate: '2026-12-10',
    status: 'Lunas',
    createdBy: 'Admin',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-05T00:00:00Z',
  };
  const rule: RecurringBillingRule = {
    id: 'rec-c1',
    category: 'SPP',
    frequency: 'monthly',
    generateMode: 'auto_monthly',
    scope: 'all',
    amount: 250000,
    dueDay: 10,
    startYearMonth: '2026-12',
    isActive: true,
    createdBy: 'Admin',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  const inc: IncomeTransaction = {
    id: 'inc-c1',
    txNumber: 'MSK-C1',
    txDate: '2026-12-05',
    studentId: 's1',
    studentName: 'Ahmad',
    invoiceId: 'inv-c1',
    category: 'SPP',
    period: 'Desember 2026',
    billAmount: 250000,
    paidAmount: 250000,
    remainingAfter: 0,
    paymentMethod: 'Tunai',
    notes: '',
    officerName: 'Admin',
    officerId: 'u1',
    status: 'Lunas',
    receiptNumber: 'KWT-C1',
    createdAt: '2026-12-05T00:00:00Z',
  };
  const exp: ExpenseTransaction = {
    id: 'exp-c1',
    txNumber: 'KLR-C1',
    txDate: '2026-12-05',
    category: 'Operasional',
    recipientName: 'PLN',
    description: 'Listrik',
    amount: 100000,
    paymentMethod: 'Tunai',
    fundingSource: 'Kas Utama Sekolah',
    officerName: 'Admin',
    officerId: 'u1',
    notes: '',
    status: 'Sah',
    createdAt: '2026-12-05T00:00:00Z',
  };
  const adj: CashAdjustment = {
    id: 'adj-c1',
    adjNumber: 'KOR-C1',
    adjDate: '2026-12-01',
    type: 'Saldo Awal',
    signedAmount: 1000000,
    reason: 'Saldo Awal',
    notes: '',
    officerId: 'u1',
    officerName: 'Admin',
    approvedByAdmin: true,
    createdAt: '2026-12-01T00:00:00Z',
  };

  // Clearing invoices clears recurringRules & detaches invoiceId on income
  const clearedInv = clearFinancialCollections({
    scope: 'invoices',
    invoices: [invoice],
    recurringRules: [rule],
    incomeTransactions: [inc],
    expenseTransactions: [exp],
    cashAdjustments: [adj],
  });
  assert.equal(clearedInv.invoices.length, 0);
  assert.equal(clearedInv.recurringRules.length, 0);
  assert.equal(clearedInv.incomeTransactions.length, 1);
  assert.equal(clearedInv.incomeTransactions[0].invoiceId, undefined);

  // Clearing income resets invoice paidAmount back to 0
  const clearedInc = clearFinancialCollections({
    scope: 'income',
    invoices: [invoice],
    recurringRules: [rule],
    incomeTransactions: [inc],
    expenseTransactions: [exp],
    cashAdjustments: [adj],
    referenceDateIso: '2026-12-16',
  });
  assert.equal(clearedInc.incomeTransactions.length, 0);
  assert.equal(clearedInc.invoices[0].paidAmount, 0);
  assert.equal(clearedInc.invoices[0].remainingAmount, 250000);
  assert.equal(clearedInc.invoices[0].status, 'Terlambat');

  // Clearing reports empties all 5 collections
  const clearedReports = clearFinancialCollections({
    scope: 'reports',
    invoices: [invoice],
    recurringRules: [rule],
    incomeTransactions: [inc],
    expenseTransactions: [exp],
    cashAdjustments: [adj],
  });
  assert.equal(clearedReports.invoices.length, 0);
  assert.equal(clearedReports.recurringRules.length, 0);
  assert.equal(clearedReports.incomeTransactions.length, 0);
  assert.equal(clearedReports.expenseTransactions.length, 0);
  assert.equal(clearedReports.cashAdjustments.length, 0);
});

