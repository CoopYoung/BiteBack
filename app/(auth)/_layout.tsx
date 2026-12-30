import { Stack } from 'expo-router';
import { ErrorBoundary } from '@/components/ErrorBoundary';

export default function AuthLayout() {
  return (
    <Stack
      screenLayout={({ children, route }) => (
        <ErrorBoundary screen={route.name}>{children}</ErrorBoundary>
      )}
      screenOptions={{ headerShown: false }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="signup" />
      <Stack.Screen name="reset" />
      <Stack.Screen name="new-password" />
      <Stack.Screen name="privacy" />
      <Stack.Screen name="terms" />
    </Stack>
  );
}
