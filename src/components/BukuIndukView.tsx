import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Contact,
  Download,
  KeyRound,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import type {
  AppDatabaseState,
  Employee,
  SchoolProfile,
  Student,
  UserAccount,
} from '../types';
import { exportRowsToExcel, parseStudentsExcelFile } from '../utils/exportUtils';
import { safeReadJson, validateStudentDeletion } from '../utils/finance';
import { fetchGoogleContacts, type GoogleContactPerson } from '../lib/workspaceApi';
import { SchoolMasterListsSection } from './SchoolMasterListsSection';

interface BukuIndukViewProps {
  state: AppDatabaseState;
  currentUser: UserAccount;
  token: string;
  workspaceAccessToken: string | null;
  onRefresh: () => Promise<void>;
  onConnectGoogle: () => Promise<string | null>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const BukuIndukView: React.FC<BukuIndukViewProps> = ({
  state,
  currentUser,
  token,
  workspaceAccessToken,
  onRefresh,
  onConnectGoogle,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'students' | 'employees' | 'school'>('students');
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');

  // Modals
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [deleteStudentTarget, setDeleteStudentTarget] = useState<Student | null>(null);
  const [cascadeUnpaidInvoices, setCascadeUnpaidInvoices] = useState(false);
  const [deletingStudent, setDeletingStudent] = useState(false);

  const [showEmployeeForm, setShowEmployeeForm] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [deleteEmployeeTarget, setDeleteEmployeeTarget] = useState<Employee | null>(null);
  const [deletingEmployee, setDeletingEmployee] = useState(false);

  const [confirmResetSchool, setConfirmResetSchool] = useState(false);
  const [resettingSchool, setResettingSchool] = useState(false);

  const [resetModalUser, setResetModalUser] = useState<UserAccount | null>(null);
  const [newPassword, setNewPassword] = useState('');

  // Google Contacts picker modal
  const [contactsModalTarget, setContactsModalTarget] = useState<'student' | 'employee' | null>(null);
  const [googleContacts, setGoogleContacts] = useState<GoogleContactPerson[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);

  // School Profile Form
  const [schoolForm, setSchoolForm] = useState<SchoolProfile>(state.schoolProfile);
  const [savingSchool, setSavingSchool] = useState(false);

  // Student Form
  const [stuForm, setStuForm] = useState({
    nis: '',
    nisn: '',
    fullName: '',
    gender: 'L' as 'L' | 'P',
    birthPlaceDate: '',
    className: state.settings.classes[0] || '1A',
    entryYear: '2026',
    academicYear: state.schoolProfile.activeAcademicYear,
    fatherName: '',
    motherName: '',
    guardianName: '',
    parentWhatsapp: '',
    address: '',
    status: 'Aktif' as Student['status'],
    initialPassword: '',
  });

  // Employee Form
  const [empForm, setEmpForm] = useState({
    nip: '',
    fullName: '',
    position: '',
    address: '',
    phone: '',
    employmentStatus: 'Tetap' as Employee['employmentStatus'],
    notes: '',
  });

  const excelInputRef = useRef<HTMLInputElement>(null);
  const isAdmin = currentUser.role === 'administrator';

  useEffect(() => {
    setSchoolForm(state.schoolProfile);
  }, [state.schoolProfile]);

  useEffect(() => {
    if (
      !showStudentForm &&
      !showEmployeeForm &&
      !resetModalUser &&
      !contactsModalTarget &&
      !deleteStudentTarget &&
      !deleteEmployeeTarget &&
      !confirmResetSchool
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowStudentForm(false);
        setShowEmployeeForm(false);
        setResetModalUser(null);
        setContactsModalTarget(null);
        setDeleteStudentTarget(null);
        setDeleteEmployeeTarget(null);
        setConfirmResetSchool(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showStudentForm,
    showEmployeeForm,
    resetModalUser,
    contactsModalTarget,
    deleteStudentTarget,
    deleteEmployeeTarget,
    confirmResetSchool,
  ]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.students.filter((s) => {
      if (classFilter !== 'all' && s.className !== classFilter) return false;
      if (yearFilter !== 'all' && s.academicYear !== yearFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.nisn.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        s.guardianName.toLowerCase().includes(q)
      );
    });
  }, [state.students, searchQuery, classFilter, yearFilter]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.employees.filter((e) => {
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q) ||
        e.nip.toLowerCase().includes(q)
      );
    });
  }, [state.employees, searchQuery]);

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingSchool(true);
    try {
      const res = await fetch('/api/school-profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(schoolForm),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan identitas sekolah.');
      await onRefresh();
      onNotify('success', 'Identitas sekolah & kop surat berhasil diperbarui.');
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan.');
    } finally {
      setSavingSchool(false);
    }
  };

  const handleConfirmResetSchool = async () => {
    if (!isAdmin) return;
    setResettingSchool(true);
    try {
      const res = await fetch('/api/school-profile/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal mereset identitas sekolah.');
      setConfirmResetSchool(false);
      await onRefresh();
      onNotify('success', 'Identitas sekolah & kop surat dikembalikan ke pengaturan standar.');
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mereset identitas sekolah.');
    } finally {
      setResettingSchool(false);
    }
  };

  const handleImageUpload = (file: File, field: 'logoUrl' | 'letterheadUrl') => {
    if (file.size > 3 * 1024 * 1024) {
      onNotify('error', 'Ukuran file gambar maksimal 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSchoolForm((prev) => ({ ...prev, [field]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const openNewStudent = () => {
    setEditingStudent(null);
    setStuForm({
      nis: '',
      nisn: '',
      fullName: '',
      gender: 'L',
      birthPlaceDate: '',
      className: state.settings.classes[0] || '1A',
      entryYear: '2026',
      academicYear: state.schoolProfile.activeAcademicYear,
      fatherName: '',
      motherName: '',
      guardianName: '',
      parentWhatsapp: '',
      address: '',
      status: 'Aktif',
      initialPassword: '',
    });
    setShowStudentForm(true);
  };

  const openEditStudent = (s: Student) => {
    setEditingStudent(s);
    setStuForm({
      nis: s.nis,
      nisn: s.nisn,
      fullName: s.fullName,
      gender: s.gender,
      birthPlaceDate: s.birthPlaceDate,
      className: s.className,
      entryYear: s.entryYear,
      academicYear: s.academicYear,
      fatherName: s.fatherName,
      motherName: s.motherName,
      guardianName: s.guardianName,
      parentWhatsapp: s.parentWhatsapp,
      address: s.address,
      status: s.status,
      initialPassword: '',
    });
    setShowStudentForm(true);
  };

  const handleSubmitStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const url = editingStudent ? `/api/students/${editingStudent.id}` : '/api/students';
      const method = editingStudent ? 'PUT' : 'POST';
      const { initialPassword: _omittedPassword, ...editPayload } = stuForm;
      const payload = editingStudent ? editPayload : stuForm;
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan data siswa.');
      setShowStudentForm(false);
      await onRefresh();
      onNotify(
        'success',
        editingStudent
          ? 'Data siswa berhasil diperbarui.'
          : `Siswa ${stuForm.fullName} & akun login (${stuForm.nisn}) berhasil dibuat.`
      );
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan siswa.');
    }
  };

  const studentDeleteAnalysis = useMemo(() => {
    if (!deleteStudentTarget) return null;
    return validateStudentDeletion({
      student: deleteStudentTarget,
      invoices: state.invoices,
      incomeTransactions: state.incomeTransactions,
      cascadeUnpaidInvoices,
    });
  }, [deleteStudentTarget, state.invoices, state.incomeTransactions, cascadeUnpaidInvoices]);

  const openDeleteStudent = (s: Student) => {
    setCascadeUnpaidInvoices(false);
    setDeleteStudentTarget(s);
  };

  const handleConfirmDeleteStudent = async () => {
    if (!isAdmin || !deleteStudentTarget) return;
    setDeletingStudent(true);
    try {
      const res = await fetch(
        `/api/students/${deleteStudentTarget.id}?cascade=${cascadeUnpaidInvoices ? 'true' : 'false'}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus data siswa.');
      const deletedName = deleteStudentTarget.fullName;
      setDeleteStudentTarget(null);
      await onRefresh();
      onNotify('success', `Data siswa ${deletedName} beserta akun loginnya berhasil dihapus.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus data siswa.');
    } finally {
      setDeletingStudent(false);
    }
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawRows = await parseStudentsExcelFile(file);
      const mapped = rawRows.map((r) => ({
        nis: r.NIS || r.nis || '',
        nisn: r.NISN || r.nisn || '',
        fullName: r['Nama Lengkap'] || r.fullName || r.Nama || '',
        gender: ((r['Jenis Kelamin'] || r.gender || 'L').toUpperCase().startsWith('P')
          ? 'P'
          : 'L') as 'L' | 'P',
        className: r.Kelas || r.className || '1A',
        academicYear: r['Tahun Pelajaran'] || r.academicYear || state.schoolProfile.activeAcademicYear,
        fatherName: r['Nama Ayah'] || r.fatherName || '-',
        motherName: r['Nama Ibu'] || r.motherName || '-',
        guardianName: r['Nama Wali'] || r.guardianName || '-',
        parentWhatsapp: r['WhatsApp Orang Tua'] || r.parentWhatsapp || '-',
        address: r.Alamat || r.address || '-',
      }));
      const res = await fetch('/api/students/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ rows: mapped }),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal mengimpor Excel.');
      await onRefresh();
      onNotify(
        'success',
        `Impor Excel selesai: ${data.imported} siswa ditambahkan, ${data.skipped} dilewati.`
      );
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membaca berkas Excel.');
    } finally {
      e.target.value = '';
    }
  };

  const handleExportStudentsExcel = () => {
    exportRowsToExcel(
      'Data Siswa',
      [
        'NIS',
        'NISN',
        'Nama Lengkap',
        'L/P',
        'Kelas',
        'Tahun Pelajaran',
        'Nama Wali',
        'WhatsApp Orang Tua',
        'Status',
      ],
      filteredStudents.map((s) => [
        s.nis,
        s.nisn,
        s.fullName,
        s.gender,
        s.className,
        s.academicYear,
        s.guardianName,
        s.parentWhatsapp,
        s.status,
      ]),
      'Buku_Induk_Siswa_Al_Ikhlash.xlsx'
    );
    onNotify('success', 'Data siswa berhasil diekspor ke Excel (.xlsx).');
  };

  const handleSubmitEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const url = editingEmployee ? `/api/employees/${editingEmployee.id}` : '/api/employees';
      const method = editingEmployee ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(empForm),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan data pegawai.');
      setShowEmployeeForm(false);
      await onRefresh();
      onNotify('success', 'Data pegawai berhasil disimpan.');
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pegawai.');
    }
  };

  const handleToggleEmployeeActive = async (emp: Employee) => {
    try {
      const res = await fetch(`/api/employees/${emp.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          isActive: !emp.isActive,
          employmentStatus: !emp.isActive ? 'Tetap' : 'Nonaktif',
        }),
      });
      if (!res.ok) throw new Error('Gagal mengubah status pegawai.');
      await onRefresh();
      onNotify('success', `Status pegawai ${emp.fullName} diperbarui.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui status.');
    }
  };

  const handleConfirmDeleteEmployee = async () => {
    if (!isAdmin || !deleteEmployeeTarget) return;
    setDeletingEmployee(true);
    try {
      const res = await fetch(`/api/employees/${deleteEmployeeTarget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus data pegawai.');
      const deletedName = deleteEmployeeTarget.fullName;
      setDeleteEmployeeTarget(null);
      await onRefresh();
      onNotify('success', `Data pegawai ${deletedName} berhasil dihapus.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus data pegawai.');
    } finally {
      setDeletingEmployee(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetModalUser || newPassword.length < 6) {
      onNotify('error', 'Password baru minimal 6 karakter.');
      return;
    }
    try {
      const res = await fetch(`/api/users/${resetModalUser.id}/reset-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ newPassword }),
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal mereset password.');
      setResetModalUser(null);
      setNewPassword('');
      onNotify('success', `Password akun ${resetModalUser.username} berhasil direset.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal reset password.');
    }
  };

  const handleToggleStudentAccount = async (userAcc: UserAccount) => {
    try {
      const res = await fetch(`/api/users/${userAcc.id}/toggle-active`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson(res);
      if (!res.ok) throw new Error(data.error || 'Gagal memperbarui status akun.');
      await onRefresh();
      onNotify(
        'success',
        `Akun ${userAcc.username} kini ${data.isActive ? 'Aktif' : 'Nonaktif'}.`
      );
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui akun.');
    }
  };

  const handleOpenGoogleContacts = async (target: 'student' | 'employee') => {
    setContactsModalTarget(target);
    setLoadingContacts(true);
    try {
      let accessToken = workspaceAccessToken;
      if (!accessToken) {
        accessToken = await onConnectGoogle();
      }
      if (!accessToken) {
        setContactsModalTarget(null);
        return;
      }
      const list = await fetchGoogleContacts(accessToken);
      setGoogleContacts(list);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat Google Contacts.');
      setContactsModalTarget(null);
    } finally {
      setLoadingContacts(false);
    }
  };

  const handleSelectContact = (c: GoogleContactPerson) => {
    if (contactsModalTarget === 'student') {
      setEditingStudent(null);
      setStuForm((prev) => ({
        ...prev,
        guardianName: c.displayName,
        fatherName: c.displayName,
        parentWhatsapp: c.phone || prev.parentWhatsapp,
      }));
      setShowStudentForm(true);
    } else if (contactsModalTarget === 'employee') {
      setEditingEmployee(null);
      setEmpForm({
        nip: '-',
        fullName: c.displayName,
        position: 'Staf / Guru',
        address: '',
        phone: c.phone || '',
        employmentStatus: 'Tetap',
        notes: c.email ? `Email: ${c.email}` : '',
      });
      setShowEmployeeForm(true);
    }
    setContactsModalTarget(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Buku Induk Sekolah</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Pusat data siswa, pegawai, akun siswa otomatis, serta identitas & kop surat sekolah.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 self-start">
          <button
            type="button"
            onClick={() => setActiveTab('students')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'students'
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Data Siswa ({state.students.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('employees')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'employees'
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Data Pegawai ({state.employees.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('school')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'school'
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Identitas & Kop
          </button>
        </div>
      </div>

      {/* TAB 1: STUDENTS */}
      {activeTab === 'students' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama, NIS, NISN, atau wali..."
                  className="w-full h-10 rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <select
                aria-label="Filter kelas siswa"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="all">Semua Kelas</option>
                {state.settings.classes.map((c) => (
                  <option key={c} value={c}>
                    Kelas {c}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter tahun pelajaran"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="all">Semua Tahun</option>
                {state.settings.academicYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 no-print">
              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleExcelImport}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => handleOpenGoogleContacts('student')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Contact className="w-3.5 h-3.5 text-emerald-700" />
                Ambil dari Google Contacts
              </button>
              <button
                type="button"
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Impor Excel
              </button>
              <button
                type="button"
                onClick={handleExportStudentsExcel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Ekspor Excel
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak
              </button>
              <button
                type="button"
                onClick={openNewStudent}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Tambah Siswa
              </button>
            </div>
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">NIS / NISN</th>
                  <th className="py-3 px-4">Nama Siswa</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Orang Tua / Wali</th>
                  <th className="py-3 px-4">WhatsApp</th>
                  <th className="py-3 px-4">Status & Akun</th>
                  <th className="py-3 px-4 text-right no-print">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      Tidak ada data siswa yang cocok dengan pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s) => {
                    const userAcc = state.users.find((u) => u.studentId === s.id);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600">
                          <div>{s.nis}</div>
                          <div className="text-slate-400">{s.nisn}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{s.fullName}</div>
                          <div className="text-xs text-slate-500">
                            {s.gender === 'L' ? 'Laki-laki' : 'Perempuan'} · {s.birthPlaceDate}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-800">
                          <div>{s.className}</div>
                          <div className="text-xs text-slate-400">{s.academicYear}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          <div>{s.guardianName}</div>
                          <div className="text-xs text-slate-400 truncate max-w-[180px]">
                            {s.address}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700">
                          {s.parentWhatsapp}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span
                            className={`font-semibold ${
                              s.status === 'Aktif' ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {s.status}
                          </span>
                          <div className="text-slate-400 font-mono mt-0.5">
                            Akun: {userAcc?.isActive ? 'Aktif' : 'Nonaktif'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right no-print">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditStudent(s)}
                              className="px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Edit
                            </button>
                            {userAcc && (
                              <>
                                <button
                                  type="button"
                                  title="Reset Password Siswa"
                                  aria-label={`Reset password ${s.fullName}`}
                                  onClick={() => {
                                    setResetModalUser(userAcc);
                                    setNewPassword('');
                                  }}
                                  className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title={userAcc.isActive ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                                  aria-label={`Ubah status akun ${s.fullName}`}
                                  onClick={() => handleToggleStudentAccount(userAcc)}
                                  className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                                >
                                  {userAcc.isActive ? (
                                    <UserX className="w-3.5 h-3.5 text-amber-700" />
                                  ) : (
                                    <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                                  )}
                                </button>
                              </>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                aria-label={`Hapus siswa ${s.fullName}`}
                                onClick={() => openDeleteStudent(s)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="w-3 h-3" />
                                Hapus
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

          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {filteredStudents.map((s) => (
              <div key={s.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900">{s.fullName}</p>
                    <p className="text-xs text-slate-500 font-mono">
                      NISN {s.nisn} · Kelas {s.className}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700">{s.status}</span>
                </div>
                <p className="text-xs text-slate-600">
                  Wali: {s.guardianName} · WA: {s.parentWhatsapp}
                </p>
                <div className="pt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditStudent(s)}
                    className="flex-1 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                  >
                    Edit Data
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      aria-label={`Hapus siswa ${s.fullName}`}
                      onClick={() => openDeleteStudent(s)}
                      className="px-3.5 py-2 rounded-lg border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: EMPLOYEES */}
      {activeTab === 'employees' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama pegawai, NIP, atau jabatan..."
                className="w-full h-10 rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleOpenGoogleContacts('employee')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Contact className="w-3.5 h-3.5 text-emerald-700" />
                Ambil dari Google Contacts
              </button>
              <button
                type="button"
                onClick={() =>
                  exportRowsToExcel(
                    'Data Pegawai',
                    ['NIP', 'Nama Lengkap', 'Jabatan', 'No Telepon', 'Status', 'Alamat'],
                    filteredEmployees.map((e) => [
                      e.nip,
                      e.fullName,
                      e.position,
                      e.phone,
                      e.employmentStatus,
                      e.address,
                    ]),
                    'Data_Pegawai_Al_Ikhlash.xlsx'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Ekspor Excel
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingEmployee(null);
                    setEmpForm({
                      nip: '',
                      fullName: '',
                      position: '',
                      address: '',
                      phone: '',
                      employmentStatus: 'Tetap',
                      notes: '',
                    });
                    setShowEmployeeForm(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Pegawai
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">NIP</th>
                  <th className="py-3 px-4">Nama Lengkap</th>
                  <th className="py-3 px-4">Jabatan</th>
                  <th className="py-3 px-4">Telepon & Alamat</th>
                  <th className="py-3 px-4">Status</th>
                  {isAdmin && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">{emp.nip}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{emp.fullName}</td>
                    <td className="py-3 px-4 text-slate-700">{emp.position}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div className="font-mono">{emp.phone}</div>
                      <div className="text-slate-400">{emp.address}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span className={emp.isActive ? 'text-emerald-700' : 'text-slate-400'}>
                        {emp.employmentStatus}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEmployee(emp);
                            setEmpForm({
                              nip: emp.nip,
                              fullName: emp.fullName,
                              position: emp.position,
                              address: emp.address,
                              phone: emp.phone,
                              employmentStatus: emp.employmentStatus,
                              notes: emp.notes,
                            });
                            setShowEmployeeForm(true);
                          }}
                          className="px-2.5 py-1 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleEmployeeActive(emp)}
                          className="px-2.5 py-1 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {emp.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus pegawai ${emp.fullName}`}
                          onClick={() => setDeleteEmployeeTarget(emp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: SCHOOL PROFILE & LETTERHEAD */}
      {activeTab === 'school' && (
        <form onSubmit={handleSaveSchool} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <Building2 className="w-5 h-5 text-emerald-700" />
            <div>
              <h3 className="text-base font-bold text-slate-900">Identitas & Kop Surat Sekolah</h3>
              <p className="text-xs text-slate-500">
                Kop surat dan logo otomatis digunakan saat mencetak kuitansi dan laporan keuangan PDF.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Sekolah</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.name}
                onChange={(e) => setSchoolForm({ ...schoolForm, name: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NPSN</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={schoolForm.npsn}
                  onChange={(e) => setSchoolForm({ ...schoolForm, npsn: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NSS</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={schoolForm.nss}
                  onChange={(e) => setSchoolForm({ ...schoolForm, nss: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Sekolah</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.address}
                onChange={(e) => setSchoolForm({ ...schoolForm, address: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Desa / Kelurahan</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.village}
                onChange={(e) => setSchoolForm({ ...schoolForm, village: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kecamatan</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.district}
                onChange={(e) => setSchoolForm({ ...schoolForm, district: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kabupaten / Kota</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.city}
                onChange={(e) => setSchoolForm({ ...schoolForm, city: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Provinsi</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={schoolForm.province}
                  onChange={(e) => setSchoolForm({ ...schoolForm, province: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Pos</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={schoolForm.postalCode}
                  onChange={(e) => setSchoolForm({ ...schoolForm, postalCode: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Telepon</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.phone}
                onChange={(e) => setSchoolForm({ ...schoolForm, phone: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Resmi</label>
              <input
                type="email"
                disabled={!isAdmin}
                value={schoolForm.email}
                onChange={(e) => setSchoolForm({ ...schoolForm, email: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Kepala Sekolah</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.principalName}
                onChange={(e) => setSchoolForm({ ...schoolForm, principalName: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Bendahara</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.treasurerName}
                onChange={(e) => setSchoolForm({ ...schoolForm, treasurerName: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun Pelajaran Aktif</label>
              <select
                disabled={!isAdmin}
                value={schoolForm.activeAcademicYear}
                onChange={(e) =>
                  setSchoolForm({ ...schoolForm, activeAcademicYear: e.target.value })
                }
                className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50"
              >
                {state.settings.academicYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Semester Aktif</label>
              <select
                disabled={!isAdmin}
                value={schoolForm.activeSemester}
                onChange={(e) =>
                  setSchoolForm({
                    ...schoolForm,
                    activeSemester: e.target.value as 'Ganjil' | 'Genap',
                  })
                }
                className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50"
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Logo Sekolah
              </label>
              <div className="flex items-center gap-4">
                <img
                  src={
                    schoolForm.logoUrl ||
                    '/src/assets/images/school_crest_al_ikhlash_1796809396541.jpg'
                  }
                  alt="Preview Logo Sekolah"
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-xl border border-slate-200 object-contain p-1 bg-white"
                />
                {isAdmin && (
                  <div className="space-y-1.5">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleImageUpload(f, 'logoUrl');
                      }}
                      className="text-xs text-slate-600 block"
                    />
                    {schoolForm.logoUrl && (
                      <button
                        type="button"
                        onClick={() => setSchoolForm((prev) => ({ ...prev, logoUrl: '' }))}
                        className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        Hapus Logo Kustom
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Unggah Gambar Kop Surat Resmi (Opsional)
              </label>
              <div className="space-y-2">
                {schoolForm.letterheadUrl && (
                  <img
                    src={schoolForm.letterheadUrl}
                    alt="Preview Kop Surat"
                    className="h-16 w-full object-contain border border-slate-200 rounded-lg p-1 bg-white"
                  />
                )}
                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleImageUpload(f, 'letterheadUrl');
                      }}
                      className="text-xs text-slate-600"
                    />
                    {schoolForm.letterheadUrl && (
                      <button
                        type="button"
                        onClick={() => setSchoolForm((prev) => ({ ...prev, letterheadUrl: '' }))}
                        className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        Hapus Kop Surat
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmResetSchool(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Identitas ke Standar
              </button>
              <button
                type="submit"
                disabled={savingSchool}
                className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {savingSchool ? 'Menyimpan...' : 'Simpan Identitas Sekolah'}
              </button>
            </div>
          )}
        </form>
      )}

      {activeTab === 'school' && (
        <SchoolMasterListsSection
          classes={state.settings.classes}
          academicYears={state.settings.academicYears}
          activeAcademicYear={state.schoolProfile.activeAcademicYear}
          students={state.students}
          isAdmin={isAdmin}
          token={token}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}

      {/* MODAL: STUDENT FORM */}
      {showStudentForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowStudentForm(false);
          }}
        >
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl my-8">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">
                {editingStudent ? 'Edit Data Siswa' : 'Tambah Siswa Baru (+ Akun Login Otomatis)'}
              </h3>
              <button
                type="button"
                aria-label="Tutup form data siswa"
                onClick={() => setShowStudentForm(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <form onSubmit={handleSubmitStudent} className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Induk Siswa (NIS)</label>
                <input
                  required
                  type="text"
                  value={stuForm.nis}
                  onChange={(e) => setStuForm({ ...stuForm, nis: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NISN (Username Login)</label>
                <input
                  required
                  type="text"
                  value={stuForm.nisn}
                  onChange={(e) => setStuForm({ ...stuForm, nisn: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap Siswa</label>
                <input
                  required
                  type="text"
                  value={stuForm.fullName}
                  onChange={(e) => setStuForm({ ...stuForm, fullName: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Kelamin</label>
                <select
                  value={stuForm.gender}
                  onChange={(e) => setStuForm({ ...stuForm, gender: e.target.value as 'L' | 'P' })}
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tempat, Tanggal Lahir</label>
                <input
                  type="text"
                  value={stuForm.birthPlaceDate}
                  onChange={(e) => setStuForm({ ...stuForm, birthPlaceDate: e.target.value })}
                  placeholder="Depok, 12 Mei 2017"
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
                <select
                  value={stuForm.className}
                  onChange={(e) => setStuForm({ ...stuForm, className: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {state.settings.classes.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status Siswa</label>
                <select
                  value={stuForm.status}
                  onChange={(e) =>
                    setStuForm({ ...stuForm, status: e.target.value as Student['status'] })
                  }
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="Aktif">Aktif</option>
                  <option value="Lulus">Lulus</option>
                  <option value="Pindah">Pindah</option>
                  <option value="Nonaktif">Nonaktif</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun Masuk</label>
                <input
                  type="text"
                  value={stuForm.entryYear}
                  onChange={(e) => setStuForm({ ...stuForm, entryYear: e.target.value })}
                  placeholder="2026"
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun Pelajaran</label>
                <select
                  value={stuForm.academicYear}
                  onChange={(e) => setStuForm({ ...stuForm, academicYear: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {state.settings.academicYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                  {!state.settings.academicYears.includes(stuForm.academicYear) && (
                    <option value={stuForm.academicYear}>{stuForm.academicYear}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Ayah</label>
                <input
                  type="text"
                  value={stuForm.fatherName}
                  onChange={(e) => setStuForm({ ...stuForm, fatherName: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Ibu</label>
                <input
                  type="text"
                  value={stuForm.motherName}
                  onChange={(e) => setStuForm({ ...stuForm, motherName: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Wali</label>
                <input
                  type="text"
                  value={stuForm.guardianName}
                  onChange={(e) => setStuForm({ ...stuForm, guardianName: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp Orang Tua/Wali</label>
                <input
                  required
                  type="text"
                  value={stuForm.parentWhatsapp}
                  onChange={(e) => setStuForm({ ...stuForm, parentWhatsapp: e.target.value })}
                  placeholder="0812xxxxxxxx"
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Lengkap</label>
                <input
                  type="text"
                  value={stuForm.address}
                  onChange={(e) => setStuForm({ ...stuForm, address: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              {!editingStudent && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Password Awal Akun Siswa (opsional, default: Siswa2026!)
                  </label>
                  <input
                    type="text"
                    value={stuForm.initialPassword}
                    onChange={(e) => setStuForm({ ...stuForm, initialPassword: e.target.value })}
                    placeholder="Kosongkan untuk gunakan default Siswa2026!"
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              )}
              <div className="sm:col-span-2 flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowStudentForm(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  Simpan Data Siswa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EMPLOYEE FORM */}
      {showEmployeeForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowEmployeeForm(false);
          }}
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl my-8">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">
                {editingEmployee ? 'Edit Data Pegawai' : 'Tambah Pegawai Baru'}
              </h3>
              <button
                type="button"
                aria-label="Tutup form data pegawai"
                onClick={() => setShowEmployeeForm(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <form onSubmit={handleSubmitEmployee} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">NIP</label>
                  <input
                    type="text"
                    value={empForm.nip}
                    onChange={(e) => setEmpForm({ ...empForm, nip: e.target.value })}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status Kepegawaian</label>
                  <select
                    value={empForm.employmentStatus}
                    onChange={(e) =>
                      setEmpForm({
                        ...empForm,
                        employmentStatus: e.target.value as Employee['employmentStatus'],
                      })
                    }
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="Tetap">Tetap</option>
                    <option value="Kontrak">Kontrak</option>
                    <option value="Honorer">Honorer</option>
                    <option value="Nonaktif">Nonaktif</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
                <input
                  required
                  type="text"
                  value={empForm.fullName}
                  onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan</label>
                  <input
                    required
                    type="text"
                    value={empForm.position}
                    onChange={(e) => setEmpForm({ ...empForm, position: e.target.value })}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Telepon</label>
                  <input
                    type="text"
                    value={empForm.phone}
                    onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat</label>
                <input
                  type="text"
                  value={empForm.address}
                  onChange={(e) => setEmpForm({ ...empForm, address: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Kepegawaian</label>
                <input
                  type="text"
                  value={empForm.notes}
                  onChange={(e) => setEmpForm({ ...empForm, notes: e.target.value })}
                  placeholder="Catatan SK, bidang tugas, atau sertifikasi..."
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowEmployeeForm(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  Simpan Pegawai
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RESET PASSWORD */}
      {resetModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setResetModalUser(null);
          }}
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Reset Password Akun</h3>
                <p className="mt-1 text-xs text-slate-500">
                  {resetModalUser.displayName} ({resetModalUser.username})
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal reset password"
                onClick={() => setResetModalUser(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Baru (minimal 6 karakter)
                </label>
                <input
                  required
                  minLength={6}
                  type="text"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetModalUser(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  Simpan Password Baru
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: GOOGLE CONTACTS PICKER */}
      {contactsModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setContactsModalTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between mb-3 gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-700" />
                <h3 className="text-base font-bold text-slate-900">Pilih dari Google Contacts</h3>
              </div>
              <button
                type="button"
                aria-label="Tutup daftar kontak Google"
                onClick={() => setContactsModalTarget(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            {loadingContacts ? (
              <p className="py-8 text-center text-sm text-slate-500">Memuat kontak Google...</p>
            ) : googleContacts.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Tidak ada kontak ditemukan pada akun Google Anda.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {googleContacts.map((c) => (
                  <button
                    key={c.resourceName}
                    type="button"
                    onClick={() => handleSelectContact(c)}
                    className="w-full py-2.5 px-2 text-left hover:bg-emerald-50 rounded-md transition-colors"
                  >
                    <p className="text-sm font-semibold text-slate-900">{c.displayName}</p>
                    <p className="text-xs text-slate-500 font-mono">
                      {c.phone || 'Tanpa nomor'} {c.email ? `· ${c.email}` : ''}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: KONFIRMASI HAPUS SISWA */}
      {deleteStudentTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingStudent) setDeleteStudentTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-rose-50 text-rose-700">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Hapus Data Siswa?</h3>
                  <p className="text-xs text-slate-500">
                    {deleteStudentTarget.fullName} · NISN {deleteStudentTarget.nisn}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup konfirmasi hapus siswa"
                disabled={deletingStudent}
                onClick={() => setDeleteStudentTarget(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {studentDeleteAnalysis && !studentDeleteAnalysis.ok && studentDeleteAnalysis.reason === 'has_payments' ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed">
                {studentDeleteAnalysis.error}
              </div>
            ) : (
              <>
                <p className="text-sm text-slate-700 leading-relaxed">
                  Data siswa <span className="font-semibold">{deleteStudentTarget.fullName}</span> dan akun login siswanya akan dihapus permanen dari Buku Induk Sekolah.
                </p>
                {studentDeleteAnalysis && !studentDeleteAnalysis.ok && studentDeleteAnalysis.reason === 'has_unpaid_invoices' && (
                  <label className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cascadeUnpaidInvoices}
                      onChange={(e) => setCascadeUnpaidInvoices(e.target.checked)}
                      className="mt-0.5 rounded border-rose-300 text-rose-700 focus:ring-rose-600"
                    />
                    <span>
                      Siswa ini memiliki <strong>{studentDeleteAnalysis.unpaidCount} tagihan belum dibayar</strong>. Centang untuk ikut menghapus tagihan yang belum dibayar tersebut.
                    </span>
                  </label>
                )}
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingStudent}
                onClick={() => setDeleteStudentTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  deletingStudent ||
                  !studentDeleteAnalysis ||
                  !studentDeleteAnalysis.ok
                }
                onClick={handleConfirmDeleteStudent}
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {deletingStudent ? 'Menghapus...' : 'Ya, Hapus Siswa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: KONFIRMASI HAPUS PEGAWAI */}
      {deleteEmployeeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingEmployee) setDeleteEmployeeTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-rose-50 text-rose-700">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Hapus Data Pegawai?</h3>
                  <p className="text-xs text-slate-500">
                    {deleteEmployeeTarget.fullName} · {deleteEmployeeTarget.position}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup konfirmasi hapus pegawai"
                disabled={deletingEmployee}
                onClick={() => setDeleteEmployeeTarget(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              Apakah Anda yakin ingin menghapus data pegawai{' '}
              <span className="font-semibold">{deleteEmployeeTarget.fullName}</span> secara permanen dari Buku Induk?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingEmployee}
                onClick={() => setDeleteEmployeeTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingEmployee}
                onClick={handleConfirmDeleteEmployee}
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {deletingEmployee ? 'Menghapus...' : 'Ya, Hapus Pegawai'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: KONFIRMASI RESET IDENTITAS SEKOLAH */}
      {confirmResetSchool && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !resettingSchool) setConfirmResetSchool(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-rose-50 text-rose-700">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Reset Identitas Sekolah?</h3>
                  <p className="text-xs text-slate-500">Pengaturan profil, logo kustom, dan kop surat akan kembali ke standar.</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup konfirmasi reset identitas sekolah"
                disabled={resettingSchool}
                onClick={() => setConfirmResetSchool(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={resettingSchool}
                onClick={() => setConfirmResetSchool(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={resettingSchool}
                onClick={handleConfirmResetSchool}
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {resettingSchool ? 'Mereset...' : 'Ya, Reset ke Standar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
