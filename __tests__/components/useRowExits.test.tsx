import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { useRowExits } from '@/hooks/useRowExits';

describe('useRowExits', () => {
  function Harness({ action }: { action: (id: string) => Promise<void> | void }) {
    const exits = useRowExits();
    return (
      <View>
        <Text testID="exiting">{exits.ids.join(',')}</Text>
        {['first', 'second'].map((id) => (
          <Pressable
            key={id}
            testID={id}
            onPress={() => {
              exits.start(id, () => action(id));
            }}
          >
            <Text>{id}</Text>
          </Pressable>
        ))}
      </View>
    );
  }

  it('completes overlapping removals, ignores duplicates, and allows retry after a failure', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const action = jest.fn(async (_id: string) => gate);
    const screen = render(<Harness action={action} />);
    fireEvent.press(screen.getByTestId('first'));
    fireEvent.press(screen.getByTestId('first'));
    fireEvent.press(screen.getByTestId('second'));
    expect(action.mock.calls.map((call) => call[0])).toEqual(['first', 'second']);
    expect(screen.getByTestId('exiting').props.children).toBe('first,second');
    await act(async () => {
      release();
      await gate;
    });
    await waitFor(() => expect(screen.getByTestId('exiting').props.children).toBe(''));

    const failing = jest.fn(() => {
      throw new Error('failed');
    });
    screen.rerender(<Harness action={failing} />);
    fireEvent.press(screen.getByTestId('first'));
    await waitFor(() => expect(screen.getByTestId('exiting').props.children).toBe(''));
    fireEvent.press(screen.getByTestId('first'));
    await waitFor(() => expect(failing).toHaveBeenCalledTimes(2));
  });

  describe('with animation', () => {
    it('finishes a removal after the screen unmounts', async () => {
      jest.useFakeTimers();
      const motion = require('@/lib/motion') as typeof import('@/lib/motion');
      const isTest = jest.spyOn(motion, 'isTestEnv').mockReturnValue(false);
      try {
        const action = jest.fn();
        const screen = render(<Harness action={action} />);
        fireEvent.press(screen.getByTestId('first'));
        expect(action).not.toHaveBeenCalled();
        screen.unmount();
        await act(async () => {
          jest.advanceTimersByTime(motion.ROW_MS);
        });
        expect(action).toHaveBeenCalledTimes(1);
      } finally {
        isTest.mockRestore();
        jest.useRealTimers();
      }
    });
  });
});
