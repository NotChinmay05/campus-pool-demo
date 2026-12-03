import * as SecureStore from 'expo-secure-store';
import { authSessionSchema, type AuthSession } from '@campus-pool/shared';

const SESSION_KEY = 'campus-pool.session.v1';

/** Tokens live only in SecureStore (never AsyncStorage or plain files). */
export async function loadStoredSession(): Promise<AuthSession | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = authSessionSchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function saveStoredSession(session: AuthSession): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

export async function clearStoredSession(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
