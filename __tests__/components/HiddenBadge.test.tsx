import React from 'react';
import { render } from '@testing-library/react-native';
import { HiddenBadge } from '@/components/HiddenBadge';
import { HIDDEN_PENDING_REVIEW } from '@/lib/moderation';

describe('HiddenBadge', () => {
  it('shows the pending review label', () => {
    const screen = render(<HiddenBadge />);
    expect(screen.getByText(HIDDEN_PENDING_REVIEW)).toBeTruthy();
    expect(screen.getByTestId('hidden-pending-review').props.accessibilityLabel).toBe(
      HIDDEN_PENDING_REVIEW,
    );
  });
});
