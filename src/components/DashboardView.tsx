import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownCircle, ArrowUpCircle, ArrowUpRight, FileText, MessageCircle, Printer } from 'lucide-react';
import type { AppDatabaseState, IncomeTransaction, Invoice, UserAccount } from '../types';
import {
  buildStudentAllArrearsSummaries,
  calculateCashSummary,
  calculateTotalArrears,
  formatRupiah,
  formatTanggalIndonesia,
  isInvoiceDueOrOverdue,
  splitOpenInvoicesByDueStatus,
} from '../utils/finance';
import { StudentArrearsWhatsAppModal } from './StudentArrearsWhatsAppModal';

interface DashboardViewProps {
  state: AppDatabaseState;
  currentUser: UserAccount;
  token: string;
  onRefresh: () => Promise<void>;
  onNavigate: (tab: string) => void;
  onQuickAction?: (action: 'pay' | 'expense') => void;
  onOpenReceipt: (tx: IncomeTransaction) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

const CHART_COLORS = ['#059669', '#0284C7', '#D97706', '#0D9488', '#64748B'];

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  currentUser,
  token,
  onRefresh,
  onNavigate,
  onQuickAction,
  onOpenReceipt,
  onNotify,
}) => {
  const [periodFilter, setPeriodFilter] = useState<'all' | '2026-12' | '2026-11'>('all');
  const [waTargetInvoice, setWaTargetInvoice] = useState<Invoice | null>(null);

  const filteredIncome = useMemo(
    () =>
      state.incomeTransactions.filter(
        (t) =>
          t.status !== 'Dibatalkan' &&
          (periodFilter === 'all' || t.txDate.startsWith(periodFilter))
      ),
    [state.incomeTransactions, periodFilter]
  );

  const filteredExpense = useMemo(
    () =>
      state.expenseTransactions.filter(
        (t) =>
          t.status !== 'Dibatalkan' &&
          (periodFilter === 'all' || t.txDate.startsWith(periodFilter))
      ),
    [state.expenseTransactions, periodFilter]
  );

  const cashSummary = useMemo(
    () =>
      calculateCashSummary(
        state.incomeTransactions,
        state.expenseTransactions,
        state.cashAdjustments
      ),
    [state.incomeTransactions, state.expenseTransactions, state.cashAdjustments]
  );

  const periodCashSummary = useMemo(
    () =>
      calculateCashSummary(filteredIncome, filteredExpense, state.cashAdjustments),
    [filteredIncome, filteredExpense, state.cashAdjustments]
  );

  // Student Dashboard
  if (currentUser.role === 'siswa') {
    const myStudent = state.students[0];
    const totalBilled = state.invoices.reduce((s, i) => s + i.totalAmount, 0);
    const totalPaid = state.invoices.reduce((s, i) => s + i.paidAmount, 0);
    const totalRemaining = calculateTotalArrears(state.invoices);
    const unpaidInvoices = state.invoices.filter((i) => i.remainingAmount > 0);
    const overallStatus = totalRemaining === 0 ? 'Lunas' : totalPaid > 0 ? 'Dibayar Sebagian' : 'Belum Lunas';

    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-emerald-700">Portal Keuangan Siswa</p>
              <h2 className="mt-1 text-2xl font-bold text-slate-900">
                {myStudent?.fullName || currentUser.displayName}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                <span>NISN {myStudent?.nisn || currentUser.username}</span>
                <span aria-hidden="true">·</span>
                <span>Kelas {myStudent?.className || '-'}</span>
                <span aria-hidden="true">·</span>
                <span>Tahun Pelajaran {myStudent?.academicYear || state.schoolProfile.activeAcademicYear}</span>
              </div>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-xs text-slate-500">Status Administrasi</p>
              <p
                className={`mt-1 text-base font-bold ${
                  overallStatus === 'Lunas' ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {overallStatus}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Tagihan</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatRupiah(totalBilled)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Sudah Dibayar</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {formatRupiah(totalPaid)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Kekurangan Pembayaran</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-700">
              {formatRupiah(totalRemaining)}
            </p>
          </div>
        </div>

        {/* Announcements */}
        {state.notifications.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-bold text-slate-900">Pengumuman & Informasi Pembayaran</h3>
            <div className="mt-3 divide-y divide-slate-100">
              {state.notifications.slice(0, 4).map((n) => (
                <div key={n.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-800">{n.title}</p>
                    <span className="text-xs text-slate-400">
                      {formatTanggalIndonesia(n.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{n.message}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Unpaid Bills */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">Tagihan Belum Lunas</h3>
              <button
                type="button"
                onClick={() => onNavigate('billing')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
              >
                Lihat Semua
              </button>
            </div>
            {unpaidInvoices.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                Alhamdulillah, seluruh tagihan Anda telah lunas.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {unpaidInvoices.map((inv) => (
                  <div key={inv.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {inv.category} · {inv.period}
                      </p>
                      <p className="text-xs text-slate-500">
                        Jatuh tempo {formatTanggalIndonesia(inv.dueDate)} · {inv.status}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold font-mono tabular-nums text-amber-700">
                        {formatRupiah(inv.remainingAmount)}
                      </p>
                      <p className="text-xs text-slate-400 font-mono tabular-nums">
                        dari {formatRupiah(inv.totalAmount)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Payments */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">Riwayat Pembayaran Terakhir</h3>
              <button
                type="button"
                onClick={() => onNavigate('income')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
              >
                Lihat Kuitansi
              </button>
            </div>
            {state.incomeTransactions.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                Belum ada riwayat pembayaran tercatat.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {state.incomeTransactions.slice(0, 5).map((tx) => (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {tx.category} · {tx.period}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatTanggalIndonesia(tx.txDate)} · {tx.receiptNumber} · {tx.paymentMethod}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-bold font-mono tabular-nums text-emerald-700">
                        {formatRupiah(tx.paidAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenReceipt(tx)}
                        aria-label={`Lihat bukti pembayaran ${tx.receiptNumber}`}
                        className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Monthly / Trend Series for Recharts
  const monthlySeries = useMemo(() => {
    const map = new Map<string, { bulan: string; pemasukan: number; pengeluaran: number }>();
    for (const tx of state.incomeTransactions) {
      if (tx.status === 'Dibatalkan') continue;
      const key = tx.txDate.slice(0, 7);
      const cur = map.get(key) || { bulan: key, pemasukan: 0, pengeluaran: 0 };
      cur.pemasukan += tx.paidAmount;
      map.set(key, cur);
    }
    for (const exp of state.expenseTransactions) {
      if (exp.status === 'Dibatalkan') continue;
      const key = exp.txDate.slice(0, 7);
      const cur = map.get(key) || { bulan: key, pemasukan: 0, pengeluaran: 0 };
      cur.pengeluaran += exp.amount;
      map.set(key, cur);
    }
    const sorted = Array.from(map.values()).sort((a, b) => a.bulan.localeCompare(b.bulan));
    let running = cashSummary.openingBalance;
    return sorted.map((item) => {
      running = running + item.pemasukan - item.pengeluaran;
      return { ...item, saldo: running };
    });
  }, [state.incomeTransactions, state.expenseTransactions, cashSummary.openingBalance]);

  const incomeByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of filteredIncome) {
      map.set(tx.category, (map.get(tx.category) || 0) + tx.paidAmount);
    }
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  }, [filteredIncome]);

  const expenseByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of filteredExpense) {
      map.set(tx.category, (map.get(tx.category) || 0) + tx.amount);
    }
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [filteredExpense]);

  const totalArrears = useMemo(() => calculateTotalArrears(state.invoices), [state.invoices]);

  // Student payment completion counts
  const activeStudents = state.students.filter((s) => s.status === 'Aktif');
  const studentsWithArrears = new Set(
    state.invoices.filter((i) => i.remainingAmount > 0).map((i) => i.studentId)
  );
  const lunasStudentCount = activeStudents.filter((s) => !studentsWithArrears.has(s.id)).length;
  const belumLunasStudentCount = activeStudents.length - lunasStudentCount;

  const isKomite = currentUser.role === 'komite';

  const { dueOrOverdue: dueArrearsInvoices, upcoming: upcomingInvoices } = useMemo(
    () => splitOpenInvoicesByDueStatus(state.invoices, state.schoolProfile.activeAcademicYear),
    [state.invoices, state.schoolProfile.activeAcademicYear]
  );

  const delinquentInvoices = useMemo(
    () => [...dueArrearsInvoices, ...upcomingInvoices],
    [dueArrearsInvoices, upcomingInvoices]
  );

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

  const openWhatsAppQuick = (inv: Invoice) => {
    const summary = allStudentArrearsMap.get(inv.studentId);
    if (!summary) {
      onNotify('error', `Seluruh tagihan atas nama ${inv.studentName} sudah lunas.`);
      return;
    }
    setWaTargetInvoice(inv);
  };

  const activeWaSummary = waTargetInvoice
    ? allStudentArrearsMap.get(waTargetInvoice.studentId) || null
    : null;

  return (
    <div className="space-y-6">
      {/* Header, Quick Actions & Period Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            {isKomite ? 'Dashboard Transparansi Komite Sekolah' : 'Dashboard Keuangan Sekolah'}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {state.schoolProfile.name} · Tahun Pelajaran {state.schoolProfile.activeAcademicYear}{' '}
            ({state.schoolProfile.activeSemester})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!isKomite && onQuickAction && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onQuickAction('pay')}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
              >
                <ArrowDownCircle className="w-4 h-4" />
                Catat Pembayaran
              </button>
              <button
                type="button"
                onClick={() => onQuickAction('expense')}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-900 hover:bg-amber-100 transition-colors"
              >
                <ArrowUpCircle className="w-4 h-4" />
                Catat Pengeluaran
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 self-start">
            {[
              { id: 'all', label: 'Semua Periode' },
              { id: '2026-12', label: 'Desember 2026' },
              { id: '2026-11', label: 'November 2026' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriodFilter(opt.id as typeof periodFilter)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  periodFilter === opt.id
                    ? 'bg-white text-emerald-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* KPI Grid */}
      {isKomite ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Saldo Kas Saat Ini</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {formatRupiah(cashSummary.endingBalance)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Pemasukan Periode</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatRupiah(periodCashSummary.totalIncome)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Pengeluaran Periode</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatRupiah(periodCashSummary.totalExpense)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Tunggakan Siswa</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-700">
              {formatRupiah(totalArrears)}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5">
            <p className="text-xs font-semibold text-emerald-800">Saldo Kas Saat Ini</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-900">
              {formatRupiah(cashSummary.endingBalance)}
            </p>
            <p className="mt-1 text-xs text-emerald-700">
              Saldo Awal {formatRupiah(cashSummary.openingBalance)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Pemasukan</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatRupiah(periodCashSummary.totalIncome)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {filteredIncome.length} transaksi masuk sah
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Pengeluaran</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatRupiah(periodCashSummary.totalExpense)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {filteredExpense.length} transaksi keluar sah
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Tunggakan Siswa</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-700">
              {formatRupiah(totalArrears)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {delinquentInvoices.length} tagihan belum lunas
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Jumlah Siswa Aktif</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {activeStudents.length}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Siswa Sudah Lunas</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {lunasStudentCount}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Siswa Belum Lunas</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-700">
              {belumLunasStudentCount}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Jumlah Transaksi Periode</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {filteredIncome.length + filteredExpense.length}
            </p>
          </div>
        </div>
      )}

      {/* Interactive Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-base font-bold text-slate-900">
            Pemasukan & Pengeluaran Bulanan
          </h3>
          <p className="text-xs text-slate-500 mb-4">Perbandingan arus kas masuk dan keluar</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="bulan" tick={{ fontSize: 12 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => `${Math.round(Number(v) / 1000000)}jt`}
                />
                <Tooltip formatter={(val) => formatRupiah(Number(val ?? 0))} />
                <Legend />
                <Bar dataKey="pemasukan" name="Pemasukan" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pengeluaran" name="Pengeluaran" fill="#D97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-base font-bold text-slate-900">Perkembangan Saldo Kas</h3>
          <p className="text-xs text-slate-500 mb-4">Saldo kumulatif pembukuan sekolah</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="bulan" tick={{ fontSize: 12 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => `${Math.round(Number(v) / 1000000)}jt`}
                />
                <Tooltip formatter={(val) => formatRupiah(Number(val ?? 0))} />
                <Area
                  type="monotone"
                  dataKey="saldo"
                  name="Saldo Kas"
                  stroke="#047857"
                  fill="#D1FAE5"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Interactive Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-base font-bold text-slate-900">Komposisi Sumber Pemasukan</h3>
          <div className="h-64 mt-2">
            {incomeByCategory.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">
                Belum ada pemasukan pada periode ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={incomeByCategory}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="46%"
                    innerRadius={44}
                    outerRadius={76}
                    paddingAngle={2}
                    isAnimationActive={false}
                  >
                    {incomeByCategory.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => formatRupiah(Number(val ?? 0))} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-base font-bold text-slate-900">Pengeluaran Berdasarkan Kategori</h3>
          <div className="h-64 mt-2">
            {expenseByCategory.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">
                Belum ada pengeluaran pada periode ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={expenseByCategory} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}rb`}
                  />
                  <YAxis type="category" dataKey="name" width={135} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val) => formatRupiah(Number(val ?? 0))} />
                  <Bar
                    dataKey="value"
                    name="Total Pengeluaran"
                    fill="#0F766E"
                    barSize={22}
                    radius={[0, 4, 4, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Operational Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-slate-900">Transaksi Terbaru</h3>
            <button
              type="button"
              onClick={() => onNavigate(isKomite ? 'reports' : 'income')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              Lihat Semua <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {state.incomeTransactions.slice(0, 5).map((tx) => (
              <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {tx.studentName || tx.category} · {tx.category}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatTanggalIndonesia(tx.txDate)} · {tx.txNumber} · {tx.paymentMethod}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-sm font-bold font-mono tabular-nums ${
                      tx.status === 'Dibatalkan' ? 'text-slate-400 line-through' : 'text-emerald-700'
                    }`}
                  >
                    {formatRupiah(tx.paidAmount)}
                  </span>
                  {!isKomite && (
                    <button
                      type="button"
                      onClick={() => onOpenReceipt(tx)}
                      aria-label={`Buka kuitansi ${tx.receiptNumber}`}
                      className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                    >
                      <FileText className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Tagihan Mendekati Jatuh Tempo & Tunggakan
              </h3>
              {upcomingInvoices.length > 0 && (
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {dueArrearsInvoices.length} jatuh tempo/menunggak · {upcomingInvoices.length}{' '}
                  jadwal bulan mendatang
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigate(isKomite ? 'reports' : 'arrears_billing')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 shrink-0"
            >
              {isKomite ? 'Lihat Laporan' : 'Kelola Penagihan'} <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {delinquentInvoices.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Tidak ada tunggakan siswa saat ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {delinquentInvoices.slice(0, 5).map((inv) => {
                const isDueNow = isInvoiceDueOrOverdue(inv, state.schoolProfile.activeAcademicYear);
                return (
                <div key={inv.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {inv.studentName} · Kelas {inv.className}
                    </p>
                    <p className="text-xs text-slate-500">
                      {inv.category} ({inv.period}) · Jatuh tempo{' '}
                      {formatTanggalIndonesia(inv.dueDate)} ·{' '}
                      <span
                        className={
                          inv.status === 'Terlambat'
                            ? 'text-red-700 font-semibold'
                            : isDueNow
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-500 font-medium'
                        }
                      >
                        {isDueNow ? inv.status : 'Belum Jatuh Tempo'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold font-mono tabular-nums text-amber-700">
                      {formatRupiah(inv.remainingAmount)}
                    </span>
                    {!isKomite && (
                      <button
                        type="button"
                        onClick={() => openWhatsAppQuick(inv)}
                        aria-label={`Kirim pengingat WhatsApp ke wali ${inv.studentName}`}
                        className="p-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <StudentArrearsWhatsAppModal
        summary={activeWaSummary}
        schoolProfile={state.schoolProfile}
        whatsappCloudConfigured={state.settings.whatsappCloudConfigured}
        token={token}
        initialMessageType="Tunggakan"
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
