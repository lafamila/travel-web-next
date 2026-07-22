"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { forceRefreshTravelSession, getMe, logout as endSession, startLogin } from "@/lib/api";
import type { TravelUserInterface } from "@/lib/types";

interface AuthContextValue {
  user: TravelUserInterface | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<TravelUserInterface | null>;
  forceRefresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<TravelUserInterface | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const nextUser = await getMe();
      setUser(nextUser);
      return nextUser;
    } catch {
      setUser(null);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Restore the server-owned cookie session on first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  const login = useCallback(async () => {
    const { authorizeUrl } = await startLogin();
    window.location.assign(authorizeUrl);
  }, []);

  const forceRefresh = useCallback(async () => {
    setUser(await forceRefreshTravelSession());
  }, []);

  const logout = useCallback(async () => {
    await endSession();
    setUser(null);
    window.location.assign("/login");
  }, []);

  const value = useMemo(() => ({ user, isLoading, isAuthenticated: Boolean(user), login, logout, refresh, forceRefresh }), [user, isLoading, login, logout, refresh, forceRefresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
