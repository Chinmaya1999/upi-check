import { describe, expect, it } from 'vitest';
import { CONFIDENCE_MIN, predictCategory, trainModel } from '../src';

describe('category model', () => {
  const model = trainModel();
  it('guesses payees it has not seen', () => {
    expect(predictCategory(model, 'Annapurna Restaurant')).toMatchObject({ categoryId: 'food' });
    expect(predictCategory(model, 'Sri Venkateshwara Medicals')).toMatchObject({ categoryId: 'health' });
  });
  it('stays quiet on codes it knows nothing about', () => {
    expect(predictCategory(model, 'XJ9921 Q')).toBeNull();
  });
  it('learns a correction the user made', () => {
    const taught = predictCategory(trainModel([{ merchant: 'Ramu Kaka', categoryId: 'groceries' }]), 'Ramu Kaka')!;
    expect(taught.categoryId).toBe('groceries');
    expect(taught.confidence).toBeGreaterThanOrEqual(CONFIDENCE_MIN);
  });
});
