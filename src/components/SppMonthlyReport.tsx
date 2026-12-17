import React, { useMemo, useState } from 'react';
import { Download, FileText, Printer, Search } from 'lucide-react';
import type { AppDatabaseState, IncomeTransaction, UserRole } from '../types';
import {
  buildSppMonthlyReport,
  formatRupiah,
  formatTanggalIndonesia,
  type SppMonthColumn,
} from '../utils/finance';
import {
  exportSppMonthlyExcel,
  exportSppMonthlyPdf,
  triggerMatrixReportPrint,
} from '../utils/exportUtils';

interface SppMonthlyReportProps {
  state: AppDatabaseState;
  userRole: UserRole;
  onOpenReceipt?: (tx: IncomeTransaction) => void;
  onAuditExport?: (label: string) => Promise<void> | void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const SppMonthlyReport: React.FC<SppMonthlyReportProps> = ({
  state,
  userRole,
  onOpenReceipt,
  onAuditExport,
  onNotify,
}) => {
  const [academicYear, setAcademicYear] = useState<string>(
    state.schoolProfile.activeAcademicYear || '2026/2027'
  );
  const [semesterMode, setSemesterMode] = useState<'both' | 'ganjil' | 'genap'>('both');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const isSiswa = userRole === 'siswa';

  const availableAcademicYears = useMemo(() => {
    const years = new Set<string>();
    if (state.schoolProfile.activeAcademicYear) {
      years.add(state.schoolProfile.activeAcademicYear);
    }
    for (const inv of state.invoices) {
      if (inv.category.trim().toLowerCase() === 'spp' && inv.academicYear) {
        years.add(inv.academicYear);
      }
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [state.invoices, state.schoolProfile.activeAcademicYear]);

  const report = useMemo(
    () =>
      buildSppMonthlyReport({
        students: state.students,
        invoices: state.invoices,
        incomeTransactions: state.incomeTransactions,
        academicYear,
        classFilter: isSiswa ? 'all' : classFilter,
        searchQuery: isSiswa ? '' : searchQuery,
      }),
    [
      state.students,
      state.invoices,
      state.incomeTransactions,
      academicYear,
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
    const clsPart = classFilter === 'all' ? 'Semua Kelas' : `Kelas ${classFilter}`;
    const semPart =
      semesterMode === 'both'
        ? 'Semester Ganjil & Genap (Jul–Jun)'
        : semesterMode === 'ganjil'
        ? 'Semester Ganjil (Jul–Des)'
        : 'Semester Genap (Jan–Jun)';
    return `TA ${academicYear} · ${semPart} · ${clsPart}`;
  }, [academicYear, classFilter, semesterMode]);

  const handleDownloadPdf = async () => {
    exportSppMonthlyPdf(report, state.schoolProfile, periodLabel, semesterMode);
    await onAuditExport?.(`Laporan SPP Bulanan TA ${academicYear} (PDF)`);
    onNotify('success', 'Laporan SPP Bulanan PDF berhasil diunduh.');
  };

  const handleDownloadExcel = async () => {
    exportSppMonthlyExcel(report, state.schoolProfile, periodLabel, semesterMode);
    await onAuditExport?.(`Laporan SPP Bulanan TA ${academicYear} (Excel)`);
    onNotify('success', 'Laporan SPP Bulanan Excel (.xlsx) berhasil diunduh.');
  };

  const handlePrint = async () => {
    await onAuditExport?.(`Cetak Laporan SPP Bulanan TA ${academicYear}`);
    triggerMatrixReportPrint();
  };

  const startYear = report.ganjilMonths[0]?.year || 2026;
  const endYear = report.genapMonths[0]?.year || startYear + 1;

  const renderSemesterTable = (
    semesterKey: 'ganjil' | 'genap',
    semesterTitle: string,
    months: SppMonthColumn[]
  ) => (
    <div key={semesterKey} className="border-t border-slate-200 first:border-t-0">
      <div className="px-4 py-2 bg-emerald-50/90 border-b border-emerald-200 flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-950">
          {semesterTitle}
        </span>
        <span className="text-[11px] font-mono text-emerald-800">
          Total Masuk Semester:{' '}
          <strong>
            {formatRupiah(
              months.reduce((sum, m) => sum + (report.totals.byMonth[m.yearMonth] || 0), 0)
            )}
          </strong>
        </span>
      </div>

      <div className="overflow-x-auto">
        <table
          aria-label={`Tabel ${semesterTitle}`}
          className="w-full border-collapse text-xs"
        >
          <thead>
            <tr className="text-white uppercase tracking-wide text-[10px] font-bold">
              <th className="sticky left-0 z-20 bg-emerald-950 border border-emerald-800 px-1 py-2 text-center w-[30px] min-w-[30px] max-w-[30px]">
                No
              </th>
              <th className="sticky left-[30px] z-20 bg-emerald-950 border border-emerald-800 px-2 py-2 text-left min-w-[136px]">
                Nama
              </th>
              {report.priorYearColumns.map((col) => (
                <th
                  key={`h-prior-${semesterKey}-${col.academicYear}`}
                  className="bg-rose-700 border border-rose-600 px-1.5 py-1.5 text-right leading-tight whitespace-nowrap min-w-[72px]"
                  title={`Tunggakan SPP Tahun Pelajaran ${col.academicYear}`}
                >
                  <div>KURANG</div>
                  <div className="text-[9px] text-rose-100">{col.shortLabel}</div>
                </th>
              ))}
              <th
                className="bg-amber-700 border border-amber-600 px-1.5 py-1.5 text-right leading-tight whitespace-nowrap min-w-[72px]"
                title={`Sisa Tunggakan SPP Tahun Pelajaran ${report.academicYear}`}
              >
                <div>KURANG</div>
                <div className="text-[9px] text-amber-100">{report.academicYearShort}</div>
              </th>
              {months.map((m, idx) => (
                <React.Fragment key={`h-m-${semesterKey}-${m.yearMonth}`}>
                  <th
                    className={`border border-emerald-800 px-1 py-2 text-center whitespace-nowrap min-w-[58px] ${
                      idx % 2 === 0 ? 'bg-emerald-900' : 'bg-emerald-800'
                    }`}
                  >
                    TGL
                  </th>
                  <th
                    className={`border border-emerald-800 px-1.5 py-2 text-right whitespace-nowrap min-w-[66px] ${
                      idx % 2 === 0 ? 'bg-emerald-900' : 'bg-emerald-800'
                    }`}
                  >
                    {m.shortLabel}
                  </th>
                </React.Fragment>
              ))}
            </tr>
          </thead>

          <tbody>
            {report.rows.length === 0 ? (
              <tr>
                <td
                  colSpan={3 + report.priorYearColumns.length + months.length * 2}
                  className="py-8 text-center text-sm text-slate-500 border border-slate-200"
                >
                  Tidak ada data siswa pada filter ini.
                </td>
              </tr>
            ) : (
              report.rows.map((row) => (
                <tr
                  key={`r-${semesterKey}-${row.student.id}`}
                  className="odd:bg-white even:bg-[#FFFBF2] hover:bg-emerald-50 transition-colors"
                >
                  <td className="sticky left-0 z-10 bg-inherit border border-slate-200 px-1 py-1.5 text-center font-mono text-[11px] text-slate-600 w-[30px] min-w-[30px] max-w-[30px]">
                    {row.index}
                  </td>
                  <td className="sticky left-[30px] z-10 bg-inherit border border-slate-200 px-2 py-1.5 min-w-[136px]">
                    <div className="font-semibold text-slate-900 text-[11px] leading-snug truncate max-w-[140px]">
                      {row.student.fullName}
                    </div>
                    <div className="text-[10px] text-slate-500">Kelas {row.student.className}</div>
                  </td>

                  {report.priorYearColumns.map((col) => {
                    const val = row.priorArrearsByYear[col.academicYear] || 0;
                    return (
                      <td
                        key={`c-prior-${semesterKey}-${row.student.id}-${col.academicYear}`}
                        className={`border border-slate-200 px-1.5 py-1.5 text-right font-mono text-[10.5px] tabular-nums whitespace-nowrap ${
                          val > 0
                            ? 'bg-rose-50 text-rose-700 font-bold'
                            : 'text-slate-400'
                        }`}
                      >
                        {val > 0 ? formatRupiah(val) : ''}
                      </td>
                    );
                  })}

                  <td
                    className={`border border-slate-200 px-1.5 py-1.5 text-right font-mono text-[10.5px] tabular-nums whitespace-nowrap ${
                      row.currentYearShortfall > 0
                        ? 'bg-amber-50/90 text-amber-800 font-bold'
                        : 'text-slate-400'
                    }`}
                  >
                    {row.currentYearShortfall > 0 ? formatRupiah(row.currentYearShortfall) : ''}
                  </td>

                  {months.map((m) => {
                    const cell = row.months[m.yearMonth];
                    const tx = cell?.transactionId ? txById.get(cell.transactionId) : undefined;
                    return (
                      <React.Fragment key={`c-m-${semesterKey}-${row.student.id}-${m.yearMonth}`}>
                        <td className="border border-slate-200 px-1 py-1.5 text-center font-mono text-[9.5px] text-slate-600 whitespace-nowrap">
                          {cell && !cell.isDonation ? cell.dateLabel : ''}
                        </td>
                        <td className="border border-slate-200 px-1.5 py-1.5 text-right font-mono text-[10.5px] tabular-nums whitespace-nowrap">
                          {cell ? (
                            cell.isDonation ? (
                              <span
                                title={cell.tooltip}
                                className="inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-800"
                              >
                                Donasi
                              </span>
                            ) : tx && onOpenReceipt ? (
                              <button
                                type="button"
                                title={`${cell.tooltip} (Klik untuk kuitansi)`}
                                onClick={() => onOpenReceipt(tx)}
                                className="font-semibold text-emerald-900 hover:text-emerald-700 hover:underline focus:outline-none"
                              >
                                {formatRupiah(cell.amount)}
                              </button>
                            ) : (
                              <span className="font-semibold text-slate-800">
                                {formatRupiah(cell.amount)}
                              </span>
                            )
                          ) : (
                            ''
                          )}
                        </td>
                      </React.Fragment>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>

          {report.rows.length > 0 && (
            <tfoot>
              <tr className="bg-emerald-50 border-t-2 border-emerald-700 font-bold text-emerald-950 text-[10.5px]">
                <td className="sticky left-0 z-10 bg-emerald-50 border border-slate-200 px-1 py-2 text-center w-[30px] min-w-[30px] max-w-[30px]" />
                <td className="sticky left-[30px] z-10 bg-emerald-50 border border-slate-200 px-2 py-2 text-left uppercase tracking-wide text-[10px]">
                  Total ({report.rows.length} Siswa)
                </td>
                {report.priorYearColumns.map((col) => {
                  const sum = report.totals.priorArrearsByYear[col.academicYear] || 0;
                  return (
                    <td
                      key={`f-prior-${semesterKey}-${col.academicYear}`}
                      className="border border-slate-200 px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap bg-rose-50 text-rose-800"
                    >
                      {sum > 0 ? formatRupiah(sum) : 'Rp -'}
                    </td>
                  );
                })}
                <td className="border border-slate-200 px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap bg-amber-100/80 text-amber-900">
                  {report.totals.currentYearShortfall > 0
                    ? formatRupiah(report.totals.currentYearShortfall)
                    : 'Rp -'}
                </td>
                {months.map((m) => {
                  const sum = report.totals.byMonth[m.yearMonth] || 0;
                  return (
                    <React.Fragment key={`f-m-${semesterKey}-${m.yearMonth}`}>
                      <td className="border border-slate-200 px-1 py-2" />
                      <td className="border border-slate-200 px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap text-emerald-800">
                        {sum > 0 ? formatRupiah(sum) : 'Rp -'}
                      </td>
                    </React.Fragment>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Filter & Export Controls */}
      <div className="no-print print-hide-on-matrix rounded-xl border border-slate-200 bg-white p-4 flex flex-col xl:flex-row xl:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end gap-3 flex-1 min-w-0">
          <div className="lg:w-[144px]">
            <label
              htmlFor="spp-report-academic-year"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Tahun Pelajaran
            </label>
            <select
              id="spp-report-academic-year"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              {availableAcademicYears.map((ay) => (
                <option key={ay} value={ay}>
                  TA {ay}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:w-[218px]">
            <label
              htmlFor="spp-report-semester-mode"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Periode Semester
            </label>
            <select
              id="spp-report-semester-mode"
              value={semesterMode}
              onChange={(e) => setSemesterMode(e.target.value as 'both' | 'ganjil' | 'genap')}
              className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="both">Setahun Penuh (Jul–Jun)</option>
              <option value="ganjil">Semester Ganjil (Jul–Des)</option>
              <option value="genap">Semester Genap (Jan–Jun)</option>
            </select>
          </div>

          {!isSiswa && (
            <div className="lg:w-[140px]">
              <label
                htmlFor="spp-report-class-filter"
                className="block text-xs font-semibold text-slate-600 mb-1"
              >
                Filter Kelas
              </label>
              <select
                id="spp-report-class-filter"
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
            <div className="lg:flex-1 lg:min-w-[155px]">
              <label
                htmlFor="spp-report-search"
                className="block text-xs font-semibold text-slate-600 mb-1"
              >
                Cari Siswa
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="spp-report-search"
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
                  Laporan Pembayaran SPP Bulanan &amp; Tunggakan
                </h3>
                <p className="text-xs text-emerald-100/90 mt-0.5">
                  {periodLabel} · Dicetak {formatTanggalIndonesia(new Date())}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-3 sm:gap-5 text-right shrink-0">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-rose-200">
                  Tunggakan Tahun Lalu
                </p>
                <p className="text-sm font-bold font-mono tabular-nums text-rose-200">
                  {formatRupiah(report.totals.totalPriorArrears)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-amber-200">
                  Kurang TA {report.academicYearShort}
                </p>
                <p className="text-sm font-bold font-mono tabular-nums text-amber-300">
                  {formatRupiah(report.totals.currentYearShortfall)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-emerald-200">
                  Terbayar TA {report.academicYearShort}
                </p>
                <p className="text-sm font-bold font-mono tabular-nums text-emerald-200">
                  {formatRupiah(report.totals.currentYearPaid)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-emerald-200">Lunas</p>
                <p className="text-sm font-bold font-mono tabular-nums text-white">
                  {report.totals.settledCount}/{report.rows.length} Siswa
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Stacked Monthly Semester Tables (matching attached layout) */}
        <div>
          {(semesterMode === 'both' || semesterMode === 'ganjil') &&
            renderSemesterTable(
              'ganjil',
              `Semester Ganjil (Juli – Desember ${startYear})`,
              report.ganjilMonths
            )}
          {(semesterMode === 'both' || semesterMode === 'genap') &&
            renderSemesterTable(
              'genap',
              `Semester Genap (Januari – Juni ${endYear})`,
              report.genapMonths
            )}
        </div>

        <div className="no-print print-hide-on-matrix px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Kolom <strong>KURANG</strong> menampilkan sisa tunggakan tahun pelajaran sebelumnya dan tahun berjalan.
            {onOpenReceipt ? ' Klik nominal bulanan untuk membuka kuitansi pembayaran.' : ''}
          </span>
          <span className="font-mono">
            Total SPP Masuk TA {report.academicYearShort}:{' '}
            <strong className="text-emerald-800">
              {formatRupiah(report.totals.currentYearPaid)}
            </strong>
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
