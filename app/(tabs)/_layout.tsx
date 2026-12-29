import { View } from 'react-native';
import { Tabs } from 'expo-router';
import { Home, Camera, TrendingUp, User, MapPin } from 'lucide-react-native';
import { COLORS } from '@/constants/colors';
import { DemoBanner } from '@/components/DemoBanner';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PendingSyncBanner } from '@/components/PendingSyncBanner';
import { ScanQueueSync } from '@/components/ScanQueueSync';
import { OnboardingGate } from '@/components/OnboardingGate';

export default function TabLayout() {
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.dark }}>
      <OnboardingGate>
      <ScanQueueSync />
      <DemoBanner />
      <PendingSyncBanner />
      <Tabs
        screenLayout={({ children, route }) => (
          <ErrorBoundary screen={route.name}>{children}</ErrorBoundary>
        )}
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: COLORS.primary,
          tabBarInactiveTintColor: COLORS.gray500,
          tabBarStyle: {
            backgroundColor: COLORS.dark,
            borderTopColor: COLORS.gray800,
            paddingBottom: 8,
            paddingTop: 8,
          },
        }}
      >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarButtonTestID: 'tab-home',
          tabBarIcon: ({ color, size }) => <Home size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="scan"
        options={{
          title: 'Scan',
          tabBarButtonTestID: 'tab-scan',
          tabBarIcon: ({ color, size }) => <Camera size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="leaderboard"
        options={{
          title: 'Leaderboard',
          tabBarButtonTestID: 'tab-leaderboard',
          tabBarIcon: ({ color, size }) => <TrendingUp size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: 'Map',
          tabBarButtonTestID: 'tab-map',
          tabBarIcon: ({ color, size }) => <MapPin size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarButtonTestID: 'tab-profile',
          tabBarIcon: ({ color, size }) => <User size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="results"
        options={{
          href: null, // Hide from tab bar
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="restaurant"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="compare"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="diner"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="picks"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="discover"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="moderation"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="moderation-appeals"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="moderation-log"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="appeal"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="insights"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="about"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="privacy"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="terms"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="licenses"
        options={{
          href: null,
        }}
      />
    </Tabs>
      </OnboardingGate>
    </View>
  );
}
