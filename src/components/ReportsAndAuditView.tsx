import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CloudUpload,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AppDatabaseState, IncomeTransaction, UserAccount } from '../types';
import {
  calculateCashSummary,
  calculateTotalArrears,
  computeReportDateRange,
  formatRupiah,
  formatTanggalIndonesia,
  openExternalUrl,
  safeReadJson,
} from '../utils/finance';
import { exportFormalReportPdf, exportRowsToExcel } from '../utils/exportUtils';
import { CategoryInstallmentReport } from './CategoryInstallmentReport';
import { SppMonthlyReport } from './SppMonthlyReport';
import { UserManagementPanel } from './UserManagementPanel';
import {
  exportReportToGoogleDocs,
  exportReportToGoogleSheets,
  listDriveBackups,
  uploadBackupToGoogleDrive,
  type GoogleDriveFileItem,
} from '../lib/workspaceApi';

interface ReportsAndAuditViewProps {
  section: 'reports' | 'smart_search' | 'audit' | 'settings';
  state: AppDatabaseState;
  currentUser: UserAccount;
  token: string;
  workspaceAccessToken: string | null;
  onConnectGoogle: () => Promise<string | null>;
  onRefresh: () => Promise<void>;
  onOpenReceipt?: (tx: IncomeTransaction) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const ReportsAndAuditView: React.FC<ReportsAndAuditViewProps> = ({
  section,
  state,
  currentUser,
  token,
  workspaceAccessToken,
  onConnectGoogle,
  onRefresh,
  onOpenReceipt,
  onNotify,
}) => {
  // Report Filters
  const [reportType, setReportType] = useState<
    | 'bulanan'
    | 'semester'
    | 'tahunan'
    | 'spp'
    | 'daftar_ulang'
    | 'infaq'
    | 'donasi'
    | 'tunggakan'
    | 'per_kelas'
    | 'pengeluaran_kategori'
  >('bulanan');
  const [filterMonth, setFilterMonth] = useState('2026-12');
  const [filterSemester, setFilterSemester] = useState<'Ganjil' | 'Genap'>('Ganjil');
  const [filterYear, setFilterYear] = useState('2026');
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');

  // Workspace confirmation dialog
  const [confirmWorkspaceAction, setConfirmWorkspaceAction] = useState<{
    title: string;
    description: string;
    destructive?: boolean;
    confirmLabel?: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);

  // Smart Search (Gemini Embedding 2)
  const [smartQuery, setSmartQuery] = useState('');
  const [smartImagePreview, setSmartImagePreview] = useState('');
  const [smartImageMime, setSmartImageMime] = useState('');
  const [smartResults, setSmartResults] = useState<
    Array<{
      id: string;
      type: string;
      title: string;
      subtitle: string;
      amount?: number;
      similarity: number;
    }>
  >([]);
  const [searchingSmart, setSearchingSmart] = useState(false);

  // Settings & Accounts
  const [settingsForm, setSettingsForm] = useState(state.settings);
  const [savingDemoMode, setSavingDemoMode] = useState(false);
  const [driveFiles, setDriveFiles] = useState<GoogleDriveFileItem[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');

  const isAdmin = currentUser.role === 'administrator';

  useEffect(() => {
    setSettingsForm(state.settings);
  }, [state.settings]);

  useEffect(() => {
    if (!confirmWorkspaceAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !workspaceBusy) {
        setConfirmWorkspaceAction(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmWorkspaceAction, workspaceBusy]);

  // Report Computations
  const reportData = useMemo(() => {
    const range = computeReportDateRange({
      reportType,
      filterMonth,
      filterSemester,
      filterYear,
      dateStart,
      dateEnd,
    });

    const incomes = state.incomeTransactions.filter(
      (t) => t.status !== 'Dibatalkan' && range.matchesDate(t.txDate)
    );
    const expenses = state.expenseTransactions.filter(
      (t) => t.status !== 'Dibatalkan' && range.matchesDate(t.txDate)
    );

    let openingOverride: number | undefined;
    let periodAdjustments = state.cashAdjustments;
    if (range.startBound) {
      const priorSummary = calculateCashSummary(
        state.incomeTransactions.filter(
          (t) => t.status !== 'Dibatalkan' && t.txDate < range.startBound
        ),
        state.expenseTransactions.filter(
          (t) => t.status !== 'Dibatalkan' && t.txDate < range.startBound
        ),
        state.cashAdjustments.filter(
          (a) => a.type === 'Saldo Awal' || a.adjDate < range.startBound
        )
      );
      openingOverride = priorSummary.endingBalance;
      periodAdjustments = state.cashAdjustments.filter(
        (a) =>
          a.type !== 'Saldo Awal' &&
          a.adjDate >= range.startBound &&
          (!range.endBound || a.adjDate <= range.endBound)
      );
    }

    const cashSummary = calculateCashSummary(
      incomes,
      expenses,
      periodAdjustments,
      openingOverride
    );

    if (reportType === 'tunggakan') {
      const unpaid = state.invoices.filter((i) => i.remainingAmount > 0);
      return {
        title: 'Laporan Tunggakan Siswa',
        periodLabel: `Tahun Pelajaran ${state.schoolProfile.activeAcademicYear}`,
        columns: ['No. Tagihan', 'Siswa', 'Kelas', 'Jenis', 'Periode', 'Sisa Tagihan'],
        rows: unpaid.map((i) => [
          i.invoiceNumber,
          i.studentName,
          i.className,
          i.category,
          i.period,
          formatRupiah(i.remainingAmount),
        ]),
        rawRows: unpaid.map((i) => [
          i.invoiceNumber,
          i.studentName,
          i.className,
          i.category,
          i.period,
          i.remainingAmount,
        ]),
        summary: cashSummary,
        totalHighlight: calculateTotalArrears(unpaid),
      };
    }

    if (reportType === 'per_kelas') {
      const map = new Map<string, { total: number; paid: number; remaining: number }>();
      for (const inv of state.invoices) {
        const cur = map.get(inv.className) || { total: 0, paid: 0, remaining: 0 };
        cur.total += inv.totalAmount;
        cur.paid += inv.paidAmount;
        cur.remaining += inv.remainingAmount;
        map.set(inv.className, cur);
      }
      const entries = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      return {
        title: 'Rekap Pembayaran & Tunggakan Per Kelas',
        periodLabel: `Tahun Pelajaran ${state.schoolProfile.activeAcademicYear}`,
        columns: ['Kelas', 'Total Tagihan', 'Sudah Dibayar', 'Tunggakan'],
        rows: entries.map(([cls, v]) => [
          `Kelas ${cls}`,
          formatRupiah(v.total),
          formatRupiah(v.paid),
          formatRupiah(v.remaining),
        ]),
        rawRows: entries.map(([cls, v]) => [`Kelas ${cls}`, v.total, v.paid, v.remaining]),
        summary: cashSummary,
      };
    }

    if (reportType === 'pengeluaran_kategori') {
      const map = new Map<string, number>();
      for (const e of expenses) {
        map.set(e.category, (map.get(e.category) || 0) + e.amount);
      }
      const entries = Array.from(map.entries());
      return {
        title: 'Laporan Pengeluaran Per Kategori',
        periodLabel: dateStart && dateEnd ? `${dateStart} s.d. ${dateEnd}` : `Tahun ${filterYear}`,
        columns: ['Kategori Pengeluaran', 'Total Pengeluaran'],
        rows: entries.map(([cat, amt]) => [cat, formatRupiah(amt)]),
        rawRows: entries.map(([cat, amt]) => [cat, amt]),
        summary: cashSummary,
      };
    }

    const catMap: Record<string, string> = {
      spp: 'SPP',
      daftar_ulang: 'Daftar Ulang',
      infaq: 'Infaq',
      donasi: 'Donasi',
    };
    const filteredBySpecialCat = catMap[reportType]
      ? incomes.filter((i) => i.category === catMap[reportType])
      : incomes;

    const combinedRows = [
      ...filteredBySpecialCat.map((i) => ({
        date: i.txDate,
        code: i.txNumber,
        kind: 'Pemasukan',
        desc: `${i.category} (${i.period}) - ${i.studentName || 'Umum'}`,
        inAmt: i.paidAmount,
        outAmt: 0,
      })),
      ...(catMap[reportType]
        ? []
        : expenses.map((e) => ({
            date: e.txDate,
            code: e.txNumber,
            kind: 'Pengeluaran',
            desc: `${e.category} - ${e.description}`,
            inAmt: 0,
            outAmt: e.amount,
          }))),
    ].sort((a, b) => a.date.localeCompare(b.date));

    return {
      title:
        reportType === 'bulanan'
          ? 'Laporan Keuangan Bulanan'
          : reportType === 'semester'
          ? `Laporan Keuangan Semester ${filterSemester}`
          : reportType === 'tahunan'
          ? `Laporan Keuangan Tahunan ${filterYear}`
          : `Laporan Khusus ${catMap[reportType] || ''}`,
      periodLabel:
        reportType === 'bulanan'
          ? filterMonth
          : reportType === 'semester'
          ? `Semester ${filterSemester} Tahun ${range.safeYear}`
          : `Tahun ${range.safeYear}`,
      columns: ['Tanggal', 'No. Transaksi', 'Jenis', 'Uraian', 'Pemasukan', 'Pengeluaran'],
      rows: combinedRows.map((r) => [
        formatTanggalIndonesia(r.date),
        r.code,
        r.kind,
        r.desc,
        r.inAmt > 0 ? formatRupiah(r.inAmt) : '-',
        r.outAmt > 0 ? formatRupiah(r.outAmt) : '-',
      ]),
      rawRows: combinedRows.map((r) => [
        r.date,
        r.code,
        r.kind,
        r.desc,
        r.inAmt,
        r.outAmt,
      ]),
      summary: cashSummary,
    };
  }, [
    reportType,
    filterMonth,
    filterSemester,
    filterYear,
    dateStart,
    dateEnd,
    state.incomeTransactions,
    state.expenseTransactions,
    state.cashAdjustments,
    state.invoices,
    state.schoolProfile.activeAcademicYear,
  ]);

  const auditDownload = async (label: string) => {
    await fetch('/api/admin/audit-download', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ reportName: label }),
    }).catch(() => {});
  };

  const handleDownloadPdf = async () => {
    exportFormalReportPdf({
      school: state.schoolProfile,
      title: reportData.title,
      periodLabel: reportData.periodLabel,
      columns: reportData.columns,
      rows: reportData.rows,
      summary: reportData.summary,
      fileName: `${reportData.title.replace(/\s+/g, '_')}.pdf`,
    });
    await auditDownload(`${reportData.title} (PDF)`);
    onNotify('success', 'Laporan PDF A4 berhasil diunduh.');
  };

  const handleDownloadExcel = async () => {
    exportRowsToExcel(
      reportData.title,
      reportData.columns,
      reportData.rawRows,
      `${reportData.title.replace(/\s+/g, '_')}.xlsx`
    );
    await auditDownload(`${reportData.title} (Excel)`);
    onNotify('success', 'Laporan Excel (.xlsx) berhasil diunduh.');
  };

  const handleExportGoogleSheets = () => {
    setConfirmWorkspaceAction({
      title: 'Ekspor Laporan ke Google Sheets?',
      description: `Aplikasi akan membuat berkas Google Spreadsheet baru berjudul "${reportData.title} - ${reportData.periodLabel}" di akun Google Anda dengan ${reportData.rows.length} baris data.`,
      onConfirm: async () => {
        let accessToken = workspaceAccessToken;
        if (!accessToken) accessToken = await onConnectGoogle();
        if (!accessToken) return;
        const created = await exportReportToGoogleSheets(
          accessToken,
          `${reportData.title} (${reportData.periodLabel}) - SIAK AL IKHLASH`,
          reportData.columns,
          reportData.rawRows
        );
        await auditDownload(`${reportData.title} (Google Sheets)`);
        onNotify('success', 'Laporan berhasil diekspor ke Google Sheets.');
        openExternalUrl(created.spreadsheetUrl);
      },
    });
  };

  const handleExportGoogleDocs = () => {
    setConfirmWorkspaceAction({
      title: 'Buat Dokumen Laporan di Google Docs?',
      description: `Aplikasi akan membuat dokumen Google Docs formal berisi ringkasan saldo dan rincian ${reportData.title} di akun Google Anda.`,
      onConfirm: async () => {
        let accessToken = workspaceAccessToken;
        if (!accessToken) accessToken = await onConnectGoogle();
        if (!accessToken) return;
        const textBody = [
          state.schoolProfile.name.toUpperCase(),
          `NPSN: ${state.schoolProfile.npsn} | ${state.schoolProfile.address}, ${state.schoolProfile.city}`,
          '====================================================',
          reportData.title.toUpperCase(),
          `Periode: ${reportData.periodLabel}`,
          `Tanggal Cetak: ${formatTanggalIndonesia(new Date())}`,
          '',
          'RINGKASAN KAS:',
          `- Saldo Awal: ${formatRupiah(reportData.summary.openingBalance)}`,
          `- Total Pemasukan: ${formatRupiah(reportData.summary.totalIncome)}`,
          `- Total Pengeluaran: ${formatRupiah(reportData.summary.totalExpense)}`,
          `- Penyesuaian Bersih: ${formatRupiah(reportData.summary.netAdjustment)}`,
          `- Saldo Akhir: ${formatRupiah(reportData.summary.endingBalance)}`,
          '',
          'RINCIAN DATA:',
          ...reportData.rows.map((r) => r.join(' | ')),
          '',
          `Mengetahui Kepala Sekolah: ${state.schoolProfile.principalName}`,
          `Bendahara Sekolah: ${state.schoolProfile.treasurerName}`,
        ].join('\n');

        const created = await exportReportToGoogleDocs(
          accessToken,
          `${reportData.title} (${reportData.periodLabel}) - SIAK AL IKHLASH`,
          textBody
        );
        await auditDownload(`${reportData.title} (Google Docs)`);
        onNotify('success', 'Dokumen resmi berhasil dibuat di Google Docs.');
        openExternalUrl(created.documentUrl);
      },
    });
  };

  const handleClearFinancialReports = () => {
    setConfirmWorkspaceAction({
      title: 'Bersihkan Seluruh Data Laporan Keuangan?',
      description: `Tindakan khusus Administrator ini akan menghapus permanen seluruh data transaksi pada Laporan Keuangan (${state.invoices.length} tagihan, ${state.incomeTransactions.length} pemasukan, ${state.expenseTransactions.length} pengeluaran, dan ${state.cashAdjustments.length} penyesuaian kas). Data Siswa, Pegawai, dan Akun tetap aman.`,
      destructive: true,
      confirmLabel: 'Ya, Bersihkan Laporan Keuangan',
      onConfirm: async () => {
        const res = await fetch('/api/admin/clear-data', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ scope: 'reports' }),
        });
        const data = await safeReadJson<{ ok?: boolean; error?: string }>(res);
        if (!res.ok) {
          throw new Error(data.error || 'Gagal membersihkan data laporan keuangan.');
        }
        await onRefresh();
        onNotify('success', 'Seluruh data laporan keuangan berhasil dibersihkan.');
      },
    });
  };

  const handleSmartSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchingSmart(true);
    try {
      const base64Only = smartImagePreview.includes(',')
        ? smartImagePreview.split(',')[1]
        : undefined;
      const res = await fetch('/api/gemini/smart-search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          queryText: smartQuery,
          imageBase64: base64Only,
          imageMimeType: smartImageMime || undefined,
        }),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Pencarian semantik gagal.');
      setSmartResults(data.results || []);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menjalankan pencarian.');
    } finally {
      setSearchingSmart(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(settingsForm),
      });
      const data = await safeReadJson<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan pengaturan.');
      await onRefresh();
      onNotify('success', 'Pengaturan sistem berhasil disimpan.');
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    }
  };

  const handleToggleDemoMode = async () => {
    const nextDemoMode = !state.settings.demoMode;
    setSavingDemoMode(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ demoMode: nextDemoMode }),
      });
      const data = await safeReadJson<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah mode demo.');
      setSettingsForm((prev) => ({ ...prev, demoMode: nextDemoMode }));
      await onRefresh();
      onNotify(
        'success',
        nextDemoMode
          ? 'Mode Demo diaktifkan — tombol akun demo tampil kembali di halaman login.'
          : 'Mode Demo dinonaktifkan — tombol akun demo kini disembunyikan dari halaman login.'
      );
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengubah mode demo.');
    } finally {
      setSavingDemoMode(false);
    }
  };

  const handleDownloadJsonBackup = async () => {
    try {
      const res = await fetch('/api/admin/backup', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mengunduh cadangan database JSON.');
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Backup_SIAK_Al_Ikhlash_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('success', 'Cadangan database JSON berhasil diunduh.');
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengunduh cadangan JSON.');
    }
  };

  const handleUploadDriveBackup = () => {
    setConfirmWorkspaceAction({
      title: 'Unggah Backup Database ke Google Drive?',
      description:
        'Sistem akan menyimpan salinan cadangan penuh database SIAK AL IKHLASH berformat JSON ke akun Google Drive Anda.',
      onConfirm: async () => {
        let accessToken = workspaceAccessToken;
        if (!accessToken) accessToken = await onConnectGoogle();
        if (!accessToken) return;
        const backupRes = await fetch('/api/admin/backup', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!backupRes.ok) {
          const errData = await backupRes.json().catch(() => ({}));
          throw new Error(
            (errData as { error?: string }).error || 'Gagal mengambil data cadangan dari server.'
          );
        }
        const backupJson = await backupRes.text();
        const fileName = `SIAK_Al_Ikhlash_Backup_${new Date().toISOString().slice(0, 10)}.json`;
        await uploadBackupToGoogleDrive(accessToken, fileName, backupJson);
        const files = await listDriveBackups(accessToken);
        setDriveFiles(files);
        onNotify('success', 'Cadangan database berhasil diunggah ke Google Drive.');
      },
    });
  };

  const handleLoadDriveFiles = async () => {
    setLoadingDrive(true);
    try {
      let accessToken = workspaceAccessToken;
      if (!accessToken) accessToken = await onConnectGoogle();
      if (!accessToken) return;
      const files = await listDriveBackups(accessToken);
      setDriveFiles(files);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membaca Google Drive.');
    } finally {
      setLoadingDrive(false);
    }
  };

  const confirmModal = confirmWorkspaceAction && (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !workspaceBusy) {
          setConfirmWorkspaceAction(null);
        }
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900">{confirmWorkspaceAction.title}</h3>
          <button
            type="button"
            disabled={workspaceBusy}
            aria-label="Tutup konfirmasi"
            onClick={() => setConfirmWorkspaceAction(null)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0 disabled:opacity-50"
          >
            <X className="w-3.5 h-3.5" />
            <span>Tutup</span>
          </button>
        </div>
        <p className="mt-2 text-sm text-slate-600">{confirmWorkspaceAction.description}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={workspaceBusy}
            onClick={() => setConfirmWorkspaceAction(null)}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={workspaceBusy}
            onClick={async () => {
              setWorkspaceBusy(true);
              try {
                await confirmWorkspaceAction.onConfirm();
                setConfirmWorkspaceAction(null);
              } catch (err: unknown) {
                onNotify('error', err instanceof Error ? err.message : 'Operasi gagal.');
              } finally {
                setWorkspaceBusy(false);
              }
            }}
            className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 ${
              confirmWorkspaceAction.destructive
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-emerald-700 hover:bg-emerald-800'
            }`}
          >
            {workspaceBusy
              ? 'Memproses...'
              : confirmWorkspaceAction.confirmLabel || 'Ya, Lanjutkan'}
          </button>
        </div>
      </div>
    </div>
  );

  // SECTION: REPORTS
  if (section === 'reports') {
    const isMatrixCategoryReport = reportType === 'daftar_ulang' || reportType === 'spp';
    return (
      <div className="space-y-6">
        <div className="no-print print-hide-on-matrix flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Pusat Laporan Keuangan</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Laporan bulanan, semester, tahunan, serta matriks angsuran Daftar Ulang & SPP siap
              cetak dan unduh.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isMatrixCategoryReport && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Unduh PDF A4
                </button>
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={handleExportGoogleSheets}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Ekspor Google Sheets
                </button>
                <button
                  type="button"
                  onClick={handleExportGoogleDocs}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5 text-emerald-700" />
                  Buat Google Docs
                </button>
              </>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={handleClearFinancialReports}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Bersihkan Laporan Keuangan
              </button>
            )}
          </div>
        </div>

        {/* Quick Report Type Selector + Standard Period Filters */}
        <div className="no-print print-hide-on-matrix rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-slate-100 border border-slate-200">
              {[
                { id: 'bulanan' as const, label: 'Keuangan Bulanan' },
                { id: 'daftar_ulang' as const, label: 'Laporan Daftar Ulang' },
                { id: 'spp' as const, label: 'Laporan SPP' },
                { id: 'tunggakan' as const, label: 'Tunggakan Siswa' },
              ].map((quick) => (
                <button
                  key={quick.id}
                  type="button"
                  onClick={() => setReportType(quick.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    reportType === quick.id
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {quick.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="report-type-select" className="text-xs font-semibold text-slate-600">
                Jenis Laporan:
              </label>
              <select
                id="report-type-select"
                value={reportType}
                onChange={(e) => setReportType(e.target.value as typeof reportType)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs sm:text-sm font-medium"
              >
                <option value="bulanan">Laporan Bulanan</option>
                <option value="semester">Laporan Semester</option>
                <option value="tahunan">Laporan Tahunan</option>
                <option value="daftar_ulang">Laporan Daftar Ulang (Matriks Angsuran)</option>
                <option value="spp">Laporan SPP (Bulanan & Tunggakan)</option>
                <option value="infaq">Laporan Infaq</option>
                <option value="donasi">Laporan Donasi</option>
                <option value="per_kelas">Pembayaran Per Kelas</option>
                <option value="tunggakan">Tunggakan Siswa</option>
                <option value="pengeluaran_kategori">Pengeluaran Per Kategori</option>
              </select>
            </div>
          </div>

          {!isMatrixCategoryReport && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              {reportType === 'bulanan' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Bulan</label>
                  <input
                    type="month"
                    value={filterMonth}
                    onChange={(e) => setFilterMonth(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              )}
              {reportType === 'semester' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Semester</label>
                  <select
                    value={filterSemester}
                    onChange={(e) => setFilterSemester(e.target.value as 'Ganjil' | 'Genap')}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="Ganjil">Semester Ganjil</option>
                    <option value="Genap">Semester Genap</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tahun</label>
                <input
                  type="text"
                  value={filterYear}
                  onChange={(e) => setFilterYear(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tanggal Mulai</label>
                <input
                  type="date"
                  value={dateStart}
                  onChange={(e) => setDateStart(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tanggal Akhir</label>
                <input
                  type="date"
                  value={dateEnd}
                  onChange={(e) => setDateEnd(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>
          )}
        </div>

        {reportType === 'daftar_ulang' ? (
          <CategoryInstallmentReport
            state={state}
            category="Daftar Ulang"
            userRole={currentUser.role}
            onOpenReceipt={onOpenReceipt}
            onAuditExport={auditDownload}
            onNotify={onNotify}
          />
        ) : reportType === 'spp' ? (
          <SppMonthlyReport
            state={state}
            userRole={currentUser.role}
            onOpenReceipt={onOpenReceipt}
            onAuditExport={auditDownload}
            onNotify={onNotify}
          />
        ) : (
          <>
            {/* Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Saldo Awal</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
                  {formatRupiah(reportData.summary.openingBalance)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Total Pemasukan</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-emerald-700">
                  {formatRupiah(reportData.summary.totalIncome)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Total Pengeluaran</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-amber-700">
                  {formatRupiah(reportData.summary.totalExpense)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Penyesuaian Bersih</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-800">
                  {formatRupiah(reportData.summary.netAdjustment)}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 col-span-2 lg:col-span-1">
                <p className="text-xs font-semibold text-emerald-800">Saldo Akhir</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-emerald-900">
                  {formatRupiah(reportData.summary.endingBalance)}
                </p>
              </div>
            </div>

            {/* Report Table */}
            <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    {reportData.columns.map((col) => (
                      <th key={col} className="py-3 px-4">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {reportData.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={reportData.columns.length}
                        className="py-10 text-center text-slate-500"
                      >
                        Tidak ada data transaksi pada periode laporan ini.
                      </td>
                    </tr>
                  ) : (
                    reportData.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/70">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="py-3 px-4 text-slate-800 font-mono text-xs">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
        {confirmModal}
      </div>
    );
  }

  // SECTION: SMART SEARCH & MATCH (Gemini Embedding 2)
  if (section === 'smart_search') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            Pencarian Cerdas & Pencocokan Semantik
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Temukan siswa, tagihan, kuitansi, atau pengeluaran dengan deskripsi bahasa alami maupun
            foto nota transaksi menggunakan pencocokan kemiripan vektor.
          </p>
        </div>

        <form
          onSubmit={handleSmartSearch}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={smartQuery}
                onChange={(e) => setSmartQuery(e.target.value)}
                placeholder="Contoh: pembayaran cicilan daftar ulang kelas 2A atau belanja listrik..."
                className="w-full h-11 rounded-lg border border-slate-300 pl-10 pr-4 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searchingSmart}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 h-11 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              {searchingSmart ? 'Mencocokkan...' : 'Cari & Cocokkan'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <label className="inline-flex items-center gap-2 cursor-pointer rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50">
              <Upload className="w-3.5 h-3.5 text-emerald-700" />
              <span>Cocokkan Foto Nota / Bukti Transfer (Multimodal)</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (f.size > 3 * 1024 * 1024) {
                    onNotify('error', 'Ukuran foto nota maksimal 3 MB.');
                    e.target.value = '';
                    return;
                  }
                  setSmartImageMime(f.type || 'image/jpeg');
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') setSmartImagePreview(reader.result);
                  };
                  reader.readAsDataURL(f);
                }}
              />
            </label>
            {smartImagePreview && (
              <div className="flex items-center gap-2">
                <img
                  src={smartImagePreview}
                  alt="Preview nota"
                  className="h-10 w-10 rounded object-cover border border-slate-200"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSmartImagePreview('');
                    setSmartImageMime('');
                  }}
                  className="text-red-600 hover:underline"
                >
                  Hapus Gambar
                </button>
              </div>
            )}
          </div>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {smartResults.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              Masukkan kata kunci atau unggah foto nota untuk melihat kecocokan terbaik.
            </p>
          ) : (
            smartResults.map((item) => (
              <div key={`${item.type}-${item.id}`} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-emerald-700">{item.type}</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{item.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{item.subtitle}</p>
                </div>
                <div className="text-right shrink-0">
                  {item.amount !== undefined && (
                    <p className="text-sm font-bold font-mono text-slate-900">
                      {formatRupiah(item.amount)}
                    </p>
                  )}
                  <p className="text-xs font-mono text-slate-500">
                    Skor Kemiripan: {(item.similarity * 100).toFixed(1)}%
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // SECTION: AUDIT LOGS (Administrator Only)
  if (section === 'audit') {
    if (!isAdmin) {
      return (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
          <h2 className="text-base font-bold text-red-900">Akses Audit Log Terbatas</h2>
          <p className="mt-1">
            Halaman Riwayat &amp; Audit Log hanya dapat diakses oleh Administrator Sekolah.
          </p>
        </div>
      );
    }

    const q = auditSearch.trim().toLowerCase();
    const logs = state.auditLogs.filter(
      (a) =>
        !q ||
        a.actorName.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q)
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Riwayat & Audit Log</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Catatan permanen seluruh aktivitas keuangan, perubahan data, login, dan unduhan laporan.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter aktivitas atau petugas..."
              className="w-full h-10 rounded-lg border border-slate-300 pl-9 pr-3 text-sm"
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Waktu</th>
                <th className="py-3 px-4">Pengguna & Peran</th>
                <th className="py-3 px-4">Aktivitas</th>
                <th className="py-3 px-4">Rincian Perubahan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                    {formatTanggalIndonesia(log.createdAt)} ·{' '}
                    {new Date(log.createdAt).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{log.actorName}</div>
                    <div className="text-slate-500 capitalize">{log.actorRole}</div>
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-emerald-800">
                    {log.action}
                  </td>
                  <td className="py-3 px-4 text-slate-700">
                    <div>{log.summary}</div>
                    {(log.beforeValue || log.afterValue) && (
                      <div className="text-slate-400 mt-0.5">
                        {log.beforeValue ? `Sebelum: ${log.beforeValue}` : ''}{' '}
                        {log.afterValue ? `→ Sesudah: ${log.afterValue}` : ''}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // SECTION: SYSTEM SETTINGS, ACCOUNTS, BACKUP & GOOGLE DRIVE
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
          Pengaturan Sistem, Backup & Panduan Awal
        </h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Konfigurasi kategori transaksi, penomoran otomatis, template WhatsApp, manajemen akun,
          cadangan Google Drive, dan panduan penggunaan.
        </p>
      </div>

      {/* Initial Setup Guide */}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5">
        <h3 className="text-base font-bold text-emerald-950">
          Panduan Konfigurasi Awal Sekolah (Operasional Nyata)
        </h3>
        <ol className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-emerald-900 list-decimal list-inside">
          <li>Perbarui Identitas Sekolah, Kepala Sekolah, Bendahara & Kop Surat pada Buku Induk.</li>
          <li>Atur Tahun Pelajaran aktif dan Semester pada menu Buku Induk / Pengaturan.</li>
          <li>Buat akun Administrator dan Bendahara dengan password baru yang kuat.</li>
          <li>Input atau impor data Siswa melalui Excel / Google Contacts (akun siswa dibuat otomatis).</li>
          <li>Catat Saldo Awal Kas pada menu Penyesuaian Kas sebelum transaksi harian dimulai.</li>
          <li>Terbitkan tagihan SPP/Daftar Ulang secara massal dan mulai pencatatan kas.</li>
        </ol>
      </div>

      {/* Login Demo Mode Control (Admin Only) */}
      {isAdmin && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {state.settings.demoMode ? (
                <Eye className="w-5 h-5 text-amber-600" />
              ) : (
                <EyeOff className="w-5 h-5 text-emerald-700" />
              )}
              <h3 className="text-base font-bold text-slate-900">
                Mode Demo Halaman Login
              </h3>
            </div>
            <p className="text-xs text-slate-600">
              {state.settings.demoMode
                ? 'Saat ini tombol contoh (Demo Admin, Bendahara, Siswa, Komite) sedang TAMPIL di halaman login. Nonaktifkan saat sistem siap dipakai resmi oleh sekolah.'
                : 'Saat ini Mode Demo sedang NONAKTIF. Tombol login demo disembunyikan sehingga hanya akun resmi yang dapat masuk.'}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`text-xs font-semibold ${
                state.settings.demoMode ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              Status: {state.settings.demoMode ? 'Tampil (Demo)' : 'Disembunyikan (Resmi)'}
            </span>
            <button
              type="button"
              disabled={savingDemoMode}
              onClick={handleToggleDemoMode}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60 ${
                state.settings.demoMode
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-emerald-700 hover:bg-emerald-800'
              }`}
            >
              {state.settings.demoMode ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  {savingDemoMode ? 'Menyimpan...' : 'Hilangkan Tombol Demo'}
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  {savingDemoMode ? 'Menyimpan...' : 'Tampilkan Tombol Demo'}
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Backup & Restore + Google Drive (Admin Only) */}
      {isAdmin ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <DatabaseBackup className="w-5 h-5 text-emerald-700" />
              <h3 className="text-base font-bold text-slate-900">Backup & Pemulihan Database</h3>
            </div>
            <p className="text-xs text-slate-600">
              Unduh salinan cadangan penuh database ke komputer lokal atau pulihkan data dari berkas
              JSON cadangan resmi.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleDownloadJsonBackup}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Backup JSON
              </button>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Pulihkan dari JSON
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const text = await f.text();
                      const parsed = JSON.parse(text);
                      const res = await fetch('/api/admin/restore', {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          Authorization: `Bearer ${token}`,
                        },
                        body: JSON.stringify(parsed),
                      });
                      if (!res.ok) throw new Error('Berkas backup tidak valid.');
                      await onRefresh();
                      onNotify('success', 'Database berhasil dipulihkan dari berkas cadangan.');
                    } catch (err: unknown) {
                      onNotify('error', err instanceof Error ? err.message : 'Gagal restore.');
                    }
                  }}
                />
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <CloudUpload className="w-5 h-5 text-emerald-700" />
              <h3 className="text-base font-bold text-slate-900">Arsip & Backup Google Drive</h3>
            </div>
            <p className="text-xs text-slate-600">
              Simpan salinan cadangan database dan pantau arsip dokumen SIAK AL IKHLASH di Google
              Drive Anda.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleUploadDriveBackup}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                Backup ke Google Drive
              </button>
              <button
                type="button"
                onClick={handleLoadDriveFiles}
                disabled={loadingDrive}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                {loadingDrive ? 'Memuat...' : 'Lihat Berkas Drive'}
              </button>
            </div>
            {driveFiles.length > 0 && (
              <div className="divide-y divide-slate-100 max-h-36 overflow-y-auto pt-2 border-t border-slate-100">
                {driveFiles.map((f) => (
                  <div key={f.id} className="py-1.5 flex items-center justify-between text-xs">
                    <span className="text-slate-800 truncate">{f.name}</span>
                    {f.webViewLink && (
                      <a
                        href={f.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-emerald-700 font-semibold hover:underline shrink-0 ml-2"
                      >
                        Buka
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">
            Pengaturan Sistem & Pencadangan Database
          </h3>
          <p className="text-xs text-slate-600 mt-1">
            Konfigurasi kategori, penomoran kuitansi, manajemen akun, serta pencadangan &amp;
            pemulihan penuh database hanya dapat diakses oleh Administrator Sekolah.
          </p>
        </div>
      )}

      {/* System Settings Form */}
      {isAdmin && (
        <form onSubmit={handleSaveSettings} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h3 className="text-base font-bold text-slate-900">
            Pengaturan Kategori, Penomoran & Template WhatsApp
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kategori Pendapatan (pisahkan dengan koma)
              </label>
              <input
                type="text"
                value={settingsForm.incomeCategories.join(', ')}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    incomeCategories: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kategori Pengeluaran (pisahkan dengan koma)
              </label>
              <input
                type="text"
                value={settingsForm.expenseCategories.join(', ')}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    expenseCategories: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Prefix Masuk</label>
              <input
                type="text"
                value={settingsForm.txPrefixIncome}
                onChange={(e) => setSettingsForm({ ...settingsForm, txPrefixIncome: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Prefix Keluar</label>
              <input
                type="text"
                value={settingsForm.txPrefixExpense}
                onChange={(e) => setSettingsForm({ ...settingsForm, txPrefixExpense: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Prefix Tagihan</label>
              <input
                type="text"
                value={settingsForm.txPrefixInvoice}
                onChange={(e) => setSettingsForm({ ...settingsForm, txPrefixInvoice: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Prefix Koreksi</label>
              <input
                type="text"
                value={settingsForm.txPrefixAdjustment}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, txPrefixAdjustment: e.target.value })
                }
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Template Pesan Penagihan WhatsApp
            </label>
            <textarea
              rows={5}
              value={settingsForm.whatsappTemplateBilling}
              onChange={(e) =>
                setSettingsForm({ ...settingsForm, whatsappTemplateBilling: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 p-3 text-xs"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Simpan Pengaturan Sistem
            </button>
          </div>
        </form>
      )}

      {/* Account Management (Admin Only) */}
      {isAdmin && (
        <UserManagementPanel
          users={state.users}
          students={state.students}
          currentUser={currentUser}
          token={token}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}
      {confirmModal}
    </div>
  );
};
