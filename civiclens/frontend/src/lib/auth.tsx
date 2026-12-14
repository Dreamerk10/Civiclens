import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError, api, token } from "./api";
import type { User } from "./types";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

const USER_KEY = "civiclens.user";

/** Saved copy of the logged-in user, so the app can open without internet. */
function savedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function saveUser(u: User) {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(u));
  } catch {
    /* storage full or unavailable */
  }
}

function forgetUser() {
  try {
    localStorage.removeItem(USER_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!token.get());

  useEffect(() => {
    if (!token.get()) return;
    api
      .me()
      .then((u) => {
        saveUser(u);
        setUser(u);
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 401) {
          // Server says the login is really invalid.
          token.clear();
          forgetUser();
        } else {
          // No internet or server problem: stay logged in with the saved user.
          const saved = savedUser();
          if (saved) setUser(saved);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      forgetUser();
      setUser(null);
    };
    window.addEventListener("civiclens:unauthorized", onUnauthorized);
    return () => window.removeEventListener("civiclens:unauthorized", onUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    token.set(res.access_token);
    saveUser(res.user);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const res = await api.register(name, email, password);
    token.set(res.access_token);
    saveUser(res.user);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    token.clear();
    forgetUser();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout }), [user, loading, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}