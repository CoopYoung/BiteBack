import React from 'react';
import { render } from '@testing-library/react-native';
import { ScoreSparkline } from '@/components/ScoreSparkline';

describe('ScoreSparkline', () => {
  it('renders an eight-week trend', () => {
    const screen = render(
      <ScoreSparkline points={[40, 42, 50, null, 60, 70, 72, 80]} testID="spark" />,
    );
    expect(screen.getByTestId('spark')).toBeTruthy();
    expect(screen.getByLabelText('Eight week Bitter Scale trend')).toBeTruthy();
  });
});
