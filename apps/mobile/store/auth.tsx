import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthTokens, MeResponse } from '@campus-pool/shared';
import {
  clearTokens,
  getRefreshToken,
  loadTokens,
  setTokens,
  setUnauthorizedHandler,
} from '../lib/api';
import { mobileApi } from '../lib/endpoints';
import { disconnectSocket } from '../lib/socket';

type AuthStatus = 'loading' | 'signed_out' | 'signed_in';

interface AuthContextValue {
  status: AuthStatus;
  user: MeResponse | null;
  verified: boolean;
  riderVerified: boolean;
  signIn: (tokens: AuthTokens) => Promise<MeResponse>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<MeResponse | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<MeResponse | null>(null);

  const refreshMe = useCallback(async () => {
    try {
      const me = await mobileApi.me();
      setUser(me);
      setStatus('signed_in');
      return me;
    } catch {
      setUser(null);
      setStatus('signed_out');
      return null;
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setStatus('signed_out');
      disconnectSocket();
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadTokens();
      const me = await refreshMe();
      if (cancelled) return;
      if (!me) setStatus('signed_out');
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshMe]);

  const signIn = useCallback(async (tokens: AuthTokens) => {
    await setTokens(tokens);
    const me = await mobileApi.me();
    setUser(me);
    setStatus('signed_in');
    return me;
  }, []);

  const signOut = useCallback(async () => {
    const refresh = getRefreshToken();
    try {
      await mobileApi.logout(refresh ?? undefined);
    } catch {
      // Local sign-out must work even when the network is unavailable.
    }
    await clearTokens();
    disconnectSocket();
    setUser(null);
    setStatus('signed_out');
  }, []);

  const verified = !!user && (user.status === 'VERIFIED_PASSENGER' || user.status === 'VERIFIED_RIDER');
  const riderVerified =
    !!user &&
    (user.verification_tier === 'RIDER' || user.rider_status === 'APPROVED' || user.status === 'VERIFIED_RIDER');

  const value = useMemo(
    () => ({ status, user, verified, riderVerified, signIn, signOut, refreshMe }),
    [status, user, verified, riderVerified, signIn, signOut, refreshMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
