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
    <div className="grid min-h-screen grid-cols-1 bg-white lg:grid-cols-12">
      {/* Left Brand Architecture Panel (obsidian charcoal matching sidebar) */}
      <aside className="hidden flex-col justify-between border-r border-rail-border bg-rail p-10 text-zinc-300 lg:col-span-5 lg:flex xl:p-14">
        <div className="flex items-center gap-3">
          <img src={logoMark} alt="Eternals" className="h-8 w-8" />
          <div className="leading-none">
            <span className="block text-[16px] font-semibold tracking-[-0.02em] text-white">
              Eternals
            </span>
            <span className="mt-1 block text-[10.5px] text-zinc-500">
              Document Management &amp; Verification
            </span>
          </div>
        </div>

        <div className="max-w-sm">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-seal">
            Enterprise Audit Platform
          </p>
          <h2 className="mt-3 text-[26px] font-semibold leading-[1.2] tracking-[-0.025em] text-white">
            Structured verification for every document entering your workspace.
          </h2>
          <p className="mt-3.5 text-[13px] leading-relaxed text-zinc-400">
            Automated classification, invoice arithmetic validation, SHA-256 duplicate detection,
            sensitive-data masking, and auditable human verification in one unified workspace.
          </p>
          <dl className="mt-8 divide-y divide-rail-border border-y border-rail-border text-[12px]">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-zinc-500">Deduplication</dt>
              <dd className="font-mono text-zinc-200">SHA-256 + similarity</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-zinc-500">Sensitive fields</dt>
              <dd className="font-mono text-zinc-200">Auto-masked on display</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-zinc-500">Audit trail</dt>
              <dd className="font-mono text-zinc-200">PostgreSQL persisted</dd>
            </div>
          </dl>
        </div>

        <p className="text-[11px] text-zinc-600">© 2026 Eternals · All rights reserved</p>
      </aside>

      {/* Right Sign-In Form */}
      <main className="flex flex-col items-center justify-center px-6 py-12 lg:col-span-7">
        <div className="w-full max-w-[380px]">
          <div className="mb-7 flex items-center gap-2.5 lg:hidden">
            <img src={logoMark} alt="Eternals" className="h-8 w-8" />
            <span className="text-[17px] font-semibold tracking-[-0.02em] text-zinc-950">Eternals</span>
          </div>

          <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-zinc-950">
            {mode === 'login' ? 'Sign in to your workspace' : 'Create your account'}
          </h1>
          <p className="mt-1 text-[12.5px] text-zinc-500">
            {mode === 'login'
              ? 'Enter your credentials to access your documents and review queue.'
              : 'Get started with an isolated Eternals document workspace.'}
          </p>

          <div className="mb-6 mt-6 flex gap-6 border-b border-zinc-200">
            {(['login', 'register'] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setMode(item);
                  setError('');
                }}
                className={cn(
                  '-mb-px border-b-2 pb-2.5 text-[12.5px] font-medium transition-colors',
                  mode === item
                    ? 'border-zinc-950 text-zinc-950'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800',
                )}
              >
                {item === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-fullname" className="label">
                  Full name
                </label>
                <input
                  id="auth-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  className="input h-9 w-full"
                  autoComplete="name"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="label">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="input h-9 w-full"
                autoComplete="email"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="label">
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
                className="input h-9 w-full"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-[4px] border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] text-red-800">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-[4px] bg-zinc-900 px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-55"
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

          <div className="mt-6 flex items-center gap-1.5 border-t border-zinc-100 pt-4 text-[11px] text-zinc-500">
            <ShieldCheck size={13} className="text-emerald-600" />
            <span>Documents are isolated per authenticated account.</span>
          </div>
        </div>
      </main>
    </div>
  );
}
