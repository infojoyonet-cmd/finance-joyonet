import React, { useState } from 'react';
import { Lock, ShieldCheck, UserPlus, LogIn, Building2 } from 'lucide-react';
import { AppearanceConfig, apiFetch, setSessionToken } from '../lib/api.ts';

export interface UserSessionInfo {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: 'SUPERADMIN' | 'OWNER' | 'ADMIN_KEUANGAN' | 'KASIR';
  permissions: Record<string, boolean>;
}

interface AuthScreenProps {
  initialized: boolean;
  branding?: AppearanceConfig;
  sessionNotice?: string | null;
  onAuthenticated: (user: UserSessionInfo) => void;
}

export default function AuthScreen({ initialized, branding, sessionNotice, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'bootstrap' | 'login'>(initialized ? 'login' : 'bootstrap');
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ username, email, full_name: fullName, password }),
      });
      setSessionToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Gagal membuat akun Superadmin.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setSessionToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Login gagal. Periksa username/email dan kata sandi.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-center items-center p-6 transition-colors">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6 pb-5 border-b border-slate-100 dark:border-slate-800">
          {branding?.company_logo_data_url ? (
            <img
              src={branding.company_logo_data_url}
              alt={branding.company_name}
              className="w-10 h-10 rounded-lg object-contain bg-white border border-slate-200 p-0.5 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
          )}
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-white leading-tight">
              {branding?.app_name || 'Joyonet Ledger'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {branding?.app_tagline || 'Sistem Keuangan & Akuntansi ISP'} · {branding?.company_name || 'Perwira Media'}
            </p>
          </div>
        </div>

        {mode === 'bootstrap' ? (
          <form onSubmit={handleBootstrap} className="space-y-4">
            <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 mb-1">
                <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                Aktivasi Pertama Sistem
              </div>
              Belum ada akun Superadmin terdaftar. Buat akun Superadmin utama untuk mengelola konfigurasi Tripay, COA, pengguna, dan pembukuan.
            </div>

            {error && (
              <div className="bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-700 dark:text-rose-300 text-xs rounded-lg p-3">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Lengkap</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Contoh: Direktur Keuangan"
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="superadmin"
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@perwiramedia.id"
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kata Sandi (min. 8 karakter)</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-blue-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-slate-900 dark:bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              {loading ? 'Memproses...' : 'Buat Akun Superadmin & Masuk'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Masuk ke Sistem Keuangan</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Gunakan username atau email terdaftar sesuai hak akses Anda.</p>
            </div>

            {sessionNotice && !error && (
              <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs rounded-lg p-3">
                {sessionNotice}
              </div>
            )}

            {error && (
              <div className="bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-700 dark:text-rose-300 text-xs rounded-lg p-3">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Username atau Email</label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="superadmin"
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kata Sandi</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-blue-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-slate-900 dark:bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              {loading ? 'Memverifikasi...' : 'Masuk'}
            </button>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Enkripsi Sesi & Audit Trail Aktif
          </span>
          {!initialized && mode === 'login' && (
            <button onClick={() => setMode('bootstrap')} className="text-slate-900 dark:text-white font-medium hover:underline">
              Aktivasi Superadmin
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
