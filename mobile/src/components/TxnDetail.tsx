import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { CATEGORIES, formatINR, splitShare, type Transaction, PAYMENT_APP_NAMES } from '@upi/core';
import { space, useTheme } from '../theme';
import { bankOf } from '../data/banks';
import { BankBadge } from './BankBadge';
import { Button } from './ui';
import { Field, Muted } from './form';
import { useStore } from '../data/store';
import { validGstin } from '../data/gst';
import { AddTransactionModal } from '../screens/AddTransactionModal';

const APP = { ...PAYMENT_APP_NAMES, unknown: '—' } as const;
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });

/** Bottom sheet with everything we know about one transaction, including the original bank SMS. */
export function TxnDetail({ t: opened, onClose }: { t: Transaction | null; onClose: () => void }) {
  const { colors } = useTheme();
  const { txns, hidden, setHidden, removeTxn, lists, saveList, updateTxn } = useStore();
  const [editing, setEditing] = useState(false);
  const [split, setSplit] = useState<string | null>(null);
  const [inv, setInv] = useState<{ gstin: string; invoiceNo: string; invoiceDate: string; hsn: string; rate: string } | null>(null);
  // Show the stored copy, so an edit is reflected at once.
  const t = opened ? txns.find((x) => x.id === opened.id) ?? hidden.find((x) => x.id === opened.id) ?? opened : null;
  if (!t) return null;
  const bank = bankOf(t);
  const cat = CATEGORIES.find((c) => c.id === t.categoryId);
  const credit = t.direction === 'credit';
  const sms = t.originals.map((o) => o.payload as { body?: string; address?: string }).find((p) => p?.body);
  const row = (k: string, v: string) => !v || v === '—' ? null : (
    <View style={{ flexDirection: 'row', paddingVertical: 11, borderTopWidth: 1, borderTopColor: colors.border }}>
      <Text style={{ width: 112, color: colors.textMuted, fontSize: 13.5 }}>{k}</Text>
      <Text selectable style={{ flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' }}>{v}</Text>
    </View>
  );
  const close = () => { setSplit(null); setInv(null); onClose(); };
  const openInv = () => setInv({ gstin: t.gst?.gstin ?? '', invoiceNo: t.gst?.invoiceNo ?? '', invoiceDate: t.gst?.invoiceDate ?? '', hsn: t.gst?.hsn ?? '', rate: t.gst?.rate === undefined ? '' : String(t.gst.rate) });
  const gstinBad = !!inv?.gstin.trim() && !validGstin(inv.gstin);
  const saveInv = async () => {
    if (!inv || gstinBad) return;
    const g = { gstin: inv.gstin.trim().toUpperCase() || undefined, invoiceNo: inv.invoiceNo.trim() || undefined, invoiceDate: inv.invoiceDate.trim() || undefined, hsn: inv.hsn.trim() || undefined, rate: inv.rate.trim() === '' ? undefined : Math.min(40, Number(inv.rate) || 0) };
    try { await updateTxn(t.id, { gst: Object.values(g).some((v) => v !== undefined) ? g : undefined }); setInv(null); } catch (e) { failed(e); }
  };
  const failed = (e: unknown) => Alert.alert('Could not update the transaction', (e as Error).message);
  const toggleHidden = () => { setHidden(t.id, !t.hidden).then(close).catch(failed); };
  const remove = () => Alert.alert('Remove this transaction?', 'Hide keeps it out of reports and can be undone. Delete removes it for good.', [
    { text: 'Cancel', style: 'cancel' },
    { text: t.hidden ? 'Unhide' : 'Hide', onPress: toggleHidden },
    { text: 'Delete', style: 'destructive', onPress: () => { removeTxn(t.id).then(close).catch(failed); } },
  ]);
  const names = (split ?? '').split(',').map((n) => n.trim()).filter(Boolean);
  const saveSplit = async () => {
    const share = splitShare(t.amountPaise, names.length);
    if (!names.length || !share) return;
    await saveList('debts', [...lists.debts, ...names.map((person, i) => ({ id: `${Date.now()}-${i}`, person, amountPaise: share, owedToMe: true, note: `Split: ${t.merchant}`, settled: false }))]);
    setSplit(null);
    Alert.alert('Added to Debts', `${names.length} ${names.length === 1 ? 'person owes' : 'people owe'} you ${formatINR(share)} each. See Money planner → Debts.`);
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable accessibilityLabel="Close details" onPress={close} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
        <Animated.View entering={SlideInDown.duration(320)} style={{ backgroundColor: colors.card, borderTopLeftRadius: 30, borderTopRightRadius: 30, maxHeight: '88%' }}>
          <Pressable>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, paddingBottom: 36 }}>
              <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: space.lg }} />
              <View style={{ alignItems: 'center', gap: 10 }}>
                <BankBadge bank={bank} size={64} />
                <Text style={{ color: colors.textMuted, fontSize: 13.5, fontWeight: '600' }}>{bank.name}{bank.last4 ? `  ••${bank.last4}` : ''}</Text>
                <Text style={{ color: credit ? colors.income : colors.expense, fontSize: 38, fontWeight: '800', letterSpacing: -1 }}>{credit ? '+' : '−'}{formatINR(t.amountPaise)}</Text>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <View style={{ backgroundColor: (credit ? colors.income : colors.expense) + '22', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99 }}>
                    <Text style={{ color: credit ? colors.income : colors.expense, fontWeight: '800', fontSize: 12.5 }}>{credit ? 'CREDITED' : 'DEBITED'}</Text>
                  </View>
                  <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t.status}</Text>
                </View>
              </View>
              <View style={{ marginTop: space.xl }}>
                {row('To / From', t.merchant)}
                {row('Date & time', when(t.occurredAt))}
                {row('Bank', bank.name)}
                {row('Account', bank.last4 ? `••••${bank.last4}` : '')}
                {row('Paid via', t.paymentApp !== 'unknown' ? APP[t.paymentApp] : t.channel === 'upi' ? 'UPI' : '')}
                {row('Category', cat?.label ?? '')}
                {row('Reference', t.reference ?? '')}
                {row('Supplier GSTIN', t.gst?.gstin ?? '')}
                {row('Invoice no.', [t.gst?.invoiceNo, t.gst?.invoiceDate].filter(Boolean).join(' · '))}
                {row('Source', t.sources.map((s) => (s === 'sms' ? 'Bank SMS' : s === 'notification' ? 'App notification' : s)).join(' + '))}
              </View>
              {sms ? (
                <View style={{ marginTop: space.lg, backgroundColor: colors.cardAlt, borderRadius: 16, padding: 14, gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Ionicons name="chatbubble-ellipses" size={14} color={colors.textMuted} /><Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>ORIGINAL SMS · {sms.address}</Text></View>
                  <Text selectable style={{ color: colors.text, fontSize: 13.5, lineHeight: 20 }}>{sms.body}</Text>
                </View>
              ) : null}
              <View style={{ marginTop: space.xl, gap: 10 }}>
                {split !== null ? (
                  <View style={{ gap: 8 }}>
                    <Field label="Names, separated by commas" value={split} onChangeText={setSplit} autoFocus />
                    <Muted>{names.length ? `${formatINR(splitShare(t.amountPaise, names.length))} each, split between you and ${names.length}.` : 'You are included in the split.'}</Muted>
                    <Button title="Record what they owe" onPress={saveSplit} />
                  </View>
                ) : null}
                {!credit && inv === null && split === null ? <Button title={t.gst?.gstin || t.gst?.invoiceNo ? 'Edit GST invoice details' : 'Add GST invoice details'} variant="ghost" onPress={openInv} /> : null}
                {inv !== null ? (
                  <View style={{ gap: 8 }}>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>GST invoice details</Text>
                    <Field label="Supplier GSTIN (15 characters)" value={inv.gstin} onChangeText={(v) => setInv({ ...inv, gstin: v.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15) })} autoCapitalize="characters" autoCorrect={false} />
                    {gstinBad ? <Text style={{ color: colors.expense, fontSize: 12.5 }}>That is not a valid GSTIN. Check it against the invoice.</Text> : null}
                    <Field label="Invoice number" value={inv.invoiceNo} onChangeText={(v) => setInv({ ...inv, invoiceNo: v })} autoCapitalize="characters" autoCorrect={false} />
                    <Field label="Invoice date (DD-MM-YYYY)" value={inv.invoiceDate} onChangeText={(v) => setInv({ ...inv, invoiceDate: v })} keyboardType="numbers-and-punctuation" />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Field label="HSN/SAC (optional)" value={inv.hsn} onChangeText={(v) => setInv({ ...inv, hsn: v.replace(/\D/g, '').slice(0, 8) })} keyboardType="number-pad" style={{ flex: 1.4 }} />
                      <Field label="GST % (optional)" value={inv.rate} onChangeText={(v) => setInv({ ...inv, rate: v.replace(/[^0-9.]/g, '') })} keyboardType="decimal-pad" style={{ flex: 1 }} />
                    </View>
                    <Muted>Copy these from the supplier’s tax invoice. A code or rate here replaces the category default for this payment only.</Muted>
                    <Button title="Save invoice details" onPress={saveInv} disabled={gstinBad} />
                    <Button title="Cancel" variant="ghost" onPress={() => setInv(null)} />
                  </View>
                ) : null}
                <Button title="Done" onPress={close} />
                <Button title="Edit" variant="ghost" onPress={() => setEditing(true)} />
                {!credit && split === null ? <Button title="Split with others" variant="ghost" onPress={() => setSplit('')} /> : null}
                <Button title={t.hidden ? 'Unhide or delete' : 'Hide or delete'} variant="ghost" onPress={remove} />
              </View>
            </ScrollView>
          </Pressable>
        </Animated.View>
      </Pressable>
      </KeyboardAvoidingView>
      <AddTransactionModal visible={editing} edit={t} onClose={() => setEditing(false)} />
    </Modal>
  );
}
