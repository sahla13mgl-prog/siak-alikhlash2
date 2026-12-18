import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Download,
  Eye,
  FileText,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Scale,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppDatabaseState,
  CashAdjustment,
  ExpenseTransaction,
  IncomeTransaction,
  Invoice,
  PaymentMethod,
  UserAccount,
} from '../types';
import {
  formatRupiah,
  formatTanggalIndonesia,
  isInvoiceDueOrOverdue,
  listAcademicYearSppMonths,
  resolveSppYearMonth,
  safeReadJson,
  toSafeIntegerRupiah,
  type SppYearPackageScope,
} from '../utils/finance';
import { exportFormalReportPdf, exportRowsToExcel } from '../utils/exportUtils';
import { StudentSearchSelect } from './StudentSearchSelect';

interface TransactionsViewProps {
  mode: 'income' | 'expense' | 'adjustment';
  state: AppDatabaseState;
  currentUser: UserAccount;
  token: string;
  preselectedInvoice: Invoice | null;
  autoOpenModal?: 'income' | 'expense' | null;
  preselectedCategory?: 'Daftar Ulang' | 'SPP' | 'all' | null;
  preselectedStudentId?: string | null;
  preselectedPayMode?: 'default' | 'all_arrears' | 'spp_full_year' | null;
  onClearPreselectedInvoice: () => void;
  onRefresh: () => Promise<void>;
  onOpenReceipt: (tx: IncomeTransaction) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  mode,
  state,
  currentUser,
  token,
  preselectedInvoice,
  autoOpenModal = null,
  preselectedCategory = null,
  preselectedStudentId = null,
  preselectedPayMode = null,
  onClearPreselectedInvoice,
  onRefresh,
  onOpenReceipt,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');

  const activeAcademicYear = state.schoolProfile.activeAcademicYear;
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const initialBillCat: 'all' | 'Daftar Ulang' | 'SPP' | null =
    preselectedCategory ||
    (preselectedInvoice
      ? preselectedInvoice.category === 'Daftar Ulang'
        ? 'Daftar Ulang'
        : preselectedInvoice.category === 'SPP'
        ? 'SPP'
        : 'all'
      : null);
  const isOtherPreselectedCategory =
    Boolean(preselectedInvoice) &&
    preselectedInvoice!.category !== 'Daftar Ulang' &&
    preselectedInvoice!.category !== 'SPP';

  const initialStudentId = preselectedInvoice?.studentId || preselectedStudentId || '';

  const inferStudentMonthlySpp = (stuId: string): number => {
    const existingSpp = state.invoices.find(
      (i) => i.studentId === stuId && i.category.trim().toLowerCase() === 'spp' && i.totalAmount > 0
    );
    if (existingSpp) return existingSpp.totalAmount;
    const anySpp = state.invoices.find(
      (i) => i.category.trim().toLowerCase() === 'spp' && i.totalAmount > 0
    );
    return anySpp ? anySpp.totalAmount : 140000;
  };

  const initialSelectedIds: string[] = (() => {
    if (preselectedInvoice) return [preselectedInvoice.id];
    if (!initialStudentId) return [];
    const stuOpen = state.invoices
      .filter((i) => i.studentId === initialStudentId && i.remainingAmount > 0)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    if (preselectedPayMode === 'all_arrears') {
      const catPool =
        initialBillCat && initialBillCat !== 'all'
          ? stuOpen.filter((i) => i.category.trim().toLowerCase() === initialBillCat.toLowerCase())
          : stuOpen;
      const dueOnly = catPool.filter((i) => isInvoiceDueOrOverdue(i, activeAcademicYear, todayIso));
      return (dueOnly.length > 0 ? dueOnly : catPool).map((i) => i.id);
    }
    if (initialBillCat && initialBillCat !== 'all') {
      const firstOpen = stuOpen.find(
        (i) => i.category.trim().toLowerCase() === initialBillCat.toLowerCase()
      );
      return firstOpen ? [firstOpen.id] : [];
    }
    if (initialBillCat === 'all' && stuOpen.length > 0) {
      return stuOpen.map((i) => i.id);
    }
    return [];
  })();

  const initialTotalSelected = initialSelectedIds.reduce((sum, id) => {
    const found = state.invoices.find((i) => i.id === id);
    return sum + (found ? found.remainingAmount : 0);
  }, 0);

  // Income Modal
  const [showIncomeModal, setShowIncomeModal] = useState(
    Boolean(preselectedInvoice) || autoOpenModal === 'income'
  );
  const [paymentSourceType, setPaymentSourceType] = useState<'invoice' | 'direct'>('invoice');
  const [selectedStudentId, setSelectedStudentId] = useState(initialStudentId);
  const [billCategory, setBillCategory] = useState<'all' | 'Daftar Ulang' | 'SPP' | null>(
    initialBillCat
  );
  const [usePreselectedOther, setUsePreselectedOther] = useState(isOtherPreselectedCategory);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>(initialSelectedIds);
  const [sppPackageScope, setSppPackageScope] = useState<SppYearPackageScope | null>(
    preselectedPayMode === 'spp_full_year' ? 'full_year' : null
  );
  const [sppPackageAy, setSppPackageAy] = useState(activeAcademicYear);
  const [sppPackageMonthlyAmount, setSppPackageMonthlyAmount] = useState(
    initialStudentId ? String(inferStudentMonthlySpp(initialStudentId)) : '250000'
  );
  const [sppPackageDueDay, setSppPackageDueDay] = useState('10');

  const [incomeCategory, setIncomeCategory] = useState(
    preselectedInvoice?.category || state.settings.incomeCategories[1] || 'SPP'
  );
  const [incomePeriod, setIncomePeriod] = useState(preselectedInvoice?.period || 'Desember 2026');
  const [incomePaidAmount, setIncomePaidAmount] = useState(
    initialTotalSelected > 0 ? String(initialTotalSelected) : ''
  );
  const [incomeMethod, setIncomeMethod] = useState<PaymentMethod>('Tunai');
  const [incomeDate, setIncomeDate] = useState(new Date().toISOString().slice(0, 10));
  const [incomeNotes, setIncomeNotes] = useState('');

  // Expense Modal
  const [showExpenseModal, setShowExpenseModal] = useState(autoOpenModal === 'expense');
  const [expCategory, setExpCategory] = useState(state.settings.expenseCategories[0] || '');
  const [expRecipient, setExpRecipient] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState<PaymentMethod>('Tunai');
  const [expFunding, setExpFunding] = useState('Kas Utama Sekolah');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expProofImage, setExpProofImage] = useState('');
  const [expNotes, setExpNotes] = useState('');

  // Adjustment Modal
  const [showAdjModal, setShowAdjModal] = useState(false);
  const [adjType, setAdjType] = useState<CashAdjustment['type']>('Koreksi Kas');
  const [adjDirection, setAdjDirection] = useState<'in' | 'out'>('in');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjNotes, setAdjNotes] = useState('');
  const [adjDate, setAdjDate] = useState(new Date().toISOString().slice(0, 10));

  // Reversal Modal
  const [reversalTarget, setReversalTarget] = useState<{
    kind: 'income' | 'expense';
    id: string;
    label: string;
  } | null>(null);
  const [reversalReason, setReversalReason] = useState('');

  // Expense Proof Nota Modal
  const [proofPreview, setProofPreview] = useState<{ title: string; image: string } | null>(null);

  // Edit / Delete / Bulk Clear States
  const [editingIncome, setEditingIncome] = useState<IncomeTransaction | null>(null);
  const [editIncDate, setEditIncDate] = useState('');
  const [editIncAmount, setEditIncAmount] = useState('');
  const [editIncMethod, setEditIncMethod] = useState<PaymentMethod>('Tunai');
  const [editIncCategory, setEditIncCategory] = useState('');
  const [editIncPeriod, setEditIncPeriod] = useState('');
  const [editIncNotes, setEditIncNotes] = useState('');
  const [deleteIncomeTarget, setDeleteIncomeTarget] = useState<IncomeTransaction | null>(null);

  const [editingExpense, setEditingExpense] = useState<ExpenseTransaction | null>(null);
  const [deleteExpenseTarget, setDeleteExpenseTarget] = useState<ExpenseTransaction | null>(null);

  const [showClearConfirm, setShowClearConfirm] = useState<'income' | 'expense' | null>(null);
  const [clearingScope, setClearingScope] = useState(false);

  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (
      !showIncomeModal &&
      !showExpenseModal &&
      !showAdjModal &&
      !reversalTarget &&
      !proofPreview &&
      !editingIncome &&
      !deleteIncomeTarget &&
      !deleteExpenseTarget &&
      !showClearConfirm
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showIncomeModal) {
          setShowIncomeModal(false);
          onClearPreselectedInvoice();
        }
        setShowExpenseModal(false);
        setEditingExpense(null);
        setShowAdjModal(false);
        setReversalTarget(null);
        setProofPreview(null);
        setEditingIncome(null);
        setDeleteIncomeTarget(null);
        setDeleteExpenseTarget(null);
        if (!clearingScope) setShowClearConfirm(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showIncomeModal,
    showExpenseModal,
    showAdjModal,
    reversalTarget,
    proofPreview,
    editingIncome,
    deleteIncomeTarget,
    deleteExpenseTarget,
    showClearConfirm,
    clearingScope,
    onClearPreselectedInvoice,
  ]);

  useEffect(() => {
    const cats = state.settings.expenseCategories;
    if (cats.length > 0 && !cats.includes(expCategory)) {
      setExpCategory(cats[0]);
    }
  }, [state.settings.expenseCategories, expCategory]);

  const isAdmin = currentUser.role === 'administrator';
  const isStaff = isAdmin || currentUser.role === 'bendahara';
  const isSiswa = currentUser.role === 'siswa';

  const selectedStudent = useMemo(
    () => state.students.find((s) => s.id === selectedStudentId) || null,
    [state.students, selectedStudentId]
  );

  const categorySummaries = useMemo(() => {
    const summarize = (cat: 'all' | 'Daftar Ulang' | 'SPP') => {
      if (!selectedStudentId) return { count: 0, totalRemaining: 0, dueCount: 0, dueRemaining: 0 };
      const items = state.invoices.filter(
        (i) =>
          i.studentId === selectedStudentId &&
          i.remainingAmount > 0 &&
          (cat === 'all' || i.category.trim().toLowerCase() === cat.toLowerCase())
      );
      const dueItems = items.filter((i) =>
        isInvoiceDueOrOverdue(i, activeAcademicYear, todayIso)
      );
      return {
        count: items.length,
        totalRemaining: items.reduce((sum, i) => sum + i.remainingAmount, 0),
        dueCount: dueItems.length,
        dueRemaining: dueItems.reduce((sum, i) => sum + i.remainingAmount, 0),
      };
    };
    return {
      all: summarize('all'),
      'Daftar Ulang': summarize('Daftar Ulang'),
      SPP: summarize('SPP'),
    };
  }, [state.invoices, selectedStudentId, activeAcademicYear, todayIso]);

  // Open invoices for selected student filtered by clicked category, sorted due/overdue first then by due date
  const studentOpenInvoices = useMemo(() => {
    if (!selectedStudentId) return [];
    if (usePreselectedOther && preselectedInvoice) {
      return state.invoices.filter(
        (i) => i.id === preselectedInvoice.id && i.remainingAmount > 0
      );
    }
    if (!billCategory) return [];
    const matches = state.invoices.filter(
      (i) =>
        i.studentId === selectedStudentId &&
        i.remainingAmount > 0 &&
        (billCategory === 'all' || i.category.trim().toLowerCase() === billCategory.toLowerCase())
    );
    return matches.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [state.invoices, selectedStudentId, billCategory, usePreselectedOther, preselectedInvoice]);

  const selectedInvoicesList = useMemo(() => {
    const idSet = new Set(selectedInvoiceIds);
    return studentOpenInvoices.filter((inv) => idSet.has(inv.id));
  }, [studentOpenInvoices, selectedInvoiceIds]);

  const activeSingleInvoice =
    selectedInvoicesList.length === 1 ? selectedInvoicesList[0] : undefined;

  const sppPackagePreview = useMemo(() => {
    if (!selectedStudentId || !sppPackageScope) return null;
    const specs = listAcademicYearSppMonths(sppPackageAy, sppPackageScope);
    const parsedMonthly = toSafeIntegerRupiah(sppPackageMonthlyAmount);
    const stuSppInvoices = state.invoices.filter(
      (inv) =>
        inv.studentId === selectedStudentId &&
        inv.category.trim().toLowerCase() === 'spp' &&
        inv.academicYear === sppPackageAy
    );

    const months = specs.map((spec) => {
      const existing = stuSppInvoices.find((inv) => {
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
        const rem = Math.max(0, toSafeIntegerRupiah(existing.remainingAmount));
        return {
          ...spec,
          state: rem === 0 ? ('paid' as const) : ('existing_unpaid' as const),
          chargeAmount: rem,
          invoice: existing,
        };
      }
      return {
        ...spec,
        state: 'new_issue' as const,
        chargeAmount: Math.max(0, parsedMonthly),
        invoice: undefined,
      };
    });

    const unpaidOrNew = months.filter((m) => m.chargeAmount > 0);
    const totalPackageAmount = unpaidOrNew.reduce((s, m) => s + m.chargeAmount, 0);
    const alreadyPaidCount = months.filter((m) => m.state === 'paid').length;
    const newIssueCount = months.filter((m) => m.state === 'new_issue').length;

    return {
      months,
      unpaidOrNewCount: unpaidOrNew.length,
      alreadyPaidCount,
      newIssueCount,
      totalPackageAmount,
    };
  }, [selectedStudentId, sppPackageScope, sppPackageAy, sppPackageMonthlyAmount, state.invoices]);

  const getStudentBillHint = (studentIdValue: string): string => {
    const openAll = state.invoices.filter(
      (i) => i.studentId === studentIdValue && i.remainingAmount > 0
    );
    if (openAll.length === 0) return 'Lunas';
    const total = openAll.reduce((sum, i) => sum + i.remainingAmount, 0);
    return `Total ${formatRupiah(total)}`;
  };

  const applySelectionToIds = (ids: string[], pool: Invoice[]) => {
    setSppPackageScope(null);
    setSelectedInvoiceIds(ids);
    const sum = pool
      .filter((i) => ids.includes(i.id))
      .reduce((acc, i) => acc + i.remainingAmount, 0);
    setIncomePaidAmount(sum > 0 ? String(sum) : '');
  };

  const syncSelectionForCategory = (
    stuId: string,
    cat: 'all' | 'Daftar Ulang' | 'SPP',
    selectAllMode: 'first' | 'due_only' | 'all' = cat === 'all' ? 'due_only' : 'first'
  ) => {
    const pool = state.invoices
      .filter(
        (i) =>
          i.studentId === stuId &&
          i.remainingAmount > 0 &&
          (cat === 'all' || i.category.trim().toLowerCase() === cat.toLowerCase())
      )
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    if (pool.length === 0) {
      applySelectionToIds([], pool);
      return;
    }

    if (selectAllMode === 'all') {
      applySelectionToIds(
        pool.map((i) => i.id),
        pool
      );
      return;
    }
    if (selectAllMode === 'due_only') {
      const dueItems = pool.filter((i) => isInvoiceDueOrOverdue(i, activeAcademicYear, todayIso));
      const chosen = dueItems.length > 0 ? dueItems : pool;
      applySelectionToIds(
        chosen.map((i) => i.id),
        pool
      );
      return;
    }
    const prioritized =
      pool.find((i) => isInvoiceDueOrOverdue(i, activeAcademicYear, todayIso)) || pool[0];
    applySelectionToIds([prioritized.id], pool);
  };

  const toggleInvoiceCheckbox = (inv: Invoice) => {
    setSppPackageScope(null);
    const exists = selectedInvoiceIds.includes(inv.id);
    const nextIds = exists
      ? selectedInvoiceIds.filter((id) => id !== inv.id)
      : [...selectedInvoiceIds, inv.id];
    applySelectionToIds(nextIds, studentOpenInvoices);
  };

  const filteredIncomes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.incomeTransactions.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (dateStart && t.txDate < dateStart) return false;
      if (dateEnd && t.txDate > dateEnd) return false;
      if (!q) return true;
      return (
        t.txNumber.toLowerCase().includes(q) ||
        t.receiptNumber.toLowerCase().includes(q) ||
        (t.studentName || '').toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.notes.toLowerCase().includes(q)
      );
    });
  }, [state.incomeTransactions, categoryFilter, dateStart, dateEnd, searchQuery]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.expenseTransactions.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (dateStart && t.txDate < dateStart) return false;
      if (dateEnd && t.txDate > dateEnd) return false;
      if (!q) return true;
      return (
        t.txNumber.toLowerCase().includes(q) ||
        t.recipientName.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
  }, [state.expenseTransactions, categoryFilter, dateStart, dateEnd, searchQuery]);

  const handleRecordIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (paymentSourceType === 'invoice') {
        if (!selectedStudentId) {
          throw new Error('Silakan cari dan pilih siswa terlebih dahulu.');
        }
        if (!billCategory && !usePreselectedOther) {
          throw new Error('Silakan pilih Semua Tunggakan, Daftar Ulang, atau SPP terlebih dahulu.');
        }

        const isBatchOrFullYear =
          Boolean(sppPackageScope) || selectedInvoicesList.length > 1;

        if (isBatchOrFullYear) {
          if (sppPackageScope && (!sppPackagePreview || sppPackagePreview.unpaidOrNewCount === 0)) {
            throw new Error(
              `Seluruh bulan SPP pada paket TA ${sppPackageAy} tersebut sudah berstatus Lunas.`
            );
          }
          if (!sppPackageScope && selectedInvoicesList.length === 0) {
            throw new Error('Pilih minimal satu tagihan yang akan dibayar.');
          }

          const res = await fetch('/api/income/batch', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              txDate: incomeDate,
              studentId: selectedStudentId,
              invoiceIds: sppPackageScope
                ? selectedInvoicesList
                    .filter((i) => i.category.trim().toLowerCase() !== 'spp')
                    .map((i) => i.id)
                : selectedInvoicesList.map((i) => i.id),
              paymentMethod: incomeMethod,
              notes:
                incomeNotes.trim() ||
                (sppPackageScope === 'full_year'
                  ? `Pelunasan SPP Full Setahun TA ${sppPackageAy} (Jul-Des & Jan-Jun)`
                  : sppPackageScope === 'ganjil'
                  ? `Pelunasan SPP Semester Ganjil TA ${sppPackageAy} (Jul-Des)`
                  : sppPackageScope === 'genap'
                  ? `Pelunasan SPP Semester Genap TA ${sppPackageAy} (Jan-Jun)`
                  : ''),
              ensureFullYearSpp: sppPackageScope
                ? {
                    academicYear: sppPackageAy,
                    scopePeriod: sppPackageScope,
                    monthlyAmount: Number(sppPackageMonthlyAmount),
                    dueDay: Number(sppPackageDueDay) || 10,
                  }
                : undefined,
            }),
          });
          const data = await safeReadJson(res);
          if (!res.ok) throw new Error(data.error || 'Gagal mencatat pembayaran gabungan.');
          setShowIncomeModal(false);
          onClearPreselectedInvoice();
          setSppPackageScope(null);
          setSelectedInvoiceIds([]);
          setIncomePaidAmount('');
          setIncomeNotes('');
          await onRefresh();
          onNotify(
            'success',
            `${data.transactions.length} pembayaran tagihan (${data.primaryTransaction.receiptNumber}) senilai total ${formatRupiah(
              data.totalPaid
            )} berhasil dicatat.`
          );
          onOpenReceipt(data.primaryTransaction);
          return;
        }

        const singleInvoice = activeSingleInvoice;
        if (!singleInvoice) {
          throw new Error('Pilih minimal satu tagihan atau gunakan opsi Bayar Full SPP Setahun.');
        }

        const res = await fetch('/api/income', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            txDate: incomeDate,
            invoiceId: singleInvoice.id,
            studentId: singleInvoice.studentId,
            category: singleInvoice.category,
            period: singleInvoice.period,
            billAmount: singleInvoice.totalAmount,
            paidAmount: Number(incomePaidAmount),
            paymentMethod: incomeMethod,
            notes: incomeNotes,
          }),
        });
        const data = await safeReadJson(res);
        if (!res.ok) throw new Error(data.error || 'Gagal mencatat pembayaran.');
        setShowIncomeModal(false);
        onClearPreselectedInvoice();
        setSelectedInvoiceIds([]);
        setIncomePaidAmount('');
        setIncomeNotes('');
        await onRefresh();
        onNotify(
          'success',
          `Pembayaran ${data.transaction.txNumber} (${formatRupiah(
            data.transaction.paidAmount
          )}) tercatat. Sisa tagihan: ${formatRupiah(data.transaction.remainingAfter)}.`
        );
        onOpenReceipt(data.transaction);
        return;
      }

      const res = await fetch('/api/income', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          txDate: incomeDate,
          category: incomeCategory,
          period: incomePeriod,
          billAmount: Number(incomePaidAmount),
          paidAmount: Number(incomePaidAmount),
          paymentMethod: incomeMethod,
          notes: incomeNotes,
        }),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal mencatat pendapatan.');
      setShowIncomeModal(false);
      onClearPreselectedInvoice();
      setIncomePaidAmount('');
      setIncomeNotes('');
      await onRefresh();
      onNotify(
        'success',
        `Pendapatan ${data.transaction.txNumber} (${formatRupiah(
          data.transaction.paidAmount
        )}) berhasil dicatat.`
      );
      onOpenReceipt(data.transaction);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditIncomeModal = (tx: IncomeTransaction) => {
    setEditingIncome(tx);
    setEditIncDate(tx.txDate);
    setEditIncAmount(String(tx.paidAmount));
    setEditIncMethod(tx.paymentMethod);
    setEditIncCategory(tx.category);
    setEditIncPeriod(tx.period);
    setEditIncNotes(tx.notes || '');
  };

  const handleUpdateIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingIncome) return;
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        txDate: editIncDate,
        paymentMethod: editIncMethod,
        notes: editIncNotes,
      };
      if (editingIncome.status !== 'Dibatalkan') {
        payload.paidAmount = Number(editIncAmount);
      }
      if (!editingIncome.invoiceId) {
        payload.category = editIncCategory;
        payload.period = editIncPeriod;
      }
      const res = await fetch(`/api/income/${editingIncome.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await safeReadJson<{
        transaction?: IncomeTransaction;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal memperbarui transaksi pendapatan.');
      const updatedNo = editingIncome.txNumber;
      setEditingIncome(null);
      await onRefresh();
      onNotify('success', `Transaksi pendapatan ${updatedNo} berhasil diperbarui.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteIncome = async () => {
    if (!deleteIncomeTarget) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/income/${deleteIncomeTarget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus transaksi pendapatan.');
      const deletedNo = deleteIncomeTarget.txNumber;
      setDeleteIncomeTarget(null);
      await onRefresh();
      onNotify('success', `Transaksi pendapatan ${deletedNo} berhasil dihapus.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  const openCreateExpenseModal = () => {
    setEditingExpense(null);
    setExpCategory(state.settings.expenseCategories[0] || '');
    setExpDate(new Date().toISOString().slice(0, 10));
    setExpRecipient('');
    setExpDesc('');
    setExpAmount('');
    setExpMethod('Tunai');
    setExpFunding('Kas Utama Sekolah');
    setExpProofImage('');
    setExpNotes('');
    setShowExpenseModal(true);
  };

  const openEditExpenseModal = (exp: ExpenseTransaction) => {
    setEditingExpense(exp);
    setExpCategory(exp.category);
    setExpDate(exp.txDate);
    setExpRecipient(exp.recipientName);
    setExpDesc(exp.description);
    setExpAmount(String(exp.amount));
    setExpMethod(exp.paymentMethod);
    setExpFunding(exp.fundingSource || 'Kas Utama Sekolah');
    setExpProofImage(exp.proofImage || '');
    setExpNotes(exp.notes || '');
    setShowExpenseModal(true);
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const isEdit = Boolean(editingExpense);
      const url = isEdit ? `/api/expenses/${editingExpense!.id}` : '/api/expenses';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          txDate: expDate,
          category: expCategory,
          recipientName: expRecipient,
          description: expDesc,
          amount:
            isEdit && editingExpense?.status === 'Dibatalkan'
              ? editingExpense.amount
              : Number(expAmount),
          paymentMethod: expMethod,
          fundingSource: expFunding,
          proofImage: isEdit ? (expProofImage ? expProofImage : null) : expProofImage,
          notes: expNotes,
        }),
      });
      const data = await safeReadJson<{ txNumber?: string; amount?: number; error?: string }>(res);
      if (!res.ok) {
        throw new Error(
          data.error || (isEdit ? 'Gagal memperbarui pengeluaran.' : 'Gagal mencatat pengeluaran.')
        );
      }
      setShowExpenseModal(false);
      setEditingExpense(null);
      setExpRecipient('');
      setExpDesc('');
      setExpAmount('');
      setExpProofImage('');
      setExpNotes('');
      await onRefresh();
      onNotify(
        'success',
        isEdit
          ? `Pengeluaran ${data.txNumber} berhasil diperbarui.`
          : `Pengeluaran ${data.txNumber} sebesar ${formatRupiah(data.amount || 0)} tercatat.`
      );
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pengeluaran.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteExpense = async () => {
    if (!deleteExpenseTarget) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/expenses/${deleteExpenseTarget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus transaksi pengeluaran.');
      const deletedNo = deleteExpenseTarget.txNumber;
      setDeleteExpenseTarget(null);
      await onRefresh();
      onNotify('success', `Pengeluaran ${deletedNo} berhasil dihapus.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus pengeluaran.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearTransactions = async () => {
    if (!showClearConfirm) return;
    setClearingScope(true);
    try {
      const res = await fetch('/api/admin/clear-data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ scope: showClearConfirm }),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        error?: string;
        clearedCounts?: { incomeTransactions?: number; expenseTransactions?: number };
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal membersihkan seluruh data transaksi.');
      const targetScope = showClearConfirm;
      setShowClearConfirm(null);
      await onRefresh();
      onNotify(
        'success',
        targetScope === 'income'
          ? `Berhasil membersihkan ${data.clearedCounts?.incomeTransactions ?? 0} transaksi pendapatan.`
          : `Berhasil membersihkan ${data.clearedCounts?.expenseTransactions ?? 0} transaksi pengeluaran.`
      );
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membersihkan data.');
    } finally {
      setClearingScope(false);
    }
  };

  const handleRecordAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/adjustments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          adjDate,
          type: adjType,
          amount: Number(adjAmount),
          direction: adjDirection,
          reason: adjReason,
          notes: adjNotes,
        }),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal mencatat penyesuaian kas.');
      setShowAdjModal(false);
      setAdjAmount('');
      setAdjReason('');
      setAdjNotes('');
      await onRefresh();
      onNotify('success', `Penyesuaian kas ${data.adjNumber} berhasil dicatat dan diaudit.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mencatat penyesuaian.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversalTarget) return;
    setSubmitting(true);
    try {
      const endpoint =
        reversalTarget.kind === 'income'
          ? `/api/income/${reversalTarget.id}/reverse`
          : `/api/expenses/${reversalTarget.id}/reverse`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: reversalReason }),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal membatalkan transaksi.');
      setReversalTarget(null);
      setReversalReason('');
      await onRefresh();
      onNotify('success', 'Transaksi berhasil dibatalkan dengan catatan koreksi audit.');
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membatalkan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportExpensesPdf = () => {
    const totalExp = filteredExpenses
      .filter((e) => e.status !== 'Dibatalkan')
      .reduce((s, e) => s + e.amount, 0);
    exportFormalReportPdf({
      school: state.schoolProfile,
      title: 'Laporan Transaksi Pengeluaran Sekolah',
      periodLabel:
        dateStart && dateEnd
          ? `${formatTanggalIndonesia(dateStart)} - ${formatTanggalIndonesia(dateEnd)}`
          : 'Semua Periode',
      columns: ['No. Transaksi', 'Tanggal', 'Kategori', 'Penerima', 'Uraian', 'Nominal'],
      rows: filteredExpenses.map((e) => [
        e.txNumber,
        formatTanggalIndonesia(e.txDate),
        e.category,
        e.recipientName,
        e.description,
        formatRupiah(e.amount),
      ]),
      summary: {
        openingBalance: 0,
        totalIncome: 0,
        totalExpense: totalExp,
        netAdjustment: 0,
        endingBalance: -totalExp,
      },
      fileName: 'Laporan_Pengeluaran_Al_Ikhlash.pdf',
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {mode === 'income' && <ArrowDownCircle className="w-6 h-6 text-emerald-700 shrink-0" />}
          {mode === 'expense' && <ArrowUpCircle className="w-6 h-6 text-amber-700 shrink-0" />}
          {mode === 'adjustment' && <Scale className="w-6 h-6 text-slate-700 shrink-0" />}
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
              {mode === 'income'
                ? isSiswa
                  ? 'Riwayat Pembayaran & Kuitansi'
                  : 'Transaksi Pendapatan & Pembayaran Siswa'
                : mode === 'expense'
                ? 'Transaksi Pengeluaran Sekolah'
                : 'Penyesuaian & Opname Kas'}
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {mode === 'income'
                ? 'Mendukung pembayaran lunas, cicilan bertahap otomatis, dan penerbitan kuitansi.'
                : mode === 'expense'
                ? 'Pencatatan belanja operasional dengan lampiran bukti nota dan pelacakan sumber dana.'
                : 'Koreksi saldo awal, penambahan/pengurangan kas, dan berita acara kas opname.'}
            </p>
          </div>
        </div>

        {isStaff && (
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'expense' && (
              <>
                <button
                  type="button"
                  onClick={handleExportExpensesPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Ekspor PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToExcel(
                      'Pengeluaran',
                      ['No Transaksi', 'Tanggal', 'Kategori', 'Penerima', 'Uraian', 'Nominal', 'Status'],
                      filteredExpenses.map((e) => [
                        e.txNumber,
                        e.txDate,
                        e.category,
                        e.recipientName,
                        e.description,
                        e.amount,
                        e.status,
                      ]),
                      'Pengeluaran_Al_Ikhlash.xlsx'
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Excel
                </button>
              </>
            )}

            {isAdmin && mode === 'income' && (
              <button
                type="button"
                onClick={() => setShowClearConfirm('income')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Bersihkan Semua Pendapatan
              </button>
            )}

            {isAdmin && mode === 'expense' && (
              <button
                type="button"
                onClick={() => setShowClearConfirm('expense')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Bersihkan Semua Pengeluaran
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (mode === 'income') {
                  setPaymentSourceType('invoice');
                  setSelectedStudentId('');
                  setBillCategory(null);
                  setUsePreselectedOther(false);
                  setSelectedInvoiceIds([]);
                  setSppPackageScope(null);
                  setIncomePaidAmount('');
                  setShowIncomeModal(true);
                } else if (mode === 'expense') {
                  openCreateExpenseModal();
                } else {
                  setShowAdjModal(true);
                }
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              {mode === 'income'
                ? 'Catat Pembayaran / Pemasukan'
                : mode === 'expense'
                ? 'Catat Pengeluaran'
                : 'Catat Penyesuaian Kas'}
            </button>
          </div>
        )}
      </div>

      {/* Filters for Income & Expense */}
      {mode !== 'adjustment' && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="relative md:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nomor transaksi, kuitansi, nama, keterangan..."
              className="w-full h-10 rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter kategori"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="all">Semua Kategori</option>
            {(mode === 'income'
              ? state.settings.incomeCategories
              : state.settings.expenseCategories
            ).map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="Tanggal mulai"
              value={dateStart}
              onChange={(e) => setDateStart(e.target.value)}
              className="w-full h-10 rounded-lg border border-slate-300 px-2 text-xs"
            />
            <input
              type="date"
              aria-label="Tanggal akhir"
              value={dateEnd}
              onChange={(e) => setDateEnd(e.target.value)}
              className="w-full h-10 rounded-lg border border-slate-300 px-2 text-xs"
            />
          </div>
        </div>
      )}

      {/* MODE 1: INCOME LIST */}
      {mode === 'income' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">No. Transaksi / Kuitansi</th>
                <th className="py-3 px-4">Tanggal</th>
                <th className="py-3 px-4">Siswa / Sumber</th>
                <th className="py-3 px-4">Kategori & Periode</th>
                <th className="py-3 px-4 text-right">Dibayar</th>
                <th className="py-3 px-4 text-right">Sisa</th>
                <th className="py-3 px-4">Metode & Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredIncomes.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Belum ada transaksi pendapatan yang sesuai filter.
                  </td>
                </tr>
              ) : (
                filteredIncomes.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs">
                      <div className="font-semibold text-slate-800">{tx.txNumber}</div>
                      <div className="text-slate-400">{tx.receiptNumber}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {formatTanggalIndonesia(tx.txDate)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        {tx.studentName || 'Pemasukan Umum / Donatur'}
                      </div>
                      <div className="text-xs text-slate-500">
                        {tx.nisn ? `NISN ${tx.nisn} · Kelas ${tx.className}` : tx.notes || '-'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800">{tx.category}</div>
                      <div className="text-xs text-slate-500">{tx.period}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {formatRupiah(tx.paidAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                      {formatRupiah(tx.remainingAfter)}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div className="font-medium text-slate-700">{tx.paymentMethod}</div>
                      <div
                        className={`font-semibold ${
                          tx.status === 'Dibatalkan'
                            ? 'text-red-700'
                            : tx.status === 'Lunas'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {tx.status}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenReceipt(tx)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Kuitansi
                        </button>
                        {isStaff && (
                          <button
                            type="button"
                            title="Edit Transaksi Pendapatan"
                            aria-label={`Edit pendapatan ${tx.txNumber}`}
                            onClick={() => openEditIncomeModal(tx)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                        )}
                        {isStaff && tx.status !== 'Dibatalkan' && (
                          <button
                            type="button"
                            title="Batalkan / Koreksi Transaksi"
                            aria-label={`Batalkan transaksi ${tx.txNumber}`}
                            onClick={() =>
                              setReversalTarget({
                                kind: 'income',
                                id: tx.id,
                                label: `${tx.txNumber} (${formatRupiah(tx.paidAmount)})`,
                              })
                            }
                            className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-amber-700 hover:bg-amber-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isStaff && (
                          <button
                            type="button"
                            title="Hapus Transaksi Pendapatan"
                            aria-label={`Hapus pendapatan ${tx.txNumber}`}
                            onClick={() => setDeleteIncomeTarget(tx)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MODE 2: EXPENSE LIST */}
      {mode === 'expense' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">No. Transaksi</th>
                <th className="py-3 px-4">Tanggal</th>
                <th className="py-3 px-4">Kategori & Sumber Dana</th>
                <th className="py-3 px-4">Penerima & Uraian</th>
                <th className="py-3 px-4 text-right">Nominal</th>
                <th className="py-3 px-4">Status</th>
                {isStaff && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Belum ada transaksi pengeluaran.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">{exp.txNumber}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {formatTanggalIndonesia(exp.txDate)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{exp.category}</div>
                      <div className="text-xs text-slate-500">
                        {exp.fundingSource} · {exp.paymentMethod}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{exp.recipientName}</div>
                      <div className="text-xs text-slate-500">{exp.description}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      {formatRupiah(exp.amount)}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span className={exp.status === 'Sah' ? 'text-emerald-700' : 'text-red-700'}>
                        {exp.status}
                      </span>
                    </td>
                    {isStaff && (
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {exp.proofImage && (
                            <button
                              type="button"
                              onClick={() =>
                                setProofPreview({
                                  title: `Bukti Nota · ${exp.txNumber} (${exp.recipientName})`,
                                  image: exp.proofImage!,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Nota
                            </button>
                          )}
                          <button
                            type="button"
                            title="Edit Transaksi Pengeluaran"
                            aria-label={`Edit pengeluaran ${exp.txNumber}`}
                            onClick={() => openEditExpenseModal(exp)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          {exp.status !== 'Dibatalkan' && (
                            <button
                              type="button"
                              title="Batalkan / Koreksi Pengeluaran"
                              aria-label={`Batalkan pengeluaran ${exp.txNumber}`}
                              onClick={() =>
                                setReversalTarget({
                                  kind: 'expense',
                                  id: exp.id,
                                  label: `${exp.txNumber} (${formatRupiah(exp.amount)})`,
                                })
                              }
                              className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-amber-700 hover:bg-amber-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Hapus Transaksi Pengeluaran"
                            aria-label={`Hapus pengeluaran ${exp.txNumber}`}
                            onClick={() => setDeleteExpenseTarget(exp)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MODE 3: CASH ADJUSTMENTS */}
      {mode === 'adjustment' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">No. Penyesuaian</th>
                <th className="py-3 px-4">Tanggal</th>
                <th className="py-3 px-4">Jenis</th>
                <th className="py-3 px-4">Alasan & Keterangan</th>
                <th className="py-3 px-4 text-right">Nominal Penyesuaian</th>
                <th className="py-3 px-4">Petugas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {state.cashAdjustments.map((adj) => (
                <tr key={adj.id}>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700">{adj.adjNumber}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {formatTanggalIndonesia(adj.adjDate)}
                  </td>
                  <td className="py-3 px-4 font-semibold text-slate-900">{adj.type}</td>
                  <td className="py-3 px-4">
                    <div className="text-slate-800">{adj.reason}</div>
                    <div className="text-xs text-slate-500">{adj.notes}</div>
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                      adj.signedAmount >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {adj.signedAmount >= 0 ? '+' : ''}
                    {formatRupiah(adj.signedAmount)}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    <div>{adj.officerName}</div>
                    <div className="text-slate-400">
                      {adj.approvedByAdmin ? 'Disetujui Admin' : 'Dicatat Bendahara'}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL: RECORD INCOME / PARTIAL PAYMENT */}
      {showIncomeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowIncomeModal(false);
              onClearPreselectedInvoice();
            }
          }}
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl my-8">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">Catat Pembayaran / Pendapatan</h3>
              <button
                type="button"
                aria-label="Tutup form pembayaran"
                onClick={() => {
                  setShowIncomeModal(false);
                  onClearPreselectedInvoice();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <form onSubmit={handleRecordIncome} className="mt-4 space-y-3.5">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentSourceType('invoice')}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold border ${
                    paymentSourceType === 'invoice'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Pembayaran Tagihan Siswa
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentSourceType('direct')}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold border ${
                    paymentSourceType === 'direct'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Donasi / Pendapatan Umum
                </button>
              </div>

              {paymentSourceType === 'invoice' ? (
                <>
                  <StudentSearchSelect
                    students={state.students}
                    selectedStudentId={selectedStudentId}
                    onSelect={(newStuId) => {
                      setSelectedStudentId(newStuId);
                      setUsePreselectedOther(false);
                      setBillCategory(null);
                      setSelectedInvoiceIds([]);
                      setSppPackageScope(null);
                      setSppPackageMonthlyAmount(String(inferStudentMonthlySpp(newStuId)));
                      setIncomePaidAmount('');
                    }}
                    label="Cari Siswa"
                    requireSearchBeforeList
                    showSelectedBanner={false}
                    clearQueryOnSelect
                    getHint={(stu) => getStudentBillHint(stu.id)}
                  />

                  {selectedStudent && (
                    <>
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                            Siswa Terpilih
                          </p>
                          <p className="text-sm font-bold text-emerald-950 truncate">
                            {selectedStudent.fullName}
                          </p>
                          <p className="text-[11px] text-emerald-800 truncate">
                            Kelas {selectedStudent.className} · NISN {selectedStudent.nisn} · NIS{' '}
                            {selectedStudent.nis}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStudentId('');
                            setBillCategory(null);
                            setUsePreselectedOther(false);
                            setSelectedInvoiceIds([]);
                            setSppPackageScope(null);
                            setIncomePaidAmount('');
                          }}
                          className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 underline shrink-0"
                        >
                          Ganti Siswa
                        </button>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Pilih Cakupan / Kategori Tagihan Siswa
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {(
                            [
                              { id: 'all', title: 'Semua Tunggakan', desc: 'Bayar gabungan / pilih' },
                              { id: 'Daftar Ulang', title: 'Daftar Ulang', desc: 'Tahunan / cicilan' },
                              { id: 'SPP', title: 'SPP', desc: 'Bulanan / full setahun' },
                            ] as const
                          ).map((catOpt) => {
                            const isActiveCat = !usePreselectedOther && billCategory === catOpt.id;
                            const summary = categorySummaries[catOpt.id];
                            return (
                              <button
                                key={catOpt.id}
                                type="button"
                                onClick={() => {
                                  setBillCategory(catOpt.id);
                                  setUsePreselectedOther(false);
                                  syncSelectionForCategory(
                                    selectedStudentId,
                                    catOpt.id,
                                    catOpt.id === 'all' ? 'due_only' : 'first'
                                  );
                                }}
                                className={`p-3 rounded-lg text-left border transition-colors ${
                                  isActiveCat
                                    ? 'border-emerald-700 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-700'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="text-xs font-bold truncate">{catOpt.title}</span>
                                  <span className="text-[10px] text-slate-500 shrink-0">
                                    {summary.count > 0 ? `${summary.count} item` : 'Lunas'}
                                  </span>
                                </div>
                                <p
                                  className={`mt-1 text-sm font-mono tabular-nums font-bold ${
                                    summary.totalRemaining > 0
                                      ? isActiveCat
                                        ? 'text-emerald-900'
                                        : 'text-amber-700'
                                      : 'text-emerald-700'
                                  }`}
                                >
                                  {summary.totalRemaining > 0
                                    ? formatRupiah(summary.totalRemaining)
                                    : 'Rp0 (Lunas)'}
                                </p>
                                <p className="mt-0.5 text-[10px] text-slate-500 truncate">
                                  {isActiveCat ? 'Rincian aktif di bawah' : catOpt.desc}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                        {usePreselectedOther && preselectedInvoice && (
                          <p className="mt-1.5 text-[11px] text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded border border-emerald-200">
                            Tagihan terpilih dari daftar: {preselectedInvoice.category} (
                            {preselectedInvoice.period})
                          </p>
                        )}
                      </div>

                      {!billCategory && !usePreselectedOther ? (
                        <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5">
                          Pilih <strong>Semua Tunggakan</strong>, <strong>Daftar Ulang</strong>, atau{' '}
                          <strong>SPP</strong> di atas untuk langsung melunasi seluruh tunggakan atau memilih salah satu tagihan.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {/* Quick Full-Year SPP Package Option */}
                          {!usePreselectedOther && (billCategory === 'SPP' || billCategory === 'all') && (
                            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 space-y-2.5">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div>
                                  <p className="text-xs font-bold text-emerald-950">
                                    Pembayaran Langsung SPP Setahun (Juli–Desember & Januari–Juni)
                                  </p>
                                  <p className="text-[11px] text-emerald-800">
                                    Lunasi 1 tahun penuh atau per semester langsung; bagi yang tidak membayar full, jatuh tempo tetap per bulan.
                                  </p>
                                </div>
                                {sppPackageScope && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSppPackageScope(null);
                                      syncSelectionForCategory(
                                        selectedStudentId,
                                        billCategory,
                                        billCategory === 'all' ? 'due_only' : 'first'
                                      );
                                    }}
                                    className="text-[11px] font-semibold text-emerald-800 underline shrink-0 self-start sm:self-center"
                                  >
                                    Kembali Pilih Manual
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {(
                                  [
                                    { id: 'full_year', label: 'Full Setahun (Jul–Des & Jan–Jun)' },
                                    { id: 'ganjil', label: 'Semester Ganjil (Jul–Des)' },
                                    { id: 'genap', label: 'Semester Genap (Jan–Jun)' },
                                  ] as const
                                ).map((pkg) => {
                                  const active = sppPackageScope === pkg.id;
                                  return (
                                    <button
                                      key={pkg.id}
                                      type="button"
                                      onClick={() => {
                                        if (active) {
                                          setSppPackageScope(null);
                                          syncSelectionForCategory(
                                            selectedStudentId,
                                            billCategory,
                                            billCategory === 'all' ? 'due_only' : 'first'
                                          );
                                          return;
                                        }
                                        setBillCategory('SPP');
                                        setSelectedInvoiceIds([]);
                                        setSppPackageScope(pkg.id);
                                      }}
                                      className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold border transition-colors ${
                                        active
                                          ? 'border-emerald-700 bg-emerald-700 text-white'
                                          : 'border-emerald-200 bg-white text-emerald-900 hover:bg-emerald-50'
                                      }`}
                                    >
                                      {pkg.label}
                                    </button>
                                  );
                                })}
                              </div>

                              {sppPackageScope && sppPackagePreview && (
                                <div className="space-y-2.5 pt-1 border-t border-emerald-200/80">
                                  <div className="grid grid-cols-3 gap-2">
                                    <div>
                                      <label className="block text-[10px] font-semibold text-emerald-900 mb-0.5">
                                        Tahun Pelajaran
                                      </label>
                                      <select
                                        value={sppPackageAy}
                                        onChange={(e) => setSppPackageAy(e.target.value)}
                                        className="w-full h-8 rounded-md border border-emerald-200 bg-white px-2 text-xs"
                                      >
                                        {Array.from(
                                          new Set([
                                            activeAcademicYear,
                                            ...state.settings.academicYears,
                                          ])
                                        ).map((yr) => (
                                          <option key={yr} value={yr}>
                                            {yr}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <label className="block text-[10px] font-semibold text-emerald-900 mb-0.5">
                                        Tarif SPP/Bulan (Rp)
                                      </label>
                                      <input
                                        type="number"
                                        min={1000}
                                        step={1000}
                                        value={sppPackageMonthlyAmount}
                                        onChange={(e) => setSppPackageMonthlyAmount(e.target.value)}
                                        className="w-full h-8 rounded-md border border-emerald-200 bg-white px-2 text-xs font-mono"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] font-semibold text-emerald-900 mb-0.5">
                                        Tgl Tempo/Bln
                                      </label>
                                      <input
                                        type="number"
                                        min={1}
                                        max={28}
                                        value={sppPackageDueDay}
                                        onChange={(e) => setSppPackageDueDay(e.target.value)}
                                        className="w-full h-8 rounded-md border border-emerald-200 bg-white px-2 text-xs font-mono"
                                      />
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-32 overflow-y-auto">
                                    {sppPackagePreview.months.map((m) => (
                                      <div
                                        key={m.yearMonth}
                                        className={`px-2 py-1 rounded border text-[10px] flex items-center justify-between gap-1 ${
                                          m.state === 'paid'
                                            ? 'border-emerald-200 bg-white text-emerald-700'
                                            : m.state === 'existing_unpaid'
                                            ? 'border-amber-200 bg-amber-50 text-amber-900'
                                            : 'border-emerald-300 bg-white text-slate-800'
                                        }`}
                                      >
                                        <span className="truncate font-medium">
                                          {m.period.replace(/\s+\d{4}$/, '')}
                                        </span>
                                        <span className="font-mono font-bold shrink-0">
                                          {m.state === 'paid'
                                            ? 'Lunas'
                                            : formatRupiah(m.chargeAmount)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>

                                  <div className="flex items-center justify-between text-xs bg-white rounded-md border border-emerald-200 px-3 py-2">
                                    <span className="text-emerald-900">
                                      {sppPackagePreview.unpaidOrNewCount} bulan dibayar
                                      {sppPackagePreview.alreadyPaidCount > 0
                                        ? ` (${sppPackagePreview.alreadyPaidCount} bulan sdh lunas)`
                                        : ''}
                                    </span>
                                    <span className="font-mono font-bold text-emerald-800">
                                      {formatRupiah(sppPackagePreview.totalPackageAmount)}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Multi-Select / Single-Select Bill List */}
                          {!sppPackageScope && (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="block text-xs font-semibold text-slate-700">
                                  Rincian Tagihan{' '}
                                  {usePreselectedOther
                                    ? preselectedInvoice?.category
                                    : billCategory === 'all'
                                    ? 'Semua Kategori'
                                    : billCategory}{' '}
                                  Belum Lunas
                                </label>
                                {studentOpenInvoices.length > 1 && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        syncSelectionForCategory(
                                          selectedStudentId,
                                          billCategory || 'all',
                                          'due_only'
                                        )
                                      }
                                      className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                    >
                                      Pilih Semua Tunggakan
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        syncSelectionForCategory(
                                          selectedStudentId,
                                          billCategory || 'all',
                                          'all'
                                        )
                                      }
                                      className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                                    >
                                      Pilih Semua ({studentOpenInvoices.length})
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        syncSelectionForCategory(
                                          selectedStudentId,
                                          billCategory || 'all',
                                          'first'
                                        )
                                      }
                                      className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                                    >
                                      Pilih 1 Saja
                                    </button>
                                  </div>
                                )}
                              </div>

                              {studentOpenInvoices.length === 0 ? (
                                <p className="text-xs text-emerald-800 bg-emerald-50 p-2.5 rounded-lg border border-emerald-200">
                                  {billCategory === 'SPP'
                                    ? 'Belum ada tagihan SPP tertunggak. Gunakan tombol "Full Setahun (Jul–Des & Jan–Jun)" di atas jika orang tua ingin membayar SPP setahun sekaligus.'
                                    : 'Siswa ini tidak memiliki tagihan belum lunas pada pilihan ini.'}
                                </p>
                              ) : (
                                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                                  {studentOpenInvoices.map((inv) => {
                                    const isPrevYear =
                                      inv.academicYear &&
                                      inv.academicYear !== activeAcademicYear;
                                    const isChecked = selectedInvoiceIds.includes(inv.id);
                                    const isDueNow = isInvoiceDueOrOverdue(
                                      inv,
                                      activeAcademicYear,
                                      todayIso
                                    );
                                    return (
                                      <div
                                        key={inv.id}
                                        className={`px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                                          isChecked
                                            ? 'bg-emerald-50 border-l-4 border-l-emerald-700'
                                            : 'hover:bg-slate-50'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          aria-label={`Pilih tagihan ${inv.category} ${inv.period}`}
                                          checked={isChecked}
                                          onChange={() => toggleInvoiceCheckbox(inv)}
                                          className="w-4 h-4 accent-emerald-700 shrink-0 cursor-pointer"
                                        />
                                        <button
                                          type="button"
                                          onClick={() =>
                                            applySelectionToIds([inv.id], studentOpenInvoices)
                                          }
                                          className="flex-1 min-w-0 text-left flex items-center justify-between gap-3"
                                        >
                                          <div className="min-w-0">
                                            <p className="text-xs font-bold text-slate-900 truncate">
                                              {billCategory === 'all' ? `${inv.category} · ` : ''}
                                              {isPrevYear
                                                ? `Tunggakan TA ${inv.academicYear} · `
                                                : `TA ${inv.academicYear} · `}
                                              {inv.period}
                                            </p>
                                            <p className="text-[11px] text-slate-500 truncate">
                                              Tempo {formatTanggalIndonesia(inv.dueDate)} ·{' '}
                                              <span
                                                className={
                                                  inv.status === 'Terlambat'
                                                    ? 'text-red-700 font-semibold'
                                                    : isDueNow
                                                    ? 'text-amber-700 font-semibold'
                                                    : 'text-slate-500'
                                                }
                                              >
                                                {isDueNow
                                                  ? inv.status === 'Terlambat'
                                                    ? 'Terlambat'
                                                    : 'Jatuh Tempo'
                                                  : 'Belum Jatuh Tempo'}
                                              </span>
                                            </p>
                                          </div>
                                          <div className="text-right shrink-0">
                                            <p className="text-xs font-mono tabular-nums font-bold text-amber-700">
                                              {formatRupiah(inv.remainingAmount)}
                                            </p>
                                            <p className="text-[10px] text-slate-500">Sisa</p>
                                          </div>
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {selectedInvoicesList.length > 1 ? (
                                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs space-y-1">
                                  <div className="flex justify-between font-bold text-emerald-950">
                                    <span>
                                      {selectedInvoicesList.length} Tagihan Dipilih (Pembayaran Gabungan)
                                    </span>
                                    <span className="font-mono">
                                      {formatRupiah(
                                        selectedInvoicesList.reduce(
                                          (s, i) => s + i.remainingAmount,
                                          0
                                        )
                                      )}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-emerald-800">
                                    Seluruh tagihan yang dicentang akan dilunasi sekaligus dalam 1 kuitansi. Klik langsung baris tagihan (atau tombol &ldquo;Pilih 1 Saja&rdquo;) jika ingin membayar sebagian/cicilan.
                                  </p>
                                </div>
                              ) : activeSingleInvoice ? (
                                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                                  <div className="flex justify-between">
                                    <span className="text-slate-500">Item Dipilih:</span>
                                    <span className="font-semibold text-slate-800">
                                      TA {activeSingleInvoice.academicYear} · {activeSingleInvoice.category} ({activeSingleInvoice.period})
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className="text-slate-500">Total Tagihan:</span>
                                    <span className="font-mono font-semibold">
                                      {formatRupiah(activeSingleInvoice.totalAmount)}
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className="text-slate-500">Sudah Dibayar:</span>
                                    <span className="font-mono text-emerald-700">
                                      {formatRupiah(activeSingleInvoice.paidAmount)}
                                    </span>
                                  </div>
                                  <div className="flex justify-between border-t border-slate-200 pt-1">
                                    <span className="font-semibold text-slate-700">Sisa Saat Ini:</span>
                                    <span className="font-mono font-bold text-amber-700">
                                      {formatRupiah(activeSingleInvoice.remainingAmount)}
                                    </span>
                                  </div>
                                </div>
                              ) : null}
                            </>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Kategori Pendapatan
                    </label>
                    <select
                      value={incomeCategory}
                      onChange={(e) => setIncomeCategory(e.target.value)}
                      className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      {state.settings.incomeCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Periode
                    </label>
                    <input
                      required
                      type="text"
                      value={incomePeriod}
                      onChange={(e) => setIncomePeriod(e.target.value)}
                      className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nominal Pembayaran (Rp)
                  </label>
                  <input
                    required
                    min={1000}
                    type="number"
                    readOnly={
                      paymentSourceType === 'invoice' &&
                      (Boolean(sppPackageScope) || selectedInvoicesList.length > 1)
                    }
                    value={
                      paymentSourceType === 'invoice' && sppPackageScope && sppPackagePreview
                        ? String(sppPackagePreview.totalPackageAmount)
                        : paymentSourceType === 'invoice' && selectedInvoicesList.length > 1
                        ? String(
                            selectedInvoicesList.reduce((s, i) => s + i.remainingAmount, 0)
                          )
                        : incomePaidAmount
                    }
                    onChange={(e) => setIncomePaidAmount(e.target.value)}
                    placeholder="Boleh sebagian (cicilan)"
                    className={`w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono ${
                      paymentSourceType === 'invoice' &&
                      (Boolean(sppPackageScope) || selectedInvoicesList.length > 1)
                        ? 'bg-slate-100 text-slate-700'
                        : ''
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode Pembayaran
                  </label>
                  <select
                    value={incomeMethod}
                    onChange={(e) => setIncomeMethod(e.target.value as PaymentMethod)}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="Tunai">Tunai</option>
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Transaksi
                  </label>
                  <input
                    required
                    type="date"
                    value={incomeDate}
                    onChange={(e) => setIncomeDate(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Keterangan
                  </label>
                  <input
                    type="text"
                    value={incomeNotes}
                    onChange={(e) => setIncomeNotes(e.target.value)}
                    placeholder="Catatan tambahan"
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowIncomeModal(false);
                    onClearPreselectedInvoice();
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan & Terbitkan Kuitansi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RECORD / EDIT EXPENSE */}
      {showExpenseModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowExpenseModal(false);
              setEditingExpense(null);
              onClearPreselectedInvoice();
            }
          }}
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl my-8">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {editingExpense
                    ? `Edit Pengeluaran · ${editingExpense.txNumber}`
                    : 'Catat Pengeluaran Sekolah'}
                </h3>
                {editingExpense?.status === 'Dibatalkan' && (
                  <p className="text-xs text-red-700 mt-0.5">
                    Transaksi berstatus Dibatalkan: nominal tidak dapat diubah.
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Tutup form pengeluaran"
                onClick={() => {
                  setShowExpenseModal(false);
                  setEditingExpense(null);
                  onClearPreselectedInvoice();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <form onSubmit={handleRecordExpense} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {Array.from(
                      new Set([
                        ...state.settings.expenseCategories,
                        ...(editingExpense ? [editingExpense.category] : []),
                      ])
                    ).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                  <input
                    required
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Penerima</label>
                <input
                  required
                  type="text"
                  value={expRecipient}
                  onChange={(e) => setExpRecipient(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Uraian Pengeluaran</label>
                <input
                  required
                  type="text"
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
                  <input
                    required
                    min={500}
                    type="number"
                    disabled={editingExpense?.status === 'Dibatalkan'}
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Metode</label>
                  <select
                    value={expMethod}
                    onChange={(e) => setExpMethod(e.target.value as PaymentMethod)}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="Tunai">Tunai</option>
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Sumber Dana</label>
                  <input
                    type="text"
                    value={expFunding}
                    onChange={(e) => setExpFunding(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Upload Foto Nota (Opsional)
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (f.size > 3 * 1024 * 1024) {
                        onNotify('error', 'Ukuran foto nota maksimal 3 MB.');
                        e.target.value = '';
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === 'string') setExpProofImage(reader.result);
                      };
                      reader.readAsDataURL(f);
                    }}
                    className="text-xs text-slate-600 mt-1"
                  />
                  {expProofImage && (
                    <button
                      type="button"
                      onClick={() => setExpProofImage('')}
                      className="text-[11px] text-red-600 hover:underline mt-1"
                    >
                      Hapus Lampiran Nota
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
                <input
                  type="text"
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowExpenseModal(false);
                    setEditingExpense(null);
                    onClearPreselectedInvoice();
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingExpense
                    ? 'Simpan Perubahan Pengeluaran'
                    : 'Simpan Pengeluaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CASH ADJUSTMENT */}
      {showAdjModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAdjModal(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">Catat Penyesuaian Kas</h3>
              <button
                type="button"
                aria-label="Tutup form penyesuaian kas"
                onClick={() => setShowAdjModal(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <form onSubmit={handleRecordAdjustment} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis</label>
                  <select
                    value={adjType}
                    onChange={(e) =>
                      setAdjType(e.target.value as CashAdjustment['type'])
                    }
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="Saldo Awal">Saldo Awal</option>
                    <option value="Koreksi Kas">Koreksi Kas</option>
                    <option value="Penambahan Saldo">Penambahan Saldo</option>
                    <option value="Pengurangan Saldo">Pengurangan Saldo</option>
                    <option value="Kas Opname">Kas Opname</option>
                    <option value="Penyesuaian Lainnya">Penyesuaian Lainnya</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                  <input
                    required
                    type="date"
                    value={adjDate}
                    onChange={(e) => setAdjDate(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Arah Saldo</label>
                  <select
                    value={adjDirection}
                    onChange={(e) => setAdjDirection(e.target.value as 'in' | 'out')}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="in">Penambahan (+)</option>
                    <option value="out">Pengurangan (-)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
                  <input
                    required
                    min={500}
                    type="number"
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alasan Penyesuaian</label>
                <input
                  required
                  type="text"
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
                <input
                  type="text"
                  value={adjNotes}
                  onChange={(e) => setAdjNotes(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAdjModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  Simpan Penyesuaian
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REVERSAL */}
      {reversalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReversalTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900">Batalkan / Koreksi Transaksi</h3>
              <button
                type="button"
                aria-label="Tutup form pembatalan"
                onClick={() => setReversalTarget(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Transaksi <strong>{reversalTarget.label}</strong> tidak akan dihapus dari riwayat,
              melainkan ditandai Dibatalkan dan saldo/tagihan disesuaikan otomatis.
            </p>
            <form onSubmit={handleConfirmReversal} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Alasan Pembatalan (wajib tercatat di Audit Log)
                </label>
                <input
                  required
                  type="text"
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder="Contoh: Salah input nominal pembayaran"
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReversalTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
                >
                  Konfirmasi Pembatalan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EXPENSE PROOF IMAGE */}
      {proofPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProofPreview(null);
          }}
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900 truncate">{proofPreview.title}</h3>
              <button
                type="button"
                aria-label="Tutup bukti nota"
                onClick={() => setProofPreview(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex justify-center">
              <img
                src={proofPreview.image}
                alt={proofPreview.title}
                className="max-h-[65vh] w-auto rounded-lg border border-slate-200 object-contain bg-white"
              />
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-white flex justify-end">
              <button
                type="button"
                onClick={() => setProofPreview(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X className="w-3.5 h-3.5" />
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDIT INCOME TRANSACTION */}
      {editingIncome && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setEditingIncome(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl my-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Edit Pendapatan · {editingIncome.txNumber}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingIncome.studentName || 'Pemasukan Umum / Donatur'} ·{' '}
                  {editingIncome.receiptNumber}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                aria-label="Tutup form edit pendapatan"
                onClick={() => setEditingIncome(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>

            <form onSubmit={handleUpdateIncome} className="mt-4 space-y-3.5">
              {editingIncome.invoiceId && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-0.5">
                  <p className="font-semibold">
                    Terhubung Tagihan: {editingIncome.category} ({editingIncome.period})
                  </p>
                  <p>
                    Perubahan nominal otomatis menghitung ulang sisa tagihan &amp; status lunas siswa.
                  </p>
                </div>
              )}

              {!editingIncome.invoiceId && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Kategori
                    </label>
                    <select
                      value={editIncCategory}
                      onChange={(e) => setEditIncCategory(e.target.value)}
                      className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      {Array.from(
                        new Set([...state.settings.incomeCategories, editingIncome.category])
                      ).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Periode
                    </label>
                    <input
                      required
                      type="text"
                      value={editIncPeriod}
                      onChange={(e) => setEditIncPeriod(e.target.value)}
                      className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nominal Dibayar (Rp)
                  </label>
                  <input
                    required
                    min={1000}
                    type="number"
                    disabled={editingIncome.status === 'Dibatalkan'}
                    value={editIncAmount}
                    onChange={(e) => setEditIncAmount(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode Pembayaran
                  </label>
                  <select
                    value={editIncMethod}
                    onChange={(e) => setEditIncMethod(e.target.value as PaymentMethod)}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="Tunai">Tunai</option>
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tanggal Transaksi
                </label>
                <input
                  required
                  type="date"
                  value={editIncDate}
                  onChange={(e) => setEditIncDate(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Keterangan
                </label>
                <input
                  type="text"
                  value={editIncNotes}
                  onChange={(e) => setEditIncNotes(e.target.value)}
                  placeholder="Catatan tambahan"
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setEditingIncome(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Perubahan Pendapatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM DELETE INCOME */}
      {deleteIncomeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setDeleteIncomeTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-red-800">Hapus Transaksi Pendapatan?</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Penghapusan permanen akan menyesuaikan ulang saldo tagihan siswa terkait dan
                  dicatat di Audit Log.
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                aria-label="Tutup konfirmasi hapus pendapatan"
                onClick={() => setDeleteIncomeTarget(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                {deleteIncomeTarget.txNumber} ·{' '}
                {deleteIncomeTarget.studentName || 'Pemasukan Umum / Donatur'}
              </p>
              <p className="text-slate-600">
                {deleteIncomeTarget.category} ({deleteIncomeTarget.period}) ·{' '}
                {formatTanggalIndonesia(deleteIncomeTarget.txDate)}
              </p>
              <p className="font-mono font-bold text-emerald-700">
                Nominal: {formatRupiah(deleteIncomeTarget.paidAmount)}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeleteIncomeTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmDeleteIncome}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {submitting ? 'Menghapus...' : 'Ya, Hapus Pendapatan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM DELETE EXPENSE */}
      {deleteExpenseTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setDeleteExpenseTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-red-800">Hapus Transaksi Pengeluaran?</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Penghapusan permanen akan mengeluarkan catatan ini dari pembukuan dan dicatat di
                  Audit Log.
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                aria-label="Tutup konfirmasi hapus pengeluaran"
                onClick={() => setDeleteExpenseTarget(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                {deleteExpenseTarget.txNumber} · {deleteExpenseTarget.recipientName}
              </p>
              <p className="text-slate-600">
                {deleteExpenseTarget.category} · {deleteExpenseTarget.description}
              </p>
              <p className="font-mono font-bold text-slate-900">
                Nominal: {formatRupiah(deleteExpenseTarget.amount)}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeleteExpenseTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmDeleteExpense}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {submitting ? 'Menghapus...' : 'Ya, Hapus Pengeluaran'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM CLEAR ALL INCOME OR EXPENSE (ADMIN ONLY) */}
      {showClearConfirm && isAdmin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !clearingScope) setShowClearConfirm(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-red-800">
                  {showClearConfirm === 'income'
                    ? 'Bersihkan Seluruh Isi Pendapatan?'
                    : 'Bersihkan Seluruh Isi Pengeluaran?'}
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Tindakan khusus Administrator ini akan menghapus permanen seluruh riwayat pada
                  halaman ini.
                </p>
              </div>
              <button
                type="button"
                disabled={clearingScope}
                aria-label="Tutup konfirmasi bersihkan data"
                onClick={() => setShowClearConfirm(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900 space-y-1">
              {showClearConfirm === 'income' ? (
                <>
                  <p>
                    <strong>{state.incomeTransactions.length}</strong> transaksi pendapatan &amp;
                    pembayaran akan dihapus.
                  </p>
                  <p>
                    Saldo tagihan siswa yang ada otomatis direset ke status belum dibayar agar
                    laporan tetap konsisten.
                  </p>
                </>
              ) : (
                <p>
                  <strong>{state.expenseTransactions.length}</strong> transaksi pengeluaran sekolah
                  akan dihapus permanen.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={clearingScope}
                onClick={() => setShowClearConfirm(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={clearingScope}
                onClick={handleClearTransactions}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {clearingScope
                  ? 'Membersihkan...'
                  : showClearConfirm === 'income'
                  ? 'Ya, Bersihkan Semua Pendapatan'
                  : 'Ya, Bersihkan Semua Pengeluaran'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
