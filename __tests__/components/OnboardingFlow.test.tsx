import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
  Scale: () => null,
  Compass: () => null,
  ThumbsUp: () => null,
}));

import { OnboardingFlow } from '@/components/OnboardingFlow';

describe('OnboardingFlow', () => {
  it('walks the four steps and can skip', () => {
    const onSkip = jest.fn();
    const onFinish = jest.fn();
    const screen = render(
      <OnboardingFlow onSkip={onSkip} onFinish={onFinish} />,
    );

    expect(screen.getByTestId('onboarding-title').props.children).toBe('Scan a receipt');
    fireEvent.press(screen.getByTestId('onboarding-next'));
    expect(screen.getByTestId('onboarding-title').props.children).toBe('How the score works');
    fireEvent.press(screen.getByTestId('onboarding-next'));
    expect(screen.getByTestId('onboarding-title').props.children).toBe('Discover and leaderboards');
    fireEvent.press(screen.getByTestId('onboarding-next'));
    expect(screen.getByTestId('onboarding-city')).toBeTruthy();
    fireEvent.press(screen.getByTestId('onboarding-skip'));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('finishes with city and country and can open scan', () => {
    const onFinish = jest.fn();
    const screen = render(
      <OnboardingFlow onSkip={jest.fn()} onFinish={onFinish} />,
    );
    fireEvent.press(screen.getByTestId('onboarding-next'));
    fireEvent.press(screen.getByTestId('onboarding-next'));
    fireEvent.press(screen.getByTestId('onboarding-next'));
    fireEvent.changeText(screen.getByTestId('onboarding-city'), 'Austin');
    fireEvent.press(screen.getByTestId('onboarding-country-button'));
    fireEvent.press(screen.getByTestId('onboarding-country-US'));
    fireEvent.press(screen.getByTestId('onboarding-scan'));
    expect(onFinish).toHaveBeenCalledWith({
      city: 'Austin',
      country: 'US',
      scanFirst: true,
    });
  });
});
