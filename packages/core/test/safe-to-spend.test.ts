import { describe, expect, it } from 'vitest';
import { safeToSpendToday } from '../src';

describe('safeToSpendToday', () => {
  it("splits what was left this morning over the remaining days, then takes off today's spend", () => {
    // ₹15,000 left this morning, ₹400 spent since, 15 days to go.
    expect(safeToSpendToday({ remainingPaise: 14_600_00, daysLeft: 15 }, 400_00)).toEqual({ allowancePaise: 1000_00, leftPaise: 600_00 });
  });
  it("goes negative once today's share is used up", () => {
    expect(safeToSpendToday({ remainingPaise: 7_500_00, daysLeft: 10 }, 2_500_00).leftPaise).toBe(-1500_00);
  });
  it('never offers a negative allowance when the month is already over budget', () => {
    expect(safeToSpendToday({ remainingPaise: -500_00, daysLeft: 5 }, 100_00)).toEqual({ allowancePaise: 0, leftPaise: -100_00 });
  });
});
