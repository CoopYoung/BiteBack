import React from 'react';
import { render } from '@testing-library/react-native';
import { DRAFT_NOTICE } from '@/constants/legal';

const mockBack = jest.fn();
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush }),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      version: '1.0.0',
      ios: { buildNumber: '1' },
      extra: { gitCommit: 'deadbee' },
    },
  },
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
}));

import PrivacyScreen from '@/app/(tabs)/privacy';
import TermsScreen from '@/app/(tabs)/terms';
import AboutScreen from '@/app/(tabs)/about';
import LicensesScreen from '@/app/(tabs)/licenses';

describe('legal and info screens', () => {
  it('renders the privacy draft and the data it covers', () => {
    const screen = render(<PrivacyScreen />);
    expect(screen.getByTestId('privacy-screen')).toBeTruthy();
    expect(screen.getByText('Privacy policy')).toBeTruthy();
    expect(screen.getByTestId('legal-draft-notice').props.children).toBe(DRAFT_NOTICE);
    expect(screen.getByText('Account and profile')).toBeTruthy();
    expect(screen.getByText(/foreground location/i)).toBeTruthy();
    expect(screen.getByText(/third-party AI vision service/i)).toBeTruthy();
    expect(screen.getByText(/USDA FoodData Central/i)).toBeTruthy();
    expect(screen.getByTestId('privacy-export-link')).toBeTruthy();
    expect(screen.getByTestId('privacy-delete-link')).toBeTruthy();
  });

  it('discloses budgets, leaderboards, and error report details in the privacy draft', () => {
    const screen = render(<PrivacyScreen />);
    expect(screen.getByTestId('legal-draft-notice').props.children).toBe(
      'Draft - owner must review before launch',
    );
    expect(screen.getByText(/\[Company name\] runs BiteBack/)).toBeTruthy();
    expect(screen.getByText(/\[contact email\]/)).toBeTruthy();
    expect(screen.getByText(/optional monthly food budget/i)).toBeTruthy();
    expect(screen.getByText(/Only you can read your budget/i)).toBeTruthy();
    expect(screen.getByText(/A diner entry shows your rank, display name, city, country/i)).toBeTruthy();
    expect(screen.getByText(/stack trace/i)).toBeTruthy();
    expect(screen.getByText(/mark a restaurant Go or Avoid/i)).toBeTruthy();
  });

  it('renders the terms draft', () => {
    const screen = render(<TermsScreen />);
    expect(screen.getByTestId('terms-screen')).toBeTruthy();
    expect(screen.getByText('Terms of use')).toBeTruthy();
    expect(screen.getByTestId('legal-draft-notice').props.children).toBe(DRAFT_NOTICE);
  });

  it('renders About with version, build, and commit', () => {
    const screen = render(<AboutScreen />);
    expect(screen.getByTestId('about-screen')).toBeTruthy();
    expect(screen.getByTestId('about-version').props.children).toBe('Version 1.0.0 (1)');
    expect(screen.getByTestId('about-build').props.children).toEqual(['Build ', '1']);
    expect(screen.getByTestId('about-commit').props.children).toEqual(['Commit ', 'deadbee']);
    expect(screen.getByText('How the score works')).toBeTruthy();
    expect(screen.getByTestId('legal-draft-notice').props.children).toBe(DRAFT_NOTICE);
  });

  it('renders open-source licenses', () => {
    const screen = render(<LicensesScreen />);
    expect(screen.getByTestId('licenses-screen')).toBeTruthy();
    expect(screen.getByText('Open-source licenses')).toBeTruthy();
    expect(screen.getByText('expo')).toBeTruthy();
    expect(screen.getByTestId('legal-draft-notice').props.children).toBe(DRAFT_NOTICE);
  });
});
