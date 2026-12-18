import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { SAMPLE_QUESTIONS, askMoney, billDue, dayKeyOf, debtTotals, formatINR, latestBalances, netWorth, summarizeRange, addDays, type Answer, type Transaction } from '@upi/core';
import { radius, space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { AiButton, Button, Card, Eyebrow, Tap } from '../components/ui';
import { Chips, Field, Line, Muted, rupees } from '../components/form';
import { TransactionRow } from '../components/TransactionRow';
import { bankOf } from '../data/banks';
import { weekStart } from '../data/budgets';
import { dayLabel, monthLabel } from './HistoryScreen';

const id = () => String(Date.now());
const signed = (p: number) => `${p < 0 ? '−' : ''}${formatINR(Math.abs(p))}`;

/** Balances from bank SMS, this week, and six months of income against expense. */
export function MoneySnapshot() {
  const { colors } = useTheme();
  const { txns, now } = useStore();
  const today = dayKeyOf(now);
  const balances = useMemo(() => latestBalances(txns).map((b) => ({ ...b, bank: bankOf({ accountId: b.accountId, sources: ['sms'] }) })), [txns]);
  const months = useMemo(() => {
    const out: { m: string; income: number; expense: number }[] = [];
    let end = today;
    for (let i = 0; i < 6; i++) {
      const from = `${end.slice(0, 7)}-01`;
      const s = summarizeRange(txns, from, end);
      if (s.count) out.push({ m: from.slice(0, 7), income: s.incomePaise, expense: s.expensePaise });
      end = addDays(from, -1);
    }
    return out.reverse();
  }, [txns, today]);
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  const week = summarizeRange(txns, weekStart(today), today);
  return (
    <>
      <Card>
        <Eyebrow>Bank balances</Eyebrow>
        {balances.length ? balances.map((b) => <Line key={b.accountId} k={`${b.bank.name}${b.bank.last4 ? ` ••${b.bank.last4}` : ''} · ${dayLabel(dayKeyOf(b.at))}`} v={formatINR(b.paise)} />) : <Muted>None of your bank messages so far states a balance.</Muted>}
        {balances.length ? <Muted>As stated in the latest bank SMS, not a live balance.</Muted> : null}
      </Card>
      <Card>
        <Eyebrow>This week</Eyebrow>
        <Line k="Spent" v={formatINR(week.expensePaise)} color={colors.expense} />
        <Line k="Received" v={formatINR(week.incomePaise)} color={colors.income} />
      </Card>
      {months.length ? (
        <Card style={{ gap: space.sm }}>
          <Eyebrow>Income and expense by month</Eyebrow>
          {months.map((m) => (
            <View key={m.m} style={{ gap: 3 }}>
              <Line k={monthLabel(m.m)} v={`${m.income - m.expense >= 0 ? 'saved ' : 'short '}${formatINR(Math.abs(m.income - m.expense))}`} />
              <View style={{ height: 7, borderRadius: 4, width: `${(m.income / max) * 100}%`, backgroundColor: colors.income }} />
              <View style={{ height: 7, borderRadius: 4, width: `${(m.expense / max) * 100}%`, backgroundColor: colors.expense }} />
            </View>
          ))}
          <Muted>Green is received, red is spent.</Muted>
        </Card>
      ) : null}
    </>
  );
}

/** What the voice reads aloud: rupee amounts as words, and the minus sign said as "minus". */
const speakable = (t: string) => t.replace(/₹\s?([\d,.]+)/g, (_, n: string) => `${n.replace(/,/g, '')} rupees`).replace(/−/g, 'minus ').replace(/×/g, ' times');

export function AskMoney({ onOpen }: { onOpen: (t: Transaction) => void }) {
  const { colors } = useTheme();
  const { txns, budgetPaise, now } = useStore();
  const [q, setQ] = useState('');
  const [answer, setAnswer] = useState<(Answer & { q: string }) | null>(null);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceReply, setVoiceReply] = useState(true); // read answers aloud (always when the question was spoken)
  const spoke = useRef(false);

  const say = (text: string) => {
    Speech.stop();
    setSpeaking(true);
    Speech.speak(speakable(text), { language: 'en-IN', rate: 0.98, onDone: () => setSpeaking(false), onStopped: () => setSpeaking(false), onError: () => setSpeaking(false) });
  };
  const ask = (text: string, viaVoice = false) => {
    if (!text.trim()) return;
    const a = { ...askMoney(text, txns, budgetPaise, now), q: text };
    setAnswer(a); setQ(''); Keyboard.dismiss();
    if (viaVoice || voiceReply) say(a.text);
  };
  useEffect(() => () => { Speech.stop(); try { ExpoSpeechRecognitionModule.abort(); } catch { /* not listening */ } }, []);

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('result', (e) => {
    const said = e.results[0]?.transcript ?? '';
    setQ(said);
    if (e.isFinal && said.trim()) { spoke.current = true; ask(said, true); }
  });
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    if (e.error !== 'aborted' && e.error !== 'no-speech') Alert.alert('Could not hear you', e.error === 'not-allowed' ? 'Allow the microphone for PaisaDuniya in your phone settings and try again.' : e.message || 'Please try again.');
  });

  const mic = async () => {
    if (listening) { ExpoSpeechRecognitionModule.stop(); return; }
    Speech.stop(); setSpeaking(false);
    const p = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!p.granted) { Alert.alert('Microphone is off', 'Allow the microphone for PaisaDuniya to ask by voice.'); return; }
    setQ(''); spoke.current = false;
    ExpoSpeechRecognitionModule.start({ lang: 'en-IN', interimResults: true, maxAlternatives: 1, continuous: false });
  };

  return (
    <>
      <Field label="Ask about your money" value={q} onChangeText={setQ} returnKeyType="search" onSubmitEditing={() => ask(q)} />
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <View style={{ flex: 1 }}><AiButton title="Ask" onPress={() => ask(q)} /></View>
        <Tap onPress={mic} label={listening ? 'Stop listening' : 'Ask by voice'} style={{ width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: listening ? colors.expense : colors.card, borderWidth: 1, borderColor: listening ? colors.expense : colors.brand }}>
          <Ionicons name={listening ? 'stop' : 'mic'} size={24} color={listening ? '#fff' : colors.brand} />
        </Tap>
        <Tap onPress={() => { setVoiceReply((v) => !v); Speech.stop(); setSpeaking(false); }} label={voiceReply ? 'Turn spoken answers off' : 'Turn spoken answers on'} style={{ width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <Ionicons name={voiceReply ? 'volume-high' : 'volume-mute'} size={22} color={voiceReply ? colors.brand : colors.textMuted} />
        </Tap>
      </View>
      {listening ? <Muted>Listening… ask your question, for example “How much did I spend on food this month?”</Muted> : null}
      {answer ? (
        <Card style={{ gap: space.sm }}>
          <Muted>{answer.q}</Muted>
          <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700', lineHeight: 24 }}>{answer.text}</Text>
          <Tap onPress={() => (speaking ? (Speech.stop(), setSpeaking(false)) : say(answer.text))} label={speaking ? 'Stop reading' : 'Listen to the answer'} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}>
            <Ionicons name={speaking ? 'stop-circle' : 'play-circle'} size={22} color={colors.brand} />
            <Text style={{ color: colors.brand, fontWeight: '700', fontSize: 13 }}>{speaking ? 'Stop' : 'Listen'}</Text>
          </Tap>
          {answer.txns.slice(0, 8).map((t) => <TransactionRow key={t.id} t={t} showDate onPress={onOpen} />)}
          {answer.txns.length > 8 ? <Muted>and {answer.txns.length - 8} more.</Muted> : null}
        </Card>
      ) : null}
      <Eyebrow>Try</Eyebrow>
      {SAMPLE_QUESTIONS.map((s) => (
        <Tap key={s} onPress={() => ask(s)} label={s} style={{ backgroundColor: colors.card, borderRadius: radius.md, padding: space.md }}>
          <Text style={{ color: colors.text }}>{s}</Text>
        </Tap>
      ))}
      <Muted>Answers are worked out on your phone from your own transactions, which are never sent anywhere. If you speak, your phone’s speech service turns your voice into text, so only the words you say leave the device. It understands money questions in English and Hinglish, not open conversation.</Muted>
    </>
  );
}

const Trash = ({ name, onPress }: { name: string; onPress: () => void }) => {
  const { colors } = useTheme();
  return <Tap onPress={() => Alert.alert(`Delete "${name}"?`, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress }])} label={`Delete ${name}`}><Ionicons name="trash-outline" size={19} color={colors.textMuted} /></Tap>;
};

/** Bills you enter yourself: rent, electricity, EMI… */
export function Bills() {
  const { colors } = useTheme();
  const { lists, saveList, now } = useStore();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [dom, setDom] = useState('');
  const today = dayKeyOf(now);
  const add = () => {
    const d = Number(dom);
    if (!name.trim() || !rupees(amount) || !Number.isInteger(d) || d < 1 || d > 31) { Alert.alert('Enter the bill name, amount and day of the month (1-31)'); return; }
    saveList('bills', [...lists.bills, { id: id(), name: name.trim(), amountPaise: rupees(amount), dueDom: d, paidMonth: null }]);
    setName(''); setAmount(''); setDom(''); Keyboard.dismiss();
  };
  const sorted = [...lists.bills].map((b) => ({ b, due: billDue(b, today) })).sort((a, z) => a.due.dueDay.localeCompare(z.due.dueDay));
  return (
    <>
      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>Your bills</Text>
      {sorted.map(({ b, due }) => (
        <Card key={b.id} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{b.name} · {formatINR(b.amountPaise)}</Text>
              <Text style={{ color: due.overdue ? colors.expense : colors.textMuted, fontSize: 13 }}>{due.overdue ? 'Overdue since ' : 'Due '}{dayLabel(due.dueDay)}</Text>
            </View>
            <Trash name={b.name} onPress={() => saveList('bills', lists.bills.filter((x) => x.id !== b.id))} />
          </View>
          {b.paidMonth === today.slice(0, 7) ? <Muted>Paid this month.</Muted> : <Button title="Mark as paid" variant="ghost" onPress={() => saveList('bills', lists.bills.map((x) => (x.id === b.id ? { ...x, paidMonth: today.slice(0, 7) } : x)))} />}
        </Card>
      ))}
      <Card style={{ gap: space.sm }}>
        <Field label="Bill name (e.g. Electricity)" value={name} onChangeText={setName} maxLength={40} />
        <Field label="Amount in ₹" value={amount} onChangeText={setAmount} keyboardType="numeric" />
        <Field label="Due on day of month (1-31)" value={dom} onChangeText={setDom} keyboardType="number-pad" maxLength={2} />
        <Button title="Add bill" onPress={add} />
      </Card>
    </>
  );
}

export function Debts() {
  const { colors } = useTheme();
  const { lists, saveList } = useStore();
  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState('');
  const [mine, setMine] = useState<'them' | 'me'>('them');
  const totals = debtTotals(lists.debts);
  const add = () => {
    if (!person.trim() || !rupees(amount)) { Alert.alert('Enter a name and an amount'); return; }
    saveList('debts', [...lists.debts, { id: id(), person: person.trim(), amountPaise: rupees(amount), owedToMe: mine === 'them', note: '', settled: false }]);
    setPerson(''); setAmount(''); Keyboard.dismiss();
  };
  return (
    <>
      <Card>
        <Line k="Others owe you" v={formatINR(totals.toReceivePaise)} color={colors.income} />
        <Line k="You owe" v={formatINR(totals.toPayPaise)} color={colors.expense} />
      </Card>
      {[...lists.debts].sort((a, b) => Number(a.settled) - Number(b.settled)).map((d) => (
        <Card key={d.id} style={{ gap: 8, opacity: d.settled ? 0.55 : 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{d.owedToMe ? `${d.person} owes you` : `You owe ${d.person}`} {formatINR(d.amountPaise)}</Text>
              {d.note || d.settled ? <Muted>{[d.note, d.settled ? 'Settled' : ''].filter(Boolean).join(' · ')}</Muted> : null}
            </View>
            <Trash name={d.person} onPress={() => saveList('debts', lists.debts.filter((x) => x.id !== d.id))} />
          </View>
          <Button title={d.settled ? 'Mark as open' : 'Mark as settled'} variant="ghost" onPress={() => saveList('debts', lists.debts.map((x) => (x.id === d.id ? { ...x, settled: !x.settled } : x)))} />
        </Card>
      ))}
      <Card style={{ gap: space.sm }}>
        <Chips options={[['them', 'They owe me'], ['me', 'I owe them']] as const} value={mine} onChange={setMine} />
        <Field label="Person" value={person} onChangeText={setPerson} maxLength={40} />
        <Field label="Amount in ₹" value={amount} onChangeText={setAmount} keyboardType="numeric" />
        <Button title="Add" onPress={add} />
      </Card>
      <Muted>To split a payment, open it from Transactions and choose Split with others.</Muted>
    </>
  );
}

export function NetWorth() {
  const { colors } = useTheme();
  const { lists, saveList } = useStore();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<'asset' | 'liability'>('asset');
  const n = netWorth(lists.holdings, lists.debts);
  const add = () => {
    if (!name.trim() || !rupees(amount)) { Alert.alert('Enter a name and an amount'); return; }
    saveList('holdings', [...lists.holdings, { id: id(), name: name.trim(), amountPaise: rupees(amount), liability: kind === 'liability' }]);
    setName(''); setAmount(''); Keyboard.dismiss();
  };
  return (
    <>
      <Card>
        <Eyebrow>Net worth</Eyebrow>
        <Text style={{ color: colors.text, fontSize: 34, fontWeight: '800' }}>{signed(n.netPaise)}</Text>
        <Line k="Assets" v={formatINR(n.assetsPaise)} color={colors.income} />
        <Line k="Liabilities" v={formatINR(n.liabilitiesPaise)} color={colors.expense} />
        <Muted>Includes open entries under Debts. Update the values yourself.</Muted>
      </Card>
      {lists.holdings.map((h) => (
        <Card key={h.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1 }}><Text style={{ color: colors.text, fontWeight: '700' }}>{h.name}</Text><Muted>{h.liability ? 'Liability' : 'Asset'}</Muted></View>
          <Text style={{ color: h.liability ? colors.expense : colors.income, fontWeight: '800' }}>{formatINR(h.amountPaise)}</Text>
          <Trash name={h.name} onPress={() => saveList('holdings', lists.holdings.filter((x) => x.id !== h.id))} />
        </Card>
      ))}
      <Card style={{ gap: space.sm }}>
        <Chips options={[['asset', 'I own it'], ['liability', 'I owe it']] as const} value={kind} onChange={setKind} />
        <Field label="Name (e.g. Savings account, Car loan)" value={name} onChangeText={setName} maxLength={40} />
        <Field label="Value in ₹" value={amount} onChangeText={setAmount} keyboardType="numeric" />
        <Button title="Add" onPress={add} />
      </Card>
    </>
  );
}
