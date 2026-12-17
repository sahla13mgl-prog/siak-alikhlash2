import React, { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Student, UserAccount, UserRole } from '../types';
import { safeReadJson } from '../utils/finance';

interface UserManagementPanelProps {
  users: UserAccount[];
  students: Student[];
  currentUser: UserAccount;
  token: string;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  administrator: 'Administrator',
  bendahara: 'Bendahara',
  komite: 'Komite Sekolah',
  siswa: 'Siswa',
};

export const UserManagementPanel: React.FC<UserManagementPanelProps> = ({
  users,
  students,
  currentUser,
  token,
  onRefresh,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  // Create form
  const [createForm, setCreateForm] = useState({
    username: '',
    displayName: '',
    email: '',
    role: 'bendahara' as UserRole,
    studentId: '',
    password: '',
  });
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [creating, setCreating] = useState(false);

  // Edit modal
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [editForm, setEditForm] = useState({
    username: '',
    displayName: '',
    email: '',
    role: 'bendahara' as UserRole,
    studentId: '',
    isActive: true,
    password: '',
  });
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirmation modal
  const [deletingUser, setDeletingUser] = useState<UserAccount | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    if (!editingUser && !deletingUser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingEdit && !deletingBusy) {
        setEditingUser(null);
        setDeletingUser(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingUser, deletingUser, savingEdit, deletingBusy]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          username: createForm.username.trim(),
          displayName: createForm.displayName.trim(),
          email: createForm.email.trim() || undefined,
          role: createForm.role,
          studentId: createForm.role === 'siswa' && createForm.studentId ? createForm.studentId : undefined,
          password: createForm.password,
        }),
      });
      const data = await safeReadJson<{ username?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal membuat akun.');
      setCreateForm({
        username: '',
        displayName: '',
        email: '',
        role: 'bendahara',
        studentId: '',
        password: '',
      });
      setShowCreatePassword(false);
      await onRefresh();
      onNotify('success', `Akun ${data.username || ''} berhasil ditambahkan.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat akun.');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (u: UserAccount) => {
    setEditingUser(u);
    setEditForm({
      username: u.username,
      displayName: u.displayName,
      email: u.email || '',
      role: u.role,
      studentId: u.studentId || '',
      isActive: u.isActive,
      password: '',
    });
    setShowEditPassword(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/users/${editingUser.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          username: editForm.username.trim(),
          displayName: editForm.displayName.trim(),
          email: editForm.email.trim(),
          role: editForm.role,
          studentId: editForm.role === 'siswa' ? editForm.studentId : undefined,
          isActive: editForm.isActive,
          password: editForm.password ? editForm.password : undefined,
        }),
      });
      const data = await safeReadJson<{ username?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal memperbarui akun.');
      setEditingUser(null);
      await onRefresh();
      onNotify('success', `Akun ${data.username || editForm.username} berhasil diperbarui.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui akun.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (u: UserAccount) => {
    setTogglingId(u.id);
    try {
      const res = await fetch(`/api/users/${u.id}/toggle-active`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson<{ isActive?: boolean; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah status akun.');
      await onRefresh();
      onNotify('success', `Akun ${u.username} kini ${data.isActive ? 'Aktif' : 'Nonaktif'}.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengubah status akun.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    setDeletingBusy(true);
    try {
      const res = await fetch(`/api/users/${deletingUser.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus akun.');
      const deletedName = deletingUser.username;
      setDeletingUser(null);
      await onRefresh();
      onNotify('success', `Akun ${deletedName} berhasil dihapus.`);
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus akun.');
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Manajemen Akun Pengguna</h3>
            <p className="text-xs text-slate-500">
              Tambah, edit profil/peran, reset password, nonaktifkan, atau hapus akun pengguna sistem.
            </p>
          </div>
        </div>
        <div className="text-xs font-medium text-slate-600">
          Total: <span className="font-bold text-slate-900">{users.length}</span> akun
        </div>
      </div>

      {/* Add User Form */}
      <form
        onSubmit={handleCreateUser}
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
      >
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <UserPlus className="w-4 h-4 text-emerald-700" />
          <span>Tambah Akun Pengguna Baru</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label htmlFor="create-user-username" className="block text-xs font-semibold text-slate-700 mb-1">
              Username
            </label>
            <input
              id="create-user-username"
              required
              type="text"
              placeholder="mis. bendahara2"
              value={createForm.username}
              onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
              className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="create-user-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Lengkap
            </label>
            <input
              id="create-user-name"
              required
              type="text"
              placeholder="Nama petugas / wali"
              value={createForm.displayName}
              onChange={(e) => setCreateForm({ ...createForm, displayName: e.target.value })}
              className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="create-user-email" className="block text-xs font-semibold text-slate-700 mb-1">
              Email Google (Opsional)
            </label>
            <input
              id="create-user-email"
              type="email"
              placeholder="untuk login Google Workspace"
              value={createForm.email}
              onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
              className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="create-user-role" className="block text-xs font-semibold text-slate-700 mb-1">
              Peran Pengguna
            </label>
            <select
              id="create-user-role"
              value={createForm.role}
              onChange={(e) =>
                setCreateForm({
                  ...createForm,
                  role: e.target.value as UserRole,
                  studentId: e.target.value === 'siswa' ? createForm.studentId : '',
                })
              }
              className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="administrator">Administrator</option>
              <option value="bendahara">Bendahara</option>
              <option value="komite">Komite Sekolah</option>
              <option value="siswa">Siswa</option>
            </select>
          </div>
          {createForm.role === 'siswa' && (
            <div>
              <label htmlFor="create-user-student" className="block text-xs font-semibold text-slate-700 mb-1">
                Tautkan Siswa (Opsional)
              </label>
              <select
                id="create-user-student"
                value={createForm.studentId}
                onChange={(e) => setCreateForm({ ...createForm, studentId: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="">-- Pilih Siswa --</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.className})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="create-user-password" className="block text-xs font-semibold text-slate-700 mb-1">
              Password Awal (Min. 6 Karakter)
            </label>
            <div className="relative">
              <input
                id="create-user-password"
                required
                minLength={6}
                type={showCreatePassword ? 'text' : 'password'}
                placeholder="Minimal 6 karakter"
                value={createForm.password}
                onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                className="w-full h-10 rounded-lg border border-slate-300 bg-white pl-3 pr-10 text-sm"
              />
              <button
                type="button"
                aria-label={showCreatePassword ? 'Sembunyikan password baru' : 'Lihat password baru'}
                onClick={() => setShowCreatePassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
              >
                {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 h-10 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            {creating ? 'Menambahkan...' : 'Tambah Akun'}
          </button>
        </div>
      </form>

      {/* Filter Strip */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Cari akun pengguna"
            placeholder="Cari username, nama, atau email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-9 rounded-lg border border-slate-300 pl-9 pr-3 text-xs sm:text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="filter-user-role" className="text-xs font-semibold text-slate-600">
            Filter Peran:
          </label>
          <select
            id="filter-user-role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs sm:text-sm"
          >
            <option value="all">Semua Peran</option>
            <option value="administrator">Administrator</option>
            <option value="bendahara">Bendahara</option>
            <option value="komite">Komite Sekolah</option>
            <option value="siswa">Siswa</option>
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2.5 px-3">Username</th>
              <th className="py-2.5 px-3">Nama Lengkap</th>
              <th className="py-2.5 px-3">Email</th>
              <th className="py-2.5 px-3">Peran</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  Tidak ada akun pengguna yang sesuai filter.
                </td>
              </tr>
            ) : (
              filteredUsers.map((u) => {
                const isSelf = u.id === currentUser.id;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                      {u.username}
                      {isSelf && (
                        <span className="ml-1.5 text-[10px] font-sans font-semibold text-emerald-700">
                          (Anda)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{u.displayName}</td>
                    <td className="py-2.5 px-3 text-slate-600">{u.email || '-'}</td>
                    <td className="py-2.5 px-3 font-semibold text-emerald-800 whitespace-nowrap">
                      {ROLE_LABELS[u.role] || u.role}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          u.isActive ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {u.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit akun ${u.username}`}
                          onClick={() => openEditModal(u)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={isSelf || togglingId === u.id}
                          aria-label={`${u.isActive ? 'Nonaktifkan' : 'Aktifkan'} akun ${u.username}`}
                          onClick={() => handleToggleActive(u)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Power className="w-3 h-3" />
                          {u.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        <button
                          type="button"
                          disabled={isSelf}
                          aria-label={`Hapus akun ${u.username}`}
                          onClick={() => setDeletingUser(u)}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Edit User Modal */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingEdit) {
              setEditingUser(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-user-modal-title"
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 id="edit-user-modal-title" className="text-base font-bold text-slate-900">
                  Edit Akun Pengguna
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perbarui informasi akun, peran akses, email login Google, atau atur ulang password.
                </p>
              </div>
              <button
                type="button"
                disabled={savingEdit}
                aria-label="Tutup dialog edit akun"
                onClick={() => setEditingUser(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                <X className="w-3.5 h-3.5" />
                Tutup
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-user-username" className="block text-xs font-semibold text-slate-700 mb-1">
                    Username
                  </label>
                  <input
                    id="edit-user-username"
                    required
                    type="text"
                    value={editForm.username}
                    onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="edit-user-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Lengkap
                  </label>
                  <input
                    id="edit-user-name"
                    required
                    type="text"
                    value={editForm.displayName}
                    onChange={(e) => setEditForm({ ...editForm, displayName: e.target.value })}
                    className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="edit-user-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Google (Opsional)
                </label>
                <input
                  id="edit-user-email"
                  type="email"
                  placeholder="Kosongkan jika tidak menggunakan login Google"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-user-role" className="block text-xs font-semibold text-slate-700 mb-1">
                    Peran
                  </label>
                  <select
                    id="edit-user-role"
                    value={editForm.role}
                    disabled={editingUser.id === currentUser.id}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        role: e.target.value as UserRole,
                        studentId: e.target.value === 'siswa' ? editForm.studentId : '',
                      })
                    }
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
                  >
                    <option value="administrator">Administrator</option>
                    <option value="bendahara">Bendahara</option>
                    <option value="komite">Komite Sekolah</option>
                    <option value="siswa">Siswa</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-user-status" className="block text-xs font-semibold text-slate-700 mb-1">
                    Status Akun
                  </label>
                  <select
                    id="edit-user-status"
                    value={editForm.isActive ? 'active' : 'inactive'}
                    disabled={editingUser.id === currentUser.id}
                    onChange={(e) =>
                      setEditForm({ ...editForm, isActive: e.target.value === 'active' })
                    }
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
                  >
                    <option value="active">Aktif</option>
                    <option value="inactive">Nonaktif</option>
                  </select>
                </div>
              </div>

              {editForm.role === 'siswa' && (
                <div>
                  <label htmlFor="edit-user-student" className="block text-xs font-semibold text-slate-700 mb-1">
                    Tautkan Data Siswa
                  </label>
                  <select
                    id="edit-user-student"
                    value={editForm.studentId}
                    onChange={(e) => setEditForm({ ...editForm, studentId: e.target.value })}
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="">-- Tidak Ditautkan --</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName} ({s.className})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="edit-user-password" className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Baru (Opsional — kosongkan jika tidak ingin mengubah)
                </label>
                <div className="relative">
                  <input
                    id="edit-user-password"
                    type={showEditPassword ? 'text' : 'password'}
                    minLength={6}
                    placeholder="Minimal 6 karakter"
                    value={editForm.password}
                    onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                    className="w-full h-10 rounded-lg border border-slate-300 pl-3 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showEditPassword ? 'Sembunyikan password edit' : 'Lihat password edit'}
                    onClick={() => setShowEditPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                  >
                    {showEditPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingBusy) {
              setDeletingUser(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-user-modal-title"
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h4 id="delete-user-modal-title" className="text-base font-bold text-slate-900">
              Hapus Akun Pengguna?
            </h4>
            <p className="mt-2 text-sm text-slate-600">
              Akun <span className="font-semibold text-slate-900">{deletingUser.username}</span> (
              {deletingUser.displayName} · {ROLE_LABELS[deletingUser.role]}) akan dihapus permanen
              dan tidak dapat digunakan lagi untuk login.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingUser(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingBusy ? 'Menghapus...' : 'Ya, Hapus Akun'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
