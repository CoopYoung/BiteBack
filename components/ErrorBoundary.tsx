import React from 'react';
import { useRouter } from 'expo-router';
import { ErrorFallback } from '@/components/ErrorFallback';
import { logAppError } from '@/lib/api';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  screen: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function Fallback({
  error,
  onRetry,
}: {
  error: Error;
  onRetry: () => void;
}) {
  const router = useRouter();
  return (
    <ErrorFallback
      error={error}
      onRetry={onRetry}
      onGoHome={() => {
        onRetry();
        router.replace('/');
      }}
    />
  );
}

/** Catches render errors so one screen cannot unmount the rest of the app. */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error): void {
    logAppError({
      message: error.message || error.name,
      stack: error.stack ?? null,
      screen: this.props.screen,
    });
  }

  reset = (): void => {
    this.setState({ error: null });
  };

  render(): React.ReactNode {
    if (this.state.error) {
      return <Fallback error={this.state.error} onRetry={this.reset} />;
    }
    return this.props.children;
  }
}
