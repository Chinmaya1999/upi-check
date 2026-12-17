import { TRAINING } from './model-data';

/**
 * A small text classifier (multinomial naive Bayes over words and letter groups) that suggests a category for a
 * payee the fixed rules don't know. It runs on the phone, and learns from the categories the user corrects.
 */
export interface CategoryModel { classes: Map<string, { docs: number; total: number; counts: Map<string, number> }>; vocab: Set<string>; docs: number }
export interface Guess { categoryId: string; confidence: number }

/** Below this the model stays quiet. Chosen on the tuning list (eval/), not on the test list. */
export const CONFIDENCE_MIN = 0.6;

function features(name: string): string[] {
  const words = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 1 && !/^\d+$/.test(w));
  const out: string[] = [];
  for (const w of words) {
    out.push(`w:${w}`, `w:${w}`); // whole words count double
    const padded = `^${w}$`;
    for (const n of [3, 4]) for (let i = 0; i + n <= padded.length; i++) out.push(padded.slice(i, i + n));
  }
  return out;
}

/** `corrections` are the user's own choices; each counts five times as much as a built-in example. */
export function trainModel(corrections: { merchant: string; categoryId: string }[] = [], data: Record<string, string> = TRAINING): CategoryModel {
  const model: CategoryModel = { classes: new Map(), vocab: new Set(), docs: 0 };
  const add = (categoryId: string, name: string, weight: number) => {
    const c = model.classes.get(categoryId) ?? { docs: 0, total: 0, counts: new Map<string, number>() };
    c.docs += weight; model.docs += weight;
    for (const f of features(name)) { c.counts.set(f, (c.counts.get(f) ?? 0) + weight); c.total += weight; model.vocab.add(f); }
    model.classes.set(categoryId, c);
  };
  for (const [id, list] of Object.entries(data)) for (const name of list.split(',')) add(id, name.trim(), 1);
  for (const c of corrections) if (c.categoryId !== 'uncategorized') add(c.categoryId, c.merchant, 5);
  return model;
}

export function predictCategory(model: CategoryModel, merchant: string): Guess | null {
  const all = features(merchant);
  const known = all.filter((f) => model.vocab.has(f));
  // Mostly unfamiliar letter groups (a person's name, a code): no basis for a guess.
  if (!known.length || known.length / all.length < 0.35) return null;
  const scores = [...model.classes].map(([id, c]) => ({
    id, score: known.reduce((a, f) => a + Math.log(((c.counts.get(f) ?? 0) + 0.1) / (c.total + 0.1 * model.vocab.size)), Math.log(c.docs / model.docs)),
  }));
  // Averaging over the features keeps the confidence from saturating at 1 for long names.
  const scale = 4 / known.length;
  const best = Math.max(...scores.map((s) => s.score));
  const sum = scores.reduce((a, s) => a + Math.exp((s.score - best) * scale), 0);
  const top = scores.find((s) => s.score === best)!;
  return { categoryId: top.id, confidence: 1 / sum };
}
