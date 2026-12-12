import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { ReceiptPhoto } from '@/components/ReceiptPhoto';

jest.mock('@/lib/api', () => ({
  resolveReceiptImageUrl: jest.fn(),
}));

import { resolveReceiptImageUrl } from '@/lib/api';

describe('ReceiptPhoto', () => {
  beforeEach(() => {
    (resolveReceiptImageUrl as jest.Mock).mockReset();
  });

  it('shows a local preview without asking storage for a signed URL', () => {
    const screen = render(<ReceiptPhoto localUri="file:///meal.jpg" />);
    expect(screen.getByTestId('results-receipt-image').props.source).toEqual({
      uri: 'file:///meal.jpg',
    });
    expect(resolveReceiptImageUrl).not.toHaveBeenCalled();
  });

  it('loads a private object on the saved receipt', async () => {
    (resolveReceiptImageUrl as jest.Mock).mockResolvedValue('https://signed.example/photo');
    const screen = render(
      <ReceiptPhoto storagePath="user-1/receipt-1/original.jpg" />
    );

    await waitFor(() => {
      expect(screen.getByTestId('results-receipt-image').props.source).toEqual({
        uri: 'https://signed.example/photo',
      });
    });
  });

  it('shows an error and retries when the signed URL fails', async () => {
    (resolveReceiptImageUrl as jest.Mock)
      .mockRejectedValueOnce(new Error('denied'))
      .mockResolvedValueOnce('https://signed.example/retry');
    const screen = render(
      <ReceiptPhoto storagePath="user-1/receipt-1/original.jpg" />
    );

    await waitFor(() => {
      expect(screen.getByText('Could not load the receipt photo')).toBeTruthy();
    });

    fireEvent.press(screen.getByTestId('results-photo-retry'));

    await waitFor(() => {
      expect(screen.getByTestId('results-receipt-image').props.source).toEqual({
        uri: 'https://signed.example/retry',
      });
    });
  });

  it('renders nothing when the receipt has no photo', () => {
    const screen = render(<ReceiptPhoto />);
    expect(screen.queryByTestId('results-receipt-image')).toBeNull();
  });
});
