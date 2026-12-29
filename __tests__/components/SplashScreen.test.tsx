import { render, screen } from '@testing-library/react-native';
import { SplashScreen } from '@/components/SplashScreen';

describe('SplashScreen', () => {
  it('renders the wordmark', () => {
    render(<SplashScreen />);

    expect(screen.getByText('BiteBack')).toBeTruthy();
    expect(screen.getByText('More bread for your bread')).toBeTruthy();
  });
});
