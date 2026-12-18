import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type { AppDatabaseState, BillingTargetScope, Invoice, UserAccount } from '../types';
import {
  buildStudentAllArrearsSummaries,
  extractGradeLevel,
  findMatchingDuplicateInvoice,
  formatRupiah,
  formatTanggalIndonesia,
  getAvailableGradeLevels,
  safeReadJson,
  type SppYearPackageScope,
} from '../utils/finance';
import { StudentSearchSelect } from './StudentSearchSelect';
import { RecurringBillingSection } from './RecurringBillingSection';
import { StudentArrearsWhatsAppModal } from './StudentArrearsWhatsAppModal';

interface BillingViewProps {
  state: AppDatabaseState;
  currentUser: UserAccount;
  token: string;
  onRefresh: () => Promise<void>;
  onStartPaymentFromInvoice: (inv: Invoice) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const BillingView: React.FC<BillingViewProps> = ({
  state,
  currentUser,
  token,
  onRefresh,
  onStartPaymentFromInvoice,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | Invoice['status']>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create / Edit Billing Form
  const gradeLevels = useMemo(
    () => getAvailableGradeLevels(state.settings.classes),
    [state.settings.classes]
  );
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<Invoice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearingInvoices, setClearingInvoices] = useState(false);

  const [scope, setScope] = useState<BillingTargetScope>('single');
  const [studentId, setStudentId] = useState('');
  const [gradeLevel, setGradeLevel] = useState(gradeLevels[0] || '1');
  const [className, setClassName] = useState(state.settings.classes[0] || '1A');
  const [category, setCategory] = useState(state.settings.incomeCategories[1] || 'SPP');
  const [academicYear, setAcademicYear] = useState(state.schoolProfile.activeAcademicYear);
  const [period, setPeriod] = useState('Januari 2027');
  const [semester, setSemester] = useState<'Ganjil' | 'Genap'>(
    state.schoolProfile.activeSemester
  );
  const [totalAmount, setTotalAmount] = useState('140000');
  const [dueDate, setDueDate] = useState('2027-01-10');
  const [sppIssueMode, setSppIssueMode] = useState<'single_period' | 'full_year'>('single_period');
  const [sppPackageScope, setSppPackageScope] = useState<SppYearPackageScope>('full_year');
  const [sppDueDay, setSppDueDay] = useState('10');
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // WhatsApp Modal (always aggregates all arrears of the student by default)
  const [waTargetInvoice, setWaTargetInvoice] = useState<Invoice | null>(null);
  const [waType, setWaType] = useState<'Tagihan' | 'Pengingat' | 'Tunggakan'>('Tunggakan');

  useEffect(() => {
    if (!showCreateModal && !deleteTarget && !showClearConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowCreateModal(false);
        setEditingInvoice(null);
        setDuplicateConflict(null);
        setDeleteTarget(null);
        if (!clearingInvoices) setShowClearConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCreateModal, deleteTarget, showClearConfirm, clearingInvoices]);

  const isAdmin = currentUser.role === 'administrator';
  const isStaff = isAdmin || currentUser.role === 'bendahara';
  const isSiswa = currentUser.role === 'siswa';

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.invoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.studentName.toLowerCase().includes(q) ||
        inv.nisn.toLowerCase().includes(q) ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.category.toLowerCase().includes(q) ||
        inv.period.toLowerCase().includes(q)
      );
    });
  }, [state.invoices, statusFilter, searchQuery]);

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

  const openCreateModal = () => {
    setEditingInvoice(null);
    setDuplicateConflict(null);
    setScope('single');
    setStudentId('');
    const defaultCat = state.settings.incomeCategories[1] || 'SPP';
    setCategory(defaultCat);
    setAcademicYear(state.schoolProfile.activeAcademicYear);
    setSemester(state.schoolProfile.activeSemester);
    if (defaultCat === 'Daftar Ulang') {
      const ayMatch = state.schoolProfile.activeAcademicYear.match(/\d{4}/);
      const yr = ayMatch ? ayMatch[0] : '2026';
      setPeriod(`Daftar Ulang TA ${state.schoolProfile.activeAcademicYear}`);
      setDueDate(`${yr}-12-20`);
      setTotalAmount('1200000');
    } else {
      setPeriod('Januari 2027');
      setDueDate('2027-01-10');
      setTotalAmount('140000');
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
    setCategory(inv.category);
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
        if (!res.ok) throw new Error(data.error || 'Gagal memperbarui tagihan.');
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
        if (!res.ok) throw new Error(data.error || 'Gagal membuat tagihan.');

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
          `Berhasil membuat ${data.created.length} tagihan${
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

  const handleClearAllInvoices = async () => {
    setClearingInvoices(true);
    try {
      const res = await fetch('/api/admin/clear-data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ scope: 'invoices' }),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        error?: string;
        clearedCounts?: { invoices?: number; recurringRules?: number };
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal membersihkan seluruh data tagihan.');
      setShowClearConfirm(false);
      await onRefresh();
      onNotify(
        'success',
        `Berhasil membersihkan ${data.clearedCounts?.invoices ?? 0} tagihan dan ${data.clearedCounts?.recurringRules ?? 0} aturan otomatis.`
      );
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membersihkan data tagihan.');
    } finally {
      setClearingInvoices(false);
    }
  };

  const allStudentArrearsMap = useMemo(() => {
    const summaries = buildStudentAllArrearsSummaries({
      students: state.students,
      invoices: state.invoices,
      activeAcademicYear: state.schoolProfile.activeAcademicYear,
      whatsappLogs: state.whatsappLogs,
      includeUpcoming: true,
    });
    return new Map(summaries.map((s) => [s.student.id, s]));
  }, [state.students, state.invoices, state.schoolProfile.activeAcademicYear, state.whatsappLogs]);

  const openWaModal = (inv: Invoice, msgType: 'Tagihan' | 'Pengingat' | 'Tunggakan') => {
    const summary = allStudentArrearsMap.get(inv.studentId);
    if (!summary) {
      onNotify('error', `Seluruh tagihan atas nama ${inv.studentName} sudah lunas.`);
      return;
    }
    setWaTargetInvoice(inv);
    setWaType(summary.dueArrearsInvoices.length > 0 ? 'Tunggakan' : msgType);
  };

  const activeWaSummary = waTargetInvoice
    ? allStudentArrearsMap.get(waTargetInvoice.studentId) || null
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            {isSiswa ? 'Daftar Tagihan Saya' : 'Tagihan & Penagihan Siswa'}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {isSiswa
              ? 'Pantau rincian tagihan, sisa pembayaran, dan status pelunasan Anda.'
              : 'Pembuatan, edit, dan penghapusan tagihan (anti-duplikat), pembayaran bertahap, serta pengingat WhatsApp.'}
          </p>
        </div>

        {isStaff && (
          <div className="flex flex-wrap items-center gap-2 self-start">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                Bersihkan Semua Tagihan
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Buat Tagihan Baru
            </button>
          </div>
        )}
      </div>

      {isStaff && (
        <RecurringBillingSection
          state={state}
          token={token}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nomor tagihan, nama siswa, kategori..."
            className="w-full h-10 rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200">
          {(['all', 'Belum Dibayar', 'Dibayar Sebagian', 'Terlambat', 'Lunas'] as const).map(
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

      {/* Desktop Invoices Table */}
      <div className="hidden md:block rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="py-3 px-4">No. Tagihan</th>
              <th className="py-3 px-4">Siswa</th>
              <th className="py-3 px-4">Jenis & Periode</th>
              <th className="py-3 px-4 text-right">Total Tagihan</th>
              <th className="py-3 px-4 text-right">Sudah Dibayar</th>
              <th className="py-3 px-4 text-right">Sisa Tagihan</th>
              <th className="py-3 px-4">Status & Tempo</th>
              {isStaff && <th className="py-3 px-4 text-right">Aksi</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filteredInvoices.length === 0 ? (
              <tr>
                <td colSpan={isStaff ? 8 : 7} className="py-10 text-center text-slate-500">
                  Belum ada tagihan pada filter ini.
                </td>
              </tr>
            ) : (
              filteredInvoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">
                    {inv.invoiceNumber}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{inv.studentName}</div>
                    <div className="text-xs text-slate-500">
                      NISN {inv.nisn} · Kelas {inv.className}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-800">{inv.category}</div>
                    <div className="text-xs text-slate-500">{inv.period}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                    {formatRupiah(inv.totalAmount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                    {formatRupiah(inv.paidAmount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-amber-700">
                    {formatRupiah(inv.remainingAmount)}
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <div
                      className={`font-semibold ${
                        inv.status === 'Lunas'
                          ? 'text-emerald-700'
                          : inv.status === 'Terlambat'
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {inv.status}
                    </div>
                    <div className="text-slate-400">
                      Tempo {formatTanggalIndonesia(inv.dueDate)}
                    </div>
                  </td>
                  {isStaff && (
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {inv.remainingAmount > 0 && (
                          <button
                            type="button"
                            onClick={() => onStartPaymentFromInvoice(inv)}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            Bayar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(inv)}
                          aria-label={`Edit tagihan ${inv.invoiceNumber}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(inv)}
                          aria-label={`Hapus tagihan ${inv.invoiceNumber}`}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openWaModal(
                              inv,
                              inv.status === 'Terlambat' ? 'Tunggakan' : 'Tagihan'
                            )
                          }
                          aria-label={`Kirim WhatsApp tagihan ${inv.studentName}`}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WA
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

      {/* Mobile Invoices Cards */}
      <div className="md:hidden space-y-3">
        {filteredInvoices.map((inv) => (
          <div key={inv.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold text-slate-900">{inv.studentName}</p>
                <p className="text-xs text-slate-500">
                  {inv.category} ({inv.period}) · Kelas {inv.className}
                </p>
                <p className="text-[11px] font-mono text-slate-400">{inv.invoiceNumber}</p>
              </div>
              <span
                className={`text-xs font-bold ${
                  inv.status === 'Lunas'
                    ? 'text-emerald-700'
                    : inv.status === 'Terlambat'
                    ? 'text-red-700'
                    : 'text-amber-700'
                }`}
              >
                {inv.status}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t border-slate-100">
              <div>
                <span className="text-slate-400 block">Tagihan</span>
                <span className="font-mono font-semibold text-slate-800">
                  {formatRupiah(inv.totalAmount)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Dibayar</span>
                <span className="font-mono font-semibold text-emerald-700">
                  {formatRupiah(inv.paidAmount)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Sisa</span>
                <span className="font-mono font-bold text-amber-700">
                  {formatRupiah(inv.remainingAmount)}
                </span>
              </div>
            </div>
            {isStaff && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {inv.remainingAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => onStartPaymentFromInvoice(inv)}
                    className="flex-1 py-2 px-3 rounded-lg bg-emerald-700 text-xs font-semibold text-white"
                  >
                    Bayar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEditModal(inv)}
                  className="py-2 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(inv)}
                  className="py-2 px-3 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700"
                >
                  Hapus
                </button>
                <button
                  type="button"
                  onClick={() => openWaModal(inv, 'Pengingat')}
                  className="py-2 px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-800"
                >
                  WA
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* WhatsApp Reminder Logs (Staff Only) */}
      {isStaff && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 mb-3">
            <BellRing className="w-4 h-4 text-emerald-700" />
            <h3 className="text-base font-bold text-slate-900">
              Riwayat Pengingat & Penagihan WhatsApp
            </h3>
          </div>
          {state.whatsappLogs.length === 0 ? (
            <p className="text-sm text-slate-500">Belum ada riwayat pengingat WhatsApp.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {state.whatsappLogs.slice(0, 8).map((log) => (
                <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-slate-800">
                      {log.studentName} ({log.phone}) · {log.messageType}
                    </p>
                    <p className="text-slate-500 truncate max-w-xl">{log.messagePreview}</p>
                  </div>
                  <div className="text-slate-500 sm:text-right shrink-0">
                    <span className="font-medium text-emerald-700">{log.channel}</span> ·{' '}
                    {log.deliveryStatus}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: CREATE OR EDIT INVOICE */}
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
                  {editingInvoice ? `Edit Tagihan ${editingInvoice.invoiceNumber}` : 'Buat Tagihan Siswa'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingInvoice
                    ? 'Perbarui jenis, periode, nominal, atau tanggal jatuh tempo tagihan.'
                    : 'Sistem otomatis mencegah tagihan ganda untuk siswa, jenis, dan periode yang sama.'}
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
                    Jenis Tagihan
                  </label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setCategory(nextCat);
                      setDuplicateConflict(null);
                      if (!editingInvoice) {
                        if (nextCat !== 'SPP') {
                          setSppIssueMode('single_period');
                        }
                        if (nextCat === 'Daftar Ulang') {
                          const ayMatch = academicYear.match(/\d{4}/);
                          const yr = ayMatch ? ayMatch[0] : '2026';
                          setPeriod(`Daftar Ulang TA ${academicYear}`);
                          setDueDate(`${yr}-12-20`);
                          setTotalAmount('1200000');
                        } else if (nextCat === 'SPP') {
                          setPeriod('Januari 2027');
                          setDueDate('2027-01-10');
                          setTotalAmount('140000');
                        }
                      }
                    }}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {state.settings.incomeCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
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
                      new Set([
                        state.schoolProfile.activeAcademicYear,
                        ...state.settings.academicYears,
                        '2025/2026',
                      ])
                    ).map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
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
                    Seluruh bulan yang belum terbit akan dibuat otomatis dengan jatuh tempo tetap per bulan (tanggal {Number(sppDueDay) || 10}). Orang tua tetap bisa membayar per bulan atau langsung melunasi setahun penuh.
                  </p>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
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
                          category === 'Daftar Ulang'
                            ? `Contoh: Daftar Ulang TA ${academicYear}`
                            : 'Contoh: Januari 2027'
                        }
                        className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Semester</label>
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

                  <div className="grid grid-cols-2 gap-3">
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
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-600 pt-1">
                    <input
                      type="checkbox"
                      checked={allowDuplicate}
                      onChange={(e) => setAllowDuplicate(e.target.checked)}
                    />
                    Izinkan tagihan ganda (otorisasi khusus jika memang dibutuhkan)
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
                    ? 'Simpan Perubahan Tagihan'
                    : 'Terbitkan Tagihan'}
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

      {/* MODAL: CONFIRM CLEAR ALL INVOICES (ADMIN ONLY) */}
      {showClearConfirm && isAdmin && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !clearingInvoices) setShowClearConfirm(false);
          }}
        >
          <div className="m-auto w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-red-800">Bersihkan Seluruh Isi Tagihan?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Tindakan ini hanya tersedia untuk Administrator dan akan menghapus permanen seluruh
                  daftar tagihan serta aturan tagihan otomatis.
                </p>
              </div>
              <button
                type="button"
                disabled={clearingInvoices}
                aria-label="Tutup konfirmasi bersihkan tagihan"
                onClick={() => setShowClearConfirm(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>

            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900 space-y-1">
              <p>
                <strong>{state.invoices.length}</strong> tagihan siswa dan{' '}
                <strong>{state.recurringRules?.length || 0}</strong> aturan tagihan otomatis akan
                dikosongkan.
              </p>
              <p>Riwayat transaksi pendapatan yang sudah tercatat tetap dipertahankan.</p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={clearingInvoices}
                onClick={() => setShowClearConfirm(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={clearingInvoices}
                onClick={handleClearAllInvoices}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {clearingInvoices ? 'Membersihkan...' : 'Ya, Bersihkan Semua Tagihan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WHATSAPP BILLING & REMINDER (SEMUA TUNGGAKAN OTOMATIS) */}
      <StudentArrearsWhatsAppModal
        summary={activeWaSummary}
        schoolProfile={state.schoolProfile}
        whatsappCloudConfigured={state.settings.whatsappCloudConfigured}
        token={token}
        initialMessageType={waType}
        singleScopeContext={
          waTargetInvoice
            ? {
                label: `Khusus ${waTargetInvoice.category} (${waTargetInvoice.period})`,
                category: waTargetInvoice.category,
                invoice: waTargetInvoice,
              }
            : undefined
        }
        onClose={() => setWaTargetInvoice(null)}
        onRefresh={onRefresh}
        onNotify={onNotify}
      />
    </div>
  );
};
