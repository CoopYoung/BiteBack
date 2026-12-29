import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { EmptyState } from '@/components/EmptyState';

describe('EmptyState', () => {
  it('renders the title, body, and accessible CTA', () => {
    const onCtaPress = jest.fn();
    const screen = render(
      <EmptyState
        icon={<Text>icon</Text>}
        title="No receipts yet"
        body="Scan a receipt to see calories per dollar."
        ctaLabel="Scan a receipt"
        onCtaPress={onCtaPress}
        testID="history-empty"
      />,
    );

    expect(screen.getByTestId('history-empty')).toBeTruthy();
    expect(screen.getByText('No receipts yet')).toBeTruthy();
    expect(screen.getByText('Scan a receipt to see calories per dollar.')).toBeTruthy();
    expect(screen.getByLabelText('No receipts yet. Scan a receipt to see calories per dollar.')).toBeTruthy();

    fireEvent.press(screen.getByTestId('history-empty-cta'));
    expect(onCtaPress).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Scan a receipt')).toBeTruthy();
  });

  it('omits the CTA when no action is provided', () => {
    const screen = render(
      <EmptyState icon={<Text>icon</Text>} title="Empty" body="Nothing here." />,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
