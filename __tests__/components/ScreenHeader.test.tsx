import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ScreenHeader } from '@/components/ScreenHeader';

describe('ScreenHeader', () => {
  it('renders the title and goes back from the header button', () => {
    const onBack = jest.fn();
    const screen = render(
      <ScreenHeader title="Notifications" onBack={onBack} backTestID="header-back" />,
    );

    expect(screen.getByText('Notifications')).toBeTruthy();
    fireEvent.press(screen.getByTestId('header-back'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
