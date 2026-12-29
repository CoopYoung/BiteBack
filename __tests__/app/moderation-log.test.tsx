import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/lib/api', () => ({
  fetchIsModerator: jest.fn(),
  fetchModerationActions: jest.fn(),
}));

import ModerationLogScreen from '@/app/(tabs)/moderation-log';
import { fetchIsModerator, fetchModerationActions } from '@/lib/api';

describe('moderation log screen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    (fetchIsModerator as jest.Mock).mockResolvedValue(true);
  });

  it('shows the actor, a target excerpt, and a link when the item is available', async () => {
    (fetchModerationActions as jest.Mock).mockResolvedValue([
      {
        id: 'act1',
        actor_id: 'mod-1',
        actor_name: 'Riley',
        action: 'hide',
        target_type: 'review',
        target_id: 'rev-1',
        target_preview: 'Fast lunch',
        target_author_id: 'u1',
        restaurant_name: 'Crowd Kitchen',
        restaurant_city: 'Austin',
        target_available: true,
        reason: 'spam',
        created_at: '2026-12-29T00:00:00.000Z',
        automatic: false,
        actor_deleted: false,
      },
      {
        id: 'act2',
        actor_id: null,
        actor_name: null,
        action: 'role_revoke',
        target_type: 'user',
        target_id: 'gone',
        target_preview: null,
        target_author_id: null,
        restaurant_name: null,
        restaurant_city: null,
        target_available: false,
        reason: 'moderator',
        created_at: '2026-12-29T00:00:00.000Z',
        automatic: false,
        actor_deleted: true,
      },
      {
        id: 'act4',
        actor_id: null,
        actor_name: null,
        action: 'unhide',
        target_type: 'review',
        target_id: 'rev-system',
        target_preview: 'System restore',
        target_author_id: 'u3',
        restaurant_name: null,
        restaurant_city: null,
        target_available: true,
        reason: null,
        created_at: '2026-12-29T00:00:00.000Z',
        automatic: false,
        actor_deleted: false,
      },
      {
        id: 'act3',
        actor_id: null,
        actor_name: null,
        action: 'hide',
        target_type: 'post',
        target_id: 'p-hidden',
        target_preview: 'Reported score',
        target_author_id: 'u2',
        restaurant_name: null,
        restaurant_city: null,
        target_available: true,
        reason: 'spam',
        created_at: '2026-12-29T00:00:00.000Z',
        automatic: true,
        actor_deleted: false,
      },
    ]);

    const screen = render(<ModerationLogScreen />);
    await waitFor(() => {
      expect(screen.getByText('Hide · review')).toBeTruthy();
    });
    expect(screen.getByText(/Riley · review: Fast lunch/)).toBeTruthy();
    fireEvent.press(screen.getByTestId('moderation-log-row-act1'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/restaurant',
      params: { name: 'Crowd Kitchen', city: 'Austin' },
    });
    expect(screen.getByText(/Deleted account · user: No excerpt/)).toBeTruthy();
    expect(screen.getByText(/System · review: System restore/)).toBeTruthy();
    expect(screen.getByText(/Automatic \(report threshold\) · post: Reported score/)).toBeTruthy();
  });
});
