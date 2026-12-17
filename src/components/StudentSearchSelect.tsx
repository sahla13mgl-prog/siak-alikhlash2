import React, { useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { Student } from '../types';

interface StudentSearchSelectProps {
  students: Student[];
  selectedStudentId: string;
  onSelect: (studentId: string) => void;
  label?: string;
  placeholder?: string;
  activeOnly?: boolean;
  getHint?: (student: Student) => string | undefined;
  requireSearchBeforeList?: boolean;
  showSelectedBanner?: boolean;
  clearQueryOnSelect?: boolean;
}

export const StudentSearchSelect: React.FC<StudentSearchSelectProps> = ({
  students,
  selectedStudentId,
  onSelect,
  label = 'Pilih Siswa',
  placeholder = 'Cari nama siswa, NIS, NISN, atau kelas...',
  activeOnly = false,
  getHint,
  requireSearchBeforeList = false,
  showSelectedBanner = true,
  clearQueryOnSelect = false,
}) => {
  const [query, setQuery] = useState('');

  const availableStudents = useMemo(
    () => (activeOnly ? students.filter((s) => s.status === 'Aktif') : students),
    [students, activeOnly]
  );

  const trimmedQuery = query.trim();

  const filteredStudents = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return availableStudents;
    return availableStudents.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        s.nisn.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q)
    );
  }, [availableStudents, trimmedQuery]);

  const selectedStudent = useMemo(
    () => availableStudents.find((s) => s.id === selectedStudentId) || null,
    [availableStudents, selectedStudentId]
  );

  const shouldShowList = !requireSearchBeforeList || trimmedQuery.length > 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-700">{label}</label>
        {shouldShowList && (
          <span className="text-[11px] text-slate-500">
            {filteredStudents.length} dari {availableStudents.length} siswa
          </span>
        )}
      </div>

      {showSelectedBanner && selectedStudent && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-emerald-950 truncate">
              Terpilih: {selectedStudent.fullName}
            </p>
            <p className="text-[11px] text-emerald-800 truncate">
              Kelas {selectedStudent.className} · NISN {selectedStudent.nisn} · NIS{' '}
              {selectedStudent.nis}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {getHint?.(selectedStudent) && (
              <span className="text-[11px] font-semibold text-emerald-900 font-mono tabular-nums">
                {getHint(selectedStudent)}
              </span>
            )}
            {requireSearchBeforeList && (
              <button
                type="button"
                onClick={() => {
                  onSelect('');
                  setQuery('');
                }}
                aria-label="Ganti pilihan siswa"
                className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Ganti
              </button>
            )}
          </div>
        </div>
      )}

      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          aria-label={label}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="w-full h-9 rounded-lg border border-slate-300 bg-white pl-8 pr-8 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            aria-label="Hapus pencarian siswa"
            onClick={() => setQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {!shouldShowList ? (
        !selectedStudent && (
          <p className="text-[11px] text-slate-500">
            Ketik nama siswa, NIS, NISN, atau kelas untuk mencari dan memilih siswa.
          </p>
        )
      ) : (
        <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
          {filteredStudents.length === 0 ? (
            <p className="py-4 px-3 text-center text-xs text-slate-500">
              Tidak ditemukan siswa dengan kata kunci "{query}".
            </p>
          ) : (
            filteredStudents.map((stu) => {
              const isSelected = stu.id === selectedStudentId;
              const hint = getHint?.(stu);
              return (
                <button
                  key={stu.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    onSelect(stu.id);
                    if (clearQueryOnSelect) {
                      setQuery('');
                    }
                  }}
                  className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                    isSelected
                      ? 'bg-emerald-50 border-l-4 border-l-emerald-700'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`text-xs truncate ${
                        isSelected ? 'font-bold text-emerald-950' : 'font-semibold text-slate-800'
                      }`}
                    >
                      {stu.fullName}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Kelas {stu.className} · NISN {stu.nisn} · NIS {stu.nis}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {hint && (
                      <span className="text-[11px] font-medium text-slate-600 font-mono tabular-nums">
                        {hint}
                      </span>
                    )}
                    {isSelected && <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
