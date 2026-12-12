import { render, screen } from '@testing-library/react-native';
import { SplashScreen } from '@/components/SplashScreen';

describe('SplashScreen', () => {
  it('renders the wordmark and tagline', () => {
    render(<SplashScreen />);

    expect(screen.getByText('BITE BACK')).toBeTruthy();
    expect(screen.getByText('More bread for your bread')).toBeTruthy();
  });
});
