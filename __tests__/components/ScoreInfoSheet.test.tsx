import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ScoreInfoSheet } from '@/components/ScoreInfoSheet';
import { SCORE_EXPLANATION, SCORE_EXPLANATION_TITLE } from '@/lib/scoreCopy';

describe('ScoreInfoSheet', () => {
  it('shows the short score explanation and closes', () => {
    const onClose = jest.fn();
    const screen = render(<ScoreInfoSheet visible onClose={onClose} />);
    expect(screen.getByTestId('score-info-title').props.children).toBe(SCORE_EXPLANATION_TITLE);
    expect(screen.getByTestId('score-info-body').props.children).toBe(SCORE_EXPLANATION);
    fireEvent.press(screen.getByTestId('score-info-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
