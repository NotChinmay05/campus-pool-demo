import { create } from 'zustand';
import type { AuthSession, Profile } from '@campus-pool/shared';
import {
  clearStoredSession,
  loadStoredSession,
  saveStoredSession,
} from './session-storage';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  status: AuthStatus;
  accessToken: string | null;
  refreshToken: string | null;
  accessExpiresInS: number;
  user: Profile | null;
  hydrate: () => Promise<void>;
  setSession: (session: AuthSession) => Promise<void>;
  setUser: (user: Profile) => void;
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'loading',
  accessToken: null,
  refreshToken: null,
  accessExpiresInS: 0,
  user: null,

  async hydrate() {
    try {
      const session = await loadStoredSession();
      if (session) {
        set({
          status: 'signedIn',
          accessToken: session.accessToken,
          refreshToken: session.refreshToken,
          accessExpiresInS: session.accessExpiresInS,
          user: session.user,
        });
      } else {
        set({ status: 'signedOut' });
      }
    } catch {
      set({ status: 'signedOut' });
    }
  },

  async setSession(session) {
    await saveStoredSession(session);
    set({
      status: 'signedIn',
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      accessExpiresInS: session.accessExpiresInS,
      user: session.user,
    });
  },

  setUser(user) {
    const { accessToken, refreshToken, accessExpiresInS, status } = get();
    set({ user });
    if (status === 'signedIn' && accessToken && refreshToken) {
      void saveStoredSession({ accessToken, refreshToken, accessExpiresInS, user });
    }
  },

  async signOut() {
    await clearStoredSession();
    set({
      status: 'signedOut',
      accessToken: null,
      refreshToken: null,
      accessExpiresInS: 0,
      user: null,
    });
  },
}));
