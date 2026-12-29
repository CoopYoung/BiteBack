import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ReportSheet } from '@/components/ReportSheet';

describe('ReportSheet', () => {
  it('requires a reason before submit and sends the note', () => {
    const onSubmit = jest.fn();
    const screen = render(
      <ReportSheet visible title="Report this post" onCancel={() => {}} onSubmit={onSubmit} />,
    );

    fireEvent.press(screen.getByTestId('report-submit'));
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('report-reason-spam'));
    fireEvent.changeText(screen.getByTestId('report-note'), 'Looks fake');
    fireEvent.press(screen.getByTestId('report-submit'));
    expect(onSubmit).toHaveBeenCalledWith('spam', 'Looks fake');
  });
});
