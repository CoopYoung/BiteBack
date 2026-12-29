import { MOTION } from '@/constants/colors';
import { consumeFirstAppearance, resetFirstAppearance, staggerDelay } from '@/lib/motion';

describe('motion tokens', () => {
  it('keeps press feedback under 150ms and a 0.97 dip', () => {
    expect(MOTION.pressInMs).toBeLessThanOrEqual(150);
    expect(MOTION.pressOutMs).toBeLessThanOrEqual(180);
    expect(MOTION.pressScale).toBe(0.97);
  });

  it('caps stagger so later items do not wait on a long queue', () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(8)).toBe(staggerDelay(MOTION.staggerCap));
  });

  it('skips first-appearance motion in the unit test environment', () => {
    resetFirstAppearance();
    expect(consumeFirstAppearance('dial')).toBe(false);
  });
});
