import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { BeTheFirst } from '@/components/BeTheFirst';
import { CityColdStart } from '@/components/CityColdStart';
import { FirstCityScanNote } from '@/components/FirstCityScanNote';
import { cityProgressFromCounts } from '@/lib/coldStart';

const sparse = cityProgressFromCounts({
  city: 'Boise',
  country: 'US',
  scanCount: 2,
  backedScanCount: 1,
  unbackedScanCount: 1,
  dinerCount: 1,
  restaurantCount: 1,
  fallbackCities: [{ city: 'Austin', cityKey: 'austin', scanCount: 20, dinerCount: 6 }],
  editorPicks: [
    {
      id: 'p1',
      city: 'Boise',
      cityKey: 'boise',
      restaurantName: 'Local Table (sample)',
      note: 'Weekday lunch',
    },
  ],
});

describe('cold start UI', () => {
  it('shows progress, invite, fallbacks, editor picks, and own stats', () => {
    const onScan = jest.fn();
    const onInvite = jest.fn();
    const onOpenCity = jest.fn();
    const onOpenLeaderboard = jest.fn();
    const onShowGlobal = jest.fn();
    const screen = render(
      <CityColdStart
        progress={sparse}
        meals={[{ id: 'm1', restaurantName: 'Sample Burger (sample)', score: 180 }]}
        streak={3}
        onScan={onScan}
        onInvite={onInvite}
        onOpenCity={onOpenCity}
        onOpenLeaderboard={onOpenLeaderboard}
        onShowGlobal={onShowGlobal}
      />,
    );
    expect(screen.getByTestId('city-cold-start-scans').props.children).toBe('1 / 5');
    fireEvent.press(screen.getByTestId('city-cold-start-scan'));
    fireEvent.press(screen.getByTestId('city-cold-start-invite'));
    fireEvent.press(screen.getByTestId('city-cold-start-fallback-austin'));
    fireEvent.press(screen.getByTestId('city-cold-start-country'));
    fireEvent.press(screen.getByTestId('city-cold-start-global'));
    fireEvent.press(screen.getByTestId('city-cold-start-global-picks'));
    expect(onScan).toHaveBeenCalled();
    expect(onInvite).toHaveBeenCalled();
    expect(onOpenCity).toHaveBeenCalledWith('Austin');
    expect(onOpenLeaderboard).toHaveBeenCalledWith('country');
    expect(onShowGlobal).toHaveBeenCalled();
    expect(screen.getByTestId('city-cold-start-streak')).toBeTruthy();
  });

  it('hides a typical price until the dish sample floor is met', () => {
    const onScan = jest.fn();
    const onRate = jest.fn();
    const locked = render(
      <BeTheFirst
        visitCount={1}
        ratingCount={0}
        sampleCount={1}
        priceMin={8}
        priceMax={9}
        onScan={onScan}
        onRate={onRate}
      />,
    );
    expect(locked.getByTestId('be-the-first-price-locked')).toBeTruthy();
    fireEvent.press(locked.getByTestId('be-the-first-scan'));
    fireEvent.press(locked.getByTestId('be-the-first-rate'));
    expect(onScan).toHaveBeenCalled();
    expect(onRate).toHaveBeenCalled();

    const open = render(
      <BeTheFirst visitCount={0} ratingCount={2} sampleCount={2} priceMin={8} priceMax={9} onScan={onScan} />,
    );
    expect(open.getByTestId('be-the-first-price')).toBeTruthy();
  });

  it('renders the first-city note only when visible', () => {
    const hidden = render(<FirstCityScanNote city="Boise" visible={false} />);
    expect(hidden.queryByTestId('first-city-scan')).toBeNull();
    const shown = render(<FirstCityScanNote city="Boise" visible />);
    expect(shown.getByTestId('first-city-scan-body')).toBeTruthy();
  });
});

describe('cold start honesty', () => {
  it('does not claim to be first when other diners already contributed', () => {
    const screen = render(
      <BeTheFirst title="Add a rating for Potato bowl" ratingCount={2} sampleCount={2} onScan={jest.fn()} />,
    );
    expect(screen.queryByText('Be the first')).toBeNull();
    expect(screen.queryByTestId('be-the-first-visits')).toBeNull();
    const note = render(<FirstCityScanNote city="Boise" visible />);
    expect(note.getByText('Your first scan in Boise')).toBeTruthy();
    expect(note.queryByText('You started the Boise map')).toBeNull();
  });

  it('does not show a completed fraction while the city is still locked', () => {
    const locked = cityProgressFromCounts({
      city: 'Boise',
      scanCount: 6,
      backedScanCount: 6,
      dinerCount: 3,
      goAvoidUnlocked: false,
    });
    const screen = render(
      <CityColdStart
        progress={locked}
        onScan={jest.fn()}
        onInvite={jest.fn()}
      />,
    );
    expect(screen.queryByText('6 / 6')).toBeNull();
    expect(screen.getByText('6 backed')).toBeTruthy();
    expect(screen.getByText(/same restaurant/)).toBeTruthy();
  });
});
