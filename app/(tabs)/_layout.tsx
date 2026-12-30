import { View, useWindowDimensions } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { COLORS } from '@/constants/colors';
import { DemoBanner } from '@/components/DemoBanner';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PendingSyncBanner } from '@/components/PendingSyncBanner';
import { ScanQueueSync } from '@/components/ScanQueueSync';
import { OnboardingGate } from '@/components/OnboardingGate';
import { GlassTabBar } from '@/components/GlassTabBar';

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tabBarHeight = 72 + insets.bottom;
  const wide = width >= 768;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <OnboardingGate>
      <ScanQueueSync />
      <DemoBanner />
      <PendingSyncBanner />
      <Tabs
        screenLayout={({ children, route }) => (
          <ErrorBoundary screen={route.name}>
            <View
              style={{
                flex: 1,
                paddingBottom: tabBarHeight,
                alignItems: wide ? 'center' : undefined,
                backgroundColor: COLORS.bg,
              }}
            >
              <View
                style={{
                  flex: 1,
                  width: '100%',
                  maxWidth: wide ? 768 : undefined,
                  backgroundColor: COLORS.bg,
                }}
              >
                {children}
              </View>
            </View>
          </ErrorBoundary>
        )}
        tabBar={(props) => <GlassTabBar {...props} height={tabBarHeight} />}
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: COLORS.white,
          tabBarInactiveTintColor: COLORS.gray500,
          tabBarStyle: {
            backgroundColor: 'transparent',
            position: 'absolute',
            height: tabBarHeight,
            elevation: 0,
          },
        }}
      >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarButtonTestID: 'tab-home',
          tabBarAccessibilityLabel: 'Home',
          tabBarIcon: ({ color, size }) => <Icon name="home" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="scan"
        options={{
          title: 'Scan',
          tabBarButtonTestID: 'tab-scan',
          tabBarAccessibilityLabel: 'Scan receipt',
          tabBarIcon: ({ color, size }) => <Icon name="camera" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="leaderboard"
        options={{
          title: 'Ranks',
          tabBarButtonTestID: 'tab-leaderboard',
          tabBarAccessibilityLabel: 'Leaderboard',
          tabBarIcon: ({ color, size }) => <Icon name="leaderboard" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: 'Map',
          tabBarButtonTestID: 'tab-map',
          tabBarAccessibilityLabel: 'Map',
          tabBarIcon: ({ color, size }) => <Icon name="map" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarButtonTestID: 'tab-profile',
          tabBarAccessibilityLabel: 'Profile',
          tabBarIcon: ({ color, size }) => <Icon name="profile" size={size} color={color} />,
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
        name="dish"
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
        name="notification-settings"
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
        name="insights"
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
        name="moderation-health"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="editor-picks"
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
      <Tabs.Screen
        name="paywall"
        options={{
          href: null,
        }}
      />
    </Tabs>
      </OnboardingGate>
    </View>
  );
}
