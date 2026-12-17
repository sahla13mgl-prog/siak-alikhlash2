import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  FileText,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AppDatabaseState,
  BillingTargetScope,
  IncomeTransaction,
  Invoice,
  UserAccount,
} from '../types';
import {
  buildStudentAllArrearsSummaries,
  buildStudentCategoryLedger,
  extractGradeLevel,
  findMatchingDuplicateInvoice,
  formatRupiah,
  formatTanggalIndonesia,
  getAvailableGradeLevels,
  safeReadJson,
  type SppYearPackageScope,
  type StudentCategoryLedgerRow,
} from '../utils/finance';
import { exportFormalReportPdf, exportRowsToExcel } from '../utils/exportUtils';
import { StudentSearchSelect } from './StudentSearchSelect';
import { RecurringBillingSection } from './RecurringBillingSection';
import { CategoryInstallmentReport } from './CategoryInstallmentReport';
import { SppMonthlyReport } from './SppMonthlyReport';
import { StudentArrearsWhatsAppModal } from './StudentArrearsWhatsAppModal';

interface CategoryLedgerViewProps {
  category: 'Daftar Ulang' | 'SPP';
  state: AppDatabaseState;
  currentUser: UserAccount;
  token: string;
  onRefresh: () => Promise<void>;
  onStartPayment: (
    studentId: string,
    invoice?: Invoice,
    payMode?: 'default' | 'all_arrears' | 'spp_full_year'
  ) => void;
  onOpenReceipt: (tx: IncomeTransaction) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const CategoryLedgerView: React.FC<CategoryLedgerViewProps> = ({
  category,
  state,
  currentUser,
  token,
  onRefresh,
  onStartPayment,
  onOpenReceipt,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<'ledger' | 'matrix'>('ledger');
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | StudentCategoryLedgerRow['overallStatus']
  >('all');

  // Detail modal
  const [detailRowId, setDetailRowId] = useState<string | null>(null);

  // Create / Edit Bill modal
  const gradeLevels = useMemo(
    () => getAvailableGradeLevels(state.settings.classes),
    [state.settings.classes]
  );
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<Invoice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [scope, setScope] = useState<BillingTargetScope>('single');
  const [studentId, setStudentId] = useState('');
  const [gradeLevel, setGradeLevel] = useState(gradeLevels[0] || '1');
  const [className, setClassName] = useState(state.settings.classes[0] || '1A');
  const [academicYear, setAcademicYear] = useState(state.schoolProfile.activeAcademicYear);
  const [semester, setSemester] = useState<'Ganjil' | 'Genap'>(
    state.schoolProfile.activeSemester
  );
  const [period, setPeriod] = useState(
    category === 'SPP'
      ? 'Januari 2027'
      : `Daftar Ulang TA ${state.schoolProfile.activeAcademicYear}`
  );
  const [totalAmount, setTotalAmount] = useState(category === 'SPP' ? '140000' : '1200000');
  const [dueDate, setDueDate] = useState(
    category === 'SPP' ? '2027-01-10' : '2026-12-20'
  );
  const [sppIssueMode, setSppIssueMode] = useState<'single_period' | 'full_year'>('single_period');
  const [sppPackageScope, setSppPackageScope] = useState<SppYearPackageScope>('full_year');
  const [sppDueDay, setSppDueDay] = useState('10');
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // WhatsApp Modal (defaults to all arrears of student across all categories)
  const [waRow, setWaRow] = useState<StudentCategoryLedgerRow | null>(null);
  const [waType, setWaType] = useState<'Tagihan' | 'Pengingat' | 'Tunggakan'>('Tunggakan');

  useEffect(() => {
    if (!detailRowId && !showCreateModal && !deleteTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDetailRowId(null);
        setShowCreateModal(false);
        setEditingInvoice(null);
        setDuplicateConflict(null);
        setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailRowId, showCreateModal, deleteTarget]);

  const isStaff = currentUser.role === 'administrator' || currentUser.role === 'bendahara';
  const isSiswa = currentUser.role === 'siswa';
  const activeAcademicYear = state.schoolProfile.activeAcademicYear;

  const allRows = useMemo(
    () =>
      buildStudentCategoryLedger(
        state.students,
        state.invoices,
        state.incomeTransactions,
        category,
        activeAcademicYear
      ),
    [state.students, state.invoices, state.incomeTransactions, category, activeAcademicYear]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter((row) => {
      if (classFilter !== 'all' && row.student.className !== classFilter) return false;
      if (statusFilter !== 'all' && row.overallStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        row.student.fullName.toLowerCase().includes(q) ||
        row.student.nisn.toLowerCase().includes(q) ||
        row.student.nis.toLowerCase().includes(q) ||
        row.student.className.toLowerCase().includes(q)
      );
    });
  }, [allRows, classFilter, statusFilter, searchQuery]);

  const summaryTotals = useMemo(() => {
    return allRows.reduce(
      (acc, r) => {
        acc.previousYearArrears += r.previousYearArrears;
        acc.currentYearTotalBill += r.currentYearTotalBill;
        acc.currentYearRemaining += r.currentYearRemaining;
        acc.totalPaidAllYears += r.totalPaidAllYears;
        acc.totalRemainingAllYears += r.totalRemainingAllYears;
        return acc;
      },
      {
        previousYearArrears: 0,
        currentYearTotalBill: 0,
        currentYearRemaining: 0,
        totalPaidAllYears: 0,
        totalRemainingAllYears: 0,
      }
    );
  }, [allRows]);

  const detailRow = useMemo(
    () => (detailRowId ? allRows.find((r) => r.student.id === detailRowId) || null : null),
    [allRows, detailRowId]
  );

  const liveDuplicateInvoice = useMemo(() => {
    if (allowDuplicate) return null;
    if (editingInvoice) {
      return (
        findMatchingDuplicateInvoice(state.invoices, {
          studentId: editingInvoice.studentId,
          category,
          period,
          academicYear,
          excludeInvoiceId: editingInvoice.id,
        }) || null
      );
    }
    if (scope !== 'single' || !studentId) return null;
    return (
      findMatchingDuplicateInvoice(state.invoices, {
        studentId,
        category,
        period,
        academicYear,
      }) || null
    );
  }, [state.invoices, allowDuplicate, editingInvoice, scope, studentId, category, period, academicYear]);

  const activeDuplicateNotice = duplicateConflict || liveDuplicateInvoice;

  const openCreateModalForStudent = (targetStudentId?: string) => {
    setEditingInvoice(null);
    setDuplicateConflict(null);
    setScope('single');
    setStudentId(targetStudentId || '');
    setAcademicYear(activeAcademicYear);
    setSemester(state.schoolProfile.activeSemester);
    if (category === 'SPP') {
      setPeriod('Januari 2027');
      setTotalAmount('140000');
      setDueDate('2027-01-10');
    } else {
      const ayMatch = activeAcademicYear.match(/\d{4}/);
      const yr = ayMatch ? ayMatch[0] : '2026';
      setPeriod(`Daftar Ulang TA ${activeAcademicYear}`);
      setTotalAmount('1200000');
      setDueDate(`${yr}-12-20`);
    }
    setSppIssueMode('single_period');
    setSppPackageScope('full_year');
    setSppDueDay('10');
    setAllowDuplicate(false);
    setShowCreateModal(true);
  };

  const openEditModal = (inv: Invoice) => {
    setEditingInvoice(inv);
    setDuplicateConflict(null);
    setScope('single');
    setStudentId(inv.studentId);
    setAcademicYear(inv.academicYear);
    setSemester(inv.semester);
    setPeriod(inv.period);
    setTotalAmount(String(inv.totalAmount));
    setDueDate(inv.dueDate);
    setAllowDuplicate(false);
    setShowCreateModal(true);
  };

  const handleSubmitInvoiceForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInvoice && scope === 'single' && !studentId) {
      onNotify('error', 'Silakan cari dan pilih nama siswa terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    setDuplicateConflict(null);
    try {
      if (editingInvoice) {
        const res = await fetch(`/api/invoices/${editingInvoice.id}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            category,
            period,
            academicYear,
            semester,
            totalAmount: Number(totalAmount),
            dueDate,
            allowDuplicate,
          }),
        });
        const data = await safeReadJson(res);
        if (res.status === 409 && data.duplicate) {
          setDuplicateConflict(data.duplicate);
          onNotify('error', data.error);
          return;
        }
        if (!res.ok) throw new Error(data.error || `Gagal memperbarui tagihan ${category}.`);
        setShowCreateModal(false);
        setEditingInvoice(null);
        await onRefresh();
        onNotify('success', `Tagihan ${data.invoiceNumber} berhasil diperbarui.`);
      } else if (category === 'SPP' && sppIssueMode === 'full_year') {
        const res = await fetch('/api/invoices/spp-full-year', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            scope,
            studentId: scope === 'single' ? studentId : undefined,
            gradeLevel: scope === 'grade' ? gradeLevel : undefined,
            className: scope === 'class' ? className : undefined,
            academicYear,
            scopePeriod: sppPackageScope,
            monthlyAmount: Number(totalAmount),
            dueDay: Number(sppDueDay) || 10,
          }),
        });
        const data = await safeReadJson(res);
        if (!res.ok) throw new Error(data.error || 'Gagal menerbitkan tagihan SPP setahun.');

        if (data.createdCount === 0 && data.skippedCount > 0) {
          onNotify(
            'error',
            `Seluruh bulan SPP (${data.skippedCount} tagihan) untuk cakupan tersebut sudah diterbitkan sebelumnya.`
          );
          return;
        }

        setShowCreateModal(false);
        await onRefresh();
        onNotify(
          'success',
          `Berhasil menerbitkan ${data.createdCount} tagihan SPP bulanan (jatuh tempo tetap tgl ${
            Number(sppDueDay) || 10
          } per bulan)${data.skippedCount > 0 ? `, ${data.skippedCount} bulan yang sudah ada dilewati` : ''}.`
        );
      } else {
        const res = await fetch('/api/invoices/bulk', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            scope,
            studentId: scope === 'single' ? studentId : undefined,
            gradeLevel: scope === 'grade' ? gradeLevel : undefined,
            className: scope === 'class' ? className : undefined,
            category,
            period,
            academicYear,
            semester,
            totalAmount: Number(totalAmount),
            dueDate,
            allowDuplicate,
          }),
        });
        const data = await safeReadJson(res);
        if (res.status === 409 && data.duplicate) {
          setDuplicateConflict(data.duplicate);
          onNotify('error', data.error);
          return;
        }
        if (!res.ok) throw new Error(data.error || `Gagal membuat tagihan ${category}.`);

        if (data.created.length === 0 && data.skippedCount > 0) {
          if (data.duplicates?.[0]) {
            setDuplicateConflict(data.duplicates[0]);
          }
          onNotify(
            'error',
            `Semua ${data.skippedCount} siswa target sudah memiliki tagihan ${category} (${period}). Silakan edit tagihan yang sudah ada agar sesuai.`
          );
          return;
        }

        setShowCreateModal(false);
        await onRefresh();
        onNotify(
          'success',
          `Berhasil menerbitkan ${data.created.length} tagihan ${category}${
            data.skippedCount > 0
              ? ` (${data.skippedCount} dilewati karena sudah ada — silakan edit tagihan siswa terkait jika diperlukan)`
              : ''
          }.`
        );
      }
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan tagihan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteInvoice = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/invoices/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus tagihan.');
      const deletedNo = deleteTarget.invoiceNumber;
      setDeleteTarget(null);
      await onRefresh();
      onNotify('success', `Tagihan ${deletedNo} berhasil dihapus.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus tagihan.');
    } finally {
      setDeleting(false);
    }
  };

  const allStudentArrearsMap = useMemo(() => {
    const summaries = buildStudentAllArrearsSummaries({
      students: state.students,
      invoices: state.invoices,
      activeAcademicYear,
      whatsappLogs: state.whatsappLogs,
      includeUpcoming: true,
    });
    return new Map(summaries.map((s) => [s.student.id, s]));
  }, [state.students, state.invoices, activeAcademicYear, state.whatsappLogs]);

  const openWaModalForRow = (row: StudentCategoryLedgerRow) => {
    const summary = allStudentArrearsMap.get(row.student.id);
    if (!summary) {
      onNotify('error', `Seluruh tagihan atas nama ${row.student.fullName} sudah lunas.`);
      return;
    }
    const defaultType =
      summary.previousYearArrearsTotal > 0 || summary.dueArrearsInvoices.length > 0
        ? 'Tunggakan'
        : 'Pengingat';
    setWaRow(row);
    setWaType(defaultType);
  };

  const activeWaSummary = waRow ? allStudentArrearsMap.get(waRow.student.id) || null : null;

  const handleExportPdf = () => {
    exportFormalReportPdf({
      school: state.schoolProfile,
      title: `Rekapitulasi ${category} Per Siswa`,
      periodLabel: `Tahun Pelajaran ${activeAcademicYear}`,
      columns: [
        'Siswa',
        'Kelas',
        'Tunggakan Tahun Lalu',
        `Tagihan ${activeAcademicYear}`,
        'Sudah Dibayar',
        'Total Kurang Bayar',
        'Status',
      ],
      rows: filteredRows.map((r) => [
        `${r.student.fullName} (${r.student.nisn})`,
        r.student.className,
        formatRupiah(r.previousYearArrears),
        formatRupiah(r.currentYearTotalBill),
        formatRupiah(r.totalPaidAllYears),
        formatRupiah(r.totalRemainingAllYears),
        r.overallStatus,
      ]),
      summary: {
        openingBalance: summaryTotals.previousYearArrears,
        totalIncome: summaryTotals.totalPaidAllYears,
        totalExpense: 0,
        netAdjustment: 0,
        endingBalance: summaryTotals.totalRemainingAllYears,
      },
      fileName: `Rekap_${category.replace(/\s+/g, '_')}_Al_Ikhlash.pdf`,
    });
  };

  const handleExportExcel = () => {
    exportRowsToExcel(
      category,
      [
        'NIS',
        'NISN',
        'Nama Siswa',
        'Kelas',
        'Tunggakan Tahun Sebelumnya',
        `Total Tagihan ${activeAcademicYear}`,
        `Sisa Tagihan ${activeAcademicYear}`,
        'Total Sudah Dibayar',
        'Total Kurang Bayar',
        'Status',
      ],
      filteredRows.map((r) => [
        r.student.nis,
        r.student.nisn,
        r.student.fullName,
        r.student.className,
        r.previousYearArrears,
        r.currentYearTotalBill,
        r.currentYearRemaining,
        r.totalPaidAllYears,
        r.totalRemainingAllYears,
        r.overallStatus,
      ]),
      `Rekap_${category.replace(/\s+/g, '_')}_Al_Ikhlash.xlsx`
    );
  };

  const getStatusClass = (status: StudentCategoryLedgerRow['overallStatus']) => {
    if (status === 'Lunas') return 'text-emerald-700';
    if (status === 'Ada Tunggakan') return 'text-red-700';
    if (status === 'Belum Lunas') return 'text-amber-700';
    return 'text-slate-500';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="no-print print-hide-on-matrix flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            {category === 'Daftar Ulang' ? 'Daftar Ulang Siswa' : 'SPP Bulanan Siswa'}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Rincian tunggakan tahun sebelumnya, tagihan tahun pelajaran berjalan ({activeAcademicYear}),
            serta pembayaran yang sudah dilakukan per siswa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={`Mode tampilan ${category}`}
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'ledger'}
              onClick={() => setViewMode('ledger')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'ledger'
                  ? 'bg-white text-emerald-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ringkasan & Tagihan
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'matrix'}
              onClick={() => setViewMode('matrix')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'matrix'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {category === 'SPP' ? 'Laporan SPP Bulanan' : 'Laporan Matriks Angsuran'}
            </button>
          </div>

          {viewMode === 'ledger' && (
            <>
              <button
                type="button"
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileText className="w-3.5 h-3.5" />
                PDF
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Excel
              </button>
            </>
          )}
          {isStaff && (
            <button
              type="button"
              onClick={() => openCreateModalForStudent()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Buat Tagihan {category}
            </button>
          )}
        </div>
      </div>

      {viewMode === 'matrix' ? (
        category === 'SPP' ? (
          <SppMonthlyReport
            state={state}
            userRole={currentUser.role}
            onOpenReceipt={onOpenReceipt}
            onNotify={onNotify}
          />
        ) : (
          <CategoryInstallmentReport
            state={state}
            category={category}
            userRole={currentUser.role}
            onOpenReceipt={onOpenReceipt}
            onNotify={onNotify}
          />
        )
      ) : (
        <>
      {/* 4 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Tunggakan Tahun Sebelumnya</p>
          <p
            className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${
              summaryTotals.previousYearArrears > 0 ? 'text-red-700' : 'text-slate-800'
            }`}
          >
            {formatRupiah(summaryTotals.previousYearArrears)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Akumulasi sebelum TA {activeAcademicYear}</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Tagihan Tahun Berjalan ({activeAcademicYear})
          </p>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
            {formatRupiah(summaryTotals.currentYearTotalBill)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            Sisa tahun berjalan: {formatRupiah(summaryTotals.currentYearRemaining)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Pembayaran Sudah Dilakukan</p>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700">
            {formatRupiah(summaryTotals.totalPaidAllYears)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Total setoran {category} sah</p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <p className="text-xs font-semibold text-amber-900">Total Kurang Bayar</p>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-amber-800">
            {formatRupiah(summaryTotals.totalRemainingAllYears)}
          </p>
          <p className="mt-1 text-[11px] text-amber-700">
            {allRows.filter((r) => r.totalRemainingAllYears > 0).length} siswa masih memiliki sisa
          </p>
        </div>
      </div>

      {isStaff && (
        <RecurringBillingSection
          state={state}
          token={token}
          filterCategory={category}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}

      {/* Filters (Staff sees search + class + status; Siswa sees status) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {!isSiswa && (
          <div className="flex flex-col sm:flex-row gap-3 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama siswa, NIS, NISN, atau kelas..."
                className="w-full h-10 rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter kelas"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="all">Semua Kelas</option>
              {state.settings.classes.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 self-start">
          {(['all', 'Ada Tunggakan', 'Belum Lunas', 'Lunas', 'Belum Ada Tagihan'] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white text-emerald-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'all' ? 'Semua Status' : st}
              </button>
            )
          )}
        </div>
      </div>

      {/* Desktop Per-Student Ledger Table */}
      <div className="hidden md:block rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="py-3 px-4">Siswa</th>
              <th className="py-3 px-4">Kurang Bayar Tahun Sebelumnya</th>
              <th className="py-3 px-4">Rincian Tahun Berjalan ({activeAcademicYear})</th>
              <th className="py-3 px-4">Pembayaran Sudah Dilakukan</th>
              <th className="py-3 px-4 text-right">Total Kurang Bayar & Status</th>
              <th className="py-3 px-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-500">
                  Tidak ada data siswa yang sesuai dengan filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const unpaidPrevious = row.previousYearInvoices.filter(
                  (inv) => inv.remainingAmount > 0
                );
                const lastPayment = row.payments[0];
                return (
                  <tr key={row.student.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{row.student.fullName}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Kelas {row.student.className} · NISN {row.student.nisn}
                      </div>
                      <div className="text-[11px] text-slate-400">NIS {row.student.nis}</div>
                    </td>

                    <td className="py-3.5 px-4">
                      <div
                        className={`font-mono tabular-nums font-bold ${
                          row.previousYearArrears > 0 ? 'text-red-700' : 'text-slate-500'
                        }`}
                      >
                        {formatRupiah(row.previousYearArrears)}
                      </div>
                      {unpaidPrevious.length === 0 ? (
                        <div className="text-xs text-slate-400 mt-0.5">
                          Tidak ada tunggakan lalu
                        </div>
                      ) : (
                        <div className="mt-1 space-y-0.5">
                          {unpaidPrevious.slice(0, 2).map((inv) => (
                            <div key={inv.id} className="text-[11px] text-red-700">
                              {inv.period}: {formatRupiah(inv.remainingAmount)}
                            </div>
                          ))}
                          {unpaidPrevious.length > 2 && (
                            <div className="text-[11px] text-slate-500">
                              +{unpaidPrevious.length - 2} tagihan tahun lalu lainnya
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      {row.currentYearInvoices.length === 0 ? (
                        <div className="text-xs text-slate-400">
                          Belum ada tagihan TA {activeAcademicYear}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="text-xs font-semibold text-slate-800 font-mono tabular-nums">
                            Total {formatRupiah(row.currentYearTotalBill)} · Sisa{' '}
                            <span
                              className={
                                row.currentYearRemaining > 0 ? 'text-amber-700' : 'text-emerald-700'
                              }
                            >
                              {formatRupiah(row.currentYearRemaining)}
                            </span>
                          </div>
                          {row.currentYearInvoices.slice(0, 3).map((inv) => (
                            <div key={inv.id} className="text-[11px] text-slate-600">
                              {inv.period}:{' '}
                              {inv.remainingAmount === 0 ? (
                                <span className="text-emerald-700 font-semibold">Lunas</span>
                              ) : (
                                <span className="font-mono">
                                  Sisa {formatRupiah(inv.remainingAmount)}
                                </span>
                              )}
                            </div>
                          ))}
                          {row.currentYearInvoices.length > 3 && (
                            <div className="text-[11px] text-slate-400">
                              +{row.currentYearInvoices.length - 3} rincian lainnya
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="font-mono tabular-nums font-bold text-emerald-700">
                        {formatRupiah(row.totalPaidAllYears)}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {row.payments.length > 0
                          ? `${row.payments.length} kali bayar`
                          : row.totalPaidAllYears > 0
                          ? 'Pembayaran tercatat sebelumnya'
                          : 'Belum ada setoran'}
                      </div>
                      {lastPayment && (
                        <div className="text-[11px] text-slate-400">
                          Terakhir {formatTanggalIndonesia(lastPayment.txDate)}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div
                        className={`font-mono tabular-nums font-bold ${
                          row.totalRemainingAllYears > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatRupiah(row.totalRemainingAllYears)}
                      </div>
                      <div
                        className={`text-xs font-semibold mt-0.5 ${getStatusClass(
                          row.overallStatus
                        )}`}
                      >
                        {row.overallStatus}
                      </div>
                      {row.upcomingCount > 0 && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {row.dueNowCount} jatuh tempo · {row.upcomingCount} bln blm tempo
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {isStaff && row.nextPayableInvoice && (
                          <button
                            type="button"
                            onClick={() =>
                              onStartPayment(row.student.id, row.nextPayableInvoice || undefined)
                            }
                            aria-label={`Bayar ${category} ${row.student.fullName}`}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            Bayar
                          </button>
                        )}
                        {isStaff && row.dueNowCount + row.upcomingCount > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              onStartPayment(row.student.id, undefined, 'all_arrears')
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            Bayar Semua
                          </button>
                        )}
                        {isStaff && (
                          <button
                            type="button"
                            onClick={() => openCreateModalForStudent(row.student.id)}
                            aria-label={`Buat tagihan ${category} ${row.student.fullName}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Tagihan
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailRowId(row.student.id)}
                          aria-label={`Lihat rincian ${category} ${row.student.fullName}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {isSiswa ? 'Rincian & Kuitansi' : 'Rincian'}
                        </button>
                        {isStaff && (
                          <button
                            type="button"
                            onClick={() => openWaModalForRow(row)}
                            aria-label={`Kirim WhatsApp ${category} ke wali ${row.student.fullName}`}
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            WA
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Per-Student Cards */}
      <div className="md:hidden space-y-3">
        {filteredRows.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            Tidak ada data siswa yang sesuai filter.
          </div>
        ) : (
          filteredRows.map((row) => (
            <div
              key={row.student.id}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-slate-900">{row.student.fullName}</p>
                  <p className="text-xs text-slate-500">
                    Kelas {row.student.className} · NISN {row.student.nisn}
                  </p>
                </div>
                <span className={`text-xs font-bold ${getStatusClass(row.overallStatus)}`}>
                  {row.overallStatus}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs pt-2 border-t border-slate-100">
                <div>
                  <span className="text-slate-400 block">Tunggakan Tahun Lalu</span>
                  <span
                    className={`font-mono font-bold ${
                      row.previousYearArrears > 0 ? 'text-red-700' : 'text-slate-700'
                    }`}
                  >
                    {formatRupiah(row.previousYearArrears)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Sisa TA {activeAcademicYear}</span>
                  <span className="font-mono font-bold text-amber-700">
                    {formatRupiah(row.currentYearRemaining)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Sudah Dibayar</span>
                  <span className="font-mono font-bold text-emerald-700">
                    {formatRupiah(row.totalPaidAllYears)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Total Kurang Bayar</span>
                  <span className="font-mono font-bold text-slate-900">
                    {formatRupiah(row.totalRemainingAllYears)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {isStaff && row.nextPayableInvoice && (
                  <button
                    type="button"
                    onClick={() =>
                      onStartPayment(row.student.id, row.nextPayableInvoice || undefined)
                    }
                    className="flex-1 py-2 px-3 rounded-lg bg-emerald-700 text-xs font-semibold text-white"
                  >
                    Bayar
                  </button>
                )}
                {isStaff && row.dueNowCount + row.upcomingCount > 1 && (
                  <button
                    type="button"
                    onClick={() => onStartPayment(row.student.id, undefined, 'all_arrears')}
                    className="py-2 px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-800"
                  >
                    Bayar Semua
                  </button>
                )}
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => openCreateModalForStudent(row.student.id)}
                    className="py-2 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    + Tagihan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailRowId(row.student.id)}
                  className="flex-1 py-2 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  Rincian
                </button>
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => openWaModalForRow(row)}
                    className="py-2 px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-800"
                  >
                    WA
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
        </>
      )}

      {/* MODAL: STUDENT DETAIL & PAYMENT HISTORY */}
      {detailRow && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailRowId(null);
          }}
        >
          <div className="m-auto w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100 shrink-0">
              <div>
                <p className="text-xs font-semibold text-emerald-700">
                  Buku Pembantu {category}
                </p>
                <h3 className="text-lg font-bold text-slate-900">
                  {detailRow.student.fullName}
                </h3>
                <p className="text-xs text-slate-500">
                  Kelas {detailRow.student.className} · NISN {detailRow.student.nisn} · NIS{' '}
                  {detailRow.student.nis}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup rincian siswa"
                onClick={() => setDetailRowId(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <span className="text-slate-500 block">Tunggakan Tahun Lalu</span>
                  <span
                    className={`font-mono font-bold text-sm ${
                      detailRow.previousYearArrears > 0 ? 'text-red-700' : 'text-slate-800'
                    }`}
                  >
                    {formatRupiah(detailRow.previousYearArrears)}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <span className="text-slate-500 block">Tagihan {activeAcademicYear}</span>
                  <span className="font-mono font-bold text-sm text-slate-900">
                    {formatRupiah(detailRow.currentYearTotalBill)}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <span className="text-slate-500 block">Sudah Dibayar</span>
                  <span className="font-mono font-bold text-sm text-emerald-700">
                    {formatRupiah(detailRow.totalPaidAllYears)}
                  </span>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <span className="text-amber-800 block">Total Kurang Bayar</span>
                  <span className="font-mono font-bold text-sm text-amber-800">
                    {formatRupiah(detailRow.totalRemainingAllYears)}
                  </span>
                </div>
              </div>

              {/* Section A: Previous Year Invoices */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  1. Kurang Bayar / Tunggakan Tahun Sebelumnya
                </h4>
                {detailRow.previousYearInvoices.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-lg border border-slate-100 bg-slate-50 p-3">
                    Tidak ada catatan tagihan {category} dari tahun ajaran sebelumnya.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {detailRow.previousYearInvoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-slate-900">
                            {inv.period} · TA {inv.academicYear}
                          </p>
                          <p className="text-slate-500">
                            {inv.invoiceNumber} · Jatuh tempo {formatTanggalIndonesia(inv.dueDate)} ·{' '}
                            <span
                              className={
                                inv.status === 'Lunas'
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-red-700 font-semibold'
                              }
                            >
                              {inv.status}
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="text-left sm:text-right font-mono tabular-nums">
                            <div className="font-bold text-red-700">
                              Sisa {formatRupiah(inv.remainingAmount)}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              dari {formatRupiah(inv.totalAmount)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isStaff && inv.remainingAmount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDetailRowId(null);
                                  onStartPayment(detailRow.student.id, inv);
                                }}
                                className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                              >
                                Bayar
                              </button>
                            )}
                            {isStaff && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(inv)}
                                  aria-label={`Edit tagihan ${inv.invoiceNumber}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Pencil className="w-3 h-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(inv)}
                                  aria-label={`Hapus tagihan ${inv.invoiceNumber}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Hapus
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section B: Current Year Invoices */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  2. Rincian Yang Harus Dibayarkan Tahun Berjalan ({activeAcademicYear})
                </h4>
                {detailRow.currentYearInvoices.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-lg border border-slate-100 bg-slate-50 p-3">
                    Belum ada tagihan {category} untuk tahun ajaran {activeAcademicYear}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {detailRow.currentYearInvoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-slate-900">
                            {inv.period} · Semester {inv.semester}
                          </p>
                          <p className="text-slate-500">
                            {inv.invoiceNumber} · Jatuh tempo {formatTanggalIndonesia(inv.dueDate)} ·{' '}
                            <span
                              className={
                                inv.status === 'Lunas'
                                  ? 'text-emerald-700 font-semibold'
                                  : inv.status === 'Terlambat'
                                  ? 'text-red-700 font-semibold'
                                  : 'text-amber-700 font-semibold'
                              }
                            >
                              {inv.status}
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="text-left sm:text-right font-mono tabular-nums">
                            <div
                              className={`font-bold ${
                                inv.remainingAmount === 0 ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {inv.remainingAmount === 0
                                ? 'Lunas'
                                : `Sisa ${formatRupiah(inv.remainingAmount)}`}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Tagihan {formatRupiah(inv.totalAmount)} · Dibayar{' '}
                              {formatRupiah(inv.paidAmount)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isStaff && inv.remainingAmount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDetailRowId(null);
                                  onStartPayment(detailRow.student.id, inv);
                                }}
                                className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                              >
                                Bayar
                              </button>
                            )}
                            {isStaff && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(inv)}
                                  aria-label={`Edit tagihan ${inv.invoiceNumber}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Pencil className="w-3 h-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(inv)}
                                  aria-label={`Hapus tagihan ${inv.invoiceNumber}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Hapus
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section C: Payments Done */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  3. Pembayaran Yang Sudah Dilakukan
                </h4>
                {detailRow.payments.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-lg border border-slate-100 bg-slate-50 p-3">
                    Belum ada riwayat pembayaran {category} tercatat untuk siswa ini.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-56 overflow-y-auto">
                    {detailRow.payments.map((tx) => (
                      <div
                        key={tx.id}
                        className="p-3 flex items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {tx.period} · {tx.receiptNumber}
                          </p>
                          <p className="text-slate-500">
                            {formatTanggalIndonesia(tx.txDate)} · {tx.paymentMethod} · Petugas{' '}
                            {tx.officerName}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-emerald-700">
                            {formatRupiah(tx.paidAmount)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(tx)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Printer className="w-3 h-3" />
                            Kuitansi
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 shrink-0">
              {isStaff && category === 'SPP' && (
                <button
                  type="button"
                  onClick={() => {
                    const sId = detailRow.student.id;
                    setDetailRowId(null);
                    onStartPayment(sId, undefined, 'spp_full_year');
                  }}
                  className="rounded-lg border border-emerald-600 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  Bayar Full Setahun (Jul–Des & Jan–Jun)
                </button>
              )}
              {isStaff && detailRow.dueNowCount + detailRow.upcomingCount > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const sId = detailRow.student.id;
                    setDetailRowId(null);
                    onStartPayment(sId, undefined, 'all_arrears');
                  }}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                >
                  Bayar Semua Tunggakan
                </button>
              )}
              {isStaff && detailRow.nextPayableInvoice && (
                <button
                  type="button"
                  onClick={() => {
                    const nextInv = detailRow.nextPayableInvoice!;
                    const sId = detailRow.student.id;
                    setDetailRowId(null);
                    onStartPayment(sId, nextInv);
                  }}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  Catat Pembayaran Berikutnya
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailRowId(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CREATE OR EDIT CATEGORY INVOICE */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowCreateModal(false);
              setEditingInvoice(null);
              setDuplicateConflict(null);
            }
          }}
        >
          <div className="m-auto w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {editingInvoice
                    ? `Edit Tagihan ${editingInvoice.invoiceNumber}`
                    : `Buat Tagihan ${category}`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingInvoice
                    ? `Perbarui rincian tagihan ${category} siswa.`
                    : `Terbitkan tagihan ${category} ${category === 'Daftar Ulang' ? 'tahunan ' : ''}untuk siswa tertentu, jenjang kelas, rombel, atau seluruh siswa aktif.`}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup form buat atau edit tagihan"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingInvoice(null);
                  setDuplicateConflict(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>

            {activeDuplicateNotice && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Peringatan Input Ganda Terdeteksi</p>
                    <p className="text-amber-900 mt-0.5">
                      <strong>{activeDuplicateNotice.studentName}</strong> sudah memiliki tagihan{' '}
                      <strong>{activeDuplicateNotice.category}</strong> (
                      {activeDuplicateNotice.period}) nomor{' '}
                      <span className="font-mono">{activeDuplicateNotice.invoiceNumber}</span> senilai{' '}
                      <strong className="font-mono">
                        {formatRupiah(activeDuplicateNotice.totalAmount)}
                      </strong>
                      . Silakan edit tagihan yang sudah ada agar sesuai.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEditModal(activeDuplicateNotice)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit Tagihan yang Sudah Ada
                </button>
              </div>
            )}

            <form onSubmit={handleSubmitInvoiceForm} className="mt-4 space-y-3.5">
              {editingInvoice ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs">
                  <p className="font-bold text-emerald-950">{editingInvoice.studentName}</p>
                  <p className="text-emerald-800">
                    Kelas {editingInvoice.className} · NISN {editingInvoice.nisn} · Sudah Dibayar:{' '}
                    <strong className="font-mono">{formatRupiah(editingInvoice.paidAmount)}</strong>
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Target Pembuatan Tagihan
                    </label>
                    <select
                      value={scope}
                      onChange={(e) => setScope(e.target.value as BillingTargetScope)}
                      className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="single">Per Anak (Cari Nama Siswa)</option>
                      <option value="grade">Per Jenjang Kelas (Semua Rombel Tingkat)</option>
                      <option value="class">Satu Rombel Kelas (Massal)</option>
                      <option value="all">Seluruh Siswa Aktif (Massal)</option>
                    </select>
                  </div>

                  {scope === 'single' && (
                    <StudentSearchSelect
                      students={state.students}
                      selectedStudentId={studentId}
                      onSelect={(id) => {
                        setStudentId(id);
                        setDuplicateConflict(null);
                      }}
                      activeOnly
                      requireSearchBeforeList
                      label="Cari & Pilih Nama Siswa"
                      placeholder="Ketik nama siswa, NIS, NISN, atau kelas..."
                    />
                  )}

                  {scope === 'grade' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Pilih Jenjang Kelas
                      </label>
                      <select
                        value={gradeLevel}
                        onChange={(e) => setGradeLevel(e.target.value)}
                        className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                      >
                        {gradeLevels.map((lvl) => {
                          const rombels = state.settings.classes.filter(
                            (c) => extractGradeLevel(c) === lvl
                          );
                          return (
                            <option key={lvl} value={lvl}>
                              Jenjang Kelas {lvl} ({rombels.join(', ')})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  {scope === 'class' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Pilih Kelas
                      </label>
                      <select
                        value={className}
                        onChange={(e) => setClassName(e.target.value)}
                        className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                      >
                        {state.settings.classes.map((c) => (
                          <option key={c} value={c}>
                            Kelas {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tahun Pelajaran
                  </label>
                  <select
                    value={academicYear}
                    onChange={(e) => {
                      const nextAy = e.target.value;
                      setAcademicYear(nextAy);
                      if (!editingInvoice && category === 'Daftar Ulang') {
                        const ayMatch = nextAy.match(/\d{4}/);
                        const yr = ayMatch ? ayMatch[0] : '2026';
                        setPeriod(`Daftar Ulang TA ${nextAy}`);
                        setDueDate(`${yr}-12-20`);
                      }
                    }}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {Array.from(
                      new Set([activeAcademicYear, ...state.settings.academicYears, '2025/2026'])
                    ).map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Semester
                  </label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value as 'Ganjil' | 'Genap')}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>
              </div>

              {!editingInvoice && category === 'SPP' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Skema Penerbitan SPP
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSppIssueMode('single_period')}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold text-left ${
                        sppIssueMode === 'single_period'
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Per Bulan (1 Periode)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSppIssueMode('full_year')}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold text-left ${
                        sppIssueMode === 'full_year'
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Full Setahun (Jul–Des & Jan–Jun)
                    </button>
                  </div>
                </div>
              )}

              {!editingInvoice && category === 'SPP' && sppIssueMode === 'full_year' ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Cakupan Bulan Tahun Pelajaran {academicYear}
                    </label>
                    <select
                      value={sppPackageScope}
                      onChange={(e) => setSppPackageScope(e.target.value as SppYearPackageScope)}
                      className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="full_year">Full Setahun (Juli–Desember & Januari–Juni · 12 Bln)</option>
                      <option value="ganjil">Semester Ganjil (Juli–Desember · 6 Bln)</option>
                      <option value="genap">Semester Genap (Januari–Juni · 6 Bln)</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tarif SPP Per Bulan (Rupiah)
                      </label>
                      <input
                        required
                        min={1000}
                        step={500}
                        type="number"
                        value={totalAmount}
                        onChange={(e) => setTotalAmount(e.target.value)}
                        className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Jatuh Tempo Tiap Bulan (Tgl)
                      </label>
                      <input
                        required
                        min={1}
                        max={28}
                        type="number"
                        value={sppDueDay}
                        onChange={(e) => setSppDueDay(e.target.value)}
                        className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <p className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
                    Seluruh bulan yang belum terbit akan dibuat dengan jatuh tempo tetap per bulan (tanggal {Number(sppDueDay) || 10}). Orang tua tetap bisa membayar bulanan maupun langsung full setahun.
                  </p>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {category === 'Daftar Ulang' ? 'Periode Tahunan' : 'Periode Tagihan'}
                      </label>
                      <input
                        required
                        type="text"
                        value={period}
                        onChange={(e) => {
                          setPeriod(e.target.value);
                          setDuplicateConflict(null);
                        }}
                        placeholder={
                          category === 'SPP'
                            ? 'Contoh: Januari 2027'
                            : `Contoh: Daftar Ulang TA ${academicYear}`
                        }
                        className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tanggal Jatuh Tempo
                      </label>
                      <input
                        required
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nominal Tagihan (Rupiah)
                    </label>
                    <input
                      required
                      min={editingInvoice ? Math.max(1000, editingInvoice.paidAmount) : 1000}
                      step={500}
                      type="number"
                      value={totalAmount}
                      onChange={(e) => setTotalAmount(e.target.value)}
                      className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-600 pt-1">
                    <input
                      type="checkbox"
                      checked={allowDuplicate}
                      onChange={(e) => setAllowDuplicate(e.target.checked)}
                    />
                    Izinkan tagihan ganda (jika memang diperlukan)
                  </label>
                </>
              )}

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateModal(false);
                    setEditingInvoice(null);
                    setDuplicateConflict(null);
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting || (!editingInvoice && scope === 'single' && !studentId)}
                  className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting
                    ? 'Memproses...'
                    : editingInvoice
                    ? 'Simpan Perubahan'
                    : `Terbitkan Tagihan ${category}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM DELETE INVOICE */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteTarget(null);
          }}
        >
          <div className="m-auto w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Hapus Tagihan Siswa</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tindakan ini akan menghapus tagihan secara permanen dan dicatat dalam audit log.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup konfirmasi hapus tagihan"
                onClick={() => setDeleteTarget(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                {deleteTarget.studentName} ({deleteTarget.className})
              </p>
              <p className="text-slate-600">
                {deleteTarget.invoiceNumber} · {deleteTarget.category} ({deleteTarget.period})
              </p>
              <p className="font-mono font-bold text-slate-900">
                Nominal: {formatRupiah(deleteTarget.totalAmount)}
              </p>
              {deleteTarget.paidAmount > 0 && (
                <p className="text-red-700 font-semibold pt-1">
                  Tagihan ini sudah dibayar {formatRupiah(deleteTarget.paidAmount)}. Batalkan
                  transaksi pembayaran terkait terlebih dahulu jika ingin menghapusnya.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting || deleteTarget.paidAmount > 0}
                onClick={handleConfirmDeleteInvoice}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus Tagihan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WHATSAPP REMINDER (SEMUA TUNGGAKAN OTOMATIS) */}
      <StudentArrearsWhatsAppModal
        summary={activeWaSummary}
        schoolProfile={state.schoolProfile}
        whatsappCloudConfigured={state.settings.whatsappCloudConfigured}
        token={token}
        initialMessageType={waType}
        singleScopeContext={
          waRow
            ? {
                label: `Khusus ${category} Saja`,
                category,
                invoices: [...waRow.previousYearInvoices, ...waRow.currentYearInvoices].filter(
                  (inv) => inv.remainingAmount > 0
                ),
              }
            : undefined
        }
        onClose={() => setWaRow(null)}
        onRefresh={onRefresh}
        onNotify={onNotify}
      />
    </div>
  );
};
