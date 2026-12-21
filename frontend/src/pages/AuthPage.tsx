import { useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, ArrowRight, Loader2, ShieldCheck } from 'lucide-react';
import logoMark from '../assets/logo.svg';
import { useApp } from '../hooks/useApp';
import { cn } from '../utils/cn';

export default function AuthPage() {
  const { login, register } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        if (!fullName.trim()) {
          setError('Please enter your full name.');
          setSubmitting(false);
          return;
        }
        await register(fullName.trim(), email.trim(), password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src={logoMark} alt="Eternals" className="h-11 w-11" />
          <h1 className="mt-3 text-[24px] font-bold tracking-[-0.03em] text-slate-900">Eternals</h1>
          <p className="mt-1 text-[12px] text-slate-500">
            AI Document Intelligence &amp; Verification Platform
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 grid grid-cols-2 rounded-md border border-slate-200 bg-slate-50 p-0.5">
            {(['login', 'register'] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setMode(item);
                  setError('');
                }}
                className={cn(
                  'h-8 rounded-[5px] text-[12px] font-semibold transition',
                  mode === item
                    ? 'bg-ink text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-800',
                )}
              >
                {item === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-fullname" className="block text-[11.5px] font-semibold text-slate-700">
                  Full name
                </label>
                <input
                  id="auth-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  className="input mt-1 w-full"
                  autoComplete="name"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-[11.5px] font-semibold text-slate-700">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="input mt-1 w-full"
                autoComplete="email"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-[11.5px] font-semibold text-slate-700">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter your password'}
                className="input mt-1 w-full"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] text-red-700">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-ink px-4 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  {mode === 'login' ? 'Signing in...' : 'Creating account...'}
                </>
              ) : (
                <>
                  {mode === 'login' ? 'Sign in to workspace' : 'Create workspace account'}
                  <ArrowRight size={14} />
                </>
              )}
            </button>
          </form>

          <div className="mt-5 flex items-center justify-center gap-1.5 border-t border-slate-100 pt-4 text-[10.5px] text-slate-500">
            <ShieldCheck size={13} className="text-emerald-600" />
            <span>Your documents are isolated per authenticated account.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
