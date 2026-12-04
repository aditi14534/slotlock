import { CalendarCheck, LayoutDashboard, Lock, LogIn, LogOut } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const { isAuthenticated, user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-black/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          to="/c/apollo-dental"
          className="flex items-center gap-2.5 text-zinc-100 transition hover:opacity-85"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-950/60">
            <Lock className="h-4 w-4" />
          </span>
          <div className="leading-tight">
            <span className="block text-base font-bold tracking-tight">SlotLock</span>
            <span className="block text-[11px] font-medium text-zinc-400">
              Atomic Appointment Booking
            </span>
          </div>
        </Link>

        <nav className="flex items-center gap-2.5 sm:gap-3">
          <Link
            to="/c/apollo-dental"
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-300 transition hover:bg-zinc-900 hover:text-zinc-100"
          >
            <CalendarCheck className="h-4 w-4 text-indigo-400" />
            <span className="hidden sm:inline">Demo Clinic</span>
          </Link>

          {isAuthenticated && user ? (
            <>
              <div className="hidden items-center gap-2 rounded-full border border-zinc-800/90 bg-zinc-950 px-3 py-1 text-xs md:flex">
                <span className="font-semibold text-zinc-100">{user.name}</span>
                <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-300">
                  {user.role}
                </span>
              </div>

              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 px-3 py-2 text-sm font-medium text-white shadow-lg shadow-indigo-950/60 transition hover:from-indigo-500 hover:to-violet-500"
              >
                <LayoutDashboard className="h-4 w-4" />
                <span>Dashboard</span>
              </Link>

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800/90 bg-zinc-950 px-3 py-2 text-sm font-medium text-zinc-300 transition hover:border-indigo-500/40 hover:text-zinc-100"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 px-3.5 py-2 text-sm font-medium text-white shadow-lg shadow-indigo-950/60 transition hover:from-indigo-500 hover:to-violet-500"
            >
              <LogIn className="h-4 w-4" />
              <span>Clinic Staff Login</span>
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
