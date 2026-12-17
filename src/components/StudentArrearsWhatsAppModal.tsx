import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileDown,
  Phone,
  Send,
  X,
} from 'lucide-react';
import type { Invoice, SchoolProfile } from '../types';
import {
  buildAllArrearsWhatsAppMessage,
  buildWhatsAppClickToChatUrl,
  formatRupiah,
  formatTanggalIndonesia,
  openExternalUrl,
  safeReadJson,
  type StudentAllArrearsRow,
} from '../utils/finance';
import { exportStudentArrearsNoticePdf } from '../utils/exportUtils';

export interface SingleScopeWaContext {
  label: string;
  category?: string;
  invoice?: Invoice;
  invoices?: Invoice[];
}

interface StudentArrearsWhatsAppModalProps {
  summary: StudentAllArrearsRow | null;
  schoolProfile: SchoolProfile;
  whatsappCloudConfigured: boolean;
  token: string;
  initialIncludeUpcoming?: boolean;
  initialMessageType?: 'Tunggakan' | 'Pengingat' | 'Tagihan';
  singleScopeContext?: SingleScopeWaContext;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

function buildSingleScopeMessage(params: {
  summary: StudentAllArrearsRow;
  schoolName: string;
  singleScopeContext: SingleScopeWaContext;
  messageType: 'Tunggakan' | 'Pengingat' | 'Tagihan';
}): string {
  const { summary, schoolName, singleScopeContext, messageType } = params;
  const { student } = summary;
  const targetList =
    singleScopeContext.invoices && singleScopeContext.invoices.length > 0
      ? singleScopeContext.invoices
      : singleScopeContext.invoice
      ? [singleScopeContext.invoice]
      : [];

  const totalRemaining = targetList.reduce((s, inv) => s + Math.max(0, inv.remainingAmount), 0);
  const titleLine =
    messageType === 'Tunggakan'
      ? `Informasi Tunggakan ${singleScopeContext.category || 'Biaya Sekolah'} *${schoolName}*:`
      : messageType === 'Pengingat'
      ? `Pengingat Pembayaran ${singleScopeContext.category || 'Biaya Sekolah'} *${schoolName}*:`
      : `Pemberitahuan Tagihan ${singleScopeContext.category || 'Biaya Sekolah'} *${schoolName}*:`;

  const itemLines = targetList.map(
    (inv) =>
      `- ${inv.category} (${inv.period}, Tempo ${formatTanggalIndonesia(
        inv.dueDate
      )}) — Sisa ${formatRupiah(inv.remainingAmount)}`
  );

  return [
    "Assalamu'alaikum Warahmatullahi Wabarakatuh.",
    '',
    'Yth. Bapak/Ibu Orang Tua/Wali dari:',
    `Nama Siswa: ${student.fullName}`,
    `Kelas: ${student.className} (NISN ${student.nisn})`,
    '',
    titleLine,
    '',
    ...itemLines,
    '',
    `*Total Tagihan Terpilih:* ${formatRupiah(totalRemaining)}`,
    '',
    'Mohon kiranya Bapak/Ibu dapat menyelesaikan pembayaran melalui Bendahara Sekolah. Atas perhatian dan kerja samanya kami ucapkan terima kasih.',
    '',
    "Wassalamu'alaikum Warahmatullahi Wabarakatuh.",
    schoolName,
  ].join('\n');
}

export const StudentArrearsWhatsAppModal: React.FC<StudentArrearsWhatsAppModalProps> = ({
  summary,
  schoolProfile,
  whatsappCloudConfigured,
  token,
  initialIncludeUpcoming = false,
  initialMessageType = 'Tunggakan',
  singleScopeContext,
  onClose,
  onRefresh,
  onNotify,
}) => {
  const [scopeMode, setScopeMode] = useState<'all_arrears' | 'single'>('all_arrears');
  const [waType, setWaType] = useState<'Tunggakan' | 'Pengingat' | 'Tagihan'>(initialMessageType);
  const [includeUpcoming, setIncludeUpcoming] = useState(initialIncludeUpcoming);
  const [waMessage, setWaMessage] = useState('');
  const [sendingCloud, setSendingCloud] = useState(false);

  const generatedMessage = useMemo(() => {
    if (!summary) return '';
    if (scopeMode === 'single' && singleScopeContext) {
      return buildSingleScopeMessage({
        summary,
        schoolName: schoolProfile.name,
        singleScopeContext,
        messageType: waType,
      });
    }
    return buildAllArrearsWhatsAppMessage({
      summary,
      schoolName: schoolProfile.name,
      activeAcademicYear: schoolProfile.activeAcademicYear,
      messageType: waType,
      includeUpcoming,
    });
  }, [
    summary,
    scopeMode,
    singleScopeContext,
    schoolProfile.name,
    schoolProfile.activeAcademicYear,
    waType,
    includeUpcoming,
  ]);

  useEffect(() => {
    if (!summary) return;
    setScopeMode('all_arrears');
    setWaType(initialMessageType);
    setIncludeUpcoming(initialIncludeUpcoming);
  }, [summary?.student.id, initialMessageType, initialIncludeUpcoming]);

  useEffect(() => {
    setWaMessage(generatedMessage);
  }, [generatedMessage]);

  useEffect(() => {
    if (!summary) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [summary, onClose]);

  if (!summary) return null;

  const { student } = summary;
  const phone = student.parentWhatsapp || '';
  const hasPhone = Boolean(phone && phone !== '-');

  const handleOpenClickToChat = async () => {
    if (!hasPhone) {
      onNotify('error', 'Nomor WhatsApp orang tua siswa ini belum diisi pada Buku Induk.');
      return;
    }

    try {
      const res = await fetch('/api/whatsapp/log', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          studentId: student.id,
          studentName: student.fullName,
          phone,
          messageType: waType,
          messagePreview: waMessage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mencatat penagihan WhatsApp.');
      }
      const url = data.clickUrl || buildWhatsAppClickToChatUrl(phone, waMessage);
      await onRefresh();
      if (url && openExternalUrl(url)) {
        onNotify(
          'success',
          `WhatsApp Click-to-Chat disiapkan untuk ${student.fullName} (mencakup ${
            scopeMode === 'all_arrears' ? 'seluruh tunggakan siswa' : singleScopeContext?.label
          }).`
        );
      } else {
        throw new Error('Tautan WhatsApp tidak valid.');
      }
    } catch (err: unknown) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal mencatat penagihan WhatsApp.'
      );
    }
  };

  const handleSendCloud = async () => {
    if (!hasPhone) {
      onNotify('error', 'Nomor WhatsApp orang tua siswa ini belum diisi pada Buku Induk.');
      return;
    }
    setSendingCloud(true);
    try {
      const res = await fetch('/api/whatsapp/send-cloud', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          studentId: student.id,
          studentName: student.fullName,
          phone,
          messageType: waType,
          messagePreview: waMessage,
        }),
      });
      const data = await safeReadJson(res);
      await onRefresh();
      if (!res.ok) throw new Error(data.error || 'Gagal mengirim via WhatsApp Cloud API.');
      onNotify('success', 'Pesan penagihan berhasil dikirim via WhatsApp Business Cloud API.');
      onClose();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengirim via WhatsApp.');
    } finally {
      setSendingCloud(false);
    }
  };

  const shownAmount =
    scopeMode === 'single' && singleScopeContext
      ? (singleScopeContext.invoices || (singleScopeContext.invoice ? [singleScopeContext.invoice] : [])).reduce(
          (s, inv) => s + Math.max(0, inv.remainingAmount),
          0
        )
      : includeUpcoming
      ? summary.grandTotalRemaining
      : summary.dueArrearsTotal;

  return (
    <div
      className="fixed inset-0 z-50 flex bg-slate-900/50 p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="m-auto w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-emerald-700">
              Penagihan WhatsApp Otomatis
            </p>
            <h3 className="text-lg font-bold text-slate-900">
              Kirim Tagihan — {student.fullName}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Kelas {student.className} · NISN {student.nisn} · Wali {student.guardianName}
            </p>
          </div>
          <button
            type="button"
            aria-label="Tutup modal WhatsApp"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>Tutup</span>
          </button>
        </div>

        {/* Summary & Phone Banner */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-emerald-700 shrink-0" />
            <div>
              <span className="text-slate-500">WhatsApp Wali: </span>
              {hasPhone ? (
                <strong className="font-mono text-slate-900">{phone}</strong>
              ) : (
                <span className="text-red-700 font-semibold">Belum diisi di Buku Induk</span>
              )}
            </div>
          </div>
          <div className="sm:text-right">
            <span className="text-slate-500">Total Ditagihkan: </span>
            <strong className="font-mono text-amber-700 text-sm">
              {formatRupiah(shownAmount)}
            </strong>
          </div>
        </div>

        {!hasPhone && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Nomor WhatsApp wali belum tersedia. Lengkapi nomor WhatsApp orang tua pada menu Buku
              Induk agar pesan dapat dikirim.
            </span>
          </div>
        )}

        {/* Scope Selector (always default to all_arrears!) */}
        {singleScopeContext && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-600">Cakupan Penagihan:</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setScopeMode('all_arrears')}
                className={`px-3 py-2 rounded-lg text-xs font-semibold border text-left transition-colors ${
                  scopeMode === 'all_arrears'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <div>Semua Tunggakan Siswa (Otomatis)</div>
                <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                  {summary.categoryBreakdown.map((c) => c.category).join(' + ')} ·{' '}
                  {formatRupiah(
                    includeUpcoming ? summary.grandTotalRemaining : summary.dueArrearsTotal
                  )}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('single')}
                className={`px-3 py-2 rounded-lg text-xs font-semibold border text-left transition-colors ${
                  scopeMode === 'single'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <div>{singleScopeContext.label}</div>
                <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                  Hanya item/kategori terpilih
                </div>
              </button>
            </div>
          </div>
        )}

        {/* Message Type & Upcoming Toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(['Tunggakan', 'Pengingat', 'Tagihan'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setWaType(t)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors ${
                  waType === t
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {scopeMode === 'all_arrears' && summary.upcomingInvoices.length > 0 && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeUpcoming}
                onChange={(e) => setIncludeUpcoming(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>
                Sertakan jadwal mendatang ({summary.upcomingInvoices.length} item)
              </span>
            </label>
          )}
        </div>

        {/* Category breakdown mini pills */}
        {scopeMode === 'all_arrears' && summary.categoryBreakdown.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {summary.categoryBreakdown.map((cat) => {
              const amt = includeUpcoming ? cat.totalAmount : cat.dueAmount;
              if (amt <= 0) return null;
              return (
                <span
                  key={cat.category}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-slate-700"
                >
                  <span className="font-semibold">{cat.category}:</span>
                  <span className="font-mono font-bold text-amber-700">{formatRupiah(amt)}</span>
                </span>
              );
            })}
          </div>
        )}

        <textarea
          rows={10}
          aria-label="Isi pesan WhatsApp penagihan"
          value={waMessage}
          onChange={(e) => setWaMessage(e.target.value)}
          className="w-full rounded-lg border border-slate-300 p-3 text-xs leading-relaxed focus:border-emerald-600 focus:outline-none"
        />

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={handleOpenClickToChat}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <ExternalLink className="w-4 h-4" />
            Buka WhatsApp Click-to-Chat
          </button>
          <button
            type="button"
            disabled={sendingCloud}
            onClick={handleSendCloud}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            {sendingCloud ? 'Mengirim...' : 'Kirim via Cloud API'}
          </button>
          <button
            type="button"
            onClick={() =>
              exportStudentArrearsNoticePdf({
                school: schoolProfile,
                summary,
                includeUpcoming,
              })
            }
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileDown className="w-3.5 h-3.5" />
            Surat PDF
          </button>
        </div>

        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          {whatsappCloudConfigured
            ? 'WhatsApp Business Cloud API aktif untuk pengiriman otomatis.'
            : 'Setiap penagihan otomatis tercatat pada riwayat penagihan WhatsApp sekolah.'}
        </p>
      </div>
    </div>
  );
};
