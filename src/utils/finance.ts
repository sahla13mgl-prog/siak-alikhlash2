import type {
  BillingTargetScope,
  CashAdjustment,
  ExpenseTransaction,
  IncomeTransaction,
  Invoice,
  InvoiceStatus,
  NotificationItem,
  PaymentMethod,
  RecurringBillingRule,
  Student,
  UserRole,
  WhatsAppLog,
} from '../types';

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function toSafeIntegerRupiah(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9-]/g, '');
    const parsed = Number.parseInt(cleaned, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function formatRupiah(amount: number): string {
  const intVal = Math.round(Number.isFinite(amount) ? amount : 0);
  const absFormatted = Math.abs(intVal)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return intVal < 0 ? `-Rp${absFormatted}` : `Rp${absFormatted}`;
}

export function formatTanggalIndonesia(dateInput: string | Date): string {
  const date =
    typeof dateInput === 'string'
      ? new Date(dateInput.length === 10 ? `${dateInput}T00:00:00` : dateInput)
      : dateInput;

  if (Number.isNaN(date.getTime())) {
    return typeof dateInput === 'string' ? dateInput : '-';
  }

  const day = String(date.getDate()).padStart(2, '0');
  const month = MONTHS_ID[date.getMonth()] || 'Januari';
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

export function calculateCashSummary(
  incomeTransactions: Pick<IncomeTransaction, 'paidAmount' | 'status'>[],
  expenseTransactions: Pick<ExpenseTransaction, 'amount' | 'status'>[],
  cashAdjustments: Pick<CashAdjustment, 'signedAmount' | 'type'>[],
  openingBalanceOverride?: number
): {
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  netAdjustment: number;
  endingBalance: number;
} {
  const openingFromAdj = cashAdjustments
    .filter((a) => a.type === 'Saldo Awal')
    .reduce((sum, a) => sum + toSafeIntegerRupiah(a.signedAmount), 0);

  const openingBalance =
    openingBalanceOverride !== undefined
      ? toSafeIntegerRupiah(openingBalanceOverride)
      : openingFromAdj;

  const totalIncome = incomeTransactions
    .filter((tx) => tx.status !== 'Dibatalkan')
    .reduce((sum, tx) => sum + toSafeIntegerRupiah(tx.paidAmount), 0);

  const totalExpense = expenseTransactions
    .filter((tx) => tx.status !== 'Dibatalkan')
    .reduce((sum, tx) => sum + toSafeIntegerRupiah(tx.amount), 0);

  const netAdjustment = cashAdjustments
    .filter((a) => a.type !== 'Saldo Awal')
    .reduce((sum, a) => sum + toSafeIntegerRupiah(a.signedAmount), 0);

  const endingBalance = openingBalance + totalIncome - totalExpense + netAdjustment;

  return {
    openingBalance,
    totalIncome,
    totalExpense,
    netAdjustment,
    endingBalance,
  };
}

export function calculateTotalArrears(
  invoices: Pick<Invoice, 'totalAmount' | 'paidAmount' | 'status'>[]
): number {
  return invoices.reduce((sum, inv) => {
    const remaining = Math.max(
      0,
      toSafeIntegerRupiah(inv.totalAmount) - toSafeIntegerRupiah(inv.paidAmount)
    );
    return sum + remaining;
  }, 0);
}

export function computeInvoiceStatus(
  totalAmount: number,
  paidAmount: number,
  dueDateIso: string,
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): InvoiceStatus {
  const total = toSafeIntegerRupiah(totalAmount);
  const paid = toSafeIntegerRupiah(paidAmount);

  if (paid >= total && total > 0) {
    return 'Lunas';
  }
  if (paid > 0 && paid < total) {
    return 'Dibayar Sebagian';
  }
  if (dueDateIso && referenceDateIso > dueDateIso) {
    return 'Terlambat';
  }
  return 'Belum Dibayar';
}

export function applyPartialPaymentToInvoice(
  invoice: Invoice,
  paymentAmountRaw: number,
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): {
  updatedInvoice: Invoice;
  appliedAmount: number;
  remainingAfter: number;
  paymentStatus: 'Dibayar Sebagian' | 'Lunas';
} {
  const paymentAmount = toSafeIntegerRupiah(paymentAmountRaw);
  if (paymentAmount <= 0) {
    throw new Error('Nominal pembayaran harus lebih dari Rp0.');
  }

  const currentRemaining = Math.max(0, invoice.totalAmount - invoice.paidAmount);
  if (currentRemaining <= 0 || invoice.status === 'Lunas') {
    throw new Error('Tagihan ini sudah berstatus Lunas.');
  }
  if (paymentAmount > currentRemaining) {
    throw new Error(
      `Nominal pembayaran (${formatRupiah(paymentAmount)}) melebihi sisa tagihan (${formatRupiah(currentRemaining)}).`
    );
  }

  const nextPaid = invoice.paidAmount + paymentAmount;
  const remainingAfter = Math.max(0, invoice.totalAmount - nextPaid);
  const nextStatus = computeInvoiceStatus(
    invoice.totalAmount,
    nextPaid,
    invoice.dueDate,
    referenceDateIso
  );

  const updatedInvoice: Invoice = {
    ...invoice,
    paidAmount: nextPaid,
    remainingAmount: remainingAfter,
    status: nextStatus,
    updatedAt: new Date().toISOString(),
  };

  return {
    updatedInvoice,
    appliedAmount: paymentAmount,
    remainingAfter,
    paymentStatus: remainingAfter === 0 ? 'Lunas' : 'Dibayar Sebagian',
  };
}

export function hasDuplicateInvoice(
  invoices: Pick<Invoice, 'studentId' | 'category' | 'period' | 'academicYear'>[],
  studentId: string,
  category: string,
  period: string,
  academicYear?: string
): boolean {
  const normCat = category.trim().toLowerCase();
  const normPeriod = period.trim().toLowerCase();
  return invoices.some(
    (inv) =>
      inv.studentId === studentId &&
      inv.category.trim().toLowerCase() === normCat &&
      inv.period.trim().toLowerCase() === normPeriod &&
      (!academicYear || inv.academicYear === academicYear)
  );
}

export function findMatchingDuplicateInvoice<
  T extends Pick<Invoice, 'id' | 'studentId' | 'category' | 'period' | 'academicYear'>
>(
  invoices: T[],
  candidate: {
    studentId: string;
    category: string;
    period: string;
    academicYear?: string;
    excludeInvoiceId?: string;
  }
): T | undefined {
  const normCat = candidate.category.trim().toLowerCase();
  const normPeriod = candidate.period.trim().toLowerCase();
  const isAnnualDaftarUlang =
    normCat === 'daftar ulang' && !normPeriod.startsWith('cicilan');

  return invoices.find((inv) => {
    if (candidate.excludeInvoiceId && inv.id === candidate.excludeInvoiceId) {
      return false;
    }
    if (inv.studentId !== candidate.studentId) return false;
    if (inv.category.trim().toLowerCase() !== normCat) return false;
    if (candidate.academicYear && inv.academicYear !== candidate.academicYear) {
      return false;
    }
    const invPeriod = inv.period.trim().toLowerCase();
    if (invPeriod === normPeriod) return true;
    if (isAnnualDaftarUlang && !invPeriod.startsWith('cicilan')) {
      return true;
    }
    return false;
  });
}

export function applyInvoiceEdits(
  invoice: Invoice,
  updates: {
    category?: string;
    period?: string;
    academicYear?: string;
    semester?: 'Ganjil' | 'Genap';
    totalAmount?: number;
    dueDate?: string;
  },
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): Invoice {
  const nextCategory = updates.category !== undefined ? updates.category.trim() : invoice.category;
  const nextPeriod = updates.period !== undefined ? updates.period.trim() : invoice.period;
  const nextAcademicYear =
    updates.academicYear !== undefined ? updates.academicYear.trim() : invoice.academicYear;
  const nextSemester = updates.semester || invoice.semester;
  const nextDueDate = updates.dueDate !== undefined ? updates.dueDate.trim() : invoice.dueDate;
  const nextTotal =
    updates.totalAmount !== undefined
      ? toSafeIntegerRupiah(updates.totalAmount)
      : invoice.totalAmount;

  if (!nextCategory || !nextPeriod || !nextDueDate) {
    throw new Error('Jenis tagihan, periode, dan tanggal jatuh tempo wajib diisi.');
  }
  if (nextTotal <= 0) {
    throw new Error('Nominal tagihan harus lebih dari Rp0.');
  }
  if (nextTotal < invoice.paidAmount) {
    throw new Error(
      `Nominal tagihan (${formatRupiah(nextTotal)}) tidak boleh lebih kecil dari jumlah yang sudah dibayar (${formatRupiah(invoice.paidAmount)}).`
    );
  }

  const remainingAmount = Math.max(0, nextTotal - invoice.paidAmount);
  const status = computeInvoiceStatus(nextTotal, invoice.paidAmount, nextDueDate, referenceDateIso);

  return {
    ...invoice,
    category: nextCategory,
    period: nextPeriod,
    academicYear: nextAcademicYear,
    semester: nextSemester,
    totalAmount: nextTotal,
    remainingAmount,
    dueDate: nextDueDate,
    status,
    updatedAt: new Date().toISOString(),
  };
}

export function validateInvoiceDeletion(
  invoice: Pick<Invoice, 'invoiceNumber' | 'paidAmount'>
): void {
  if (toSafeIntegerRupiah(invoice.paidAmount) > 0) {
    throw new Error(
      `Tagihan ${invoice.invoiceNumber} sudah memiliki pembayaran sebesar ${formatRupiah(invoice.paidAmount)}. Batalkan transaksi pembayaran terlebih dahulu sebelum menghapus tagihan.`
    );
  }
}

export function normalizeWhatsAppNumber(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

export function buildWhatsAppClickToChatUrl(phone: string, message: string): string {
  const normalized = normalizeWhatsAppNumber(phone);
  if (!normalized) return '';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function renderWhatsAppTemplate(
  template: string,
  vars: Record<string, string>
): string {
  let output = template;
  for (const [key, val] of Object.entries(vars)) {
    output = output.split(`[${key}]`).join(val);
  }
  return output;
}

export function computeCosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export type PermissionResource =
  | 'dashboard'
  | 'school_profile'
  | 'employees'
  | 'students'
  | 'invoices'
  | 'income'
  | 'expense'
  | 'cash_adjustment'
  | 'reports'
  | 'audit_logs'
  | 'settings'
  | 'users'
  | 'whatsapp';

export type PermissionAction = 'read' | 'write' | 'delete' | 'export';

export function canPerformAction(
  role: UserRole,
  resource: PermissionResource,
  action: PermissionAction
): boolean {
  if (role === 'administrator') {
    return true;
  }

  if (role === 'bendahara') {
    if (resource === 'settings' || resource === 'users') {
      return action === 'read';
    }
    if (resource === 'audit_logs') {
      return false;
    }
    if (resource === 'school_profile') {
      return action === 'read';
    }
    return true;
  }

  if (role === 'komite') {
    if (action !== 'read' && action !== 'export') {
      return false;
    }
    return (
      resource === 'dashboard' ||
      resource === 'reports' ||
      resource === 'invoices' ||
      resource === 'income' ||
      resource === 'expense' ||
      resource === 'cash_adjustment' ||
      resource === 'school_profile'
    );
  }

  if (role === 'siswa') {
    if (action !== 'read' && action !== 'export') {
      return false;
    }
    return (
      resource === 'dashboard' ||
      resource === 'invoices' ||
      resource === 'income' ||
      resource === 'school_profile'
    );
  }

  return false;
}

export interface StudentCategoryLedgerRow {
  student: Student;
  previousYearArrears: number;
  previousYearInvoices: Invoice[];
  currentYearTotalBill: number;
  currentYearPaid: number;
  currentYearRemaining: number;
  currentYearInvoices: Invoice[];
  totalPaidAllYears: number;
  totalRemainingAllYears: number;
  dueNowRemaining: number;
  upcomingRemaining: number;
  dueNowCount: number;
  upcomingCount: number;
  nextPayableInvoice: Invoice | null;
  payments: IncomeTransaction[];
  overallStatus: 'Lunas' | 'Ada Tunggakan' | 'Belum Lunas' | 'Belum Ada Tagihan';
}

export function getAcademicStartYear(academicYear: string): number {
  const match = academicYear.match(/\d{4}/);
  return match ? Number.parseInt(match[0], 10) : 0;
}

export function buildStudentCategoryLedger(
  students: Student[],
  invoices: Invoice[],
  incomeTransactions: IncomeTransaction[],
  category: 'Daftar Ulang' | 'SPP',
  activeAcademicYear: string
): StudentCategoryLedgerRow[] {
  const normCat = category.trim().toLowerCase();
  const activeStart = getAcademicStartYear(activeAcademicYear);

  return students.map((student) => {
    const stuInvoices = invoices.filter(
      (inv) =>
        inv.studentId === student.id && inv.category.trim().toLowerCase() === normCat
    );

    const previousYearInvoices = stuInvoices
      .filter((inv) => {
        const invStart = getAcademicStartYear(inv.academicYear);
        return activeStart > 0 && invStart > 0
          ? invStart < activeStart
          : inv.academicYear !== activeAcademicYear;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const currentYearInvoices = stuInvoices
      .filter((inv) => !previousYearInvoices.some((p) => p.id === inv.id))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const previousYearArrears = previousYearInvoices.reduce(
      (sum, inv) => sum + Math.max(0, toSafeIntegerRupiah(inv.remainingAmount)),
      0
    );

    const currentYearTotalBill = currentYearInvoices.reduce(
      (sum, inv) => sum + toSafeIntegerRupiah(inv.totalAmount),
      0
    );

    const currentYearPaid = currentYearInvoices.reduce(
      (sum, inv) => sum + toSafeIntegerRupiah(inv.paidAmount),
      0
    );

    const currentYearRemaining = currentYearInvoices.reduce(
      (sum, inv) => sum + Math.max(0, toSafeIntegerRupiah(inv.remainingAmount)),
      0
    );

    const payments = incomeTransactions
      .filter(
        (tx) =>
          tx.studentId === student.id &&
          tx.status !== 'Dibatalkan' &&
          tx.category.trim().toLowerCase() === normCat
      )
      .sort((a, b) => b.txDate.localeCompare(a.txDate));

    const unlinkedDirectPaid = payments
      .filter((tx) => !tx.invoiceId)
      .reduce((sum, tx) => sum + toSafeIntegerRupiah(tx.paidAmount), 0);

    const totalPaidFromInvoices = stuInvoices.reduce(
      (sum, inv) => sum + toSafeIntegerRupiah(inv.paidAmount),
      0
    );

    const totalPaidAllYears = totalPaidFromInvoices + unlinkedDirectPaid;
    const totalRemainingAllYears = previousYearArrears + currentYearRemaining;

    const todayIso = new Date().toISOString().slice(0, 10);
    const openInvoices = [...previousYearInvoices, ...currentYearInvoices].filter(
      (i) => i.remainingAmount > 0
    );
    const dueInvoices = openInvoices.filter((i) =>
      isInvoiceDueOrOverdue(i, activeAcademicYear, todayIso)
    );
    const upcomingInvoices = openInvoices.filter(
      (i) => !isInvoiceDueOrOverdue(i, activeAcademicYear, todayIso)
    );

    const dueNowRemaining = dueInvoices.reduce(
      (sum, inv) => sum + Math.max(0, toSafeIntegerRupiah(inv.remainingAmount)),
      0
    );
    const upcomingRemaining = upcomingInvoices.reduce(
      (sum, inv) => sum + Math.max(0, toSafeIntegerRupiah(inv.remainingAmount)),
      0
    );

    const unpaidSorted = [...dueInvoices, ...upcomingInvoices];
    const nextPayableInvoice = unpaidSorted[0] || null;

    let overallStatus: StudentCategoryLedgerRow['overallStatus'] = 'Belum Ada Tagihan';
    if (stuInvoices.length > 0) {
      if (totalRemainingAllYears === 0) {
        overallStatus = 'Lunas';
      } else if (
        previousYearArrears > 0 ||
        stuInvoices.some((i) => i.status === 'Terlambat' && i.remainingAmount > 0)
      ) {
        overallStatus = 'Ada Tunggakan';
      } else {
        overallStatus = 'Belum Lunas';
      }
    }

    return {
      student,
      previousYearArrears,
      previousYearInvoices,
      currentYearTotalBill,
      currentYearPaid,
      currentYearRemaining,
      currentYearInvoices,
      totalPaidAllYears,
      totalRemainingAllYears,
      dueNowRemaining,
      upcomingRemaining,
      dueNowCount: dueInvoices.length,
      upcomingCount: upcomingInvoices.length,
      nextPayableInvoice,
      payments,
      overallStatus,
    };
  });
}

export function extractGradeLevel(className: string): string {
  const trimmed = String(className || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^\d+/);
  return match ? match[0] : trimmed;
}

export function getAvailableGradeLevels(classes: string[]): string[] {
  const levels = new Set<string>();
  for (const cls of classes) {
    const level = extractGradeLevel(cls);
    if (level) levels.add(level);
  }
  return Array.from(levels).sort((a, b) => {
    const numA = Number.parseInt(a, 10);
    const numB = Number.parseInt(b, 10);
    if (Number.isFinite(numA) && Number.isFinite(numB)) return numA - numB;
    return a.localeCompare(b);
  });
}

export function filterStudentsByBillingScope(
  students: Student[],
  target: {
    scope: BillingTargetScope;
    studentId?: string;
    gradeLevel?: string;
    className?: string;
  },
  activeOnly: boolean = true
): Student[] {
  const pool = activeOnly ? students.filter((s) => s.status === 'Aktif') : students;
  if (target.scope === 'single') {
    return pool.filter((s) => s.id === target.studentId);
  }
  if (target.scope === 'grade') {
    const normGrade = extractGradeLevel(target.gradeLevel || '');
    return pool.filter((s) => extractGradeLevel(s.className) === normGrade);
  }
  if (target.scope === 'class') {
    return pool.filter((s) => s.className === target.className);
  }
  return pool;
}

function parseYearMonthParts(yearMonth: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || '').trim());
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null;
  }
  return { year, month };
}

function formatYearMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function compareYearMonth(a: string, b: string): number {
  const pa = parseYearMonthParts(a);
  const pb = parseYearMonthParts(b);
  if (!pa || !pb) return a.localeCompare(b);
  if (pa.year !== pb.year) return pa.year - pb.year;
  return pa.month - pb.month;
}

export function listYearMonthsRange(startYearMonth: string, endYearMonth: string): string[] {
  const start = parseYearMonthParts(startYearMonth);
  const end = parseYearMonthParts(endYearMonth);
  if (!start || !end) return [];
  if (compareYearMonth(startYearMonth, endYearMonth) > 0) return [];

  const list: string[] = [];
  let y = start.year;
  let m = start.month;
  // Guard max 120 months (10 years) to prevent accidental runaway ranges
  for (let i = 0; i < 120; i++) {
    const ym = formatYearMonth(y, m);
    list.push(ym);
    if (y === end.year && m === end.month) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return list;
}

export function formatYearMonthToPeriodLabel(yearMonth: string): string {
  const parsed = parseYearMonthParts(yearMonth);
  if (!parsed) return yearMonth;
  return `${MONTHS_ID[parsed.month - 1] || 'Januari'} ${parsed.year}`;
}

export function academicYearForYearMonth(yearMonth: string): {
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  startYear: number;
} {
  const parsed = parseYearMonthParts(yearMonth);
  if (!parsed) {
    return { academicYear: '2026/2027', semester: 'Ganjil', startYear: 2026 };
  }
  if (parsed.month >= 7) {
    return {
      academicYear: `${parsed.year}/${parsed.year + 1}`,
      semester: 'Ganjil',
      startYear: parsed.year,
    };
  }
  return {
    academicYear: `${parsed.year - 1}/${parsed.year}`,
    semester: 'Genap',
    startYear: parsed.year - 1,
  };
}

export function formatDueDateForYearMonth(yearMonth: string, dueDayRaw: number): string {
  const parsed = parseYearMonthParts(yearMonth);
  if (!parsed) return `${yearMonth}-10`;
  const daysInMonth = new Date(parsed.year, parsed.month, 0).getDate();
  const safeDay = Math.min(Math.max(1, Math.round(dueDayRaw || 10)), daysInMonth);
  return `${parsed.year}-${String(parsed.month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

const SCOPE_PRIORITY: Record<BillingTargetScope, number> = {
  single: 0,
  grade: 1,
  class: 2,
  all: 3,
};

export interface RecurringGenerationResult {
  newInvoices: Invoice[];
  newNotifications: NotificationItem[];
  updatedRuleLastPeriods: Record<string, string>;
  nextInvoiceSeq: number;
}

export function generatePendingInvoicesForRules(params: {
  rules: RecurringBillingRule[];
  students: Student[];
  existingInvoices: Invoice[];
  referenceDateIso?: string;
  invoicePrefix: string;
  startingInvoiceSeq: number;
  nowIso?: string;
}): RecurringGenerationResult {
  const {
    rules,
    students,
    existingInvoices,
    invoicePrefix,
    startingInvoiceSeq,
  } = params;

  const nowIso = params.nowIso || new Date().toISOString();
  const referenceDateIso = params.referenceDateIso || nowIso.slice(0, 10);
  const referenceYearMonth = referenceDateIso.slice(0, 7);
  const refParsed = parseYearMonthParts(referenceYearMonth);

  const sortedRules = [...rules]
    .filter((r) => r.isActive && toSafeIntegerRupiah(r.amount) > 0)
    .sort((a, b) => {
      const pa = SCOPE_PRIORITY[a.scope] ?? 9;
      const pb = SCOPE_PRIORITY[b.scope] ?? 9;
      if (pa !== pb) return pa - pb;
      return a.createdAt.localeCompare(b.createdAt);
    });

  const workingInvoices: Invoice[] = [...existingInvoices];
  const newInvoices: Invoice[] = [];
  const newNotifications: NotificationItem[] = [];
  const updatedRuleLastPeriods: Record<string, string> = {};
  let seq = startingInvoiceSeq;

  const makeInvNumber = (n: number) => {
    const ym = referenceYearMonth.replace('-', '');
    return `${invoicePrefix || 'TAG'}-${ym}-${String(n).padStart(3, '0')}`;
  };

  for (const rule of sortedRules) {
    const startParsed = parseYearMonthParts(rule.startYearMonth);
    if (!startParsed || !refParsed) continue;

    const targetStudents = filterStudentsByBillingScope(students, rule, true);
    if (targetStudents.length === 0) continue;

    const amount = toSafeIntegerRupiah(rule.amount);
    let ruleLastPeriod = rule.lastGeneratedPeriod || '';

    if (rule.category === 'SPP' || rule.frequency === 'monthly') {
      const startAy = academicYearForYearMonth(rule.startYearMonth);
      const ayStartYm = `${startAy.startYear}-07`;
      const ayEndYm = `${startAy.startYear + 1}-06`;
      const effectiveStartYm =
        rule.generateMode === 'full_academic_year' && compareYearMonth(rule.startYearMonth, ayStartYm) > 0
          ? ayStartYm
          : rule.startYearMonth;
      const endYm =
        rule.generateMode === 'full_academic_year'
          ? compareYearMonth(referenceYearMonth, ayEndYm) > 0
            ? referenceYearMonth
            : ayEndYm
          : referenceYearMonth;

      const months = listYearMonthsRange(effectiveStartYm, endYm);
      for (const ym of months) {
        const periodLabel = formatYearMonthToPeriodLabel(ym);
        const ayInfo = academicYearForYearMonth(ym);
        const dueDate = formatDueDateForYearMonth(ym, rule.dueDay || 10);

        for (const stu of targetStudents) {
          if (
            hasDuplicateInvoice(workingInvoices, stu.id, rule.category, periodLabel, ayInfo.academicYear)
          ) {
            continue;
          }
          seq += 1;
          const inv: Invoice = {
            id: `inv-auto-${rule.id}-${stu.id}-${ym}-${seq}`,
            invoiceNumber: makeInvNumber(seq),
            studentId: stu.id,
            studentName: stu.fullName,
            nisn: stu.nisn,
            className: stu.className,
            category: rule.category,
            period: periodLabel,
            academicYear: ayInfo.academicYear,
            semester: ayInfo.semester,
            totalAmount: amount,
            paidAmount: 0,
            remainingAmount: amount,
            dueDate,
            status: dueDate < referenceDateIso ? 'Terlambat' : 'Belum Dibayar',
            createdBy: `${rule.createdBy} (Otomatis)`,
            isDemo: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          workingInvoices.unshift(inv);
          newInvoices.push(inv);
          newNotifications.unshift({
            id: `notif-auto-${inv.id}`,
            targetRole: 'siswa',
            targetStudentId: stu.id,
            title: `Tagihan Otomatis ${rule.category}: ${periodLabel}`,
            message: `Tagihan ${rule.category} periode ${periodLabel} sebesar ${formatRupiah(amount)} jatuh tempo pada ${formatTanggalIndonesia(dueDate)}.`,
            isRead: false,
            createdAt: nowIso,
          });
        }
        ruleLastPeriod = periodLabel;
      }
    } else {
      // Daftar Ulang: annual cycle, due date in December (dueMonth defaults to 12)
      const dueMonth =
        rule.dueMonth && rule.dueMonth >= 1 && rule.dueMonth <= 12 ? rule.dueMonth : 12;
      const startCalYear = startParsed.month > dueMonth ? startParsed.year + 1 : startParsed.year;
      const refCalYear = refParsed.month > dueMonth ? refParsed.year + 1 : refParsed.year;

      if (compareYearMonth(rule.startYearMonth, referenceYearMonth) > 0 && rule.generateMode !== 'full_academic_year') {
        // Start month is still in the future and not bulk-pregenerated
        continue;
      }

      const endCalYear = Math.max(startCalYear, refCalYear);

      for (let calYear = startCalYear; calYear <= endCalYear; calYear++) {
        const dueYm = formatYearMonth(calYear, dueMonth);
        const dueDate = formatDueDateForYearMonth(dueYm, rule.dueDay || 20);
        const academicYearLabel = `${calYear}/${calYear + 1}`;

        if (rule.yearlyMode === 'monthly_installment') {
          const cycleStartYm =
            calYear === startCalYear ? rule.startYearMonth : formatYearMonth(calYear, 1);
          const allCycleMonths = listYearMonthsRange(cycleStartYm, dueYm);
          if (allCycleMonths.length === 0) continue;

          const baseInstallment = Math.floor(amount / allCycleMonths.length);
          const remainder = amount - baseInstallment * allCycleMonths.length;

          const maxGenYm =
            rule.generateMode === 'full_academic_year'
              ? dueYm
              : compareYearMonth(referenceYearMonth, dueYm) < 0
              ? referenceYearMonth
              : dueYm;

          for (let idx = 0; idx < allCycleMonths.length; idx++) {
            const ym = allCycleMonths[idx];
            if (compareYearMonth(ym, maxGenYm) > 0) break;

            const isLastMonth = idx === allCycleMonths.length - 1;
            const monthAmount = baseInstallment + (isLastMonth ? remainder : 0);
            if (monthAmount <= 0) continue;

            const periodLabel = `Cicilan Daftar Ulang ${formatYearMonthToPeriodLabel(ym)}`;
            const ayInfo = academicYearForYearMonth(ym);

            for (const stu of targetStudents) {
              if (
                hasDuplicateInvoice(
                  workingInvoices,
                  stu.id,
                  'Daftar Ulang',
                  periodLabel,
                  ayInfo.academicYear
                )
              ) {
                continue;
              }
              seq += 1;
              const inv: Invoice = {
                id: `inv-auto-${rule.id}-${stu.id}-${ym}-${seq}`,
                invoiceNumber: makeInvNumber(seq),
                studentId: stu.id,
                studentName: stu.fullName,
                nisn: stu.nisn,
                className: stu.className,
                category: 'Daftar Ulang',
                period: periodLabel,
                academicYear: ayInfo.academicYear,
                semester: ayInfo.semester,
                totalAmount: monthAmount,
                paidAmount: 0,
                remainingAmount: monthAmount,
                dueDate,
                status: dueDate < referenceDateIso ? 'Terlambat' : 'Belum Dibayar',
                createdBy: `${rule.createdBy} (Otomatis)`,
                isDemo: false,
                createdAt: nowIso,
                updatedAt: nowIso,
              };
              workingInvoices.unshift(inv);
              newInvoices.push(inv);
              newNotifications.unshift({
                id: `notif-auto-${inv.id}`,
                targetRole: 'siswa',
                targetStudentId: stu.id,
                title: `Tagihan Otomatis Daftar Ulang: ${formatYearMonthToPeriodLabel(ym)}`,
                message: `Tagihan ${periodLabel} sebesar ${formatRupiah(monthAmount)} jatuh tempo pada ${formatTanggalIndonesia(dueDate)}.`,
                isRead: false,
                createdAt: nowIso,
              });
            }
            ruleLastPeriod = periodLabel;
          }
        } else {
          // Annual lump_sum Daftar Ulang due in December
          const periodLabel = `Daftar Ulang TA ${academicYearLabel}`;
          for (const stu of targetStudents) {
            if (
              findMatchingDuplicateInvoice(workingInvoices, {
                studentId: stu.id,
                category: 'Daftar Ulang',
                period: periodLabel,
                academicYear: academicYearLabel,
              })
            ) {
              continue;
            }
            seq += 1;
            const inv: Invoice = {
              id: `inv-auto-${rule.id}-${stu.id}-${calYear}-${seq}`,
              invoiceNumber: makeInvNumber(seq),
              studentId: stu.id,
              studentName: stu.fullName,
              nisn: stu.nisn,
              className: stu.className,
              category: 'Daftar Ulang',
              period: periodLabel,
              academicYear: academicYearLabel,
              semester: 'Ganjil',
              totalAmount: amount,
              paidAmount: 0,
              remainingAmount: amount,
              dueDate,
              status: dueDate < referenceDateIso ? 'Terlambat' : 'Belum Dibayar',
              createdBy: `${rule.createdBy} (Otomatis)`,
              isDemo: false,
              createdAt: nowIso,
              updatedAt: nowIso,
            };
            workingInvoices.unshift(inv);
            newInvoices.push(inv);
            newNotifications.unshift({
              id: `notif-auto-${inv.id}`,
              targetRole: 'siswa',
              targetStudentId: stu.id,
              title: `Tagihan Otomatis Daftar Ulang ${calYear}`,
              message: `Tagihan ${periodLabel} sebesar ${formatRupiah(amount)} jatuh tempo pada ${formatTanggalIndonesia(dueDate)}.`,
              isRead: false,
              createdAt: nowIso,
            });
          }
          ruleLastPeriod = periodLabel;
        }
      }
    }

    if (ruleLastPeriod && ruleLastPeriod !== rule.lastGeneratedPeriod) {
      updatedRuleLastPeriods[rule.id] = ruleLastPeriod;
    }
  }

  return {
    newInvoices,
    newNotifications,
    updatedRuleLastPeriods,
    nextInvoiceSeq: seq,
  };
}

export function formatCompactDateSlash(dateInput: string | Date): string {
  const date =
    typeof dateInput === 'string'
      ? new Date(dateInput.length === 10 ? `${dateInput}T00:00:00` : dateInput)
      : dateInput;

  if (Number.isNaN(date.getTime())) {
    return typeof dateInput === 'string' ? dateInput : '-';
  }

  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export interface CategoryInstallmentSlot {
  transactionId: string;
  txDate: string;
  dateLabel: string;
  amount: number;
  period: string;
  receiptNumber: string;
  paymentMethod: string;
}

export interface CategoryInstallmentMatrixRow {
  index: number;
  student: Student;
  totalBill: number;
  installments: CategoryInstallmentSlot[];
  totalPaid: number;
  shortfall: number;
  isSettled: boolean;
}

export interface CategoryInstallmentMatrixData {
  category: 'Daftar Ulang' | 'SPP';
  academicYearFilter: string;
  classFilter: string;
  slotCount: number;
  rows: CategoryInstallmentMatrixRow[];
  totals: {
    totalBill: number;
    slotTotals: number[];
    totalPaid: number;
    totalShortfall: number;
    settledCount: number;
  };
}

export function buildCategoryInstallmentMatrix(params: {
  students: Student[];
  invoices: Invoice[];
  incomeTransactions: IncomeTransaction[];
  category: 'Daftar Ulang' | 'SPP';
  academicYearFilter?: string;
  classFilter?: string;
  searchQuery?: string;
  minSlots?: number;
}): CategoryInstallmentMatrixData {
  const {
    students,
    invoices,
    incomeTransactions,
    category,
    academicYearFilter = 'all',
    classFilter = 'all',
    searchQuery = '',
    minSlots = 5,
  } = params;

  const normCat = category.trim().toLowerCase();
  const q = searchQuery.trim().toLowerCase();
  const invoiceById = new Map<string, Invoice>();
  for (const inv of invoices) {
    invoiceById.set(inv.id, inv);
  }

  const filteredStudents = [...students]
    .filter((stu) => {
      if (classFilter !== 'all' && stu.className !== classFilter) return false;
      if (q) {
        const match =
          stu.fullName.toLowerCase().includes(q) ||
          stu.nisn.toLowerCase().includes(q) ||
          stu.nis.toLowerCase().includes(q) ||
          stu.className.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const clsCmp = a.className.localeCompare(b.className);
      if (clsCmp !== 0) return clsCmp;
      return a.fullName.localeCompare(b.fullName);
    });

  let maxPayments = 0;
  const rowsWithoutIndex: Array<Omit<CategoryInstallmentMatrixRow, 'index'>> = [];

  for (const stu of filteredStudents) {
    const stuInvoices = invoices.filter(
      (inv) =>
        inv.studentId === stu.id &&
        inv.category.trim().toLowerCase() === normCat &&
        (academicYearFilter === 'all' || inv.academicYear === academicYearFilter)
    );
    const matchingInvoiceIds = new Set(stuInvoices.map((inv) => inv.id));

    const stuPayments = incomeTransactions
      .filter((tx) => {
        if (tx.studentId !== stu.id) return false;
        if (tx.status === 'Dibatalkan') return false;
        if (tx.category.trim().toLowerCase() !== normCat) return false;
        if (academicYearFilter === 'all') return true;
        if (tx.invoiceId) {
          if (matchingInvoiceIds.has(tx.invoiceId)) return true;
          const linked = invoiceById.get(tx.invoiceId);
          return linked ? linked.academicYear === academicYearFilter : false;
        }
        const txAy = academicYearForYearMonth(tx.txDate.slice(0, 7)).academicYear;
        return txAy === academicYearFilter;
      })
      .sort((a, b) => {
        const dateCmp = a.txDate.localeCompare(b.txDate);
        if (dateCmp !== 0) return dateCmp;
        const createdCmp = a.createdAt.localeCompare(b.createdAt);
        if (createdCmp !== 0) return createdCmp;
        return a.id.localeCompare(b.id);
      });

    const installments: CategoryInstallmentSlot[] = stuPayments.map((tx) => ({
      transactionId: tx.id,
      txDate: tx.txDate,
      dateLabel: formatCompactDateSlash(tx.txDate),
      amount: toSafeIntegerRupiah(tx.paidAmount),
      period: tx.period,
      receiptNumber: tx.receiptNumber,
      paymentMethod: tx.paymentMethod,
    }));

    if (installments.length > maxPayments) {
      maxPayments = installments.length;
    }

    const invoiceTotal = stuInvoices.reduce(
      (sum, inv) => sum + toSafeIntegerRupiah(inv.totalAmount),
      0
    );
    const invoiceRemaining = stuInvoices.reduce(
      (sum, inv) => sum + Math.max(0, toSafeIntegerRupiah(inv.remainingAmount)),
      0
    );
    const unlinkedPaid = stuPayments
      .filter((tx) => !tx.invoiceId || !invoiceById.has(tx.invoiceId))
      .reduce((sum, tx) => sum + toSafeIntegerRupiah(tx.paidAmount), 0);

    const totalBill = invoiceTotal + unlinkedPaid;
    const totalPaidFromPayments = installments.reduce((sum, item) => sum + item.amount, 0);
    const totalPaidFromInvoices =
      stuInvoices.reduce((sum, inv) => sum + toSafeIntegerRupiah(inv.paidAmount), 0) + unlinkedPaid;
    const totalPaid = Math.max(totalPaidFromPayments, totalPaidFromInvoices);
    const shortfall = invoiceRemaining;
    const isSettled = totalBill > 0 && shortfall === 0;

    rowsWithoutIndex.push({
      student: stu,
      totalBill,
      installments,
      totalPaid,
      shortfall,
      isSettled,
    });
  }

  const slotCount = Math.max(minSlots, maxPayments);
  const slotTotals = Array.from({ length: slotCount }, () => 0);
  let totalBillSum = 0;
  let totalPaidSum = 0;
  let totalShortfallSum = 0;
  let settledCount = 0;

  const rows: CategoryInstallmentMatrixRow[] = rowsWithoutIndex.map((row, idx) => {
    totalBillSum += row.totalBill;
    totalPaidSum += row.totalPaid;
    totalShortfallSum += row.shortfall;
    if (row.isSettled) settledCount += 1;

    row.installments.forEach((slot, slotIdx) => {
      if (slotIdx < slotCount) {
        slotTotals[slotIdx] += slot.amount;
      }
    });

    return {
      index: idx + 1,
      ...row,
    };
  });

  return {
    category,
    academicYearFilter,
    classFilter,
    slotCount,
    rows,
    totals: {
      totalBill: totalBillSum,
      slotTotals,
      totalPaid: totalPaidSum,
      totalShortfall: totalShortfallSum,
      settledCount,
    },
  };
}

export interface SppMonthColumn {
  monthNumber: number; // 1..12
  year: number;
  yearMonth: string; // e.g. '2026-07'
  shortLabel: string; // 'JUL'..'JUN'
  fullLabel: string; // 'Juli 2026'..'Juni 2027'
  semester: 'Ganjil' | 'Genap';
}

export interface SppMonthlyCell {
  dateLabel: string;
  amount: number;
  isDonation: boolean;
  transactionId?: string;
  receiptNumber?: string;
  txCount: number;
  tooltip: string;
}

export interface SppMonthlyReportRow {
  index: number;
  student: Student;
  priorArrearsByYear: Record<string, number>;
  totalPriorArrears: number;
  currentYearShortfall: number;
  currentYearBill: number;
  currentYearPaid: number;
  months: Record<string, SppMonthlyCell | null>; // key: yearMonth ('2026-07'..)
}

export interface SppPriorYearColumn {
  academicYear: string; // '2025/2026'
  shortLabel: string; // '25/26'
}

export interface SppMonthlyReportData {
  academicYear: string; // '2026/2027'
  academicYearShort: string; // '26/27'
  classFilter: string;
  priorYearColumns: SppPriorYearColumn[];
  ganjilMonths: SppMonthColumn[];
  genapMonths: SppMonthColumn[];
  rows: SppMonthlyReportRow[];
  totals: {
    priorArrearsByYear: Record<string, number>;
    totalPriorArrears: number;
    currentYearShortfall: number;
    currentYearBill: number;
    currentYearPaid: number;
    byMonth: Record<string, number>;
    settledCount: number;
  };
}

const SHORT_MONTHS_UPPER = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MEI',
  'JUN',
  'JUL',
  'AGS',
  'SEP',
  'OKT',
  'NOV',
  'DES',
];

const MONTH_NAME_ALIASES: Array<[RegExp, number]> = [
  [/\bjanuari\b|\bjan\b/i, 1],
  [/\bfebruari\b|\bfeb\b/i, 2],
  [/\bmaret\b|\bmar\b/i, 3],
  [/\bapril\b|\bapr\b/i, 4],
  [/\bmei\b/i, 5],
  [/\bjuni\b|\bjun\b/i, 6],
  [/\bjuli\b|\bjul\b/i, 7],
  [/\bagustus\b|\bags\b|\bagu\b/i, 8],
  [/\bseptember\b|\bsept\b|\bsep\b/i, 9],
  [/\boktober\b|\bokt\b/i, 10],
  [/\bnovember\b|\bnov\b/i, 11],
  [/\bdesember\b|\bdes\b/i, 12],
];

export function formatShortAcademicYear(academicYear: string): string {
  const match = /^(\d{4})\/(\d{4})$/.exec(String(academicYear || '').trim());
  if (!match) return academicYear;
  return `${match[1].slice(2)}/${match[2].slice(2)}`;
}

export function getPreviousAcademicYear(academicYear: string): string {
  const match = /^(\d{4})\/(\d{4})$/.exec(String(academicYear || '').trim());
  if (!match) return '2025/2026';
  const start = Number.parseInt(match[1], 10);
  return `${start - 1}/${start}`;
}

export function resolveSppYearMonth(params: {
  period?: string;
  academicYear?: string;
  fallbackDate?: string;
}): string | null {
  const period = String(params.period || '').trim();
  let matchedMonth: number | null = null;
  for (const [regex, monthNum] of MONTH_NAME_ALIASES) {
    if (regex.test(period)) {
      matchedMonth = monthNum;
      break;
    }
  }

  // Extract explicit 4-digit year outside TA YYYY/YYYY (prefer standalone year like "Desember 2026")
  const periodWithoutAy = period.replace(/\b\d{4}\/\d{4}\b/g, ' ');
  const yearMatch = /\b(20\d{2})\b/.exec(periodWithoutAy);
  if (matchedMonth !== null) {
    let year: number | null = yearMatch ? Number.parseInt(yearMatch[1], 10) : null;
    if (year === null && params.academicYear) {
      const ayMatch = /^(\d{4})\/(\d{4})$/.exec(params.academicYear.trim());
      if (ayMatch) {
        year = matchedMonth >= 7 ? Number.parseInt(ayMatch[1], 10) : Number.parseInt(ayMatch[2], 10);
      }
    }
    if (year === null && params.fallbackDate && /^\d{4}-\d{2}/.test(params.fallbackDate)) {
      year = Number.parseInt(params.fallbackDate.slice(0, 4), 10);
    }
    if (year !== null) {
      return `${year}-${String(matchedMonth).padStart(2, '0')}`;
    }
  }

  if (params.fallbackDate && /^\d{4}-\d{2}/.test(params.fallbackDate)) {
    return params.fallbackDate.slice(0, 7);
  }
  return null;
}

export function buildSppMonthlyReport(params: {
  students: Student[];
  invoices: Invoice[];
  incomeTransactions: IncomeTransaction[];
  academicYear: string;
  classFilter?: string;
  searchQuery?: string;
}): SppMonthlyReportData {
  const {
    students,
    invoices,
    incomeTransactions,
    academicYear,
    classFilter = 'all',
    searchQuery = '',
  } = params;

  const ayMatch = /^(\d{4})\/(\d{4})$/.exec(String(academicYear || '').trim());
  const startYear = ayMatch ? Number.parseInt(ayMatch[1], 10) : 2026;
  const endYear = ayMatch ? Number.parseInt(ayMatch[2], 10) : startYear + 1;

  const makeMonthCol = (year: number, monthNumber: number): SppMonthColumn => ({
    monthNumber,
    year,
    yearMonth: `${year}-${String(monthNumber).padStart(2, '0')}`,
    shortLabel: SHORT_MONTHS_UPPER[monthNumber - 1],
    fullLabel: `${MONTHS_ID[monthNumber - 1]} ${year}`,
    semester: monthNumber >= 7 ? 'Ganjil' : 'Genap',
  });

  const ganjilMonths = [7, 8, 9, 10, 11, 12].map((m) => makeMonthCol(startYear, m));
  const genapMonths = [1, 2, 3, 4, 5, 6].map((m) => makeMonthCol(endYear, m));
  const allMonthKeys = new Set([...ganjilMonths, ...genapMonths].map((c) => c.yearMonth));

  const q = searchQuery.trim().toLowerCase();
  const filteredStudents = [...students]
    .filter((stu) => {
      if (classFilter !== 'all' && stu.className !== classFilter) return false;
      if (q) {
        const match =
          stu.fullName.toLowerCase().includes(q) ||
          stu.nisn.toLowerCase().includes(q) ||
          stu.nis.toLowerCase().includes(q) ||
          stu.className.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const clsCmp = a.className.localeCompare(b.className);
      if (clsCmp !== 0) return clsCmp;
      return a.fullName.localeCompare(b.fullName);
    });

  const filteredStudentIds = new Set(filteredStudents.map((s) => s.id));
  const sppInvoices = invoices.filter((inv) => inv.category.trim().toLowerCase() === 'spp');
  const invoiceById = new Map<string, Invoice>();
  for (const inv of sppInvoices) {
    invoiceById.set(inv.id, inv);
  }

  // Determine which prior academic years have unpaid SPP arrears (> 0) for the filtered students
  const priorYearsWithArrears = new Set<string>();
  for (const inv of sppInvoices) {
    if (!filteredStudentIds.has(inv.studentId)) continue;
    if (inv.academicYear < academicYear && toSafeIntegerRupiah(inv.remainingAmount) > 0) {
      priorYearsWithArrears.add(inv.academicYear);
    }
  }
  if (priorYearsWithArrears.size === 0) {
    priorYearsWithArrears.add(getPreviousAcademicYear(academicYear));
  }

  const priorYearColumns: SppPriorYearColumn[] = Array.from(priorYearsWithArrears)
    .sort((a, b) => a.localeCompare(b))
    .map((ay) => ({
      academicYear: ay,
      shortLabel: formatShortAcademicYear(ay),
    }));

  const validSppPayments = incomeTransactions
    .filter((tx) => tx.status !== 'Dibatalkan' && tx.category.trim().toLowerCase() === 'spp')
    .sort((a, b) => {
      const dateCmp = a.txDate.localeCompare(b.txDate);
      if (dateCmp !== 0) return dateCmp;
      return a.createdAt.localeCompare(b.createdAt);
    });

  const priorArrearsTotals: Record<string, number> = {};
  for (const col of priorYearColumns) {
    priorArrearsTotals[col.academicYear] = 0;
  }
  let totalPriorArrearsSum = 0;
  let currentYearShortfallSum = 0;
  let currentYearBillSum = 0;
  let currentYearPaidSum = 0;
  const byMonthTotals: Record<string, number> = {};
  for (const key of allMonthKeys) {
    byMonthTotals[key] = 0;
  }
  let settledCount = 0;

  const rows: SppMonthlyReportRow[] = filteredStudents.map((stu, idx) => {
    const stuInvoices = sppInvoices.filter((inv) => inv.studentId === stu.id);
    const priorArrearsByYear: Record<string, number> = {};
    for (const col of priorYearColumns) {
      priorArrearsByYear[col.academicYear] = 0;
    }

    let totalPriorArrears = 0;
    let currentYearShortfall = 0;
    let currentYearBill = 0;
    const invoiceByMonthKey = new Map<string, Invoice[]>();

    for (const inv of stuInvoices) {
      const rem = Math.max(0, toSafeIntegerRupiah(inv.remainingAmount));
      if (inv.academicYear < academicYear) {
        if (rem > 0) {
          priorArrearsByYear[inv.academicYear] =
            (priorArrearsByYear[inv.academicYear] || 0) + rem;
          totalPriorArrears += rem;
        }
      } else if (inv.academicYear === academicYear) {
        currentYearShortfall += rem;
        currentYearBill += toSafeIntegerRupiah(inv.totalAmount);
        const ym = resolveSppYearMonth({
          period: inv.period,
          academicYear: inv.academicYear,
          fallbackDate: inv.dueDate,
        });
        if (ym && allMonthKeys.has(ym)) {
          const list = invoiceByMonthKey.get(ym) || [];
          list.push(inv);
          invoiceByMonthKey.set(ym, list);
        }
      }
    }

    const stuPayments = validSppPayments.filter((tx) => tx.studentId === stu.id);
    const paymentsByMonthKey = new Map<string, IncomeTransaction[]>();
    let currentYearPaid = 0;

    for (const tx of stuPayments) {
      const linked = tx.invoiceId ? invoiceById.get(tx.invoiceId) : undefined;
      const ym = resolveSppYearMonth({
        period: linked?.period || tx.period,
        academicYear: linked?.academicYear || academicYear,
        fallbackDate: linked?.dueDate || tx.txDate,
      });
      if (!ym || !allMonthKeys.has(ym)) continue;
      if (linked && linked.academicYear !== academicYear) continue;

      const list = paymentsByMonthKey.get(ym) || [];
      list.push(tx);
      paymentsByMonthKey.set(ym, list);
      currentYearPaid += toSafeIntegerRupiah(tx.paidAmount);
    }

    const months: Record<string, SppMonthlyCell | null> = {};
    for (const key of allMonthKeys) {
      const txs = paymentsByMonthKey.get(key) || [];
      const invs = invoiceByMonthKey.get(key) || [];
      if (txs.length > 0) {
        const sumAmount = txs.reduce((s, t) => s + toSafeIntegerRupiah(t.paidAmount), 0);
        const latestTx = txs[txs.length - 1];
        const dateLabel = formatCompactDateSlash(latestTx.txDate);
        months[key] = {
          dateLabel,
          amount: sumAmount,
          isDonation: false,
          transactionId: latestTx.id,
          receiptNumber: latestTx.receiptNumber,
          txCount: txs.length,
          tooltip:
            txs.length > 1
              ? `${txs.length} kali pembayaran · Total ${formatRupiah(sumAmount)} · Terakhir ${latestTx.receiptNumber}`
              : `${latestTx.period} · ${latestTx.receiptNumber} (${latestTx.paymentMethod})`,
        };
        byMonthTotals[key] = (byMonthTotals[key] || 0) + sumAmount;
      } else if (
        invs.length > 0 &&
        invs.every((inv) => toSafeIntegerRupiah(inv.totalAmount) === 0)
      ) {
        months[key] = {
          dateLabel: '',
          amount: 0,
          isDonation: true,
          txCount: 0,
          tooltip: 'Bebas SPP / Donasi',
        };
      } else {
        months[key] = null;
      }
    }

    for (const col of priorYearColumns) {
      priorArrearsTotals[col.academicYear] =
        (priorArrearsTotals[col.academicYear] || 0) + (priorArrearsByYear[col.academicYear] || 0);
    }
    totalPriorArrearsSum += totalPriorArrears;
    currentYearShortfallSum += currentYearShortfall;
    currentYearBillSum += currentYearBill;
    currentYearPaidSum += currentYearPaid;
    if (totalPriorArrears === 0 && currentYearShortfall === 0 && currentYearPaid > 0) {
      settledCount += 1;
    }

    return {
      index: idx + 1,
      student: stu,
      priorArrearsByYear,
      totalPriorArrears,
      currentYearShortfall,
      currentYearBill,
      currentYearPaid,
      months,
    };
  });

  return {
    academicYear,
    academicYearShort: formatShortAcademicYear(academicYear),
    classFilter,
    priorYearColumns,
    ganjilMonths,
    genapMonths,
    rows,
    totals: {
      priorArrearsByYear: priorArrearsTotals,
      totalPriorArrears: totalPriorArrearsSum,
      currentYearShortfall: currentYearShortfallSum,
      currentYearBill: currentYearBillSum,
      currentYearPaid: currentYearPaidSum,
      byMonth: byMonthTotals,
      settledCount,
    },
  };
}

export type SppYearPackageScope = 'full_year' | 'ganjil' | 'genap';

export interface AcademicYearSppMonthSpec {
  yearMonth: string;
  period: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
}

export function listAcademicYearSppMonths(
  academicYear: string,
  scopePeriod: SppYearPackageScope = 'full_year'
): AcademicYearSppMonthSpec[] {
  const ayMatch = /^(\d{4})\/(\d{4})$/.exec(String(academicYear || '').trim());
  const startYear = ayMatch ? Number.parseInt(ayMatch[1], 10) : 2026;
  const endYear = ayMatch ? Number.parseInt(ayMatch[2], 10) : startYear + 1;
  const normalizedAy = `${startYear}/${endYear}`;

  const ganjilYms = [7, 8, 9, 10, 11, 12].map((m) => formatYearMonth(startYear, m));
  const genapYms = [1, 2, 3, 4, 5, 6].map((m) => formatYearMonth(endYear, m));
  const selectedYms =
    scopePeriod === 'ganjil'
      ? ganjilYms
      : scopePeriod === 'genap'
      ? genapYms
      : [...ganjilYms, ...genapYms];

  return selectedYms.map((ym) => {
    const parsed = parseYearMonthParts(ym)!;
    return {
      yearMonth: ym,
      period: formatYearMonthToPeriodLabel(ym),
      academicYear: normalizedAy,
      semester: parsed.month >= 7 ? 'Ganjil' : 'Genap',
    };
  });
}

export function isInvoiceDueOrOverdue(
  invoice: Pick<Invoice, 'dueDate' | 'remainingAmount' | 'status' | 'academicYear'>,
  activeAcademicYear: string,
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): boolean {
  if (toSafeIntegerRupiah(invoice.remainingAmount) <= 0) return false;
  if (invoice.status === 'Terlambat') return true;
  const activeStart = getAcademicStartYear(activeAcademicYear);
  const invStart = getAcademicStartYear(invoice.academicYear);
  if (activeStart > 0 && invStart > 0 && invStart < activeStart) {
    return true;
  }
  return Boolean(invoice.dueDate) && invoice.dueDate <= referenceDateIso;
}

export function splitOpenInvoicesByDueStatus(
  invoices: Invoice[],
  activeAcademicYear: string,
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): {
  dueOrOverdue: Invoice[];
  upcoming: Invoice[];
} {
  const open = invoices
    .filter((i) => toSafeIntegerRupiah(i.remainingAmount) > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const dueOrOverdue: Invoice[] = [];
  const upcoming: Invoice[] = [];
  for (const inv of open) {
    if (isInvoiceDueOrOverdue(inv, activeAcademicYear, referenceDateIso)) {
      dueOrOverdue.push(inv);
    } else {
      upcoming.push(inv);
    }
  }
  return { dueOrOverdue, upcoming };
}

export function prepareFullAcademicYearSppInvoices(params: {
  students: Student[];
  existingInvoices: Invoice[];
  target: {
    scope: BillingTargetScope;
    studentId?: string;
    gradeLevel?: string;
    className?: string;
  };
  academicYear: string;
  scopePeriod?: SppYearPackageScope;
  monthlyAmount: number;
  dueDay?: number;
  createdBy: string;
  invoicePrefix: string;
  startingInvoiceSeq: number;
  referenceDateIso?: string;
  nowIso?: string;
}): {
  targetStudents: Student[];
  newInvoices: Invoice[];
  matchingInvoices: Invoice[];
  skippedExistingCount: number;
  newNotifications: NotificationItem[];
  nextInvoiceSeq: number;
} {
  const {
    students,
    existingInvoices,
    target,
    academicYear,
    scopePeriod = 'full_year',
    monthlyAmount: rawAmount,
    dueDay = 10,
    createdBy,
    invoicePrefix,
    startingInvoiceSeq,
  } = params;

  const monthlyAmount = toSafeIntegerRupiah(rawAmount);
  if (monthlyAmount <= 0) {
    throw new Error('Nominal SPP per bulan harus lebih dari Rp0.');
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const referenceDateIso = params.referenceDateIso || nowIso.slice(0, 10);
  const referenceYearMonth = referenceDateIso.slice(0, 7);
  const safeDueDay = Math.min(Math.max(1, Math.round(dueDay || 10)), 28);
  const targetStudents = filterStudentsByBillingScope(students, target, true);
  const monthSpecs = listAcademicYearSppMonths(academicYear, scopePeriod);

  const workingInvoices: Invoice[] = [...existingInvoices];
  const newInvoices: Invoice[] = [];
  const matchingInvoices: Invoice[] = [];
  const newNotifications: NotificationItem[] = [];
  let skippedExistingCount = 0;
  let seq = startingInvoiceSeq;

  const makeInvNumber = (n: number) => {
    const ym = referenceYearMonth.replace('-', '');
    return `${invoicePrefix || 'TAG'}-${ym}-${String(n).padStart(3, '0')}`;
  };

  for (const stu of targetStudents) {
    for (const spec of monthSpecs) {
      const existing = workingInvoices.find((inv) => {
        if (inv.studentId !== stu.id) return false;
        if (inv.category.trim().toLowerCase() !== 'spp') return false;
        if (inv.academicYear !== spec.academicYear) return false;
        const resolvedYm = resolveSppYearMonth({
          period: inv.period,
          academicYear: inv.academicYear,
          fallbackDate: inv.dueDate,
        });
        return (
          inv.period.trim().toLowerCase() === spec.period.toLowerCase() ||
          resolvedYm === spec.yearMonth
        );
      });

      if (existing) {
        skippedExistingCount += 1;
        matchingInvoices.push(existing);
        continue;
      }

      seq += 1;
      const dueDate = formatDueDateForYearMonth(spec.yearMonth, safeDueDay);
      const status = computeInvoiceStatus(monthlyAmount, 0, dueDate, referenceDateIso);
      const inv: Invoice = {
        id: `inv-spp-${stu.id}-${spec.yearMonth}-${seq}`,
        invoiceNumber: makeInvNumber(seq),
        studentId: stu.id,
        studentName: stu.fullName,
        nisn: stu.nisn,
        className: stu.className,
        category: 'SPP',
        period: spec.period,
        academicYear: spec.academicYear,
        semester: spec.semester,
        totalAmount: monthlyAmount,
        paidAmount: 0,
        remainingAmount: monthlyAmount,
        dueDate,
        status,
        createdBy,
        isDemo: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      workingInvoices.unshift(inv);
      newInvoices.push(inv);
      matchingInvoices.push(inv);
      newNotifications.unshift({
        id: `notif-spp-${inv.id}`,
        targetRole: 'siswa',
        targetStudentId: stu.id,
        title: `Tagihan SPP ${spec.period}`,
        message: `Tagihan SPP ${spec.period} sebesar ${formatRupiah(monthlyAmount)} jatuh tempo pada ${formatTanggalIndonesia(dueDate)}.`,
        isRead: false,
        createdAt: nowIso,
      });
    }
  }

  return {
    targetStudents,
    newInvoices,
    matchingInvoices,
    skippedExistingCount,
    newNotifications,
    nextInvoiceSeq: seq,
  };
}

export function applyBatchPaymentsToInvoices(params: {
  invoices: Invoice[];
  selectedInvoiceIds: string[];
  paymentAmountRaw?: number;
  referenceDateIso?: string;
}): {
  items: Array<{
    previousInvoice: Invoice;
    updatedInvoice: Invoice;
    appliedAmount: number;
    remainingAfter: number;
    paymentStatus: 'Dibayar Sebagian' | 'Lunas';
  }>;
  totalPaid: number;
  totalRemainingAfter: number;
} {
  const uniqueIds = Array.from(new Set(params.selectedInvoiceIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new Error('Pilih minimal satu tagihan untuk dibayar.');
  }

  const referenceDateIso = params.referenceDateIso || new Date().toISOString().slice(0, 10);
  const selectedInvoices = uniqueIds
    .map((id) => {
      const inv = params.invoices.find((item) => item.id === id);
      if (!inv) {
        throw new Error(`Tagihan dengan ID ${id} tidak ditemukan.`);
      }
      if (toSafeIntegerRupiah(inv.remainingAmount) <= 0 || inv.status === 'Lunas') {
        throw new Error(`Tagihan ${inv.category} (${inv.period}) sudah berstatus Lunas.`);
      }
      return inv;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  if (selectedInvoices.length === 1) {
    const single = selectedInvoices[0];
    const payAmt =
      params.paymentAmountRaw !== undefined
        ? toSafeIntegerRupiah(params.paymentAmountRaw)
        : toSafeIntegerRupiah(single.remainingAmount);
    const applied = applyPartialPaymentToInvoice(single, payAmt, referenceDateIso);
    return {
      items: [
        {
          previousInvoice: single,
          updatedInvoice: applied.updatedInvoice,
          appliedAmount: applied.appliedAmount,
          remainingAfter: applied.remainingAfter,
          paymentStatus: applied.paymentStatus,
        },
      ],
      totalPaid: applied.appliedAmount,
      totalRemainingAfter: applied.remainingAfter,
    };
  }

  const expectedTotal = selectedInvoices.reduce(
    (sum, inv) => sum + Math.max(0, toSafeIntegerRupiah(inv.remainingAmount)),
    0
  );

  if (params.paymentAmountRaw !== undefined) {
    const provided = toSafeIntegerRupiah(params.paymentAmountRaw);
    if (provided !== expectedTotal) {
      throw new Error(
        `Pembayaran gabungan (${formatRupiah(provided)}) harus sama dengan total seluruh tagihan yang dipilih (${formatRupiah(expectedTotal)}). Pilih 1 tagihan saja jika ingin membayar sebagian.`
      );
    }
  }

  const items = selectedInvoices.map((inv) => {
    const applied = applyPartialPaymentToInvoice(inv, inv.remainingAmount, referenceDateIso);
    return {
      previousInvoice: inv,
      updatedInvoice: applied.updatedInvoice,
      appliedAmount: applied.appliedAmount,
      remainingAfter: applied.remainingAfter,
      paymentStatus: applied.paymentStatus,
    };
  });

  return {
    items,
    totalPaid: expectedTotal,
    totalRemainingAfter: 0,
  };
}

export interface StudentArrearsCategorySummary {
  category: string;
  dueCount: number;
  upcomingCount: number;
  dueAmount: number;
  upcomingAmount: number;
  totalAmount: number;
  invoices: Invoice[];
}

export interface StudentAllArrearsRow {
  student: Student;
  dueArrearsInvoices: Invoice[];
  upcomingInvoices: Invoice[];
  allOpenInvoices: Invoice[];
  dueArrearsTotal: number;
  upcomingTotal: number;
  grandTotalRemaining: number;
  previousYearArrearsTotal: number;
  overdueCount: number;
  oldestDueDate: string;
  categoryBreakdown: StudentArrearsCategorySummary[];
  lastWaLog?: WhatsAppLog;
}

const CATEGORY_SORT_ORDER: Record<string, number> = {
  'Daftar Ulang': 0,
  SPP: 1,
};

function compareCategoryOrder(a: string, b: string): number {
  const rankA = CATEGORY_SORT_ORDER[a] ?? 99;
  const rankB = CATEGORY_SORT_ORDER[b] ?? 99;
  if (rankA !== rankB) return rankA - rankB;
  return a.localeCompare(b, 'id');
}

export function buildStudentAllArrearsSummaries(params: {
  students: Student[];
  invoices: Invoice[];
  activeAcademicYear: string;
  whatsappLogs?: WhatsAppLog[];
  referenceDateIso?: string;
  includeUpcoming?: boolean;
  classFilter?: string;
  categoryFilter?: string;
  searchQuery?: string;
}): StudentAllArrearsRow[] {
  const {
    students,
    invoices,
    activeAcademicYear,
    whatsappLogs = [],
    referenceDateIso = new Date().toISOString().slice(0, 10),
    includeUpcoming = false,
    classFilter = 'all',
    categoryFilter = 'all',
    searchQuery = '',
  } = params;

  const activeStart = getAcademicStartYear(activeAcademicYear);
  const q = searchQuery.trim().toLowerCase();

  // Pre-index open invoices by studentId
  const openInvoicesByStudent = new Map<string, Invoice[]>();
  for (const inv of invoices) {
    if (toSafeIntegerRupiah(inv.remainingAmount) <= 0 || inv.status === 'Lunas') continue;
    if (categoryFilter !== 'all' && inv.category !== categoryFilter) continue;
    const list = openInvoicesByStudent.get(inv.studentId) || [];
    list.push(inv);
    openInvoicesByStudent.set(inv.studentId, list);
  }

  // Pre-index most recent WhatsApp billing log per studentId
  const latestWaByStudent = new Map<string, WhatsAppLog>();
  const sortedLogs = [...whatsappLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const log of sortedLogs) {
    if (!latestWaByStudent.has(log.studentId)) {
      latestWaByStudent.set(log.studentId, log);
    }
  }

  const results: StudentAllArrearsRow[] = [];

  for (const student of students) {
    if (classFilter !== 'all' && student.className !== classFilter) continue;
    if (q) {
      const matched =
        student.fullName.toLowerCase().includes(q) ||
        student.nis.toLowerCase().includes(q) ||
        student.nisn.toLowerCase().includes(q) ||
        student.className.toLowerCase().includes(q);
      if (!matched) continue;
    }

    const stuOpen = openInvoicesByStudent.get(student.id) || [];
    if (stuOpen.length === 0) continue;

    const { dueOrOverdue, upcoming } = splitOpenInvoicesByDueStatus(
      stuOpen,
      activeAcademicYear,
      referenceDateIso
    );

    const dueArrearsTotal = dueOrOverdue.reduce(
      (sum, inv) => sum + Math.max(0, toSafeIntegerRupiah(inv.remainingAmount)),
      0
    );
    const upcomingTotal = upcoming.reduce(
      (sum, inv) => sum + Math.max(0, toSafeIntegerRupiah(inv.remainingAmount)),
      0
    );
    const grandTotalRemaining = dueArrearsTotal + upcomingTotal;

    if (!includeUpcoming && dueArrearsTotal <= 0) continue;
    if (includeUpcoming && grandTotalRemaining <= 0) continue;

    const allOpenInvoices = [...dueOrOverdue, ...upcoming];
    const previousYearArrearsTotal = dueOrOverdue
      .filter((inv) => {
        const invStart = getAcademicStartYear(inv.academicYear);
        return activeStart > 0 && invStart > 0 && invStart < activeStart;
      })
      .reduce((sum, inv) => sum + Math.max(0, toSafeIntegerRupiah(inv.remainingAmount)), 0);

    const overdueCount = dueOrOverdue.filter(
      (inv) => inv.status === 'Terlambat' || inv.dueDate < referenceDateIso
    ).length;

    const oldestDueDate =
      dueOrOverdue[0]?.dueDate || allOpenInvoices[0]?.dueDate || referenceDateIso;

    const catMap = new Map<string, StudentArrearsCategorySummary>();
    for (const inv of allOpenInvoices) {
      const rem = Math.max(0, toSafeIntegerRupiah(inv.remainingAmount));
      const isDue = isInvoiceDueOrOverdue(inv, activeAcademicYear, referenceDateIso);
      const entry = catMap.get(inv.category) || {
        category: inv.category,
        dueCount: 0,
        upcomingCount: 0,
        dueAmount: 0,
        upcomingAmount: 0,
        totalAmount: 0,
        invoices: [],
      };
      if (isDue) {
        entry.dueCount += 1;
        entry.dueAmount += rem;
      } else {
        entry.upcomingCount += 1;
        entry.upcomingAmount += rem;
      }
      entry.totalAmount += rem;
      entry.invoices.push(inv);
      catMap.set(inv.category, entry);
    }

    const categoryBreakdown = Array.from(catMap.values()).sort((a, b) =>
      compareCategoryOrder(a.category, b.category)
    );

    results.push({
      student,
      dueArrearsInvoices: dueOrOverdue,
      upcomingInvoices: upcoming,
      allOpenInvoices,
      dueArrearsTotal,
      upcomingTotal,
      grandTotalRemaining,
      previousYearArrearsTotal,
      overdueCount,
      oldestDueDate,
      categoryBreakdown,
      lastWaLog: latestWaByStudent.get(student.id),
    });
  }

  return results.sort((a, b) => {
    const aPrimary = includeUpcoming ? a.grandTotalRemaining : a.dueArrearsTotal;
    const bPrimary = includeUpcoming ? b.grandTotalRemaining : b.dueArrearsTotal;
    if (bPrimary !== aPrimary) return bPrimary - aPrimary;
    if (b.grandTotalRemaining !== a.grandTotalRemaining) {
      return b.grandTotalRemaining - a.grandTotalRemaining;
    }
    return a.student.fullName.localeCompare(b.student.fullName, 'id');
  });
}

export function buildAllArrearsWhatsAppMessage(params: {
  summary: StudentAllArrearsRow;
  schoolName: string;
  activeAcademicYear: string;
  messageType?: 'Tunggakan' | 'Pengingat' | 'Tagihan';
  includeUpcoming?: boolean;
  referenceDateIso?: string;
}): string {
  const {
    summary,
    schoolName,
    activeAcademicYear,
    messageType = 'Tunggakan',
    includeUpcoming = false,
    referenceDateIso = new Date().toISOString().slice(0, 10),
  } = params;

  const { student, dueArrearsInvoices, upcomingInvoices } = summary;
  const activeStart = getAcademicStartYear(activeAcademicYear);

  const greetingLine =
    messageType === 'Tunggakan'
      ? `Informasi Seluruh Tunggakan Biaya Sekolah *${schoolName}*:`
      : messageType === 'Pengingat'
      ? `Pengingat Seluruh Tagihan & Tunggakan Sekolah *${schoolName}*:`
      : `Pemberitahuan Rincian Tagihan Sekolah *${schoolName}*:`;

  const targetDue = dueArrearsInvoices;
  const dueByCat = new Map<string, Invoice[]>();
  for (const inv of targetDue) {
    const list = dueByCat.get(inv.category) || [];
    list.push(inv);
    dueByCat.set(inv.category, list);
  }

  const dueSections: string[] = [];
  const sortedDueCats = Array.from(dueByCat.keys()).sort(compareCategoryOrder);
  for (const cat of sortedDueCats) {
    const invs = dueByCat.get(cat) || [];
    const subTotal = invs.reduce((s, i) => s + Math.max(0, toSafeIntegerRupiah(i.remainingAmount)), 0);
    const lines = invs.map((inv) => {
      const invStart = getAcademicStartYear(inv.academicYear);
      const isPrevYear = activeStart > 0 && invStart > 0 && invStart < activeStart;
      const isLate = inv.status === 'Terlambat' || inv.dueDate < referenceDateIso;
      const tagLabel = isPrevYear
        ? ` [Tunggakan TA ${inv.academicYear}]`
        : isLate
        ? ' [Terlambat]'
        : ' [Jatuh Tempo]';
      return `- ${inv.period} (Tempo ${formatTanggalIndonesia(inv.dueDate)}) — Sisa ${formatRupiah(
        inv.remainingAmount
      )}${tagLabel}`;
    });
    dueSections.push(`*${cat}* (${invs.length} item · ${formatRupiah(subTotal)})\n${lines.join('\n')}`);
  }

  const lines: string[] = [
    "Assalamu'alaikum Warahmatullahi Wabarakatuh.",
    '',
    'Yth. Bapak/Ibu Orang Tua/Wali dari:',
    `Nama Siswa: ${student.fullName}`,
    `Kelas: ${student.className} (NISN ${student.nisn})`,
    '',
    greetingLine,
    '',
  ];

  if (summary.previousYearArrearsTotal > 0) {
    lines.push(
      `*Tunggakan Tahun Sebelumnya:* ${formatRupiah(summary.previousYearArrearsTotal)}`
    );
  }

  if (dueSections.length > 0) {
    lines.push(...dueSections.join('\n\n').split('\n'));
    lines.push('');
    lines.push(
      `*Total Tunggakan Jatuh Tempo:* ${formatRupiah(summary.dueArrearsTotal)}`
    );
  } else {
    lines.push('Tidak ada tunggakan yang telah jatuh tempo saat ini.');
  }

  if (includeUpcoming && upcomingInvoices.length > 0) {
    const upcomingLines = upcomingInvoices.map(
      (inv) =>
        `- ${inv.category} (${inv.period}, Tempo ${formatTanggalIndonesia(
          inv.dueDate
        )}) — ${formatRupiah(inv.remainingAmount)}`
    );
    lines.push('');
    lines.push(
      `*Jadwal Tagihan Bulan Mendatang (${upcomingInvoices.length} item · ${formatRupiah(
        summary.upcomingTotal
      )}):*`
    );
    lines.push(...upcomingLines);
    lines.push('');
    lines.push(
      `*Total Seluruh Tagihan Belum Lunas:* ${formatRupiah(summary.grandTotalRemaining)}`
    );
  } else if (upcomingInvoices.length > 0) {
    lines.push(
      `_Catatan: Terdapat ${upcomingInvoices.length} jadwal tagihan bulan mendatang senilai ${formatRupiah(
        summary.upcomingTotal
      )} yang belum jatuh tempo._`
    );
  }

  lines.push('');
  lines.push(
    'Mohon kiranya Bapak/Ibu dapat menyelesaikan pembayaran melalui Bendahara Sekolah. Atas perhatian dan kerja samanya kami ucapkan terima kasih.'
  );
  lines.push('');
  lines.push("Wassalamu'alaikum Warahmatullahi Wabarakatuh.");
  lines.push(schoolName);

  return lines.join('\n');
}

export function computeReportDateRange(params: {
  reportType:
    | 'bulanan'
    | 'semester'
    | 'tahunan'
    | 'spp'
    | 'daftar_ulang'
    | 'infaq'
    | 'donasi'
    | 'tunggakan'
    | 'per_kelas'
    | 'pengeluaran_kategori';
  filterMonth: string;
  filterSemester: 'Ganjil' | 'Genap';
  filterYear: string;
  dateStart?: string;
  dateEnd?: string;
  fallbackYear?: number;
}): {
  startBound: string;
  endBound: string;
  safeYear: number;
  matchesDate: (dateIso: string) => boolean;
} {
  const parsedYear = /^\d{4}$/.test(params.filterYear.trim())
    ? Number.parseInt(params.filterYear.trim(), 10)
    : params.fallbackYear || new Date().getFullYear();

  const manualStart = params.dateStart?.trim() || '';
  const manualEnd = params.dateEnd?.trim() || '';

  let periodStart = '';
  let periodEnd = '';
  if (params.reportType === 'bulanan' && /^\d{4}-\d{2}$/.test(params.filterMonth)) {
    const [y, m] = params.filterMonth.split('-').map((n) => Number.parseInt(n, 10));
    const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0');
    periodStart = `${params.filterMonth}-01`;
    periodEnd = `${params.filterMonth}-${lastDay}`;
  } else if (params.reportType === 'tahunan') {
    periodStart = `${parsedYear}-01-01`;
    periodEnd = `${parsedYear}-12-31`;
  } else if (params.reportType === 'semester') {
    if (params.filterSemester === 'Ganjil') {
      periodStart = `${parsedYear}-07-01`;
      periodEnd = `${parsedYear}-12-31`;
    } else {
      periodStart = `${parsedYear}-01-01`;
      periodEnd = `${parsedYear}-06-30`;
    }
  }

  const startBound =
    manualStart && periodStart
      ? manualStart > periodStart
        ? manualStart
        : periodStart
      : manualStart || periodStart;

  const endBound =
    manualEnd && periodEnd
      ? manualEnd < periodEnd
        ? manualEnd
        : periodEnd
      : manualEnd || periodEnd;

  const matchesDate = (dateIso: string): boolean => {
    if (!dateIso) return false;
    if (manualStart && dateIso < manualStart) return false;
    if (manualEnd && dateIso > manualEnd) return false;
    if (params.reportType === 'bulanan') {
      return dateIso.startsWith(params.filterMonth);
    }
    if (params.reportType === 'tahunan') {
      return dateIso.startsWith(String(parsedYear));
    }
    if (params.reportType === 'semester') {
      if (!dateIso.startsWith(String(parsedYear))) return false;
      const month = Number.parseInt(dateIso.slice(5, 7), 10);
      return params.filterSemester === 'Ganjil'
        ? month >= 7 && month <= 12
        : month >= 1 && month <= 6;
    }
    return true;
  };

  return { startBound, endBound, safeYear: parsedYear, matchesDate };
}

export function openExternalUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const anchor = document.createElement('a');
    anchor.href = parsed.toString();
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } catch {
    return false;
  }
}

export async function safeReadJson<T = Record<string, any>>(res: Response): Promise<T> {
  const raw = await res.text();
  if (!raw || !raw.trim()) {
    if (!res.ok) {
      throw new Error(
        `Server merespons status ${res.status} tanpa data. Pastikan server backend (/api) aktif berjalan.`
      );
    }
    throw new Error('Server mengembalikan respons kosong yang tidak valid.');
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    if (raw.trim().startsWith('<')) {
      throw new Error(
        `Endpoint API mengembalikan halaman HTML (HTTP ${res.status}), bukan JSON. Pastikan server backend (/api) berjalan aktif.`
      );
    }
    throw new Error(`Respons server bukan JSON yang valid (HTTP ${res.status}).`);
  }
}

const ALLOWED_USER_ROLES: UserRole[] = ['administrator', 'bendahara', 'komite', 'siswa'];

export function validateUserAccountPayload(params: {
  mode: 'create' | 'edit';
  existingUsers: Array<{ id: string; username: string; email?: string }>;
  targetUserId?: string;
  username?: string;
  displayName?: string;
  email?: string;
  role?: string;
  password?: string;
}): {
  ok: true;
  username: string;
  displayName: string;
  email?: string;
  role: UserRole;
  password?: string;
} | {
  ok: false;
  error: string;
} {
  const cleanUsername = String(params.username || '').trim();
  const cleanDisplayName = String(params.displayName || '').trim();
  const rawEmail = params.email !== undefined ? String(params.email).trim().toLowerCase() : '';
  const cleanRole = params.role as UserRole;
  const rawPassword = params.password !== undefined ? String(params.password) : '';

  if (!cleanUsername || !cleanDisplayName || !params.role) {
    return { ok: false, error: 'Username, nama lengkap, dan peran wajib diisi.' };
  }
  if (/\s/.test(cleanUsername)) {
    return { ok: false, error: 'Username tidak boleh mengandung spasi.' };
  }
  if (!ALLOWED_USER_ROLES.includes(cleanRole)) {
    return { ok: false, error: 'Peran pengguna tidak valid.' };
  }
  if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return { ok: false, error: 'Format alamat email tidak valid.' };
  }
  if (params.mode === 'create' && rawPassword.length < 6) {
    return { ok: false, error: 'Password awal minimal 6 karakter.' };
  }
  if (params.mode === 'edit' && rawPassword.length > 0 && rawPassword.length < 6) {
    return { ok: false, error: 'Password baru minimal 6 karakter.' };
  }

  const duplicateUsername = params.existingUsers.find(
    (u) =>
      u.id !== params.targetUserId &&
      u.username.trim().toLowerCase() === cleanUsername.toLowerCase()
  );
  if (duplicateUsername) {
    return { ok: false, error: 'Username sudah digunakan oleh akun lain.' };
  }

  if (rawEmail) {
    const duplicateEmail = params.existingUsers.find(
      (u) => u.id !== params.targetUserId && (u.email || '').trim().toLowerCase() === rawEmail
    );
    if (duplicateEmail) {
      return { ok: false, error: 'Email sudah terdaftar pada akun lain.' };
    }
  }

  return {
    ok: true,
    username: cleanUsername,
    displayName: cleanDisplayName,
    email: rawEmail || undefined,
    role: cleanRole,
    password: rawPassword.length > 0 ? rawPassword : undefined,
  };
}

export function validateUserDeleteOrDemote(params: {
  action: 'delete' | 'edit';
  actorUserId: string;
  targetUser: { id: string; role: UserRole; isActive: boolean };
  nextRole?: UserRole;
  nextIsActive?: boolean;
  allUsers: Array<{ id: string; role: UserRole; isActive: boolean }>;
}): { ok: true } | { ok: false; error: string } {
  const activeAdmins = params.allUsers.filter(
    (u) => u.role === 'administrator' && u.isActive
  );

  if (params.action === 'delete') {
    if (params.targetUser.id === params.actorUserId) {
      return { ok: false, error: 'Tidak dapat menghapus akun yang sedang digunakan untuk login.' };
    }
    if (
      params.targetUser.role === 'administrator' &&
      params.targetUser.isActive &&
      activeAdmins.length <= 1
    ) {
      return { ok: false, error: 'Minimal harus tersisa satu akun Administrator aktif.' };
    }
    return { ok: true };
  }

  const nextRole = params.nextRole ?? params.targetUser.role;
  const nextActive = params.nextIsActive ?? params.targetUser.isActive;

  if (params.targetUser.id === params.actorUserId) {
    if (!nextActive) {
      return { ok: false, error: 'Tidak dapat menonaktifkan akun yang sedang login.' };
    }
    if (params.targetUser.role === 'administrator' && nextRole !== 'administrator') {
      return { ok: false, error: 'Tidak dapat menurunkan peran akun Administrator Anda sendiri.' };
    }
  }

  if (
    params.targetUser.role === 'administrator' &&
    params.targetUser.isActive &&
    (nextRole !== 'administrator' || !nextActive) &&
    activeAdmins.length <= 1
  ) {
    return { ok: false, error: 'Minimal harus tersisa satu akun Administrator aktif.' };
  }

  return { ok: true };
}

export function validateStudentDeletion(params: {
  student: Pick<Student, 'id' | 'fullName' | 'nisn'>;
  invoices: Array<Pick<Invoice, 'id' | 'studentId' | 'invoiceNumber' | 'paidAmount'>>;
  incomeTransactions: Array<Pick<IncomeTransaction, 'id' | 'studentId' | 'status' | 'paidAmount'>>;
  cascadeUnpaidInvoices?: boolean;
}):
  | {
      ok: true;
      unpaidInvoiceIds: string[];
    }
  | {
      ok: false;
      reason: 'has_payments' | 'has_unpaid_invoices';
      error: string;
      unpaidCount: number;
    } {
  const { student, invoices, incomeTransactions, cascadeUnpaidInvoices = false } = params;

  const hasValidPayments = incomeTransactions.some(
    (tx) => tx.studentId === student.id && tx.status !== 'Dibatalkan'
  );
  const hasPaidInvoices = invoices.some(
    (inv) => inv.studentId === student.id && toSafeIntegerRupiah(inv.paidAmount) > 0
  );

  if (hasValidPayments || hasPaidInvoices) {
    return {
      ok: false,
      reason: 'has_payments',
      unpaidCount: 0,
      error: `Siswa ${student.fullName} sudah memiliki riwayat pembayaran atau tagihan yang terbayar. Ubah status menjadi Lulus/Pindah/Nonaktif atau batalkan transaksi terkait terlebih dahulu demi keutuhan pembukuan.`,
    };
  }

  const unpaidInvoices = invoices.filter(
    (inv) => inv.studentId === student.id && toSafeIntegerRupiah(inv.paidAmount) <= 0
  );
  if (unpaidInvoices.length > 0 && !cascadeUnpaidInvoices) {
    return {
      ok: false,
      reason: 'has_unpaid_invoices',
      unpaidCount: unpaidInvoices.length,
      error: `Siswa ${student.fullName} masih memiliki ${unpaidInvoices.length} tagihan belum dibayar. Centang konfirmasi penghapusan tagihan terkait untuk menghapus permanen.`,
    };
  }

  return {
    ok: true,
    unpaidInvoiceIds: unpaidInvoices.map((inv) => inv.id),
  };
}

export function dedupeCleanStringList(items: unknown[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function mutateStringMasterList(params: {
  items: string[];
  action: 'add' | 'edit' | 'delete';
  value?: string;
  targetValue?: string;
  nextValue?: string;
  label: string;
}): { ok: true; items: string[] } | { ok: false; error: string } {
  const label = params.label.trim() || 'item';
  const current = dedupeCleanStringList(params.items);

  if (params.action === 'add') {
    const clean = String(params.value ?? '').trim();
    if (!clean) {
      return { ok: false, error: `Nama ${label} tidak boleh kosong.` };
    }
    if (current.some((item) => item.toLowerCase() === clean.toLowerCase())) {
      return { ok: false, error: `Data ${label} "${clean}" sudah terdaftar.` };
    }
    return { ok: true, items: [...current, clean] };
  }

  if (params.action === 'edit') {
    const target = String(params.targetValue ?? '').trim();
    const cleanNext = String(params.nextValue ?? '').trim();
    const idx = current.findIndex((item) => item === target);
    if (idx === -1) {
      return { ok: false, error: `Data ${label} yang dipilih tidak ditemukan.` };
    }
    if (!cleanNext) {
      return { ok: false, error: `Nama ${label} baru tidak boleh kosong.` };
    }
    if (
      current.some(
        (item, i) => i !== idx && item.toLowerCase() === cleanNext.toLowerCase()
      )
    ) {
      return { ok: false, error: `Data ${label} "${cleanNext}" sudah terdaftar.` };
    }
    const nextList = [...current];
    nextList[idx] = cleanNext;
    return { ok: true, items: nextList };
  }

  const target = String(params.targetValue ?? '').trim();
  const idx = current.findIndex((item) => item === target);
  if (idx === -1) {
    return { ok: false, error: `Data ${label} yang dipilih tidak ditemukan.` };
  }
  if (current.length <= 1) {
    return { ok: false, error: `Minimal harus tersisa satu ${label} aktif.` };
  }
  return {
    ok: true,
    items: current.filter((_, i) => i !== idx),
  };
}

const VALID_PAYMENT_METHODS: PaymentMethod[] = ['Tunai', 'Transfer Bank', 'QRIS', 'Lainnya'];

function isValidPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && VALID_PAYMENT_METHODS.includes(value as PaymentMethod);
}

export function applyIncomeTransactionEdit(params: {
  transaction: IncomeTransaction;
  allIncomeTransactions?: IncomeTransaction[];
  linkedInvoice?: Invoice;
  updates: {
    txDate?: string;
    paidAmount?: number;
    paymentMethod?: PaymentMethod;
    category?: string;
    period?: string;
    notes?: string;
  };
  referenceDateIso?: string;
  nowIso?: string;
}): {
  updatedTransaction: IncomeTransaction;
  updatedInvoice?: Invoice;
  previousPaidAmount: number;
} {
  const {
    transaction,
    linkedInvoice,
    updates,
    referenceDateIso,
    nowIso = new Date().toISOString(),
  } = params;

  const nextDate =
    updates.txDate !== undefined ? String(updates.txDate).trim() : transaction.txDate;
  if (!nextDate) {
    throw new Error('Tanggal transaksi wajib diisi.');
  }

  const nextMethod = updates.paymentMethod ?? transaction.paymentMethod;
  if (!isValidPaymentMethod(nextMethod)) {
    throw new Error('Metode pembayaran tidak valid.');
  }

  const nextNotes = updates.notes !== undefined ? String(updates.notes).trim() : transaction.notes;

  if (transaction.status === 'Dibatalkan') {
    if (
      updates.paidAmount !== undefined &&
      toSafeIntegerRupiah(updates.paidAmount) !== transaction.paidAmount
    ) {
      throw new Error('Transaksi yang sudah dibatalkan tidak dapat diubah nominal pembayarannya.');
    }
    const nextCategory = !transaction.invoiceId && updates.category !== undefined
      ? String(updates.category).trim() || transaction.category
      : transaction.category;
    const nextPeriod = !transaction.invoiceId && updates.period !== undefined
      ? String(updates.period).trim() || transaction.period
      : transaction.period;

    return {
      previousPaidAmount: transaction.paidAmount,
      updatedTransaction: {
        ...transaction,
        txDate: nextDate,
        paymentMethod: nextMethod,
        category: nextCategory,
        period: nextPeriod,
        notes: nextNotes,
      },
    };
  }

  const nextPaid =
    updates.paidAmount !== undefined
      ? toSafeIntegerRupiah(updates.paidAmount)
      : transaction.paidAmount;
  if (nextPaid <= 0) {
    throw new Error('Nominal pembayaran harus lebih dari Rp0.');
  }

  if (linkedInvoice) {
    const paidBeforeThisTx = Math.max(
      0,
      toSafeIntegerRupiah(linkedInvoice.paidAmount) - toSafeIntegerRupiah(transaction.paidAmount)
    );
    const totalBill = toSafeIntegerRupiah(linkedInvoice.totalAmount);
    const nextInvoicePaid = paidBeforeThisTx + nextPaid;
    if (nextInvoicePaid > totalBill) {
      const maxAllowed = Math.max(0, totalBill - paidBeforeThisTx);
      throw new Error(
        `Nominal baru (${formatRupiah(nextPaid)}) melebihi sisa batas tagihan (${formatRupiah(maxAllowed)}).`
      );
    }

    const nextRemaining = Math.max(0, totalBill - nextInvoicePaid);
    const refDate = referenceDateIso || nowIso.slice(0, 10);
    const nextInvoiceStatus = computeInvoiceStatus(
      totalBill,
      nextInvoicePaid,
      linkedInvoice.dueDate,
      refDate
    );
    const updatedInvoice: Invoice = {
      ...linkedInvoice,
      paidAmount: nextInvoicePaid,
      remainingAmount: nextRemaining,
      status: nextInvoiceStatus,
      updatedAt: nowIso,
    };

    const updatedTransaction: IncomeTransaction = {
      ...transaction,
      txDate: nextDate,
      paidAmount: nextPaid,
      remainingAfter: nextRemaining,
      paymentMethod: nextMethod,
      notes: nextNotes,
      status: nextRemaining === 0 ? 'Lunas' : 'Dibayar Sebagian',
    };

    return {
      previousPaidAmount: transaction.paidAmount,
      updatedTransaction,
      updatedInvoice,
    };
  }

  const nextCategory =
    updates.category !== undefined ? String(updates.category).trim() : transaction.category;
  const nextPeriod =
    updates.period !== undefined ? String(updates.period).trim() : transaction.period;
  if (!nextCategory) {
    throw new Error('Kategori pendapatan wajib diisi.');
  }
  if (!nextPeriod) {
    throw new Error('Periode pendapatan wajib diisi.');
  }

  return {
    previousPaidAmount: transaction.paidAmount,
    updatedTransaction: {
      ...transaction,
      txDate: nextDate,
      category: nextCategory,
      period: nextPeriod,
      billAmount: transaction.invoiceId ? transaction.billAmount : nextPaid,
      paidAmount: nextPaid,
      remainingAfter: transaction.invoiceId ? transaction.remainingAfter : 0,
      paymentMethod: nextMethod,
      notes: nextNotes,
      status: transaction.invoiceId ? transaction.status : 'Lunas',
    },
  };
}

export function applyIncomeTransactionDeletion(params: {
  targetId: string;
  incomeTransactions: IncomeTransaction[];
  invoices: Invoice[];
  referenceDateIso?: string;
  nowIso?: string;
}): {
  deletedTransaction: IncomeTransaction;
  incomeTransactions: IncomeTransaction[];
  invoices: Invoice[];
  updatedInvoice?: Invoice;
} {
  const {
    targetId,
    incomeTransactions,
    invoices,
    referenceDateIso,
    nowIso = new Date().toISOString(),
  } = params;

  const target = incomeTransactions.find((tx) => tx.id === targetId);
  if (!target) {
    throw new Error('Transaksi pendapatan tidak ditemukan.');
  }

  const nextIncomes = incomeTransactions.filter((tx) => tx.id !== targetId);
  let updatedInvoice: Invoice | undefined;

  const nextInvoices = invoices.map((inv) => {
    if (!target.invoiceId || target.status === 'Dibatalkan' || inv.id !== target.invoiceId) {
      return inv;
    }
    const nextPaid = Math.max(
      0,
      toSafeIntegerRupiah(inv.paidAmount) - toSafeIntegerRupiah(target.paidAmount)
    );
    const totalBill = toSafeIntegerRupiah(inv.totalAmount);
    const nextRemaining = Math.max(0, totalBill - nextPaid);
    const nextStatus = computeInvoiceStatus(
      totalBill,
      nextPaid,
      inv.dueDate,
      referenceDateIso || nowIso.slice(0, 10)
    );
    updatedInvoice = {
      ...inv,
      paidAmount: nextPaid,
      remainingAmount: nextRemaining,
      status: nextStatus,
      updatedAt: nowIso,
    };
    return updatedInvoice;
  });

  return {
    deletedTransaction: target,
    incomeTransactions: nextIncomes,
    invoices: nextInvoices,
    updatedInvoice,
  };
}

export function applyExpenseTransactionEdit(params: {
  expense: ExpenseTransaction;
  updates: {
    txDate?: string;
    category?: string;
    recipientName?: string;
    description?: string;
    amount?: number;
    paymentMethod?: PaymentMethod;
    fundingSource?: string;
    proofImage?: string | null;
    notes?: string;
  };
}): ExpenseTransaction {
  const { expense, updates } = params;

  const nextDate = updates.txDate !== undefined ? String(updates.txDate).trim() : expense.txDate;
  const nextCategory =
    updates.category !== undefined ? String(updates.category).trim() : expense.category;
  const nextRecipient =
    updates.recipientName !== undefined
      ? String(updates.recipientName).trim()
      : expense.recipientName;
  const nextDesc =
    updates.description !== undefined ? String(updates.description).trim() : expense.description;
  const nextMethod = updates.paymentMethod ?? expense.paymentMethod;
  const nextFunding =
    updates.fundingSource !== undefined
      ? String(updates.fundingSource).trim() || expense.fundingSource
      : expense.fundingSource;
  const nextNotes = updates.notes !== undefined ? String(updates.notes).trim() : expense.notes;

  if (!nextDate || !nextCategory || !nextRecipient || !nextDesc) {
    throw new Error('Tanggal, kategori, nama penerima, dan uraian pengeluaran wajib diisi.');
  }
  if (!isValidPaymentMethod(nextMethod)) {
    throw new Error('Metode pembayaran pengeluaran tidak valid.');
  }

  let nextAmount = expense.amount;
  if (updates.amount !== undefined) {
    const parsed = toSafeIntegerRupiah(updates.amount);
    if (expense.status === 'Dibatalkan' && parsed !== expense.amount) {
      throw new Error('Pengeluaran yang sudah dibatalkan tidak dapat diubah nominalnya.');
    }
    if (parsed <= 0) {
      throw new Error('Nominal pengeluaran harus lebih dari Rp0.');
    }
    nextAmount = parsed;
  }

  let nextProof = expense.proofImage;
  if (updates.proofImage === null || updates.proofImage === '') {
    nextProof = undefined;
  } else if (typeof updates.proofImage === 'string' && updates.proofImage.trim()) {
    nextProof = updates.proofImage;
  }

  return {
    ...expense,
    txDate: nextDate,
    category: nextCategory,
    recipientName: nextRecipient,
    description: nextDesc,
    amount: nextAmount,
    paymentMethod: nextMethod,
    fundingSource: nextFunding,
    proofImage: nextProof,
    notes: nextNotes,
  };
}

export type FinancialClearScope = 'invoices' | 'income' | 'expense' | 'reports';

export function clearFinancialCollections(params: {
  scope: FinancialClearScope;
  invoices: Invoice[];
  recurringRules: RecurringBillingRule[];
  incomeTransactions: IncomeTransaction[];
  expenseTransactions: ExpenseTransaction[];
  cashAdjustments: CashAdjustment[];
  referenceDateIso?: string;
  nowIso?: string;
}): {
  invoices: Invoice[];
  recurringRules: RecurringBillingRule[];
  incomeTransactions: IncomeTransaction[];
  expenseTransactions: ExpenseTransaction[];
  cashAdjustments: CashAdjustment[];
  clearedCounts: {
    invoices: number;
    recurringRules: number;
    incomeTransactions: number;
    expenseTransactions: number;
    cashAdjustments: number;
  };
} {
  const {
    scope,
    invoices,
    recurringRules,
    incomeTransactions,
    expenseTransactions,
    cashAdjustments,
    referenceDateIso,
    nowIso = new Date().toISOString(),
  } = params;
  const refDate = referenceDateIso || nowIso.slice(0, 10);

  if (scope === 'invoices') {
    return {
      invoices: [],
      recurringRules: [],
      incomeTransactions: incomeTransactions.map((tx) =>
        tx.invoiceId ? { ...tx, invoiceId: undefined } : tx
      ),
      expenseTransactions,
      cashAdjustments,
      clearedCounts: {
        invoices: invoices.length,
        recurringRules: recurringRules.length,
        incomeTransactions: 0,
        expenseTransactions: 0,
        cashAdjustments: 0,
      },
    };
  }

  if (scope === 'income') {
    return {
      invoices: invoices.map((inv) => {
        const total = toSafeIntegerRupiah(inv.totalAmount);
        return {
          ...inv,
          paidAmount: 0,
          remainingAmount: total,
          status: computeInvoiceStatus(total, 0, inv.dueDate, refDate),
          updatedAt: nowIso,
        };
      }),
      recurringRules,
      incomeTransactions: [],
      expenseTransactions,
      cashAdjustments,
      clearedCounts: {
        invoices: 0,
        recurringRules: 0,
        incomeTransactions: incomeTransactions.length,
        expenseTransactions: 0,
        cashAdjustments: 0,
      },
    };
  }

  if (scope === 'expense') {
    return {
      invoices,
      recurringRules,
      incomeTransactions,
      expenseTransactions: [],
      cashAdjustments,
      clearedCounts: {
        invoices: 0,
        recurringRules: 0,
        incomeTransactions: 0,
        expenseTransactions: expenseTransactions.length,
        cashAdjustments: 0,
      },
    };
  }

  // scope === 'reports': clear all financial statements/records cleanly
  return {
    invoices: [],
    recurringRules: [],
    incomeTransactions: [],
    expenseTransactions: [],
    cashAdjustments: [],
    clearedCounts: {
      invoices: invoices.length,
      recurringRules: recurringRules.length,
      incomeTransactions: incomeTransactions.length,
      expenseTransactions: expenseTransactions.length,
      cashAdjustments: cashAdjustments.length,
    },
  };
}


