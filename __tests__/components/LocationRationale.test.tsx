import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { LocationRationale } from '@/components/LocationRationale';

describe('LocationRationale', () => {
  it('asks before the system prompt', () => {
    const onContinue = jest.fn();
    const screen = render(
      <LocationRationale
        phase="rationale"
        cityLabel="Austin"
        onContinue={onContinue}
        onDismiss={jest.fn()}
        onOpenSettings={jest.fn()}
      />,
    );
    fireEvent.press(screen.getByTestId('location-allow'));
    expect(onContinue).toHaveBeenCalled();
  });

  it('offers settings when location is denied', () => {
    const onOpenSettings = jest.fn();
    const screen = render(
      <LocationRationale
        phase="denied"
        cityLabel="Austin"
        onContinue={jest.fn()}
        onDismiss={jest.fn()}
        onOpenSettings={onOpenSettings}
      />,
    );
    fireEvent.press(screen.getByTestId('location-open-settings'));
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it('renders nothing while idle', () => {
    const screen = render(
      <LocationRationale
        phase="idle"
        cityLabel="Austin"
        onContinue={jest.fn()}
        onDismiss={jest.fn()}
        onOpenSettings={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('location-rationale')).toBeNull();
  });
});
