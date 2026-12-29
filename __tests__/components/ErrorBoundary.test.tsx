import React, { useState } from 'react';
import { Text, Pressable } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ErrorBoundary } from '@/components/ErrorBoundary';

const mockReplace = jest.fn();
const mockLog = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock('@/lib/api', () => ({
  logAppError: (...args: unknown[]) => mockLog(...args),
}));

function Bomb({ explode }: { explode: boolean }) {
  if (explode) throw new Error('tab exploded');
  return <Text>healthy screen</Text>;
}

function Harness() {
  const [explode, setExplode] = useState(true);
  return (
    <>
      <Pressable testID="heal" onPress={() => setExplode(false)}>
        <Text>heal</Text>
      </Pressable>
      <ErrorBoundary screen="home">
        <Bomb explode={explode} />
      </ErrorBoundary>
    </>
  );
}

describe('ErrorBoundary', () => {
  const originalDev = (global as { __DEV__?: boolean }).__DEV__;

  beforeEach(() => {
    mockReplace.mockReset();
    mockLog.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    (global as { __DEV__?: boolean }).__DEV__ = originalDev;
    jest.restoreAllMocks();
  });

  it('shows a friendly fallback and logs the crash', () => {
    render(
      <ErrorBoundary screen="home">
        <Bomb explode />
      </ErrorBoundary>,
    );

    expect(screen.getByTestId('error-fallback')).toBeTruthy();
    expect(screen.getByText('This screen could not load')).toBeTruthy();
    expect(screen.getByTestId('error-try-again')).toBeTruthy();
    expect(screen.getByTestId('error-go-home')).toBeTruthy();
    expect(mockLog).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'tab exploded', screen: 'home' }),
    );
  });

  it('shows error detail in development and hides it otherwise', () => {
    (global as { __DEV__?: boolean }).__DEV__ = true;
    const shown = render(
      <ErrorBoundary screen="home">
        <Bomb explode />
      </ErrorBoundary>,
    );
    expect(shown.getByTestId('error-fallback-detail').props.children).toBe('tab exploded');
    shown.unmount();

    (global as { __DEV__?: boolean }).__DEV__ = false;
    const hidden = render(
      <ErrorBoundary screen="home">
        <Bomb explode />
      </ErrorBoundary>,
    );
    expect(hidden.queryByTestId('error-fallback-detail')).toBeNull();
  });

  it('resets the boundary when Try again is pressed', () => {
    render(<Harness />);
    expect(screen.getByTestId('error-fallback')).toBeTruthy();

    fireEvent.press(screen.getByTestId('heal'));
    fireEvent.press(screen.getByTestId('error-try-again'));

    expect(screen.getByText('healthy screen')).toBeTruthy();
    expect(screen.queryByTestId('error-fallback')).toBeNull();
  });

  it('goes home from the fallback', () => {
    render(
      <ErrorBoundary screen="scan">
        <Bomb explode />
      </ErrorBoundary>,
    );
    fireEvent.press(screen.getByTestId('error-go-home'));
    expect(mockReplace).toHaveBeenCalledWith('/');
  });
});
