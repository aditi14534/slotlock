import { useState, type FormEvent } from 'react';
import { AlertCircle, Building2, Loader2, Lock, Mail, ShieldCheck, Stethoscope } from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const DEMO_ACCOUNTS = [
  {
    label: 'Clinic Owner (Dr. Aditi)',
    role: 'OWNER',
    slug: 'apollo-dental',
    email: 'aditi@apollo.com',
    password: 'Password@123',
  },
  {
    label: 'Dr. Rohan Sharma',
    role: 'STAFF',
    slug: 'apollo-dental',
    email: 'rohan@apollo.com',
    password: 'Password@123',
  },
] as const;

export function LoginPage() {
  const { isAuthenticated, login } = useAuth();
  const navigate = useNavigate();

  const [slug, setSlug] = useState('apollo-dental');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      await login(email.trim(), password, slug.trim().toLowerCase());
      navigate('/dashboard', { replace: true });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Invalid clinic credentials. Please try again.';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  function applyDemoAccount(account: (typeof DEMO_ACCOUNTS)[number]) {
    setSlug(account.slug);
    setEmail(account.email);
    setPassword(account.password);
    setError(null);
  }

  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-12 sm:px-6">
      <div className="overflow-hidden rounded-2xl border border-zinc-800/90 bg-[#09090E] shadow-xl shadow-black/50">
        <div className="border-b border-indigo-500/30 bg-gradient-to-r from-[#0A0818] via-indigo-950/70 to-black px-6 py-6 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-950/60">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-zinc-100">Clinic Staff Portal</h1>
              <p className="text-xs text-zinc-300">
                Sign in to manage appointments and live slot holds
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label htmlFor="slug" className="block text-xs font-medium text-zinc-300">
              Clinic Slug
            </label>
            <div className="relative mt-1">
              <Building2 className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input
                id="slug"
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="apollo-dental"
                className="w-full rounded-xl border border-zinc-800 bg-black py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25"
              />
            </div>
          </div>

          <div>
            <label htmlFor="email" className="block text-xs font-medium text-zinc-300">
              Staff Email
            </label>
            <div className="relative mt-1">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="rohan@apollo.com"
                className="w-full rounded-xl border border-zinc-800 bg-black py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-medium text-zinc-300">
              Password
            </label>
            <div className="relative mt-1">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-zinc-800 bg-black py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-xs text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-950/60 transition hover:from-indigo-500 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Signing In...
              </>
            ) : (
              'Sign In to Dashboard'
            )}
          </button>

          <div className="border-t border-zinc-800/90 pt-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Quick-Fill Demo Credentials
            </p>
            <div className="mt-2.5 grid gap-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => applyDemoAccount(account)}
                  className="flex items-center justify-between rounded-xl border border-zinc-800/90 bg-black px-3 py-2 text-left text-xs transition hover:border-indigo-500/40 hover:bg-indigo-500/10"
                >
                  <span className="flex items-center gap-2 font-medium text-zinc-200">
                    <Stethoscope className="h-3.5 w-3.5 text-indigo-400" />
                    {account.label}
                  </span>
                  <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                    {account.role}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
