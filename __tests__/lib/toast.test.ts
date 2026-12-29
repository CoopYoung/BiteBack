import { dismissToast, getToasts, resetToasts, showToast } from '@/lib/toast';

describe('toast store', () => {
  beforeEach(() => {
    resetToasts();
  });

  it('stacks success, error, and info toasts and keeps the latest three', () => {
    showToast('success', 'Saved restaurant');
    showToast('error', 'Could not save');
    showToast('info', 'Marked all as read');
    showToast('success', 'Marked Go');
    expect(getToasts().map((toast) => toast.title)).toEqual([
      'Could not save',
      'Marked all as read',
      'Marked Go',
    ]);
  });

  it('dismisses one toast by id', () => {
    const id = showToast('info', 'Copied the Go now list');
    showToast('success', 'Saved restaurant');
    dismissToast(id);
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0]?.title).toBe('Saved restaurant');
  });
});
