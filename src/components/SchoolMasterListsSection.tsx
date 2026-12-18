import React, { useState } from 'react';
import { CalendarRange, Check, GraduationCap, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Student } from '../types';
import { mutateStringMasterList, safeReadJson } from '../utils/finance';

interface SchoolMasterListsSectionProps {
  classes: string[];
  academicYears: string[];
  activeAcademicYear: string;
  students: Student[];
  isAdmin: boolean;
  token: string;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const SchoolMasterListsSection: React.FC<SchoolMasterListsSectionProps> = ({
  classes,
  academicYears,
  activeAcademicYear,
  students,
  isAdmin,
  token,
  onRefresh,
  onNotify,
}) => {
  const [newClass, setNewClass] = useState('');
  const [editingClass, setEditingClass] = useState<string | null>(null);
  const [editingClassValue, setEditingClassValue] = useState('');

  const [newYear, setNewYear] = useState('');
  const [editingYear, setEditingYear] = useState<string | null>(null);
  const [editingYearValue, setEditingYearValue] = useState('');

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const persistSettings = async (
    payload: Record<string, unknown>,
    successMsg: string,
    key: string
  ): Promise<boolean> => {
    setBusyKey(key);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal memperbarui daftar master sekolah.');
      await onRefresh();
      onNotify('success', successMsg);
      return true;
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui data.');
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const result = mutateStringMasterList({
      items: classes,
      action: 'add',
      value: newClass,
      label: 'kelas',
    });
    if (!result.ok) {
      onNotify('error', result.error);
      return;
    }
    const ok = await persistSettings(
      { classes: result.items },
      `Kelas ${newClass.trim()} berhasil ditambahkan.`,
      'add-class'
    );
    if (ok) setNewClass('');
  };

  const handleSaveEditClass = async (target: string) => {
    if (!isAdmin) return;
    const nextVal = editingClassValue.trim();
    if (nextVal === target) {
      setEditingClass(null);
      return;
    }
    const result = mutateStringMasterList({
      items: classes,
      action: 'edit',
      targetValue: target,
      nextValue: nextVal,
      label: 'kelas',
    });
    if (!result.ok) {
      onNotify('error', result.error);
      return;
    }
    const ok = await persistSettings(
      {
        classes: result.items,
        renameClass: { from: target, to: nextVal },
      },
      `Kelas ${target} diperbarui menjadi ${nextVal}.`,
      `edit-class-${target}`
    );
    if (ok) setEditingClass(null);
  };

  const handleDeleteClass = async (target: string) => {
    if (!isAdmin) return;
    const result = mutateStringMasterList({
      items: classes,
      action: 'delete',
      targetValue: target,
      label: 'kelas',
    });
    if (!result.ok) {
      onNotify('error', result.error);
      return;
    }
    await persistSettings(
      { classes: result.items },
      `Kelas ${target} berhasil dihapus dari daftar.`,
      `del-class-${target}`
    );
  };

  const handleAddYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const result = mutateStringMasterList({
      items: academicYears,
      action: 'add',
      value: newYear,
      label: 'tahun pelajaran',
    });
    if (!result.ok) {
      onNotify('error', result.error);
      return;
    }
    const ok = await persistSettings(
      { academicYears: result.items },
      `Tahun pelajaran ${newYear.trim()} berhasil ditambahkan.`,
      'add-year'
    );
    if (ok) setNewYear('');
  };

  const handleSaveEditYear = async (target: string) => {
    if (!isAdmin) return;
    const nextVal = editingYearValue.trim();
    if (nextVal === target) {
      setEditingYear(null);
      return;
    }
    const result = mutateStringMasterList({
      items: academicYears,
      action: 'edit',
      targetValue: target,
      nextValue: nextVal,
      label: 'tahun pelajaran',
    });
    if (!result.ok) {
      onNotify('error', result.error);
      return;
    }
    const ok = await persistSettings(
      {
        academicYears: result.items,
        renameAcademicYear: { from: target, to: nextVal },
      },
      `Tahun pelajaran ${target} diperbarui menjadi ${nextVal}.`,
      `edit-year-${target}`
    );
    if (ok) setEditingYear(null);
  };

  const handleDeleteYear = async (target: string) => {
    if (!isAdmin) return;
    const result = mutateStringMasterList({
      items: academicYears,
      action: 'delete',
      targetValue: target,
      label: 'tahun pelajaran',
    });
    if (!result.ok) {
      onNotify('error', result.error);
      return;
    }
    await persistSettings(
      { academicYears: result.items },
      `Tahun pelajaran ${target} berhasil dihapus.`,
      `del-year-${target}`
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* MASTER DAFTAR KELAS */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <GraduationCap className="w-5 h-5 text-emerald-700 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Daftar Kelas ({classes.length})</h3>
              <p className="text-xs text-slate-500">
                Digunakan untuk pengelompokan siswa dan tagihan per kelas.
              </p>
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
          {classes.map((cls) => {
            const count = students.filter((s) => s.className === cls).length;
            const isEditing = editingClass === cls;
            return (
              <div key={cls} className="py-2 flex items-center justify-between gap-2">
                {isEditing ? (
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      type="text"
                      aria-label={`Ubah nama kelas ${cls}`}
                      value={editingClassValue}
                      onChange={(e) => setEditingClassValue(e.target.value)}
                      className="flex-1 h-8 rounded-md border border-emerald-500 px-2.5 text-sm font-medium focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label={`Simpan kelas ${cls}`}
                      disabled={busyKey !== null}
                      onClick={() => handleSaveEditClass(cls)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Simpan
                    </button>
                    <button
                      type="button"
                      aria-label={`Batal edit kelas ${cls}`}
                      onClick={() => setEditingClass(null)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-sm text-slate-900">Kelas {cls}</span>
                      <span className="text-xs text-slate-500 font-mono tabular-nums">
                        {count} siswa
                      </span>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit kelas ${cls}`}
                          disabled={busyKey !== null}
                          onClick={() => {
                            setEditingClass(cls);
                            setEditingClassValue(cls);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus kelas ${cls}`}
                          disabled={busyKey !== null || classes.length <= 1}
                          onClick={() => handleDeleteClass(cls)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        {isAdmin && (
          <form onSubmit={handleAddClass} className="pt-2 border-t border-slate-100 flex gap-2">
            <input
              type="text"
              aria-label="Nama kelas baru"
              value={newClass}
              onChange={(e) => setNewClass(e.target.value)}
              placeholder="Tambah kelas baru (cth: 6C)"
              className="flex-1 h-9 rounded-lg border border-slate-300 px-3 text-sm focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busyKey !== null || !newClass.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Kelas
            </button>
          </form>
        )}
      </div>

      {/* MASTER TAHUN PELAJARAN */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <CalendarRange className="w-5 h-5 text-emerald-700 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Daftar Tahun Pelajaran ({academicYears.length})
              </h3>
              <p className="text-xs text-slate-500">
                Pilihan tahun pelajaran untuk buku induk siswa & laporan keuangan.
              </p>
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
          {academicYears.map((yr) => {
            const isEditing = editingYear === yr;
            const isCurrentActive = yr === activeAcademicYear;
            return (
              <div key={yr} className="py-2 flex items-center justify-between gap-2">
                {isEditing ? (
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      type="text"
                      aria-label={`Ubah tahun pelajaran ${yr}`}
                      value={editingYearValue}
                      onChange={(e) => setEditingYearValue(e.target.value)}
                      className="flex-1 h-8 rounded-md border border-emerald-500 px-2.5 text-sm font-mono focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label={`Simpan tahun pelajaran ${yr}`}
                      disabled={busyKey !== null}
                      onClick={() => handleSaveEditYear(yr)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Simpan
                    </button>
                    <button
                      type="button"
                      aria-label={`Batal edit tahun pelajaran ${yr}`}
                      onClick={() => setEditingYear(null)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-sm text-slate-900">{yr}</span>
                      {isCurrentActive && (
                        <span className="text-[11px] font-semibold text-emerald-700 border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 rounded">
                          Aktif
                        </span>
                      )}
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit tahun pelajaran ${yr}`}
                          disabled={busyKey !== null}
                          onClick={() => {
                            setEditingYear(yr);
                            setEditingYearValue(yr);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus tahun pelajaran ${yr}`}
                          disabled={busyKey !== null || academicYears.length <= 1}
                          onClick={() => handleDeleteYear(yr)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        {isAdmin && (
          <form onSubmit={handleAddYear} className="pt-2 border-t border-slate-100 flex gap-2">
            <input
              type="text"
              aria-label="Tahun pelajaran baru"
              value={newYear}
              onChange={(e) => setNewYear(e.target.value)}
              placeholder="Tambah TA baru (cth: 2028/2029)"
              className="flex-1 h-9 rounded-lg border border-slate-300 px-3 text-sm font-mono focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busyKey !== null || !newYear.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah TA
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
