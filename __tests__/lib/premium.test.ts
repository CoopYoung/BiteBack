import { planLabel, recommendationLimit } from '@/lib/premium';

describe('premium plan', () => {
  it('names the plan and caps free picks', () => {
    expect(planLabel(false)).toBe('Free plan');
    expect(planLabel(true)).toBe('Premium');
    expect(recommendationLimit(false)).toBe(3);
    expect(recommendationLimit(true)).toBe(10);
  });
});
