import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Download,
  Eye,
  FileDown,
  FileText,
  MessageCircle,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import type { AppDatabaseState, UserAccount } from '../types';
import {
  buildStudentAllArrearsSummaries,
  formatRupiah,
  formatTanggalIndonesia,
  getAcademicStartYear,
  type StudentAllArrearsRow,
} from '../utils/finance';
import {
  exportAllArrearsRecapExcel,
  exportAllArrearsRecapPdf,
  exportStudentArrearsNoticePdf,
} from '../utils/exportUtils';
import { StudentArrearsWhatsAppModal } from './StudentArrearsWhatsAppModal';

interface ArrearsBillingViewProps {
  state: AppDatabaseState;
  currentUser: UserAccount;
  token: string;
  onRefresh: () => Promise<void>;
  onPayAllArrears: (studentId: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const ArrearsBillingView: React.FC<ArrearsBillingViewProps> = ({
  state,
  currentUser,
  token,
  onRefresh,
  onPayAllArrears,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [includeUpcoming, setIncludeUpcoming] = useState(false);

  const [detailStudentId, setDetailStudentId] = useState<string | null>(null);
  const [waStudentId, setWaStudentId] = useState<string | null>(null);

  const activeAcademicYear = state.schoolProfile.activeAcademicYear;
  const activeStart = getAcademicStartYear(activeAcademicYear);
  const isStaff = currentUser.role === 'administrator' || currentUser.role === 'bendahara';

  const allArrearsRows = useMemo(
    () =>
      buildStudentAllArrearsSummaries({
        students: state.students,
        invoices: state.invoices,
        activeAcademicYear,
        whatsappLogs: state.whatsappLogs,
        includeUpcoming,
        classFilter,
        categoryFilter,
        searchQuery,
      }),
    [
      state.students,
      state.invoices,
      activeAcademicYear,
      state.whatsappLogs,
      includeUpcoming,
      classFilter,
      categoryFilter,
      searchQuery,
    ]
  );

  // Full unfiltered baseline (with current includeUpcoming setting) for modal lookup & KPIs
  const unfilteredRows = useMemo(
    () =>
      buildStudentAllArrearsSummaries({
        students: state.students,
        invoices: state.invoices,
        activeAcademicYear,
        whatsappLogs: state.whatsappLogs,
        includeUpcoming: true,
      }),
    [state.students, state.invoices, activeAcademicYear, state.whatsappLogs]
  );

  const kpi = useMemo(() => {
    let totalDue = 0;
    let totalPrevYear = 0;
    let contactedCount = 0;
    for (const row of allArrearsRows) {
      totalDue += includeUpcoming ? row.grandTotalRemaining : row.dueArrearsTotal;
      totalPrevYear += row.previousYearArrearsTotal;
      if (row.lastWaLog) contactedCount += 1;
    }
    return {
      studentCount: allArrearsRows.length,
      totalDue,
      totalPrevYear,
      contactedCount,
    };
  }, [allArrearsRows, includeUpcoming]);

  const detailSummary = useMemo(
    () =>
      detailStudentId
        ? unfilteredRows.find((r) => r.student.id === detailStudentId) || null
        : null,
    [unfilteredRows, detailStudentId]
  );

  const waSummary = useMemo(
    () => (waStudentId ? unfilteredRows.find((r) => r.student.id === waStudentId) || null : null),
    [unfilteredRows, waStudentId]
  );

  useEffect(() => {
    if (!detailStudentId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailStudentId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailStudentId]);

  const handleExportRecapPdf = () => {
    const scopeLabel = includeUpcoming
      ? 'Seluruh Tagihan Belum Lunas (Termasuk Mendatang)'
      : 'Seluruh Tunggakan Jatuh Tempo';
    const classLabel = classFilter === 'all' ? 'Semua Kelas' : `Kelas ${classFilter}`;
    const catLabel = categoryFilter === 'all' ? 'Semua Kategori' : categoryFilter;
    exportAllArrearsRecapPdf({
      school: state.schoolProfile,
      rows: allArrearsRows,
      periodLabel: `${scopeLabel} · ${classLabel} · ${catLabel} · TA ${activeAcademicYear}`,
      includeUpcoming,
    });
    onNotify('success', 'Rekapitulasi penagihan tunggakan PDF berhasil diunduh.');
  };

  const handleExportRecapExcel = () => {
    exportAllArrearsRecapExcel({
      school: state.schoolProfile,
      rows: allArrearsRows,
      includeUpcoming,
    });
    onNotify('success', 'Rekapitulasi penagihan tunggakan Excel berhasil diunduh.');
  };

  const renderCategoryChips = (row: StudentAllArrearsRow) => (
    <div className="flex flex-wrap gap-1.5">
      {row.categoryBreakdown.map((cat) => {
        const amt = includeUpcoming ? cat.totalAmount : cat.dueAmount;
        const cnt = includeUpcoming ? cat.dueCount + cat.upcomingCount : cat.dueCount;
        if (amt <= 0) return null;
        return (
          <span
            key={cat.category}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
          >
            <span className="font-semibold">{cat.category}</span>
            <span className="text-slate-400">({cnt})</span>
            <span className="font-mono font-bold text-amber-800">{formatRupiah(amt)}</span>
          </span>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header & Exports */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            Penagihan Seluruh Tunggakan Siswa
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Rekapitulasi dan penagihan otomatis seluruh tunggakan siswa lintas kategori (Daftar
            Ulang, SPP, dan lainnya) termasuk tunggakan tahun sebelumnya.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportRecapPdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileText className="w-3.5 h-3.5 text-emerald-700" />
            Unduh Rekap PDF
          </button>
          <button
            type="button"
            onClick={handleExportRecapExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            Unduh Excel
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Siswa Memiliki Tunggakan</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpi.studentCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {includeUpcoming ? 'Termasuk jadwal belum jatuh tempo' : 'Jatuh tempo & terlambat'}
          </p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
          <p className="text-xs font-semibold text-amber-900">
            {includeUpcoming ? 'Total Belum Lunas' : 'Total Tunggakan Jatuh Tempo'}
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-800">
            {formatRupiah(kpi.totalDue)}
          </p>
          <p className="mt-1 text-[11px] text-amber-700">Akumulasi seluruh kategori tagihan</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Tunggakan Tahun Sebelumnya</p>
          <p
            className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
              kpi.totalPrevYear > 0 ? 'text-red-700' : 'text-slate-800'
            }`}
          >
            {formatRupiah(kpi.totalPrevYear)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Sebelum TA {activeAcademicYear}</p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <p className="text-xs font-semibold text-emerald-900">Sudah Ditagih via WA</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-800">
            {kpi.contactedCount}{' '}
            <span className="text-sm font-normal text-emerald-700">/ {kpi.studentCount}</span>
          </p>
          <p className="mt-1 text-[11px] text-emerald-700">Tercatat pada log penagihan WA</p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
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
            aria-label="Filter kelas penagihan"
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

          <select
            aria-label="Filter kategori tunggakan"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="all">Semua Kategori</option>
            {state.settings.incomeCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 self-start">
          <button
            type="button"
            onClick={() => setIncludeUpcoming(false)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              !includeUpcoming
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Jatuh Tempo & Menunggak
          </button>
          <button
            type="button"
            onClick={() => setIncludeUpcoming(true)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              includeUpcoming
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Semua Belum Lunas
          </button>
        </div>
      </div>

      {/* Desktop Per-Student Arrears Table */}
      <div className="hidden md:block rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="py-3 px-4">Siswa & Wali</th>
              <th className="py-3 px-4">Rincian Tunggakan Per Kategori</th>
              <th className="py-3 px-4">Status & Tempo</th>
              <th className="py-3 px-4 text-right">
                {includeUpcoming ? 'Total Belum Lunas' : 'Total Tunggakan'}
              </th>
              <th className="py-3 px-4">Penagihan WA</th>
              <th className="py-3 px-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {allArrearsRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-500">
                  <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto mb-2" />
                  Tidak ada siswa dengan tunggakan pada filter yang dipilih.
                </td>
              </tr>
            ) : (
              allArrearsRows.map((row) => {
                const shownTotal = includeUpcoming
                  ? row.grandTotalRemaining
                  : row.dueArrearsTotal;
                const hasPhone = Boolean(
                  row.student.parentWhatsapp && row.student.parentWhatsapp !== '-'
                );
                return (
                  <tr key={row.student.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{row.student.fullName}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Kelas {row.student.className} · NISN {row.student.nisn}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Wali: {row.student.guardianName} ·{' '}
                        {hasPhone ? (
                          <span className="font-mono text-slate-700">
                            {row.student.parentWhatsapp}
                          </span>
                        ) : (
                          <span className="text-red-700 font-semibold">WA belum diisi</span>
                        )}
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      {renderCategoryChips(row)}
                      {row.previousYearArrearsTotal > 0 && (
                        <div className="mt-1.5 text-[11px] font-semibold text-red-700">
                          Termasuk Tunggakan Tahun Sebelumnya:{' '}
                          <span className="font-mono">
                            {formatRupiah(row.previousYearArrearsTotal)}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-semibold text-slate-800">
                        {row.dueArrearsInvoices.length} item jatuh tempo
                      </div>
                      {row.overdueCount > 0 && (
                        <div className="text-red-700 font-semibold">
                          {row.overdueCount} item terlambat
                        </div>
                      )}
                      <div className="text-slate-400">
                        Tempo tertua {formatTanggalIndonesia(row.oldestDueDate)}
                      </div>
                      {row.upcomingInvoices.length > 0 && (
                        <div className="text-slate-500 mt-0.5">
                          +{row.upcomingInvoices.length} jadwal mendatang (
                          {formatRupiah(row.upcomingTotal)})
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="font-mono tabular-nums font-bold text-amber-800">
                        {formatRupiah(shownTotal)}
                      </div>
                      {!includeUpcoming && row.upcomingTotal > 0 && (
                        <div className="text-[11px] text-slate-400 font-mono">
                          Total blm lunas {formatRupiah(row.grandTotalRemaining)}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-xs">
                      {row.lastWaLog ? (
                        <div>
                          <div className="font-semibold text-emerald-700">
                            {row.lastWaLog.messageType} ({row.lastWaLog.channel})
                          </div>
                          <div className="text-slate-500">
                            {formatTanggalIndonesia(row.lastWaLog.createdAt)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Belum pernah ditagih</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {isStaff && (
                          <button
                            type="button"
                            onClick={() => setWaStudentId(row.student.id)}
                            aria-label={`Tagih WA seluruh tunggakan ${row.student.fullName}`}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Tagih WA
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            exportStudentArrearsNoticePdf({
                              school: state.schoolProfile,
                              summary: row,
                              includeUpcoming,
                            })
                          }
                          aria-label={`Unduh surat tagihan PDF ${row.student.fullName}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          Surat PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailStudentId(row.student.id)}
                          aria-label={`Lihat rincian tunggakan ${row.student.fullName}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Rincian
                        </button>
                        {isStaff && (
                          <button
                            type="button"
                            onClick={() => onPayAllArrears(row.student.id)}
                            aria-label={`Bayar semua tunggakan ${row.student.fullName}`}
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            Bayar Semua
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

      {/* Mobile Arrears Cards */}
      <div className="md:hidden space-y-3">
        {allArrearsRows.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            Tidak ada siswa dengan tunggakan pada filter yang dipilih.
          </div>
        ) : (
          allArrearsRows.map((row) => {
            const shownTotal = includeUpcoming ? row.grandTotalRemaining : row.dueArrearsTotal;
            return (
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
                  <div className="text-right">
                    <p className="font-mono font-bold text-sm text-amber-800">
                      {formatRupiah(shownTotal)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {row.dueArrearsInvoices.length} item jatuh tempo
                    </p>
                  </div>
                </div>

                {renderCategoryChips(row)}

                {row.previousYearArrearsTotal > 0 && (
                  <p className="text-[11px] font-semibold text-red-700">
                    Termasuk Tunggakan Tahun Sebelumnya:{' '}
                    <span className="font-mono">{formatRupiah(row.previousYearArrearsTotal)}</span>
                  </p>
                )}

                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                  <span>
                    WA:{' '}
                    {row.lastWaLog
                      ? `${row.lastWaLog.messageType} (${formatTanggalIndonesia(
                          row.lastWaLog.createdAt
                        )})`
                      : 'Belum ditagih'}
                  </span>
                  <span>Tempo tertua {formatTanggalIndonesia(row.oldestDueDate)}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => setWaStudentId(row.student.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-2 px-3 rounded-lg bg-emerald-700 text-xs font-semibold text-white"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Tagih WA
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDetailStudentId(row.student.id)}
                    className="py-2 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    Rincian
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportStudentArrearsNoticePdf({
                        school: state.schoolProfile,
                        summary: row,
                        includeUpcoming,
                      })
                    }
                    className="py-2 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    Surat PDF
                  </button>
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => onPayAllArrears(row.student.id)}
                      className="py-2 px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-800"
                    >
                      Bayar Semua
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* WhatsApp Billing History */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 mb-3">
          <BellRing className="w-4 h-4 text-emerald-700" />
          <h3 className="text-base font-bold text-slate-900">
            Riwayat Penagihan WhatsApp Terbaru
          </h3>
        </div>
        {state.whatsappLogs.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada riwayat penagihan WhatsApp tercatat.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {state.whatsappLogs.slice(0, 10).map((log) => (
              <div
                key={log.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800">
                    {log.studentName} ({log.phone}) · {log.messageType}
                  </p>
                  <p className="text-slate-500 truncate max-w-2xl">{log.messagePreview}</p>
                </div>
                <div className="text-slate-500 sm:text-right shrink-0">
                  <span className="font-medium text-emerald-700">{log.channel}</span> ·{' '}
                  {formatTanggalIndonesia(log.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* MODAL: DETAIL ALL ARREARS FOR STUDENT */}
      {detailSummary && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailStudentId(null);
          }}
        >
          <div className="m-auto w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100 shrink-0">
              <div>
                <p className="text-xs font-semibold text-emerald-700">
                  Rincian Seluruh Tunggakan Siswa
                </p>
                <h3 className="text-lg font-bold text-slate-900">
                  {detailSummary.student.fullName}
                </h3>
                <p className="text-xs text-slate-500">
                  Kelas {detailSummary.student.className} · NISN {detailSummary.student.nisn} · Wali{' '}
                  {detailSummary.student.guardianName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup rincian tunggakan siswa"
                onClick={() => setDetailStudentId(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <span className="text-slate-500 block">Tunggakan Tahun Lalu</span>
                  <span
                    className={`font-mono font-bold text-sm ${
                      detailSummary.previousYearArrearsTotal > 0
                        ? 'text-red-700'
                        : 'text-slate-700'
                    }`}
                  >
                    {formatRupiah(detailSummary.previousYearArrearsTotal)}
                  </span>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
                  <span className="text-amber-800 block">Total Jatuh Tempo</span>
                  <span className="font-mono font-bold text-sm text-amber-900">
                    {formatRupiah(detailSummary.dueArrearsTotal)}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <span className="text-slate-500 block">Total Belum Lunas</span>
                  <span className="font-mono font-bold text-sm text-slate-900">
                    {formatRupiah(detailSummary.grandTotalRemaining)}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-800">
                  Daftar Tagihan Belum Lunas ({detailSummary.allOpenInvoices.length} item)
                </h4>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {detailSummary.allOpenInvoices.map((inv) => {
                    const invStart = getAcademicStartYear(inv.academicYear);
                    const isPrevYear = activeStart > 0 && invStart > 0 && invStart < activeStart;
                    const isDue = detailSummary.dueArrearsInvoices.some((d) => d.id === inv.id);
                    return (
                      <div
                        key={inv.id}
                        className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-900">{inv.category}</span>
                            <span className="text-slate-600">· {inv.period}</span>
                            {isPrevYear && (
                              <span className="rounded bg-red-50 border border-red-200 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                                Tunggakan TA {inv.academicYear}
                              </span>
                            )}
                            {!isDue && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                Jadwal Mendatang
                              </span>
                            )}
                          </div>
                          <p className="text-slate-500 mt-0.5">
                            {inv.invoiceNumber} · Tempo {formatTanggalIndonesia(inv.dueDate)} ·{' '}
                            {inv.status}
                          </p>
                        </div>
                        <div className="sm:text-right shrink-0">
                          <p className="font-mono font-bold text-amber-800">
                            Sisa {formatRupiah(inv.remainingAmount)}
                          </p>
                          <p className="text-[11px] text-slate-400 font-mono">
                            dari {formatRupiah(inv.totalAmount)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  exportStudentArrearsNoticePdf({
                    school: state.schoolProfile,
                    summary: detailSummary,
                    includeUpcoming,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileDown className="w-3.5 h-3.5" />
                Surat Tagihan PDF
              </button>
              {isStaff && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const id = detailSummary.student.id;
                      setDetailStudentId(null);
                      setWaStudentId(id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Tagih WA Semua Tunggakan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const id = detailSummary.student.id;
                      setDetailStudentId(null);
                      onPayAllArrears(id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    Bayar Semua
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WHATSAPP ALL ARREARS */}
      <StudentArrearsWhatsAppModal
        summary={waSummary}
        schoolProfile={state.schoolProfile}
        whatsappCloudConfigured={state.settings.whatsappCloudConfigured}
        token={token}
        initialIncludeUpcoming={includeUpcoming}
        initialMessageType="Tunggakan"
        onClose={() => setWaStudentId(null)}
        onRefresh={onRefresh}
        onNotify={onNotify}
      />
    </div>
  );
};
