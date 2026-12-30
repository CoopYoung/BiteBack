import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ScreenHeader, wrapHeaderTitle } from '@/components/ScreenHeader';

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

  it('keeps a trailing parenthetical with the last word', () => {
    expect(wrapHeaderTitle('Chicken burrito (sample)')).toBe('Chicken burrito\u00A0(sample)');
    const screen = render(<ScreenHeader title="Chicken burrito (sample)" titleTestID="dish-page-name" />);
    expect(screen.getByTestId('dish-page-name').props.children).toBe('Chicken burrito\u00A0(sample)');
  });
});
