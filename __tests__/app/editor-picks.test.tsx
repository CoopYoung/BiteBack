import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), setParams: jest.fn() }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'mod-1', city: 'Boise' } }),
}));

jest.mock('@/lib/api', () => ({
  deleteCityEditorPick: jest.fn(),
  fetchCityEditorPicks: jest.fn(),
  fetchIsModerator: jest.fn(),
  saveCityEditorPick: jest.fn(),
}));

jest.mock('@/lib/alert', () => ({ showAlert: jest.fn() }));

import type { AlertButton } from 'react-native';
import EditorPicksScreen from '@/app/(tabs)/editor-picks';
import {
  deleteCityEditorPick,
  fetchCityEditorPicks,
  fetchIsModerator,
  saveCityEditorPick,
} from '@/lib/api';
import { showAlert } from '@/lib/alert';

const pick = {
  id: 'p1',
  city: 'Boise',
  cityKey: 'boise',
  restaurantName: 'Local Table',
  note: 'Lunch',
};

describe('Editor picks administration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchIsModerator as jest.Mock).mockResolvedValue(true);
    (fetchCityEditorPicks as jest.Mock).mockResolvedValue([pick]);
    (deleteCityEditorPick as jest.Mock).mockResolvedValue(undefined);
    (saveCityEditorPick as jest.Mock).mockResolvedValue('p1');
  });

  it('loads the moderator city and deletes only after confirmation', async () => {
    const screen = render(<EditorPicksScreen />);
    await waitFor(() =>
      expect(screen.getByTestId('editor-picks-row-p1')).toBeTruthy(),
    );
    expect(fetchCityEditorPicks).toHaveBeenCalledWith('Boise');

    fireEvent.press(screen.getByTestId('editor-picks-row-p1'));
    expect(deleteCityEditorPick).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('editor-picks-delete-p1'));
    expect(deleteCityEditorPick).not.toHaveBeenCalled();
    const buttons = (showAlert as jest.Mock).mock.calls[0][2] as AlertButton[];
    buttons.find((button) => button.style === 'destructive')?.onPress?.();
    await waitFor(() =>
      expect(deleteCityEditorPick).toHaveBeenCalledWith('p1'),
    );
  });

  it('does not repeat requests for every city keystroke', async () => {
    const screen = render(<EditorPicksScreen />);
    await waitFor(() =>
      expect(screen.getByTestId('editor-picks-city')).toBeTruthy(),
    );
    (fetchCityEditorPicks as jest.Mock).mockClear();
    fireEvent.changeText(screen.getByTestId('editor-picks-city'), 'Newtown');
    expect(fetchCityEditorPicks).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('editor-picks-load'));
    await waitFor(() =>
      expect(fetchCityEditorPicks).toHaveBeenCalledWith('Newtown'),
    );
  });

  it('keeps the form and offers retry after a load error', async () => {
    (fetchCityEditorPicks as jest.Mock).mockRejectedValueOnce(
      new Error('offline'),
    );
    const screen = render(<EditorPicksScreen />);
    await waitFor(() =>
      expect(screen.getByTestId('editor-picks-error')).toBeTruthy(),
    );
    expect(screen.getByTestId('editor-picks-city')).toBeTruthy();
    fireEvent.press(screen.getByTestId('editor-picks-retry'));
    await waitFor(() =>
      expect(screen.getByTestId('editor-picks-row-p1')).toBeTruthy(),
    );
  });

  it('denies diners', async () => {
    (fetchIsModerator as jest.Mock).mockResolvedValue(false);
    const screen = render(<EditorPicksScreen />);
    await waitFor(() =>
      expect(screen.getByTestId('editor-picks-denied')).toBeTruthy(),
    );
    expect(screen.queryByTestId('editor-picks-save')).toBeNull();
    expect(fetchCityEditorPicks).not.toHaveBeenCalled();
  });
});
