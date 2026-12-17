import React, { useMemo, useState } from 'react';
import { Download, FileText, Printer, Search } from 'lucide-react';
import type { AppDatabaseState, IncomeTransaction, UserRole } from '../types';
import { buildCategoryInstallmentMatrix, formatRupiah, formatTanggalIndonesia } from '../utils/finance';
import {
  exportCategoryMatrixExcel,
  exportCategoryMatrixPdf,
  triggerMatrixReportPrint,
} from '../utils/exportUtils';

interface CategoryInstallmentReportProps {
  state: AppDatabaseState;
  category: 'Daftar Ulang' | 'SPP';
  userRole: UserRole;
  allowCategorySwitch?: boolean;
  onCategoryChange?: (category: 'Daftar Ulang' | 'SPP') => void;
  onOpenReceipt?: (tx: IncomeTransaction) => void;
  onAuditExport?: (label: string) => Promise<void> | void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const CategoryInstallmentReport: React.FC<CategoryInstallmentReportProps> = ({
  state,
  category,
  userRole,
  allowCategorySwitch = false,
  onCategoryChange,
  onOpenReceipt,
  onAuditExport,
  onNotify,
}) => {
  const [academicYearFilter, setAcademicYearFilter] = useState<string>(
    state.schoolProfile.activeAcademicYear || 'all'
  );
  const [classFilter, setClassFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const isSiswa = userRole === 'siswa';

  const availableAcademicYears = useMemo(() => {
    const years = new Set<string>();
    if (state.schoolProfile.activeAcademicYear) {
      years.add(state.schoolProfile.activeAcademicYear);
    }
    for (const inv of state.invoices) {
      if (inv.academicYear) years.add(inv.academicYear);
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [state.invoices, state.schoolProfile.activeAcademicYear]);

  const matrix = useMemo(
    () =>
      buildCategoryInstallmentMatrix({
        students: state.students,
        invoices: state.invoices,
        incomeTransactions: state.incomeTransactions,
        category,
        academicYearFilter,
        classFilter: isSiswa ? 'all' : classFilter,
        searchQuery: isSiswa ? '' : searchQuery,
        minSlots: 5,
      }),
    [
      state.students,
      state.invoices,
      state.incomeTransactions,
      category,
      academicYearFilter,
      classFilter,
      searchQuery,
      isSiswa,
    ]
  );

  const txById = useMemo(() => {
    const map = new Map<string, IncomeTransaction>();
    for (const tx of state.incomeTransactions) {
      map.set(tx.id, tx);
    }
    return map;
  }, [state.incomeTransactions]);

  const periodLabel = useMemo(() => {
    const ayPart =
      academicYearFilter === 'all' ? 'Semua Tahun Pelajaran' : `Tahun Pelajaran ${academicYearFilter}`;
    const clsPart = classFilter === 'all' ? 'Semua Kelas' : `Kelas ${classFilter}`;
    return `${ayPart} · ${clsPart}`;
  }, [academicYearFilter, classFilter]);

  const handleDownloadPdf = async () => {
    exportCategoryMatrixPdf(matrix, state.schoolProfile, periodLabel);
    await onAuditExport?.(`Laporan Matriks ${category} (PDF)`);
    onNotify('success', `Laporan ${category} PDF berhasil diunduh.`);
  };

  const handleDownloadExcel = async () => {
    exportCategoryMatrixExcel(matrix, state.schoolProfile, periodLabel);
    await onAuditExport?.(`Laporan Matriks ${category} (Excel)`);
    onNotify('success', `Laporan ${category} Excel (.xlsx) berhasil diunduh.`);
  };

  const handlePrint = async () => {
    await onAuditExport?.(`Cetak Laporan Matriks ${category}`);
    triggerMatrixReportPrint();
  };

  const slotIndices = Array.from({ length: matrix.slotCount }, (_, i) => i);

  return (
    <div className="space-y-4">
      {/* Filter & Export Bar */}
      <div className="no-print print-hide-on-matrix rounded-xl border border-slate-200 bg-white p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            allowCategorySwitch && onCategoryChange ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
          } gap-3 flex-1`}
        >
          {allowCategorySwitch && onCategoryChange && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Kategori Laporan
              </label>
              <div className="inline-flex w-full rounded-lg border border-slate-300 bg-slate-50 p-0.5 h-10">
                {(['Daftar Ulang', 'SPP'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => onCategoryChange(cat)}
                    className={`flex-1 rounded-md text-xs font-semibold transition-colors ${
                      category === cat
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="matrix-academic-year"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Tahun Pelajaran
            </label>
            <select
              id="matrix-academic-year"
              value={academicYearFilter}
              onChange={(e) => setAcademicYearFilter(e.target.value)}
              className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="all">Semua Tahun Pelajaran</option>
              {availableAcademicYears.map((ay) => (
                <option key={ay} value={ay}>
                  TA {ay}
                </option>
              ))}
            </select>
          </div>

          {!isSiswa && (
            <div>
              <label
                htmlFor="matrix-class-filter"
                className="block text-xs font-semibold text-slate-600 mb-1"
              >
                Filter Kelas
              </label>
              <select
                id="matrix-class-filter"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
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

          {!isSiswa && (
            <div>
              <label
                htmlFor="matrix-search-student"
                className="block text-xs font-semibold text-slate-600 mb-1"
              >
                Cari Siswa
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="matrix-search-student"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Nama / NISN..."
                  className="w-full h-10 rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak Laporan</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Unduh PDF</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh Excel</span>
          </button>
        </div>
      </div>

      {/* Printable Report Sheet */}
      <div
        id="category-matrix-print-area"
        className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden"
      >
        {/* Elegant School Report Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-950 via-emerald-900 to-emerald-800 text-white border-b-2 border-amber-400">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-lg bg-white p-1 shrink-0 flex items-center justify-center">
                <img
                  src={
                    state.schoolProfile.logoUrl ||
                    '/src/assets/images/school_crest_al_ikhlash_1796809396541.jpg'
                  }
                  alt="Logo Sekolah"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain rounded"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300 truncate">
                  {state.schoolProfile.name}
                </p>
                <h3 className="text-base sm:text-lg font-bold tracking-tight text-white">
                  Laporan Rekapitulasi Angsuran {category}
                </h3>
                <p className="text-xs text-emerald-100/90 mt-0.5">
                  {periodLabel} · Dicetak {formatTanggalIndonesia(new Date())}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-3 sm:gap-5 text-right shrink-0">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-emerald-200">
                  Total {category}
                </p>
                <p className="text-sm font-bold font-mono tabular-nums text-white">
                  {formatRupiah(matrix.totals.totalBill)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-emerald-200">
                  Sudah Masuk
                </p>
                <p className="text-sm font-bold font-mono tabular-nums text-emerald-200">
                  {formatRupiah(matrix.totals.totalPaid)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-amber-200">
                  Total Kekurangan
                </p>
                <p className="text-sm font-bold font-mono tabular-nums text-amber-300">
                  {formatRupiah(matrix.totals.totalShortfall)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-emerald-200">Lunas</p>
                <p className="text-sm font-bold font-mono tabular-nums text-white">
                  {matrix.totals.settledCount}/{matrix.rows.length} Siswa
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Two-Tier Grouped Spreadsheet Matrix */}
        <div className="overflow-x-auto">
          <table
            aria-label={`Tabel Rekapitulasi Angsuran ${category}`}
            className="w-full border-collapse text-xs"
          >
            <thead>
              {/* Tier 1: Grouped Headers */}
              <tr className="text-white uppercase tracking-wide text-[10px] font-bold">
                <th
                  rowSpan={2}
                  className="sticky left-0 z-20 bg-emerald-950 border border-emerald-800 px-1 py-2 text-center w-[34px] min-w-[34px] max-w-[34px]"
                >
                  No
                </th>
                <th
                  rowSpan={2}
                  className="sticky left-[34px] z-20 bg-emerald-950 border border-emerald-800 px-2.5 py-2 text-left min-w-[158px]"
                >
                  Nama Siswa
                </th>
                <th
                  rowSpan={2}
                  className="bg-emerald-900 border border-emerald-800 px-2 py-2 text-right whitespace-nowrap min-w-[86px]"
                >
                  {category.toUpperCase()}
                </th>
                {slotIndices.map((idx) => (
                  <th
                    key={`h-angs-${idx}`}
                    colSpan={2}
                    className={`border border-emerald-800 px-1.5 py-1.5 text-center whitespace-nowrap ${
                      idx % 2 === 0 ? 'bg-emerald-900' : 'bg-emerald-800'
                    }`}
                  >
                    ANGS {idx + 1}
                  </th>
                ))}
                <th
                  rowSpan={2}
                  className="bg-amber-700 border border-amber-600 px-2 py-2 text-right whitespace-nowrap min-w-[88px]"
                >
                  Kekurangan
                </th>
              </tr>

              {/* Tier 2: TGL | NOM subheaders */}
              <tr className="bg-emerald-800 text-emerald-50 text-[9px] font-semibold uppercase tracking-wider">
                {slotIndices.map((idx) => (
                  <React.Fragment key={`h-sub-${idx}`}>
                    <th className="border border-emerald-700 px-1.5 py-1 text-center whitespace-nowrap min-w-[66px]">
                      TGL
                    </th>
                    <th className="border border-emerald-700 px-1.5 py-1 text-right whitespace-nowrap min-w-[74px]">
                      NOM
                    </th>
                  </React.Fragment>
                ))}
              </tr>
            </thead>

            <tbody>
              {matrix.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={4 + matrix.slotCount * 2}
                    className="py-10 text-center text-sm text-slate-500 border border-slate-200"
                  >
                    Tidak ada data siswa pada filter ini.
                  </td>
                </tr>
              ) : (
                matrix.rows.map((row) => (
                  <tr
                    key={row.student.id}
                    className="odd:bg-white even:bg-[#FFFBF2] hover:bg-emerald-50 transition-colors"
                  >
                    <td className="sticky left-0 z-10 bg-inherit border border-slate-200 px-1 py-2 text-center font-mono text-[11px] text-slate-600 w-[34px] min-w-[34px] max-w-[34px]">
                      {row.index}
                    </td>
                    <td className="sticky left-[34px] z-10 bg-inherit border border-slate-200 px-2.5 py-2 min-w-[158px]">
                      <div className="font-semibold text-slate-900 text-[11px] leading-snug">
                        {row.student.fullName}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Kelas {row.student.className}
                      </div>
                    </td>
                    <td className="border border-slate-200 px-2 py-2 text-right font-mono text-[11px] tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {row.totalBill > 0 ? formatRupiah(row.totalBill) : 'Rp -'}
                    </td>

                    {slotIndices.map((idx) => {
                      const slot = row.installments[idx];
                      const tx = slot ? txById.get(slot.transactionId) : undefined;
                      return (
                        <React.Fragment key={`c-${row.student.id}-${idx}`}>
                          <td className="border border-slate-200 px-1.5 py-2 text-center font-mono text-[10px] text-slate-600 whitespace-nowrap">
                            {slot ? slot.dateLabel : ''}
                          </td>
                          <td className="border border-slate-200 px-1.5 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                            {slot ? (
                              tx && onOpenReceipt ? (
                                <button
                                  type="button"
                                  title={`${slot.period} · ${slot.receiptNumber} (Klik untuk kuitansi)`}
                                  onClick={() => onOpenReceipt(tx)}
                                  className="font-medium text-emerald-900 hover:text-emerald-700 hover:underline focus:outline-none"
                                >
                                  {formatRupiah(slot.amount)}
                                </button>
                              ) : (
                                <span className="font-medium text-slate-800">
                                  {formatRupiah(slot.amount)}
                                </span>
                              )
                            ) : (
                              ''
                            )}
                          </td>
                        </React.Fragment>
                      );
                    })}

                    <td
                      className={`border border-slate-200 px-2 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap font-bold ${
                        row.shortfall > 0
                          ? 'text-amber-800 bg-amber-100/50'
                          : row.totalBill > 0
                          ? 'text-emerald-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {row.shortfall > 0 ? formatRupiah(row.shortfall) : 'Rp -'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>

            {matrix.rows.length > 0 && (
              <tfoot>
                <tr className="bg-emerald-50 border-t-2 border-emerald-700 font-bold text-emerald-950 text-[11px]">
                  <td className="sticky left-0 z-10 bg-emerald-50 border border-slate-200 px-1 py-2.5 text-center w-[34px] min-w-[34px] max-w-[34px]" />
                  <td className="sticky left-[34px] z-10 bg-emerald-50 border border-slate-200 px-2.5 py-2.5 text-left uppercase tracking-wide text-[10px]">
                    Total ({matrix.rows.length} Siswa)
                  </td>
                  <td className="border border-slate-200 px-2 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRupiah(matrix.totals.totalBill)}
                  </td>
                  {slotIndices.map((idx) => {
                    const colSum = matrix.totals.slotTotals[idx] || 0;
                    return (
                      <React.Fragment key={`f-${idx}`}>
                        <td className="border border-slate-200 px-1.5 py-2.5" />
                        <td className="border border-slate-200 px-1.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-emerald-800">
                          {colSum > 0 ? formatRupiah(colSum) : 'Rp -'}
                        </td>
                      </React.Fragment>
                    );
                  })}
                  <td className="border border-slate-200 px-2 py-2.5 text-right font-mono tabular-nums whitespace-nowrap bg-amber-100/70 text-amber-900">
                    {matrix.totals.totalShortfall > 0
                      ? formatRupiah(matrix.totals.totalShortfall)
                      : 'Rp -'}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Interactive Footer Tip (screen) & Formal Signature Block (print) */}
        <div className="no-print print-hide-on-matrix px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Setiap nominal angsuran menampilkan tanggal bayar (TGL) dan jumlah setoran (NOM) secara
            kronologis.
            {onOpenReceipt ? ' Klik nominal angsuran untuk membuka kuitansi pembayaran.' : ''}
          </span>
          <span className="font-mono">
            Total Dibayar: <strong className="text-emerald-800">{formatRupiah(matrix.totals.totalPaid)}</strong>
          </span>
        </div>

        <div className="hidden print:flex justify-between items-end px-6 py-5 text-xs text-slate-800 border-t border-slate-200">
          <div>
            <p>Mengetahui,</p>
            <p>Kepala Sekolah</p>
            <p className="mt-12 font-bold">{state.schoolProfile.principalName}</p>
          </div>
          <div className="text-right">
            <p>
              {state.schoolProfile.city}, {formatTanggalIndonesia(new Date())}
            </p>
            <p>Bendahara Sekolah</p>
            <p className="mt-12 font-bold">{state.schoolProfile.treasurerName}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
