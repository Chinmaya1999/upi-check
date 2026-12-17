// Accuracy of the category model on payees it has never seen. Usage: npx vite-node eval/run.mjs
import { readFileSync } from 'node:fs';
import { CONFIDENCE_MIN, predictCategory, trainModel } from '../src/model';

const model = trainModel();
for (const set of ['dev', 'test']) {
  const rows = readFileSync(new URL(`./${set}.csv`, import.meta.url), 'utf8').trim().split('\n').map((l) => l.split(','));
  const res = rows.map(([want, name]) => ({ want, name, got: predictCategory(model, name) }));
  const right = (r) => r.got?.categoryId === r.want;
  console.log(`\n${set}: ${rows.length} payees; best guess correct ${res.filter(right).length} (${Math.round((res.filter(right).length / rows.length) * 100)}%)`);
  for (const t of [0.3, 0.4, 0.5, 0.6, 0.7]) {
    const a = res.filter((r) => r.got && r.got.confidence >= t);
    console.log(`  confidence>=${t}: answers ${Math.round((a.length / rows.length) * 100)}%, correct when it answers ${a.length ? Math.round((a.filter(right).length / a.length) * 100) : 0}%`);
  }
  if (set === 'dev') for (const r of res.filter((x) => !right(x))) console.log('   miss', r.name, '->', r.got?.categoryId, r.got?.confidence.toFixed(2));
}
const names = ['Rahul Kumar', 'Priya Singh', 'Mohammed Irfan', 'Lakshmi Narayanan', 'XJ9921 Q', 'Amit Verma'];
console.log('\nPeople (should stay unguessed):', names.map((n) => { const g = predictCategory(model, n); return g && g.confidence >= CONFIDENCE_MIN ? `${n}=${g.categoryId}` : null; }).filter(Boolean));
