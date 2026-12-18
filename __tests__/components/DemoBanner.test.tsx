import React from 'react';
import { render } from '@testing-library/react-native';
import { DemoBanner } from '@/components/DemoBanner';

describe('DemoBanner', () => {
  const original = process.env.EXPO_PUBLIC_DEMO;

  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_DEMO;
    else process.env.EXPO_PUBLIC_DEMO = original;
  });

  it('renders nothing in the normal app', () => {
    delete process.env.EXPO_PUBLIC_DEMO;
    const screen = render(<DemoBanner />);
    expect(screen.queryByTestId('demo-banner')).toBeNull();
  });

  it('labels the sample session when demo mode is on', () => {
    process.env.EXPO_PUBLIC_DEMO = '1';
    const screen = render(<DemoBanner />);
    expect(screen.getByTestId('demo-banner').props.children).toContain('Sample data');
  });
});