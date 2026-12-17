import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText, MessageCircle, Printer, Receipt, Usb, X } from 'lucide-react';
import type {
  IncomeTransaction,
  SchoolProfile,
  Student,
  SystemSettings,
  UserRole,
} from '../types';
import {
  buildWhatsAppClickToChatUrl,
  formatRupiah,
  formatTanggalIndonesia,
  openExternalUrl,
  renderWhatsAppTemplate,
} from '../utils/finance';
import { exportReceiptPdf, exportThermal58mmReceiptPdf } from '../utils/exportUtils';
import {
  buildThermal58mmReceiptData,
  isWebSerialSupported,
  printReceiptViaWebSerial,
  triggerReceiptPrint,
  type ReceiptPrintMode,
} from '../utils/thermalPrint';

const RECEIPT_MODE_STORAGE_KEY = 'siak_receipt_print_mode';

function loadSavedReceiptMode(): ReceiptPrintMode {
  try {
    const saved = window.localStorage.getItem(RECEIPT_MODE_STORAGE_KEY);
    return saved === 'thermal_58mm' ? 'thermal_58mm' : 'standard';
  } catch {
    return 'standard';
  }
}

interface ReceiptModalProps {
  transaction: IncomeTransaction | null;
  allIncomeTransactions?: IncomeTransaction[];
  schoolProfile: SchoolProfile;
  settings: SystemSettings;
  students: Student[];
  userRole: UserRole;
  token: string;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  transaction,
  allIncomeTransactions,
  schoolProfile,
  settings,
  students,
  userRole,
  token,
  onClose,
  onRefresh,
  onNotify,
}) => {
  const [sendingWa, setSendingWa] = useState(false);
  const [printingUsb, setPrintingUsb] = useState(false);
  const [printMode, setPrintMode] = useState<ReceiptPrintMode>(loadSavedReceiptMode);

  useEffect(() => {
    if (!transaction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [transaction, onClose]);

  const groupedTransactions = useMemo(() => {
    if (!transaction) return [];
    if (
      !allIncomeTransactions ||
      allIncomeTransactions.length <= 1 ||
      transaction.status === 'Dibatalkan'
    ) {
      return [transaction];
    }
    const sameReceipt = allIncomeTransactions.filter(
      (item) =>
        item.receiptNumber === transaction.receiptNumber && item.status !== 'Dibatalkan'
    );
    if (sameReceipt.length <= 1) return [transaction];
    return [...sameReceipt].sort((a, b) => a.txNumber.localeCompare(b.txNumber));
  }, [transaction, allIncomeTransactions]);

  const thermalData = useMemo(() => {
    if (!transaction) return null;
    return buildThermal58mmReceiptData(transaction, schoolProfile, groupedTransactions);
  }, [transaction, schoolProfile, groupedTransactions]);

  if (!transaction || !thermalData) return null;

  const isBatchReceipt = groupedTransactions.length > 1;
  const totalPaidAmount = groupedTransactions.reduce((sum, item) => sum + item.paidAmount, 0);
  const totalRemainingAfter = groupedTransactions.reduce(
    (sum, item) => sum + item.remainingAfter,
    0
  );
  const combinedStatus = isBatchReceipt
    ? groupedTransactions.every((item) => item.status === 'Lunas')
      ? 'Lunas'
      : 'Sebagian / Gabungan'
    : transaction.status;
  const combinedItemSummary = isBatchReceipt
    ? `${groupedTransactions.length} item (${groupedTransactions
        .map((item) => `${item.category} ${item.period}`)
        .join(', ')})`
    : `${transaction.category} (${transaction.period})`;

  const matchedStudent = transaction.studentId
    ? students.find((s) => s.id === transaction.studentId)
    : undefined;

  const isStaff = userRole === 'administrator' || userRole === 'bendahara';
  const webSerialAvailable = isWebSerialSupported();

  const handleChangeMode = (mode: ReceiptPrintMode) => {
    setPrintMode(mode);
    try {
      window.localStorage.setItem(RECEIPT_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage failures in private browsing modes
    }
  };

  const handlePrint = () => {
    triggerReceiptPrint(printMode);
  };

  const handleDownloadPdf = () => {
    if (printMode === 'thermal_58mm') {
      exportThermal58mmReceiptPdf(transaction, schoolProfile, groupedTransactions);
      onNotify('success', `Struk 58mm ${transaction.receiptNumber}.pdf berhasil diunduh.`);
      return;
    }
    exportReceiptPdf(transaction, schoolProfile, groupedTransactions);
    onNotify('success', `Kuitansi ${transaction.receiptNumber}.pdf berhasil diunduh.`);
  };

  const handleDirectUsbPrint = async () => {
    setPrintingUsb(true);
    try {
      await printReceiptViaWebSerial(transaction, schoolProfile, 9600, groupedTransactions);
      onNotify(
        'success',
        `Struk ${transaction.receiptNumber} berhasil dikirim ke printer thermal 58mm.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mencetak ke printer USB/Serial.';
      if (msg.toLowerCase().includes('no port selected') || msg.toLowerCase().includes('cancel')) {
        onNotify('error', 'Pemilihan port printer USB/Serial dibatalkan.');
      } else {
        onNotify('error', msg);
      }
    } finally {
      setPrintingUsb(false);
    }
  };

  const handleShareWhatsApp = async () => {
    const phone = matchedStudent?.parentWhatsapp || '';
    if (!phone || phone === '-') {
      onNotify('error', 'Nomor WhatsApp orang tua belum tercatat pada Buku Induk.');
      return;
    }

    const msg = renderWhatsAppTemplate(settings.whatsappTemplateReceipt, {
      'Nama Siswa': transaction.studentName || 'Umum / Donatur',
      'Jenis Pembayaran': combinedItemSummary,
      'Nominal Dibayar': formatRupiah(totalPaidAmount),
      'Sisa Tagihan': formatRupiah(totalRemainingAfter),
      'Nomor Kuitansi': transaction.receiptNumber,
      Tanggal: formatTanggalIndonesia(transaction.txDate),
    });

    setSendingWa(true);
    try {
      const res = await fetch('/api/whatsapp/log', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          studentId: transaction.studentId || '-',
          studentName: transaction.studentName || 'Umum',
          phone,
          messageType: 'Bukti Pembayaran',
          messagePreview: msg,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        await onRefresh();
      }
      const url = (res.ok && data.clickUrl) || buildWhatsAppClickToChatUrl(phone, msg);
      if (url && openExternalUrl(url)) {
        onNotify('success', 'WhatsApp bukti pembayaran dibuka dengan pesan kuitansi terisi.');
      } else {
        onNotify('error', data.error || 'Gagal membuka tautan WhatsApp.');
      }
    } catch {
      const fallbackUrl = buildWhatsAppClickToChatUrl(phone, msg);
      if (fallbackUrl && openExternalUrl(fallbackUrl)) {
        onNotify('success', 'WhatsApp bukti pembayaran dibuka.');
      } else {
        onNotify('error', 'Gagal membuka tautan WhatsApp.');
      }
    } finally {
      setSendingWa(false);
    }
  };

  return (
    <div
      className="receipt-modal-backdrop fixed inset-0 z-50 flex bg-slate-900/50 p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Tanda Bukti Pembayaran ${transaction.receiptNumber}`}
        className="receipt-modal-card m-auto w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Top Action Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">
              Kuitansi Digital · {transaction.receiptNumber}
            </h3>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div
              role="group"
              aria-label="Pilih format cetak kuitansi"
              className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
            >
              <button
                type="button"
                aria-pressed={printMode === 'standard'}
                onClick={() => handleChangeMode('standard')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  printMode === 'standard'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Standar A5</span>
              </button>
              <button
                type="button"
                aria-pressed={printMode === 'thermal_58mm'}
                onClick={() => handleChangeMode('thermal_58mm')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  printMode === 'thermal_58mm'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Thermal 58mm</span>
              </button>
            </div>

            <button
              type="button"
              aria-label="Tutup kuitansi"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tutup</span>
            </button>
          </div>
        </div>

        {/* Scrollable Receipt Body */}
        <div className="flex-1 overflow-y-auto">
          {printMode === 'standard' ? (
            /* Formal Printable Receipt Area (A5/A4) */
            <div id="receipt-standard-print-area" className="p-6 sm:p-8 space-y-5 bg-white">
              <div className="flex items-center gap-4 pb-4 border-b-2 border-emerald-700">
                <img
                  src={
                    schoolProfile.logoUrl ||
                    '/src/assets/images/school_crest_al_ikhlash_1796809396541.jpg'
                  }
                  alt="Logo Sekolah"
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 object-contain rounded-lg border border-slate-200 p-1 bg-white shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <h4 className="text-base font-bold text-emerald-900 uppercase tracking-tight">
                    {schoolProfile.name}
                  </h4>
                  <p className="text-xs text-slate-600">
                    NPSN {schoolProfile.npsn} · {schoolProfile.address}, {schoolProfile.city}
                  </p>
                  <p className="text-xs text-slate-500">
                    Telp: {schoolProfile.phone} · Email: {schoolProfile.email}
                  </p>
                </div>
                <div className="text-right shrink-0 hidden sm:block">
                  <p className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider">
                    Kuitansi Resmi
                  </p>
                  <p className="text-xs font-mono font-bold text-slate-900 mt-0.5">
                    {transaction.receiptNumber}
                  </p>
                </div>
              </div>

              <div className="text-center">
                <h5 className="text-base font-bold text-slate-900 uppercase tracking-wide">
                  Tanda Bukti Pembayaran Sekolah
                </h5>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  No. Transaksi:{' '}
                  {isBatchReceipt
                    ? `${groupedTransactions[0].txNumber} s.d. ${
                        groupedTransactions[groupedTransactions.length - 1].txNumber
                      }`
                    : transaction.txNumber}{' '}
                  · Tanggal: {formatTanggalIndonesia(transaction.txDate)}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-sm">
                <div className="px-4 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-500">Diterima Dari / Siswa</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {transaction.studentName || 'Pemasukan Umum / Donatur'}
                  </span>
                </div>
                {transaction.nisn && (
                  <div className="px-4 py-2.5 flex justify-between gap-4">
                    <span className="text-slate-500">NISN / Kelas</span>
                    <span className="font-mono text-slate-800 text-right">
                      {transaction.nisn} · Kelas {transaction.className || '-'}
                    </span>
                  </div>
                )}
                {isBatchReceipt ? (
                  <div className="px-4 py-2.5 space-y-1.5">
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-500">Rincian Item Pembayaran</span>
                      <span className="font-semibold text-emerald-800 text-xs">
                        {groupedTransactions.length} item diselesaikan
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 divide-y divide-slate-100 text-xs">
                      {groupedTransactions.map((item) => (
                        <div
                          key={item.id}
                          className="px-3 py-1.5 flex items-center justify-between gap-3"
                        >
                          <span className="text-slate-700 font-medium">
                            {item.category} · {item.period}
                          </span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatRupiah(item.paidAmount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="px-4 py-2.5 flex justify-between gap-4">
                    <span className="text-slate-500">Jenis & Periode Pembayaran</span>
                    <span className="font-medium text-slate-900 text-right">
                      {transaction.category} ({transaction.period})
                    </span>
                  </div>
                )}
                <div className="px-4 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-500">Metode & Status</span>
                  <span
                    className={`font-semibold text-right ${
                      transaction.status === 'Dibatalkan'
                        ? 'text-red-700'
                        : combinedStatus === 'Lunas'
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {transaction.paymentMethod} · {combinedStatus}
                  </span>
                </div>
                <div className="px-4 py-3 flex justify-between gap-4 bg-emerald-50/70">
                  <span className="font-semibold text-emerald-900">Nominal Dibayarkan</span>
                  <span className="font-mono tabular-nums text-lg font-bold text-emerald-800">
                    {formatRupiah(totalPaidAmount)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-500">Sisa Kekurangan Tagihan</span>
                  <span className="font-mono tabular-nums font-bold text-amber-700">
                    {formatRupiah(totalRemainingAfter)}
                  </span>
                </div>
                {transaction.notes && (
                  <div className="px-4 py-2.5 flex justify-between gap-4">
                    <span className="text-slate-500">Keterangan</span>
                    <span className="text-slate-700 text-right">{transaction.notes}</span>
                  </div>
                )}
              </div>

              <div className="pt-2 flex items-end justify-between text-xs text-slate-600">
                <div className="max-w-xs text-[11px] text-slate-400">
                  Dokumen ini diterbitkan secara sah oleh SIAK AL IKHLASH sebagai bukti pembayaran
                  resmi sekolah.
                </div>
                <div className="text-right shrink-0">
                  <p>
                    {schoolProfile.city}, {formatTanggalIndonesia(transaction.txDate)}
                  </p>
                  <p className="mt-0.5">Petugas Penerima,</p>
                  <p className="mt-8 font-bold text-slate-900">{transaction.officerName}</p>
                </div>
              </div>
            </div>
          ) : (
            /* 58mm Thermal Cashier Printer Preview & Print Area */
            <div className="receipt-thermal-stage bg-slate-100/90 p-5 sm:p-7 flex flex-col items-center gap-3">
              <div
                id="receipt-thermal-print-area"
                aria-label="Pratinjau Struk Printer Kasir 58mm"
                className="w-[244px] max-w-full bg-white text-black border border-slate-300 shadow-md px-3 py-4 font-mono text-[11px] leading-[1.35] tracking-tight"
              >
                {/* Header Sekolah */}
                <div className="text-center space-y-0.5 pb-2 border-b-2 border-dashed border-black">
                  {thermalData.schoolNameLines.map((line, idx) => (
                    <p key={`sn-${idx}`} className="font-bold text-[11px] uppercase leading-tight">
                      {line}
                    </p>
                  ))}
                  {thermalData.schoolInfoLines.map((line, idx) => (
                    <p key={`si-${idx}`} className="text-[10px] leading-tight">
                      {line}
                    </p>
                  ))}
                </div>

                {/* Judul Struk */}
                <div className="text-center py-1.5 border-b border-dashed border-black">
                  <p className="font-bold text-[11px] tracking-wide">{thermalData.title}</p>
                </div>

                {/* Identitas & Nomor Transaksi */}
                <div className="py-2 space-y-1 border-b border-dashed border-black">
                  {thermalData.metaItems.map((item) => (
                    <div key={item.label} className="flex items-start justify-between gap-2">
                      <span className="shrink-0">{item.label}</span>
                      <span className="text-right font-semibold break-words">
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Detail Tagihan */}
                <div className="py-2 space-y-1 border-b border-dashed border-black">
                  {thermalData.paymentItems.map((item, idx) => (
                    <div key={`${item.label}-${idx}`} className="flex items-start justify-between gap-2">
                      <span className="shrink-0">{item.label}</span>
                      <span className="text-right break-words">{item.value}</span>
                    </div>
                  ))}
                </div>

                {/* Nominal Dibayar & Sisa */}
                <div className="py-2 space-y-1 border-b border-dashed border-black">
                  <div className="flex items-baseline justify-between gap-2 font-bold text-[13px]">
                    <span>{thermalData.totalPaidItem.label}</span>
                    <span className="tabular-nums text-right">
                      {thermalData.totalPaidItem.value}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2 font-semibold">
                    <span>{thermalData.remainingItem.label}</span>
                    <span className="tabular-nums text-right">
                      {thermalData.remainingItem.value}
                    </span>
                  </div>
                </div>

                {thermalData.notesLines.length > 0 && (
                  <div className="py-1.5 border-b border-dashed border-black text-[10px]">
                    {thermalData.notesLines.map((line, idx) => (
                      <p key={`nt-${idx}`}>{line}</p>
                    ))}
                  </div>
                )}

                {/* Petugas & Footer */}
                <div className="pt-2 space-y-2 text-[10px]">
                  <div className="flex items-start justify-between gap-2">
                    <span>Petugas</span>
                    <span className="text-right font-semibold">{thermalData.officerName}</span>
                  </div>
                  <div className="pt-1 text-center space-y-0.5">
                    {thermalData.footerLines.map((line, idx) => (
                      <p key={`ft-${idx}`} className={idx === thermalData.footerLines.length - 1 ? 'font-bold pt-0.5' : ''}>
                        {line}
                      </p>
                    ))}
                  </div>
                </div>
              </div>

              <div className="no-print text-center space-y-2 max-w-md">
                <p className="text-[11px] text-slate-600">
                  Format kertas roll thermal <span className="font-semibold">58mm</span> (32
                  karakter/baris). Pilih printer kasir 58mm pada dialog cetak atau unduh PDF 58mm.
                </p>
                {webSerialAvailable && (
                  <button
                    type="button"
                    disabled={printingUsb}
                    onClick={handleDirectUsbPrint}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    <Usb className="w-3.5 h-3.5 text-emerald-700" />
                    <span>
                      {printingUsb
                        ? 'Mengirim ke Printer...'
                        : 'Cetak Langsung USB/Serial (ESC/POS)'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="no-print px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <X className="w-3.5 h-3.5" />
            Tutup
          </button>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              {printMode === 'thermal_58mm' ? 'Cetak Thermal 58mm' : 'Cetak Kuitansi'}
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Download className="w-3.5 h-3.5" />
              {printMode === 'thermal_58mm' ? 'Unduh PDF 58mm' : 'Unduh PDF'}
            </button>
            {isStaff && matchedStudent && (
              <button
                type="button"
                disabled={sendingWa}
                onClick={handleShareWhatsApp}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                {sendingWa ? 'Membuka...' : 'Kirim ke WhatsApp'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
