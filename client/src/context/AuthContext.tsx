import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { loginUser } from '../lib/api';
import type { Organization, Staff } from '../types/api';

const STORAGE_KEY = 'slotlock_auth';

interface StoredAuth {
  token: string;
  user: Staff;
  organization: Organization | null;
}

interface AuthContextValue {
  token: string | null;
  user: Staff | null;
  organization: Organization | null;
  isAuthenticated: boolean;
  login: (email: string, password: string, slug?: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readStoredAuth(): StoredAuth | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAuth>;
    if (!parsed.token || !parsed.user?.id) return null;
    return {
      token: parsed.token,
      user: parsed.user,
      organization: parsed.organization ?? null,
    };
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<StoredAuth | null>(() => readStoredAuth());

  const login = useCallback(
    async (email: string, password: string, slug = 'apollo-dental') => {
      const data = await loginUser(email, password, slug);
      const nextAuth: StoredAuth = {
        token: data.token,
        user: data.user,
        organization: data.organization,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextAuth));
      setAuth(nextAuth);
    },
    [],
  );

  const logout = useCallback(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    setAuth(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      token: auth?.token ?? null,
      user: auth?.user ?? null,
      organization: auth?.organization ?? null,
      isAuthenticated: Boolean(auth?.token && auth?.user),
      login,
      logout,
    }),
    [auth, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
