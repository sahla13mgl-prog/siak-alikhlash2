import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppDatabaseState,
  BillingTargetScope,
  RecurringBillingRule,
} from '../types';
import {
  extractGradeLevel,
  filterStudentsByBillingScope,
  formatRupiah,
  formatYearMonthToPeriodLabel,
  getAvailableGradeLevels,
  safeReadJson,
} from '../utils/finance';
import { StudentSearchSelect } from './StudentSearchSelect';

interface RecurringBillingSectionProps {
  state: AppDatabaseState;
  token: string;
  filterCategory?: 'SPP' | 'Daftar Ulang';
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const RecurringBillingSection: React.FC<RecurringBillingSectionProps> = ({
  state,
  token,
  filterCategory,
  onRefresh,
  onNotify,
}) => {
  const [showModal, setShowModal] = useState(false);
  const [editingRule, setEditingRule] = useState<RecurringBillingRule | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [duplicateRuleWarning, setDuplicateRuleWarning] = useState<RecurringBillingRule | null>(null);

  // Rule Form State
  const defaultCat: 'SPP' | 'Daftar Ulang' = filterCategory || 'SPP';
  const currentYm = useMemo(() => new Date().toISOString().slice(0, 7), []);
  const gradeLevels = useMemo(
    () => getAvailableGradeLevels(state.settings.classes),
    [state.settings.classes]
  );

  const [category, setCategory] = useState<'SPP' | 'Daftar Ulang'>(defaultCat);
  const [scope, setScope] = useState<BillingTargetScope>('grade');
  const [studentId, setStudentId] = useState('');
  const [gradeLevel, setGradeLevel] = useState(gradeLevels[0] || '1');
  const [className, setClassName] = useState(state.settings.classes[0] || '1A');
  const [amount, setAmount] = useState(defaultCat === 'SPP' ? '140000' : '1200000');
  const [dueDay, setDueDay] = useState(defaultCat === 'SPP' ? '10' : '20');
  const [startYearMonth, setStartYearMonth] = useState(currentYm);
  const [yearlyMode, setYearlyMode] = useState<'lump_sum' | 'monthly_installment'>('lump_sum');
  const [generateMode, setGenerateMode] = useState<'auto_monthly' | 'full_academic_year'>(
    'auto_monthly'
  );

  useEffect(() => {
    if (!showModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowModal(false);
        setEditingRule(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showModal]);

  const rules = useMemo(() => {
    const all = state.recurringRules || [];
    return filterCategory ? all.filter((r) => r.category === filterCategory) : all;
  }, [state.recurringRules, filterCategory]);

  const targetPreviewStudents = useMemo(
    () =>
      filterStudentsByBillingScope(
        state.students,
        { scope, studentId, gradeLevel, className },
        true
      ),
    [state.students, scope, studentId, gradeLevel, className]
  );

  const liveDuplicateRule = useMemo(() => {
    if (editingRule) return null;
    return (state.recurringRules || []).find((r) => {
      if (r.category !== category || r.scope !== scope) return false;
      if (scope === 'single') return Boolean(studentId) && r.studentId === studentId;
      if (scope === 'grade') return r.gradeLevel === gradeLevel;
      if (scope === 'class') return r.className === className;
      return true;
    }) || null;
  }, [state.recurringRules, editingRule, category, scope, studentId, gradeLevel, className]);

  const activeDuplicateRule = duplicateRuleWarning || liveDuplicateRule;

  const openModal = (presetCat?: 'SPP' | 'Daftar Ulang') => {
    const nextCat = presetCat || filterCategory || 'SPP';
    setEditingRule(null);
    setDuplicateRuleWarning(null);
    setCategory(nextCat);
    setScope('grade');
    setStudentId('');
    setAmount(nextCat === 'SPP' ? '140000' : '1200000');
    setDueDay(nextCat === 'SPP' ? '10' : '20');
    setYearlyMode('lump_sum');
    setGenerateMode('auto_monthly');
    setStartYearMonth(currentYm);
    if (!gradeLevel && gradeLevels[0]) setGradeLevel(gradeLevels[0]);
    setShowModal(true);
  };

  const openEditRuleModal = (rule: RecurringBillingRule) => {
    setEditingRule(rule);
    setDuplicateRuleWarning(null);
    setCategory(rule.category);
    setScope(rule.scope);
    setStudentId(rule.studentId || '');
    setGradeLevel(rule.gradeLevel || gradeLevels[0] || '1');
    setClassName(rule.className || state.settings.classes[0] || '1A');
    setAmount(String(rule.amount));
    setDueDay(String(rule.dueDay));
    setStartYearMonth(rule.startYearMonth);
    setYearlyMode(rule.yearlyMode || 'lump_sum');
    setGenerateMode(rule.generateMode || 'auto_monthly');
    setShowModal(true);
  };

  const handleCategoryChange = (nextCat: 'SPP' | 'Daftar Ulang') => {
    setCategory(nextCat);
    setDuplicateRuleWarning(null);
    setAmount(nextCat === 'SPP' ? '140000' : '1200000');
    setDueDay(nextCat === 'SPP' ? '10' : '20');
    if (nextCat === 'Daftar Ulang') {
      setYearlyMode('lump_sum');
    }
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scope === 'single' && !studentId) {
      onNotify('error', 'Silakan cari dan pilih siswa terlebih dahulu.');
      return;
    }
    setSubmitting(true);
    setDuplicateRuleWarning(null);
    try {
      if (editingRule) {
        const res = await fetch(`/api/recurring-rules/${editingRule.id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            category,
            yearlyMode: category === 'Daftar Ulang' ? yearlyMode : undefined,
            generateMode,
            scope,
            studentId: scope === 'single' ? studentId : undefined,
            gradeLevel: scope === 'grade' ? gradeLevel : undefined,
            className: scope === 'class' ? className : undefined,
            amount: Number(amount),
            dueDay: Number(dueDay),
            dueMonth: category === 'Daftar Ulang' ? 12 : undefined,
            startYearMonth,
          }),
        });
        const data = await safeReadJson(res);
        if (!res.ok) throw new Error(data.error || 'Gagal memperbarui aturan tagihan otomatis.');
        setShowModal(false);
        setEditingRule(null);
        await onRefresh();
        onNotify('success', `Aturan tagihan otomatis ${category} berhasil diperbarui.`);
      } else {
        const res = await fetch('/api/recurring-rules', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            category,
            yearlyMode: category === 'Daftar Ulang' ? yearlyMode : undefined,
            generateMode,
            scope,
            studentId: scope === 'single' ? studentId : undefined,
            gradeLevel: scope === 'grade' ? gradeLevel : undefined,
            className: scope === 'class' ? className : undefined,
            amount: Number(amount),
            dueDay: Number(dueDay),
            dueMonth: category === 'Daftar Ulang' ? 12 : undefined,
            startYearMonth,
          }),
        });
        const data = await safeReadJson(res);
        if (res.status === 409 && data.duplicateRule) {
          setDuplicateRuleWarning(data.duplicateRule);
          onNotify('error', data.error || 'Aturan tagihan otomatis ganda terdeteksi. Silakan edit aturan yang sudah ada.');
          return;
        }
        if (!res.ok) throw new Error(data.error || 'Gagal menyimpan tagihan otomatis.');
        setShowModal(false);
        await onRefresh();
        const createdCount = data.syncResult?.createdCount || 0;
        onNotify(
          'success',
          `Aturan tagihan otomatis ${category} disimpan.${
            createdCount > 0
              ? ` ${createdCount} tagihan langsung diterbitkan.`
              : ' Tagihan akan terbit otomatis saat periode dimulai.'
          }`
        );
      }
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan aturan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/recurring-rules/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menyinkronkan tagihan otomatis.');
      await onRefresh();
      if (data.createdCount > 0) {
        onNotify('success', `${data.createdCount} tagihan otomatis baru berhasil diterbitkan.`);
      } else {
        onNotify('success', 'Seluruh tagihan otomatis untuk periode berjalan sudah lengkap.');
      }
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyinkronkan tagihan.');
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleActive = async (rule: RecurringBillingRule) => {
    setBusyRuleId(rule.id);
    try {
      const res = await fetch(`/api/recurring-rules/${rule.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isActive: !rule.isActive }),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal memperbarui status aturan.');
      await onRefresh();
      onNotify(
        'success',
        rule.isActive
          ? `Aturan ${rule.category} dijeda sementara.`
          : `Aturan ${rule.category} diaktifkan kembali.`
      );
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui aturan.');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleDeleteRule = async (id: string) => {
    setBusyRuleId(id);
    try {
      const res = await fetch(`/api/recurring-rules/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus aturan.');
      setConfirmDeleteId(null);
      await onRefresh();
      onNotify('success', 'Aturan tagihan otomatis dihapus.');
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus aturan.');
    } finally {
      setBusyRuleId(null);
    }
  };

  const formatRuleScope = (rule: RecurringBillingRule) => {
    if (rule.scope === 'single') return `Per Anak: ${rule.studentName || rule.studentId}`;
    if (rule.scope === 'grade') {
      const classes = state.settings.classes.filter((c) => extractGradeLevel(c) === rule.gradeLevel);
      return `Jenjang Kelas ${rule.gradeLevel}${classes.length ? ` (${classes.join(', ')})` : ''}`;
    }
    if (rule.scope === 'class') return `Kelas ${rule.className}`;
    return 'Seluruh Siswa Aktif';
  };

  return (
    <div className="rounded-xl border border-emerald-200/80 bg-white p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0 mt-0.5">
            <CalendarClock className="w-4 h-4 text-emerald-700" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Tagihan Otomatis Berkala{filterCategory ? ` (${filterCategory})` : ''}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Masukkan nominal sekali saja untuk penerbitan otomatis SPP setiap bulan dan Daftar Ulang tahunan (jatuh tempo Desember).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {rules.length > 0 && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncNow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
            </button>
          )}
          <button
            type="button"
            onClick={() => openModal()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Atur Tagihan Otomatis{filterCategory ? ` ${filterCategory}` : ''}
          </button>
        </div>
      </div>

      {rules.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3.5 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            Belum ada jadwal tagihan otomatis{filterCategory ? ` untuk ${filterCategory}` : ''}. Klik{' '}
            <strong>Atur Tagihan Otomatis</strong> untuk mengatur tarif bulanan/tahunan sekali input.
          </span>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 overflow-hidden">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className={`p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs ${
                rule.isActive ? 'bg-white' : 'bg-slate-50/80 opacity-75'
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900">
                    {rule.category === 'SPP' ? 'SPP Bulanan' : 'Daftar Ulang Tahunan'}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-semibold text-emerald-800">{formatRuleScope(rule)}</span>
                  <span className="text-slate-300">·</span>
                  <span
                    className={`font-semibold ${
                      rule.isActive ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {rule.isActive ? 'Aktif Otomatis' : 'Dijeda'}
                  </span>
                </div>
                <p className="text-slate-500">
                  {rule.category === 'SPP'
                    ? `${
                        rule.generateMode === 'full_academic_year'
                          ? 'Full setahun (Jul–Des & Jan–Jun)'
                          : `Terbit tiap bulan mulai ${formatYearMonthToPeriodLabel(rule.startYearMonth)}`
                      } · Jatuh tempo tanggal ${rule.dueDay}/bln`
                    : `${
                        rule.yearlyMode === 'monthly_installment'
                          ? 'Cicilan per bulan s.d. Desember'
                          : 'Tagihan tahunan (1 kali pertahun)'
                      } mulai ${formatYearMonthToPeriodLabel(rule.startYearMonth)} · Jatuh tempo ${rule.dueDay} Desember`}
                  {rule.lastGeneratedPeriod ? ` · Terakhir terbit: ${rule.lastGeneratedPeriod}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between md:justify-end gap-3 shrink-0">
                <div className="text-left md:text-right">
                  <div className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                    {formatRupiah(rule.amount)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {rule.category === 'SPP' ? 'per bulan' : 'per tahun'}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyRuleId === rule.id}
                    onClick={() => openEditRuleModal(rule)}
                    aria-label={`Edit aturan ${rule.category}`}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>

                  <button
                    type="button"
                    disabled={busyRuleId === rule.id}
                    onClick={() => handleToggleActive(rule)}
                    aria-label={rule.isActive ? `Jeda aturan ${rule.category}` : `Aktifkan aturan ${rule.category}`}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {rule.isActive ? (
                      <>
                        <Pause className="w-3 h-3" />
                        Jeda
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3" />
                        Aktifkan
                      </>
                    )}
                  </button>

                  {confirmDeleteId === rule.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busyRuleId === rule.id}
                        onClick={() => handleDeleteRule(rule.id)}
                        className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Ya, Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-md border border-slate-200 px-2 py-1.5 text-xs text-slate-600"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(rule.id)}
                      aria-label={`Hapus aturan ${rule.category}`}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="w-3 h-3" />
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL: CONFIGURE / EDIT RECURRING BILLING */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowModal(false);
              setEditingRule(null);
            }
          }}
        >
          <div className="m-auto w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {editingRule ? 'Edit Tagihan Otomatis Berkala' : 'Atur Tagihan Otomatis Berkala'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Atur satu kali; sistem menerbitkan tagihan secara otomatis tanpa input berulang dan bebas duplikasi.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup pengaturan tagihan otomatis"
                onClick={() => {
                  setShowModal(false);
                  setEditingRule(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>

            {activeDuplicateRule && (
              <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Aturan Tagihan Otomatis Sudah Ada (Input Ganda)</p>
                    <p className="text-amber-900 mt-0.5">
                      Sudah terdapat aturan {activeDuplicateRule.category} untuk{' '}
                      <strong>{formatRuleScope(activeDuplicateRule)}</strong> sebesar{' '}
                      <strong className="font-mono">{formatRupiah(activeDuplicateRule.amount)}</strong>.
                      Silakan edit aturan yang sudah ada agar sesuai.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEditRuleModal(activeDuplicateRule)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit Aturan yang Sudah Ada
                </button>
              </div>
            )}

            <form onSubmit={handleSaveRule} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jenis Tagihan Otomatis
                </label>
                <select
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value as 'SPP' | 'Daftar Ulang')}
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="SPP">SPP — Tagihan Otomatis Setiap Bulan</option>
                  <option value="Daftar Ulang">
                    Daftar Ulang — Tagihan Tahunan (Jatuh Tempo Bulan Desember)
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Target Siswa
                </label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as BillingTargetScope)}
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="single">Per Anak (Cari Siswa Tertentu)</option>
                  <option value="grade">Per Jenjang Kelas (Semua Rombel Tingkat)</option>
                  <option value="class">Satu Rombel Kelas</option>
                  <option value="all">Seluruh Siswa Aktif</option>
                </select>
              </div>

              {scope === 'single' && (
                <StudentSearchSelect
                  students={state.students}
                  selectedStudentId={studentId}
                  onSelect={setStudentId}
                  activeOnly
                  requireSearchBeforeList={!editingRule}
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
                    Pilih Rombel Kelas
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

              {category === 'Daftar Ulang' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Skema Tagihan Daftar Ulang Tahunan
                  </label>
                  <select
                    value={yearlyMode}
                    onChange={(e) =>
                      setYearlyMode(e.target.value as 'lump_sum' | 'monthly_installment')
                    }
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="lump_sum">
                      Tagihan Tahunan (1 Kali Pertahun — Jatuh Tempo Desember)
                    </option>
                    <option value="monthly_installment">
                      Cicilan Otomatis Per Bulan s.d. Desember (Jatuh Tempo Desember)
                    </option>
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {category === 'SPP'
                      ? 'Nominal SPP Per Bulan (Rp)'
                      : 'Nominal Daftar Ulang Tahunan (Rp)'}
                  </label>
                  <input
                    required
                    min={1000}
                    step={500}
                    type="number"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={category === 'SPP' ? '140000' : '1200000'}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {category === 'SPP'
                      ? 'Tanggal Jatuh Tempo Tiap Bulan'
                      : 'Tanggal Jatuh Tempo (Bulan Desember)'}
                  </label>
                  <input
                    required
                    min={1}
                    max={28}
                    type="number"
                    value={dueDay}
                    onChange={(e) => setDueDay(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mulai Berlaku Bulan
                  </label>
                  <input
                    required
                    type="month"
                    value={startYearMonth}
                    onChange={(e) => setStartYearMonth(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>

                {(category === 'SPP' || yearlyMode === 'monthly_installment') && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Jadwal Penerbitan
                    </label>
                    <select
                      value={generateMode}
                      onChange={(e) => {
                        const nextMode = e.target.value as 'auto_monthly' | 'full_academic_year';
                        setGenerateMode(nextMode);
                        if (nextMode === 'full_academic_year' && category === 'SPP') {
                          const ayMatch = /^(\d{4})\/\d{4}$/.exec(
                            state.schoolProfile.activeAcademicYear.trim()
                          );
                          const startYr = ayMatch ? ayMatch[1] : currentYm.slice(0, 4);
                          setStartYearMonth(`${startYr}-07`);
                        }
                      }}
                      className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="auto_monthly">Otomatis Tiap Bulan Berjalan</option>
                      <option value="full_academic_year">
                        {category === 'SPP'
                          ? 'Terbitkan Sekaligus Full Setahun (Jul–Des & Jan–Jun)'
                          : 'Terbitkan Sekaligus Rincian s.d. Desember'}
                      </option>
                    </select>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950 space-y-1">
                <p className="font-semibold">
                  Ringkasan Target: {targetPreviewStudents.length} siswa aktif terpilih
                </p>
                <p className="text-emerald-800">
                  {category === 'SPP'
                    ? generateMode === 'full_academic_year'
                      ? `Seluruh 12 bulan SPP (Juli–Desember & Januari–Juni) sebesar ${formatRupiah(
                          Number(amount || 0)
                        )}/bln diterbitkan sekaligus agar orang tua bisa bayar penuh setahun, namun jatuh tempo tetap per bulan (tgl ${dueDay}) bagi yang membayar bulanan.`
                      : `Tagihan SPP ${formatRupiah(
                          Number(amount || 0)
                        )} akan terbit otomatis setiap bulan mulai ${formatYearMonthToPeriodLabel(
                          startYearMonth
                        )} (jatuh tempo tgl ${dueDay}).`
                    : yearlyMode === 'monthly_installment'
                    ? `Total ${formatRupiah(Number(amount || 0))}/tahun dibagi menjadi cicilan per bulan dengan jatuh tempo tetap pada ${dueDay} Desember.`
                    : `Tagihan Daftar Ulang tahunan ${formatRupiah(Number(amount || 0))}/tahun dengan jatuh tempo pada ${dueDay} Desember.`}
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setEditingRule(null);
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting || targetPreviewStudents.length === 0 || (scope === 'single' && !studentId)}
                  className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingRule
                    ? 'Simpan Perubahan Aturan'
                    : 'Simpan & Jalankan Otomatis'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
