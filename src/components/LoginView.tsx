import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import type { SchoolProfile, UserRole } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginViewProps {
  schoolProfile: SchoolProfile;
  demoMode: boolean;
  onLogin: (role: UserRole, username: string, password: string) => Promise<void>;
  onGoogleLogin: () => Promise<void>;
}

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; hint: string }> = [
  { value: 'administrator', label: 'Administrator', hint: 'Akses penuh sistem, pengguna, & audit' },
  { value: 'bendahara', label: 'Bendahara', hint: 'Transaksi, tagihan, buku induk, & laporan' },
  { value: 'siswa', label: 'Siswa', hint: 'Tagihan, riwayat, & bukti bayar pribadi' },
  { value: 'komite', label: 'Komite Sekolah', hint: 'Pengawasan laporan keuangan (Read Only)' },
];

const DEMO_ACCOUNTS: Array<{
  role: UserRole;
  label: string;
  username: string;
  password: string;
}> = [
  { role: 'administrator', label: 'Demo Admin', username: 'admin', password: 'AdminAlIkhlash2026!' },
  { role: 'bendahara', label: 'Demo Bendahara', username: 'bendahara', password: 'Bendahara2026!' },
  { role: 'siswa', label: 'Demo Siswa', username: '0142881002', password: 'Siswa2026!' },
  { role: 'komite', label: 'Demo Komite', username: 'komite', password: 'Komite2026!' },
];

export const LoginView: React.FC<LoginViewProps> = ({
  schoolProfile,
  demoMode,
  onLogin,
  onGoogleLogin,
}) => {
  const [role, setRole] = useState<UserRole>('bendahara');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Username / User ID dan password wajib diisi.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await onLogin(role, username.trim(), password);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoFill = (demo: (typeof DEMO_ACCOUNTS)[number]) => {
    setRole(demo.role);
    setUsername(demo.username);
    setPassword(demo.password);
    setError('');
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      await onGoogleLogin();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Login Google gagal atau dibatalkan.');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between">
      <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm items-stretch">
          {/* Left Institutional Panel */}
          <div className="lg:col-span-5 bg-emerald-900 text-white p-8 sm:p-10 flex flex-col justify-between relative overflow-hidden">
            <div
              aria-hidden="true"
              className="absolute inset-0 opacity-15 pointer-events-none"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 20% 20%, #F59E0B 0%, transparent 45%), radial-gradient(circle at 85% 80%, #10B981 0%, transparent 50%)',
              }}
            />
            <div className="relative z-10">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-xl bg-white p-1.5 shrink-0 flex items-center justify-center border border-emerald-200/40">
                  <img
                    src={
                      schoolProfile.logoUrl ||
                      '/src/assets/images/school_crest_al_ikhlash_1796809396541.jpg'
                    }
                    alt="Logo SD Islam Tahfizhul Qur'an Al Ikhlash"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain rounded-lg"
                  />
                </div>
                <div>
                  <p className="text-xs font-semibold tracking-wider text-amber-300">
                    SIAK AL IKHLASH
                  </p>
                  <h1 className="text-lg font-bold leading-snug text-white">
                    {schoolProfile.name}
                  </h1>
                </div>
              </div>

              <p className="mt-8 text-2xl sm:text-[26px] font-bold leading-tight text-white [text-wrap:balance]">
                Transparan, Amanah, Tertib, dan Profesional dalam Mengelola Keuangan Sekolah.
              </p>
              <p className="mt-4 text-sm text-emerald-100/90 leading-relaxed">
                Sistem informasi terpadu untuk pencatatan pemasukan, tagihan siswa, pengeluaran
                operasional, kuitansi digital, pengingat WhatsApp, dan pelaporan komite sekolah.
              </p>
            </div>

            <div className="relative z-10 mt-8 pt-6 border-t border-emerald-800 space-y-2 text-xs text-emerald-100">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-300 shrink-0" />
                <span>Kontrol Akses Berbasis Peran (RBAC) & Audit Trail</span>
              </div>
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-amber-300 shrink-0" />
                <span>
                  Tahun Pelajaran Aktif: {schoolProfile.activeAcademicYear} · Semester{' '}
                  {schoolProfile.activeSemester}
                </span>
              </div>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
            <div className="flex items-center justify-between gap-4 mb-6">
              <div>
                <h2 className="text-2xl font-bold text-slate-900">Masuk ke SIAK AL IKHLASH</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Pilih jenis pengguna dan masukkan kredensial akun Anda.
                </p>
              </div>
              <PWAInstallButton compact />
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-role"
                  className="block text-sm font-semibold text-slate-700 mb-1.5"
                >
                  Jenis Pengguna
                </label>
                <select
                  id="login-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} — {opt.hint}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="login-username"
                  className="block text-sm font-semibold text-slate-700 mb-1.5"
                >
                  Username / User ID {role === 'siswa' ? '(NISN)' : ''}
                </label>
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={role === 'siswa' ? 'Masukkan NISN siswa' : 'Masukkan username'}
                  className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-semibold text-slate-700 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password"
                    className="w-full h-11 rounded-lg border border-slate-300 bg-white pl-3.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                {loading ? 'Memverifikasi...' : 'Login'}
              </button>
            </form>

            {/* Google Sign-In for Firebase + Google Workspace */}
            <div className="mt-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-xs text-slate-400">atau masuk dengan Google Workspace</span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
                className="gsi-material-button inline-flex items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-5 h-11 w-full text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-60"
              >
                <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="w-5 h-5 shrink-0">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>{googleLoading ? 'Menghubungkan Google...' : 'Sign in with Google'}</span>
              </button>
            </div>

            {demoMode && (
              <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
                <p className="text-xs font-semibold text-emerald-900">
                  Mode Demo Pengujian Aktif — Pilih Akun Contoh untuk Mengisi Form:
                </p>
                <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {DEMO_ACCOUNTS.map((demo) => (
                    <button
                      key={demo.role}
                      type="button"
                      onClick={() => handleDemoFill(demo)}
                      className="rounded-md border border-emerald-300 bg-white px-2.5 py-2 text-xs font-medium text-emerald-900 hover:bg-emerald-100 transition-colors whitespace-nowrap"
                    >
                      {demo.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-6 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
              <span>Lupa password? Silakan hubungi Bendahara Sekolah.</span>
              <span>NPSN {schoolProfile.npsn}</span>
            </div>
          </div>
        </div>
      </div>

      <footer className="py-4 px-6 text-center text-xs text-slate-500 border-t border-slate-200 bg-white">
        {schoolProfile.name} · {schoolProfile.address}, {schoolProfile.city} · Telp{' '}
        {schoolProfile.phone}
      </footer>
    </div>
  );
};
