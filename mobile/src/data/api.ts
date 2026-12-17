import * as SecureStore from 'expo-secure-store';
import { redactForUpload, type Transaction } from '@upi/core';
import { API_URL } from '../config';

const TOKEN_KEY = 'paisa.token.v1';

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export const getToken = async () => { try { return await SecureStore.getItemAsync(TOKEN_KEY); } catch { return null; } };
export const setToken = (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t);
export const clearToken = () => SecureStore.deleteItemAsync(TOKEN_KEY);

/** Told when the server no longer accepts this phone's session (signed out everywhere, password reset, suspended). */
const expiredListeners = new Set<() => void>();
export function onSessionExpired(f: () => void): () => void {
  expiredListeners.add(f);
  return () => { expiredListeners.delete(f); };
}

async function call<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20_000);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const sent = auth ? await getToken() : null;
    if (sent) headers.Authorization = `Bearer ${sent}`;
    let res: Response;
    try {
      res = await fetch(`${API_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
    } catch {
      throw new ApiError("Can't reach the PaisaDuniya server. Check your internet connection and try again.", 0);
    }
    const data = await res.json().catch(() => ({}));
    // A wrong current password is also a 401; sign-out and delete already clear the session themselves.
    const ownExit = path === '/me/password' || path === '/auth/logout' || (method === 'DELETE' && path === '/me');
    if (res.status === 401 && sent && !ownExit && (await getToken()) === sent) {
      await clearToken().catch(() => {});
      expiredListeners.forEach((f) => f());
    }
    if (!res.ok) throw new ApiError((data as { error?: string }).error ?? `Server error (${res.status})`, res.status);
    return data as T;
  } finally { clearTimeout(timer); }
}

export interface AuthUser { id: string; name: string; contact: string; email: string | null; phone: string | null; emailVerified: boolean; avatar: string | null }
export interface AuthResult { token: string; user: AuthUser }
export interface OtpSent { ok: true; email: string; expiresInSec: number }

// Sign-up: details + emailed code → account is only created when the code is verified.
export const registerStart = (name: string, email: string, phone: string, password: string) => call<OtpSent>('POST', '/auth/register/start', { name, email, phone: phone || undefined, password }, false);
export const registerResend = (email: string) => call<OtpSent>('POST', '/auth/register/resend', { email }, false);
export const registerVerify = (email: string, otp: string) => call<AuthResult>('POST', '/auth/register/verify', { email, otp }, false);
export const login = (contact: string, password: string) => call<AuthResult>('POST', '/auth/login', { contact, password }, false);
export const forgotPassword = (email: string) => call<OtpSent>('POST', '/auth/forgot', { email }, false);
export const resetPassword = (email: string, otp: string, password: string) => call<{ ok: true }>('POST', '/auth/reset', { email, otp, password }, false);
export const sendFeedback = (f: { category: string; rating: number | null; message: string; appVersion: string; device: string }) => call<{ ok: true }>('POST', '/feedback', f);
export const logoutAll = () => call<{ ok: true }>('POST', '/me/logout-all');
export const logout = () => call<{ ok: true }>('POST', '/auth/logout');
export const deleteAccount = () => call<{ ok: true }>('DELETE', '/me');
export const me = () => call<{ user: AuthUser; transactionCount: number }>('GET', '/me');

// Profile
export const updateProfile = (patch: { name?: string; phone?: string }) => call<{ user: AuthUser }>('PATCH', '/me', patch);
export const changeEmailStart = (email: string) => call<OtpSent>('POST', '/me/email/start', { email });
export const changeEmailVerify = (otp: string) => call<{ user: AuthUser }>('POST', '/me/email/verify', { otp });
export const changePassword = (current: string, next: string) => call<{ ok: true }>('POST', '/me/password', { current, next });
export const setAvatar = (image: string) => call<{ user: AuthUser }>('PUT', '/me/avatar', { image });
export const removeAvatar = () => call<{ user: AuthUser }>('DELETE', '/me/avatar');

const CHUNK = 500;
/** Idempotent upsert of every transaction (server keeps one row per id), plus explicit deletions. */
export async function pushTransactions(txns: Transaction[], deleteIds: string[] = []): Promise<void> {
  // The server takes at most 1000 of each per request; every deletion has to go, not only the first batch.
  for (let i = 0, d = 0; i === 0 || i < txns.length || d < deleteIds.length; i += CHUNK, d += CHUNK) {
    await call('POST', '/transactions/sync', { transactions: txns.slice(i, i + CHUNK).map(redactForUpload), deleteIds: deleteIds.slice(d, d + CHUNK) });
  }
}
export const pullTransactions = () => call<{ total: number; transactions: Transaction[] }>('GET', '/transactions?limit=20000');

// PaisaDuniya Plus
export const checkPlan = () => call<import('./plan').PlanState>('POST', '/billing/check');
export const startPayment = (plan: string, phone: string) => call<{ url: string }>('POST', '/billing/start', { plan, phone });
