import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { SMS_ENABLED } from '../config';
import * as api from './api';
import * as db from './db';

/**
 * PaisaDuniya Plus. Only the directly installed app sells it: Google Play requires its own billing for digital
 * subscriptions, so the Play build (no SMS) neither shows prices nor locks anything.
 */
export interface PlanState { offered?: boolean; enabled: boolean; premiumUntil: number | null; expiredAt?: number | null; plans: { id: string; label: string; amount: number }[] }
const NONE: PlanState = { enabled: false, premiumUntil: null, plans: [] };
const Ctx = createContext<{ plan: PlanState; locked: boolean; refresh: () => Promise<PlanState> }>({ plan: NONE, locked: false, refresh: async () => NONE });

export function PlanProvider({ children }: { children: React.ReactNode }) {
  const [plan, setPlan] = useState<PlanState>(NONE);
  const refresh = useCallback(async () => {
    if (!SMS_ENABLED || !(await api.getToken())) { setPlan(NONE); return NONE; }
    const token = await api.getToken();
    const next = await api.checkPlan();
    if ((await api.getToken()) !== token) return NONE; // signed out while we were asking
    setPlan(next);
    await db.setMeta('plan', JSON.stringify(next));
    return next;
  }, []);
  useEffect(() => {
    if (!SMS_ENABLED) return;
    // Cached first, so a paid user is not locked out while offline.
    db.getMeta('plan').then((c) => { if (c) setPlan(JSON.parse(c)); }).catch(() => {}).finally(() => { refresh().catch(() => {}); });
    // Coming back from the payment page is the moment to look again.
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refresh().catch(() => {}); });
    return () => sub.remove();
  }, [refresh]);
  // Nothing is locked until it can actually be bought (`enabled`).
  const locked = plan.enabled && !(plan.premiumUntil && plan.premiumUntil > Date.now());
  return <Ctx.Provider value={{ plan, locked, refresh }}>{children}</Ctx.Provider>;
}
export const usePlan = () => useContext(Ctx);
